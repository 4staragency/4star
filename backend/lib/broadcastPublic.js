// 4WOS yayın motoru — izleyiciye açık uçlar + misafir takım daveti (2026-12-15).
//   c1 publicResults   yalnız tema "publicResults" açıksa; girişsiz okunur
//   c2 predict         "maçı kim kazanır" — kişisel veri tutulmaz, tuzlanmış özet ile tek oy
//   e4 createInvite / inviteInfo / acceptInvite   misafir takımı site takımına bağlama
const crypto = require("crypto");
const prisma = require("./prisma");
const { BroadcastScoreEngineError: E } = require("./broadcastScoreEngine");

const SALT = () => process.env.PREDICTION_SALT || crypto.createHash("sha256").update(`wos-prediction|${process.env.JWT_SECRET || "dev"}`).digest("hex");

async function themeFlags(tournamentId) {
  const t = await prisma.broadcastTheme.findUnique({ where: { tournamentId }, select: { publicResults: true, predictionStrip: true, showWinProbability: true } });
  return { publicResults: !!t?.publicResults, predictionStrip: !!t?.predictionStrip, showWinProbability: !!t?.showWinProbability };
}

// ── c2 Tahmin ─────────────────────────────────────────────────────────────
async function predictionCounts(matchId) {
  const teams = await prisma.broadcastMatchTeam.findMany({ where: { broadcastMatchId: matchId }, select: { id: true, teamNameSnapshot: true, tagSnapshot: true, logoUrlSnapshot: true, colorHex: true } });
  const grouped = await prisma.broadcastPrediction.groupBy({ by: ["teamId"], where: { matchId }, _count: { _all: true } });
  const count = Object.fromEntries(grouped.map((g) => [g.teamId, g._count._all]));
  const total = grouped.reduce((s, g) => s + g._count._all, 0);
  const rows = teams.map((t) => ({ teamId: t.id, teamName: t.teamNameSnapshot, tag: t.tagSnapshot, logo: t.logoUrlSnapshot, color: t.colorHex, votes: count[t.id] || 0, pct: total ? Math.round(((count[t.id] || 0) / total) * 1000) / 10 : 0 }));
  rows.sort((a, b) => b.votes - a.votes);
  return { total, rows };
}

const lastEmit = new Map();
async function predict(io, matchId, teamId, { ip, ua }) {
  const match = await prisma.broadcastMatch.findUnique({ where: { id: matchId }, select: { id: true, tournamentId: true, status: true } });
  if (!match) throw new E(404, "Maç bulunamadı");
  const flags = await themeFlags(match.tournamentId);
  if (!flags.predictionStrip) throw new E(403, "Bu turnuvada tahmin kapalı", "PREDICTION_OFF");
  if (!["PENDING", "LIVE", "PAUSED"].includes(match.status)) throw new E(409, "Bu maç için tahmin kapandı", "PREDICTION_CLOSED");
  const team = await prisma.broadcastMatchTeam.findFirst({ where: { id: String(teamId || ""), broadcastMatchId: matchId }, select: { id: true } });
  if (!team) throw new E(400, "Takım bu maçta değil");
  const voterHash = crypto.createHash("sha256").update(`${SALT()}|${matchId}|${ip || ""}|${(ua || "").slice(0, 200)}`).digest("hex");
  await prisma.broadcastPrediction.upsert({
    where: { matchId_voterHash: { matchId, voterHash } },
    update: { teamId: team.id },
    create: { matchId, tournamentId: match.tournamentId, teamId: team.id, voterHash },
  });
  const counts = await predictionCounts(matchId);
  // OBS şeridi canlı güncellensin — en fazla 3 sn'de bir
  const prev = lastEmit.get(matchId) || 0;
  if (io && Date.now() - prev > 3000) {
    lastEmit.set(matchId, Date.now());
    require("./broadcastRealtime").emitMatchState(io, match.tournamentId, { matchId, predictions: counts });
  }
  return counts;
}

// ── c1 Herkese açık sonuçlar ──────────────────────────────────────────────
async function publicResults(tournamentId) {
  const flags = await themeFlags(tournamentId);
  if (!flags.publicResults) throw new E(404, "Bu turnuvanın canlı sonuçları yayında değil", "PUBLIC_OFF");
  const scoreEngine = require("./broadcastScoreEngine");
  const tools = require("./broadcastTournamentTools");
  const [tournament, detailed, matches, smash] = await Promise.all([
    prisma.tournament.findUnique({ where: { id: tournamentId }, select: { name: true, slug: true } }),
    scoreEngine.calculateOverallRankingDetailed(tournamentId),
    prisma.broadcastMatch.findMany({ where: { tournamentId }, select: { id: true, matchNo: true, mapName: true, status: true, dayLabel: true, scheduledAt: true, stageName: true, groupId: true }, orderBy: { matchNo: "asc" } }),
    tools.smashPoint(tournamentId),
  ]);
  const liveMatch = matches.find((m) => m.status === "LIVE" || m.status === "PAUSED") || null;
  let live = null;
  if (liveMatch) {
    const teams = await prisma.broadcastMatchTeam.findMany({ where: { broadcastMatchId: liveMatch.id }, orderBy: [{ totalPoints: "desc" }, { kills: "desc" }], select: { id: true, teamNameSnapshot: true, tagSnapshot: true, logoUrlSnapshot: true, colorHex: true, kills: true, totalPoints: true, placePoints: true, killPoints: true, placement: true, isEliminated: true, players: { select: { aliveStatus: true } } } });
    live = {
      matchId: liveMatch.id, matchNo: liveMatch.matchNo, mapName: liveMatch.mapName,
      teams: teams.map((t, i) => ({ rank: i + 1, teamId: t.id, teamName: t.teamNameSnapshot, tag: t.tagSnapshot, logo: t.logoUrlSnapshot, color: t.colorHex, kills: t.kills, points: t.totalPoints, placePoints: t.placePoints || 0, killPoints: t.killPoints || 0, placement: t.placement, eliminated: t.isEliminated || (t.players.length > 0 && t.players.every((p) => p.aliveStatus === "ELIMINATED")), alive: t.players.filter((p) => p.aliveStatus !== "ELIMINATED").length })),
    };
  }
  const predictTarget = flags.predictionStrip ? (liveMatch || matches.find((m) => m.status === "PENDING") || null) : null;
  return {
    tournament: { id: tournamentId, name: tournament?.name || null, slug: tournament?.slug || null },
    ranking: detailed.ranking.map((r) => ({ rank: r.rank, teamId: r.teamId, teamName: r.teamName, tag: r.tag, logo: r.logo, countryCode: r.countryCode, totalPoints: r.totalPoints, kills: r.kills, wins: r.wins, matchesPlayed: r.matchesPlayed, movement: r.movement || 0, perMatch: r.perMatch,
      // 2026-12-16 (kullanıcı: "sıralama puanı yazmıyor") — puan dökümü + maç maç ayrıntı
      placementPoints: r.placementPoints || 0, killPoints: r.killPoints || 0, avgPlacement: r.avgPlacement ?? null, bestPlacement: r.bestPlacement ?? null, matchDetail: r.matchDetail || {} })),
    matchNos: detailed.matchNos,
    matches: matches.map((m) => ({ matchNo: m.matchNo, mapName: m.mapName, status: m.status, dayLabel: m.dayLabel, scheduledAt: m.scheduledAt, stageName: m.stageName })),
    live,
    smashPoint: smash.enabled ? { target: smash.target, onSmash: smash.onSmash.map((s) => ({ teamId: s.teamId, teamName: s.teamName })), champion: smash.champion ? { teamId: smash.champion.teamId, teamName: smash.champion.teamName, matchNo: smash.champion.matchNo } : null } : null,
    prediction: predictTarget ? { matchId: predictTarget.id, matchNo: predictTarget.matchNo, open: true, ...(await predictionCounts(predictTarget.id)) } : null,
    updatedAt: new Date().toISOString(),
  };
}

// ── e4 Misafir takım daveti ───────────────────────────────────────────────
const INVITE_DAYS = 7;
const hash = (t) => crypto.createHash("sha256").update(String(t)).digest("hex");
function webBase() { return (process.env.PUBLIC_WEB_URL || process.env.FRONTEND_URL || "http://localhost:3000").replace(/\/$/, ""); }

async function createInvite(tournamentId, guestTeamId) {
  const g = await prisma.broadcastGuestTeam.findFirst({ where: { id: guestTeamId, tournamentId } });
  if (!g) throw new E(404, "Misafir takım bulunamadı");
  if (g.linkedTeamId) throw new E(409, "Bu takım zaten bir site takımına bağlı", "ALREADY_LINKED");
  const token = crypto.randomBytes(24).toString("base64url");
  const expiresAt = new Date(Date.now() + INVITE_DAYS * 864e5);
  await prisma.broadcastGuestTeam.update({ where: { id: g.id }, data: { inviteTokenHash: hash(token), inviteExpiresAt: expiresAt } });
  return { url: `${webBase()}/yayin-davet/${token}`, expiresAt, teamName: g.name };
}
async function findInvite(token) {
  if (!token || String(token).length < 20) throw new E(404, "Davet bulunamadı");
  const g = await prisma.broadcastGuestTeam.findUnique({ where: { inviteTokenHash: hash(token) } });
  if (!g || !g.inviteExpiresAt || g.inviteExpiresAt.getTime() < Date.now()) throw new E(404, "Davet bulunamadı ya da süresi doldu", "INVITE_INVALID");
  return g;
}
async function inviteInfo(token) {
  const g = await findInvite(token);
  const t = await prisma.tournament.findUnique({ where: { id: g.tournamentId }, select: { name: true } });
  const matchCount = await prisma.broadcastMatchTeam.count({ where: { teamId: g.id, broadcastMatch: { tournamentId: g.tournamentId } } });
  return { teamName: g.name, tag: g.tag, logo: g.logoUrl, tournamentName: t?.name || null, matchCount, expiresAt: g.inviteExpiresAt };
}
// Kabul: kullanıcı seçtiği site takımının OWNER/CAPTAIN'i olmalı. Turnuvadaki yayın
// satırları (misafir kimliği) site takımına taşınır → genel sıralama aynı takım olarak
// eşlemeye devam eder. Kesinleşmiş maçların site toplamına SONRADAN puan eklenmez.
async function acceptInvite(token, user, siteTeamId) {
  const g = await findInvite(token);
  const member = await prisma.teamMember.findFirst({ where: { teamId: String(siteTeamId || ""), userId: user.id, role: { in: ["OWNER", "CAPTAIN"] } }, select: { teamId: true } });
  if (!member) throw new E(403, "Yalnız takımın sahibi ya da kaptanı bağlayabilir", "NOT_TEAM_LEADER");
  const team = await prisma.team.findUnique({ where: { id: member.teamId }, select: { id: true, name: true } });
  const clash = await prisma.broadcastMatchTeam.findFirst({ where: { teamId: team.id, broadcastMatch: { tournamentId: g.tournamentId } }, select: { id: true } });
  if (clash) throw new E(409, "Bu site takımı turnuvanın yayınında zaten var — bağlanamaz", "TEAM_ALREADY_IN_TOURNAMENT");
  const moved = await prisma.$transaction(async (tx) => {
    const r = await tx.broadcastMatchTeam.updateMany({ where: { teamId: g.id, broadcastMatch: { tournamentId: g.tournamentId } }, data: { teamId: team.id, guest: false } });
    await tx.broadcastGuestTeam.update({ where: { id: g.id }, data: { linkedTeamId: team.id, inviteTokenHash: null, inviteExpiresAt: null } });
    return r.count;
  });
  return { teamName: team.name, guestName: g.name, matchRows: moved, tournamentId: g.tournamentId };
}

module.exports = { themeFlags, predictionCounts, predict, publicResults, createInvite, inviteInfo, acceptInvite, INVITE_DAYS };
