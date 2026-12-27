// 2026-12-22 (C3/C5) — sonuç doğrulama.
// C3 counterCheck: yapay zekâ gözlemcinin ekrandan okuduğu "kalan takım / oyuncu" ile motorun kendi sayısını karşılaştırır.
// C5 verifyBeforeFinalize: kesinleştirmeden önce denetim.
//   ENGEL (kesinleştirme durur, operatör bilerek devam edebilir — `force` + AdminLog):
//     - onay bekleyen yapay zekâ vuruşu (KILL_HELD): puana yazılmamış bir kill duruyor.
//   UYARI (yalnız gösterilir):
//     - takımın kill'i ile oyuncularının kill toplamı tutmuyor (elle düzeltme hariç),
//     - sıra numaraları 1..N değil / atlanan sıra var (DQ/WO dışı),
//     - gözlemci hâlâ birden fazla takım ayakta okuyor,
//     - incelenmemiş (PENDING) yapay zekâ vuruşları var (puana yazılmış; yalnız bilgi).
const prisma = require("./prisma");

async function counterCheck(matchId) {
  const vision = require("./broadcastVision").readerStatus(matchId);
  const [teams, players] = await Promise.all([
    prisma.broadcastMatchTeam.findMany({ where: { broadcastMatchId: matchId }, select: { isEliminated: true } }),
    prisma.broadcastMatchPlayer.findMany({ where: { broadcastMatchId: matchId }, select: { aliveStatus: true } }),
  ]);
  const engine = { teams: teams.filter((t) => !t.isEliminated).length, players: players.filter((p) => p.aliveStatus !== "ELIMINATED").length };
  const ls = vision?.lastState || {};
  const read = { teams: Number.isInteger(ls.remainingTeams) ? ls.remainingTeams : null, players: Number.isInteger(ls.remainingPlayers) ? ls.remainingPlayers : null, at: ls.at || null };
  const diff = {
    teams: read.teams == null ? null : read.teams - engine.teams,
    players: read.players == null ? null : read.players - engine.players,
  };
  return { active: !!vision?.active, read, engine, diff, mismatch: !!vision?.active && ((diff.teams || 0) !== 0 || (diff.players || 0) !== 0) };
}

async function verifyBeforeFinalize(matchId) {
  const m = await prisma.broadcastMatch.findUnique({
    where: { id: matchId },
    select: {
      id: true, matchNo: true,
      teams: { select: { id: true, teamNameSnapshot: true, kills: true, manualKillDelta: true, placement: true, isEliminated: true } },
      players: { select: { broadcastMatchTeamId: true, kills: true } },
    },
  });
  if (!m) return null;
  const blocking = []; const warnings = [];

  const held = await prisma.broadcastMatchEvent.count({ where: { broadcastMatchId: matchId, eventType: "KILL_HELD", revertedAt: null } });
  if (held) blocking.push({ code: "VISION_HELD", text: `Onay bekleyen ${held} yapay zekâ vuruşu var (puana yazılmadı). Maç ve Takımlar → Yapay zekâ gözlemci’den onaylayın ya da reddedin.` });

  const byTeam = new Map();
  for (const p of m.players) byTeam.set(p.broadcastMatchTeamId, (byTeam.get(p.broadcastMatchTeamId) || 0) + p.kills);
  const killMismatch = m.teams.filter((t) => byTeam.has(t.id) && (t.kills - (t.manualKillDelta || 0)) !== byTeam.get(t.id));
  if (killMismatch.length) warnings.push({ code: "KILL_SUM", text: `Takım kill’i ile oyuncu kill toplamı tutmayan takımlar: ${killMismatch.slice(0, 6).map((t) => `${t.teamNameSnapshot} (${t.kills - (t.manualKillDelta || 0)} / ${byTeam.get(t.id)})`).join(", ")}${killMismatch.length > 6 ? "…" : ""}` });

  const places = m.teams.map((t) => t.placement).filter((x) => Number.isInteger(x)).sort((a, b) => a - b);
  const dup = places.filter((x, i) => i && places[i - 1] === x);
  if (dup.length) warnings.push({ code: "PLACE_DUP", text: `Aynı sırayı alan takımlar var: ${[...new Set(dup)].join(", ")}. sıra` });
  const missing = [];
  for (let i = 1; i <= m.teams.length; i++) if (!places.includes(i)) missing.push(i);
  if (missing.length && missing.length < m.teams.length) warnings.push({ code: "PLACE_GAP", text: `Kimseye verilmemiş sıralar: ${missing.slice(0, 10).join(", ")}${missing.length > 10 ? "…" : ""}` });
  if (!places.includes(1) && places.length) warnings.push({ code: "NO_WINNER", text: "1. sıra (kazanan) girilmemiş." });

  const cc = await counterCheck(matchId).catch(() => null);
  if (cc?.active && cc.read.teams != null && cc.read.teams > 1) warnings.push({ code: "VISION_ALIVE", text: `Gözlemci ekranda hâlâ ${cc.read.teams} takım ayakta okuyor.` });

  const pending = await prisma.broadcastMatchEvent.findMany({ where: { broadcastMatchId: matchId, createdBy: "ai-vision", eventType: "KILL", revertedAt: null }, select: { payloadJson: true }, take: 2000 });
  const unreviewed = pending.filter((e) => { try { return (JSON.parse(e.payloadJson || "{}").review || "PENDING") === "PENDING"; } catch { return false; } }).length;
  if (unreviewed) warnings.push({ code: "VISION_UNREVIEWED", text: `İncelenmemiş ${unreviewed} yapay zekâ vuruşu var (puana yazıldı; yanlışsa reddedin).` });

  return { ok: !blocking.length, blocking, warnings, counter: cc };
}

module.exports = { counterCheck, verifyBeforeFinalize };
