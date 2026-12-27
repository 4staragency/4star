// 4WOS yayın motoru — Yapay zekâ gözlemci (2026-12-15).
//
// PCOB (resmî gözlemci verisi) olmadığı için gözlemci bilgisayarındaki tarayıcı
// oyun görüntüsünü yerelde okur (OCR, frontend `lib/vision/*`) ve okuduklarını
// buraya gönderir. Burada yalnızca DOĞRULAMA + mevcut motora yönlendirme var:
//   - Vuruş   → adapterManager.ingestNormalizedEvent (adapterType "AI_VISION")
//               → broadcastScoreEngine.applyKillEvent. Skor mantığı tekrar yazılmaz.
//               Olay hemen ekrana gelir ve puana işlenir; paneldeki "Yapay zekâ
//               vuruşları" listesinden Onayla / Reddet (reddedilen geri alınır).
//   - Sayaçlar/izlenen oyuncu → BroadcastLiveMatchState (remainingPlayers,
//               remainingTeams, selectedTeamId, selectedPlayerId → kamera).
//   - "Maç sona erdi" → kazanan = son ayakta kalan takım (kullanıcı kararı),
//               1. sıra yazılır, istenirse WWCD sahnesi yayına alınır.
// Oyun dosyasına/belleğine hiçbir şekilde erişilmez; kaynak yalnız ekran görüntüsü.
const prisma = require("./prisma");
const scoreEngine = require("./broadcastScoreEngine");
const realtime = require("./broadcastRealtime");
const matchState = require("./broadcastMatchState");
const adapterManager = require("./pubgAdapters/adapterManager");

class VisionError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

// matchId → { lastSeenAt, userId, username, stats, lastState, finishedAt }
const readers = new Map();

function touchReader(matchId, user, extra = {}) {
  const prev = readers.get(matchId) || {};
  const next = { ...prev, lastSeenAt: Date.now(), userId: user?.id || prev.userId, username: user?.username || prev.username, ...extra };
  readers.set(matchId, next);
  return next;
}

function readerStatus(matchId) {
  const r = readers.get(matchId);
  if (!r) return { active: false };
  return {
    active: Date.now() - r.lastSeenAt < 15000,
    lastSeenAt: new Date(r.lastSeenAt).toISOString(),
    username: r.username || null,
    stats: r.stats || null,
    lastState: r.lastState || null,
    finishedAt: r.finishedAt ? new Date(r.finishedAt).toISOString() : null,
  };
}

// Ad karşılaştırması için: küçük harf, Türkçe harfler katlanır, harf/rakam dışı atılır.
function normName(s) {
  return String(s || "")
    .toLocaleLowerCase("tr")
    .replace(/[ıİ]/g, "i").replace(/ş/g, "s").replace(/ğ/g, "g").replace(/ü/g, "u").replace(/ö/g, "o").replace(/ç/g, "c")
    .replace(/[^a-z0-9]/g, "")
    .slice(0, 40);
}

const cleanText = (s, max = 40) => (typeof s === "string" ? s.replace(/[\u0000-\u001f]/g, "").trim().slice(0, max) : null);

const KILL_KINDS = new Set(["KILL", "HEADSHOT", "FINISH", "KNOCK"]);
// matchId|vuran|vurulan → son bayıltma zamanı (aynı satır her karede yeniden okunur)
const knockSeen = new Map();
// Oyundan kesilen simge: yalnız küçük PNG veri adresi kabul edilir (OBS'te <img src>).
function cleanIcon(s) {
  if (typeof s !== "string" || s.length > 16000) return null;
  return /^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(s) ? s : null;
}

async function loadMatch(matchId) {
  const match = await prisma.broadcastMatch.findUnique({
    where: { id: matchId },
    select: { id: true, status: true, tournamentId: true },
  });
  if (!match) throw new VisionError(404, "Maç bulunamadı");
  return match;
}

// ── Vuruş ────────────────────────────────────────────────────────────────
async function recordKill(matchId, body, { io, user }) {
  const match = await loadMatch(matchId);
  try {
    matchState.assertAutoSourceWritable(match.status); // otomatik okuma kesinleşmiş maça yazmaz
  } catch (e) {
    throw new VisionError(e.status || 409, e.message, e.code);
  }
  const killerTeamId = typeof body.killerTeamId === "string" ? body.killerTeamId : null;
  const victimTeamId = typeof body.victimTeamId === "string" ? body.victimTeamId : null;
  let killerPlayerId = typeof body.killerPlayerId === "string" ? body.killerPlayerId : null;
  let victimPlayerId = typeof body.victimPlayerId === "string" ? body.victimPlayerId : null;
  const killerName = cleanText(body.killerName);
  const victimName = cleanText(body.victimName);
  if (!killerTeamId) throw new VisionError(400, "Vuranın takımı bulunamadı (killerTeamId zorunlu)");
  if (!victimPlayerId && !normName(victimName)) throw new VisionError(400, "Vurulan oyuncu okunamadı");

  // Takım/oyuncu bu maça ait mi — dış kaynaklı kimliğe güvenilmez.
  const teamIds = [killerTeamId, victimTeamId].filter(Boolean);
  const teams = await prisma.broadcastMatchTeam.findMany({ where: { id: { in: teamIds }, broadcastMatchId: matchId }, select: { id: true, tagSnapshot: true } });
  if (teams.length !== new Set(teamIds).size) throw new VisionError(400, "Takım bu maça ait değil");
  const playerIds = [killerPlayerId, victimPlayerId].filter(Boolean);
  if (playerIds.length) {
    const players = await prisma.broadcastMatchPlayer.findMany({ where: { id: { in: playerIds }, broadcastMatchId: matchId }, select: { id: true, broadcastMatchTeamId: true } });
    if (players.length !== new Set(playerIds).size) throw new VisionError(400, "Oyuncu bu maça ait değil");
    const byId = Object.fromEntries(players.map((p) => [p.id, p.broadcastMatchTeamId]));
    if (killerPlayerId && byId[killerPlayerId] !== killerTeamId) throw new VisionError(400, "Vuran oyuncu belirtilen takımda değil");
    if (victimPlayerId && victimTeamId && byId[victimPlayerId] !== victimTeamId) throw new VisionError(400, "Vurulan oyuncu belirtilen takımda değil");
  }
  if (victimTeamId && victimTeamId === killerTeamId) throw new VisionError(400, "Takım arkadaşını vurma puan getirmez");

  // 2026-12-15 (f2) — okuyucu oyuncuyu bilmiyorsa (ad sonradan öğrenildi / kadroya
  // sonradan eklendi) ad, takımın kadrosunda TEK bir oyuncuya birebir uyuyorsa o
  // oyuncu kullanılır (etiketli yazım da: "ULF Eren" = ULF takımının "Eren"i).
  // Böylece kill takıma olduğu kadar oyuncuya da yazılır.
  if ((!killerPlayerId && normName(killerName)) || (!victimPlayerId && victimTeamId && normName(victimName))) {
    const roster = await prisma.broadcastMatchPlayer.findMany({ where: { broadcastMatchId: matchId, broadcastMatchTeamId: { in: teamIds } }, select: { id: true, nickname: true, broadcastMatchTeamId: true } });
    const tagOf = Object.fromEntries(teams.map((t) => [t.id, t.tagSnapshot || ""]));
    const byName = (teamId, name) => {
      const n = normName(name);
      if (!n) return null;
      const hits = roster.filter((p) => p.broadcastMatchTeamId === teamId && (normName(p.nickname) === n || normName(tagOf[teamId] + p.nickname) === n));
      return hits.length === 1 ? hits[0].id : null;
    };
    if (!killerPlayerId) killerPlayerId = byName(killerTeamId, killerName);
    if (!victimPlayerId && victimTeamId) victimPlayerId = byName(victimTeamId, victimName);
  }

  // Satırdaki simgeden okunan tür (killIcons.js): KILL | HEADSHOT | FINISH sayılır,
  // KNOCK (bayıltma) sayılmaz. Simge görüntüsü yalnız yayın satırına gider, DB'ye yazılmaz.
  const kind = KILL_KINDS.has(body.kind) ? body.kind : "KILL";
  const icon = cleanIcon(body.icon);
  if (kind === "KNOCK") {
    const victimKeyK = victimPlayerId || `${victimTeamId || "x"}-${normName(victimName)}`;
    const k = `${matchId}|${killerPlayerId || normName(killerName)}|${victimKeyK}`;
    const last = knockSeen.get(k) || 0;
    if (Date.now() - last < 20000) return { duplicate: true, knock: true };
    knockSeen.set(k, Date.now());
    if (knockSeen.size > 2000) knockSeen.clear();
    // 2026-12-15 (f3) — bayıltma PUAN DEĞİL; yalnız oyuncunun "düşürme" istatistiği artar
    // (WWCD kartı / oyuncu sıralamaları). Oyuncu bilinmiyorsa sayılamaz.
    if (killerPlayerId) await prisma.broadcastMatchPlayer.update({ where: { id: killerPlayerId }, data: { knocks: { increment: 1 } } }).catch(() => {});
    realtime.emitKillfeedAdd(io, match.tournamentId, {
      matchId, killerTeamId, killerPlayerId, victimTeamId, victimPlayerId, killerName, victimName,
      source: "AI_VISION", kind, icon, _id: `vision-knock-${k}-${Date.now()}`,
    });
    touchReader(matchId, user);
    return { duplicate: false, knock: true };
  }

  // Her oyuncu maçta bir kez ölür → aynı vurulan için ikinci kayıt açılmaz
  // (vuruş yazısı ekranda birkaç saniye kalır, her karede yeniden okunur).
  const victimKey = victimPlayerId || `${victimTeamId || "x"}-${normName(victimName)}`;
  const sourceEventId = `vision-kill-${matchId}-${victimKey}`;
  const confidence = Math.max(0, Math.min(1, Number(body.confidence) || 0));
  const payload = {
    killerTeamId, killerPlayerId, victimTeamId, victimPlayerId,
    killerName, victimName, source: "AI_VISION", confidence,
  };

  // 2026-12-15 (f8) — okuyucu emin değilse (güven eşiğin altında) vuruş PUANA
  // YAZILMAZ ve yayına gitmez; "onay bekliyor" (KILL_HELD) olarak durur. Operatör
  // onaylarsa normal vuruş gibi işlenir, reddederse hiçbir şey değişmez.
  const heldKey = `vision-held-${matchId}-${victimKey}`;
  if (body.hold === true) {
    const done = await prisma.broadcastRawEvent.findUnique({ where: { broadcastMatchId_sourceEventId: { broadcastMatchId: matchId, sourceEventId } }, select: { id: true } });
    if (done) return { duplicate: true };
    const prev = await prisma.broadcastMatchEvent.findUnique({ where: { idempotencyKey: heldKey }, select: { id: true } });
    if (prev) return { duplicate: true, held: true, eventId: prev.id };
    const held = await prisma.broadcastMatchEvent.create({
      data: {
        broadcastMatchId: matchId, eventType: "KILL_HELD", teamId: killerTeamId, playerId: killerPlayerId,
        targetTeamId: victimTeamId, targetPlayerId: victimPlayerId, idempotencyKey: heldKey, createdBy: "ai-vision",
        payloadJson: JSON.stringify({ source: "AI_VISION", review: "HELD", killerName, victimName, confidence, kind, rawText: cleanText(body.rawText, 120), readBy: user?.username || null }),
      },
    });
    touchReader(matchId, user);
    return { duplicate: false, held: true, eventId: held.id };
  }
  // Aynı ölüm sonradan emin okunduysa bekleyen kayıt kapanır (iki kez sayılmasın).
  await prisma.broadcastMatchEvent.updateMany({
    where: { idempotencyKey: heldKey, revertedAt: null },
    data: { revertedAt: new Date(), revertedBy: "ai-vision", revertReason: "Sonra emin okunup işlendi" },
  });

  // Gecikme olmasın: doğrulanmış ve daha önce işlenmemiş vuruş satırı, puan
  // işlemleri (DB) bitmeden OBS katmanlarına gönderilir. Puanlama aşağıda aynen
  // yapılır; adapterManager aynı satırı ikinci kez yayınlamaz (__killfeedSent).
  const already = await prisma.broadcastRawEvent.findUnique({ where: { broadcastMatchId_sourceEventId: { broadcastMatchId: matchId, sourceEventId } }, select: { id: true } });
  if (already) return { duplicate: true };
  realtime.emitKillfeedAdd(io, match.tournamentId, { matchId, ...payload, kind, icon, _id: sourceEventId });
  payload.__killfeedSent = true;

  const r = await adapterManager.ingestNormalizedEvent(matchId, "AI_VISION", { eventType: "KILL", payload, sourceEventId }, io, match.tournamentId);
  if (r.duplicate) return { duplicate: true };

  const ev = await prisma.broadcastMatchEvent.findUnique({ where: { idempotencyKey: sourceEventId } });
  if (!ev) {
    const raw = await prisma.broadcastRawEvent.findUnique({ where: { broadcastMatchId_sourceEventId: { broadcastMatchId: matchId, sourceEventId } } });
    throw new VisionError(400, raw?.processingError || "Vuruş işlenemedi");
  }
  await prisma.broadcastMatchEvent.update({
    where: { id: ev.id },
    data: {
      createdBy: "ai-vision",
      payloadJson: JSON.stringify({
        source: "AI_VISION", review: "PENDING", killerName, victimName, confidence, kind,
        rawText: cleanText(body.rawText, 120), readBy: user?.username || null,
      }),
    },
  });
  touchReader(matchId, user);
  return { duplicate: false, eventId: ev.id };
}

async function listKills(matchId) {
  const events = await prisma.broadcastMatchEvent.findMany({
    // 2026-12-15 (f8) — kapanmamış "onay bekliyor" kayıtları da listelenir
    where: { broadcastMatchId: matchId, createdBy: "ai-vision", OR: [{ eventType: "KILL" }, { eventType: "KILL_HELD", revertedAt: null }] },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  return events.map((e) => {
    let p = {};
    try { p = JSON.parse(e.payloadJson || "{}"); } catch { p = {}; }
    return {
      id: e.id,
      createdAt: e.createdAt,
      killerTeamId: e.teamId,
      killerPlayerId: e.playerId,
      victimTeamId: e.targetTeamId,
      victimPlayerId: e.targetPlayerId,
      killerName: p.killerName || null,
      victimName: p.victimName || null,
      confidence: p.confidence ?? null,
      rawText: p.rawText || null,
      review: e.eventType === "KILL_HELD" ? "HELD" : e.revertedAt ? "REJECTED" : (p.review || "PENDING"),
      kind: p.kind || "KILL",
      reviewedBy: e.revertedAt ? e.revertedBy : (p.reviewedBy || null),
      revertReason: e.revertReason || null,
    };
  });
}

async function findVisionKill(matchId, eventId) {
  const ev = await prisma.broadcastMatchEvent.findFirst({ where: { id: eventId, broadcastMatchId: matchId, eventType: { in: ["KILL", "KILL_HELD"] }, createdBy: "ai-vision" } });
  if (!ev) throw new VisionError(404, "Yapay zekâ vuruşu bulunamadı");
  return ev;
}

async function approveKill(matchId, eventId, user, { io } = {}) {
  const ev = await findVisionKill(matchId, eventId);
  if (ev.revertedAt) throw new VisionError(409, "Bu vuruş reddedilmiş");
  let p = {};
  try { p = JSON.parse(ev.payloadJson || "{}"); } catch { p = {}; }
  if (ev.eventType === "KILL_HELD") {
    // Onay bekleyen vuruş şimdi işlenir (yayın satırı + puan), sonra bekleyen kayıt kapanır.
    const r = await recordKill(matchId, {
      killerTeamId: ev.teamId, killerPlayerId: ev.playerId, victimTeamId: ev.targetTeamId, victimPlayerId: ev.targetPlayerId,
      killerName: p.killerName, victimName: p.victimName, confidence: p.confidence, kind: p.kind, rawText: p.rawText,
    }, { io, user });
    await prisma.broadcastMatchEvent.update({ where: { id: ev.id }, data: { revertedAt: new Date(), revertedBy: user?.username || "?", revertReason: "Onaylandı ve işlendi" , payloadJson: JSON.stringify({ ...p, review: "APPROVED", appliedEventId: r.eventId || null, reviewedBy: user?.username || "?" }) } });
    if (r.eventId) await approveKill(matchId, r.eventId, user, { io });
    return { ok: true, appliedEventId: r.eventId || null, duplicate: !!r.duplicate };
  }
  await prisma.broadcastMatchEvent.update({
    where: { id: ev.id },
    data: { payloadJson: JSON.stringify({ ...p, review: "APPROVED", reviewedBy: user?.username || "?", reviewedAt: new Date().toISOString() }) },
  });
  return { ok: true };
}

// Reddet = vuruşu geri al: takım/oyuncu kill'i düşer, vurulan yeniden "hayatta".
// Olay silinmez (iz kalır), revertedAt ile işaretlenir.
async function rejectKill(matchId, eventId, user, reason, { io }) {
  const match = await loadMatch(matchId);
  try {
    matchState.assertScoreEditable(match.status);
  } catch (e) {
    throw new VisionError(e.status || 409, e.message, e.code);
  }
  const ev = await findVisionKill(matchId, eventId);
  if (ev.revertedAt) throw new VisionError(409, "Bu vuruş zaten reddedilmiş");
  const why = (cleanText(reason, 200) || "Yapay zekâ yanlış okudu");
  if (ev.eventType === "KILL_HELD") {
    // puana hiç yazılmamıştı — yalnız kapatılır
    await prisma.broadcastMatchEvent.updateMany({ where: { id: ev.id, revertedAt: null }, data: { revertedAt: new Date(), revertedBy: user?.username || "system", revertReason: why } });
    return { ok: true };
  }

  await prisma.$transaction(async (tx) => {
    const claim = await tx.broadcastMatchEvent.updateMany({
      where: { id: ev.id, revertedAt: null },
      data: { revertedAt: new Date(), revertedBy: user?.username || "system", revertReason: why },
    });
    if (claim.count === 0) throw new VisionError(409, "Bu vuruş zaten reddedilmiş");
    const team = await tx.broadcastMatchTeam.findUnique({ where: { id: ev.teamId }, select: { kills: true } });
    if (team && team.kills > 0) await tx.broadcastMatchTeam.update({ where: { id: ev.teamId }, data: { kills: { decrement: 1 } } });
    if (ev.playerId) {
      const pl = await tx.broadcastMatchPlayer.findUnique({ where: { id: ev.playerId }, select: { kills: true } });
      if (pl && pl.kills > 0) await tx.broadcastMatchPlayer.update({ where: { id: ev.playerId }, data: { kills: { decrement: 1 } } });
    }
    if (ev.targetPlayerId) {
      await tx.broadcastMatchPlayer.updateMany({ where: { id: ev.targetPlayerId, aliveStatus: "ELIMINATED" }, data: { aliveStatus: "ALIVE", hp: 100 } });
    }
  });

  const standings = await scoreEngine.calculateMatchPoints(matchId);
  await scoreEngine.resyncFinalizedTotals(matchId); // 2026-12-16: kesinleşmiş maçta site toplamları da düzelir
  realtime.emitLeaderboardUpdate(io, match.tournamentId, { matchId, standings });
  if (ev.targetPlayerId) realtime.emitPlayerUpdate(io, match.tournamentId, { matchId, playerId: ev.targetPlayerId, aliveStatus: "ALIVE" });
  return { ok: true };
}

// ── Sayaçlar + izlenen oyuncu ──────────────────────────────────────────────
// Okuyucu bunu saniyede birkaç kez çağırır; yalnız DEĞİŞEN alan yazılır.
async function recordState(matchId, body, { io, user }) {
  const match = await loadMatch(matchId);
  const data = {};
  const intIn = (v, lo, hi) => (Number.isInteger(v) && v >= lo && v <= hi ? v : undefined);
  const rp = intIn(body.remainingPlayers, 0, 1000);
  const rt = intIn(body.remainingTeams, 0, 250);
  if (rp !== undefined) data.remainingPlayers = rp;
  if (rt !== undefined) data.remainingTeams = rt;

  if (body.spectatedTeamId !== undefined || body.spectatedPlayerId !== undefined) {
    const teamId = typeof body.spectatedTeamId === "string" ? body.spectatedTeamId : null;
    const playerId = typeof body.spectatedPlayerId === "string" ? body.spectatedPlayerId : null;
    if (teamId) {
      const t = await prisma.broadcastMatchTeam.findFirst({ where: { id: teamId, broadcastMatchId: matchId }, select: { id: true } });
      if (!t) throw new VisionError(400, "İzlenen takım bu maça ait değil");
      data.selectedTeamId = teamId;
    }
    if (playerId) {
      const p = await prisma.broadcastMatchPlayer.findFirst({ where: { id: playerId, broadcastMatchId: matchId }, select: { id: true, broadcastMatchTeamId: true } });
      if (!p) throw new VisionError(400, "İzlenen oyuncu bu maça ait değil");
      data.selectedPlayerId = playerId;
      if (!data.selectedTeamId) data.selectedTeamId = p.broadcastMatchTeamId;
    }
  }

  const reader = readers.get(matchId) || {};
  const last = reader.lastState || {};

  // Alt kart görünürlüğü DB'ye yazılmaz (anlık bilgi): değişince ya da 5 sn'de
  // bir (sonradan açılan OBS katmanı da öğrensin) match:state ile yayınlanır.
  // ai-izlenen katmanı yalnız true iken logoyu/adı gösterir.
  if (typeof body.cardVisible === "boolean") {
    const due = !reader.cardEmittedAt || Date.now() - reader.cardEmittedAt > 5000;
    if (body.cardVisible !== last.cardVisible || due) {
      realtime.emitMatchState(io, match.tournamentId, { matchId, visionCardVisible: body.cardVisible });
      reader.cardEmittedAt = Date.now();
      readers.set(matchId, reader);
    }
    last.cardVisible = body.cardVisible;
  }
  // 2026-12-15 (a3) — okunan bölge süresi (sn) + aşama. Bitiş anına çevrilir; tahmin
  // 2 sn'den az değiştiyse yazılmaz (setZone kendisi süzer).
  const zs = intIn(body.zoneSeconds, 0, 1800);
  const zst = intIn(body.zoneStage, 1, 12);
  if (zs !== undefined || zst !== undefined) {
    await require("./broadcastLiveExtras").setZone(io, matchId, { stage: zst, seconds: zs, source: "vision" }).catch(() => {});
  }
  const changed = Object.keys(data).filter((k) => last[k] !== data[k]);
  touchReader(matchId, user, {
    lastState: { ...last, ...data, spectatedName: cleanText(body.spectatedName) || last.spectatedName || null, at: new Date().toISOString() },
    stats: body.stats && typeof body.stats === "object"
      ? { fps: Number(body.stats.fps) || 0, ocrMs: Number(body.stats.ocrMs) || 0, source: cleanText(body.stats.source, 20) }
      : reader.stats,
  });
  if (!changed.length) return { changed: [] };

  const patch = Object.fromEntries(changed.map((k) => [k, data[k]]));
  const liveState = await prisma.broadcastLiveMatchState.upsert({
    where: { broadcastMatchId: matchId },
    update: patch,
    create: { broadcastMatchId: matchId, ...patch },
  });
  realtime.emitMatchState(io, match.tournamentId, { matchId, ...liveState });
  return { changed };
}

// ── Maç sona erdi ─────────────────────────────────────────────────────────
// Kazanan = son ayakta kalan takım: elenmemiş ve en az bir oyuncusu
// ELIMINATED olmayan tek takım. Birden fazla kalırsa (bazı vuruşlar
// okunamadıysa) o an izlenen takım — o da yoksa kazanan boş bırakılır ve
// operatör paneldeki sıra girişinden seçer.
async function matchFinished(matchId, body, { io, user, writeLog, req }) {
  const match = await loadMatch(matchId);
  try {
    matchState.assertAutoSourceWritable(match.status); // 2026-12-16: kesinleşmiş maçın kazananı otomatik değişmez
  } catch (e) {
    throw new VisionError(e.status || 409, e.message, e.code);
  }
  const reader = readers.get(matchId) || {};
  if (reader.finishedAt && Date.now() - reader.finishedAt < 10 * 60 * 1000) {
    return { alreadyHandled: true, winnerTeamId: reader.winnerTeamId || null };
  }

  const teams = await prisma.broadcastMatchTeam.findMany({
    where: { broadcastMatchId: matchId },
    select: { id: true, placement: true, isEliminated: true, teamNameSnapshot: true, players: { select: { aliveStatus: true } } },
  });
  const already = teams.find((t) => t.placement === 1);
  const standing = teams.filter((t) => !t.isEliminated && (t.players.length === 0 || t.players.some((p) => p.aliveStatus !== "ELIMINATED")));
  let winner = already || null;
  let method = already ? "EXISTING" : null;
  if (!winner && standing.length === 1) { winner = standing[0]; method = "LAST_STANDING"; }
  if (!winner && typeof body.spectatedTeamId === "string") {
    const sp = teams.find((t) => t.id === body.spectatedTeamId);
    if (sp) { winner = sp; method = "SPECTATED"; }
  }

  let placementError = null;
  if (winner && method !== "EXISTING") {
    try {
      const standings = await scoreEngine.applyPlacement(matchId, winner.id, 1, "ai-vision", `vision-winner-${matchId}`);
      realtime.emitLeaderboardUpdate(io, match.tournamentId, { matchId, standings });
    } catch (e) {
      placementError = e.message;
    }
  }

  let sceneTaken = false;
  if (body.autoScene !== false) {
    const liveState = await prisma.broadcastLiveMatchState.upsert({
      where: { broadcastMatchId: matchId },
      update: { activeScene: "wwcd", previewScene: null, incidentReason: null },
      create: { broadcastMatchId: matchId, activeScene: "wwcd" },
    });
    realtime.emitMatchState(io, match.tournamentId, { matchId, ...liveState });
    realtime.emitSceneChange(io, match.tournamentId, { matchId, activeScene: "wwcd", incidentReason: null });
    sceneTaken = true;
  }
  touchReader(matchId, user, { finishedAt: Date.now(), winnerTeamId: winner?.id || null });
  if (writeLog && req) {
    await writeLog(user.id, "BROADCAST_VISION_MATCH_FINISHED", "BroadcastMatch", matchId,
      `Yapay zekâ "Maç sona erdi" okudu — kazanan: ${winner?.teamNameSnapshot || "belirlenemedi"} (${method || "-"})${sceneTaken ? ", WWCD yayına alındı" : ""}`,
      req.ip, req.headers["user-agent"]).catch(() => {});
  }
  return { winnerTeamId: winner?.id || null, method, placementError, sceneTaken, standingCount: standing.length };
}

// Yeni maç/yeniden okuma için "maç bitti" kilidini sıfırlar.
function resetFinished(matchId) {
  const r = readers.get(matchId);
  if (r) { delete r.finishedAt; delete r.winnerTeamId; }
}

module.exports = {
  VisionError,
  normName,
  recordKill,
  listKills,
  approveKill,
  rejectKill,
  recordState,
  matchFinished,
  resetFinished,
  readerStatus,
};
