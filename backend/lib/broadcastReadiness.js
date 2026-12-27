// 2026-12-21 (B1) — "Yayına hazır mı?" kontrol listesi.
// Yayın öncesi 6 ayrı sekmeye dağılmış durumu tek listede toplar. YALNIZ OKUR,
// hiçbir şeyi değiştirmez ve maçın başlamasını engellemez (engelleyen kontrol
// /start'taki lobi doğrulaması, o aynen duruyor).
//
// Her madde: { key, group, label, status: 'ok'|'warn'|'fail'|'info', detail, fixTab }
//   fail = yayında görünür bir sorun çıkar (ör. OBS'te hiç ekran açık değil)
//   warn = eksik ama yayın yapılabilir (ör. logosu olmayan takım baş harfle görünür)
//   info = bilgi (ör. sponsor yok)
// fixTab = paneldeki düzeltme sekmesinin anahtarı (BroadcastEngineControlPanel GROUPS).
const prisma = require("./prisma");
const { parseMapImages, normMap } = require("./broadcastOptions");

const SESSION_FRESH_MS = 2 * 60 * 1000; // ekran 2 dk'dır kalp atışı göndermediyse bağlı sayılmaz

function namesOf(list, max = 4) {
  const n = list.map((x) => x.teamName || x).filter(Boolean);
  return n.length > max ? `${n.slice(0, max).join(", ")} ve ${n.length - max} takım daha` : n.join(", ");
}

/**
 * @param {string} matchId
 * @param {object} deps { lobby: buildLobbyValidation sonucu, vision: readerStatus sonucu, now }
 */
async function buildReadiness(matchId, { lobby, vision, now = Date.now() } = {}) {
  const match = await prisma.broadcastMatch.findUnique({
    where: { id: matchId },
    select: {
      id: true, tournamentId: true, matchNo: true, status: true, mapName: true, scheduledAt: true,
      teams: { select: { id: true, slotNo: true, teamNameSnapshot: true } },
      tournament: { select: { organizationId: true } },
    },
  });
  if (!match) return null;

  const [theme, scoreRule, sessions, tokens, sponsors] = await Promise.all([
    prisma.broadcastTheme.findUnique({ where: { tournamentId: match.tournamentId }, select: { logoAssetId: true, mapImagesJson: true, startingScreenJson: true } }),
    prisma.broadcastScoreRule.findUnique({ where: { tournamentId: match.tournamentId }, select: { id: true, templateKey: true } }),
    prisma.broadcastOverlaySession.findMany({
      where: { tournamentId: match.tournamentId, disconnectedAt: null },
      select: { scene: true, matchId: true, lastHeartbeatAt: true, fps: true },
    }),
    prisma.broadcastOverlayToken.findMany({ where: { tournamentId: match.tournamentId, revokedAt: null }, select: { expiresAt: true } }),
    match.tournament?.organizationId
      ? prisma.broadcastSponsor.findMany({ where: { organizationId: match.tournament.organizationId, isActive: true }, select: { id: true } })
      : Promise.resolve([]),
  ]);

  const checks = [];
  const add = (key, group, label, status, detail, fixTab) => checks.push({ key, group, label, status, detail: detail || "", fixTab: fixTab || null });

  // ── Takımlar ──
  const teamCount = match.teams.length;
  if (!teamCount) add("teams", "Takımlar", "Maçta takım var", "fail", "Maçta hiç takım yok.", "roster");
  else add("teams", "Takımlar", "Maçta takım var", "ok", `${teamCount} takım`, "roster");

  if (lobby && teamCount) {
    if (lobby.teamsWithoutPlayers?.length) add("players", "Takımlar", "Her takımın oyuncusu var", "fail", `Oyuncusu olmayan: ${namesOf(lobby.teamsWithoutPlayers)}`, "roster");
    else add("players", "Takımlar", "Her takımın oyuncusu var", "ok", "", "roster");

    if (lobby.duplicateSlots?.length) add("slots-dup", "Takımlar", "Slot numaraları tekil", "fail", lobby.duplicateSlots.map((s) => `slot ${s.slotNo}: ${s.teamNames.join(", ")}`).join(" · "), "slots");
    const noSlot = match.teams.filter((t) => !t.slotNo).map((t) => t.teamNameSnapshot);
    if (noSlot.length) add("slots-missing", "Takımlar", "Her takımın slotu var", "warn", `Slotu yok: ${namesOf(noSlot)}. Yapay zekâ gözlemci takımı slot numarasıyla bulur.`, "slots");
    else if (!lobby.duplicateSlots?.length) add("slots", "Takımlar", "Slotlar dolu ve tekil", "ok", "", "slots");

    if (lobby.teamsWithoutLogo?.length) add("logos", "Takımlar", "Her takımın logosu var", "warn", `Logosu yok: ${namesOf(lobby.teamsWithoutLogo)} (ekranda baş harfle görünür)`, "roster");
    else add("logos", "Takımlar", "Her takımın logosu var", "ok", "", "roster");

    if (lobby.duplicateUserAssignment?.length) add("dup-players", "Takımlar", "Aynı oyuncu iki takımda değil", "fail", `${lobby.duplicateUserAssignment.length} oyuncu iki takımda görünüyor`, "roster");
  }

  // ── Maç ──
  if (!match.mapName) add("map", "Maç", "Harita seçili", "warn", "Harita girilmemiş: başlıklarda ve maç programında boş kalır.", "matchinfo");
  else {
    add("map", "Maç", "Harita seçili", "ok", match.mapName, "matchinfo");
    const imgs = parseMapImages(theme?.mapImagesJson);
    const has = Object.keys(imgs).some((k) => normMap(k) === normMap(match.mapName) && imgs[k]);
    add("map-photo", "Maç", "Harita fotoğrafı yüklü", has ? "ok" : "info", has ? "" : `${match.mapName} için fotoğraf yok: maç programında düz kutu görünür.`, "dayprogram");
  }
  if (!scoreRule) add("rule", "Maç", "Puan kuralı belirlendi", "warn", "Kural seçilmedi: varsayılan (kill 1, 1.=10 puan…) kullanılır.", "rules");
  else add("rule", "Maç", "Puan kuralı belirlendi", "ok", scoreRule.templateKey ? `Şablon: ${scoreRule.templateKey}` : "Özel kural", "rules");

  // ── OBS ──
  const fresh = sessions.filter((s) => now - new Date(s.lastHeartbeatAt).getTime() < SESSION_FRESH_MS);
  if (!fresh.length) add("obs-screens", "OBS", "OBS'te yayın ekranı açık", "fail", "Bağlı ekran yok. OBS açık mı, tarayıcı kaynağı linki doğru mu?", "screens");
  else {
    const lowFps = fresh.filter((s) => s.fps && s.fps < 50);
    add("obs-screens", "OBS", "OBS'te yayın ekranı açık", "ok", `${fresh.length} ekran bağlı`, "screens");
    if (lowFps.length) add("obs-fps", "OBS", "Ekranlar 60 FPS", "warn", `${lowFps.length} ekran ${lowFps.map((s) => s.fps).join("/")} FPS: geçiş perdesi kesik görünür. OBS → Ayarlar → Video → 60.`, "screens");
  }
  const liveTokens = tokens.filter((t) => !t.expiresAt || new Date(t.expiresAt).getTime() > now);
  if (!liveTokens.length) add("obs-link", "OBS", "Çalışan OBS linki var", "fail", "Bütün linkler iptal ya da süresi dolmuş.", "overlays");
  else {
    const soon = liveTokens.filter((t) => t.expiresAt && new Date(t.expiresAt).getTime() - now < 24 * 3600 * 1000);
    add("obs-link", "OBS", "Çalışan OBS linki var", soon.length === liveTokens.length ? "warn" : "ok", soon.length === liveTokens.length ? "Linklerin hepsi 24 saat içinde bitiyor." : `${liveTokens.length} link`, "overlays");
  }

  // ── Veri ──
  if (vision?.active) add("vision", "Veri", "Yapay zekâ gözlemci çalışıyor", "ok", vision.username ? `Okuyan: ${vision.username}` : "", "ai");
  else add("vision", "Veri", "Yapay zekâ gözlemci çalışıyor", "warn", "Gözlemci ekranı açık değil: kill ve sıralar elle girilmeli.", "ai");

  // ── Görünüm ──
  add("sponsor", "Görünüm", "Sponsor eklendi", sponsors.length ? "ok" : "info", sponsors.length ? `${sponsors.length} etkin sponsor` : "Etkin sponsor yok: sponsor alanları boş kalır.", "sponsors");
  add("logo", "Görünüm", "Turnuva logosu yüklü", theme?.logoAssetId ? "ok" : "info", theme?.logoAssetId ? "" : "Logo yok: geçiş perdesinde marka logosu görünür.", "themes");
  add("starting", "Görünüm", "Yayın başlıyor ekranı düzenlendi", theme?.startingScreenJson ? "ok" : "info", theme?.startingScreenJson ? "" : "Varsayılan yazılar kullanılıyor.", "starting");

  const count = (st) => checks.filter((c) => c.status === st).length;
  const summary = { ok: count("ok"), warn: count("warn"), fail: count("fail"), info: count("info"), total: checks.length };
  return { matchId: match.id, matchNo: match.matchNo, status: match.status, ready: summary.fail === 0, summary, checks, checkedAt: new Date(now).toISOString() };
}

module.exports = { buildReadiness, SESSION_FRESH_MS };
