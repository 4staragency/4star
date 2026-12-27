// 2026-12-22 (D1/D4) — izleyici anketi ve tahmin.
// Oy kaynakları: WEB (girişli kullanıcı, kişi başı bir oy), TWITCH / YOUTUBE (sohbette "!oy 2",
// lib/broadcastChat.js). Kişi başı tek oy, değiştirilebilir (@@unique[pollId, voterKey]).
// Ekranda aynı anda yalnız bir anket (onScreen). Oy sayıları overlay'e `poll:update` ile en fazla
// saniyede bir gider (çok oyda yayın kanalı boğulmasın).
const prisma = require("./prisma");
const ioRegistry = require("./ioRegistry");

const E = (status, message, code) => Object.assign(new Error(message), { status, code });
const text = (v, max) => String(v ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

function parseOptions(json) { try { const v = JSON.parse(json || "[]"); return Array.isArray(v) ? v : []; } catch { return []; } }

async function loadTournament(tournamentId) {
  const t = await prisma.tournament.findUnique({ where: { id: tournamentId }, select: { id: true, organizationId: true } });
  if (!t) throw E(404, "Turnuva bulunamadı");
  return t;
}

async function counts(pollId) {
  const rows = await prisma.broadcastPollVote.groupBy({ by: ["option"], where: { pollId }, _count: { _all: true } });
  const by = Object.fromEntries(rows.map((r) => [r.option, r._count._all]));
  return by;
}

async function shape(poll) {
  if (!poll) return null;
  const by = await counts(poll.id);
  const options = parseOptions(poll.optionsJson).map((o) => ({ ...o, votes: by[o.key] || 0 }));
  const total = options.reduce((a, o) => a + o.votes, 0);
  return {
    id: poll.id, tournamentId: poll.tournamentId, matchId: poll.matchId, question: poll.question, kind: poll.kind,
    status: poll.status, onScreen: poll.onScreen, createdAt: poll.createdAt, closedAt: poll.closedAt,
    options: options.map((o) => ({ ...o, percent: total ? Math.round((o.votes / total) * 1000) / 10 : 0 })), total,
  };
}

async function create(tournamentId, body, userId) {
  await loadTournament(tournamentId);
  const kind = body?.kind === "PREDICTION" ? "PREDICTION" : "POLL";
  const question = text(body?.question, 120);
  if (question.length < 3) throw E(400, "Soru en az 3 karakter olmalı");
  let options;
  if (kind === "PREDICTION" && body?.matchId) {
    // tahmin: seçenekler maçtaki takımlar (en fazla 25)
    const teams = await prisma.broadcastMatchTeam.findMany({ where: { broadcastMatchId: String(body.matchId) }, orderBy: [{ slotNo: "asc" }, { teamNameSnapshot: "asc" }], take: 25 });
    if (teams.length < 2) throw E(400, "Tahmin için maçta en az 2 takım olmalı");
    options = teams.map((t, i) => ({ key: String(t.slotNo || i + 1), label: text(t.teamNameSnapshot, 40), teamId: t.id }));
  } else {
    const raw = (Array.isArray(body?.options) ? body.options : []).map((o) => text(o, 40)).filter(Boolean).slice(0, 6);
    if (raw.length < 2) throw E(400, "En az 2 seçenek girin (en fazla 6)");
    options = raw.map((label, i) => ({ key: String(i + 1), label }));
  }
  const poll = await prisma.broadcastPoll.create({
    data: { tournamentId, matchId: body?.matchId ? String(body.matchId) : null, question, optionsJson: JSON.stringify(options), kind, status: "OPEN", onScreen: false, createdBy: userId },
  });
  if (body?.onScreen) await setOnScreen(poll.id, true);
  return shape(await prisma.broadcastPoll.findUnique({ where: { id: poll.id } }));
}

async function list(tournamentId) {
  const polls = await prisma.broadcastPoll.findMany({ where: { tournamentId }, orderBy: { createdAt: "desc" }, take: 30 });
  return Promise.all(polls.map(shape));
}

async function get(pollId) {
  const p = await prisma.broadcastPoll.findUnique({ where: { id: pollId } });
  if (!p) throw E(404, "Anket bulunamadı");
  return p;
}

async function setOnScreen(pollId, on) {
  const p = await get(pollId);
  if (on) await prisma.broadcastPoll.updateMany({ where: { tournamentId: p.tournamentId, onScreen: true, NOT: { id: pollId } }, data: { onScreen: false } });
  await prisma.broadcastPoll.update({ where: { id: pollId }, data: { onScreen: !!on } });
  return shape(await get(pollId));
}

async function close(pollId) {
  const p = await get(pollId);
  if (p.status === "CLOSED") return shape(p);
  await prisma.broadcastPoll.update({ where: { id: pollId }, data: { status: "CLOSED", closedAt: new Date() } });
  return shape(await get(pollId));
}

async function remove(pollId) {
  const p = await get(pollId);
  await prisma.broadcastPollVote.deleteMany({ where: { pollId } });
  await prisma.broadcastPoll.delete({ where: { id: pollId } });
  return { tournamentId: p.tournamentId };
}

// option: seçenek anahtarı ("1".."25"). Açık değilse ya da seçenek yoksa false döner (sohbette sessizce yok sayılır).
async function vote(pollId, voterKey, option, source = "WEB") {
  const p = await prisma.broadcastPoll.findUnique({ where: { id: pollId } });
  if (!p || p.status !== "OPEN") return false;
  const key = String(option || "").trim();
  if (!parseOptions(p.optionsJson).some((o) => o.key === key)) return false;
  const vk = String(voterKey).slice(0, 120);
  await prisma.broadcastPollVote.upsert({
    where: { pollId_voterKey: { pollId, voterKey: vk } },
    update: { option: key, source },
    create: { pollId, voterKey: vk, option: key, source },
  });
  scheduleUpdate(p.tournamentId, pollId);
  return true;
}

async function current(tournamentId) {
  const p = await prisma.broadcastPoll.findFirst({ where: { tournamentId, onScreen: true }, orderBy: { createdAt: "desc" } });
  return shape(p);
}
async function openPoll(tournamentId) {
  return prisma.broadcastPoll.findFirst({ where: { tournamentId, status: "OPEN" }, orderBy: { createdAt: "desc" } });
}

// ── overlay yayını (saniyede en fazla bir) ──
const pending = new Map();
function scheduleUpdate(tournamentId, pollId) {
  if (pending.has(pollId)) return;
  const t = setTimeout(async () => {
    pending.delete(pollId);
    try { await emitUpdate(tournamentId, pollId); } catch { /* yayın hatası oyu bozmaz */ }
  }, 1000);
  if (t.unref) t.unref();
  pending.set(pollId, t);
}
async function emitUpdate(tournamentId, pollId) {
  const io = ioRegistry.getIo();
  const realtime = require("./broadcastRealtime"); // döngüsel bağımlılık: broadcastRealtime bu dosyayı kullanır
  const p = await prisma.broadcastPoll.findUnique({ where: { id: pollId } });
  if (!p) { realtime.emit(io, tournamentId, "poll:update", { poll: null, pollId }); return; }
  realtime.emit(io, tournamentId, "poll:update", { poll: p.onScreen ? await shape(p) : null, pollId });
}

function flushPending() { for (const t of pending.values()) clearTimeout(t); pending.clear(); }

module.exports = { flushPending, create, list, get, setOnScreen, close, remove, vote, current, openPoll, shape, emitUpdate, counts };
