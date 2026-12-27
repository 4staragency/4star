// 2026-12-16 — Tekrar (replay) ekranı yenileme (kullanıcı: "replay alanını daha profesyonel yap").
// Tekrar işaretinin kuralları tek yerde: olay türü listeden, takım/oyuncu bu maça ait olmalı,
// açıklama kısa ve tek satır. "Yayına al" anı (triggeredAt) saklanır → OBS sayfası yenilense bile
// ekrandaki tekrar bilgisi payload'dan (`replay`) geri gelir. Video OBS Replay Buffer'dan gelir;
// bu motor video barındırmaz, yalnız üstteki bilgi katmanını üretir.
const prisma = require("./prisma");

const EVENT_TYPES = ["CLUTCH", "WIPE", "GRENADE", "KNOCK", "HEADSHOT", "LONGSHOT", "VEHICLE", "OTHER"];
const DESC_MAX = 120;

function bad(message, code = "REPLAY_INVALID") {
  const e = new Error(message);
  e.status = 400;
  e.code = code;
  return e;
}

const oneLine = (s) => String(s ?? "").replace(/[\u0000-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim();

// Oluşturma ve düzenleme için ortak temizleme. `partial` = yalnız gönderilen alanlar.
async function cleanMarker(matchId, body = {}, { partial = false } = {}) {
  const out = {};
  if (!partial || body.timecodeSeconds !== undefined) {
    const t = body.timecodeSeconds === "" || body.timecodeSeconds == null ? 0 : Number(body.timecodeSeconds);
    if (!Number.isInteger(t) || t < 0 || t > 86400) throw bad("Zaman 0-86400 saniye arasında tam sayı olmalı");
    out.timecodeSeconds = t;
  }
  if (!partial || body.eventType !== undefined) {
    const ev = String(body.eventType || "OTHER").toUpperCase();
    if (!EVENT_TYPES.includes(ev)) throw bad("Bilinmeyen olay türü");
    out.eventType = ev;
  }
  if (!partial || body.description !== undefined) {
    const d = oneLine(body.description);
    if (d.length > DESC_MAX) throw bad(`Açıklama en fazla ${DESC_MAX} karakter olabilir`);
    out.description = d || null;
  }
  if (!partial || body.slowMo !== undefined) out.slowMo = body.slowMo === true;

  let teamId = body.teamId === undefined ? undefined : body.teamId || null;
  const playerId = body.playerId === undefined ? undefined : body.playerId || null;
  if (playerId) {
    const p = await prisma.broadcastMatchPlayer.findFirst({ where: { id: playerId, broadcastMatchId: matchId }, select: { broadcastMatchTeamId: true } });
    if (!p) throw bad("Oyuncu bu maçta değil", "REPLAY_PLAYER_NOT_IN_MATCH");
    // oyuncu seçildiyse takım oyuncunun takımıdır (tutarsız ikili kaydedilmez)
    if (teamId && teamId !== p.broadcastMatchTeamId) throw bad("Oyuncu seçilen takımda değil", "REPLAY_PLAYER_TEAM_MISMATCH");
    teamId = p.broadcastMatchTeamId;
  }
  if (teamId) {
    const t = await prisma.broadcastMatchTeam.findFirst({ where: { id: teamId, broadcastMatchId: matchId }, select: { id: true } });
    if (!t) throw bad("Takım bu maçta değil", "REPLAY_TEAM_NOT_IN_MATCH");
  }
  if (teamId !== undefined) out.teamId = teamId;
  if (playerId !== undefined) out.playerId = playerId;
  return out;
}

// Ekranda gösterilecek tekrar: maçta en son yayına alınan işaret (yoksa null).
async function currentReplay(matchId) {
  return prisma.broadcastReplayClip.findFirst({
    where: { broadcastMatchId: matchId, triggeredAt: { not: null } },
    orderBy: { triggeredAt: "desc" },
  });
}

// 2026-12-20 — "Öne çıkanlar" ekranındaki liste: bu maçta yayına ALINMIŞ son 5 an, maç zamanına göre.
// Yayına alınmamış işaretler operatörün taslağıdır, izleyiciye gitmez.
async function airedHighlights(matchId) {
  const list = await prisma.broadcastReplayClip.findMany({
    where: { broadcastMatchId: matchId, triggeredAt: { not: null } },
    orderBy: { triggeredAt: "desc" }, take: 5,
    select: { id: true, eventType: true, timecodeSeconds: true, teamId: true, playerId: true },
  });
  return list.reverse().sort((a, b) => (a.timecodeSeconds || Infinity) - (b.timecodeSeconds || Infinity) || 0);
}

module.exports = { airedHighlights, EVENT_TYPES, DESC_MAX, cleanMarker, currentReplay };
