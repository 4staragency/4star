// 2026-12-22 (F2/F3) — oyuncu arşivi ve Excel dışa aktarma.
// Kaynak yalnız KESİNLEŞMİŞ (FINALIZED) maçlar: iptal/taslak maçlar istatistiğe girmez.
// Oyuncu kimliği: site hesabı varsa userId, yoksa (misafir) küçük harfli takma ad — aynı adlı iki misafir birleşir (dürüst sınır).
const prisma = require("./prisma");
const { buildXlsx } = require("./xlsxWriter");

const keyOf = (p) => (p.userId ? `u:${p.userId}` : `n:${String(p.nickname || "").trim().toLocaleLowerCase("tr")}`);

async function playerStats({ tournamentIds, q = null, limit = 500 }) {
  if (!tournamentIds?.length) return [];
  const players = await prisma.broadcastMatchPlayer.findMany({
    where: { broadcastMatch: { tournamentId: { in: tournamentIds }, status: "FINALIZED" } },
    select: {
      userId: true, nickname: true, kills: true, damage: true, assists: true, knocks: true,
      broadcastMatch: { select: { id: true, tournamentId: true, matchNo: true } },
      broadcastMatchTeam: { select: { teamNameSnapshot: true, tagSnapshot: true, placement: true } },
      user: { select: { username: true } },
    },
    take: 50000,
  });
  const by = new Map();
  for (const p of players) {
    const k = keyOf(p);
    let a = by.get(k);
    if (!a) { a = { key: k, nickname: p.nickname, username: p.user?.username || null, teams: new Set(), tournaments: new Set(), matches: 0, kills: 0, damage: 0, assists: 0, knocks: 0, wins: 0, bestKills: 0 }; by.set(k, a); }
    a.nickname = p.nickname || a.nickname;
    if (p.broadcastMatchTeam?.teamNameSnapshot) a.teams.add(p.broadcastMatchTeam.teamNameSnapshot);
    a.tournaments.add(p.broadcastMatch.tournamentId);
    a.matches += 1; a.kills += p.kills; a.damage += p.damage; a.assists += p.assists; a.knocks += p.knocks;
    if (p.broadcastMatchTeam?.placement === 1) a.wins += 1;
    a.bestKills = Math.max(a.bestKills, p.kills);
  }
  let out = [...by.values()].map((a) => ({
    ...a, teams: [...a.teams], tournaments: a.tournaments.size,
    avgKills: a.matches ? Math.round((a.kills / a.matches) * 100) / 100 : 0,
    avgDamage: a.matches ? Math.round(a.damage / a.matches) : 0,
  }));
  if (q) { const s = String(q).toLocaleLowerCase("tr"); out = out.filter((a) => a.nickname.toLocaleLowerCase("tr").includes(s) || (a.username || "").toLocaleLowerCase("tr").includes(s) || a.teams.some((t) => t.toLocaleLowerCase("tr").includes(s))); }
  out.sort((x, y) => y.kills - x.kills || y.damage - x.damage || x.nickname.localeCompare(y.nickname, "tr"));
  return out.slice(0, limit);
}

async function tournamentXlsx(tournamentId) {
  const t = await prisma.tournament.findUnique({ where: { id: tournamentId }, select: { id: true, name: true } });
  if (!t) throw Object.assign(new Error("Turnuva bulunamadı"), { status: 404 });
  const engine = require("./broadcastScoreEngine");
  const ranking = await engine.calculateOverallRanking(tournamentId, null).catch(() => []);
  const matches = await prisma.broadcastMatch.findMany({
    where: { tournamentId, status: "FINALIZED" }, orderBy: [{ matchNo: "asc" }],
    select: { matchNo: true, mapName: true, dayLabel: true, stageName: true, teams: { select: { slotNo: true, teamNameSnapshot: true, tagSnapshot: true, placement: true, kills: true, placePoints: true, killPoints: true, bonusPoints: true, totalPoints: true }, orderBy: [{ placement: "asc" }] } },
  });
  const players = await playerStats({ tournamentIds: [tournamentId], limit: 5000 });
  const matchNos = matches.map((m) => m.matchNo);
  const sheets = [
    { name: "Genel sıralama", rows: [
      ["Sıra", "Takım", "Kısaltma", "Maç", "Sıralama puanı", "Kill puanı", "Toplam kill", "Toplam puan", ...matchNos.map((n) => `Maç ${n}`)],
      ...ranking.map((r) => [r.rank, r.teamName, r.tag || "", r.matchesPlayed ?? r.matches ?? "", r.placementPoints ?? r.placePoints ?? "", r.killPoints ?? "", r.totalKills ?? r.kills ?? "", r.totalPoints,
        ...matchNos.map((n) => r.matchDetail?.[n]?.totalPoints ?? "")]),
    ] },
    { name: "Maçlar", rows: [
      ["Maç", "Harita", "Gün", "Aşama", "Slot", "Takım", "Sıra", "Kill", "Sıralama puanı", "Kill puanı", "Bonus", "Toplam"],
      ...matches.flatMap((m) => m.teams.map((tm) => [m.matchNo, m.mapName || "", m.dayLabel || "", m.stageName || "", tm.slotNo || "", tm.teamNameSnapshot, tm.placement ?? "", tm.kills, tm.placePoints, tm.killPoints, tm.bonusPoints, tm.totalPoints])),
    ] },
    { name: "Oyuncular", rows: [
      ["Oyuncu", "Site hesabı", "Takım", "Maç", "Kill", "Hasar", "Asist", "Düşürme", "Maç başı kill", "Maç başı hasar", "En çok kill (tek maç)", "Kazanılan maç"],
      ...players.map((p) => [p.nickname, p.username || "", p.teams.join(", "), p.matches, p.kills, p.damage, p.assists, p.knocks, p.avgKills, p.avgDamage, p.bestKills, p.wins]),
    ] },
  ];
  return { filename: `${String(t.name).replace(/[^\p{L}\p{N} _-]/gu, "").trim().slice(0, 60) || "turnuva"}-sonuclar.xlsx`, buffer: buildXlsx(sheets) };
}

module.exports = { playerStats, tournamentXlsx, keyOf };
