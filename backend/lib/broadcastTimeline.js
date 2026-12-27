// 2026-12-22 (B7) — maçın eleme zaman çizelgesi: ayakta kalan takım sayısı zamanla nasıl azaldı,
// her takım ne zaman elendi, kill'ler zamana göre. Kaynak: BroadcastMatchTeam.eliminatedAt + geri alınmamış KILL olayları.
// Zaman ekseni maçın startedAt'inden; maç başlamadıysa boş döner (uydurulmaz).
const prisma = require("./prisma");

async function matchTimeline(matchId) {
  const m = await prisma.broadcastMatch.findUnique({
    where: { id: matchId },
    select: {
      id: true, tournamentId: true, matchNo: true, mapName: true, status: true, startedAt: true, endedAt: true,
      teams: { select: { id: true, teamNameSnapshot: true, tagSnapshot: true, logoUrlSnapshot: true, colorHex: true, placement: true, isEliminated: true, eliminatedAt: true, kills: true } },
    },
  });
  if (!m) return null;
  const start = m.startedAt ? m.startedAt.getTime() : null;
  const end = m.endedAt ? m.endedAt.getTime() : Date.now();
  const kills = start ? await prisma.broadcastMatchEvent.findMany({
    where: { broadcastMatchId: matchId, eventType: "KILL", revertedAt: null },
    select: { teamId: true, createdAt: true }, orderBy: { createdAt: "asc" }, take: 2000,
  }) : [];
  const sec = (d) => (start && d ? Math.max(0, Math.round((new Date(d).getTime() - start) / 1000)) : null);
  const teams = m.teams.map((t) => ({
    id: t.id, name: t.teamNameSnapshot, tag: t.tagSnapshot || null, logo: t.logoUrlSnapshot || null, color: t.colorHex || null,
    placement: t.placement, eliminated: t.isEliminated, eliminatedSec: t.isEliminated ? sec(t.eliminatedAt) : null, kills: t.kills,
  }));
  // ayakta kalan takım basamakları
  const elim = teams.filter((t) => t.eliminatedSec != null).sort((a, b) => a.eliminatedSec - b.eliminatedSec);
  let alive = teams.length;
  const steps = [{ sec: 0, alive }];
  for (const t of elim) { alive -= 1; steps.push({ sec: t.eliminatedSec, alive, teamId: t.id }); }
  return {
    matchId: m.id, tournamentId: m.tournamentId, matchNo: m.matchNo, mapName: m.mapName, status: m.status,
    started: !!start, durationSec: start ? Math.max(1, Math.round((end - start) / 1000)) : 0,
    teams, steps, kills: kills.map((k) => ({ sec: sec(k.createdAt), teamId: k.teamId })),
  };
}

module.exports = { matchTimeline };
