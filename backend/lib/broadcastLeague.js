// 2026-12-22 (F1) — lig / sezon: aynı seriye (TournamentCircuit) bağlı yayın turnuvalarının toplam sıralaması.
// Kaynak YALNIZ yayın motorunun kesinleşmiş maçları (calculateOverallRanking). Site oda sonuçlarına dayanan eski
// circuitEngine sıralaması AYRI kalır (karıştırılmaz).
// Kipler: "points" (varsayılan) = turnuvalardaki toplam puanlar toplanır; "rank" = her turnuvadaki sıraya göre
// seri puanı (circuitEngine.POINTS_BY_RANK: 1→100 … 8→5).
// Takım eşleme: site takımı (teamId) turnuvalar arasında aynıdır; misafir takımın kimliği turnuvaya özel olduğundan
// adı (büyük/küçük harf ve boşluk yok sayılarak) ile eşlenir — aynı adlı iki farklı misafir takım birleşir (sınır).
const prisma = require("./prisma");
const scoreEngine = require("./broadcastScoreEngine");
// Sıraya göre seri puanı (circuitEngine ile aynı tablo).
const POINTS_BY_RANK = { 1: 100, 2: 60, 3: 40, 4: 30, 5: 20, 6: 15, 7: 10, 8: 5 };
async function createCircuit({ name, description, organizationId, createdBy }) {
  const slug = name.trim().toLowerCase().replace(/\s+/g, "-").replace(/[^a-z0-9-]/g, "") + "-" + Date.now();
  return prisma.tournamentCircuit.create({ data: { name: name.trim(), slug, description: description?.trim() || null, organizationId: organizationId || null, createdBy } });
}

const MODES = ["points", "rank"];
const normName = (s) => String(s || "").toLocaleLowerCase("tr").replace(/\s+/g, "").trim();

class LeagueError extends Error { constructor(status, message, code) { super(message); this.status = status; this.code = code; } }

async function tournamentsOf(circuitId) {
  return prisma.tournament.findMany({
    where: { circuitId },
    select: { id: true, name: true, slug: true, startDate: true, status: true },
    orderBy: { startDate: "asc" },
  });
}

async function standings(circuitId, { mode = "points" } = {}) {
  if (!MODES.includes(mode)) mode = "points";
  const circuit = await prisma.tournamentCircuit.findUnique({ where: { id: circuitId }, select: { id: true, name: true, slug: true, description: true, organizationId: true } });
  if (!circuit) throw new LeagueError(404, "Lig bulunamadı", "NO_LEAGUE");
  const list = await tournamentsOf(circuitId);
  const rows = new Map();
  const tours = [];
  for (const t of list) {
    const ranking = await scoreEngine.calculateOverallRanking(t.id).catch(() => []);
    const played = ranking.filter((r) => (r.matchesPlayed || 0) > 0);
    tours.push({ id: t.id, name: t.name, slug: t.slug, startDate: t.startDate, teams: played.length });
    const guestIds = new Set((await prisma.broadcastGuestTeam.findMany({ where: { tournamentId: t.id }, select: { id: true } }).catch(() => [])).map((g) => g.id));
    played.forEach((r, i) => {
      const rank = i + 1;
      // site takımı → kimliğiyle; misafir takım → adıyla (kimliği turnuvaya özel)
      const key = r.teamId && !guestIds.has(r.teamId) ? `t:${r.teamId}` : `n:${normName(r.teamName)}`;
      const row = rows.get(key) || { key, nameKey: normName(r.teamName), teamName: r.teamName, tag: r.tag || null, logo: r.logo || null, points: 0, rawPoints: 0, kills: 0, wins: 0, tournaments: 0, best: null, per: {} };
      const pts = mode === "rank" ? (POINTS_BY_RANK[rank] || 0) : (r.totalPoints || 0);
      row.points += pts;
      row.rawPoints += r.totalPoints || 0;
      row.kills += r.kills || 0;
      row.wins += r.wins || 0;
      row.tournaments += 1;
      row.best = row.best == null ? rank : Math.min(row.best, rank);
      row.per[t.id] = { rank, points: pts };
      if (r.logo) row.logo = r.logo;
      rows.set(key, row);
    });
  }
  const ranking = [...rows.values()]
    .sort((a, b) => b.points - a.points || b.wins - a.wins || b.kills - a.kills || (a.best ?? 99) - (b.best ?? 99))
    .map((r, i) => { const { key, nameKey, ...rest } = r; return { rank: i + 1, ...rest }; });
  return { circuit, mode, tournaments: tours, ranking, pointsByRank: mode === "rank" ? POINTS_BY_RANK : null };
}

// Turnuvanın ligi (yoksa null) + organizasyonun ligleri (seçim için)
async function forTournament(tournamentId) {
  const t = await prisma.tournament.findUnique({ where: { id: tournamentId }, select: { id: true, circuitId: true, organizationId: true } });
  if (!t) throw new LeagueError(404, "Turnuva bulunamadı", "NO_TOURNAMENT");
  const options = await prisma.tournamentCircuit.findMany({
    where: t.organizationId ? { organizationId: t.organizationId } : { organizationId: null },
    select: { id: true, name: true, isActive: true, _count: { select: { tournaments: true } } },
    orderBy: { createdAt: "desc" }, take: 50,
  });
  return { circuitId: t.circuitId || null, organizationId: t.organizationId || null, options };
}

// Turnuvayı bir lige bağla / yeni lig aç / ligden çıkar. Lig başka organizasyonunsa reddedilir.
async function assign(tournamentId, { circuitId, newName }, user) {
  const t = await prisma.tournament.findUnique({ where: { id: tournamentId }, select: { id: true, organizationId: true, circuitId: true } });
  if (!t) throw new LeagueError(404, "Turnuva bulunamadı", "NO_TOURNAMENT");
  let target = null;
  if (newName != null) {
    const name = String(newName).trim().slice(0, 80);
    if (name.length < 3) throw new LeagueError(400, "Lig adı en az 3 karakter olmalı", "INVALID_NAME");
    target = await createCircuit({ name, description: null, organizationId: t.organizationId || null, createdBy: user?.username || "yayin-motoru" });
  } else if (circuitId) {
    target = await prisma.tournamentCircuit.findUnique({ where: { id: String(circuitId) } });
    if (!target) throw new LeagueError(404, "Lig bulunamadı", "NO_LEAGUE");
    if ((target.organizationId || null) !== (t.organizationId || null)) throw new LeagueError(403, "Bu lig başka bir organizasyona ait", "LEAGUE_FOREIGN");
  }
  await prisma.tournament.update({ where: { id: t.id }, data: { circuitId: target ? target.id : null } });
  return { before: t.circuitId || null, circuitId: target ? target.id : null, created: newName != null ? { id: target.id, name: target.name } : null };
}

module.exports = { standings, forTournament, assign, MODES, LeagueError, normName };
