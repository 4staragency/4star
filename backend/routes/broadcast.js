// 4WOS yayın motoru — API route'ları (/api/broadcast/*).
// requireOrgScoped ile organizasyon kapsamı, writeLog ile AdminLog kaydı, ScoreEngineError → durum kodu.
const express = require("express");
const router = express.Router();
const path = require("path");
const prisma = require("../lib/prisma");
const { protect, requireAnyRole, requireBroadcastPermission, strictAdminOnly } = require("../middleware/auth");
const { requireOrgScoped: baseRequireOrgScoped, isOrgMemberOf } = require("../middleware/org");
const { BROADCAST_MANAGE_ROLES, BROADCAST_PERMISSIONS } = require("../lib/permissions");
const { writeLog } = require("../middleware/adminLog");
const logger = require("../lib/logger");
const scoreEngine = require("../lib/broadcastScoreEngine");
const matchState = require("../lib/broadcastMatchState");
const overlayTokenService = require("../lib/overlayToken.service");
const realtime = require("../lib/broadcastRealtime");
const broadcastLock = require("../lib/broadcastLock");
const broadcastLayers = require("../lib/broadcastLayers"); // 2026-12-19 canlı ekran katmanları
const adapterManager = require("../lib/pubgAdapters/adapterManager");
const { ADAPTER_TYPES } = require("../lib/pubgAdapters/types");
const collectorTokenService = require("../lib/collectorToken.service");
const { broadcastCollectorIngestLimiter } = require("../middleware/rateLimits");
const obsBridgeTokenService = require("../lib/obsBridgeToken.service");
const deviceAuthService = require("../lib/deviceAuth.service");
const { notifyTournamentStaff } = require("../lib/broadcastNotify");
const { broadcastOverlayReadLimiter, broadcastOverlayDataLimiter } = require("../middleware/rateLimits");
const { makeUpload, makeVideoUpload, handleMulterError } = require("../lib/imageUpload");
const { checkMimeType, safeDelete, scanForMalware } = require("../lib/fileUtils");

const slots = require("../lib/broadcastSlots"); // 2026-12-20 slot tablosu + gizli yayın turnuvası

const getIo = (req) => req.app.get("io");

// 2026-12-14 — hata yanıtı engine.txt bölüm 52 biçimine yaklaştırıldı: varsa
// `code` (ör. MATCH_ALREADY_FINALIZED) ve `details` da döner; eski alanlar aynı.
const handleErr = (res, e, fallback = "Sunucu hatası") => {
  if (e instanceof scoreEngine.BroadcastScoreEngineError) {
    return res.status(e.status).json({ success: false, message: e.message, ...(e.code ? { code: e.code } : {}), ...(e.details ? { details: e.details } : {}) });
  }
  // broadcastLock.assertNotLockedByOther ve sponsor çakışma kontrolü gibi bazı
  // yerler ayrı bir error class icat etmek yerine plain Error+status fırlatır.
  if (e && typeof e.status === "number" && e.status < 500) {
    return res.status(e.status).json({
      success: false, message: e.message,
      ...(e.code ? { code: e.code } : {}), ...(e.details ? { details: e.details } : {}),
      ...(e.holder ? { holder: e.holder } : {}),
    });
  }
  logger.error(e);
  res.status(500).json({ success: false, message: fallback });
};

// Aşama 9 — basit tip/aralık doğrulama. Proje genelinde zaten var olan
// manuel-if-kontrolü deseniyle (joi/zod gibi yeni bir bağımlılık eklemeden).
// value===undefined ise dokunulmaz (alan opsiyonel/gönderilmemiş) — sadece
// gerçekten gönderilen değerler kontrol edilir.
function rangeError(value, min, max, fieldName) {
  if (value === undefined || value === null) return null;
  if (typeof value !== "number" || Number.isNaN(value) || value < min || value > max) {
    return `${fieldName} ${min}-${max} aralığında bir sayı olmalı`;
  }
  return null;
}
function firstRangeError(checks) {
  for (const [value, min, max, fieldName] of checks) {
    const err = rangeError(value, min, max, fieldName);
    if (err) return err;
  }
  return null;
}

// 4WOS'ta paket/aktivasyon kapısı yok (tek şirket, her özellik açık). lib/broadcastPlans.js
// aynı arayüzü "hepsi açık" olarak verir; aşağıdaki birkaç kota çağrısı bu yüzden etkisizdir.
const broadcastPlans = require("../lib/broadcastPlans");
const requireOrgScoped = baseRequireOrgScoped;

// ── Org-scope resolver'ları (middleware/org.js requireOrgScoped ile kullanılır) ──
const orgIdOfTournament = async (req) => {
  const t = await prisma.tournament.findUnique({
    where: { id: req.params.tournamentId },
    select: { organizationId: true },
  });
  return t?.organizationId ?? null;
};
const orgIdOfMatch = async (req) => {
  const m = await prisma.broadcastMatch.findUnique({
    where: { id: req.params.matchId },
    select: { tournament: { select: { organizationId: true } } },
  });
  return m?.tournament?.organizationId ?? null;
};
const orgIdOfParam = async (req) => req.params.organizationId;
// Faz 3 — OBS Bridge komut ucu :bridgeId parametresi alıyor, :tournamentId değil.
const orgIdOfBridge = async (req) => {
  const b = await prisma.broadcastObsBridge.findUnique({
    where: { id: req.params.bridgeId },
    select: { tournament: { select: { organizationId: true } } },
  });
  return b?.tournament?.organizationId ?? null;
};

// Masaüstü uygulaması Faz M-A — orgIdOfBridge ile AYNI desen, BroadcastDevice için.
const orgIdOfDevice = async (req) => {
  const d = await prisma.broadcastDevice.findUnique({
    where: { id: req.params.deviceId },
    select: { tournament: { select: { organizationId: true } } },
  });
  return d?.tournament?.organizationId ?? null;
};

const staffChain = [protect, requireAnyRole(BROADCAST_MANAGE_ROLES)];

// Faz C — periyodik snapshot (yayın motoru v2 şartnamesi bölüm 15/42). SADECE
// bilgi/karşılaştırma amaçlı (bkz. schema.prisma BroadcastMatchSnapshot
// yorumu) — otomatik restore YOK. `realtime.buildLiveStatePayload` zaten var
// olan tam-durum fonksiyonu, snapshot bunun bir anlık görüntüsünü JSON olarak
// donduruyor. Bir hata olursa (ör. maç bulunamadı) ana akışı ASLA bozmaz.
async function snapshotMatchState(broadcastMatchId, reason) {
  try {
    const state = await realtime.buildLiveStatePayload(broadcastMatchId);
    if (!state) return;
    await prisma.broadcastMatchSnapshot.create({
      data: { broadcastMatchId, reason, stateJson: JSON.stringify(state) },
    });
  } catch {
    // snapshot alınamaması kritik değil, sessizce yutulur
  }
}

// INTERVAL snapshot'lar cron/timer yerine "zaten olan trafik" üzerinden
// tetiklenir (server.js'e yeni bir global zamanlayıcı EKLENMEDİ — en kritik
// dosyaya dokunmama prensibi korundu) — bir maç LIVE'ken /events çağrıldığında,
// son snapshot 60sn'den eskiyse (veya hiç yoksa) yeni bir INTERVAL snapshot alınır.
const SNAPSHOT_INTERVAL_MS = 60 * 1000;
async function maybeIntervalSnapshot(broadcastMatchId) {
  try {
    const last = await prisma.broadcastMatchSnapshot.findFirst({ where: { broadcastMatchId }, orderBy: { createdAt: "desc" } });
    if (last && Date.now() - new Date(last.createdAt).getTime() < SNAPSHOT_INTERVAL_MS) return;
    await snapshotMatchState(broadcastMatchId, "INTERVAL");
  } catch {
    // sessizce yutulur
  }
}

// ══════════════════════════════════════════════════════════════════════════
// MAÇ CRUD
// ══════════════════════════════════════════════════════════════════════════

// POST /api/broadcast/tournaments/:tournamentId/matches
router.post("/tournaments/:tournamentId/matches", protect, requireOrgScoped(orgIdOfTournament), requireBroadcastPermission("broadcast.match_create", orgIdOfTournament), async (req, res) => {
  try {
    const { matchNo, totalMatches, stageName, mapName, groupId } = req.body;
    if (!Number.isInteger(matchNo) || matchNo < 1) {
      return res.status(400).json({ success: false, message: "Geçerli bir matchNo zorunlu" });
    }
    await broadcastPlans.assertTournamentQuota(await orgIdOfTournament(req), req.params.tournamentId, req.user); // 2026-12-22 (A2)
    const match = await prisma.broadcastMatch.create({
      data: { tournamentId: req.params.tournamentId, matchNo, totalMatches: totalMatches || 1, stageName, mapName, groupId: groupId || null },
    });
    await slots.applyToNewMatch(match.id); // 2026-12-20 slot tablosu doluysa takımlar hazır gelir
    await writeLog(req.user.id, "BROADCAST_MATCH_CREATE", "BroadcastMatch", match.id,
      `${req.user.username} → Yayın maçı oluşturuldu (Match ${matchNo})`, req.ip, req.headers["user-agent"]);
    res.json({ success: true, match });
  } catch (e) { handleErr(res, e); }
});

// 2026-12-15 (g11/d3/g8) — maç bilgileri: harita, gün etiketi, aşama, grup, toplam maç,
// planlanan saat. Puanla ilgisi yok → kesinleşmiş maçta da düzeltilebilir (yalnız görünüm).
router.patch("/matches/:matchId/info", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.match_create", orgIdOfMatch), async (req, res) => {
  try {
    const before = await prisma.broadcastMatch.findUnique({ where: { id: req.params.matchId } });
    if (!before) return res.status(404).json({ success: false, message: "Maç bulunamadı" });
    const b = req.body || {};
    const data = {};
    const txt = (v, max, key) => {
      if (v === undefined) return;
      const s = v === null ? "" : String(v).trim();
      if (s.length > max) throw Object.assign(new Error(`${key} en fazla ${max} karakter`), { status: 400 });
      data[key] = s || null;
    };
    try {
      txt(b.mapName, 40, "mapName");
      txt(b.dayLabel, 30, "dayLabel");
      txt(b.stageName, 60, "stageName");
      txt(b.groupId, 30, "groupId");
    } catch (err) { return res.status(400).json({ success: false, message: err.message }); }
    if (b.totalMatches !== undefined) {
      const n = Number(b.totalMatches);
      if (!Number.isInteger(n) || n < 1 || n > 100) return res.status(400).json({ success: false, message: "Toplam maç 1-100 arası olmalı" });
      data.totalMatches = n;
    }
    if (b.scheduledAt !== undefined) {
      if (b.scheduledAt === null || b.scheduledAt === "") data.scheduledAt = null;
      else {
        const d = new Date(b.scheduledAt);
        if (Number.isNaN(d.getTime())) return res.status(400).json({ success: false, message: "Geçersiz tarih/saat" });
        data.scheduledAt = d;
      }
    }
    // g7 uçuş rotası: {from:{x,y}, to:{x,y}} 0-1 harita koordinatı (null = sil)
    if (b.flightPath !== undefined) {
      if (b.flightPath === null) data.flightPathJson = null;
      else {
        const pt = (v) => v && Number.isFinite(Number(v.x)) && Number.isFinite(Number(v.y)) && v.x >= 0 && v.x <= 1 && v.y >= 0 && v.y <= 1 ? { x: Math.round(Number(v.x) * 1000) / 1000, y: Math.round(Number(v.y) * 1000) / 1000 } : null;
        const from = pt(b.flightPath.from);
        const to = pt(b.flightPath.to);
        if (!from || !to) return res.status(400).json({ success: false, message: "Uçuş rotası iki nokta (0-1 arası x,y) olmalı" });
        data.flightPathJson = JSON.stringify({ from, to });
      }
    }
    if (!Object.keys(data).length) return res.status(400).json({ success: false, message: "Değişiklik yok" });
    const match = await prisma.broadcastMatch.update({ where: { id: before.id }, data });
    const pick = (m) => Object.fromEntries(Object.keys(data).map((k) => [k, m[k]]));
    await writeLog(req.user.id, "BROADCAST_MATCH_INFO", "BroadcastMatch", match.id, `Maç ${match.matchNo} bilgileri: ${Object.keys(data).join(", ")}`, req.ip, req.headers["user-agent"], pick(before), pick(match)).catch(() => {});
    // program/başlık her maçın ekranında görünür → tüm maçlar tazelensin
    realtime.emitRosterChanged(getIo(req), match.tournamentId, { allMatches: true });
    res.json({ success: true, match });
  } catch (e) { handleErr(res, e); }
});

// 2026-12-16 — günün maç programı (6 maç): harita seç, haritaları yer değiştir, saat,
// eksik maçları oluştur. Kurallar lib/broadcastDayProgram.js.
const dayProgram = require("../lib/broadcastDayProgram");
router.get("/matches/:matchId/day-program", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.view", orgIdOfMatch), async (req, res) => {
  try { res.json({ success: true, program: await dayProgram.get(req.params.matchId) }); } catch (e) { handleErr(res, e); }
});
router.put("/matches/:matchId/day-program", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.match_create", orgIdOfMatch), async (req, res) => {
  try {
    const r = await dayProgram.save(req.params.matchId, req.body || {});
    if (r.changed.length) {
      const summary = r.changed.map((c) => `Maç ${c.matchNo}: ${Object.keys(c.after).map((k) => `${k}=${k === "scheduledAt" ? (c.after[k] ? new Date(c.after[k]).toISOString() : "-") : (c.after[k] || "-")}`).join(" ")}`).join("; ");
      await writeLog(req.user.id, "BROADCAST_DAY_PROGRAM", "BroadcastMatch", req.params.matchId, `Günün maç programı: ${summary}`.slice(0, 900), req.ip, req.headers["user-agent"], r.changed.map((c) => ({ id: c.id, ...c.before })), r.changed.map((c) => ({ id: c.id, ...c.after }))).catch(() => {});
      const t = await prisma.broadcastMatch.findUnique({ where: { id: req.params.matchId }, select: { tournamentId: true } });
      realtime.emitRosterChanged(getIo(req), t.tournamentId, { allMatches: true });
    }
    res.json({ success: true, changed: r.changed.length, program: r.program });
  } catch (e) { handleErr(res, e); }
});
router.post("/matches/:matchId/day-program/fill", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.match_create", orgIdOfMatch), async (req, res) => {
  try {
    const r = await dayProgram.fill(req.params.matchId);
    for (const m of r.created) await slots.applyToNewMatch(m.id);
    for (const m of r.created) {
      await writeLog(req.user.id, "BROADCAST_MATCH_CREATE", "BroadcastMatch", m.id, `${req.user.username} → Günün programını tamamla: Maç ${m.matchNo} oluşturuldu`, req.ip, req.headers["user-agent"]).catch(() => {});
    }
    if (r.created.length) {
      const t = await prisma.broadcastMatch.findUnique({ where: { id: req.params.matchId }, select: { tournamentId: true } });
      realtime.emitRosterChanged(getIo(req), t.tournamentId, { allMatches: true });
    }
    res.json({ success: true, created: r.created, program: r.program });
  } catch (e) { handleErr(res, e); }
});

// Aşama 11 — kendi granüler izinlerini kontrol et. Herhangi bir giriş yapmış
// kullanıcı SADECE KENDİ (req.user.id) izinlerini görebilir — başka bir
// kullanıcının izinlerini ifşa etmez, requireOrgScoped'a bilinçli olarak
// TABİ DEĞİL (org üyesi olmayan biri de "hiç iznim yok" cevabını görebilmeli
// — frontend'in AdminLayout.skipRoleGuard akışı bunu bekliyor).
router.get("/tournaments/:tournamentId/my-permissions", protect, async (req, res) => {
  try {
    if (BROADCAST_MANAGE_ROLES.includes(req.user.role)) {
      return res.json({ success: true, permissions: BROADCAST_PERMISSIONS, fullAccess: true });
    }
    const organizationId = await orgIdOfTournament(req);
    if (!organizationId) return res.json({ success: true, permissions: [], fullAccess: false });
    const grants = await prisma.broadcastPermission.findMany({ where: { organizationId, userId: req.user.id } });
    res.json({ success: true, permissions: grants.map((g) => g.permission), fullAccess: false });
  } catch (e) { handleErr(res, e); }
});

// GET /api/broadcast/tournaments/:tournamentId/matches
router.get("/tournaments/:tournamentId/matches", protect, requireOrgScoped(orgIdOfTournament), requireBroadcastPermission("broadcast.view", orgIdOfTournament), async (req, res) => {
  try {
    const matches = await prisma.broadcastMatch.findMany({
      where: { tournamentId: req.params.tournamentId },
      orderBy: { matchNo: "asc" },
      include: { teams: { select: { id: true, teamNameSnapshot: true, totalPoints: true, placement: true } } },
    });
    res.json({ success: true, matches });
  } catch (e) { handleErr(res, e); }
});

// GET /api/broadcast/matches/:matchId — admin detay (tam görünüm)
router.get("/matches/:matchId", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.view", orgIdOfMatch), async (req, res) => {
  try {
    const state = await realtime.buildLiveStatePayload(req.params.matchId);
    if (!state) return res.status(404).json({ success: false, message: "Maç bulunamadı" });
    res.json({ success: true, match: state });
  } catch (e) { handleErr(res, e); }
});

// POST /api/broadcast/matches/:matchId/teams — turnuvaya kayıtlı bir takımı maça ekler
router.post("/matches/:matchId/teams", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.lobby_manage", orgIdOfMatch), async (req, res) => {
  try {
    const { teamId, slotNo } = req.body;
    const team = await prisma.team.findUnique({ where: { id: teamId } });
    if (!team) return res.status(404).json({ success: false, message: "Takım bulunamadı" });

    const matchTeam = await prisma.broadcastMatchTeam.create({
      data: {
        broadcastMatchId: req.params.matchId,
        teamId,
        slotNo: slotNo || 0,
        teamNameSnapshot: team.name,
        logoUrlSnapshot: team.logo,
        tagSnapshot: team.tag || null,
      },
    });
    res.json({ success: true, matchTeam });
    rosterChanged(req, req.params.matchId);
  } catch (e) {
    if (e.code === "P2002") return res.status(400).json({ success: false, message: "Bu takım maça zaten eklenmiş" });
    handleErr(res, e);
  }
});

// POST /api/broadcast/matches/:matchId/teams/:matchTeamId/players
router.post("/matches/:matchId/teams/:matchTeamId/players", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.lobby_manage", orgIdOfMatch), async (req, res) => {
  try {
    const { nickname, userId } = req.body;
    if (!nickname || !nickname.trim()) return res.status(400).json({ success: false, message: "nickname zorunlu" });
    // 2026-12-15 — takım bu maça ait olmalı (önceden başka maçın takımına oyuncu eklenebiliyordu).
    const ownTeam = await prisma.broadcastMatchTeam.findFirst({ where: { id: req.params.matchTeamId, broadcastMatchId: req.params.matchId }, select: { id: true } });
    if (!ownTeam) return res.status(404).json({ success: false, message: "Takım bu maçta bulunamadı" });
    const player = await prisma.broadcastMatchPlayer.create({
      data: {
        broadcastMatchId: req.params.matchId,
        broadcastMatchTeamId: req.params.matchTeamId,
        nickname: nickname.trim(),
        userId: userId || null,
      },
    });
    res.json({ success: true, player });
    rosterChanged(req, req.params.matchId);
  } catch (e) { handleErr(res, e); }
});

// ── 2026-12-15 Kadro düzenleme + siteye kayıtsız (misafir) takımlar ─────────
// Kullanıcı: "takım adı/logosu değiştirilebilsin, oyuncuya başka oyuncu
// atanabilsin, siteye hiç kayıt olmamışlarla da yayın motoru kullanılabilsin".
// Kurallar lib/broadcastRoster.js'te; site Team kaydına hiçbir zaman yazılmaz.
const roster = require("../lib/broadcastRoster");
const lobbyGuard = [protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.lobby_manage", orgIdOfMatch)];

async function rosterChanged(req, matchId, tournamentId) {
  try {
    const tid = tournamentId || (await prisma.broadcastMatch.findUnique({ where: { id: matchId }, select: { tournamentId: true } }))?.tournamentId;
    if (tid) realtime.emitRosterChanged(getIo(req), tid, { matchId });
  } catch (e) { logger.warn?.(e); }
}
const audit = (req, action, entityId, text, meta) =>
  writeLog(req.user.id, action, "BroadcastMatch", entityId, `${req.user.username} → ${text}`, req.ip, req.headers["user-agent"], null, meta || null).catch(() => {});

// Turnuvadaki misafir takımlar (başka maça yeniden eklemek için)
router.get("/matches/:matchId/guest-teams", ...lobbyGuard, async (req, res) => {
  try {
    const m = await prisma.broadcastMatch.findUnique({ where: { id: req.params.matchId }, select: { tournamentId: true } });
    if (!m) return res.status(404).json({ success: false, message: "Maç bulunamadı" });
    res.json({ success: true, guestTeams: await roster.listGuestTeams(m.tournamentId) });
  } catch (e) { handleErr(res, e); }
});

router.post("/matches/:matchId/guest-teams", ...lobbyGuard, async (req, res) => {
  try {
    await broadcastLock.assertResourceNotLockedByOther(req.params.matchId, "LOBBY_MAPPING", req.user.id);
    const r = await roster.addGuestTeam(req.params.matchId, req.body || {}, req.user.id);
    await audit(req, "BROADCAST_GUEST_TEAM_ADD", req.params.matchId, `Kayıtsız takım eklendi: ${r.guestTeam.name} (#${r.matchTeam.slotNo})`);
    rosterChanged(req, req.params.matchId);
    res.json({ success: true, ...r });
  } catch (e) { handleErr(res, e); }
});

// Toplu giriş: "numara; Takım adı; ETİKET; oyuncu1, oyuncu2"
router.post("/matches/:matchId/guest-teams/bulk", ...lobbyGuard, async (req, res) => {
  try {
    await broadcastLock.assertResourceNotLockedByOther(req.params.matchId, "LOBBY_MAPPING", req.user.id);
    const r = await roster.bulkAdd(req.params.matchId, req.body?.text, req.user.id);
    await audit(req, "BROADCAST_GUEST_TEAM_BULK", req.params.matchId, `Toplu kadro: ${r.added.length} takım eklendi, ${r.skipped.length} atlandı`);
    rosterChanged(req, req.params.matchId, r.tournamentId);
    res.json({ success: true, ...r });
  } catch (e) { handleErr(res, e); }
});

router.patch("/matches/:matchId/teams/:matchTeamId", ...lobbyGuard, async (req, res) => {
  try {
    await broadcastLock.assertResourceNotLockedByOther(req.params.matchId, "LOBBY_MAPPING", req.user.id);
    const r = await roster.updateTeam(req.params.matchId, req.params.matchTeamId, req.body || {});
    await audit(req, "BROADCAST_TEAM_EDIT", req.params.matchId, `Takım görünümü değişti: ${r.before.name}`, { before: r.before, after: req.body, matches: r.changedMatches.length });
    if (!req.body?.__undo) await undoLib.record({ matchId: req.params.matchId, tournamentId: r.tournamentId, user: req.user, kind: "TEAM_LOOK", label: `${r.before.name}: görünüm değişti`, target: `team:${req.params.matchTeamId}`, payload: { matchTeamId: req.params.matchTeamId, before: r.before, allMatches: r.allMatches } }).catch(() => {});
    for (const mid of r.changedMatches) rosterChanged(req, mid, r.tournamentId);
    res.json({ success: true, changedMatches: r.changedMatches.length });
  } catch (e) { handleErr(res, e); }
});

router.delete("/matches/:matchId/teams/:matchTeamId", ...lobbyGuard, async (req, res) => {
  try {
    await broadcastLock.assertResourceNotLockedByOther(req.params.matchId, "LOBBY_MAPPING", req.user.id);
    const r = await roster.removeTeam(req.params.matchId, req.params.matchTeamId);
    await audit(req, "BROADCAST_TEAM_REMOVE", req.params.matchId, `Takım maçtan çıkarıldı: ${r.removed}`);
    rosterChanged(req, req.params.matchId, r.tournamentId);
    res.json({ success: true });
  } catch (e) { handleErr(res, e); }
});

router.patch("/matches/:matchId/players/:playerId", ...lobbyGuard, async (req, res) => {
  try {
    await broadcastLock.assertResourceNotLockedByOther(req.params.matchId, "LOBBY_MAPPING", req.user.id);
    const r = await roster.updatePlayer(req.params.matchId, req.params.playerId, req.body || {});
    if (r.before) {
      await audit(req, "BROADCAST_PLAYER_EDIT", req.params.matchId, `Oyuncu: ${r.before.nickname} → ${r.player.nickname}`, { before: r.before, after: { nickname: r.player.nickname, matchTeamId: r.player.broadcastMatchTeamId, photoUrl: r.player.photoUrl } });
      await undoLib.record({ matchId: req.params.matchId, tournamentId: r.tournamentId, user: req.user, kind: "PLAYER_EDIT", label: r.before.nickname === r.player.nickname ? `${r.player.nickname}: düzenlendi` : `${r.before.nickname} → ${r.player.nickname}`, target: `player:${req.params.playerId}`, payload: { playerId: req.params.playerId, before: r.before } }).catch(() => {});
    }
    rosterChanged(req, req.params.matchId, r.tournamentId);
    res.json({ success: true, player: r.player });
  } catch (e) { handleErr(res, e); }
});

router.delete("/matches/:matchId/players/:playerId", ...lobbyGuard, async (req, res) => {
  try {
    await broadcastLock.assertResourceNotLockedByOther(req.params.matchId, "LOBBY_MAPPING", req.user.id);
    const r = await roster.removePlayer(req.params.matchId, req.params.playerId);
    await audit(req, "BROADCAST_PLAYER_REMOVE", req.params.matchId, `Oyuncu silindi: ${r.removed}`);
    rosterChanged(req, req.params.matchId, r.tournamentId);
    res.json({ success: true });
  } catch (e) { handleErr(res, e); }
});

// 2026-12-15 (g12) — elle düşürme / alınan hasar (gerekçeli, denetim kaydı + geri al)
router.patch("/matches/:matchId/players/:playerId/stats", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.edit_score", orgIdOfMatch), async (req, res) => {
  try {
    const r = await roster.setPlayerStats(req.params.matchId, req.params.playerId, req.body || {});
    await writeLog(req.user.id, "BROADCAST_PLAYER_STATS", "BroadcastMatchPlayer", req.params.playerId, `${r.player.nickname}: ${r.reason}`, req.ip, req.headers["user-agent"], r.before, r.after).catch(() => {});
    await undoLib.record({ matchId: req.params.matchId, tournamentId: r.tournamentId, user: req.user, kind: "PLAYER_STATS", label: `${r.player.nickname}: düşürme ${r.before.knocks}→${r.player.knocks}, alınan hasar ${r.before.damageTaken}→${r.player.damageTaken}`, target: `stats:${req.params.playerId}`, payload: { playerId: req.params.playerId, before: r.before } }).catch(() => {});
    rosterChanged(req, req.params.matchId, r.tournamentId);
    res.json({ success: true, player: r.player });
  } catch (e) { handleErr(res, e); }
});

// ── 2026-12-15 (o1) Geri al + (o2) operatör notları ─────────────────────────
const undoLib = require("../lib/broadcastUndo");
const liveExtras = require("../lib/broadcastLiveExtras");
const broadcastIncident = require("../lib/broadcastIncident");
const crypto = require("crypto");
const publicLib = require("../lib/broadcastPublic");
router.get("/matches/:matchId/undo", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.view", orgIdOfMatch), async (req, res) => {
  try {
    const m = await prisma.broadcastMatch.findUnique({ where: { id: req.params.matchId }, select: { tournamentId: true } });
    if (!m) return res.status(404).json({ success: false, message: "Maç bulunamadı" });
    res.json({ success: true, actions: await undoLib.list(req.params.matchId, m.tournamentId) });
  } catch (e) { handleErr(res, e); }
});
router.post("/matches/:matchId/undo/:actionId", ...lobbyGuard, async (req, res) => {
  try {
    await broadcastLock.assertResourceNotLockedByOther(req.params.matchId, "LOBBY_MAPPING", req.user.id);
    const r = await undoLib.undo(req.params.matchId, req.params.actionId, req.user);
    await audit(req, "BROADCAST_UNDO", req.params.matchId, `Geri alındı: ${r.kind}`, { actionId: req.params.actionId });
    if (r.kind === "OPTIONS") realtime.emitRosterChanged(getIo(req), r.tournamentId, { allMatches: true, reason: "options" });
    else for (const mid of (r.result?.changedMatches || [req.params.matchId])) rosterChanged(req, mid, r.tournamentId);
    res.json({ success: true, kind: r.kind });
  } catch (e) { handleErr(res, e); }
});
router.get("/matches/:matchId/notes", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.view", orgIdOfMatch), async (req, res) => {
  try { res.json({ success: true, notes: await undoLib.listNotes(req.params.matchId) }); } catch (e) { handleErr(res, e); }
});
router.post("/matches/:matchId/notes", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.view", orgIdOfMatch), async (req, res) => {
  try {
    const m = await prisma.broadcastMatch.findUnique({ where: { id: req.params.matchId }, select: { tournamentId: true } });
    if (!m) return res.status(404).json({ success: false, message: "Maç bulunamadı" });
    const note = await undoLib.addNote(req.params.matchId, m.tournamentId, req.user, req.body?.text);
    res.json({ success: true, note });
  } catch (e) { handleErr(res, e); }
});
router.delete("/matches/:matchId/notes/:noteId", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.view", orgIdOfMatch), async (req, res) => {
  try { res.json(await undoLib.deleteNote(req.params.matchId, req.params.noteId, req.user).then((r) => ({ success: true, ...r }))); } catch (e) { handleErr(res, e); }
});

// Maçın bütün kadrosunu siler (skor olayı yoksa). Gövde: { confirm: "TEMIZLE" }
router.post("/matches/:matchId/roster/clear", ...lobbyGuard, async (req, res) => {
  try {
    await broadcastLock.assertResourceNotLockedByOther(req.params.matchId, "LOBBY_MAPPING", req.user.id);
    const r = await roster.clearRoster(req.params.matchId, req.body?.confirm);
    await audit(req, "BROADCAST_ROSTER_CLEAR", req.params.matchId, `Kadro temizlendi (${r.removedTeams} takım)`);
    rosterChanged(req, req.params.matchId, r.tournamentId);
    res.json({ success: true, ...r });
  } catch (e) { handleErr(res, e); }
});

// Takım logosu / oyuncu fotoğrafı yükleme (operatör; site admini olmak gerekmez)
router.post("/matches/:matchId/roster/image", ...lobbyGuard, makeUpload(3 * 1024 * 1024).single("image"), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ success: false, message: "Dosya seçilmedi veya yüklenemedi" });
    if (!checkMimeType(req.file.path, ["jpg", "png", "webp"])) {
      safeDelete(req.file.path);
      return res.status(400).json({ success: false, message: "Yalnız PNG, JPG ya da WEBP yüklenebilir" });
    }
    const scan = await scanForMalware(req.file.path);
    if (scan.infected) { safeDelete(req.file.path); return res.status(400).json({ success: false, message: "Dosya güvenlik taramasından geçemedi." }); }
    const url = `/uploads/images/${req.file.filename}`;
    // 2026-12-15 (f4/e1) — kayıt: takım logosu kütüphaneye girer; kullanılmayan dosya sonra temizlenir
    const orgId = await orgIdOfMatch(req).catch(() => null);
    const kind = ["TEAM_LOGO", "PLAYER_PHOTO", "KEY_ART", "MAP_IMAGE", "SPONSOR_LOGO"].includes(req.body?.kind) ? req.body.kind : "TEAM_LOGO";
    await media.registerUpload({ url, name: req.body?.name || req.file.originalname, kind, organizationId: orgId, createdBy: req.user.id });
    res.json({ success: true, url });
  } catch (e) { handleErr(res, e); }
}, handleMulterError);

// ── 2026-12-15 (e1) Logo kütüphanesi ────────────────────────────────────────
const media = require("../lib/broadcastMedia");
async function libraryScope(req) {
  const orgId = await orgIdOfMatch(req).catch(() => null);
  return { organizationId: orgId || null, userId: req.user.id };
}
router.get("/matches/:matchId/logo-library", ...lobbyGuard, async (req, res) => {
  try { res.json({ success: true, logos: await media.listLibrary({ ...(await libraryScope(req)), q: req.query.q }) }); } catch (e) { handleErr(res, e); }
});
router.patch("/matches/:matchId/logo-library/:logoId", ...lobbyGuard, async (req, res) => {
  try {
    const r = await media.renameLogo(req.params.logoId, req.body?.name, await libraryScope(req));
    if (!r) return res.status(404).json({ success: false, message: "Logo bulunamadı" });
    res.json({ success: true });
  } catch (e) { handleErr(res, e); }
});
router.delete("/matches/:matchId/logo-library/:logoId", ...lobbyGuard, async (req, res) => {
  try {
    const r = await media.removeFromLibrary(req.params.logoId, await libraryScope(req));
    if (!r) return res.status(404).json({ success: false, message: "Logo bulunamadı" });
    res.json({ success: true, ...r });
  } catch (e) { handleErr(res, e); }
});

// ── 2026-12-20 Slot tablosu (1-25), odaya paylaşma, Discord, yalnız yayın turnuvası ──
// Kurallar lib/broadcastSlots.js.
const slotGuard = [protect, requireOrgScoped(orgIdOfTournament), requireBroadcastPermission("broadcast.lobby_manage", orgIdOfTournament)];
const slotLog = (req, action, text, before, after) =>
  writeLog(req.user.id, action, "Tournament", req.params.tournamentId, `${req.user.username} → ${text}`, req.ip, req.headers["user-agent"], before || null, after || null).catch(() => {});

router.get("/tournaments/:tournamentId/summary", protect, requireOrgScoped(orgIdOfTournament), requireBroadcastPermission("broadcast.view", orgIdOfTournament), async (req, res) => {
  try {
    const tournament = await prisma.tournament.findUnique({
      where: { id: req.params.tournamentId },
      select: { id: true, name: true, slug: true, banner: true, status: true, broadcastOnly: true, isTeamBased: true, game: { select: { id: true, name: true } }, organization: { select: { id: true, name: true, slug: true, logo: true } } },
    });
    if (!tournament) return res.status(404).json({ success: false, message: "Turnuva bulunamadı" });
    res.json({ success: true, tournament });
  } catch (e) { handleErr(res, e); }
});

router.get("/tournaments/:tournamentId/slots", ...slotGuard, async (req, res) => {
  try { res.json({ success: true, board: await slots.get(req.params.tournamentId) }); } catch (e) { handleErr(res, e); }
});
router.put("/tournaments/:tournamentId/slots", ...slotGuard, async (req, res) => {
  try {
    const r = await slots.save(req.params.tournamentId, req.body || {});
    await slotLog(req, "BROADCAST_SLOTS", `Slot tablosu kaydedildi (${r.after.length} takım)`, r.before, r.after);
    res.json({ success: true, board: r.board });
  } catch (e) { handleErr(res, e); }
});
router.post("/tournaments/:tournamentId/slots/own-team", ...slotGuard, async (req, res) => {
  try {
    const r = await slots.addOwnTeam(req.params.tournamentId, req.body || {}, req.user.id);
    await slotLog(req, "BROADCAST_SLOTS", `Slot ${Number(req.body.slotNo)}: kendi takımı "${r.team.name}" eklendi`);
    res.json({ success: true, board: r.board });
  } catch (e) { handleErr(res, e); }
});
router.get("/tournaments/:tournamentId/slots/team-choices", ...slotGuard, async (req, res) => {
  try { res.json({ success: true, ...(await slots.teamChoices(req.params.tournamentId, req.query.q)) }); } catch (e) { handleErr(res, e); }
});
router.post("/tournaments/:tournamentId/slots/import", ...slotGuard, async (req, res) => {
  try {
    const r = await slots.importFromMatch(req.params.tournamentId, String(req.body?.matchId || ""), req.body?.revision);
    await slotLog(req, "BROADCAST_SLOTS", `Slot tablosu maçtaki numaralardan alındı (${r.after.length} takım)`, r.before, r.after);
    res.json({ success: true, board: r.board });
  } catch (e) { handleErr(res, e); }
});
router.post("/tournaments/:tournamentId/slots/apply", ...slotGuard, async (req, res) => {
  try {
    const tid = req.params.tournamentId;
    const match = await prisma.broadcastMatch.findFirst({ where: { id: String(req.body?.matchId || ""), tournamentId: tid }, select: { id: true } });
    if (!match) return res.status(404).json({ success: false, message: "Maç bulunamadı" });
    await broadcastLock.assertResourceNotLockedByOther(match.id, "LOBBY_MAPPING", req.user.id);
    const r = await slots.applyToMatch(match.id);
    await slotLog(req, "BROADCAST_SLOTS_APPLY", `Slot tablosu Maç ${r.matchNo} için uygulandı (${r.added} eklendi, ${r.moved} numara değişti)`);
    realtime.emitRosterChanged(getIo(req), tid, { matchId: match.id });
    res.json({ success: true, result: r });
  } catch (e) { handleErr(res, e); }
});
router.put("/tournaments/:tournamentId/slots/discord", ...slotGuard, async (req, res) => {
  try {
    const board = await slots.setDiscord(req.params.tournamentId, req.body?.webhookUrl);
    await slotLog(req, "BROADCAST_SLOTS_DISCORD", board.discord.configured ? "Discord webhook adresi kaydedildi" : "Discord webhook adresi silindi"); // adres kayda yazılmaz
    res.json({ success: true, board });
  } catch (e) { handleErr(res, e); }
});
router.post("/tournaments/:tournamentId/slots/discord/send", ...slotGuard, async (req, res) => {
  try {
    const r = await slots.sendDiscord(req.params.tournamentId);
    await slotLog(req, "BROADCAST_SLOTS_DISCORD", `Slot listesi Discord'a gönderildi (${r.sent} takım)`);
    res.json({ success: true, ...r });
  } catch (e) { handleErr(res, e); }
});
router.get("/tournaments/:tournamentId/slots/logo-library", ...slotGuard, async (req, res) => {
  try { res.json({ success: true, logos: await media.listLibrary({ organizationId: await orgIdOfTournament(req), userId: req.user.id, q: req.query.q }) }); } catch (e) { handleErr(res, e); }
});
// kind: TEAM_LOGO (kütüphaneye girer) | TOURNAMENT_LOGO (gizli turnuvanın logosu)
router.post("/tournaments/:tournamentId/slots/image", ...slotGuard, makeUpload(3 * 1024 * 1024).single("image"), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ success: false, message: "Dosya seçilmedi veya yüklenemedi" });
    if (!checkMimeType(req.file.path, ["jpg", "png", "webp"])) {
      safeDelete(req.file.path);
      return res.status(400).json({ success: false, message: "Yalnız PNG, JPG ya da WEBP yüklenebilir" });
    }
    const scan = await scanForMalware(req.file.path);
    if (scan.infected) { safeDelete(req.file.path); return res.status(400).json({ success: false, message: "Dosya güvenlik taramasından geçemedi." }); }
    const url = `/uploads/images/${req.file.filename}`;
    await media.registerUpload({ url, name: req.body?.name || req.file.originalname, kind: req.body?.kind === "TOURNAMENT_LOGO" ? "KEY_ART" : "TEAM_LOGO", organizationId: await orgIdOfTournament(req), createdBy: req.user.id });
    res.json({ success: true, url });
  } catch (e) { handleErr(res, e); }
}, handleMulterError);

// Yalnız yayın turnuvaları. Organizasyon verilirse o organizasyonun, verilmezse platformun turnuvası.
const orgIdFromInput = async (req) => String(req.body?.organizationId || req.query?.organizationId || "") || null;
const hiddenGuard = (perm) => [protect, requireOrgScoped(orgIdFromInput), requireBroadcastPermission(perm, orgIdFromInput)];
router.get("/hidden-tournaments", ...hiddenGuard("broadcast.view"), async (req, res) => {
  try {
    const organizationId = await orgIdFromInput(req);
    const where = { broadcastOnly: true };
    if (organizationId) where.organizationId = organizationId;
    else if (req.user.role !== "SUPER_ADMIN") {
      const mine = await prisma.orgMember.findMany({ where: { userId: req.user.id }, select: { orgId: true } });
      where.OR = [{ organizationId: null }, { organizationId: { in: mine.map((m) => m.orgId) } }];
    }
    const tournaments = await prisma.tournament.findMany({ where, orderBy: { createdAt: "desc" }, take: 200, select: { id: true, name: true, banner: true, createdAt: true, organization: { select: { id: true, name: true } }, _count: { select: { broadcastMatches: true } } } });
    res.json({ success: true, tournaments });
  } catch (e) { handleErr(res, e); }
});
router.post("/hidden-tournaments", ...hiddenGuard("broadcast.match_create"), async (req, res) => {
  try {
    const tournament = await slots.createHidden({ ...req.body, organizationId: await orgIdFromInput(req) });
    req.params.tournamentId = tournament.id;
    await slotLog(req, "BROADCAST_HIDDEN_TOURNAMENT", `Yalnız yayın turnuvası açıldı: ${tournament.name}`);
    res.status(201).json({ success: true, tournament });
  } catch (e) { handleErr(res, e); }
});
const hiddenEditGuard = [protect, requireOrgScoped(orgIdOfTournament), requireBroadcastPermission("broadcast.match_create", orgIdOfTournament)];
router.patch("/hidden-tournaments/:tournamentId", ...hiddenEditGuard, async (req, res) => {
  try {
    const tournament = await slots.updateHidden(req.params.tournamentId, req.body || {});
    await slotLog(req, "BROADCAST_HIDDEN_TOURNAMENT", `Yalnız yayın turnuvası güncellendi: ${tournament.name}`);
    realtime.emitRosterChanged(getIo(req), tournament.id, { allMatches: true });
    res.json({ success: true, tournament });
  } catch (e) { handleErr(res, e); }
});
router.delete("/hidden-tournaments/:tournamentId", ...hiddenEditGuard, async (req, res) => {
  try {
    const t = await slots.removeHidden(req.params.tournamentId, req.body?.confirmName);
    await slotLog(req, "BROADCAST_HIDDEN_TOURNAMENT", `Yalnız yayın turnuvası silindi: ${t.name}`);
    res.json({ success: true });
  } catch (e) { handleErr(res, e); }
});

// ── 2026-12-21 (B9) — prova modu (lib/broadcastRehearsal.js) ──────────────
router.get("/tournaments/:tournamentId/rehearsal", protect, requireOrgScoped(orgIdOfTournament), requireBroadcastPermission("broadcast.view", orgIdOfTournament), async (req, res) => {
  try { res.json({ success: true, ...(await require("../lib/broadcastRehearsal").info(req.params.tournamentId)) }); } catch (e) { handleErr(res, e); }
});
router.post("/tournaments/:tournamentId/rehearsal", ...hiddenEditGuard, async (req, res) => {
  try {
    const r = await require("../lib/broadcastRehearsal").create({ sourceTournamentId: req.params.tournamentId, sourceMatchId: req.body?.matchId || null, userId: req.user.id });
    await slotLog(req, "BROADCAST_REHEARSAL", `Prova açıldı: ${r.tournament.name} (${r.teams} takım kopyalandı)`);
    res.status(201).json({ success: true, ...r });
  } catch (e) { handleErr(res, e); }
});
router.delete("/tournaments/:tournamentId/rehearsal", ...hiddenEditGuard, async (req, res) => {
  try {
    const r = await require("../lib/broadcastRehearsal").remove(req.params.tournamentId);
    await slotLog(req, "BROADCAST_REHEARSAL", "Prova silindi");
    res.json({ success: true, ...r });
  } catch (e) { handleErr(res, e); }
});

// ── Faz B — Lobby Mapping (yayın motoru v2 şartnamesi bölüm 9) ────────────────────
// Aynı turnuva içindeki başka bir maçın takım+oyuncu eşleştirmesini kopyalar.
// Bilinçli kapsam sınırı: karmaşık birleştirme/kısmi-eşleştirme mantığı yerine
// SADECE hedef maçta hiç takım yoksa çalışır — çakışma/birleştirme senaryosu
// yok, basit ve güvenli ("taze başlangıç" kopyalama).
router.post("/matches/:matchId/copy-lobby-from/:sourceMatchId", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.lobby_manage", orgIdOfMatch), async (req, res) => {
  try {
    const [target, source] = await Promise.all([
      prisma.broadcastMatch.findUnique({ where: { id: req.params.matchId }, select: { id: true, tournamentId: true } }),
      prisma.broadcastMatch.findUnique({
        where: { id: req.params.sourceMatchId },
        include: { teams: { include: { players: true } } },
      }),
    ]);
    if (!target) return res.status(404).json({ success: false, message: "Hedef maç bulunamadı" });
    if (!source) return res.status(404).json({ success: false, message: "Kaynak maç bulunamadı" });
    if (source.tournamentId !== target.tournamentId) {
      return res.status(400).json({ success: false, message: "Kaynak maç aynı turnuvada olmalı" });
    }
    await broadcastLock.assertResourceNotLockedByOther(req.params.matchId, "LOBBY_MAPPING", req.user.id);
    const existingCount = await prisma.broadcastMatchTeam.count({ where: { broadcastMatchId: req.params.matchId } });
    if (existingCount > 0) {
      return res.status(409).json({ success: false, message: "Hedef maçta zaten takım var — kopyalama sadece boş bir maça yapılabilir" });
    }

    const copiedTeams = await prisma.$transaction(async (tx) => {
      const results = [];
      for (const st of source.teams) {
        const matchTeam = await tx.broadcastMatchTeam.create({
          data: {
            broadcastMatchId: req.params.matchId,
            teamId: st.teamId,
            guest: st.guest,
            colorHex: st.colorHex,
            slotNo: st.slotNo,
            teamNameSnapshot: st.teamNameSnapshot,
            logoUrlSnapshot: st.logoUrlSnapshot,
            tagSnapshot: st.tagSnapshot,
            countryCode: st.countryCode,
          },
        });
        for (const sp of st.players) {
          await tx.broadcastMatchPlayer.create({
            data: { broadcastMatchId: req.params.matchId, broadcastMatchTeamId: matchTeam.id, nickname: sp.nickname, userId: sp.userId, photoUrl: sp.photoUrl },
          });
        }
        results.push(matchTeam);
      }
      return results;
    });

    res.json({ success: true, copiedTeams: copiedTeams.length });
    rosterChanged(req, req.params.matchId, target.tournamentId);
  } catch (e) { handleErr(res, e); }
});

// Maç öncesi kontrol listesi (spec madde 9) — ENGELLEMEZ, sadece uyarı verir
// ("yetkili kullanıcıya uyarılı devam seçeneği" spec'in kendi kuralı).
// 2026-12-14 — /start da aynı kontrolü kullanır: hata varsa maç başlamaz, yetkili
// kullanıcı `force: true` ile uyarıyı kabul edip başlatabilir (engine.txt bölüm 9).
async function buildLobbyValidation(matchId) {
  const match = await prisma.broadcastMatch.findUnique({
    where: { id: matchId },
    include: { teams: { include: { players: true } } },
  });
  if (!match) return null;
  {
    const teamsWithoutPlayers = match.teams.filter((t) => t.players.length === 0).map((t) => ({ matchTeamId: t.id, teamName: t.teamNameSnapshot }));
    const teamsWithoutLogo = match.teams.filter((t) => !t.logoUrlSnapshot).map((t) => ({ matchTeamId: t.id, teamName: t.teamNameSnapshot }));

    const slotGroups = {};
    for (const t of match.teams) {
      if (!t.slotNo) continue; // 0 = atanmamış, çakışma sayılmaz
      (slotGroups[t.slotNo] ||= []).push(t.teamNameSnapshot);
    }
    const duplicateSlots = Object.entries(slotGroups)
      .filter(([, names]) => names.length > 1)
      .map(([slotNo, teamNames]) => ({ slotNo: Number(slotNo), teamNames }));

    // "Aynı oyuncu aynı maçta iki takımda olamaz" (spec madde 8) — platform
    // kullanıcısıyla eşleşen (userId dolu) oyuncular üzerinden kontrol edilir.
    const userGroups = {};
    for (const t of match.teams) {
      for (const p of t.players) {
        if (!p.userId) continue;
        (userGroups[p.userId] ||= []).push({ nickname: p.nickname, teamName: t.teamNameSnapshot, matchTeamId: t.id });
      }
    }
    const duplicateUserAssignment = Object.entries(userGroups)
      .filter(([, entries]) => new Set(entries.map((e) => e.matchTeamId)).size > 1)
      .map(([userId, entries]) => ({ userId, entries }));

    const noTeams = match.teams.length === 0;
    const isValid = !noTeams && !teamsWithoutPlayers.length && !duplicateSlots.length && !duplicateUserAssignment.length;
    return { isValid, noTeams, teamsWithoutPlayers, teamsWithoutLogo, duplicateSlots, duplicateUserAssignment };
  }
}

router.get("/matches/:matchId/lobby-validation", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.view", orgIdOfMatch), async (req, res) => {
  try {
    const validation = await buildLobbyValidation(req.params.matchId);
    if (!validation) return res.status(404).json({ success: false, message: "Maç bulunamadı" });
    res.json({ success: true, validation });
  } catch (e) { handleErr(res, e); }
});

// 2026-12-21 (B1) — "Yayına hazır mı?" kontrol listesi (salt okunur; bkz. lib/broadcastReadiness.js)
router.get("/matches/:matchId/readiness", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.view", orgIdOfMatch), async (req, res) => {
  try {
    const lobby = await buildLobbyValidation(req.params.matchId);
    if (!lobby) return res.status(404).json({ success: false, message: "Maç bulunamadı" });
    const readiness = await require("../lib/broadcastReadiness").buildReadiness(req.params.matchId, {
      lobby, vision: require("../lib/broadcastVision").readerStatus(req.params.matchId),
    });
    res.json({ success: true, readiness });
  } catch (e) { handleErr(res, e); }
});

// ══════════════════════════════════════════════════════════════════════════
// MAÇ YAŞAM DÖNGÜSÜ
// ══════════════════════════════════════════════════════════════════════════

router.post("/matches/:matchId/start", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.match_start", orgIdOfMatch), async (req, res) => {
  try {
    const current = await prisma.broadcastMatch.findUnique({ where: { id: req.params.matchId }, select: { status: true, matchNo: true } });
    if (!current) return res.status(404).json({ success: false, message: "Maç bulunamadı" });
    matchState.assertTransition("start", current.status);
    const validation = await buildLobbyValidation(req.params.matchId);
    const force = req.body?.force === true;
    if (!validation.isValid && !force) {
      return res.status(409).json({
        success: false,
        code: "MATCH_NOT_READY",
        message: validation.noTeams
          ? "Maçta hiç takım yok — önce lobi eşleştirmesini yapın."
          : "Lobi eşleştirmesinde eksikler var. Düzeltin ya da uyarıyı kabul ederek yine de başlatın.",
        details: validation,
      });
    }
    const match = await matchState.transition(prisma, req.params.matchId, "start", { startedAt: new Date() });
    if (!validation.isValid) {
      await writeLog(req.user.id, "BROADCAST_MATCH_FORCE_START", "BroadcastMatch", match.id,
        `${req.user.username} → Maç ${match.matchNo} lobi uyarılarına rağmen başlatıldı`, req.ip, req.headers["user-agent"], null, validation);
    }
    await prisma.broadcastLiveMatchState.upsert({
      where: { broadcastMatchId: match.id },
      update: { activeScene: "live" },
      create: { broadcastMatchId: match.id, activeScene: "live" },
    });
    await snapshotMatchState(match.id, "MATCH_START");
    realtime.emitMatchState(getIo(req), match.tournamentId, { matchId: match.id, status: "LIVE", activeScene: "live" });
    notifyTournamentStaff(getIo(req), match.tournamentId, { level: "INFO", title: `Maç ${match.matchNo} başladı`, type: "BROADCAST_MATCH_STARTED" });
    res.json({ success: true, match });
  } catch (e) { handleErr(res, e); }
});

// Faz A (yayın motoru v2 şartnamesi bölüm 14) — maç duraklat/devam ettir. Sadece
// LIVE↔PAUSED arası geçiş; her yön kendi mevcut durumu doğrular (start/end
// ile AYNI desen: realtime.emitMatchState + notifyTournamentStaff).
router.post("/matches/:matchId/pause", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.match_pause", orgIdOfMatch), async (req, res) => {
  try {
    const match = await matchState.transition(prisma, req.params.matchId, "pause");
    realtime.emitMatchState(getIo(req), match.tournamentId, { matchId: match.id, status: "PAUSED" });
    notifyTournamentStaff(getIo(req), match.tournamentId, { level: "WARNING", title: `Maç ${match.matchNo} duraklatıldı`, type: "BROADCAST_MATCH_PAUSED" });
    res.json({ success: true, match });
  } catch (e) { handleErr(res, e); }
});

router.post("/matches/:matchId/resume", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.match_pause", orgIdOfMatch), async (req, res) => {
  try {
    const match = await matchState.transition(prisma, req.params.matchId, "resume");
    realtime.emitMatchState(getIo(req), match.tournamentId, { matchId: match.id, status: "LIVE" });
    notifyTournamentStaff(getIo(req), match.tournamentId, { level: "INFO", title: `Maç ${match.matchNo} devam ediyor`, type: "BROADCAST_MATCH_RESUMED" });
    res.json({ success: true, match });
  } catch (e) { handleErr(res, e); }
});

router.post("/matches/:matchId/end", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.match_end", orgIdOfMatch), async (req, res) => {
  try {
    // 2026-12-14 — önceden durum kontrolü yoktu: FINALIZED maç ENDED'a dönüp yeniden
    // finalize edilebiliyor ve takım puanları iki kez ekleniyordu.
    const match = await matchState.transition(prisma, req.params.matchId, "end", { endedAt: new Date() });
    realtime.emitMatchState(getIo(req), match.tournamentId, { matchId: match.id, status: "ENDED" });
    // 2026-12-15 (b1) — sahne akışı tanımlıysa maç bitince kendiliğinden başlar
    // (operatör herhangi bir sahneyi elle seçerse akış durur). body.playlist === false ile atlanır.
    let playlistStarted = false;
    if (req.body?.playlist !== false) {
      const opts = await require("../lib/broadcastOptions").get(match.tournamentId).catch(() => null);
      if (opts?.scenePlaylist?.length) {
        playlistStarted = await liveExtras.startPlaylist(getIo(req), match.id, opts.scenePlaylist).then(() => true).catch(() => false);
      }
    }
    notifyTournamentStaff(getIo(req), match.tournamentId, { level: "INFO", title: `Maç ${match.matchNo} bitti`, type: "BROADCAST_MATCH_ENDED" });
    res.json({ success: true, match, playlistStarted });
  } catch (e) { handleErr(res, e); }
});

router.post("/matches/:matchId/finalize", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.finalize_match", orgIdOfMatch), async (req, res) => {
  try {
    const match = await prisma.broadcastMatch.findUnique({ where: { id: req.params.matchId } });
    if (!match) return res.status(404).json({ success: false, message: "Maç bulunamadı" });
    await broadcastLock.assertResourceNotLockedByOther(req.params.matchId, "FINALIZATION", req.user.id);
    // 2026-12-22 (C5) — kesinleştirme öncesi denetim: kesin engel varsa durur; operatör force ile bilerek geçer (AdminLog)
    const verify = await require("../lib/broadcastVerify").verifyBeforeFinalize(req.params.matchId).catch(() => null);
    if (verify && !verify.ok) {
      if (!req.body?.force) return res.status(409).json({ success: false, code: "FINALIZE_CHECK_FAILED", message: "Kesinleştirmeden önce bakılması gerekenler var", details: verify });
      await writeLog(req.user.id, "BROADCAST_FINALIZE_FORCED", "BroadcastMatch", match.id, `${req.user.username} → denetim engeline rağmen kesinleştirdi: ${verify.blocking.map((b) => b.code).join(", ")}`, req.ip, req.headers["user-agent"], null, verify).catch(() => {});
    }
    await snapshotMatchState(req.params.matchId, "PRE_FINALIZE");

    const { standings, appliedDeltas, disputeWindowEndsAt } = await scoreEngine.finalizeMatch(req.params.matchId, req.user.id);
    await snapshotMatchState(req.params.matchId, "POST_FINALIZE");

    await writeLog(req.user.id, "BROADCAST_MATCH_FINALIZE", "BroadcastMatch", match.id,
      `${req.user.username} → Yayın maçı finalize edildi (Match ${match.matchNo}). İtiraz penceresi: ${disputeWindowEndsAt.toISOString()}`,
      req.ip, req.headers["user-agent"],
      null, appliedDeltas);

    realtime.emitLeaderboardUpdate(getIo(req), match.tournamentId, { matchId: match.id, standings });
    realtime.emitRankingShow(getIo(req), match.tournamentId, { matchId: match.id, scope: "match" });
    notifyTournamentStaff(getIo(req), match.tournamentId, {
      level: "SUCCESS", title: `Maç ${match.matchNo} sonuçları finalize edildi`,
      body: `İtiraz penceresi: ${disputeWindowEndsAt.toLocaleString("tr-TR")}`, type: "BROADCAST_MATCH_FINALIZED",
    });
    // 2026-12-22 (C1) — otomatik yönetmen: sonuçlar kesinleşince kazanan → maç sonucu → genel
    // sıralama → (ara) sahnelerini sırayla oynatır; operatör sahne seçerse durur. body.autoDirector === false ile atlanır.
    let autoDirectorStarted = false;
    if (req.body?.autoDirector !== false) {
      autoDirectorStarted = await require("../lib/broadcastAutoDirector").onFinalized(getIo(req), match.id).catch(() => false);
    }
    // 2026-12-22 (C4) — maç sonu Discord paylaşımı (arka planda; hata kesinleştirmeyi bozmaz)
    require("../lib/broadcastAutoPost").onMatchFinalized(match.id)
      .then((r) => r.sent && writeLog(req.user.id, "BROADCAST_AUTOPOST_SENT", "BroadcastMatch", match.id, `Maç ${match.matchNo} sonucu Discord'a gönderildi`, req.ip, req.headers["user-agent"]))
      .catch((e) => writeLog(req.user.id, "BROADCAST_AUTOPOST_FAILED", "BroadcastMatch", match.id, `Discord paylaşımı başarısız: ${String(e.message).slice(0, 160)}`, req.ip, req.headers["user-agent"]).catch(() => {}));
    res.json({ success: true, standings, appliedDeltas, disputeWindowEndsAt, autoDirectorStarted });
  } catch (e) { handleErr(res, e); }
});

router.post("/matches/:matchId/rollback", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.finalize_match", orgIdOfMatch), async (req, res) => {
  try {
    const { reason } = req.body;
    const match = await prisma.broadcastMatch.findUnique({ where: { id: req.params.matchId } });
    if (!match) return res.status(404).json({ success: false, message: "Maç bulunamadı" });
    await broadcastLock.assertResourceNotLockedByOther(req.params.matchId, "FINALIZATION", req.user.id);
    await snapshotMatchState(req.params.matchId, "PRE_ROLLBACK");

    const { reversedDeltas } = await scoreEngine.rollbackFinalizeMatch(req.params.matchId, req.user.id, reason);

    await writeLog(req.user.id, "BROADCAST_MATCH_ROLLBACK", "BroadcastMatch", match.id,
      `${req.user.username} → Finalize geri alındı. Sebep: ${reason}`,
      req.ip, req.headers["user-agent"],
      reversedDeltas, null);

    const standings = await scoreEngine.calculateStandings(req.params.matchId);
    realtime.emitLeaderboardUpdate(getIo(req), match.tournamentId, { matchId: match.id, standings });
    notifyTournamentStaff(getIo(req), match.tournamentId, {
      level: "CRITICAL", title: `Maç ${match.matchNo} — Finalize GERİ ALINDI`, body: `Sebep: ${reason}`, type: "BROADCAST_MATCH_ROLLBACK",
    });
    res.json({ success: true, reversedDeltas });
  } catch (e) { handleErr(res, e); }
});

router.post("/matches/:matchId/recalculate", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.finalize_match", orgIdOfMatch), async (req, res) => {
  try {
    // R2-9 (denetim bulgusu, ORTA): önceden maç durumuna hiç bakılmıyordu — zaten
    // FINALIZED (ödülü appliedDeltas snapshot'ından donmuş) bir maç bile puan
    // kurallarına göre üzerine yazılabiliyordu, Team.totalPoints/appliedDeltas ile
    // sessizce ayrışıp audit izi de bırakmıyordu. Kod tabanının kendi kuralıyla
    // ("finalize sonrası değişiklik sadece rollback+yeniden-finalize ile olur")
    // tutarlı hale getirildi.
    const match = await prisma.broadcastMatch.findUnique({ where: { id: req.params.matchId }, select: { status: true, tournamentId: true } });
    if (!match) return res.status(404).json({ success: false, message: "Maç bulunamadı" });
    // 2026-12-16 (kullanıcı: "skorlar hiçbir zaman kilitlenmesin") — kesinleşmiş maçta da
    // yeniden hesaplanır; site toplamlarına yalnız fark yazılır (resyncFinalizedTotals, AdminLog'lu).
    if (match.status === "FINALIZING") {
      return res.status(409).json({ success: false, message: "Sonuç şu an kesinleştiriliyor; birkaç saniye sonra tekrar deneyin." });
    }

    const standings = await scoreEngine.calculateMatchPoints(req.params.matchId);
    const sync = await scoreEngine.resyncFinalizedTotals(req.params.matchId);
    if (sync.synced && sync.changes.length) {
      await writeLog(req.user.id, "BROADCAST_FINALIZED_RESYNC", "BroadcastMatch", req.params.matchId, `Kesinleşmiş maç yeniden hesaplandı; site toplamlarına fark yazıldı (${sync.changes.length} takım)`, req.ip, req.headers["user-agent"], null, sync.changes).catch(() => {});
    }
    realtime.emitLeaderboardUpdate(getIo(req), match.tournamentId, { matchId: req.params.matchId, standings });
    res.json({ success: true, standings });
  } catch (e) { handleErr(res, e); }
});

// ══════════════════════════════════════════════════════════════════════════
// İNCELEME, ÇAKIŞMA, GERİ ALMA (2026-12-14 — engine.txt bölüm 14/17/42)
// ══════════════════════════════════════════════════════════════════════════

// GET /matches/:id/review — kesinleştirmeden önce kontrol listesi + çakışmalar + puan tablosu.
// 2026-12-22 (C3/C5) — kesinleştirme öncesi denetim + gözlemci sayaç karşılaştırması (salt okunur)
router.get("/matches/:matchId/verify", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.view", orgIdOfMatch), async (req, res) => {
  try { res.json({ success: true, verify: await require("../lib/broadcastVerify").verifyBeforeFinalize(req.params.matchId) }); } catch (e) { handleErr(res, e); }
});
router.get("/matches/:matchId/review", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.view", orgIdOfMatch), async (req, res) => {
  try {
    const review = await scoreEngine.reviewMatch(req.params.matchId);
    res.json({ success: true, review });
  } catch (e) { handleErr(res, e); }
});

// POST /matches/:id/review — ENDED → REVIEW (inceleme aşaması). /reopen geri döndürür.
for (const action of ["review", "reopen"]) {
  router.post(`/matches/:matchId/${action}`, protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.finalize_match", orgIdOfMatch), async (req, res) => {
    try {
      const match = await matchState.transition(prisma, req.params.matchId, action);
      await writeLog(req.user.id, action === "review" ? "BROADCAST_MATCH_REVIEW" : "BROADCAST_MATCH_REOPEN", "BroadcastMatch", match.id,
        `${req.user.username} → Maç ${match.matchNo} ${action === "review" ? "incelemeye alındı" : "incelemeden çıkarıldı"}`, req.ip, req.headers["user-agent"]);
      realtime.emitMatchState(getIo(req), match.tournamentId, { matchId: match.id, status: match.status });
      res.json({ success: true, match });
    } catch (e) { handleErr(res, e); }
  });
}

router.get("/matches/:matchId/score-conflicts", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.view", orgIdOfMatch), async (req, res) => {
  try {
    const conflicts = await scoreEngine.listScoreConflicts(req.params.matchId);
    res.json({ success: true, conflicts });
  } catch (e) { handleErr(res, e); }
});

router.post("/matches/:matchId/score-conflicts/:matchTeamId/resolve", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.edit_score", orgIdOfMatch), async (req, res) => {
  try {
    const { matchId, matchTeamId } = req.params;
    await broadcastLock.assertResourceNotLockedByOther(matchId, "SCORE_EDITING", req.user.id);
    const { choice, reason } = req.body || {};
    const match = await prisma.broadcastMatch.findUnique({ where: { id: matchId }, select: { tournamentId: true } });
    if (!match) return res.status(404).json({ success: false, message: "Maç bulunamadı" });
    await snapshotMatchState(matchId, "PRE_MANUAL_EDIT");
    const { standings, before, after } = await scoreEngine.resolveScoreConflict(matchId, matchTeamId, { choice, reason, createdBy: req.user.id });
    await writeLog(req.user.id, "BROADCAST_SCORE_CONFLICT_RESOLVED", "BroadcastMatchTeam", matchTeamId,
      `${req.user.username} → Kill çakışması çözüldü: ${choice === "SOURCE" ? "kaynak değer seçildi" : "manuel değer korundu"}. Sebep: ${reason}`,
      req.ip, req.headers["user-agent"], before, after && { kills: after.kills, manualKillDelta: after.manualKillDelta, totalPoints: after.totalPoints });
    realtime.emitLeaderboardUpdate(getIo(req), match.tournamentId, { matchId, standings });
    res.json({ success: true, standings });
  } catch (e) { handleErr(res, e); }
});

// Skor olay geçmişi (geri alma listesi): son 200 olay, yeni → eski.
router.get("/matches/:matchId/score-events", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.view", orgIdOfMatch), async (req, res) => {
  try {
    const events = await prisma.broadcastMatchEvent.findMany({
      where: { broadcastMatchId: req.params.matchId },
      orderBy: { createdAt: "desc" },
      take: 200,
    });
    res.json({
      success: true,
      events: events.map((e) => ({
        id: e.id, eventType: e.eventType, teamId: e.teamId, playerId: e.playerId, targetTeamId: e.targetTeamId,
        pointsDelta: e.pointsDelta, reason: e.reason, payload: (() => { try { return JSON.parse(e.payloadJson || "{}"); } catch { return {}; } })(),
        createdBy: e.createdBy, createdAt: e.createdAt,
        revertedAt: e.revertedAt, revertedBy: e.revertedBy, revertReason: e.revertReason,
        canRevert: scoreEngine.REVERTIBLE_EVENT_TYPES.includes(e.eventType) && !e.revertedAt,
      })),
    });
  } catch (e) { handleErr(res, e); }
});

router.post("/matches/:matchId/score-events/:eventId/revert", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.edit_score", orgIdOfMatch), async (req, res) => {
  try {
    const { matchId, eventId } = req.params;
    await broadcastLock.assertResourceNotLockedByOther(matchId, "SCORE_EDITING", req.user.id);
    const match = await prisma.broadcastMatch.findUnique({ where: { id: matchId }, select: { tournamentId: true } });
    if (!match) return res.status(404).json({ success: false, message: "Maç bulunamadı" });
    const reason = req.body?.reason;
    await snapshotMatchState(matchId, "PRE_MANUAL_EDIT");
    const { standings, event } = await scoreEngine.revertScoreEvent(matchId, eventId, { reason, revertedBy: req.user.id });
    const team = standings.find((s) => s.id === event.teamId);
    await writeLog(req.user.id, `BROADCAST_REVERT_${event.eventType}`, "BroadcastMatchTeam", event.teamId,
      `${req.user.username} → ${event.eventType} geri alındı (${team?.teamNameSnapshot || "takım"}). Sebep: ${reason}`,
      req.ip, req.headers["user-agent"], { eventId }, team && { placement: team.placement, kills: team.kills, penaltyPoints: team.penaltyPoints, totalPoints: team.totalPoints });
    realtime.emitLeaderboardUpdate(getIo(req), match.tournamentId, { matchId, standings });
    notifyTournamentStaff(getIo(req), match.tournamentId, {
      level: "WARNING", title: `${team?.teamNameSnapshot || "Bir takım"} — ${event.eventType} geri alındı`, body: reason, type: "BROADCAST_REVERT",
    });
    res.json({ success: true, standings });
  } catch (e) { handleErr(res, e); }
});

// ══════════════════════════════════════════════════════════════════════════
// CANLI OLAYLAR (kill / placement / manual adjustment)
// ══════════════════════════════════════════════════════════════════════════

router.post("/matches/:matchId/events", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.edit_score", orgIdOfMatch), async (req, res) => {
  try {
    const { matchId } = req.params;
    const match = await prisma.broadcastMatch.findUnique({ where: { id: matchId } });
    if (!match) return res.status(404).json({ success: false, message: "Maç bulunamadı" });
    await broadcastLock.assertNotLockedByOther(matchId, req.user.id);
    await broadcastLock.assertResourceNotLockedByOther(matchId, "SCORE_EDITING", req.user.id);
    await maybeIntervalSnapshot(matchId);

    const {
      eventType, killerTeamId, killerPlayerId, victimTeamId, victimPlayerId, teamId, placement, killsDelta,
      bonusPointsDelta, reason, penaltyPoints, idempotencyKey,
    } = req.body;

    const validationError = firstRangeError([
      [placement, 1, 100, "placement"],
      [killsDelta, -1000, 1000, "killsDelta"],
      [bonusPointsDelta, -100000, 100000, "bonusPointsDelta"],
      [penaltyPoints, 0, 100000, "penaltyPoints"],
    ]);
    if (validationError) return res.status(400).json({ success: false, message: validationError });

    let standings;
    if (eventType === "KILL") {
      standings = await scoreEngine.applyKillEvent(matchId, {
        killerTeamId, killerPlayerId, victimTeamId, victimPlayerId, createdBy: req.user.id, idempotencyKey,
      });
      realtime.emitKillfeedAdd(getIo(req), match.tournamentId, { matchId, killerTeamId, killerPlayerId, victimTeamId, victimPlayerId });
    } else if (eventType === "PLACEMENT") {
      standings = await scoreEngine.applyPlacement(matchId, teamId, placement, req.user.id, idempotencyKey);
    } else if (eventType === "MANUAL_ADJUSTMENT") {
      // Aşama 11 — tam before/after audit snapshot (önceden sadece delta metin
      // olarak loglanıyordu). Skor engine çağrısından ÖNCE takımın anlık
      // görüntüsü alınır, standings dönünce SONRAsıyla karşılaştırılır.
      const beforeTeam = await prisma.broadcastMatchTeam.findUnique({ where: { id: teamId } });
      await snapshotMatchState(matchId, "PRE_MANUAL_EDIT");
      standings = await scoreEngine.applyManualAdjustment(matchId, teamId, { killsDelta, bonusPointsDelta, placement, reason, createdBy: req.user.id, idempotencyKey });
      const afterTeam = standings.find((s) => s.id === teamId);
      await writeLog(req.user.id, "BROADCAST_MANUAL_ADJUSTMENT", "BroadcastMatchTeam", teamId,
        `${req.user.username} → Manuel düzeltme: ${reason} (killsDelta=${killsDelta ?? 0}, bonusPointsDelta=${bonusPointsDelta ?? 0}, placement=${placement ?? "—"})`,
        req.ip, req.headers["user-agent"],
        beforeTeam && { kills: beforeTeam.kills, placement: beforeTeam.placement, totalPoints: beforeTeam.totalPoints, penaltyPoints: beforeTeam.penaltyPoints },
        afterTeam && { kills: afterTeam.kills, placement: afterTeam.placement, totalPoints: afterTeam.totalPoints, penaltyPoints: afterTeam.penaltyPoints });
    } else if (scoreEngine.DQ_EVENT_TYPES.includes(eventType)) {
      const beforeTeam = await prisma.broadcastMatchTeam.findUnique({ where: { id: teamId } });
      standings = await scoreEngine.applyDisqualification(matchId, teamId, {
        type: eventType, penaltyPoints, reason, createdBy: req.user.id, idempotencyKey,
      });
      const afterTeam = standings.find((s) => s.id === teamId);
      await writeLog(req.user.id, `BROADCAST_${eventType}`, "BroadcastMatchTeam", teamId,
        `${req.user.username} → ${eventType}: ${reason}${eventType === "PENALTY" ? ` (-${penaltyPoints} puan)` : ""}`,
        req.ip, req.headers["user-agent"],
        beforeTeam && { kills: beforeTeam.kills, placement: beforeTeam.placement, totalPoints: beforeTeam.totalPoints, penaltyPoints: beforeTeam.penaltyPoints, isEliminated: beforeTeam.isEliminated },
        afterTeam && { kills: afterTeam.kills, placement: afterTeam.placement, totalPoints: afterTeam.totalPoints, penaltyPoints: afterTeam.penaltyPoints, isEliminated: afterTeam.isEliminated });
      // yayın motoru şartnamesi madde 23 — "Kritik skor değişikliği yapıldı" bildirimi.
      notifyTournamentStaff(getIo(req), match.tournamentId, {
        level: "WARNING", title: `${beforeTeam?.teamNameSnapshot || "Bir takım"} — ${eventType}`, body: reason,
        type: `BROADCAST_${eventType}`,
      });
    } else {
      return res.status(400).json({ success: false, message: "Geçersiz eventType (KILL | PLACEMENT | MANUAL_ADJUSTMENT | DISQUALIFICATION | WALKOVER | PENALTY)" });
    }

    realtime.emitLeaderboardUpdate(getIo(req), match.tournamentId, { matchId, standings });
    // 2026-12-16 — kesinleşmiş maçta düzeltme (kilit yok): iz + genel sıralama ekranları tazelensin
    if (match.status === "FINALIZED" || match.status === "CANCELLED") {
      await writeLog(req.user.id, "BROADCAST_FINALIZED_EDIT", "BroadcastMatch", matchId,
        `${req.user.username} → Kesinleşmiş Maç ${match.matchNo} düzeltildi: ${eventType}${reason ? ` — ${reason}` : ""} (site toplamlarına yalnız fark yazıldı)`,
        req.ip, req.headers["user-agent"]).catch(() => {});
      realtime.emitRosterChanged(getIo(req), match.tournamentId, { allMatches: true });
    }

    res.json({ success: true, standings });
  } catch (e) { handleErr(res, e); }
});

// ══════════════════════════════════════════════════════════════════════════
// PUBG VERİ MERKEZİ (Faz 1 — PUBG Adapter mimarisi, yayın motoru şartnamesi madde 1)
// Gerçek PCOB bağlantı bilgisi verilmediği için sadece MOCK/MANUAL/REPLAY_FILE
// gerçekten çalışır; OFFICIAL_PCOB bir stub'tır (bkz. lib/pubgAdapters/).
// ══════════════════════════════════════════════════════════════════════════

router.get("/matches/:matchId/data-source", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.view", orgIdOfMatch), async (req, res) => {
  try {
    const dataSource = await adapterManager.getStatus(req.params.matchId);
    res.json({ success: true, dataSource: dataSource || null });
  } catch (e) { handleErr(res, e); }
});

router.get("/matches/:matchId/data-source/raw-events", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.view_logs", orgIdOfMatch), async (req, res) => {
  try {
    const take = Math.min(parseInt(req.query.limit) || 50, 200);
    const events = await prisma.broadcastRawEvent.findMany({
      where: { broadcastMatchId: req.params.matchId },
      orderBy: { receivedAt: "desc" },
      take,
    });
    res.json({ success: true, events });
  } catch (e) { handleErr(res, e); }
});

async function connectDataSource(req, res, adapterType, config) {
  const match = await prisma.broadcastMatch.findUnique({ where: { id: req.params.matchId } });
  if (!match) return res.status(404).json({ success: false, message: "Maç bulunamadı" });
  if (!ADAPTER_TYPES.includes(adapterType)) {
    return res.status(400).json({ success: false, message: `Geçersiz adapterType (${ADAPTER_TYPES.join(" | ")})` });
  }
  const [teamCount, playerCount] = await Promise.all([
    prisma.broadcastMatchTeam.count({ where: { broadcastMatchId: req.params.matchId } }),
    prisma.broadcastMatchPlayer.count({ where: { broadcastMatchId: req.params.matchId } }),
  ]);
  try {
    const result = await adapterManager.connect(req.params.matchId, {
      adapterType, config, io: getIo(req), tournamentId: match.tournamentId, teamCount, playerCount,
    });
    const dataSource = await adapterManager.getStatus(req.params.matchId);
    res.json({ success: true, ...result, dataSource });
  } catch (e) { handleErr(res, e, "Veri kaynağına bağlanılamadı"); }
}

router.post("/matches/:matchId/data-source/connect", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.manage_data_source", orgIdOfMatch), async (req, res) => {
  const { adapterType, config } = req.body;
  await connectDataSource(req, res, adapterType, config);
});

// Kısayol — spec madde 1 "Mock maç başlat" kontrolü.
router.post("/matches/:matchId/data-source/mock-start", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.manage_data_source", orgIdOfMatch), async (req, res) => {
  await connectDataSource(req, res, "MOCK", { tickMs: req.body.tickMs });
});

// Kısayol — spec madde 1 "Replay dosyası oynat" kontrolü. sourceMatchId
// (replay edilecek, daha önce ham event biriktirmiş başka bir BroadcastMatch)
// zorunlu.
router.post("/matches/:matchId/data-source/replay", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.manage_data_source", orgIdOfMatch), async (req, res) => {
  if (!req.body.sourceMatchId) return res.status(400).json({ success: false, message: "sourceMatchId zorunlu" });
  await connectDataSource(req, res, "REPLAY_FILE", { sourceMatchId: req.body.sourceMatchId, speed: req.body.speed });
});

router.post("/matches/:matchId/data-source/disconnect", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.manage_data_source", orgIdOfMatch), async (req, res) => {
  try {
    await adapterManager.disconnect(req.params.matchId);
    res.json({ success: true });
  } catch (e) { handleErr(res, e); }
});

router.post("/matches/:matchId/data-source/reconnect", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.manage_data_source", orgIdOfMatch), async (req, res) => {
  try {
    const match = await prisma.broadcastMatch.findUnique({ where: { id: req.params.matchId } });
    if (!match) return res.status(404).json({ success: false, message: "Maç bulunamadı" });
    const result = await adapterManager.reconnect(req.params.matchId, { io: getIo(req), tournamentId: match.tournamentId });
    const dataSource = await adapterManager.getStatus(req.params.matchId);
    res.json({ success: true, ...result, dataSource });
  } catch (e) { handleErr(res, e, "Yeniden bağlanılamadı"); }
});

router.post("/matches/:matchId/data-source/pause", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.manage_data_source", orgIdOfMatch), async (req, res) => {
  try {
    await adapterManager.pause(req.params.matchId);
    res.json({ success: true });
  } catch (e) { handleErr(res, e); }
});

// ══════════════════════════════════════════════════════════════════════════
// SİSTEM SAĞLIK PANELİ (Faz 5 — yayın motoru şartnamesi madde 21). Tek ekranda backend/
// DB/WebSocket/PUBG Adapter/OBS Bridge/overlay token durumunu toplar — hiçbir
// yeni durum tablosu İCAT EDİLMEDİ, Faz 1-3'te zaten yazılan BroadcastDataSource/
// BroadcastObsBridge/BroadcastOverlayToken'dan okunuyor.
// ══════════════════════════════════════════════════════════════════════════

router.get("/matches/:matchId/health", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.view", orgIdOfMatch), async (req, res) => {
  try {
    const match = await prisma.broadcastMatch.findUnique({ where: { id: req.params.matchId }, select: { tournamentId: true } });
    if (!match) return res.status(404).json({ success: false, message: "Maç bulunamadı" });

    let database = "OK";
    try {
      await prisma.$queryRaw`SELECT 1`;
    } catch {
      database = "FAILED";
    }

    const io = getIo(req);
    let websocketClients = null;
    try {
      websocketClients = io ? (io.of("/broadcast").adapter.rooms.get(match.tournamentId)?.size ?? 0) : null;
    } catch {
      websocketClients = null;
    }

    const [dataSource, obsBridges, overlayTokens] = await Promise.all([
      prisma.broadcastDataSource.findUnique({ where: { broadcastMatchId: req.params.matchId } }),
      prisma.broadcastObsBridge.findMany({
        where: { tournamentId: match.tournamentId },
        select: { id: true, label: true, connectionStatus: true, obsVersion: true, lastHeartbeatAt: true, revokedAt: true },
      }),
      prisma.broadcastOverlayToken.findMany({
        where: { tournamentId: match.tournamentId },
        select: { revokedAt: true, expiresAt: true, lastUsedAt: true },
      }),
    ]);

    const now = Date.now();
    const overlaySummary = overlayTokens.reduce(
      (acc, t) => {
        if (t.revokedAt) acc.revoked++;
        else if (t.expiresAt && t.expiresAt.getTime() < now) acc.expired++;
        else acc.active++;
        return acc;
      },
      { active: 0, expired: 0, revoked: 0 }
    );

    res.json({
      success: true,
      health: {
        backend: "OK",
        database,
        websocketClients,
        dataSource: dataSource || null,
        obsBridges: obsBridges.filter((b) => !b.revokedAt),
        overlayTokens: overlaySummary,
        checkedAt: new Date().toISOString(),
      },
    });
  } catch (e) { handleErr(res, e); }
});

router.post("/matches/:matchId/data-source/resume", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.manage_data_source", orgIdOfMatch), async (req, res) => {
  try {
    await adapterManager.resume(req.params.matchId);
    res.json({ success: true });
  } catch (e) { handleErr(res, e); }
});

// ── Yapay zekâ gözlemci (2026-12-15) — bkz. lib/broadcastVision.js ─────────
// Okuyucu (gözlemci bilgisayarındaki tarayıcı) oyun görüntüsünü yerelde okur ve
// yalnız sonuçlarını gönderir. Gönderme = veri kaynağı yönetimi yetkisi,
// onay/red = skor düzenleme yetkisi.
const vision = require("../lib/broadcastVision");

router.get("/matches/:matchId/vision/status", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.view", orgIdOfMatch), async (req, res) => {
  try {
    res.json({ success: true, status: vision.readerStatus(req.params.matchId), check: await require("../lib/broadcastVerify").counterCheck(req.params.matchId).catch(() => null) });
  } catch (e) { handleErr(res, e); }
});

// 2026-12-19 — canlı harita akışı (bkz. lib/broadcastMapFeed.js): yayınlama anahtarı + durum
const mapFeed = require("../lib/broadcastMapFeed");
router.post("/matches/:matchId/map-feed/key", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.manage_data_source", orgIdOfMatch), async (req, res) => {
  try {
    const m = await prisma.broadcastMatch.findUnique({ where: { id: req.params.matchId }, select: { id: true, tournamentId: true } });
    if (!m) return res.status(404).json({ success: false, message: "Maç bulunamadı" });
    const ch = mapFeed.cleanChannel(req.body?.channel);
    const st = mapFeed.status(m.id);
    if (!(ch === "match" ? st.match : st).live) await audit(req, "BROADCAST_MAP_FEED", m.id, ch === "match" ? "Canlı maç görüntüsü aktarımı başlatıldı" : "Canlı harita aktarımı başlatıldı");
    res.json({ success: true, key: mapFeed.issueKey({ matchId: m.id, tournamentId: m.tournamentId, userId: req.user.id, ch }) });
  } catch (e) { handleErr(res, e); }
});
router.get("/matches/:matchId/map-feed/status", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.view", orgIdOfMatch), (req, res) => {
  res.json({ success: true, ...mapFeed.status(req.params.matchId) });
});

router.post("/matches/:matchId/vision/state", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.manage_data_source", orgIdOfMatch), async (req, res) => {
  try {
    const r = await vision.recordState(req.params.matchId, req.body || {}, { io: getIo(req), user: req.user });
    res.json({ success: true, ...r });
  } catch (e) { handleErr(res, e); }
});

router.post("/matches/:matchId/vision/kill", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.manage_data_source", orgIdOfMatch), async (req, res) => {
  try {
    const r = await vision.recordKill(req.params.matchId, req.body || {}, { io: getIo(req), user: req.user });
    res.json({ success: true, ...r });
  } catch (e) { handleErr(res, e); }
});

router.get("/matches/:matchId/vision/kills", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.view", orgIdOfMatch), async (req, res) => {
  try {
    res.json({ success: true, kills: await vision.listKills(req.params.matchId) });
  } catch (e) { handleErr(res, e); }
});

router.post("/matches/:matchId/vision/kills/:eventId/approve", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.edit_score", orgIdOfMatch), async (req, res) => {
  try {
    await vision.approveKill(req.params.matchId, req.params.eventId, req.user, { io: getIo(req) });
    res.json({ success: true });
  } catch (e) { handleErr(res, e); }
});

router.post("/matches/:matchId/vision/kills/:eventId/reject", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.edit_score", orgIdOfMatch), async (req, res) => {
  try {
    await vision.rejectKill(req.params.matchId, req.params.eventId, req.user, req.body?.reason, { io: getIo(req) });
    await writeLog(req.user.id, "BROADCAST_VISION_KILL_REJECT", "BroadcastMatchEvent", req.params.eventId,
      `${req.user.username} yapay zekâ vuruşunu reddetti: ${req.body?.reason || "Yapay zekâ yanlış okudu"}`, req.ip, req.headers["user-agent"]);
    res.json({ success: true });
  } catch (e) { handleErr(res, e); }
});

router.post("/matches/:matchId/vision/match-finished", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.control_scene", orgIdOfMatch), async (req, res) => {
  try {
    const r = await vision.matchFinished(req.params.matchId, req.body || {}, { io: getIo(req), user: req.user, writeLog, req });
    res.json({ success: true, ...r });
  } catch (e) { handleErr(res, e); }
});

router.post("/matches/:matchId/vision/reset-finished", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.control_scene", orgIdOfMatch), async (req, res) => {
  try {
    vision.resetFinished(req.params.matchId);
    res.json({ success: true });
  } catch (e) { handleErr(res, e); }
});

// ── Faz 2 — Data Collector token yönetimi (overlay token ile AYNI desen,
// bkz. lib/collectorToken.service.js) ────────────────────────────────────
router.post("/tournaments/:tournamentId/collector-token", protect, requireOrgScoped(orgIdOfTournament), requireBroadcastPermission("broadcast.manage_data_source", orgIdOfTournament), async (req, res) => {
  try {
    const result = await collectorTokenService.createCollectorToken(req.params.tournamentId, req.user.id, req.body.label);
    res.json({ success: true, ...result });
  } catch (e) { handleErr(res, e); }
});

// Yol haritası Faz 6, #36 "Genel Canlı Veri Girişi Webhook" — DÜZELTME:
// bu route eskiden `...staffChain` (SADECE platform rolü) kullanıyordu,
// POST/DELETE'in kullandığı `requireBroadcastPermission` fallback'i (org
// OWNER'ının aktivasyonda otomatik aldığı yetki) YOKTU — GET .../sponsors'ta
// bulunanla AYNI bug (bkz. o route'un yanındaki not): org OWNER'ı token
// OLUŞTURABİLİYOR/SİLEBİLİYOR ama LİSTELEYEMİYORDU (frontend'de
// PubgDataCenterPanel.js'in sessizce yutulan bir 403'ü). Düzeltildi.
router.get("/tournaments/:tournamentId/collector-tokens", protect, requireOrgScoped(orgIdOfTournament), requireBroadcastPermission("broadcast.manage_data_source", orgIdOfTournament), async (req, res) => {
  try {
    const tokens = await collectorTokenService.listCollectorTokens(req.params.tournamentId);
    res.json({ success: true, tokens });
  } catch (e) { handleErr(res, e); }
});

router.delete("/tournaments/:tournamentId/collector-tokens/:tokenId", protect, requireOrgScoped(orgIdOfTournament), requireBroadcastPermission("broadcast.manage_data_source", orgIdOfTournament), async (req, res) => {
  try {
    const ok = await collectorTokenService.revokeCollectorToken(req.params.tokenId, req.params.tournamentId);
    if (!ok) return res.status(404).json({ success: false, message: "Token bulunamadı" });
    res.json({ success: true });
  } catch (e) { handleErr(res, e); }
});

// PATCH /api/broadcast/admin/collector-tokens/:tokenId/approval — Yol
// Haritası Faz 6, #36 "Admin: Kaynak onaylama". strictAdminOnly (org OWNER
// DEĞİL — kendi kendine onay geri alamamalı, harici bir denetim olmalı).
router.patch("/admin/collector-tokens/:tokenId/approval", protect, strictAdminOnly, async (req, res) => {
  try {
    const token = await collectorTokenService.setCollectorTokenApproval(req.params.tokenId, !!req.body.approved, req.user.id);
    await writeLog(req.user.id, "SET_COLLECTOR_TOKEN_APPROVAL", "BroadcastCollectorToken", token.id, { isApproved: token.isApproved });
    res.json({ success: true, token: { id: token.id, isApproved: token.isApproved } });
  } catch (e) {
    if (e.code === "P2025") return res.status(404).json({ success: false, message: "Token bulunamadı" });
    handleErr(res, e);
  }
});

// ── Faz 2 — Data Collector ingest/heartbeat. Admin oturumu (cookie) DEĞİL,
// collector token (Authorization: Bearer) ile korunur — PCOB bilgisayarındaki
// ayrı süreç bir kullanıcı hesabı gerektirmeden veri gönderebilsin diye.
// Masaüstü uygulaması Faz M-A — aynı Bearer header, İKİ farklı credential tipini de
// kabul eder: eski bağımsız collector token VEYA yeni birleşik device secret
// (masaüstü uygulaması). Önce collector token denenir (mevcut davranış AYNEN
// korunur), o başarısız olursa device secret denenir — hiçbir mevcut
// entegrasyon etkilenmez, sadece yeni bir alternatif eklenir.
async function requireCollectorToken(req, res, next) {
  try {
    const authHeader = req.headers.authorization || "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : null;
    if (!token) return res.status(401).json({ success: false, message: "Collector token gerekli (Authorization: Bearer ...)" });
    let result = await collectorTokenService.verifyCollectorToken(token);
    if (!result) {
      const deviceResult = await deviceAuthService.verifyDeviceSecret(token);
      if (deviceResult) result = { tournamentId: deviceResult.tournamentId };
    }
    if (!result) return res.status(401).json({ success: false, message: "Geçersiz veya iptal edilmiş collector token" });
    const match = await prisma.broadcastMatch.findUnique({ where: { id: req.params.matchId }, select: { tournamentId: true } });
    if (!match) return res.status(404).json({ success: false, message: "Maç bulunamadı" });
    if (match.tournamentId !== result.tournamentId) {
      return res.status(403).json({ success: false, message: "Bu token bu maç için geçerli değil" });
    }
    req.collectorTournamentId = result.tournamentId;
    next();
  } catch (e) { handleErr(res, e); }
}

// Toplu event gönderimi — collector yerel kuyruğunu belirli aralıklarla flush
// eder, tek tek istek yerine batch gönderir. Her event kendi sourceEventId'siyle
// dedupe edilir (adapterManager.ingestNormalizedEvent), batch içinde biri
// başarısız olsa bile diğerleri işlenmeye devam eder.
router.post("/matches/:matchId/collector/events", broadcastCollectorIngestLimiter, requireCollectorToken, async (req, res) => {
  try {
    const events = Array.isArray(req.body.events) ? req.body.events : [req.body];
    if (!events.length) return res.status(400).json({ success: false, message: "events zorunlu" });
    for (const e of events) {
      if (!e.eventType || !e.sourceEventId) {
        return res.status(400).json({ success: false, message: "Her event için eventType ve sourceEventId zorunlu" });
      }
    }
    const results = await adapterManager.ingestFromCollector(req.params.matchId, req.collectorTournamentId, events, getIo(req));
    res.json({ success: true, processed: results.length, duplicates: results.filter((r) => r.duplicate).length });
  } catch (e) { handleErr(res, e); }
});

router.post("/matches/:matchId/collector/heartbeat", broadcastCollectorIngestLimiter, requireCollectorToken, async (req, res) => {
  try {
    await adapterManager.heartbeatFromCollector(req.params.matchId, {
      pendingCount: req.body.pendingCount,
      collectorVersion: req.body.collectorVersion,
    });
    res.json({ success: true });
  } catch (e) { handleErr(res, e); }
});

// ══════════════════════════════════════════════════════════════════════════
// OBS BRIDGE (Faz 3 — güvenli/sunucu-taraflı OBS kontrolü, yayın motoru şartnamesi
// madde 3). Bridge token gerçek zamanlı bir socket.io bağlantısını (bkz.
// socket/broadcast.js) yetkilendirir; buradaki HTTP uçları SADECE token
// yönetimi + panelden bridge'e komut GÖNDERME (relay) içindir — bridge'in
// kendisi HTTP değil, socket üzerinden konuşur.
// ══════════════════════════════════════════════════════════════════════════

router.post("/tournaments/:tournamentId/obs-bridge-token", protect, requireOrgScoped(orgIdOfTournament), requireBroadcastPermission("broadcast.obs_bridge_manage", orgIdOfTournament), async (req, res) => {
  try {
    const result = await obsBridgeTokenService.createBridgeToken(req.params.tournamentId, req.user.id, req.body.label);
    res.json({ success: true, ...result });
  } catch (e) { handleErr(res, e); }
});

// Yol haritası Faz 6, #36 — aynı yaygın düzeltme (bkz. GET .../sponsors ve
// .../collector-tokens'taki dosya başı notları): bu ve aşağıdaki tüm
// `...staffChain`li GET route'ları org OWNER'ının kendi yazdığı kaynağı
// OKUYAMAMASINA yol açıyordu, ilgili write route'un kullandığı AYNI
// `requireBroadcastPermission` iznine geçirildi.
router.get("/tournaments/:tournamentId/obs-bridges", protect, requireOrgScoped(orgIdOfTournament), requireBroadcastPermission("broadcast.obs_bridge_manage", orgIdOfTournament), async (req, res) => {
  try {
    const bridges = await obsBridgeTokenService.listBridges(req.params.tournamentId);
    res.json({
      success: true,
      bridges: bridges.map((b) => ({
        ...b,
        scenes: b.scenesJson ? JSON.parse(b.scenesJson) : [],
        sources: b.sourcesJson ? JSON.parse(b.sourcesJson) : [],
      })),
    });
  } catch (e) { handleErr(res, e); }
});

router.delete("/tournaments/:tournamentId/obs-bridges/:bridgeId", protect, requireOrgScoped(orgIdOfTournament), requireBroadcastPermission("broadcast.obs_bridge_manage", orgIdOfTournament), async (req, res) => {
  try {
    const ok = await obsBridgeTokenService.revokeBridgeToken(req.params.bridgeId, req.params.tournamentId);
    if (!ok) return res.status(404).json({ success: false, message: "Bridge bulunamadı" });
    res.json({ success: true });
  } catch (e) { handleErr(res, e); }
});

// ══════════════════════════════════════════════════════════════════════════
// MASAÜSTÜ — Faz M-A (birleşik cihaz eşleştirme, masaüstü şartnamesi).
// Mevcut obs-bridge-token/collector-token uçlarının İKİSİNE de dokunulmadı —
// bu, masaüstü uygulamasının kurulum sihirbazında TEK bir kodla hem OBS
// uzaktan kontrolünü hem PUBG veri toplamayı etkinleştirdiği PARALEL bir yol.
// ══════════════════════════════════════════════════════════════════════════
router.post("/tournaments/:tournamentId/devices", protect, requireOrgScoped(orgIdOfTournament), requireBroadcastPermission("broadcast.device_manage", orgIdOfTournament), async (req, res) => {
  try {
    const result = await deviceAuthService.issueDevice(req.params.tournamentId, req.user.id, req.body.label);
    await writeLog(req.user.id, "BROADCAST_DEVICE_ISSUE", "Tournament", req.params.tournamentId,
      `${req.user.username} → Masaüstü cihaz eşleştirme kodu üretildi${req.body.label ? ` (${req.body.label})` : ""}`, req.ip, req.headers["user-agent"]);
    // secret sadece BU yanıtta bir kez döner — bir daha asla okunamaz
    res.json({ success: true, ...result });
  } catch (e) { handleErr(res, e); }
});

router.get("/tournaments/:tournamentId/devices", protect, requireOrgScoped(orgIdOfTournament), requireBroadcastPermission("broadcast.device_manage", orgIdOfTournament), async (req, res) => {
  try {
    const devices = await deviceAuthService.listDevices(req.params.tournamentId);
    res.json({ success: true, devices });
  } catch (e) { handleErr(res, e); }
});

router.delete("/tournaments/:tournamentId/devices/:deviceId", protect, requireOrgScoped(orgIdOfTournament), requireBroadcastPermission("broadcast.device_manage", orgIdOfTournament), async (req, res) => {
  try {
    const ok = await deviceAuthService.revokeDevice(req.params.deviceId, req.params.tournamentId);
    if (!ok) return res.status(404).json({ success: false, message: "Cihaz bulunamadı" });
    await writeLog(req.user.id, "BROADCAST_DEVICE_REVOKE", "Tournament", req.params.tournamentId,
      `${req.user.username} → Masaüstü cihazı iptal edildi`, req.ip, req.headers["user-agent"]);
    res.json({ success: true });
  } catch (e) { handleErr(res, e); }
});

// Panelden bridge'e komut gönderir (sahne değiştir/kaynak aç-kapat/browser
// source yenile vb.), socket.io'nun ack+timeout desteğiyle senkron bir HTTP
// yanıtına çevirir. Bridge bağlı değilse (DB'de CONNECTED değilse) socket
// zaman aşımını beklemeden hemen 409 döner.
router.post("/obs-bridges/:bridgeId/command", protect, requireOrgScoped(orgIdOfBridge), requireBroadcastPermission("broadcast.control_scene", orgIdOfBridge), async (req, res) => {
  try {
    const { command, params } = req.body;
    if (!command) return res.status(400).json({ success: false, message: "command zorunlu" });

    const bridge = await prisma.broadcastObsBridge.findUnique({ where: { id: req.params.bridgeId } });
    if (!bridge || bridge.revokedAt) return res.status(404).json({ success: false, message: "Bridge bulunamadı" });
    if (bridge.connectionStatus !== "CONNECTED") {
      return res.status(409).json({ success: false, message: `Bridge şu an bağlı değil (durum: ${bridge.connectionStatus})` });
    }

    const io = getIo(req);
    if (!io) return res.status(503).json({ success: false, message: "Realtime sunucu kullanılamıyor" });

    const room = `bridge:${req.params.bridgeId}`;
    const responses = await new Promise((resolve, reject) => {
      io.of("/broadcast")
        .to(room)
        .timeout(8000)
        .emit("bridge:command", { command, params }, (err, res2) => (err ? reject(err) : resolve(res2)));
    });

    if (!responses || !responses.length) {
      return res.status(504).json({ success: false, message: "Bridge yanıt vermedi (zaman aşımı)" });
    }
    res.json({ success: true, response: responses[0] });
  } catch (e) {
    if (e?.message === "operation has timed out") {
      return res.status(504).json({ success: false, message: "Bridge yanıt vermedi (zaman aşımı)" });
    }
    handleErr(res, e);
  }
});

// Masaüstü uygulaması Faz M-A — /obs-bridges/:bridgeId/command ile BİREBİR AYNI
// ack+timeout deseni, sadece BroadcastDevice + `bridge:<deviceId>` odası için.
router.post("/devices/:deviceId/command", protect, requireOrgScoped(orgIdOfDevice), requireBroadcastPermission("broadcast.control_scene", orgIdOfDevice), async (req, res) => {
  try {
    const { command, params } = req.body;
    if (!command) return res.status(400).json({ success: false, message: "command zorunlu" });

    const device = await prisma.broadcastDevice.findUnique({ where: { id: req.params.deviceId } });
    if (!device || device.revokedAt) return res.status(404).json({ success: false, message: "Cihaz bulunamadı" });
    if (!device.obsConnected) {
      return res.status(409).json({ success: false, message: "Cihaz şu an bağlı değil" });
    }

    const io = getIo(req);
    if (!io) return res.status(503).json({ success: false, message: "Realtime sunucu kullanılamıyor" });

    const room = `bridge:${req.params.deviceId}`;
    const responses = await new Promise((resolve, reject) => {
      io.of("/broadcast")
        .to(room)
        .timeout(8000)
        .emit("bridge:command", { command, params }, (err, res2) => (err ? reject(err) : resolve(res2)));
    });

    if (!responses || !responses.length) {
      return res.status(504).json({ success: false, message: "Cihaz yanıt vermedi (zaman aşımı)" });
    }
    res.json({ success: true, response: responses[0] });
  } catch (e) {
    if (e?.message === "operation has timed out") {
      return res.status(504).json({ success: false, message: "Cihaz yanıt vermedi (zaman aşımı)" });
    }
    handleErr(res, e);
  }
});

// Katman değişikliği: patchOf(şimdiki) → {anahtar: true|false}
const saveLayers = (matchId, patchOf, data = {}) => broadcastLayers.withLayerLock(matchId, async () => {
  const cur = await prisma.broadcastLiveMatchState.findUnique({ where: { broadcastMatchId: matchId }, select: { layersJson: true } });
  const now = broadcastLayers.parseLayers(cur?.layersJson);
  const all = { ...data, layersJson: JSON.stringify(broadcastLayers.applyLayers(now, patchOf(now))) };
  return prisma.broadcastLiveMatchState.upsert({ where: { broadcastMatchId: matchId }, update: all, create: { broadcastMatchId: matchId, ...all } });
});
const layerLogText = (patch) => `Canlı ekran katmanı: ${Object.entries(patch).map(([k, v]) => `${k} ${v ? "açıldı" : "kapatıldı"}`).join(", ")}`;

// PATCH /api/broadcast/matches/:matchId/live-state — remaining/team/time/zone/scene
// Denetim madde-8: soft-lock kontrolü — başka bir admin kilidi tutuyorsa (ve
// süresi dolmamışsa) 409 döner. Kilit hiç alınmamışsa engellemez (opsiyonel akış).
router.patch("/matches/:matchId/live-state", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.control_scene", orgIdOfMatch), async (req, res) => {
  try {
    const match = await prisma.broadcastMatch.findUnique({ where: { id: req.params.matchId } });
    if (!match) return res.status(404).json({ success: false, message: "Maç bulunamadı" });
    await broadcastLock.assertNotLockedByOther(req.params.matchId, req.user.id);

    const { remainingPlayers, remainingTeams, timerSeconds, circleStage, zoneTimerSeconds, activeScene, selectedTeamId, selectedPlayerId, previewScene, pipStreamUrl, layers } = req.body;

    // Aşama 11 — PIP kamera: sadece http(s) embed URL'i kabul edilir
    // (javascript: vb. şema enjeksiyonuna karşı, iframe'e doğrudan basılıyor).
    if (pipStreamUrl && !/^https?:\/\//i.test(pipStreamUrl)) {
      return res.status(400).json({ success: false, message: "pipStreamUrl http:// veya https:// ile başlamalı" });
    }

    const validationError = firstRangeError([
      [remainingPlayers, 0, 1000, "remainingPlayers"],
      [remainingTeams, 0, 250, "remainingTeams"],
      [timerSeconds, 0, 86400, "timerSeconds"],
      [circleStage, 1, 50, "circleStage"],
      [zoneTimerSeconds, 0, 86400, "zoneTimerSeconds"],
    ]);
    if (validationError) return res.status(400).json({ success: false, message: validationError });

    const data = {};
    if (remainingPlayers !== undefined) data.remainingPlayers = remainingPlayers;
    if (remainingTeams !== undefined) data.remainingTeams = remainingTeams;
    // Elle timerSeconds set edilirse (bu eski/genel yol, ör. bir entegrasyon
    // testinden) aktif bir otomatik geri sayım varsa iptal edilir — aksi halde
    // istemci hâlâ eski countdownEndsAt'ten tikleyip bu elle girilen değeri
    // anında ezerdi.
    if (timerSeconds !== undefined) { data.timerSeconds = timerSeconds; data.countdownEndsAt = null; }
    if (circleStage !== undefined) data.circleStage = circleStage;
    if (zoneTimerSeconds !== undefined) data.zoneTimerSeconds = zoneTimerSeconds;
    if (activeScene !== undefined) { data.activeScene = activeScene; data.incidentReason = activeScene === "incident" ? (req.body.incidentReason || null) : null; data.playlistJson = null; liveExtras.cancelPlaylistTimer(req.params.matchId); }
    if (selectedTeamId !== undefined) data.selectedTeamId = selectedTeamId;
    if (selectedPlayerId !== undefined) data.selectedPlayerId = selectedPlayerId;
    // Denetim madde-11: previewScene doğrudan yayına gitmez — sadece admin
    // panelinde önizlenir, activeScene'e kopyalanması TAKE ucuyla (aşağıda) yapılır.
    if (previewScene !== undefined) data.previewScene = previewScene;
    if (pipStreamUrl !== undefined) data.pipStreamUrl = pipStreamUrl || null;

    // 2026-12-19 — layers: canlı ekran katmanları (yalnız gönderilenler değişir)
    const liveState = layers !== undefined
      ? await saveLayers(match.id, () => layers, data)
      : await prisma.broadcastLiveMatchState.upsert({
        where: { broadcastMatchId: req.params.matchId },
        update: data,
        create: { broadcastMatchId: req.params.matchId, ...data },
      });
    if (layers !== undefined) {
      await writeLog(req.user.id, "BROADCAST_LAYERS", "BroadcastMatch", match.id, layerLogText(layers), req.ip, req.headers["user-agent"]).catch(() => {});
    }

    realtime.emitMatchState(getIo(req), match.tournamentId, { matchId: match.id, ...liveState });
    if (activeScene !== undefined) {
      realtime.emitSceneChange(getIo(req), match.tournamentId, { matchId: match.id, activeScene, incidentReason: data.incidentReason });
    }
    if (timerSeconds !== undefined) {
      realtime.emitCountdownUpdate(getIo(req), match.tournamentId, { matchId: match.id, timerSeconds });
    }
    res.json({ success: true, liveState });
  } catch (e) { handleErr(res, e); }
});

// ── İkinci tur Faz E — Player Camera PIP (yayın motoru v2 şartnamesi bölüm 25) ──────
// Mevcut tekil pipStreamUrl (yukarıda) BİLİNÇLİ OLARAK dokunulmadı — bu AYRI
// bir mekanizma, birden fazla konumlandırılabilir kamera. SADECE
// BROWSER_URL/TWITCH_EMBED/YOUTUBE_EMBED gerçekten render edilir (frontend
// iframe embed'i kurabilir); SRT/RTMP/NDI/WHIP metadata olarak saklanır.
const REAL_CAMERA_SOURCE_TYPES = ["BROWSER_URL", "TWITCH_EMBED", "YOUTUBE_EMBED"];
const STUB_CAMERA_SOURCE_TYPES = ["SRT", "RTMP", "NDI", "WHIP"];
const CAMERA_SOURCE_TYPES = [...REAL_CAMERA_SOURCE_TYPES, ...STUB_CAMERA_SOURCE_TYPES];

async function emitCameraSources(io, match) {
  const state = await realtime.buildLiveStatePayload(match.id);
  if (state) realtime.emitCameraSourcesUpdate(io, match.tournamentId, { matchId: match.id, cameraSources: state.cameraSources });
}

router.get("/matches/:matchId/camera-sources", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.view", orgIdOfMatch), async (req, res) => {
  try {
    const cameraSources = await prisma.broadcastPlayerCameraSource.findMany({
      where: { broadcastMatchId: req.params.matchId },
      orderBy: { createdAt: "asc" },
    });
    res.json({ success: true, cameraSources });
  } catch (e) { handleErr(res, e); }
});

router.post("/matches/:matchId/camera-sources", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.control_scene", orgIdOfMatch), async (req, res) => {
  try {
    const match = await prisma.broadcastMatch.findUnique({ where: { id: req.params.matchId } });
    if (!match) return res.status(404).json({ success: false, message: "Maç bulunamadı" });

    const { label, sourceType, url, teamId, playerId, isMuted, delayMs, posXPct, posYPct, scalePct } = req.body;
    if (!label || !label.trim()) return res.status(400).json({ success: false, message: "label zorunlu" });
    if (!CAMERA_SOURCE_TYPES.includes(sourceType)) {
      return res.status(400).json({ success: false, message: `Geçersiz sourceType (${CAMERA_SOURCE_TYPES.join(" | ")})` });
    }
    if (REAL_CAMERA_SOURCE_TYPES.includes(sourceType) && url && !/^https?:\/\//i.test(url) && sourceType === "BROWSER_URL") {
      return res.status(400).json({ success: false, message: "BROWSER_URL http:// veya https:// ile başlamalı" });
    }
    const validationError = firstRangeError([
      [delayMs, 0, 60000, "delayMs"], [posXPct, 0, 1, "posXPct"], [posYPct, 0, 1, "posYPct"], [scalePct, 0.02, 1, "scalePct"],
    ]);
    if (validationError) return res.status(400).json({ success: false, message: validationError });

    const source = await prisma.broadcastPlayerCameraSource.create({
      data: {
        broadcastMatchId: req.params.matchId, broadcastMatchTeamId: teamId || null, broadcastMatchPlayerId: playerId || null,
        label: label.trim(), sourceType, url: url || null,
        isMuted: isMuted !== undefined ? !!isMuted : true, delayMs: delayMs ?? 0,
        posXPct: posXPct ?? 0.75, posYPct: posYPct ?? 0.70, scalePct: scalePct ?? 0.18,
        createdBy: req.user.id,
      },
    });
    await emitCameraSources(getIo(req), match);
    res.json({ success: true, cameraSource: source });
  } catch (e) { handleErr(res, e); }
});

router.patch("/matches/:matchId/camera-sources/:sourceId", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.control_scene", orgIdOfMatch), async (req, res) => {
  try {
    const match = await prisma.broadcastMatch.findUnique({ where: { id: req.params.matchId } });
    if (!match) return res.status(404).json({ success: false, message: "Maç bulunamadı" });
    const existing = await prisma.broadcastPlayerCameraSource.findUnique({ where: { id: req.params.sourceId } });
    if (!existing || existing.broadcastMatchId !== req.params.matchId) {
      return res.status(404).json({ success: false, message: "Kamera kaynağı bulunamadı" });
    }

    const { label, sourceType, url, isMuted, delayMs, posXPct, posYPct, scalePct, isActive } = req.body;
    if (sourceType !== undefined && !CAMERA_SOURCE_TYPES.includes(sourceType)) {
      return res.status(400).json({ success: false, message: `Geçersiz sourceType (${CAMERA_SOURCE_TYPES.join(" | ")})` });
    }
    const validationError = firstRangeError([
      [delayMs, 0, 60000, "delayMs"], [posXPct, 0, 1, "posXPct"], [posYPct, 0, 1, "posYPct"], [scalePct, 0.02, 1, "scalePct"],
    ]);
    if (validationError) return res.status(400).json({ success: false, message: validationError });

    const data = {};
    if (label !== undefined) data.label = label.trim();
    if (sourceType !== undefined) data.sourceType = sourceType;
    if (url !== undefined) data.url = url || null;
    if (isMuted !== undefined) data.isMuted = !!isMuted;
    if (delayMs !== undefined) data.delayMs = delayMs;
    if (posXPct !== undefined) data.posXPct = posXPct;
    if (posYPct !== undefined) data.posYPct = posYPct;
    if (scalePct !== undefined) data.scalePct = scalePct;
    if (isActive !== undefined) data.isActive = !!isActive;

    const source = await prisma.broadcastPlayerCameraSource.update({ where: { id: req.params.sourceId }, data });
    await emitCameraSources(getIo(req), match);
    res.json({ success: true, cameraSource: source });
  } catch (e) { handleErr(res, e); }
});

router.delete("/matches/:matchId/camera-sources/:sourceId", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.control_scene", orgIdOfMatch), async (req, res) => {
  try {
    const match = await prisma.broadcastMatch.findUnique({ where: { id: req.params.matchId } });
    if (!match) return res.status(404).json({ success: false, message: "Maç bulunamadı" });
    const existing = await prisma.broadcastPlayerCameraSource.findUnique({ where: { id: req.params.sourceId } });
    if (!existing || existing.broadcastMatchId !== req.params.matchId) {
      return res.status(404).json({ success: false, message: "Kamera kaynağı bulunamadı" });
    }
    await prisma.broadcastPlayerCameraSource.delete({ where: { id: req.params.sourceId } });
    await emitCameraSources(getIo(req), match);
    res.json({ success: true });
  } catch (e) { handleErr(res, e); }
});

// ── Ürün yol haritası — Faz 6, #26 "Mobile Broadcaster Mode" ──────
// Yukarıdaki camera-sources uçları OPERATÖR yetkisi (broadcast.control_scene)
// gerektiriyor — bu üçü ise OYUNCUNUN KENDİ girişi, hiçbir broadcast yetkisi
// gerektirmez, sadece o maçta GERÇEKTEN oynadığının doğrulanması (BroadcastMatchPlayer.
// userId eşleşmesi). DÜRÜSTLÜK NOTU: sadece REAL_CAMERA_SOURCE_TYPES kabul
// edilir (BROWSER_URL/TWITCH_EMBED/YOUTUBE_EMBED) — SRT/RTMP/NDI/WHIP gerçek
// bir medya sunucusu/ingest altyapısı gerektirir, bu platformda YOK (bkz.
// dosya başındaki STUB_CAMERA_SOURCE_TYPES notu), bu yüzden self-servis
// oyuncuya sunulmuyor; oyuncu kendi telefonundan zaten var olan bir servise
// (YouTube/Twitch mobil uygulaması ile canlı yayın açıp) yayın açıp sadece
// o linki/kanalı buraya giriyor.
async function findMyBroadcastMatchPlayer(matchId, userId) {
  return prisma.broadcastMatchPlayer.findFirst({ where: { broadcastMatchId: matchId, userId } });
}

// GET /api/broadcast/tournaments/:tournamentId/my-matches — mobil oyuncunun
// bu turnuvada BroadcastMatchPlayer olarak göründüğü maçları keşfetmesi için
// (turnuvanın operatör-only /matches listesine erişimi yok, matchId'yi başka
// hiçbir yoldan öğrenemez).
router.get("/tournaments/:tournamentId/my-matches", protect, async (req, res) => {
  try {
    const myEntries = await prisma.broadcastMatchPlayer.findMany({
      where: { userId: req.user.id, broadcastMatch: { tournamentId: req.params.tournamentId } },
      include: { broadcastMatch: true, broadcastMatchTeam: true },
      orderBy: { broadcastMatch: { matchNo: "asc" } },
    });
    const myCameraSources = await prisma.broadcastPlayerCameraSource.findMany({
      where: { broadcastMatchPlayerId: { in: myEntries.map((e) => e.id) } },
    });
    const byPlayerId = Object.fromEntries(myCameraSources.map((s) => [s.broadcastMatchPlayerId, s]));
    const matches = myEntries.map((e) => ({
      matchId: e.broadcastMatchId,
      matchNo: e.broadcastMatch.matchNo,
      stageName: e.broadcastMatch.stageName,
      status: e.broadcastMatch.status,
      teamName: e.broadcastMatchTeam?.teamNameSnapshot || null,
      hasCameraSource: !!byPlayerId[e.id],
    }));
    res.json({ success: true, matches });
  } catch (e) { handleErr(res, e); }
});

// GET /api/broadcast/matches/:matchId/my-camera-source
router.get("/matches/:matchId/my-camera-source", protect, async (req, res) => {
  try {
    const myPlayer = await findMyBroadcastMatchPlayer(req.params.matchId, req.user.id);
    if (!myPlayer) return res.status(403).json({ success: false, message: "Bu maçta oyuncu olarak kayıtlı değilsin" });
    const cameraSource = await prisma.broadcastPlayerCameraSource.findUnique({
      where: { broadcastMatchId_broadcastMatchPlayerId: { broadcastMatchId: req.params.matchId, broadcastMatchPlayerId: myPlayer.id } },
    });
    res.json({ success: true, cameraSource });
  } catch (e) { handleErr(res, e); }
});

// PUT /api/broadcast/matches/:matchId/my-camera-source — upsert (var olanı günceller, yoksa oluşturur)
router.put("/matches/:matchId/my-camera-source", protect, async (req, res) => {
  try {
    const myPlayer = await findMyBroadcastMatchPlayer(req.params.matchId, req.user.id);
    if (!myPlayer) return res.status(403).json({ success: false, message: "Bu maçta oyuncu olarak kayıtlı değilsin" });

    const { sourceType, url } = req.body;
    if (!REAL_CAMERA_SOURCE_TYPES.includes(sourceType)) {
      return res.status(400).json({ success: false, message: `sourceType şunlardan biri olmalı: ${REAL_CAMERA_SOURCE_TYPES.join(", ")}` });
    }
    if (!url?.trim()) return res.status(400).json({ success: false, message: "url zorunlu" });
    if (sourceType === "BROWSER_URL" && !/^https?:\/\//i.test(url)) {
      return res.status(400).json({ success: false, message: "BROWSER_URL http:// veya https:// ile başlamalı" });
    }

    const match = await prisma.broadcastMatch.findUnique({ where: { id: req.params.matchId } });
    if (!match) return res.status(404).json({ success: false, message: "Maç bulunamadı" });

    const cameraSource = await prisma.broadcastPlayerCameraSource.upsert({
      where: { broadcastMatchId_broadcastMatchPlayerId: { broadcastMatchId: req.params.matchId, broadcastMatchPlayerId: myPlayer.id } },
      update: { sourceType, url: url.trim() },
      create: {
        broadcastMatchId: req.params.matchId, broadcastMatchTeamId: myPlayer.broadcastMatchTeamId, broadcastMatchPlayerId: myPlayer.id,
        label: myPlayer.nickname, sourceType, url: url.trim(), isMuted: false, createdBy: req.user.id,
      },
    });
    await emitCameraSources(getIo(req), match);
    res.json({ success: true, cameraSource });
  } catch (e) { handleErr(res, e); }
});

// DELETE /api/broadcast/matches/:matchId/my-camera-source
router.delete("/matches/:matchId/my-camera-source", protect, async (req, res) => {
  try {
    const myPlayer = await findMyBroadcastMatchPlayer(req.params.matchId, req.user.id);
    if (!myPlayer) return res.status(403).json({ success: false, message: "Bu maçta oyuncu olarak kayıtlı değilsin" });
    const match = await prisma.broadcastMatch.findUnique({ where: { id: req.params.matchId } });
    await prisma.broadcastPlayerCameraSource.deleteMany({ where: { broadcastMatchId: req.params.matchId, broadcastMatchPlayerId: myPlayer.id } });
    if (match) await emitCameraSources(getIo(req), match);
    res.json({ success: true });
  } catch (e) { handleErr(res, e); }
});

// Aşama 6 — sunucu taraflı otomatik geri sayım. Saniyede bir emit YAPMAZ:
// countdownEndsAt (hedef zaman) tek seferlik yayınlanır, istemci
// (CountdownTimer.js) kalan süreyi kendi hesaplar. OBS yenilenirse REST'ten
// (GET .../state) countdownEndsAt yine gelir, kaldığı yerden doğru devam eder.
router.post("/matches/:matchId/countdown/start", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.control_scene", orgIdOfMatch), async (req, res) => {
  try {
    const match = await prisma.broadcastMatch.findUnique({ where: { id: req.params.matchId } });
    if (!match) return res.status(404).json({ success: false, message: "Maç bulunamadı" });
    const seconds = parseInt(req.body.seconds);
    if (!Number.isInteger(seconds) || seconds <= 0 || seconds > 86400) return res.status(400).json({ success: false, message: "Geçerli bir saniye değeri zorunlu (1-86400)" });

    const countdownEndsAt = new Date(Date.now() + seconds * 1000);
    const liveState = await prisma.broadcastLiveMatchState.upsert({
      where: { broadcastMatchId: req.params.matchId },
      update: { countdownEndsAt, timerSeconds: seconds },
      create: { broadcastMatchId: req.params.matchId, countdownEndsAt, timerSeconds: seconds },
    });

    realtime.emitCountdownUpdate(getIo(req), match.tournamentId, { matchId: match.id, timerSeconds: seconds, countdownEndsAt: countdownEndsAt.toISOString() });
    res.json({ success: true, liveState });
  } catch (e) { handleErr(res, e); }
});

router.post("/matches/:matchId/countdown/stop", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.control_scene", orgIdOfMatch), async (req, res) => {
  try {
    const match = await prisma.broadcastMatch.findUnique({ where: { id: req.params.matchId } });
    if (!match) return res.status(404).json({ success: false, message: "Maç bulunamadı" });

    const liveState = await prisma.broadcastLiveMatchState.upsert({
      where: { broadcastMatchId: req.params.matchId },
      update: { countdownEndsAt: null, timerSeconds: 0 },
      create: { broadcastMatchId: req.params.matchId, timerSeconds: 0 },
    });

    realtime.emitCountdownUpdate(getIo(req), match.tournamentId, { matchId: match.id, timerSeconds: 0, countdownEndsAt: null });
    res.json({ success: true, liveState });
  } catch (e) { handleErr(res, e); }
});

// POST /api/broadcast/matches/:matchId/take — Denetim madde-11: Program/Preview
// ayrımı. previewScene'de hazırlanan sahneyi activeScene'e kopyalar VE SADECE bu
// anda scene:change yayınlanır — admin'in yanlış seçimi "Take"e basmadan asla
// canlı yayına gitmez.
router.post("/matches/:matchId/take", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.control_scene", orgIdOfMatch), async (req, res) => {
  try {
    const match = await prisma.broadcastMatch.findUnique({ where: { id: req.params.matchId } });
    if (!match) return res.status(404).json({ success: false, message: "Maç bulunamadı" });
    await broadcastLock.assertNotLockedByOther(req.params.matchId, req.user.id);

    const current = await prisma.broadcastLiveMatchState.findUnique({ where: { broadcastMatchId: req.params.matchId } });
    if (!current?.previewScene) return res.status(400).json({ success: false, message: "Önce bir preview sahnesi seçin" });

    liveExtras.cancelPlaylistTimer(req.params.matchId);
    const liveState = await prisma.broadcastLiveMatchState.update({
      where: { broadcastMatchId: req.params.matchId },
      // 2026-12-15 (b1) — elle yayına alınınca sahne akışı durur
      data: { activeScene: current.previewScene, previewScene: null, incidentReason: current.previewScene === "incident" ? current.incidentReason : null, playlistJson: null },
    });

    realtime.emitMatchState(getIo(req), match.tournamentId, { matchId: match.id, ...liveState });
    realtime.emitSceneChange(getIo(req), match.tournamentId, { matchId: match.id, activeScene: liveState.activeScene, incidentReason: liveState.incidentReason });
    await writeLog(req.user.id, "BROADCAST_TAKE", "BroadcastMatch", match.id,
      `${req.user.username} → TAKE: yayına alınan sahne "${liveState.activeScene}"`, req.ip, req.headers["user-agent"]);
    res.json({ success: true, liveState });
  } catch (e) { handleErr(res, e); }
});

// ── Olay müdahale (Incident) — Denetim madde-20 ──────────────────────────
// "Teknik ara" banner'ı: doğrudan activeScene'i "incident" yapar (Take
// beklemeden — bu bir acil durum, önizleme adımı kritik anı geciktirir).
// Ara sürerken tekrar çağrılırsa yeni ara açmaz, sebep/süre/türü günceller (2026-12-20).
router.post("/matches/:matchId/incident/start", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.control_scene", orgIdOfMatch), async (req, res) => {
  try {
    const match = await prisma.broadcastMatch.findUnique({ where: { id: req.params.matchId }, include: { liveState: true } });
    if (!match) return res.status(404).json({ success: false, message: "Maç bulunamadı" });
    const { reason, type, active, info } = broadcastIncident.build(req.body, match.liveState);

    // çalışan sahne akışı arayı yayından düşürmesin
    liveExtras.cancelPlaylistTimer(match.id);
    const data = { activeScene: "incident", incidentReason: reason, incidentJson: JSON.stringify(info), playlistJson: null };
    const liveState = await prisma.broadcastLiveMatchState.upsert({
      where: { broadcastMatchId: match.id }, update: data, create: { broadcastMatchId: match.id, ...data },
    });
    realtime.emitMatchState(getIo(req), match.tournamentId, { matchId: match.id, ...liveState, playlist: null });
    realtime.emitSceneChange(getIo(req), match.tournamentId, { matchId: match.id, activeScene: "incident", incidentReason: reason, incidentJson: liveState.incidentJson });

    // Kalıcı geçmiş kaydı
    const open = active ? await prisma.broadcastIncident.findFirst({ where: { broadcastMatchId: match.id, endedAt: null }, orderBy: { startedAt: "desc" } }) : null;
    const incident = open
      ? await prisma.broadcastIncident.update({ where: { id: open.id }, data: { reason, incidentType: type } })
      : await prisma.broadcastIncident.create({ data: { broadcastMatchId: match.id, reason, incidentType: type, createdBy: req.user.id } });
    await writeLog(req.user.id, open ? "BROADCAST_INCIDENT_UPDATE" : "BROADCAST_INCIDENT_START", "BroadcastMatch", match.id,
      `${req.user.username} → Teknik ara ${open ? "güncellendi" : "başlatıldı"}: ${reason}`, req.ip, req.headers["user-agent"]);
    if (!open) notifyTournamentStaff(getIo(req), match.tournamentId, {
      level: "WARNING", title: `Maç ${match.matchNo} — Teknik ara başladı`, body: reason, type: "BROADCAST_INCIDENT_START",
    });
    res.json({ success: true, liveState, incident });
  } catch (e) { handleErr(res, e); }
});

router.post("/matches/:matchId/incident/end", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.control_scene", orgIdOfMatch), async (req, res) => {
  try {
    const match = await prisma.broadcastMatch.findUnique({ where: { id: req.params.matchId }, include: { liveState: true } });
    if (!match) return res.status(404).json({ success: false, message: "Maç bulunamadı" });
    // sahne verilmezse aradan önceki sahneye döner
    const nextScene = broadcastIncident.resumeSceneOf(req.body.resumeScene, match.liveState);

    const data = { activeScene: nextScene, incidentReason: null, incidentJson: null };
    const liveState = await prisma.broadcastLiveMatchState.upsert({
      where: { broadcastMatchId: match.id }, update: data, create: { broadcastMatchId: match.id, ...data },
    });
    realtime.emitMatchState(getIo(req), match.tournamentId, { matchId: match.id, ...liveState });
    realtime.emitSceneChange(getIo(req), match.tournamentId, { matchId: match.id, activeScene: nextScene, incidentReason: null });
    await prisma.broadcastIncident.updateMany({ where: { broadcastMatchId: match.id, endedAt: null }, data: { endedAt: new Date(), resolvedBy: req.user.id } });
    await writeLog(req.user.id, "BROADCAST_INCIDENT_END", "BroadcastMatch", match.id,
      `${req.user.username} → Teknik ara bitti, sahne: ${nextScene}`, req.ip, req.headers["user-agent"]);
    res.json({ success: true, liveState });
  } catch (e) { handleErr(res, e); }
});

// ── Eşzamanlı admin kilidi — Denetim madde-8 ─────────────────────────────
router.post("/matches/:matchId/lock", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.view", orgIdOfMatch), async (req, res) => {
  try {
    const result = await broadcastLock.acquireLock(req.params.matchId, req.user.id, req.user.username);
    if (!result.ok) return res.status(409).json({ success: false, message: `Bu maçı şu an ${result.holder.userName || "başka bir admin"} kontrol ediyor`, holder: result.holder });
    res.json({ success: true });
  } catch (e) { handleErr(res, e); }
});

router.delete("/matches/:matchId/lock", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.view", orgIdOfMatch), async (req, res) => {
  try {
    await broadcastLock.releaseLock(req.params.matchId, req.user.id);
    res.json({ success: true });
  } catch (e) { handleErr(res, e); }
});

// ── Faz C — çoklu operatör kilidi (yayın motoru v2 şartnamesi bölüm 37) ──────────
// PROGRAM_CONTROL yukarıdaki /lock ucuyla AYNEN devam ediyor (dokunulmadı).
// Bu genel uç, SADECE 4 yeni kilit tipini yönetir.
const MATCH_SCOPED_LOCKS = ["SCORE_EDITING", "FINALIZATION", "LOBBY_MAPPING"];
const TOURNAMENT_SCOPED_LOCKS = ["THEME_PUBLISHING"];
const RESOURCE_LOCK_TYPES = [...MATCH_SCOPED_LOCKS, ...TOURNAMENT_SCOPED_LOCKS];

const orgIdOfLockScope = async (req) => {
  const { lockType, scopeId } = req.params;
  if (TOURNAMENT_SCOPED_LOCKS.includes(lockType)) {
    const t = await prisma.tournament.findUnique({ where: { id: scopeId }, select: { organizationId: true } });
    return t?.organizationId ?? null;
  }
  const m = await prisma.broadcastMatch.findUnique({ where: { id: scopeId }, select: { tournament: { select: { organizationId: true } } } });
  return m?.tournament?.organizationId ?? null;
};

router.post("/locks/:lockType/:scopeId", protect, requireOrgScoped(orgIdOfLockScope), requireBroadcastPermission("broadcast.lock_manage", orgIdOfLockScope), async (req, res) => {
  try {
    const { lockType, scopeId } = req.params;
    if (!RESOURCE_LOCK_TYPES.includes(lockType)) return res.status(400).json({ success: false, message: `Geçersiz kilit tipi (${RESOURCE_LOCK_TYPES.join(", ")})` });
    const result = await broadcastLock.acquireResourceLock(scopeId, lockType, req.user.id, req.user.username);
    if (!result.ok) return res.status(409).json({ success: false, message: `Bu kaynağı şu an ${result.holder.userName || "başka bir admin"} kontrol ediyor`, holder: result.holder });
    res.json({ success: true });
  } catch (e) { handleErr(res, e); }
});

router.delete("/locks/:lockType/:scopeId", protect, requireOrgScoped(orgIdOfLockScope), requireBroadcastPermission("broadcast.lock_manage", orgIdOfLockScope), async (req, res) => {
  try {
    await broadcastLock.releaseResourceLock(req.params.scopeId, req.params.lockType, req.user.id);
    res.json({ success: true });
  } catch (e) { handleErr(res, e); }
});

// Yetkili zorla devralma — finalize_match ile aynı ağırlıkta kritik bir yetki gerektirir.
router.post("/locks/:lockType/:scopeId/force", protect, requireOrgScoped(orgIdOfLockScope), requireBroadcastPermission("broadcast.finalize_match", orgIdOfLockScope), async (req, res) => {
  try {
    const { lockType, scopeId } = req.params;
    if (!RESOURCE_LOCK_TYPES.includes(lockType)) return res.status(400).json({ success: false, message: `Geçersiz kilit tipi (${RESOURCE_LOCK_TYPES.join(", ")})` });
    await broadcastLock.forceReleaseResourceLock(scopeId, lockType);
    const result = await broadcastLock.acquireResourceLock(scopeId, lockType, req.user.id, req.user.username);
    res.json({ success: true, acquired: result.ok });
  } catch (e) { handleErr(res, e); }
});

// ── Faz C — Incident geçmişi + Snapshot listesi/karşılaştırma ───────────
router.get("/matches/:matchId/incidents", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.view_logs", orgIdOfMatch), async (req, res) => {
  try {
    const incidents = await prisma.broadcastIncident.findMany({
      where: { broadcastMatchId: req.params.matchId },
      orderBy: { startedAt: "desc" },
    });
    res.json({ success: true, incidents });
  } catch (e) { handleErr(res, e); }
});

router.get("/matches/:matchId/snapshots", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.view_logs", orgIdOfMatch), async (req, res) => {
  try {
    const snapshots = await prisma.broadcastMatchSnapshot.findMany({
      where: { broadcastMatchId: req.params.matchId },
      orderBy: { createdAt: "desc" },
      select: { id: true, reason: true, createdAt: true }, // stateJson'ı burada döndürmüyoruz — liste büyük olabilir
    });
    res.json({ success: true, snapshots });
  } catch (e) { handleErr(res, e); }
});

// Snapshot anındaki durumu, maçın ANLIK durumuyla karşılaştırmak için ikisini
// de döner — gerçek bir otomatik restore/conflict-resolution YOKTUR (PCOB
// gibi ikinci gerçek bir veri kaynağı olmadan anlamlı bir "çakışma" tanımı
// yapılamaz, bkz. plan Faz C notu). Sadece görsel karşılaştırma.
router.get("/matches/:matchId/snapshots/:snapshotId/compare", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.view_logs", orgIdOfMatch), async (req, res) => {
  try {
    const snapshot = await prisma.broadcastMatchSnapshot.findUnique({ where: { id: req.params.snapshotId } });
    if (!snapshot || snapshot.broadcastMatchId !== req.params.matchId) {
      return res.status(404).json({ success: false, message: "Snapshot bulunamadı" });
    }
    const current = await realtime.buildLiveStatePayload(req.params.matchId);
    res.json({ success: true, snapshot: { ...snapshot, state: JSON.parse(snapshot.stateJson) }, current });
  } catch (e) { handleErr(res, e); }
});

// PATCH /api/broadcast/matches/:matchId/teams/:matchTeamId/state
router.patch("/matches/:matchId/teams/:matchTeamId/state", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.edit_score", orgIdOfMatch), async (req, res) => {
  try {
    const match = await prisma.broadcastMatch.findUnique({ where: { id: req.params.matchId } });
    if (!match) return res.status(404).json({ success: false, message: "Maç bulunamadı" });

    const { aliveCount, knockedCount, eliminatedCount, highlightColor, lastEvent } = req.body;

    const validationError = firstRangeError([
      [aliveCount, 0, 4, "aliveCount"],
      [knockedCount, 0, 4, "knockedCount"],
      [eliminatedCount, 0, 4, "eliminatedCount"],
    ]);
    if (validationError) return res.status(400).json({ success: false, message: validationError });

    const data = {};
    if (aliveCount !== undefined) data.aliveCount = aliveCount;
    if (knockedCount !== undefined) data.knockedCount = knockedCount;
    if (eliminatedCount !== undefined) data.eliminatedCount = eliminatedCount;
    if (highlightColor !== undefined) data.highlightColor = highlightColor;
    if (lastEvent !== undefined) data.lastEvent = lastEvent;

    const liveState = await prisma.broadcastLiveTeamState.upsert({
      where: { broadcastMatchTeamId: req.params.matchTeamId },
      update: data,
      create: { broadcastMatchTeamId: req.params.matchTeamId, ...data },
    });

    realtime.emitTeamUpdate(getIo(req), match.tournamentId, { matchId: match.id, teamId: req.params.matchTeamId, ...liveState });
    res.json({ success: true, liveState });
  } catch (e) { handleErr(res, e); }
});

// PATCH /api/broadcast/matches/:matchId/players/:playerId/state
router.patch("/matches/:matchId/players/:playerId/state", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.edit_score", orgIdOfMatch), async (req, res) => {
  try {
    const match = await prisma.broadcastMatch.findUnique({ where: { id: req.params.matchId } });
    if (!match) return res.status(404).json({ success: false, message: "Maç bulunamadı" });

    const { hp, ammo, weaponPrimary, weaponSecondary, utility, posX, posY } = req.body;

    const validationError = firstRangeError([
      [hp, 0, 100, "hp"],
      [ammo, 0, 10000, "ammo"],
      [posX, 0, 1, "posX"],
      [posY, 0, 1, "posY"],
    ]);
    if (validationError) return res.status(400).json({ success: false, message: validationError });

    const data = {};
    if (hp !== undefined) data.hp = hp;
    if (ammo !== undefined) data.ammo = ammo;
    if (weaponPrimary !== undefined) data.weaponPrimary = weaponPrimary;
    if (weaponSecondary !== undefined) data.weaponSecondary = weaponSecondary;
    if (utility !== undefined) data.utility = utility;
    if (posX !== undefined) data.posX = posX;
    if (posY !== undefined) data.posY = posY;

    const liveState = await prisma.broadcastLivePlayerState.upsert({
      where: { broadcastMatchPlayerId: req.params.playerId },
      update: data,
      create: { broadcastMatchPlayerId: req.params.playerId, ...data },
    });

    realtime.emitPlayerUpdate(getIo(req), match.tournamentId, { matchId: match.id, playerId: req.params.playerId, ...liveState });
    res.json({ success: true, liveState });
  } catch (e) { handleErr(res, e); }
});

// Aşama 7 — harita editörü: mevcut stage'in zone çemberini ayarlar
// (BroadcastCircle). Stage başına tek "güncel" çember mantığı — aynı
// stage'e tekrar PUT atılırsa var olan satır güncellenir, yeni satır
// açılmaz (admin sürükle-bırak ile sık sık güncelleyecek).
router.put("/matches/:matchId/circle", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.control_scene", orgIdOfMatch), async (req, res) => {
  try {
    const match = await prisma.broadcastMatch.findUnique({ where: { id: req.params.matchId }, include: { liveState: true } });
    if (!match) return res.status(404).json({ success: false, message: "Maç bulunamadı" });

    const { centerX, centerY, radius, durationSeconds, isBlueZone } = req.body;
    if (centerX == null || centerY == null || radius == null) {
      return res.status(400).json({ success: false, message: "centerX, centerY, radius zorunlu" });
    }
    const validationError = firstRangeError([
      [centerX, 0, 1, "centerX"],
      [centerY, 0, 1, "centerY"],
      [radius, 0, 1, "radius"],
      [durationSeconds, 0, 86400, "durationSeconds"],
    ]);
    if (validationError) return res.status(400).json({ success: false, message: validationError });
    const stageNumber = match.liveState?.circleStage || 1;

    const existing = await prisma.broadcastCircle.findFirst({
      where: { broadcastMatchId: req.params.matchId, stageNumber },
      orderBy: { startedAt: "desc" },
    });
    const circle = existing
      ? await prisma.broadcastCircle.update({
          where: { id: existing.id },
          data: { centerX, centerY, radius, durationSeconds: durationSeconds ?? existing.durationSeconds, isBlueZone: isBlueZone ?? existing.isBlueZone },
        })
      : await prisma.broadcastCircle.create({
          data: { broadcastMatchId: req.params.matchId, stageNumber, centerX, centerY, radius, durationSeconds: durationSeconds || 0, isBlueZone: !!isBlueZone },
        });

    realtime.emitMatchState(getIo(req), match.tournamentId, { matchId: match.id, ...match.liveState });
    res.json({ success: true, circle });
  } catch (e) { handleErr(res, e); }
});

// ══════════════════════════════════════════════════════════════════════════
// HARİTA SİSTEMİ (Faz 4 — yayın motoru şartnamesi madde 13). Platform geneli bir
// katalog — turnuva/org bazlı DEĞİL (Erangel/Miramar gibi haritalar ortak).
// ══════════════════════════════════════════════════════════════════════════

router.get("/map-configs", ...staffChain, async (req, res) => {
  try {
    const mapConfigs = await prisma.broadcastMapConfig.findMany({ where: { isActive: true }, orderBy: { name: "asc" } });
    res.json({ success: true, mapConfigs });
  } catch (e) { handleErr(res, e); }
});

// Yeni harita ekleme/düzenleme platform geneli bir katalog değişikliği —
// tek bir org'un yetkisi değil, bilinçli olarak strictAdminOnly (ADMIN/SUPER_ADMIN).
router.post("/map-configs", protect, strictAdminOnly, async (req, res) => {
  try {
    const { mapKey, name, imageUrl, worldMinX, worldMinY, worldMaxX, worldMaxY, rotationDegrees, scale, zoomLevels } = req.body;
    if (!mapKey || !name) return res.status(400).json({ success: false, message: "mapKey ve name zorunlu" });
    const mapConfig = await prisma.broadcastMapConfig.create({
      data: {
        mapKey: mapKey.trim(), name: name.trim(), imageUrl: imageUrl || null,
        worldMinX: worldMinX ?? 0, worldMinY: worldMinY ?? 0, worldMaxX: worldMaxX ?? 1, worldMaxY: worldMaxY ?? 1,
        rotationDegrees: rotationDegrees ?? 0, scale: scale ?? 1,
        zoomLevelsJson: zoomLevels ? JSON.stringify(zoomLevels) : null,
      },
    });
    res.json({ success: true, mapConfig });
  } catch (e) {
    if (e.code === "P2002") return res.status(409).json({ success: false, message: "Bu mapKey zaten kullanılıyor" });
    handleErr(res, e);
  }
});

router.patch("/map-configs/:id", protect, strictAdminOnly, async (req, res) => {
  try {
    const { name, imageUrl, worldMinX, worldMinY, worldMaxX, worldMaxY, rotationDegrees, scale, zoomLevels, isActive } = req.body;
    const data = {};
    if (name !== undefined) data.name = name.trim();
    if (imageUrl !== undefined) data.imageUrl = imageUrl || null;
    if (worldMinX !== undefined) data.worldMinX = worldMinX;
    if (worldMinY !== undefined) data.worldMinY = worldMinY;
    if (worldMaxX !== undefined) data.worldMaxX = worldMaxX;
    if (worldMaxY !== undefined) data.worldMaxY = worldMaxY;
    if (rotationDegrees !== undefined) data.rotationDegrees = rotationDegrees;
    if (scale !== undefined) data.scale = scale;
    if (zoomLevels !== undefined) data.zoomLevelsJson = JSON.stringify(zoomLevels);
    if (isActive !== undefined) data.isActive = !!isActive;
    const mapConfig = await prisma.broadcastMapConfig.update({ where: { id: req.params.id }, data });
    res.json({ success: true, mapConfig });
  } catch (e) { handleErr(res, e); }
});

// Bir maça gerçek bir harita atar/kaldırır (mapConfigId=null → eski davranışa
// döner, düz arka plan). Skor değil canlı-görünüm kontrolü olduğu için
// broadcast.control_scene ile AYNI yetki kullanılır (circle/live-state ile tutarlı).
router.patch("/matches/:matchId/map-config", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.control_scene", orgIdOfMatch), async (req, res) => {
  try {
    const { mapConfigId } = req.body;
    if (mapConfigId) {
      const exists = await prisma.broadcastMapConfig.findUnique({ where: { id: mapConfigId } });
      if (!exists) return res.status(404).json({ success: false, message: "Harita bulunamadı" });
    }
    const match = await prisma.broadcastMatch.update({ where: { id: req.params.matchId }, data: { mapConfigId: mapConfigId || null } });
    realtime.emitMatchState(getIo(req), match.tournamentId, { matchId: match.id, mapConfigId: match.mapConfigId });
    res.json({ success: true, match });
  } catch (e) { handleErr(res, e); }
});

// ══════════════════════════════════════════════════════════════════════════
// LEADERBOARD / RANKING
// ══════════════════════════════════════════════════════════════════════════

router.get("/matches/:matchId/leaderboard", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.view", orgIdOfMatch), async (req, res) => {
  try {
    const standings = await scoreEngine.calculateStandings(req.params.matchId);
    res.json({ success: true, standings });
  } catch (e) { handleErr(res, e); }
});

// Overall Ranking overlay sahnesi de bu uca ihtiyaç duyar — /state ile AYNI
// desen: overlay token varsa (o turnuvaya ait olduğu doğrulanarak) girişsiz
// okunabilir, yoksa normal staff+org-scope zinciri çalışır.
// Denetim madde-19: ?groupId= verilirse sadece o grubun maçları toplanır
// (grup aşaması yayınlarında tek karışık liste yerine doğru sıralama).
router.get("/tournaments/:tournamentId/ranking", broadcastOverlayDataLimiter, async (req, res) => {
  try {
    const token = req.query.token;
    const groupId = req.query.groupId || null;
    if (token) {
      const result = await overlayTokenService.verifyOverlayToken(token, { ip: req.ip, referrer: req.headers.referer, ua: req.headers["user-agent"] });
      if (!result || result.tournamentId !== req.params.tournamentId) {
        return res.status(401).json({ success: false, message: "Geçersiz overlay token" });
      }
      // 2026-12-14 — `ranking` aynı kaldı; yanına matchNos/lastMatchNo/leaderPlayers eklendi.
      const detailed = await scoreEngine.calculateOverallRankingDetailed(req.params.tournamentId, groupId, req.query.stage ? String(req.query.stage).slice(0, 80) : null);
      return res.json({ success: true, ...detailed });
    }
    return protect(req, res, () =>
      requireAnyRole(BROADCAST_MANAGE_ROLES)(req, res, () =>
        requireOrgScoped(orgIdOfTournament)(req, res, async () => {
          const detailed = await scoreEngine.calculateOverallRankingDetailed(req.params.tournamentId, groupId, req.query.stage ? String(req.query.stage).slice(0, 80) : null);
          res.json({ success: true, ...detailed });
        })
      )
    );
  } catch (e) { handleErr(res, e); }
});

// ── 2026-12-15 Turnuva araçları (d1–d4) ──────────────────────────────────────
// Overlay okuması için /ranking ile aynı "token ya da yetkili kişi" deseni.
const tTools = require("../lib/broadcastTournamentTools");
function tokenOrStaff(req, res, fn) {
  const token = req.query.token;
  if (token) {
    return overlayTokenService.verifyOverlayToken(token, { ip: req.ip, referrer: req.headers.referer, ua: req.headers["user-agent"] }).then((r) => {
      if (!r || r.tournamentId !== req.params.tournamentId) return res.status(401).json({ success: false, message: "Geçersiz overlay token" });
      return fn();
    });
  }
  return protect(req, res, () => requireAnyRole(BROADCAST_MANAGE_ROLES)(req, res, () => requireOrgScoped(orgIdOfTournament)(req, res, fn)));
}
const filterOf = (req) => ({ stageName: req.query.stage ? String(req.query.stage).slice(0, 80) : null, groupId: req.query.groupId ? String(req.query.groupId).slice(0, 80) : null });

router.get("/tournaments/:tournamentId/mvp", broadcastOverlayDataLimiter, async (req, res) => {
  try { await tokenOrStaff(req, res, async () => res.json({ success: true, ...(await tTools.mvp(req.params.tournamentId, filterOf(req), Math.min(20, Number(req.query.limit) || 10))) })); } catch (e) { handleErr(res, e); }
});
router.get("/tournaments/:tournamentId/smash-point", broadcastOverlayDataLimiter, async (req, res) => {
  try { await tokenOrStaff(req, res, async () => res.json({ success: true, ...(await tTools.smashPoint(req.params.tournamentId, filterOf(req))) })); } catch (e) { handleErr(res, e); }
});
// 2026-12-22 (B4) — aşama/grup görünümü overlay için (token ya da yetkili kişi); salt okunur
// 2026-12-22 (F1) — lig / sezon (TournamentCircuit). Panel: bağla/aç/çıkar + sıralama. Overlay: league-view.
const leagueErr = (res, e) => (e instanceof require("../lib/broadcastLeague").LeagueError ? res.status(e.status).json({ success: false, code: e.code, message: e.message }) : handleErr(res, e));
router.get("/tournaments/:tournamentId/league", protect, requireOrgScoped(orgIdOfTournament), requireBroadcastPermission("broadcast.view", orgIdOfTournament), async (req, res) => {
  try {
    const L = require("../lib/broadcastLeague");
    const info = await L.forTournament(req.params.tournamentId);
    const table = info.circuitId ? await L.standings(info.circuitId, { mode: req.query.mode }) : null;
    res.json({ success: true, ...info, table });
  } catch (e) { leagueErr(res, e); }
});
router.put("/tournaments/:tournamentId/league", protect, requireOrgScoped(orgIdOfTournament), requireBroadcastPermission("broadcast.manage_assets", orgIdOfTournament), async (req, res) => {
  try {
    const r = await require("../lib/broadcastLeague").assign(req.params.tournamentId, { circuitId: req.body?.circuitId || null, newName: req.body?.newName ?? null }, req.user);
    await writeLog(req.user.id, "BROADCAST_LEAGUE_ASSIGN", "Tournament", req.params.tournamentId, `${req.user.username} → lig: ${r.created ? "yeni " + r.created.name : (r.circuitId || "çıkarıldı")}`, req.ip, req.headers["user-agent"], { circuitId: r.before }, { circuitId: r.circuitId });
    res.json({ success: true, ...r });
  } catch (e) { leagueErr(res, e); }
});
router.get("/tournaments/:tournamentId/league-view", broadcastOverlayDataLimiter, async (req, res) => {
  try {
    await tokenOrStaff(req, res, async () => {
      const plans = require("../lib/broadcastPlans");
      const ent = await plans.getEntitlement(await orgIdOfTournament(req));
      if (!ent.active || !plans.hasFeature(ent.plan, "league")) return res.json({ success: true, table: null, reason: "PLAN" });
      const L = require("../lib/broadcastLeague");
      const info = await L.forTournament(req.params.tournamentId);
      res.json({ success: true, table: info.circuitId ? await L.standings(info.circuitId, { mode: req.query.mode }) : null });
    });
  } catch (e) { leagueErr(res, e); }
});
router.get("/tournaments/:tournamentId/stages-view", broadcastOverlayDataLimiter, async (req, res) => {
  try { await tokenOrStaff(req, res, async () => res.json({ success: true, stages: await tTools.stages(req.params.tournamentId) })); } catch (e) { handleErr(res, e); }
});
// 2026-12-22 (B7) — eleme zaman çizelgesi (token turnuvası maçın turnuvasıyla aynı olmalı)
router.get("/matches/:matchId/timeline", broadcastOverlayDataLimiter, async (req, res) => {
  try {
    const tl = await require("../lib/broadcastTimeline").matchTimeline(req.params.matchId);
    if (!tl) return res.status(404).json({ success: false, message: "Maç bulunamadı" });
    req.params.tournamentId = tl.tournamentId;
    await tokenOrStaff(req, res, async () => res.json({ success: true, timeline: tl }));
  } catch (e) { handleErr(res, e); }
});
router.get("/tournaments/:tournamentId/stages", protect, requireOrgScoped(orgIdOfTournament), requireBroadcastPermission("broadcast.view", orgIdOfTournament), async (req, res) => {
  try { res.json({ success: true, stages: await tTools.stages(req.params.tournamentId) }); } catch (e) { handleErr(res, e); }
});
router.post("/tournaments/:tournamentId/stages/advance", protect, requireOrgScoped(orgIdOfTournament), requireBroadcastPermission("broadcast.lobby_manage", orgIdOfTournament), async (req, res) => {
  try {
    const b = req.body || {};
    await broadcastLock.assertResourceNotLockedByOther(String(b.targetMatchId || ""), "LOBBY_MAPPING", req.user.id);
    const r = await tTools.advance(req.params.tournamentId, { stageName: b.stageName || null, groupIds: Array.isArray(b.groupIds) && b.groupIds.length ? b.groupIds : null, topN: b.topN, targetMatchId: b.targetMatchId });
    await writeLog(req.user.id, "BROADCAST_STAGE_ADVANCE", "BroadcastMatch", String(b.targetMatchId), `${r.added.length} takım Maç ${r.targetMatchNo}'a aktarıldı (${b.stageName || "aşamasız"}, ilk ${b.topN})`, req.ip, req.headers["user-agent"], null, r).catch(() => {});
    realtime.emitRosterChanged(getIo(req), req.params.tournamentId, { matchId: b.targetMatchId });
    res.json({ success: true, ...r });
  } catch (e) { handleErr(res, e); }
});
router.get("/tournaments/:tournamentId/score-rule/templates", protect, requireOrgScoped(orgIdOfTournament), requireBroadcastPermission("broadcast.view", orgIdOfTournament), async (req, res) => {
  res.json({ success: true, templates: tTools.TEMPLATES });
});
router.post("/tournaments/:tournamentId/score-rule/template", protect, requireOrgScoped(orgIdOfTournament), requireBroadcastPermission("broadcast.edit_score", orgIdOfTournament), async (req, res) => {
  try {
    const before = await prisma.broadcastScoreRule.findUnique({ where: { tournamentId: req.params.tournamentId } });
    const rule = await tTools.applyTemplate(req.params.tournamentId, req.body?.key);
    await writeLog(req.user.id, "BROADCAST_SCORE_TEMPLATE", "BroadcastScoreRule", req.params.tournamentId, `Puan şablonu: ${req.body?.key}`, req.ip, req.headers["user-agent"], before, rule).catch(() => {});
    await scoreEngine.recalculateTournament(req.params.tournamentId);
    tTools.invalidateSmash(req.params.tournamentId);
    res.json({ success: true, scoreRule: { ...rule, placementPoints: JSON.parse(rule.placementPointsJson || "{}"), tieBreakers: JSON.parse(rule.tieBreakersJson || "[]") } });
  } catch (e) { handleErr(res, e); }
});

// Aşama 8 — Team Spotlight overlay sahnesi. /ranking ile AYNI token-veya-staff
// deseni.
router.get("/tournaments/:tournamentId/teams/:teamId/spotlight", broadcastOverlayDataLimiter, async (req, res) => {
  try {
    const token = req.query.token;
    const groupId = req.query.groupId || null;
    if (token) {
      const result = await overlayTokenService.verifyOverlayToken(token, { ip: req.ip, referrer: req.headers.referer, ua: req.headers["user-agent"] });
      if (!result || result.tournamentId !== req.params.tournamentId) {
        return res.status(401).json({ success: false, message: "Geçersiz overlay token" });
      }
      const spotlight = await scoreEngine.calculateTeamSpotlight(req.params.tournamentId, req.params.teamId, groupId);
      return res.json({ success: true, spotlight });
    }
    return protect(req, res, () =>
      requireAnyRole(BROADCAST_MANAGE_ROLES)(req, res, () =>
        requireOrgScoped(orgIdOfTournament)(req, res, async () => {
          const spotlight = await scoreEngine.calculateTeamSpotlight(req.params.tournamentId, req.params.teamId, groupId);
          res.json({ success: true, spotlight });
        })
      )
    );
  } catch (e) { handleErr(res, e); }
});

// GET /api/broadcast/tournaments/:tournamentId/active-match — overlay'in
// URL'de matchId OLMADAN "şu an hangi maç canlı" diye sorabilmesi için.
// Bu sayede "master" overlay linki bir kere üretilip hep aynı kalabilir —
// admin yeni bir maç başlattığında overlay kendisi o maça geçer, link
// tekrar kopyalanmasına gerek kalmaz. LIVE durumundaki en son maç yoksa
// turnuvadaki en son oluşturulan maç döner. /state ile AYNI token-veya-staff deseni.
router.get("/tournaments/:tournamentId/active-match", broadcastOverlayDataLimiter, async (req, res) => {
  try {
    // 2026-12-18 — canlı/duraklatılmış → operatörün en son dokunduğu maç → en son oluşturulan
    const resolve = () => require("../lib/broadcastActiveMatch").resolveActiveMatch(req.params.tournamentId);

    const token = req.query.token;
    if (token) {
      const result = await overlayTokenService.verifyOverlayToken(token, { ip: req.ip, referrer: req.headers.referer, ua: req.headers["user-agent"] });
      if (!result || result.tournamentId !== req.params.tournamentId) {
        return res.status(401).json({ success: false, message: "Geçersiz overlay token" });
      }
      const match = await resolve();
      if (!match) return res.status(404).json({ success: false, message: "Bu turnuvada henüz maç yok" });
      return res.json({ success: true, matchId: match.id, status: match.status });
    }
    return protect(req, res, () =>
      requireAnyRole(BROADCAST_MANAGE_ROLES)(req, res, () =>
        requireOrgScoped(orgIdOfTournament)(req, res, async () => {
          const match = await resolve();
          if (!match) return res.status(404).json({ success: false, message: "Bu turnuvada henüz maç yok" });
          res.json({ success: true, matchId: match.id, status: match.status });
        })
      )
    );
  } catch (e) { handleErr(res, e); }
});

// ══════════════════════════════════════════════════════════════════════════
// REPLAY / HIGHLIGHT MARKER
// ══════════════════════════════════════════════════════════════════════════

// 2026-12-16 — kurallar lib/broadcastReplay.js (olay türü listeden, takım/oyuncu bu maçtan, kısa açıklama).
// videoPath istemciden ALINMAZ — yalnız OBS'ten yakalama (/capture) yazar.
const replayRules = require("../lib/broadcastReplay");
// Ekrandaki anı ve yayına alınmış anların listesini açık ekranlara gönderir.
const pushReplay = async (req, matchId, clip) => {
  const m = await prisma.broadcastMatch.findUnique({ where: { id: matchId }, select: { tournamentId: true } });
  if (m) realtime.emitReplayTrigger(getIo(req), m.tournamentId, { matchId, clip, highlights: await replayRules.airedHighlights(matchId) });
};
const replayErr = (res, e) => (e.status === 400 ? res.status(400).json({ success: false, code: e.code, message: e.message }) : handleErr(res, e));

router.post("/matches/:matchId/replay-markers", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.replay_manage", orgIdOfMatch), async (req, res) => {
  try {
    const match = await prisma.broadcastMatch.findUnique({ where: { id: req.params.matchId }, select: { id: true } });
    if (!match) return res.status(404).json({ success: false, message: "Maç bulunamadı" });
    const data = await replayRules.cleanMarker(match.id, req.body);
    const clip = await prisma.broadcastReplayClip.create({
      data: { broadcastMatchId: match.id, ...data, createdBy: req.user.id },
    });
    res.json({ success: true, clip });
  } catch (e) { replayErr(res, e); }
});

// Düzenle (yayındaysa açık ekranlar da güncellenir).
router.patch("/matches/:matchId/replay-markers/:markerId", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.replay_manage", orgIdOfMatch), async (req, res) => {
  try {
    const clip = await prisma.broadcastReplayClip.findFirst({ where: { id: req.params.markerId, broadcastMatchId: req.params.matchId } });
    if (!clip) return res.status(404).json({ success: false, message: "Tekrar işareti bulunamadı" });
    const data = await replayRules.cleanMarker(req.params.matchId, req.body, { partial: true });
    const updated = await prisma.broadcastReplayClip.update({ where: { id: clip.id }, data });
    const current = await replayRules.currentReplay(req.params.matchId);
    if (updated.triggeredAt) await pushReplay(req, req.params.matchId, current);
    res.json({ success: true, clip: updated });
  } catch (e) { replayErr(res, e); }
});

router.delete("/matches/:matchId/replay-markers/:markerId", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.replay_manage", orgIdOfMatch), async (req, res) => {
  try {
    const clip = await prisma.broadcastReplayClip.findFirst({ where: { id: req.params.markerId, broadcastMatchId: req.params.matchId } });
    if (!clip) return res.status(404).json({ success: false, message: "Tekrar işareti bulunamadı" });
    await prisma.broadcastReplayClip.delete({ where: { id: clip.id } });
    if (clip.triggeredAt) await pushReplay(req, req.params.matchId, await replayRules.currentReplay(req.params.matchId));
    res.json({ success: true });
  } catch (e) { handleErr(res, e); }
});

// Ekrandaki tekrar bilgisini kaldır (işaretler silinmez).
router.post("/matches/:matchId/replay-markers/clear", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.replay_manage", orgIdOfMatch), async (req, res) => {
  try {
    const match = await prisma.broadcastMatch.findUnique({ where: { id: req.params.matchId }, select: { id: true, tournamentId: true } });
    if (!match) return res.status(404).json({ success: false, message: "Maç bulunamadı" });
    await prisma.broadcastReplayClip.updateMany({ where: { broadcastMatchId: match.id, triggeredAt: { not: null } }, data: { triggeredAt: null } });
    await pushReplay(req, match.id, null);
    res.json({ success: true });
  } catch (e) { handleErr(res, e); }
});

router.get("/matches/:matchId/replay-markers", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.replay_manage", orgIdOfMatch), async (req, res) => {
  try {
    const clips = await prisma.broadcastReplayClip.findMany({
      where: { broadcastMatchId: req.params.matchId },
      orderBy: { createdAt: "desc" },
    });
    res.json({ success: true, clips });
  } catch (e) { handleErr(res, e); }
});

// Admin "replay'i yayına al" butonu — replay:trigger event'ini tetikler.
router.post("/matches/:matchId/replay-markers/:markerId/trigger", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.replay_manage", orgIdOfMatch), async (req, res) => {
  try {
    const match = await prisma.broadcastMatch.findUnique({ where: { id: req.params.matchId } });
    if (!match) return res.status(404).json({ success: false, message: "Maç bulunamadı" });
    const clip = await prisma.broadcastReplayClip.findFirst({ where: { id: req.params.markerId, broadcastMatchId: req.params.matchId } });
    if (!clip) return res.status(404).json({ success: false, message: "Replay marker bulunamadı" });

    // yayına alınma anı saklanır → OBS sayfası yenilense de ekrandaki tekrar bilgisi geri gelir
    const onAir = await prisma.broadcastReplayClip.update({ where: { id: clip.id }, data: { triggeredAt: new Date() } });
    await pushReplay(req, match.id, onAir);
    res.json({ success: true, clip: onAir });
  } catch (e) { handleErr(res, e); }
});

// Faz 6 — Replay Buffer (spec madde 14). Turnuvanın bağlı bir OBS Bridge'i
// varsa "Replay Buffer'ı kaydet" komutunu gönderir, dönen dosya yolunu bu
// marker'a bağlar. Bridge yoksa/bağlı değilse net bir hata döner (timeout
// beklemeden) — start/stop için ayrı uç YOK, mevcut genel
// POST /obs-bridges/:bridgeId/command zaten yeterli (command: startReplayBuffer|stopReplayBuffer).
router.post("/matches/:matchId/replay-markers/:markerId/capture", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.control_scene", orgIdOfMatch), async (req, res) => {
  try {
    const match = await prisma.broadcastMatch.findUnique({ where: { id: req.params.matchId } });
    if (!match) return res.status(404).json({ success: false, message: "Maç bulunamadı" });
    const clip = await prisma.broadcastReplayClip.findFirst({ where: { id: req.params.markerId, broadcastMatchId: req.params.matchId } });
    if (!clip) return res.status(404).json({ success: false, message: "Replay marker bulunamadı" });

    const bridge = await prisma.broadcastObsBridge.findFirst({ where: { tournamentId: match.tournamentId, connectionStatus: "CONNECTED", revokedAt: null } });
    if (!bridge) return res.status(409).json({ success: false, message: "Bu turnuvaya bağlı bir OBS Bridge yok — Replay Buffer için OBS Bridge gerekli" });

    const io = getIo(req);
    if (!io) return res.status(503).json({ success: false, message: "Realtime sunucu kullanılamıyor" });

    const responses = await new Promise((resolve, reject) => {
      io.of("/broadcast")
        .to(`bridge:${bridge.id}`)
        .timeout(8000)
        .emit("bridge:command", { command: "saveReplayBuffer", params: {} }, (err, res2) => (err ? reject(err) : resolve(res2)));
    });
    const response = responses?.[0];
    if (!response?.success) {
      return res.status(502).json({ success: false, message: response?.message || "Replay Buffer kaydı başarısız" });
    }

    const updatedClip = await prisma.broadcastReplayClip.update({
      where: { id: clip.id },
      data: { videoPath: response.result?.savedReplayPath || null },
    });
    res.json({ success: true, clip: updatedClip });
  } catch (e) {
    if (e?.message === "operation has timed out") {
      return res.status(504).json({ success: false, message: "Bridge yanıt vermedi (zaman aşımı)" });
    }
    handleErr(res, e);
  }
});

// ══════════════════════════════════════════════════════════════════════════
// OVERLAY TOKEN (OBS Browser Source — salt-okunur)
// ══════════════════════════════════════════════════════════════════════════

// Not: eskiden burada plan-bazlı bir kısıtlama vardı (PLUS/abonesiz org
// overlay token üretemez). Kaldırıldı — Broadcast Engine'in TAMAMI (bu uç
// dahil) artık plan durumundan bağımsız, sadece yukarıdaki requireOrgScoped
// sarmalayıcısının uyguladığı aktivasyon key gate'ine tabi.
router.post("/tournaments/:tournamentId/overlay-token", protect, requireOrgScoped(orgIdOfTournament), requireBroadcastPermission("broadcast.obs_token_generate", orgIdOfTournament), async (req, res) => {
  try {
    const { label, allowedIp, allowedReferrer, expiresInHours, maxDevices } = req.body;
    // 2026-12-15 (f1) — amaç anahtarı yalnız güvenli karakterler; kişiye özel önizleme
    // linki kişinin kendi kimliğiyle ayrılır (başkasının önizleme linkini almasın).
    let purpose = typeof req.body.purpose === "string" ? req.body.purpose.replace(/[^a-z0-9:_-]/gi, "").slice(0, 120) : null;
    if (purpose && purpose.startsWith("preview")) purpose = `preview:${req.user.id}`;
    const result = await overlayTokenService.createOverlayToken(req.params.tournamentId, req.user.id, label, {
      allowedIp, allowedReferrer, expiresInHours, purpose: purpose || null, reuse: req.body.reuse !== false,
      maxDevices: maxDevices === undefined || maxDevices === null || maxDevices === "" ? null : Number(maxDevices),
    });
    if (result.reused) return res.json({ success: true, ...result });
    await writeLog(req.user.id, "BROADCAST_OVERLAY_TOKEN_CREATE", "Tournament", req.params.tournamentId,
      `${req.user.username} → Overlay token üretildi${label ? ` (${label})` : ""}${allowedIp ? ` IP-kısıtlı:${allowedIp}` : ""}${expiresInHours ? ` ${expiresInHours}sa sonra dolar` : ""}`, req.ip, req.headers["user-agent"]);
    // token sadece BU yanıtta bir kez döner — bir daha asla okunamaz
    res.json({ success: true, ...result });
  } catch (e) { handleErr(res, e); }
});

// 2026-12-15 (f1) — kullanılmayan linkleri toplu iptal
router.post("/tournaments/:tournamentId/overlay-tokens/revoke-unused", protect, requireOrgScoped(orgIdOfTournament), requireBroadcastPermission("broadcast.obs_token_generate", orgIdOfTournament), async (req, res) => {
  try {
    const count = await overlayTokenService.revokeUnused(req.params.tournamentId);
    await writeLog(req.user.id, "BROADCAST_OVERLAY_TOKEN_REVOKE_UNUSED", "Tournament", req.params.tournamentId,
      `${req.user.username} → Kullanılmayan ${count} overlay linki iptal edildi`, req.ip, req.headers["user-agent"]);
    res.json({ success: true, count });
  } catch (e) { handleErr(res, e); }
});

// 2026-12-15 (o3) — linkin cihaz listesini sıfırla (OBS bilgisayarı değişince)
router.post("/tournaments/:tournamentId/overlay-tokens/:tokenId/reset-devices", protect, requireOrgScoped(orgIdOfTournament), requireBroadcastPermission("broadcast.obs_token_generate", orgIdOfTournament), async (req, res) => {
  try {
    const ok = await overlayTokenService.resetDevices(req.params.tokenId, req.params.tournamentId);
    if (!ok) return res.status(404).json({ success: false, message: "Link bulunamadı" });
    await writeLog(req.user.id, "BROADCAST_OVERLAY_TOKEN_RESET_DEVICES", "Tournament", req.params.tournamentId,
      `${req.user.username} → Overlay linkinin cihazları sıfırlandı`, req.ip, req.headers["user-agent"]);
    res.json({ success: true });
  } catch (e) { handleErr(res, e); }
});

// Faz 5 — spec madde 10 "Tüm oturumları kapat". Token sızıntısı şüphesinde
// tüm aktif overlay token'ları tek tıkla iptal eder.
router.post("/tournaments/:tournamentId/overlay-tokens/revoke-all", protect, requireOrgScoped(orgIdOfTournament), requireBroadcastPermission("broadcast.obs_token_generate", orgIdOfTournament), async (req, res) => {
  try {
    const count = await overlayTokenService.revokeAllTokens(req.params.tournamentId);
    await writeLog(req.user.id, "BROADCAST_OVERLAY_TOKEN_REVOKE_ALL", "Tournament", req.params.tournamentId,
      `${req.user.username} → Tüm overlay token'ları iptal etti (${count} adet)`, req.ip, req.headers["user-agent"]);
    notifyTournamentStaff(getIo(req), req.params.tournamentId, {
      level: "WARNING", title: `Tüm overlay token'ları iptal edildi (${count})`, body: `İptal eden: ${req.user.username}`, type: "BROADCAST_OVERLAY_TOKENS_REVOKED_ALL",
    });
    res.json({ success: true, count });
  } catch (e) { handleErr(res, e); }
});

router.get("/tournaments/:tournamentId/overlay-tokens", protect, requireOrgScoped(orgIdOfTournament), requireBroadcastPermission("broadcast.obs_token_generate", orgIdOfTournament), async (req, res) => {
  try {
    const tokens = await overlayTokenService.listOverlayTokens(req.params.tournamentId);
    res.json({ success: true, tokens });
  } catch (e) { handleErr(res, e); }
});

router.delete("/tournaments/:tournamentId/overlay-tokens/:tokenId", protect, requireOrgScoped(orgIdOfTournament), requireBroadcastPermission("broadcast.obs_token_generate", orgIdOfTournament), async (req, res) => {
  try {
    const ok = await overlayTokenService.revokeOverlayToken(req.params.tokenId, req.params.tournamentId);
    if (!ok) return res.status(404).json({ success: false, message: "Token bulunamadı veya zaten iptal edilmiş" });
    await writeLog(req.user.id, "BROADCAST_OVERLAY_TOKEN_REVOKE", "Tournament", req.params.tournamentId,
      `${req.user.username} → Overlay token iptal edildi`, req.ip, req.headers["user-agent"]);
    notifyTournamentStaff(getIo(req), req.params.tournamentId, {
      level: "INFO", title: "Overlay token iptal edildi", body: `İptal eden: ${req.user.username}`, type: "BROADCAST_OVERLAY_TOKEN_REVOKED",
    });
    res.json({ success: true });
  } catch (e) { handleErr(res, e); }
});

// ── İkinci tur Faz D — Overlay Sağlık Merkezi (yayın motoru v2 şartnamesi bölüm 24) ──
// Bağlı (disconnectedAt=null) VE son 10dk içinde bağlanmış kapanmış oturumlar
// birlikte döner — panel "az önce koptu" durumunu da gösterebilsin diye.
router.get("/tournaments/:tournamentId/overlay-sessions", protect, requireOrgScoped(orgIdOfTournament), requireBroadcastPermission("broadcast.view", orgIdOfTournament), async (req, res) => {
  try {
    const sessions = await prisma.broadcastOverlaySession.findMany({
      where: {
        tournamentId: req.params.tournamentId,
        OR: [{ disconnectedAt: null }, { disconnectedAt: { gt: new Date(Date.now() - 10 * 60 * 1000) } }],
      },
      orderBy: { connectedAt: "desc" },
      take: 100,
    });
    res.json({ success: true, sessions });
  } catch (e) { handleErr(res, e); }
});

const orgIdOfOverlaySession = async (req) => {
  const s = await prisma.broadcastOverlaySession.findUnique({ where: { id: req.params.sessionId }, select: { tournamentId: true } });
  if (!s) return null;
  const t = await prisma.tournament.findUnique({ where: { id: s.tournamentId }, select: { organizationId: true } });
  return t?.organizationId ?? null;
};

// Bağlı bir overlay'e yeniden yükle/cache temizle komutu — bridge:command ile
// AYNI ack+timeout deseni. Overlay sayfası ack'i HEMEN gönderir (reload/cache
// temizleme işleminden ÖNCE — reload sayfayı/soketi anında kapatacağı için).
router.post("/overlay-sessions/:sessionId/command", protect, requireOrgScoped(orgIdOfOverlaySession), requireBroadcastPermission("broadcast.control_scene", orgIdOfOverlaySession), async (req, res) => {
  try {
    const { command } = req.body; // RELOAD | CLEAR_CACHE
    if (!["RELOAD", "CLEAR_CACHE"].includes(command)) {
      return res.status(400).json({ success: false, message: "Geçersiz command (RELOAD | CLEAR_CACHE)" });
    }
    const session = await prisma.broadcastOverlaySession.findUnique({ where: { id: req.params.sessionId } });
    if (!session) return res.status(404).json({ success: false, message: "Overlay oturumu bulunamadı" });
    if (session.disconnectedAt) return res.status(409).json({ success: false, message: "Bu overlay artık bağlı değil" });

    const io = getIo(req);
    if (!io) return res.status(503).json({ success: false, message: "Realtime sunucu kullanılamıyor" });

    const room = `overlay-session:${session.socketId}`;
    const ackResult = await new Promise((resolve, reject) => {
      io.of("/broadcast")
        .to(room)
        .timeout(5000)
        .emit("overlay:command", { command }, (err, res2) => (err ? reject(err) : resolve(res2)));
    });
    if (!ackResult || !ackResult.length) {
      return res.status(504).json({ success: false, message: "Overlay yanıt vermedi (zaman aşımı)" });
    }
    res.json({ success: true });
  } catch (e) {
    if (e?.message === "operation has timed out") {
      return res.status(504).json({ success: false, message: "Overlay yanıt vermedi (zaman aşımı)" });
    }
    handleErr(res, e);
  }
});

// GET /api/broadcast/matches/:matchId/state?token=... — OBS overlay'i tüketir.
// overlayOrStaff: geçerli overlay token VEYA giriş yapmış org-yetkili staff.
router.get("/matches/:matchId/state", broadcastOverlayDataLimiter, async (req, res) => {
  try {
    const match = await prisma.broadcastMatch.findUnique({ where: { id: req.params.matchId }, select: { tournamentId: true } });
    if (!match) return res.status(404).json({ success: false, message: "Maç bulunamadı" });

    const token = req.query.token;
    if (token) {
      const result = await overlayTokenService.verifyOverlayToken(token, { ip: req.ip, referrer: req.headers.referer, ua: req.headers["user-agent"] });
      if (!result || result.tournamentId !== match.tournamentId) {
        return res.status(401).json({ success: false, message: "Geçersiz overlay token" });
      }
    } else {
      // Token yoksa normal staff girişini iste (kontrol paneli önizlemesi için)
      return protect(req, res, () =>
        requireAnyRole(BROADCAST_MANAGE_ROLES)(req, res, () =>
          requireOrgScoped(orgIdOfMatch)(req, res, async () => {
            const state = await realtime.buildLiveStatePayload(req.params.matchId);
            res.json({ success: true, match: state });
          })
        )
      );
    }

    const state = await realtime.buildLiveStatePayload(req.params.matchId);
    res.json({ success: true, match: state });
  } catch (e) { handleErr(res, e); }
});

// ══════════════════════════════════════════════════════════════════════════
// BROADCAST ASSET (organizasyon-bazlı logo/lower-third/sponsor-banner/arka
// plan kütüphanesi — Faz 1/2. BroadcastTheme.logoAssetId/backgroundAssetId ve
// sponsor logoUrl/bannerUrl alanları buradan üretilen url'i kullanır.)
// ══════════════════════════════════════════════════════════════════════════

const ASSET_TYPES = ["LOGO", "LOWER_THIRD", "SPONSOR_BANNER", "BACKGROUND", "STINGER", "TROPHY"];

router.post(
  "/organizations/:organizationId/assets",
  protect,
  requireOrgScoped(orgIdOfParam),
  requireBroadcastPermission("broadcast.manage_assets", orgIdOfParam),
  makeUpload(5 * 1024 * 1024).single("image"),
  async (req, res) => {
    try {
      if (!req.file) return res.status(400).json({ success: false, message: "Dosya seçilmedi veya yüklenemedi" });

      if (!checkMimeType(req.file.path, ["jpg", "png", "webp", "gif"])) {
        safeDelete(req.file.path);
        return res.status(400).json({ success: false, message: "Geçersiz dosya türü. Yalnızca JPG, PNG, WEBP veya GIF yükleyebilirsiniz." });
      }

      // AŞAMA 24 — zararlı dosya taraması (ClamAV yapılandırılmışsa)
      const assetScan = await scanForMalware(req.file.path);
      if (assetScan.infected) {
        safeDelete(req.file.path);
        return res.status(400).json({ success: false, message: "Dosya güvenlik taramasından geçemedi." });
      }

      const { type, label } = req.body;
      if (!ASSET_TYPES.includes(type)) {
        safeDelete(req.file.path);
        return res.status(400).json({ success: false, message: `Geçersiz asset tipi. Seçenekler: ${ASSET_TYPES.join(", ")}` });
      }

      const asset = await prisma.broadcastAsset.create({
        data: {
          organizationId: req.params.organizationId,
          type,
          label: label || null,
          url: `/uploads/images/${req.file.filename}`,
        },
      });
      res.json({ success: true, asset });
    } catch (e) { handleErr(res, e); }
  },
  handleMulterError
);

router.get("/organizations/:organizationId/assets", protect, requireOrgScoped(orgIdOfParam), requireBroadcastPermission("broadcast.manage_assets", orgIdOfParam), async (req, res) => {
  try {
    const assets = await prisma.broadcastAsset.findMany({
      where: { organizationId: req.params.organizationId },
      orderBy: { createdAt: "desc" },
    });
    res.json({ success: true, assets });
  } catch (e) { handleErr(res, e); }
});

router.delete("/organizations/:organizationId/assets/:assetId", protect, requireOrgScoped(orgIdOfParam), requireBroadcastPermission("broadcast.manage_assets", orgIdOfParam), async (req, res) => {
  try {
    const asset = await prisma.broadcastAsset.findUnique({ where: { id: req.params.assetId } });
    if (!asset || asset.organizationId !== req.params.organizationId) {
      return res.status(404).json({ success: false, message: "Asset bulunamadı" });
    }
    await prisma.broadcastAsset.delete({ where: { id: req.params.assetId } });
    // Diskteki dosyayı da temizle — sadece kendi upload klasörümüzdeki dosyalar (harici URL'ler dokunulmadan kalır)
    if (asset.url?.startsWith("/uploads/images/")) {
      safeDelete(path.join(__dirname, "..", asset.url));
    }
    res.json({ success: true });
  } catch (e) { handleErr(res, e); }
});

// ── İkinci tur Faz F — çok kanallı bildirim ayarları (yayın motoru v2 şartnamesi
// bölüm 23/26). Mevcut in-app Notification + socket kanalı (lib/broadcastNotify.js)
// DEĞİŞMEDİ — bunlar org'un isteğe bağlı açtığı EK kanallar. Webhook URL'i
// asla düz döndürülmez (yalnızca "yapılandırılmış mı" bilgisi) — RefreshToken/
// overlayToken'daki "hash-only, plain sadece üretim anında bir kez" ilkesiyle
// AYNI ihtiyat, farkı: bu bir sır değil ama üçüncü bir tarafın panelde
// görüp değiştirmesini istemeyiz, sadece org'un kendisi değiştirebilir.
// ══════════════════════════════════════════════════════════════════════════
router.get("/organizations/:organizationId/notification-settings", protect, requireOrgScoped(orgIdOfParam), requireBroadcastPermission("broadcast.manage_notifications", orgIdOfParam), async (req, res) => {
  try {
    const org = await prisma.organization.findUnique({
      where: { id: req.params.organizationId },
      select: { broadcastWebhookUrl: true, broadcastNotifyEmail: true, contactEmail: true },
    });
    if (!org) return res.status(404).json({ success: false, message: "Organizasyon bulunamadı" });
    res.json({ success: true, settings: { webhookConfigured: !!org.broadcastWebhookUrl, notifyEmail: org.broadcastNotifyEmail, contactEmail: org.contactEmail } });
  } catch (e) { handleErr(res, e); }
});

router.patch("/organizations/:organizationId/notification-settings", protect, requireOrgScoped(orgIdOfParam), requireBroadcastPermission("broadcast.manage_notifications", orgIdOfParam), async (req, res) => {
  try {
    const { webhookUrl, notifyEmail } = req.body;
    if (webhookUrl && !/^https?:\/\//i.test(webhookUrl)) {
      return res.status(400).json({ success: false, message: "webhookUrl http:// veya https:// ile başlamalı" });
    }
    const data = {};
    if (webhookUrl !== undefined) data.broadcastWebhookUrl = webhookUrl || null;
    if (notifyEmail !== undefined) data.broadcastNotifyEmail = !!notifyEmail;
    const org = await prisma.organization.update({ where: { id: req.params.organizationId }, data });
    await writeLog(req.user.id, "BROADCAST_NOTIFICATION_SETTINGS_UPDATE", "Organization", req.params.organizationId,
      `${req.user.username} → Bildirim ayarları güncellendi (webhook: ${data.broadcastWebhookUrl !== undefined ? (data.broadcastWebhookUrl ? "ayarlandı" : "kaldırıldı") : "değişmedi"}, e-posta: ${org.broadcastNotifyEmail ? "açık" : "kapalı"})`,
      req.ip, req.headers["user-agent"]);
    res.json({ success: true, settings: { webhookConfigured: !!org.broadcastWebhookUrl, notifyEmail: org.broadcastNotifyEmail, contactEmail: org.contactEmail } });
  } catch (e) { handleErr(res, e); }
});

// ══════════════════════════════════════════════════════════════════════════
// TEMA
// ══════════════════════════════════════════════════════════════════════════

router.get("/tournaments/:tournamentId/theme", protect, requireOrgScoped(orgIdOfTournament), requireBroadcastPermission("broadcast.manage_assets", orgIdOfTournament), async (req, res) => {
  try {
    const theme = await prisma.broadcastTheme.findUnique({ where: { tournamentId: req.params.tournamentId } });
    res.json({ success: true, theme: theme || null });
  } catch (e) { handleErr(res, e); }
});

// Faz 6 — her PUT sonrası bir BroadcastThemeVersion anlık görüntüsü alınır
// (spec madde 17 "Tema sürümleme"). BroadcastTheme'in kendisi hâlâ "canlı/
// yayındaki" satır — overlay'in okuduğu kaynak DEĞİŞMEDİ, sadece geçmiş
// üstüne eklendi.
async function snapshotThemeVersion(tournamentId, theme, createdBy) {
  const last = await prisma.broadcastThemeVersion.findFirst({ where: { tournamentId }, orderBy: { version: "desc" } });
  const nextVersion = (last?.version || 0) + 1;
  return prisma.broadcastThemeVersion.create({
    data: {
      tournamentId, version: nextVersion, createdBy,
      primaryColor: theme.primaryColor, primaryDark: theme.primaryDark, backgroundColor: theme.backgroundColor,
      accentColor: theme.accentColor, logoAssetId: theme.logoAssetId, backgroundAssetId: theme.backgroundAssetId,
      fontFamily: theme.fontFamily, loadingLogoPosition: theme.loadingLogoPosition, loadingLogoSize: theme.loadingLogoSize,
      backgroundType: theme.backgroundType, backgroundAnimation: theme.backgroundAnimation, backgroundDim: theme.backgroundDim,
    },
  });
}

// ── 2026-12-15 Yayın seçenekleri (f5 dil, g8 ana görsel, b4 ses, b1 sahne akışı,
// c1 herkese açık sonuçlar, g2 WWCD olasılığı, c2 tahmin şeridi). Tema sürümlerinden
// ayrı tutulur (renk/logo sürüm geçmişini kirletmesin).
const broadcastOptions = require("../lib/broadcastOptions");
router.get("/tournaments/:tournamentId/broadcast-options", protect, requireOrgScoped(orgIdOfTournament), requireBroadcastPermission("broadcast.view", orgIdOfTournament), async (req, res) => {
  try { res.json({ success: true, options: await broadcastOptions.get(req.params.tournamentId) }); } catch (e) { handleErr(res, e); }
});
router.patch("/tournaments/:tournamentId/broadcast-options", protect, requireOrgScoped(orgIdOfTournament), requireBroadcastPermission("broadcast.manage_assets", orgIdOfTournament), async (req, res) => {
  try {
    const { before, after } = await broadcastOptions.update(req.params.tournamentId, req.body || {});
    await writeLog(req.user.id, "BROADCAST_OPTIONS_UPDATE", "BroadcastTheme", req.params.tournamentId, Object.keys(req.body || {}).join(","), req.ip, req.headers["user-agent"], before, after).catch(() => {});
    const changed = Object.keys(req.body || {}).filter((k) => JSON.stringify(before[k]) !== JSON.stringify(after[k]));
    if (changed.length) await undoLib.record({ matchId: null, tournamentId: req.params.tournamentId, user: req.user, kind: "OPTIONS", label: `Yayın seçenekleri: ${changed.join(", ")}`, target: "options", payload: { before: Object.fromEntries(changed.map((k) => [k, before[k]])) } }).catch(() => {});
    realtime.emitRosterChanged(getIo(req), req.params.tournamentId, { allMatches: true, reason: "options" });
    res.json({ success: true, options: after });
  } catch (e) { handleErr(res, e); }
});

// 2026-12-16 — "Yayın başlıyor" arka plan videosu yükleme (kullanıcı: "yayın başlayana kadar
// bir şeyler oynasın, izleyici sıkılmasın"). Yalnız dosyayı kaydeder; ekrana koymak için
// ardından PATCH broadcast-options { startingVideoUrl } (AdminLog + geri al oradan).
const STARTING_VIDEO_MAX_MB = Number(process.env.BROADCAST_VIDEO_MAX_MB || 300);
router.post("/tournaments/:tournamentId/starting-video", protect, requireOrgScoped(orgIdOfTournament), requireBroadcastPermission("broadcast.manage_assets", orgIdOfTournament), makeVideoUpload(STARTING_VIDEO_MAX_MB * 1024 * 1024).single("video"), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ success: false, message: "Video seçilmedi veya yüklenemedi" });
    const isWebm = req.file.filename.endsWith(".webm");
    if (!checkMimeType(req.file.path, [isWebm ? "webm" : "mp4"])) {
      safeDelete(req.file.path);
      return res.status(400).json({ success: false, message: "Dosya gerçek bir MP4/WEBM videosu değil" });
    }
    const scan = await scanForMalware(req.file.path);
    if (scan.infected) { safeDelete(req.file.path); return res.status(400).json({ success: false, message: "Dosya güvenlik taramasından geçemedi." }); }
    const url = `/uploads/videos/${req.file.filename}`;
    const orgId = await orgIdOfTournament(req).catch(() => null);
    await media.registerUpload({ url, name: req.body?.name || req.file.originalname, kind: "STARTING_VIDEO", organizationId: orgId, createdBy: req.user.id });
    res.json({ success: true, url, sizeMb: +(req.file.size / 1048576).toFixed(1) });
  } catch (e) { if (req.file) safeDelete(req.file.path); handleErr(res, e); }
}, (err, req, res, next) => {
  if (err?.code === "LIMIT_FILE_SIZE") return res.status(400).json({ success: false, message: `Video çok büyük (en fazla ${STARTING_VIDEO_MAX_MB} MB)` });
  return handleMulterError(err, req, res, next);
});

const LOADING_LOGO_POSITIONS = ["TOP_LEFT", "TOP_RIGHT", "CENTER"];
const BACKGROUND_TYPES = ["SOLID", "GRADIENT", "IMAGE"];
const BACKGROUND_ANIMATIONS = ["NONE", "SUBTLE"];

router.put("/tournaments/:tournamentId/theme", protect, requireOrgScoped(orgIdOfTournament), requireBroadcastPermission("broadcast.manage_assets", orgIdOfTournament), async (req, res) => {
  try {
    await broadcastLock.assertResourceNotLockedByOther(req.params.tournamentId, "THEME_PUBLISHING", req.user.id);
    const {
      primaryColor, primaryDark, backgroundColor, accentColor, logoAssetId, backgroundAssetId, fontFamily,
      loadingLogoPosition, loadingLogoSize, backgroundType, backgroundAnimation, backgroundDim,
    } = req.body;
    if (loadingLogoPosition !== undefined && !LOADING_LOGO_POSITIONS.includes(loadingLogoPosition)) {
      return res.status(400).json({ success: false, message: "Geçersiz tuşma logosu konumu" });
    }
    if (backgroundType !== undefined && !BACKGROUND_TYPES.includes(backgroundType)) {
      return res.status(400).json({ success: false, message: "Geçersiz arka plan tipi" });
    }
    if (backgroundAnimation !== undefined && !BACKGROUND_ANIMATIONS.includes(backgroundAnimation)) {
      return res.status(400).json({ success: false, message: "Geçersiz arka plan animasyonu" });
    }
    if (backgroundDim !== undefined && (typeof backgroundDim !== "number" || backgroundDim < 0 || backgroundDim > 100)) {
      return res.status(400).json({ success: false, message: "Karartma 0-100 arası olmalı" });
    }
    if (loadingLogoSize !== undefined && (typeof loadingLogoSize !== "number" || loadingLogoSize < 40 || loadingLogoSize > 400)) {
      return res.status(400).json({ success: false, message: "Tuşma logosu boyutu 40-400px arası olmalı" });
    }
    const data = {
      primaryColor, primaryDark, backgroundColor, accentColor, logoAssetId, backgroundAssetId, fontFamily,
      loadingLogoPosition, loadingLogoSize, backgroundType, backgroundAnimation, backgroundDim,
    };
    Object.keys(data).forEach((k) => data[k] === undefined && delete data[k]);

    const theme = await prisma.broadcastTheme.upsert({
      where: { tournamentId: req.params.tournamentId },
      update: data,
      create: { tournamentId: req.params.tournamentId, ...data },
    });
    const version = await snapshotThemeVersion(req.params.tournamentId, theme, req.user.id);
    res.json({ success: true, theme, version: version.version });
  } catch (e) { handleErr(res, e); }
});

router.get("/tournaments/:tournamentId/theme/versions", protect, requireOrgScoped(orgIdOfTournament), requireBroadcastPermission("broadcast.manage_assets", orgIdOfTournament), async (req, res) => {
  try {
    const versions = await prisma.broadcastThemeVersion.findMany({
      where: { tournamentId: req.params.tournamentId },
      orderBy: { version: "desc" },
      take: 50,
    });
    res.json({ success: true, versions });
  } catch (e) { handleErr(res, e); }
});

// "Önceki sürüme dön" (spec madde 17) — seçilen versiyonun alanlarını canlı
// BroadcastTheme'e geri kopyalar VE bu geri alma işleminin kendisi de yeni bir
// versiyon olarak kaydedilir (geri almanın da geri alınabilmesi için).
router.post("/tournaments/:tournamentId/theme/versions/:versionId/restore", protect, requireOrgScoped(orgIdOfTournament), requireBroadcastPermission("broadcast.manage_assets", orgIdOfTournament), async (req, res) => {
  try {
    const target = await prisma.broadcastThemeVersion.findFirst({ where: { id: req.params.versionId, tournamentId: req.params.tournamentId } });
    if (!target) return res.status(404).json({ success: false, message: "Versiyon bulunamadı" });

    const data = {
      primaryColor: target.primaryColor, primaryDark: target.primaryDark, backgroundColor: target.backgroundColor,
      accentColor: target.accentColor, logoAssetId: target.logoAssetId, backgroundAssetId: target.backgroundAssetId,
      fontFamily: target.fontFamily, loadingLogoPosition: target.loadingLogoPosition, loadingLogoSize: target.loadingLogoSize,
      backgroundType: target.backgroundType, backgroundAnimation: target.backgroundAnimation, backgroundDim: target.backgroundDim,
    };
    const theme = await prisma.broadcastTheme.upsert({
      where: { tournamentId: req.params.tournamentId },
      update: data,
      create: { tournamentId: req.params.tournamentId, ...data },
    });
    const version = await snapshotThemeVersion(req.params.tournamentId, theme, req.user.id);
    res.json({ success: true, theme, restoredFromVersion: target.version, version: version.version });
  } catch (e) { handleErr(res, e); }
});

// ══════════════════════════════════════════════════════════════════════════
// SKOR KURALI (BroadcastScoreRule — daha önce sadece broadcastScoreEngine.js
// içeriden okuyordu, hiçbir admin endpoint'i yoktu; killPoint/placementPointsJson/
// tieBreakersJson hep varsayılan değerde kalıyordu. Faz A — bu kuralları
// gerçekten yapılandırılabilir hale getirir.)
// ══════════════════════════════════════════════════════════════════════════

router.get("/tournaments/:tournamentId/score-rule", protect, requireOrgScoped(orgIdOfTournament), requireBroadcastPermission("broadcast.edit_score", orgIdOfTournament), async (req, res) => {
  try {
    const rule = await prisma.broadcastScoreRule.findUnique({ where: { tournamentId: req.params.tournamentId } });
    res.json({
      success: true,
      scoreRule: rule
        ? { ...rule, placementPoints: JSON.parse(rule.placementPointsJson || "{}"), tieBreakers: JSON.parse(rule.tieBreakersJson || "[]") }
        : null,
      // 2026-12-14 — seçilebilir beraberlik kuralları (anahtar → Türkçe ad).
      tieBreakOptions: Object.entries(scoreEngine.TIE_BREAK_LABELS).map(([key, label]) => ({ key, label })),
    });
  } catch (e) { handleErr(res, e); }
});

router.put("/tournaments/:tournamentId/score-rule", protect, requireOrgScoped(orgIdOfTournament), requireBroadcastPermission("broadcast.edit_score", orgIdOfTournament), async (req, res) => {
  try {
    const { killPoint, placementPoints, tieBreakers, assistPoint, damagePointsPerHundred, smashPointTarget, autoEliminationOrder } = req.body;
    const data = {};
    // 2026-12-15 (d2) smash point hedefi (null/0 = kapalı), (a2) otomatik eleme sırası
    if (smashPointTarget !== undefined) {
      const n = smashPointTarget === null || smashPointTarget === "" || Number(smashPointTarget) === 0 ? null : Number(smashPointTarget);
      if (n !== null && (!Number.isInteger(n) || n < 1 || n > 9999)) return res.status(400).json({ success: false, message: "Smash point hedefi 1-9999 arası tam sayı olmalı (boş = kapalı)" });
      data.smashPointTarget = n;
    }
    if (autoEliminationOrder !== undefined) data.autoEliminationOrder = !!autoEliminationOrder;
    if (killPoint !== undefined) data.killPoint = killPoint;
    if (assistPoint !== undefined) data.assistPoint = assistPoint;
    if (damagePointsPerHundred !== undefined) data.damagePointsPerHundred = damagePointsPerHundred;
    if (placementPoints !== undefined) data.placementPointsJson = JSON.stringify(placementPoints);
    if (tieBreakers !== undefined) {
      const KNOWN = Object.keys(scoreEngine.TIE_BREAK_LABELS);
      if (!Array.isArray(tieBreakers) || !tieBreakers.length || new Set(tieBreakers).size !== tieBreakers.length || tieBreakers.some((c) => !KNOWN.includes(c))) {
        return res.status(400).json({ success: false, message: `tieBreakers sadece şunlardan oluşabilir: ${KNOWN.join(", ")}` });
      }
      data.tieBreakersJson = JSON.stringify(tieBreakers);
    }
    const rule = await prisma.broadcastScoreRule.upsert({
      where: { tournamentId: req.params.tournamentId },
      update: data,
      create: { tournamentId: req.params.tournamentId, ...data },
    });
    await writeLog(req.user.id, "BROADCAST_SCORE_RULE", "BroadcastScoreRule", req.params.tournamentId, `Skor kuralı: ${Object.keys(data).join(", ")}`, req.ip, req.headers["user-agent"], null, data).catch(() => {});
    tTools.invalidateSmash(req.params.tournamentId);
    if (data.smashPointTarget !== undefined) realtime.emitRosterChanged(getIo(req), req.params.tournamentId, { allMatches: true });
    res.json({ success: true, scoreRule: { ...rule, placementPoints: JSON.parse(rule.placementPointsJson || "{}"), tieBreakers: JSON.parse(rule.tieBreakersJson || "[]") } });
  } catch (e) { handleErr(res, e); }
});

// ══════════════════════════════════════════════════════════════════════════
// SAHNE KONFİGÜRASYONU (BroadcastScene — Faz 1, sahne başına özel ayar/metin)
// ══════════════════════════════════════════════════════════════════════════

router.get("/tournaments/:tournamentId/scenes/:sceneKey", protect, requireOrgScoped(orgIdOfTournament), requireBroadcastPermission("broadcast.manage_assets", orgIdOfTournament), async (req, res) => {
  try {
    const scene = await prisma.broadcastScene.findUnique({
      where: { tournamentId_sceneKey: { tournamentId: req.params.tournamentId, sceneKey: req.params.sceneKey } },
    });
    res.json({ success: true, scene: scene ? { ...scene, config: JSON.parse(scene.configJson || "{}") } : null });
  } catch (e) { handleErr(res, e); }
});

router.put("/tournaments/:tournamentId/scenes/:sceneKey", protect, requireOrgScoped(orgIdOfTournament), requireBroadcastPermission("broadcast.manage_assets", orgIdOfTournament), async (req, res) => {
  try {
    const { config } = req.body;
    const configJson = JSON.stringify(config || {});
    const scene = await prisma.broadcastScene.upsert({
      where: { tournamentId_sceneKey: { tournamentId: req.params.tournamentId, sceneKey: req.params.sceneKey } },
      update: { configJson },
      create: { tournamentId: req.params.tournamentId, sceneKey: req.params.sceneKey, configJson },
    });
    res.json({ success: true, scene: { ...scene, config: JSON.parse(scene.configJson || "{}") } });
  } catch (e) { handleErr(res, e); }
});

// ══════════════════════════════════════════════════════════════════════════
// SPONSOR (organizasyon-bazlı — Faz 15/16)
// ══════════════════════════════════════════════════════════════════════════

// Faz 16 — plana göre sponsor sayısı sınırı (PLUS=1, PRO=3, PRO_MAX=sınırsız).
// Abonelik yoksa/platform turnuvasıysa (organizationId null olamaz burada çünkü
// route zaten :organizationId ile scoped) en kısıtlı seviye (1) uygulanır.

// Denetim madde-17: aynı sahnede (placementsJson elemanı) + aynı rotationOrder'da
// başka bir AKTİF sponsor varsa reddet — ikisi de aynı slotu isterse biri asla
// görünmez / üst üste biner. excludeId, PATCH'te kendi kaydını hariç tutmak için.
async function assertNoSponsorConflict(organizationId, placements, rotationOrder, excludeId = null) {
  if (!placements?.length) return;
  const others = await prisma.broadcastSponsor.findMany({
    where: { organizationId, isActive: true, rotationOrder, id: excludeId ? { not: excludeId } : undefined },
  });
  for (const o of others) {
    const otherPlacements = JSON.parse(o.placementsJson || "[]");
    const overlap = placements.some((p) => otherPlacements.includes(p));
    if (overlap) {
      const err = new Error(`"${o.name}" sponsoru aynı sahne(ler)de ve aynı rotasyon sırasında zaten aktif — farklı bir rotationOrder seçin`);
      err.status = 400;
      throw err;
    }
  }
}

router.post("/organizations/:organizationId/sponsors", protect, requireOrgScoped(orgIdOfParam), requireBroadcastPermission("broadcast.manage_sponsors", orgIdOfParam), async (req, res) => {
  try {
    const { name, logoUrl, bannerUrl, productImageUrl, slogan, placementsJson, rotationOrder } = req.body;
    if (!name || !name.trim()) return res.status(400).json({ success: false, message: "Sponsor adı zorunlu" });

    // 4WOS: sponsor sayısı sınırsız (önceki sürümdeki abonelik planı kotası yok).
    await assertNoSponsorConflict(req.params.organizationId, placementsJson || [], rotationOrder || 0);

    const sponsor = await prisma.broadcastSponsor.create({
      data: {
        organizationId: req.params.organizationId,
        name: name.trim(), logoUrl, bannerUrl, productImageUrl, slogan,
        placementsJson: placementsJson ? JSON.stringify(placementsJson) : "[]",
        rotationOrder: rotationOrder || 0,
      },
    });
    // GET .../sponsors ile AYNI şekil: placementsJson parse edilmiş array olarak
    // döner — frontend'in (addSponsor) çift şekil işlemesine gerek kalmaz.
    // (E2E testte yakalanan gerçek bug: POST yanıtı string, GET yanıtı array
    // dönüyordu, admin panel .join() çağırınca çöküyordu.)
    res.json({ success: true, sponsor: { ...sponsor, placementsJson: JSON.parse(sponsor.placementsJson || "[]") } });
  } catch (e) { handleErr(res, e); }
});

// Yol haritası Faz 6, #42 "Sponsor Öz-Hizmet Paneli" — DÜZELTME: bu route
// eskiden `...staffChain` (SADECE platform rolü) kullanıyordu, POST/PATCH/
// DELETE'in kullandığı `requireBroadcastPermission` fallback'i (org OWNER'ının
// aktivasyonda otomatik aldığı BroadcastPermission grantları) YOKTU — bir org
// OWNER'ı kendi sponsorunu OLUŞTURABİLİYOR ama LİSTELEYEMİYORDU. Diğer sponsor
// route'larıyla TUTARLI hale getirildi.
router.get("/organizations/:organizationId/sponsors", protect, requireOrgScoped(orgIdOfParam), requireBroadcastPermission("broadcast.manage_sponsors", orgIdOfParam), async (req, res) => {
  try {
    const sponsors = await prisma.broadcastSponsor.findMany({
      where: { organizationId: req.params.organizationId },
      orderBy: { rotationOrder: "asc" },
    });
    res.json({ success: true, sponsors: sponsors.map((s) => ({ ...s, placementsJson: JSON.parse(s.placementsJson || "[]") })) });
  } catch (e) { handleErr(res, e); }
});

router.patch("/organizations/:organizationId/sponsors/:sponsorId", protect, requireOrgScoped(orgIdOfParam), requireBroadcastPermission("broadcast.manage_sponsors", orgIdOfParam), async (req, res) => {
  try {
    const { name, logoUrl, bannerUrl, productImageUrl, slogan, placementsJson, rotationOrder, isActive } = req.body;

    if ((placementsJson !== undefined || rotationOrder !== undefined) && isActive !== false) {
      const current = await prisma.broadcastSponsor.findUnique({ where: { id: req.params.sponsorId } });
      if (!current) return res.status(404).json({ success: false, message: "Sponsor bulunamadı" });
      const nextPlacements = placementsJson !== undefined ? placementsJson : JSON.parse(current.placementsJson || "[]");
      const nextRotation = rotationOrder !== undefined ? rotationOrder : current.rotationOrder;
      await assertNoSponsorConflict(req.params.organizationId, nextPlacements, nextRotation, req.params.sponsorId);
    }

    const data = { name, logoUrl, bannerUrl, productImageUrl, slogan, rotationOrder, isActive };
    if (placementsJson !== undefined) data.placementsJson = JSON.stringify(placementsJson);
    Object.keys(data).forEach((k) => data[k] === undefined && delete data[k]);

    const sponsor = await prisma.broadcastSponsor.update({
      where: { id: req.params.sponsorId },
      data,
    });
    res.json({ success: true, sponsor: { ...sponsor, placementsJson: JSON.parse(sponsor.placementsJson || "[]") } });
  } catch (e) { handleErr(res, e); }
});

router.delete("/organizations/:organizationId/sponsors/:sponsorId", protect, requireOrgScoped(orgIdOfParam), requireBroadcastPermission("broadcast.manage_sponsors", orgIdOfParam), async (req, res) => {
  try {
    await prisma.broadcastSponsor.delete({ where: { id: req.params.sponsorId } });
    res.json({ success: true });
  } catch (e) { handleErr(res, e); }
});

// ── Faz 6 — Sponsor Raporlama (spec madde 16) ───────────────────────────
// Girişsiz (overlay token) bir yazma ucu — SponsorBand.js overlay'de bir
// sponsor ekrana her çıktığında çağırır. CSRF muafiyeti GEREKMEZ: bu, admin
// panelin bulunduğu AYNI tarayıcı sekmesinden (frontend origin) atılan normal
// bir fetch, collector/bridge gibi sunucu-sunucu değil.
router.post("/sponsors/:sponsorId/impression", express.text({ type: "text/plain", limit: "2kb" }), broadcastOverlayReadLimiter, async (req, res) => {
  try {
    // 2026-12-21 (B6) — `seconds` gelirse ekranda kalınan süre (VISIBLE); panel önizleme linkleri sayılmaz.
    // Kurallar lib/broadcastSponsorReport.recordImpression. Gövde sendBeacon ile text/plain gelebilir.
    let body = req.body;
    if (typeof body === "string") { try { body = JSON.parse(body); } catch { body = {}; } }
    const { token, sceneKey, matchId, seconds } = body || {};
    const result = await overlayTokenService.verifyOverlayToken(token, { ip: req.ip, referrer: req.headers.referer, ua: req.headers["user-agent"] });
    if (!result) return res.status(401).json({ success: false, message: "Geçersiz overlay token" });
    const r = await require("../lib/broadcastSponsorReport").recordImpression({ tok: result, sponsorId: req.params.sponsorId, sceneKey, matchId, seconds });
    res.json({ success: true, ...r });
  } catch (e) { handleErr(res, e); }
});

// 2026-12-21 (B7) — YouTube bölüm listesi. ?date=YYYY-MM-DD (İstanbul günü, varsayılan bugün),
// ?start=HH:MM (yayının başladığı saat, isteğe bağlı). Yalnız okur.
router.get("/tournaments/:tournamentId/chapters", protect, requireOrgScoped(orgIdOfTournament), requireBroadcastPermission("broadcast.view", orgIdOfTournament), async (req, res) => {
  try {
    const today = new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);
    const date = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.date || "")) ? req.query.date : today;
    const from = new Date(`${date}T00:00:00+03:00`), to = new Date(`${date}T23:59:59+03:00`);
    if (Number.isNaN(from.getTime())) return res.status(400).json({ success: false, message: "Geçersiz tarih" });
    let start;
    if (req.query.start !== undefined && req.query.start !== "") {
      if (!/^\d{2}:\d{2}(:\d{2})?$/.test(String(req.query.start))) return res.status(400).json({ success: false, message: "Başlangıç saati SS:DD biçiminde olmalı" });
      start = new Date(`${date}T${req.query.start.length === 5 ? `${req.query.start}:00` : req.query.start}+03:00`);
    }
    const r = await require("../lib/broadcastChapters").chaptersFor(req.params.tournamentId, { from, to, start });
    res.json({ success: true, date, ...r });
  } catch (e) { handleErr(res, e); }
});

// 2026-12-21 (B6) — sponsor görünürlük raporu (JSON + PDF). ?from=YYYY-MM-DD&to=YYYY-MM-DD isteğe bağlı.
const sponsorReportRange = (q) => {
  const d = (v, end) => {
    if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(String(v))) return undefined;
    const x = new Date(`${v}T${end ? "23:59:59" : "00:00:00"}+03:00`);
    return Number.isNaN(x.getTime()) ? undefined : x;
  };
  return { from: d(q.from), to: d(q.to, true) };
};
router.get("/tournaments/:tournamentId/sponsor-report", protect, requireOrgScoped(orgIdOfTournament), requireBroadcastPermission("broadcast.view", orgIdOfTournament), async (req, res) => {
  try {
    const report = await require("../lib/broadcastSponsorReport").buildReport(req.params.tournamentId, sponsorReportRange(req.query));
    if (!report) return res.status(404).json({ success: false, message: "Turnuva bulunamadı" });
    res.json({ success: true, report });
  } catch (e) { handleErr(res, e); }
});
router.get("/tournaments/:tournamentId/sponsor-report.pdf", protect, requireOrgScoped(orgIdOfTournament), requireBroadcastPermission("broadcast.view", orgIdOfTournament), async (req, res) => {
  try {
    const lib = require("../lib/broadcastSponsorReport");
    const report = await lib.buildReport(req.params.tournamentId, sponsorReportRange(req.query));
    if (!report) return res.status(404).json({ success: false, message: "Turnuva bulunamadı" });
    const buf = await lib.renderPdf(report);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="sponsor-raporu-${req.params.tournamentId.slice(0, 8)}.pdf"`);
    res.send(buf);
  } catch (e) { handleErr(res, e); }
});

// Yol haritası Faz 6, #42 — aynı düzeltme (bkz. yukarıdaki GET .../sponsors notu).
router.get("/organizations/:organizationId/sponsors/:sponsorId/impressions", protect, requireOrgScoped(orgIdOfParam), requireBroadcastPermission("broadcast.manage_sponsors", orgIdOfParam), async (req, res) => {
  try {
    const sponsor = await prisma.broadcastSponsor.findFirst({ where: { id: req.params.sponsorId, organizationId: req.params.organizationId } });
    if (!sponsor) return res.status(404).json({ success: false, message: "Sponsor bulunamadı" });
    const recent = await prisma.broadcastSponsorImpression.findMany({
      where: { sponsorId: req.params.sponsorId },
      orderBy: { shownAt: "desc" },
      take: 50,
    });
    res.json({ success: true, impressionCount: sponsor.impressionCount, clickCount: sponsor.clickCount, recent });
  } catch (e) { handleErr(res, e); }
});

// ══════════════════════════════════════════════════════════════════════════
// GRANÜLER İZİN YÖNETİMİ (BroadcastPermission — Aşama 5)
// ══════════════════════════════════════════════════════════════════════════
// İzin ATAMA/GERİ ALMA — platform staff (BROADCAST_MANAGE_ROLES) HER ZAMAN
// yapabilir. 2026-07-31 düzeltmesi: org'un kendi OWNER'ı da (kendi
// ekibinden birine ör. sadece skor girme yetkisi vermek için) bunu
// kullanabilir — bu zaten PermissionsPanel'in yorumunda belgelenmiş asıl
// amaçtı ("org sahibi kendi ekibinden birine dar yetki versin"), ama guard
// yanlışlıkla sadece staff'a izin veriyordu; org OWNER'ı kendi aktive ettiği
// Broadcast Engine'i hiç kimseyle paylaşamıyordu. Privilege escalation riski
// yok: OWNER sadece KENDİ org'unun içinde, zaten sahip olduğu tam yetkiden
// (bkz. broadcastActivationEngine.js consumeKey auto-grant) bir alt-küme
// devrediyor — başka bir org'a veya kendi org'unun dışına asla erişemiyor
// (requireOrgOwnerOrStaff + requireOrgScoped ikisi de organizationId'yi
// route param'ından, kullanıcının seçtiği bir yerden değil, sabit alıyor).
const requireOrgOwnerOrStaff = (getOrganizationId) => async (req, res, next) => {
  try {
    if (BROADCAST_MANAGE_ROLES.includes(req.user?.role)) return next();
    const organizationId = await getOrganizationId(req);
    const member = organizationId
      ? await prisma.orgMember.findFirst({ where: { userId: req.user.id, orgId: organizationId } })
      : null;
    if (member?.role === "OWNER") return next();
    return res.status(403).json({ success: false, message: "Bu işlem için organizasyon kurucusu (OWNER) veya platform yetkisi gerekiyor." });
  } catch (e) { handleErr(res, e); }
};

// GET /api/broadcast/organizations/:organizationId/broadcast-permissions —
// org üyeleri + her birinin sahip olduğu granüler izinler (admin panelin
// PermissionsPanel'i bunu listeler).
router.get("/organizations/:organizationId/broadcast-permissions", protect, requireOrgOwnerOrStaff(orgIdOfParam), requireOrgScoped(orgIdOfParam), async (req, res) => {
  try {
    const [members, grants] = await Promise.all([
      prisma.orgMember.findMany({
        where: { orgId: req.params.organizationId },
        include: { user: { select: { id: true, username: true, role: true } } },
      }),
      prisma.broadcastPermission.findMany({ where: { organizationId: req.params.organizationId } }),
    ]);
    const byUser = {};
    for (const g of grants) {
      if (!byUser[g.userId]) byUser[g.userId] = [];
      byUser[g.userId].push(g.permission);
    }
    const result = members.map((m) => ({
      userId: m.user.id, username: m.user.username, role: m.user.role, orgRole: m.role,
      permissions: byUser[m.user.id] || [],
    }));
    // 2026-12-22 (A6) — paketteki panel kullanıcısı sınırı ekranda gösterilir
    const usage = await broadcastPlans.usage(req.params.organizationId).catch(() => null);
    res.json({ success: true, members: result, availablePermissions: BROADCAST_PERMISSIONS, operators: usage ? { used: usage.operators, limit: usage.limits?.operators ?? null } : null });
  } catch (e) { handleErr(res, e); }
});

// PUT /api/broadcast/organizations/:organizationId/broadcast-permissions/:userId
// body: { permissions: string[] } — hedef kullanıcının bu org'daki TÜM
// broadcast izinlerini bu listeyle DEĞİŞTİRİR (ekle/çıkar ayrı ayrı değil,
// tam-liste semantiği — admin panelin checkbox grid'iyle doğal eşleşir).
router.put("/organizations/:organizationId/broadcast-permissions/:userId", protect, requireOrgOwnerOrStaff(orgIdOfParam), requireOrgScoped(orgIdOfParam), async (req, res) => {
  try {
    const { permissions } = req.body;
    if (!Array.isArray(permissions)) return res.status(400).json({ success: false, message: "permissions bir dizi olmalı" });
    const invalid = permissions.filter((p) => !BROADCAST_PERMISSIONS.includes(p));
    if (invalid.length) return res.status(400).json({ success: false, message: `Geçersiz izin(ler): ${invalid.join(", ")}` });

    // Hedef kullanıcı bu organizasyonun üyesi olmalı — BroadcastPermission
    // grant'ı asla requireOrgScoped'un isOrgMemberOf kontrolünü atlatacak bir
    // "hayalet" erişim yaratmamalı (bkz. auth.js requireBroadcastPermission
    // yorumu — grant zamanı üyelik garantisi).
    const isMember = await isOrgMemberOf(req.params.userId, req.params.organizationId);
    if (!isMember) return res.status(400).json({ success: false, message: "Hedef kullanıcı bu organizasyonun üyesi değil" });
    // 2026-12-22 (A2) — paketteki panel kullanıcısı sınırı (izin kaldırmak her zaman serbest)
    if (permissions.length && req.user.role !== "SUPER_ADMIN") await broadcastPlans.assertOperatorQuota(req.params.organizationId, req.params.userId);

    await prisma.$transaction([
      prisma.broadcastPermission.deleteMany({ where: { organizationId: req.params.organizationId, userId: req.params.userId } }),
      ...(permissions.length
        ? [prisma.broadcastPermission.createMany({
            data: permissions.map((permission) => ({
              organizationId: req.params.organizationId, userId: req.params.userId, permission, grantedBy: req.user.id,
            })),
          })]
        : []),
    ]);

    await writeLog(req.user.id, "BROADCAST_PERMISSIONS_SET", "Organization", req.params.organizationId,
      `${req.user.username} → kullanıcı ${req.params.userId} için broadcast izinleri ayarlandı: [${permissions.join(", ") || "hiçbiri"}]`,
      req.ip, req.headers["user-agent"]);

    res.json({ success: true, permissions });
  } catch (e) { handleErr(res, e); }
});

// ══════════════════════════════════════════════════════════════════════════
// İKİNCİ TUR FAZ H — RAPORLAMA (yayın motoru v2 şartnamesi bölüm 40)
// Yeni bir veri kaynağı YOK — kill/hasar `BroadcastMatchPlayer`den (skor
// motoru zaten topluyordu), ceza/DQ/WO `BroadcastMatchEvent`den, audit
// `AdminLog`dan (AuditLogPanel.js ile AYNI kapsam — Tournament + bu
// turnuvanın BroadcastMatch'leri) türetilir. CSV/JSON ikisi de desteklenir.
// ══════════════════════════════════════════════════════════════════════════
function toCsv(rows, columns) {
  const esc = (v) => {
    const s = v === null || v === undefined ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const header = columns.map((c) => esc(c.label)).join(",");
  const lines = rows.map((r) => columns.map((c) => esc(r[c.key])).join(","));
  return [header, ...lines].join("\r\n");
}

function sendReport(res, filename, rows, columns, format) {
  if (format === "csv") {
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}.csv"`);
    return res.send(toCsv(rows, columns));
  }
  res.json({ success: true, rows });
}

// Takım bazlı — kills BroadcastMatchTeam.kills'ten (skor motorunun tek doğruluk
// kaynağı, KILL event'leriyle güncellenir), hasar/asist oyuncuların toplamından
// (BroadcastMatchPlayer.damage/assists — adapter/manuel HUD'dan gelir, Faz A'da
// puan formülüne bağlandı). Oyuncu bazlı DEĞİL — BroadcastMatchPlayer.kills alanı
// hiçbir akış tarafından güncellenmiyor (dürüstlük: var olmayan veriyi raporlamadık).
router.get("/tournaments/:tournamentId/reports/kills", protect, requireOrgScoped(orgIdOfTournament), requireBroadcastPermission("broadcast.view_logs", orgIdOfTournament), async (req, res) => {
  try {
    const teams = await prisma.broadcastMatchTeam.findMany({
      where: { broadcastMatch: { tournamentId: req.params.tournamentId } },
      include: { players: true, broadcastMatch: { select: { matchNo: true } } },
      orderBy: [{ kills: "desc" }],
    });
    const rows = teams.map((t) => ({
      matchNo: t.broadcastMatch.matchNo, team: t.teamNameSnapshot,
      kills: t.kills, killPoints: t.killPoints,
      totalDamage: t.players.reduce((s, p) => s + (p.damage || 0), 0),
      totalAssists: t.players.reduce((s, p) => s + (p.assists || 0), 0),
      totalPoints: t.totalPoints,
    }));
    sendReport(res, `kill-hasar-raporu-${req.params.tournamentId}`, rows, [
      { key: "matchNo", label: "Maç" }, { key: "team", label: "Takım" }, { key: "kills", label: "Kill" },
      { key: "killPoints", label: "Kill Puanı" }, { key: "totalDamage", label: "Toplam Hasar" },
      { key: "totalAssists", label: "Toplam Asist" }, { key: "totalPoints", label: "Toplam Puan" },
    ], req.query.format);
  } catch (e) { handleErr(res, e); }
});

router.get("/tournaments/:tournamentId/reports/penalties", protect, requireOrgScoped(orgIdOfTournament), requireBroadcastPermission("broadcast.view_logs", orgIdOfTournament), async (req, res) => {
  try {
    const matches = await prisma.broadcastMatch.findMany({ where: { tournamentId: req.params.tournamentId }, select: { id: true, matchNo: true } });
    const matchById = new Map(matches.map((m) => [m.id, m.matchNo]));
    const events = await prisma.broadcastMatchEvent.findMany({
      where: { broadcastMatchId: { in: [...matchById.keys()] }, eventType: { in: scoreEngine.DQ_EVENT_TYPES } },
      orderBy: { createdAt: "desc" },
    });
    const teamIds = [...new Set(events.map((e) => e.teamId).filter(Boolean))];
    const teams = teamIds.length ? await prisma.broadcastMatchTeam.findMany({ where: { id: { in: teamIds } }, select: { id: true, teamNameSnapshot: true } }) : [];
    const teamNameById = new Map(teams.map((t) => [t.id, t.teamNameSnapshot]));

    const rows = events.map((e) => ({
      matchNo: matchById.get(e.broadcastMatchId) ?? "—",
      type: e.eventType,
      team: teamNameById.get(e.teamId) || "—",
      penaltyPoints: e.pointsDelta,
      reason: e.reason || "",
      createdAt: e.createdAt.toISOString(),
    }));
    sendReport(res, `ceza-dq-wo-raporu-${req.params.tournamentId}`, rows, [
      { key: "matchNo", label: "Maç" }, { key: "type", label: "Tür" }, { key: "team", label: "Takım" },
      { key: "penaltyPoints", label: "Puan Değişimi" }, { key: "reason", label: "Sebep" }, { key: "createdAt", label: "Zaman" },
    ], req.query.format);
  } catch (e) { handleErr(res, e); }
});

router.get("/tournaments/:tournamentId/reports/audit", protect, requireOrgScoped(orgIdOfTournament), requireBroadcastPermission("broadcast.view_logs", orgIdOfTournament), async (req, res) => {
  try {
    const matches = await prisma.broadcastMatch.findMany({ where: { tournamentId: req.params.tournamentId }, select: { id: true } });
    const matchIds = matches.map((m) => m.id);
    const [tournamentLogs, matchLogs] = await Promise.all([
      prisma.adminLog.findMany({
        where: { entity: "Tournament", entityId: req.params.tournamentId, action: { startsWith: "BROADCAST_" } },
        include: { admin: { select: { username: true } } },
      }),
      matchIds.length
        ? prisma.adminLog.findMany({ where: { entity: "BroadcastMatch", entityId: { in: matchIds } }, include: { admin: { select: { username: true } } } })
        : [],
    ]);
    const rows = [...tournamentLogs, ...matchLogs]
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      .map((l) => ({ createdAt: l.createdAt.toISOString(), action: l.action, admin: l.admin?.username || "sistem", detail: l.detail || "" }));
    sendReport(res, `audit-raporu-${req.params.tournamentId}`, rows, [
      { key: "createdAt", label: "Zaman" }, { key: "action", label: "Eylem" }, { key: "admin", label: "Yönetici" }, { key: "detail", label: "Detay" },
    ], req.query.format);
  } catch (e) { handleErr(res, e); }
});

// ══════════════════════════════════════════════════════════════════════════
// 2026-12-15 paket — canlı ekler, izleyici uçları, davet, kısayol anahtarı, PCOB durumu
// ══════════════════════════════════════════════════════════════════════════

// g3/g5 geri çağırma bildirimi
router.post("/matches/:matchId/recall", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.control_scene", orgIdOfMatch), async (req, res) => {
  try {
    await broadcastLock.assertNotLockedByOther(req.params.matchId, req.user.id);
    const recall = await liveExtras.setRecall(getIo(req), req.params.matchId, req.body || {});
    await writeLog(req.user.id, "BROADCAST_RECALL", "BroadcastMatch", req.params.matchId, `Geri çağırma: ${recall.teamName}${recall.playerName ? ` / ${recall.playerName}` : ""} (${recall.seconds} sn)`, req.ip, req.headers["user-agent"]).catch(() => {});
    res.json({ success: true, recall });
  } catch (e) { handleErr(res, e); }
});
router.delete("/matches/:matchId/recall", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.control_scene", orgIdOfMatch), async (req, res) => {
  try { await liveExtras.clearRecall(getIo(req), req.params.matchId); res.json({ success: true }); } catch (e) { handleErr(res, e); }
});

// a3 bölge aşaması + süresi (elle)
router.post("/matches/:matchId/zone", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.control_scene", orgIdOfMatch), async (req, res) => {
  try {
    await broadcastLock.assertNotLockedByOther(req.params.matchId, req.user.id);
    const r = await liveExtras.setZone(getIo(req), req.params.matchId, { stage: req.body?.stage, seconds: req.body?.seconds });
    res.json({ success: true, ...r });
  } catch (e) { handleErr(res, e); }
});

// b1 sahne akışı
router.post("/matches/:matchId/playlist/start", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.control_scene", orgIdOfMatch), async (req, res) => {
  try {
    await broadcastLock.assertNotLockedByOther(req.params.matchId, req.user.id);
    const r = await liveExtras.startPlaylist(getIo(req), req.params.matchId);
    await writeLog(req.user.id, "BROADCAST_PLAYLIST_START", "BroadcastMatch", req.params.matchId, `Sahne akışı başlatıldı (${r.steps} adım)`, req.ip, req.headers["user-agent"]).catch(() => {});
    res.json({ success: true, ...r });
  } catch (e) { handleErr(res, e); }
});
router.post("/matches/:matchId/playlist/stop", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.control_scene", orgIdOfMatch), async (req, res) => {
  try { await liveExtras.stopPlaylist(getIo(req), req.params.matchId); res.json({ success: true }); } catch (e) { handleErr(res, e); }
});

// a5 gözlemci güven raporu
router.get("/matches/:matchId/vision/report", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.view", orgIdOfMatch), async (req, res) => {
  try { res.json({ success: true, report: await liveExtras.visionReport(req.params.matchId) }); } catch (e) { handleErr(res, e); }
});

// a1 okunan maç sonu tablosu → öneri; onaylanınca yalnız boş sıralar yazılır
router.post("/matches/:matchId/vision/results", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.manage_data_source", orgIdOfMatch), async (req, res) => {
  try { res.json({ success: true, ...(await liveExtras.submitResults(req.params.matchId, req.body?.rows, req.user)) }); } catch (e) { handleErr(res, e); }
});
router.get("/matches/:matchId/vision/results", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.view", orgIdOfMatch), async (req, res) => {
  try { res.json({ success: true, results: await liveExtras.listResults(req.params.matchId) }); } catch (e) { handleErr(res, e); }
});
router.post("/matches/:matchId/vision/results/:eventId/apply", protect, requireOrgScoped(orgIdOfMatch), requireBroadcastPermission("broadcast.edit_score", orgIdOfMatch), async (req, res) => {
  try {
    const r = await liveExtras.applyResults(req.params.matchId, req.params.eventId, req.user);
    const match = await prisma.broadcastMatch.findUnique({ where: { id: req.params.matchId }, select: { tournamentId: true } });
    const standings = await scoreEngine.calculateStandings(req.params.matchId);
    realtime.emitLeaderboardUpdate(getIo(req), match.tournamentId, { matchId: req.params.matchId, standings });
    await writeLog(req.user.id, "BROADCAST_VISION_RESULTS_APPLY", "BroadcastMatch", req.params.matchId, `Okunan sonuç tablosu uygulandı: ${r.applied.length} sıra yazıldı, ${r.skipped.length} atlandı`, req.ip, req.headers["user-agent"], null, r).catch(() => {});
    res.json({ success: true, ...r });
  } catch (e) { handleErr(res, e); }
});

// c1 herkese açık sonuçlar (yalnız tema "publicResults" açıksa)
router.get("/public/tournaments/:tournamentId/results", broadcastOverlayReadLimiter, async (req, res) => {
  try {
    res.set("Cache-Control", "public, max-age=5");
    res.json({ success: true, ...(await publicLib.publicResults(req.params.tournamentId)) });
  } catch (e) { handleErr(res, e); }
});
// 2026-12-22 (D2) — başka sitelere gömülebilen sonuç kutusu (/embed/:id). Girişsiz, yalnız
// "Herkese açık canlı sonuç" açıksa VE paket "embed" özelliğini içeriyorsa. Kişisel veri yok.
router.get("/public/embed/:tournamentId", broadcastOverlayReadLimiter, async (req, res) => {
  try {
    const plans = require("../lib/broadcastPlans");
    const ent = await plans.getEntitlement(await orgIdOfTournament(req));
    if (!ent.active || !plans.hasFeature(ent.plan, "embed")) return res.status(404).json({ success: false, code: "EMBED_OFF", message: "Bu turnuva için gömülebilir sonuç kutusu açık değil" });
    const r = await publicLib.publicResults(req.params.tournamentId);
    res.set("Cache-Control", "public, max-age=10");
    res.json({
      success: true,
      tournament: r.tournament ? { name: r.tournament.name, slug: r.tournament.slug } : null,
      ranking: (r.ranking || []).slice(0, 25).map((x) => ({ rank: x.rank, teamName: x.teamName, logo: x.logo || null, kills: x.kills, totalPoints: x.totalPoints, placementPoints: x.placementPoints ?? null, movement: x.movement ?? null })),
      live: r.live ? { matchNo: r.live.matchNo, mapName: r.live.mapName || null, aliveTeams: (r.live.teams || []).filter((t) => !t.eliminated).length, teams: (r.live.teams || []).slice(0, 16).map((t) => ({ rank: t.rank, teamName: t.teamName, logo: t.logo || null, kills: t.kills, points: t.points, alive: t.alive, eliminated: !!t.eliminated })) } : null,
      matchCount: (r.matches || []).filter((m) => m.status === "FINALIZED").length,
      totalMatches: (r.matches || []).length,
      updatedAt: r.updatedAt || new Date().toISOString(),
    });
  } catch (e) { handleErr(res, e); }
});
// c2 izleyici tahmini (aynı IP+tarayıcı 3 sn'de bir)
const predictThrottle = new Map();
router.post("/public/matches/:matchId/predict", broadcastOverlayReadLimiter, async (req, res) => {
  try {
    const key = `${req.ip}|${req.params.matchId}`;
    const last = predictThrottle.get(key) || 0;
    if (Date.now() - last < 3000) return res.status(429).json({ success: false, message: "Biraz bekleyip tekrar deneyin" });
    predictThrottle.set(key, Date.now());
    if (predictThrottle.size > 20000) predictThrottle.clear();
    const counts = await publicLib.predict(getIo(req), req.params.matchId, req.body?.teamId, { ip: req.ip, ua: req.headers["user-agent"] });
    res.json({ success: true, ...counts });
  } catch (e) { handleErr(res, e); }
});

// 2026-12-22 (F2/F3) — Excel dışa aktarma + oyuncu arşivi (yalnız kesinleşmiş maçlar; prova turnuvaları hariç)
const exportLib = require("../lib/broadcastExport");
router.get("/tournaments/:tournamentId/export.xlsx", protect, requireOrgScoped(orgIdOfTournament), requireBroadcastPermission("broadcast.view", orgIdOfTournament), async (req, res) => {
  try {
    const { filename, buffer } = await exportLib.tournamentXlsx(req.params.tournamentId);
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="sonuclar.xlsx"; filename*=UTF-8''${encodeURIComponent(filename)}`);
    res.send(buffer);
  } catch (e) { handleErr(res, e); }
});
router.get("/tournaments/:tournamentId/player-archive", protect, requireOrgScoped(orgIdOfTournament), requireBroadcastPermission("broadcast.view", orgIdOfTournament), async (req, res) => {
  try {
    let ids = [req.params.tournamentId];
    const orgId = await orgIdOfTournament(req);
    if (req.query.scope === "org" && orgId) {
      const [all, rehearsals] = await Promise.all([
        prisma.tournament.findMany({ where: { organizationId: orgId }, select: { id: true } }),
        prisma.broadcastRehearsal.findMany({ select: { tournamentId: true } }),
      ]);
      const skip = new Set(rehearsals.map((r) => r.tournamentId));
      ids = all.map((t) => t.id).filter((id) => !skip.has(id));
    }
    const players = await exportLib.playerStats({ tournamentIds: ids, q: req.query.q ? String(req.query.q).slice(0, 40) : null, limit: 200 });
    res.json({ success: true, scope: req.query.scope === "org" && orgId ? "org" : "tournament", tournaments: ids.length, players: players.map(({ key, ...p }) => p) });
  } catch (e) { handleErr(res, e); }
});

// 2026-12-22 (E4) — panelde kim var (aynı anda düzenleme uyarısı; yalnız bellekte)
const presenceLib = require("../lib/broadcastPresence");
router.post("/tournaments/:tournamentId/presence", protect, requireOrgScoped(orgIdOfTournament), requireBroadcastPermission("broadcast.view", orgIdOfTournament), async (req, res) => {
  try {
    if (req.body?.leave) { presenceLib.leave(req.params.tournamentId, req.user.id); return res.json({ success: true, others: [] }); }
    res.json({ success: true, others: presenceLib.beat(req.params.tournamentId, req.user, { tab: req.body?.tab, matchId: req.body?.matchId }) });
  } catch (e) { handleErr(res, e); }
});

// 2026-12-22 (D1/D4) — izleyici anketi. Yönetim uçları paket (polls) + yetki ister;
// web oyu girişli kullanıcıyla (kişi başı bir oy); sohbet oyu lib/broadcastChat.js.
const pollsLib = require("../lib/broadcastPolls");
const orgIdOfPoll = async (req) => {
  const p = await prisma.broadcastPoll.findUnique({ where: { id: req.params.pollId }, select: { tournamentId: true } });
  if (!p) return null;
  const t = await prisma.tournament.findUnique({ where: { id: p.tournamentId }, select: { organizationId: true } });
  return t?.organizationId ?? null;
};
const pollChanged = async (req, tournamentId, pollId) => {
  await pollsLib.emitUpdate(tournamentId, pollId).catch(() => {});
  require("../lib/broadcastChat").sync(tournamentId).catch(() => {});
};
router.get("/tournaments/:tournamentId/polls", protect, requireOrgScoped(orgIdOfTournament), requireBroadcastPermission("broadcast.control_scene", orgIdOfTournament), async (req, res) => {
  try { res.json({ success: true, polls: await pollsLib.list(req.params.tournamentId), chat: require("../lib/broadcastChat").status(req.params.tournamentId) }); } catch (e) { handleErr(res, e); }
});
router.post("/tournaments/:tournamentId/polls", protect, requireOrgScoped(orgIdOfTournament), requireBroadcastPermission("broadcast.control_scene", orgIdOfTournament), async (req, res) => {
  try {
    const poll = await pollsLib.create(req.params.tournamentId, req.body || {}, req.user.id);
    await writeLog(req.user.id, "BROADCAST_POLL_CREATE", "BroadcastPoll", poll.id, `${req.user.username} → anket açıldı: ${poll.question}`, req.ip, req.headers["user-agent"]).catch(() => {});
    await pollChanged(req, req.params.tournamentId, poll.id);
    res.json({ success: true, poll });
  } catch (e) { handleErr(res, e); }
});
router.post("/polls/:pollId/screen", protect, requireOrgScoped(orgIdOfPoll), requireBroadcastPermission("broadcast.control_scene", orgIdOfPoll), async (req, res) => {
  try { const poll = await pollsLib.setOnScreen(req.params.pollId, req.body?.on !== false); await pollChanged(req, poll.tournamentId, poll.id); res.json({ success: true, poll }); } catch (e) { handleErr(res, e); }
});
router.post("/polls/:pollId/close", protect, requireOrgScoped(orgIdOfPoll), requireBroadcastPermission("broadcast.control_scene", orgIdOfPoll), async (req, res) => {
  try {
    const poll = await pollsLib.close(req.params.pollId);
    await writeLog(req.user.id, "BROADCAST_POLL_CLOSE", "BroadcastPoll", poll.id, `${req.user.username} → anket kapatıldı (${poll.total} oy)`, req.ip, req.headers["user-agent"]).catch(() => {});
    await pollChanged(req, poll.tournamentId, poll.id);
    res.json({ success: true, poll });
  } catch (e) { handleErr(res, e); }
});
router.delete("/polls/:pollId", protect, requireOrgScoped(orgIdOfPoll), requireBroadcastPermission("broadcast.control_scene", orgIdOfPoll), async (req, res) => {
  try {
    const { tournamentId } = await pollsLib.remove(req.params.pollId);
    await writeLog(req.user.id, "BROADCAST_POLL_DELETE", "BroadcastPoll", req.params.pollId, `${req.user.username} → anket silindi`, req.ip, req.headers["user-agent"]).catch(() => {});
    await pollChanged(req, tournamentId, req.params.pollId);
    res.json({ success: true });
  } catch (e) { handleErr(res, e); }
});
router.get("/public/polls/:tournamentId/current", broadcastOverlayReadLimiter, async (req, res) => {
  try {
    const p = await prisma.broadcastPoll.findFirst({ where: { tournamentId: req.params.tournamentId, status: "OPEN" }, orderBy: { createdAt: "desc" } });
    res.set("Cache-Control", "no-store");
    res.json({ success: true, poll: await pollsLib.shape(p) });
  } catch (e) { handleErr(res, e); }
});
router.post("/public/polls/:pollId/vote", broadcastOverlayReadLimiter, protect, async (req, res) => {
  try {
    const ok = await pollsLib.vote(req.params.pollId, `u:${req.user.id}`, req.body?.option, "WEB");
    if (!ok) return res.status(400).json({ success: false, message: "Anket kapalı ya da seçenek geçersiz" });
    res.json({ success: true, poll: await pollsLib.shape(await pollsLib.get(req.params.pollId)) });
  } catch (e) { handleErr(res, e); }
});
// sunucu açılınca açık anketlerin sohbet okuyucularını yeniden başlat
if (process.env.NODE_ENV !== "test") {
  const t = setTimeout(async () => {
    const open = await prisma.broadcastPoll.findMany({ where: { status: "OPEN" }, select: { tournamentId: true }, distinct: ["tournamentId"] }).catch(() => []);
    for (const o of open) require("../lib/broadcastChat").sync(o.tournamentId).catch(() => {});
  }, 8000);
  if (t.unref) t.unref();
}

// e4 misafir takım daveti
router.post("/tournaments/:tournamentId/guest-teams/:guestId/invite", protect, requireOrgScoped(orgIdOfTournament), requireBroadcastPermission("broadcast.lobby_manage", orgIdOfTournament), async (req, res) => {
  try {
    const r = await publicLib.createInvite(req.params.tournamentId, req.params.guestId);
    await writeLog(req.user.id, "BROADCAST_GUEST_INVITE", "BroadcastGuestTeam", req.params.guestId, `${r.teamName} siteye davet edildi (${publicLib.INVITE_DAYS} gün geçerli)`, req.ip, req.headers["user-agent"]).catch(() => {});
    res.json({ success: true, ...r });
  } catch (e) { handleErr(res, e); }
});
router.get("/invite/:token", broadcastOverlayReadLimiter, require("../middleware/auth").getOptionalUser, async (req, res) => {
  try {
    const invite = await publicLib.inviteInfo(req.params.token);
    // giriş yapmışsa: bağlayabileceği takımlar (yalnız sahibi/kaptanı olduğu)
    const myTeams = req.user ? (await prisma.teamMember.findMany({ where: { userId: req.user.id, role: { in: ["OWNER", "CAPTAIN"] } }, select: { role: true, team: { select: { id: true, name: true, tag: true, logo: true } } } })).map((m) => ({ ...m.team, role: m.role })) : null;
    res.json({ success: true, invite, myTeams });
  } catch (e) { handleErr(res, e); }
});
router.post("/invite/:token/accept", protect, async (req, res) => {
  try {
    const r = await publicLib.acceptInvite(req.params.token, req.user, req.body?.teamId);
    await writeLog(req.user.id, "BROADCAST_GUEST_INVITE_ACCEPT", "BroadcastGuestTeam", r.tournamentId, `${r.guestName} → ${r.teamName} (${r.matchRows} maç satırı)`, req.ip, req.headers["user-agent"]).catch(() => {});
    realtime.emitRosterChanged(getIo(req), r.tournamentId, { allMatches: true });
    res.json({ success: true, ...r });
  } catch (e) { handleErr(res, e); }
});

// b2 kısayol/Stream Deck kontrol anahtarı. Overlay linklerinden AYRI amaç ("control:")
// — overlay anahtarıyla kontrol yapılamaz. Yalnız sahne/akış/geri çağırma eylemleri.
router.post("/tournaments/:tournamentId/control-token", protect, requireOrgScoped(orgIdOfTournament), requireBroadcastPermission("broadcast.control_scene", orgIdOfTournament), async (req, res) => {
  try {
    const hours = Math.min(24 * 30, Math.max(1, Number(req.body?.expiresInHours) || 24));
    const t = await overlayTokenService.createOverlayToken(req.params.tournamentId, req.user.id, String(req.body?.label || "Stream Deck").slice(0, 60), { purpose: `control:${crypto.randomUUID()}`, reuse: false, expiresInHours: hours, maxDevices: 2 });
    await writeLog(req.user.id, "BROADCAST_CONTROL_TOKEN", "BroadcastOverlayToken", t.id, `Kısayol kontrol anahtarı üretildi (${hours} sa)`, req.ip, req.headers["user-agent"]).catch(() => {});
    res.json({ success: true, token: t.token, id: t.id, expiresAt: t.expiresAt });
  } catch (e) { handleErr(res, e); }
});
// 2026-12-21 (B8) — telefon kumandası: ayrı bir kontrol anahtarı + telefonda açılacak sayfanın QR'ı.
// origin = panelin açıldığı adres (telefon aynı adrese ulaşabilmeli; localhost ise panel uyarır).
router.post("/tournaments/:tournamentId/phone-remote", protect, requireOrgScoped(orgIdOfTournament), requireBroadcastPermission("broadcast.control_scene", orgIdOfTournament), async (req, res) => {
  try {
    let origin = String(req.body?.origin || "");
    if (!/^https?:\/\/[a-zA-Z0-9.\-]+(:\d{1,5})?$/.test(origin)) return res.status(400).json({ success: false, message: "Geçersiz adres" });
    // Panel "localhost"tan açıldıysa telefon o adrese ulaşamaz: QR'a bu bilgisayarın yerel ağ adresi yazılır
    // (telefon aynı Wi-Fi'de olmalı). Ağ adresi bulunamazsa gelen adres aynen kalır.
    let lanAddress = null;
    const lo = origin.match(/^(https?:\/\/)(localhost|127\.0\.0\.1)(:\d{1,5})?$/);
    if (lo) {
      lanAddress = Object.values(require("os").networkInterfaces()).flat()
        .find((n) => n && n.family === "IPv4" && !n.internal && /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(n.address))?.address || null;
      if (lanAddress) origin = `${lo[1]}${lanAddress}${lo[3] || ""}`;
    }
    const hours = Math.min(24 * 7, Math.max(1, Number(req.body?.expiresInHours) || 12));
    const t = await overlayTokenService.createOverlayToken(req.params.tournamentId, req.user.id, "Telefon kumandası", { purpose: `control:${crypto.randomUUID()}`, reuse: false, expiresInHours: hours, maxDevices: 2 });
    const url = `${origin}/broadcast/kumanda/${t.token}`;
    const qr = await require("qrcode").toDataURL(url, { margin: 1, width: 360 });
    await writeLog(req.user.id, "BROADCAST_CONTROL_TOKEN", "BroadcastOverlayToken", t.id, `Telefon kumandası anahtarı üretildi (${hours} sa)`, req.ip, req.headers["user-agent"]).catch(() => {});
    res.json({ success: true, url, qr, id: t.id, expiresAt: t.expiresAt, lanAddress });
  } catch (e) { handleErr(res, e); }
});
// 2026-12-22 — paketli ek ayarlar: kurumsal renk (brand), kayan şerit (ticker), kendi geçiş
// perdesi (stinger), otomatik yönetmen (auto-director), sohbet oylaması (chat), maç sonu Discord
// paylaşımı (auto-post). Paket kontrolü PLAN_FEATURE_PATHS ile (requireOrgScoped içinde).
const ADV_KINDS = { brand: "brand", ticker: "ticker", stinger: "stinger", "auto-director": "autoDirector", chat: "chat", "auto-post": "autoPost" };
for (const [seg, kind] of Object.entries(ADV_KINDS)) {
  router.get(`/tournaments/:tournamentId/${seg}`, protect, requireOrgScoped(orgIdOfTournament), requireBroadcastPermission("broadcast.manage_assets", orgIdOfTournament), async (req, res) => {
    try { res.json({ success: true, settings: await require("../lib/broadcastAdvancedSettings").get(req.params.tournamentId, kind) }); } catch (e) { handleErr(res, e); }
  });
  router.put(`/tournaments/:tournamentId/${seg}`, protect, requireOrgScoped(orgIdOfTournament), requireBroadcastPermission("broadcast.manage_assets", orgIdOfTournament), async (req, res) => {
    try {
      const settings = await require("../lib/broadcastAdvancedSettings").save(req.params.tournamentId, kind, req.body || {});
      await writeLog(req.user.id, "BROADCAST_ADVANCED_SETTINGS", "Tournament", req.params.tournamentId, `${req.user.username} → yayın ayarı güncellendi: ${seg}`, req.ip, req.headers["user-agent"]).catch(() => {});
      realtime.emitRosterChanged(getIo(req), req.params.tournamentId, { allMatches: true });
      if (kind === "chat") require("../lib/broadcastChat").sync(req.params.tournamentId).catch(() => {});
      res.json({ success: true, settings });
    } catch (e) { handleErr(res, e); }
  });
}
// B6 — geçiş perdesi logosu (5 MB, png/jpg/webp; yol stinger ayarına yazılmaz, istemci kaydeder)
router.post("/tournaments/:tournamentId/stinger/logo", protect, requireOrgScoped(orgIdOfTournament), requireBroadcastPermission("broadcast.manage_assets", orgIdOfTournament), makeUpload(5 * 1024 * 1024).single("image"), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ success: false, message: "Dosya seçilmedi" });
    if (!checkMimeType(req.file.path, ["jpg", "png", "webp"])) { safeDelete(req.file.path); return res.status(400).json({ success: false, message: "Yalnız PNG, JPG ya da WEBP" }); }
    const scan = await scanForMalware(req.file.path);
    if (scan.infected) { safeDelete(req.file.path); return res.status(400).json({ success: false, message: "Dosya güvenlik taramasından geçemedi." }); }
    res.json({ success: true, url: `/uploads/images/${req.file.filename}` });
  } catch (e) { handleErr(res, e); }
}, handleMulterError);
router.put("/tournaments/:tournamentId/auto-post/webhook", protect, requireOrgScoped(orgIdOfTournament), requireBroadcastPermission("broadcast.manage_assets", orgIdOfTournament), async (req, res) => {
  try {
    const settings = await require("../lib/broadcastAdvancedSettings").setAutoPostWebhook(req.params.tournamentId, req.body?.url);
    await writeLog(req.user.id, "BROADCAST_AUTOPOST_WEBHOOK", "Tournament", req.params.tournamentId, `${req.user.username} → otomatik paylaşım Discord adresi ${settings.hasWebhook ? "kaydedildi" : "silindi"}`, req.ip, req.headers["user-agent"]).catch(() => {});
    res.json({ success: true, settings });
  } catch (e) { handleErr(res, e); }
});
router.post("/tournaments/:tournamentId/auto-post/test", protect, requireOrgScoped(orgIdOfTournament), requireBroadcastPermission("broadcast.manage_assets", orgIdOfTournament), async (req, res) => {
  try { res.json({ success: true, ...(await require("../lib/broadcastAutoPost").sendTest(req.params.tournamentId)) }); } catch (e) { handleErr(res, e); }
});

// 2026-12-22 (A5) — hazır OBS sahne koleksiyonu (.json) indir. Yeni, maç kimliksiz
// "obs-koleksiyon" anahtarı (30 gün, 2 cihaz) üretilir; anahtar yalnız dosyada bulunur.
router.post("/tournaments/:tournamentId/obs-collection", protect, requireOrgScoped(orgIdOfTournament), requireBroadcastPermission("broadcast.obs_token_generate", orgIdOfTournament), async (req, res) => {
  try {
    const { buildCollection, ORIGIN_RE } = require("../lib/broadcastObsCollection");
    const origin = String(req.body?.origin || "").replace(/\/+$/, "");
    if (!ORIGIN_RE.test(origin)) return res.status(400).json({ success: false, message: "Geçersiz adres" });
    const t = await prisma.tournament.findUnique({ where: { id: req.params.tournamentId }, select: { id: true, name: true } });
    if (!t) return res.status(404).json({ success: false, message: "Turnuva bulunamadı" });
    const tok = await overlayTokenService.createOverlayToken(t.id, req.user.id, "OBS koleksiyonu", {
      purpose: `obs-koleksiyon:${crypto.randomUUID()}`, reuse: false, expiresInHours: 24 * 30, maxDevices: 2,
    });
    const out = buildCollection({ origin, tournamentId: t.id, tournamentName: t.name, token: tok.token, lite: req.body?.lite === true });
    await writeLog(req.user.id, "BROADCAST_OBS_COLLECTION", "Tournament", t.id, `${req.user.username} → OBS koleksiyonu indirildi${req.body?.lite === true ? " (hafif mod)" : ""}`, req.ip, req.headers["user-agent"]).catch(() => {});
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${encodeURIComponent(out.fileName)}"`);
    res.setHeader("Cache-Control", "no-store");
    res.send(out.json);
  } catch (e) { handleErr(res, e); }
});
const HOTKEY_SCENE_RE = /^[a-z0-9-]{2,30}$/;
async function runHotkey(req, res) {
  try {
    const tok = await overlayTokenService.verifyOverlayToken(req.params.token, { ip: req.ip, ua: req.headers["user-agent"] });
    if (!tok || !String(tok.purpose || "").startsWith("control:")) return res.status(401).json({ success: false, message: "Geçersiz kontrol anahtarı" });
    const match = await prisma.broadcastMatch.findFirst({ where: { id: req.params.matchId, tournamentId: tok.tournamentId } });
    if (!match) return res.status(404).json({ success: false, message: "Maç bulunamadı" });
    const io = getIo(req);
    const [action, arg] = [req.params.action, req.params.arg];
    let done = action;
    if (action === "preview" || action === "scene") {
      if (!HOTKEY_SCENE_RE.test(arg || "")) return res.status(400).json({ success: false, message: "Geçersiz sahne" });
      const data = action === "preview" ? { previewScene: arg } : { activeScene: arg, incidentReason: null, playlistJson: null };
      if (action === "scene") liveExtras.cancelPlaylistTimer(match.id);
      const ls = await prisma.broadcastLiveMatchState.upsert({ where: { broadcastMatchId: match.id }, update: data, create: { broadcastMatchId: match.id, ...data } });
      realtime.emitMatchState(io, match.tournamentId, { matchId: match.id, ...ls });
      if (action === "scene") realtime.emitSceneChange(io, match.tournamentId, { matchId: match.id, activeScene: arg, incidentReason: null });
      done = `${action}:${arg}`;
    } else if (action === "take") {
      const cur = await prisma.broadcastLiveMatchState.findUnique({ where: { broadcastMatchId: match.id } });
      if (!cur?.previewScene) return res.status(400).json({ success: false, message: "Önizlemede sahne yok" });
      liveExtras.cancelPlaylistTimer(match.id);
      const ls = await prisma.broadcastLiveMatchState.update({ where: { broadcastMatchId: match.id }, data: { activeScene: cur.previewScene, previewScene: null, incidentReason: null, playlistJson: null } });
      realtime.emitMatchState(io, match.tournamentId, { matchId: match.id, ...ls });
      realtime.emitSceneChange(io, match.tournamentId, { matchId: match.id, activeScene: ls.activeScene, incidentReason: null });
      done = `take:${ls.activeScene}`;
    } else if (action === "playlist" && arg === "start") await liveExtras.startPlaylist(io, match.id);
    else if (action === "playlist" && arg === "stop") await liveExtras.stopPlaylist(io, match.id);
    else if (action === "layer") {
      // aç ↔ kapat (2026-12-19)
      const ls = await saveLayers(match.id, (now) => ({ [String(arg || "")]: !now[arg] }));
      realtime.emitMatchState(io, match.tournamentId, { matchId: match.id, ...ls });
      done = `layer:${arg} ${broadcastLayers.parseLayers(ls.layersJson)[arg] ? "açık" : "kapalı"}`;
    }
    else if (action === "recall" && arg === "clear") await liveExtras.clearRecall(io, match.id);
    else if (action === "incident" && (arg === "start" || arg === "end")) {
      // 2026-12-21 (B8) — telefon kumandası: teknik ara (panel uçlarıyla aynı kurallar, lib/broadcastIncident)
      const cur = await prisma.broadcastLiveMatchState.findUnique({ where: { broadcastMatchId: match.id } });
      if (arg === "start") {
        const { reason, type, active, info } = broadcastIncident.build({ ...(req.query || {}), ...(req.body || {}) }, cur);
        liveExtras.cancelPlaylistTimer(match.id);
        const data = { activeScene: "incident", incidentReason: reason, incidentJson: JSON.stringify(info), playlistJson: null };
        const ls = await prisma.broadcastLiveMatchState.upsert({ where: { broadcastMatchId: match.id }, update: data, create: { broadcastMatchId: match.id, ...data } });
        realtime.emitMatchState(io, match.tournamentId, { matchId: match.id, ...ls, playlist: null });
        realtime.emitSceneChange(io, match.tournamentId, { matchId: match.id, activeScene: "incident", incidentReason: reason, incidentJson: ls.incidentJson });
        const open = active ? await prisma.broadcastIncident.findFirst({ where: { broadcastMatchId: match.id, endedAt: null }, orderBy: { startedAt: "desc" } }) : null;
        if (open) await prisma.broadcastIncident.update({ where: { id: open.id }, data: { reason, incidentType: type } });
        else {
          await prisma.broadcastIncident.create({ data: { broadcastMatchId: match.id, reason, incidentType: type, createdBy: tok.createdBy } });
          notifyTournamentStaff(io, match.tournamentId, { level: "WARNING", title: `Maç ${match.matchNo} — Teknik ara başladı`, body: reason, type: "BROADCAST_INCIDENT_START" });
        }
        done = `teknik ara: ${reason}`;
      } else {
        const nextScene = broadcastIncident.resumeSceneOf(undefined, cur);
        const data = { activeScene: nextScene, incidentReason: null, incidentJson: null };
        const ls = await prisma.broadcastLiveMatchState.upsert({ where: { broadcastMatchId: match.id }, update: data, create: { broadcastMatchId: match.id, ...data } });
        realtime.emitMatchState(io, match.tournamentId, { matchId: match.id, ...ls });
        realtime.emitSceneChange(io, match.tournamentId, { matchId: match.id, activeScene: nextScene, incidentReason: null });
        await prisma.broadcastIncident.updateMany({ where: { broadcastMatchId: match.id, endedAt: null }, data: { endedAt: new Date(), resolvedBy: tok.createdBy } });
        done = `teknik ara bitti → ${nextScene}`;
      }
    }
    else return res.status(400).json({ success: false, message: "Bilinmeyen eylem" });
    await writeLog(tok.createdBy, "BROADCAST_HOTKEY", "BroadcastMatch", match.id, `Kısayol (${tok.label || "anahtar"}): ${done}`, req.ip, req.headers["user-agent"]).catch(() => {});
    res.json({ success: true, done });
  } catch (e) { handleErr(res, e); }
}
// 2026-12-21 (B8) — telefon kumandasının okuduğu durum (kontrol anahtarıyla, salt okunur): turnuva adı,
// maçlar, seçili maçın yayın/önizleme sahnesi, katmanlar, teknik ara. Maç verilmezse OBS'in izlediği maç.
router.get("/control/:token/state", broadcastOverlayDataLimiter, async (req, res) => {
  try {
    const tok = await overlayTokenService.verifyOverlayToken(req.params.token, { ip: req.ip, ua: req.headers["user-agent"] });
    if (!tok || !String(tok.purpose || "").startsWith("control:")) return res.status(401).json({ success: false, message: "Geçersiz ya da süresi dolmuş kumanda anahtarı" });
    const [tournament, matches] = await Promise.all([
      prisma.tournament.findUnique({ where: { id: tok.tournamentId }, select: { name: true } }),
      prisma.broadcastMatch.findMany({ where: { tournamentId: tok.tournamentId }, orderBy: [{ matchNo: "asc" }], select: { id: true, matchNo: true, mapName: true, status: true, stageName: true, groupId: true } }),
    ]);
    let matchId = typeof req.query.matchId === "string" && matches.some((m) => m.id === req.query.matchId) ? req.query.matchId : null;
    if (!matchId) matchId = (await require("../lib/broadcastActiveMatch").resolveActiveMatch(tok.tournamentId).catch(() => null))?.id || null;
    const ls = matchId ? await prisma.broadcastLiveMatchState.findUnique({ where: { broadcastMatchId: matchId } }) : null;
    res.json({
      success: true,
      tournament: { id: tok.tournamentId, name: tournament?.name || "" },
      label: tok.label || null, expiresAt: tok.expiresAt || null,
      matches, matchId,
      live: {
        activeScene: ls?.activeScene || null, previewScene: ls?.previewScene || null,
        layers: broadcastLayers.parseLayers(ls?.layersJson),
        incident: ls?.activeScene === "incident" ? { reason: ls.incidentReason || "", ...(broadcastIncident.parse(ls.incidentJson) || {}) } : null,
      },
      incidentTypes: broadcastIncident.TYPES,
    });
  } catch (e) { handleErr(res, e); }
});
// Stream Deck "Website/HTTP" eylemleri çoğunlukla GET gönderir → ikisi de kabul edilir.
router.post("/hotkey/:token/:matchId/:action/:arg?", broadcastOverlayReadLimiter, runHotkey);
router.get("/hotkey/:token/:matchId/:action/:arg?", broadcastOverlayReadLimiter, runHotkey);

// c4 turnuva sonu raporu (PDF, yalnız kesinleşmiş maçlar)
router.get("/tournaments/:tournamentId/report.pdf", protect, requireOrgScoped(orgIdOfTournament), requireBroadcastPermission("broadcast.view", orgIdOfTournament), async (req, res) => {
  try {
    const buf = await require("../lib/broadcastReportPdf").renderTournamentReport(req.params.tournamentId);
    res.set({ "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="turnuva-raporu-${req.params.tournamentId.slice(0, 8)}.pdf"`, "Cache-Control": "no-store" });
    res.send(buf);
  } catch (e) { handleErr(res, e); }
});

// f10 PCOB bağlantısı — resmî erişim yok; uç UYDURULMADI. Yalnız durum bilgisi.
router.get("/pcob/status", protect, async (req, res) => {
  res.json({ success: true, ...require("../lib/pcobAdapter").status() });
});

module.exports = router;
