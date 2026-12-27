// 4WOS yayın motoru — canlı yayın ekleri (2026-12-15, kullanıcı seçimi).
//   g3/g5  setRecall/clearRecall    geri çağırma bildirimi (+ oyuncu kamerasında RECALL süresi)
//   a3     setZone                  bölge aşaması + bitiş anı (elle ya da gözlemciden)
//   b1     startPlaylist/stopPlaylist  maç sonu sahne akışı (sunucu zamanlayıcısı)
//   a4     autoMarker               takım bitirme / kısa sürede çoklu kill → replay işareti
//   a5     visionReport             gözlemci güven raporu
//   a1     submitResults/applyResults  okunan maç sonu tablosu → ÖNERİ (onaylanınca sıra yazılır)
//   b2     runHotkey                Stream Deck / kısayol eylemleri (kontrol anahtarıyla)
const prisma = require("./prisma");
const realtime = require("./broadcastRealtime");
const { BroadcastScoreEngineError: E } = require("./broadcastScoreEngine");

const clean = (s, n = 60) => String(s || "").replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, n);
const normName = (s) => String(s || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9ğüşöçı]/g, "");

async function loadMatch(matchId) {
  const m = await prisma.broadcastMatch.findUnique({ where: { id: matchId }, select: { id: true, tournamentId: true, status: true, startedAt: true, matchNo: true } });
  if (!m) throw new E(404, "Maç bulunamadı");
  return m;
}
async function patchLive(io, match, data) {
  const liveState = await prisma.broadcastLiveMatchState.upsert({
    where: { broadcastMatchId: match.id },
    update: data,
    create: { broadcastMatchId: match.id, ...data },
  });
  realtime.emitMatchState(io, match.tournamentId, { matchId: match.id, ...liveState, recall: parse(liveState.recallJson), playlist: parse(liveState.playlistJson) });
  return liveState;
}
function parse(s) { try { return s ? JSON.parse(s) : null; } catch { return null; } }

// ── g3/g5 Geri çağırma ─────────────────────────────────────────────────────
async function setRecall(io, matchId, body) {
  const match = await loadMatch(matchId);
  const team = await prisma.broadcastMatchTeam.findFirst({ where: { id: String(body.teamId || ""), broadcastMatchId: matchId }, select: { id: true, teamNameSnapshot: true, tagSnapshot: true, logoUrlSnapshot: true, colorHex: true } });
  if (!team) throw new E(400, "Takım bu maça ait değil");
  let player = null;
  if (body.playerId) {
    player = await prisma.broadcastMatchPlayer.findFirst({ where: { id: String(body.playerId), broadcastMatchTeamId: team.id }, select: { id: true, nickname: true } });
    if (!player) throw new E(400, "Oyuncu bu takımda değil");
  }
  const seconds = Number(body.seconds ?? 40);
  if (!Number.isInteger(seconds) || seconds < 5 || seconds > 180) throw new E(400, "Süre 5-180 sn olmalı");
  const recall = {
    teamId: team.id, teamName: team.teamNameSnapshot, tag: team.tagSnapshot, logo: team.logoUrlSnapshot, color: team.colorHex,
    playerId: player?.id || null, playerName: player?.nickname || clean(body.playerName, 30) || null,
    seconds, endsAt: new Date(Date.now() + seconds * 1000).toISOString(),
  };
  await patchLive(io, match, { recallJson: JSON.stringify(recall) });
  return recall;
}
async function clearRecall(io, matchId) {
  const match = await loadMatch(matchId);
  await patchLive(io, match, { recallJson: null });
  return true;
}

// ── a3 Bölge (çember) ─────────────────────────────────────────────────────
async function setZone(io, matchId, { stage, seconds, source = "manual" }) {
  const match = await loadMatch(matchId);
  const data = {};
  if (stage !== undefined && stage !== null) {
    const s = Number(stage);
    if (!Number.isInteger(s) || s < 1 || s > 12) throw new E(400, "Aşama 1-12 olmalı");
    data.circleStage = s;
  }
  if (seconds !== undefined) {
    if (seconds === null) { data.zoneEndsAt = null; data.zoneTimerSeconds = 0; }
    else {
      const n = Number(seconds);
      if (!Number.isInteger(n) || n < 0 || n > 1800) throw new E(400, "Süre 0-1800 sn olmalı");
      data.zoneTimerSeconds = n;
      data.zoneEndsAt = new Date(Date.now() + n * 1000);
    }
  }
  if (!Object.keys(data).length) throw new E(400, "Değişiklik yok");
  // gözlemci her karede okur: tahmin 2 sn içindeyse yazma (DB/soket trafiği olmasın)
  if (source === "vision" && data.zoneEndsAt) {
    const cur = await prisma.broadcastLiveMatchState.findUnique({ where: { broadcastMatchId: matchId }, select: { zoneEndsAt: true, circleStage: true } });
    const sameStage = data.circleStage === undefined || cur?.circleStage === data.circleStage;
    if (cur?.zoneEndsAt && sameStage && Math.abs(cur.zoneEndsAt.getTime() - data.zoneEndsAt.getTime()) < 2000) return { changed: false };
  }
  await patchLive(io, match, data);
  return { changed: true, ...data };
}

// ── b1 Sahne akışı ─────────────────────────────────────────────────────────
const timers = new Map();
function stopTimer(matchId) {
  const t = timers.get(matchId);
  if (t) clearTimeout(t);
  timers.delete(matchId);
}
async function goStep(io, matchId, steps, index, startedAt) {
  const match = await loadMatch(matchId);
  if (index >= steps.length) {
    timers.delete(matchId);
    await patchLive(io, match, { playlistJson: null });
    return;
  }
  const step = steps[index];
  const stepEndsAt = new Date(Date.now() + step.seconds * 1000).toISOString();
  const liveState = await patchLive(io, match, {
    activeScene: step.scene, incidentReason: null,
    playlistJson: JSON.stringify({ steps, index, startedAt, stepEndsAt }),
  });
  realtime.emitSceneChange(io, match.tournamentId, { matchId, activeScene: liveState.activeScene, incidentReason: null });
  stopTimer(matchId);
  const t = setTimeout(() => { goStep(io, matchId, steps, index + 1, startedAt).catch(() => {}); }, step.seconds * 1000);
  if (t.unref) t.unref();
  timers.set(matchId, t);
}
async function startPlaylist(io, matchId, steps) {
  const match = await loadMatch(matchId);
  let list = steps;
  if (!list) {
    const opts = await require("./broadcastOptions").get(match.tournamentId);
    list = opts.scenePlaylist;
  }
  if (!Array.isArray(list) || !list.length) throw new E(400, "Sahne akışı boş — Görünüm → Yayın seçenekleri'nden adımları ekleyin.", "PLAYLIST_EMPTY");
  await goStep(io, matchId, list, 0, new Date().toISOString());
  return { steps: list.length };
}
async function stopPlaylist(io, matchId) {
  stopTimer(matchId);
  const match = await loadMatch(matchId);
  await patchLive(io, match, { playlistJson: null });
  return true;
}
// Operatör sahneyi elle değiştirirse akış durur (rota zaten liveState yazıyor).
function cancelPlaylistTimer(matchId) { stopTimer(matchId); }
async function clearStalePlaylists() {
  // sunucu yeniden başlarsa zamanlayıcılar kaybolur → yarım kalan akış ekranda "sürüyor" görünmesin
  return prisma.broadcastLiveMatchState.updateMany({ where: { playlistJson: { not: null } }, data: { playlistJson: null } }).catch(() => null);
}

// ── a4 Otomatik replay işareti ─────────────────────────────────────────────
const MULTI_WINDOW_MS = 15000;
const MULTI_MIN = 3;
async function autoMarker(matchId, { killerTeamId, killerPlayerId, victimTeamId }) {
  const match = await prisma.broadcastMatch.findUnique({ where: { id: matchId }, select: { startedAt: true, status: true } });
  if (!match || !["LIVE", "PAUSED"].includes(match.status)) return [];
  const timecodeSeconds = match.startedAt ? Math.max(0, Math.floor((Date.now() - match.startedAt.getTime()) / 1000)) : 0;
  const made = [];
  if (victimTeamId) {
    const vt = await prisma.broadcastMatchTeam.findUnique({ where: { id: victimTeamId }, select: { teamNameSnapshot: true, players: { select: { aliveStatus: true } } } });
    if (vt && vt.players.length && vt.players.every((p) => p.aliveStatus === "ELIMINATED")) {
      const exists = await prisma.broadcastReplayClip.findFirst({ where: { broadcastMatchId: matchId, eventType: "WIPE", teamId: victimTeamId, createdBy: "auto" } });
      if (!exists) {
        const kt = killerTeamId ? await prisma.broadcastMatchTeam.findUnique({ where: { id: killerTeamId }, select: { teamNameSnapshot: true } }) : null;
        made.push(await prisma.broadcastReplayClip.create({ data: { broadcastMatchId: matchId, timecodeSeconds, teamId: victimTeamId, eventType: "WIPE", description: `${kt?.teamNameSnapshot || "?"} → ${vt.teamNameSnapshot} takımını bitirdi (otomatik)`, createdBy: "auto" } }));
      }
    }
  }
  if (killerPlayerId) {
    const since = new Date(Date.now() - MULTI_WINDOW_MS);
    const n = await prisma.broadcastMatchEvent.count({ where: { broadcastMatchId: matchId, eventType: "KILL", playerId: killerPlayerId, revertedAt: null, createdAt: { gte: since } } });
    if (n >= MULTI_MIN) {
      const recent = await prisma.broadcastReplayClip.findFirst({ where: { broadcastMatchId: matchId, playerId: killerPlayerId, createdBy: "auto", eventType: "CLUTCH", createdAt: { gte: new Date(Date.now() - 30000) } } });
      if (!recent) {
        const p = await prisma.broadcastMatchPlayer.findUnique({ where: { id: killerPlayerId }, select: { nickname: true } });
        made.push(await prisma.broadcastReplayClip.create({ data: { broadcastMatchId: matchId, timecodeSeconds, teamId: killerTeamId || null, playerId: killerPlayerId, eventType: "CLUTCH", description: `${p?.nickname || "?"} ${MULTI_WINDOW_MS / 1000} sn içinde ${n} kill (otomatik)`, createdBy: "auto" } }));
      }
    }
  }
  return made;
}

// ── a5 Gözlemci güven raporu ───────────────────────────────────────────────
async function visionReport(matchId) {
  await loadMatch(matchId);
  const events = await prisma.broadcastMatchEvent.findMany({ where: { broadcastMatchId: matchId, createdBy: "ai-vision", eventType: { in: ["KILL", "KILL_HELD"] } }, select: { eventType: true, revertedAt: true, revertReason: true, payloadJson: true, createdAt: true } });
  const r = { total: 0, approved: 0, rejected: 0, pending: 0, heldOpen: 0, heldApproved: 0, heldRejected: 0, byKind: {}, confidence: { avg: null, min: null, buckets: { "<70": 0, "70-85": 0, "85-95": 0, ">=95": 0 } } };
  const confs = [];
  for (const e of events) {
    const p = parse(e.payloadJson) || {};
    if (e.eventType === "KILL_HELD") {
      if (!e.revertedAt) r.heldOpen++;
      else if (p.review === "APPROVED") r.heldApproved++;
      else if (e.revertReason !== "Sonra emin okunup işlendi") r.heldRejected++;
      continue;
    }
    r.total++;
    if (e.revertedAt) r.rejected++;
    else if (p.review === "APPROVED") r.approved++;
    else r.pending++;
    const k = p.kind || "KILL";
    r.byKind[k] = (r.byKind[k] || 0) + 1;
    if (typeof p.confidence === "number") {
      confs.push(p.confidence);
      const c = p.confidence * 100;
      r.confidence.buckets[c < 70 ? "<70" : c < 85 ? "70-85" : c < 95 ? "85-95" : ">=95"]++;
    }
  }
  if (confs.length) {
    r.confidence.avg = Math.round((confs.reduce((s, x) => s + x, 0) / confs.length) * 1000) / 10;
    r.confidence.min = Math.round(Math.min(...confs) * 1000) / 10;
  }
  const decided = r.approved + r.rejected;
  r.accuracy = decided ? Math.round((r.approved / decided) * 1000) / 10 : null; // yalnız operatörün karar verdikleri üzerinden
  const vision = require("./broadcastVision");
  r.reader = vision.readerStatus ? vision.readerStatus(matchId) : null;
  return r;
}

// ── a1 Maç sonu tablosu (öneri) ────────────────────────────────────────────
async function submitResults(matchId, rows, user) {
  const match = await loadMatch(matchId);
  if (!Array.isArray(rows) || !rows.length || rows.length > 64) throw new E(400, "1-64 satır gönderin");
  const teams = await prisma.broadcastMatchTeam.findMany({ where: { broadcastMatchId: matchId }, select: { id: true, slotNo: true, teamNameSnapshot: true, tagSnapshot: true, placement: true, kills: true } });
  const resolved = [];
  const unresolved = [];
  const usedPlace = new Set();
  for (const raw of rows) {
    const placement = Number(raw.placement);
    if (!Number.isInteger(placement) || placement < 1 || placement > teams.length || usedPlace.has(placement)) { unresolved.push({ ...raw, why: "Geçersiz ya da tekrarlanan sıra" }); continue; }
    let team = null;
    if (Number.isInteger(Number(raw.slotNo))) team = teams.find((t) => t.slotNo === Number(raw.slotNo)) || null;
    if (!team && raw.teamName) {
      const n = normName(raw.teamName);
      const hits = teams.filter((t) => normName(t.teamNameSnapshot) === n || (t.tagSnapshot && normName(t.tagSnapshot) === n));
      if (hits.length === 1) team = hits[0];
    }
    if (!team) { unresolved.push({ ...raw, why: "Takım eşlenemedi" }); continue; }
    if (resolved.some((x) => x.teamId === team.id)) { unresolved.push({ ...raw, why: "Takım iki kez okundu" }); continue; }
    usedPlace.add(placement);
    const kills = Number.isInteger(Number(raw.kills)) ? Number(raw.kills) : null;
    resolved.push({ teamId: team.id, teamName: team.teamNameSnapshot, placement, kills, currentPlacement: team.placement, currentKills: team.kills, killsDiffer: kills != null && kills !== team.kills });
  }
  const ev = await prisma.broadcastMatchEvent.create({
    data: { broadcastMatchId: matchId, eventType: "VISION_RESULTS", createdBy: "ai-vision", payloadJson: JSON.stringify({ resolved, unresolved: unresolved.map((u) => ({ ...u, teamName: clean(u.teamName, 40) })), readBy: user?.username || null }) },
  });
  return { eventId: ev.id, resolved, unresolved, matchNo: match.matchNo };
}
async function listResults(matchId) {
  const ev = await prisma.broadcastMatchEvent.findFirst({ where: { broadcastMatchId: matchId, eventType: "VISION_RESULTS" }, orderBy: { createdAt: "desc" } });
  if (!ev) return null;
  return { eventId: ev.id, createdAt: ev.createdAt, applied: !!ev.revertedAt, ...(parse(ev.payloadJson) || {}) };
}
// Yalnız BOŞ sıraları doldurur; mevcut sıra/kill'e dokunmaz (elle değer ezilmez).
async function applyResults(matchId, eventId, user) {
  const scoreEngine = require("./broadcastScoreEngine");
  const ev = await prisma.broadcastMatchEvent.findFirst({ where: { id: eventId, broadcastMatchId: matchId, eventType: "VISION_RESULTS" } });
  if (!ev) throw new E(404, "Okunan tablo bulunamadı");
  if (ev.revertedAt) throw new E(409, "Bu tablo zaten uygulandı");
  const p = parse(ev.payloadJson) || {};
  const applied = [];
  const skipped = [];
  for (const row of p.resolved || []) {
    const t = await prisma.broadcastMatchTeam.findUnique({ where: { id: row.teamId }, select: { placement: true } });
    if (!t) { skipped.push({ ...row, why: "Takım artık maçta değil" }); continue; }
    if (t.placement != null) { skipped.push({ ...row, why: t.placement === row.placement ? "Zaten aynı" : `Elle girilmiş sıra ${t.placement} korundu` }); continue; }
    try {
      await scoreEngine.applyPlacement(matchId, row.teamId, row.placement, user?.username || "ai-vision", `vision-results-${eventId}-${row.teamId}`);
      applied.push(row);
    } catch (e) { skipped.push({ ...row, why: e.message }); }
  }
  await prisma.broadcastMatchEvent.update({ where: { id: ev.id }, data: { revertedAt: new Date(), revertedBy: user?.username || "?", revertReason: `Uygulandı: ${applied.length}, atlandı: ${skipped.length}` } });
  return { applied, skipped };
}

module.exports = {
  setRecall, clearRecall, setZone,
  startPlaylist, stopPlaylist, cancelPlaylistTimer, clearStalePlaylists,
  autoMarker, visionReport, submitResults, listResults, applyResults,
  _timers: timers,
};
