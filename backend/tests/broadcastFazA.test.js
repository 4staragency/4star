// 4WOS yayın motoru — Faz A (yayın motoru v2 şartnamesi bölüm 14/16/17/18). Maç
// pause/resume, assist/hasar puanı, bonus puanı, dinamik tie-break, skor
// kuralı endpoint'i. broadcastScoreEngine.test.js ile AYNI unit desen +
// broadcastPermissionsDelegation ile AYNI HTTP entegrasyon deseni.
const axios = require("axios");
const prisma = require("../lib/prisma");
const {
  calculateMatchPoints,
  applyManualAdjustment,
  calculateOverallRanking,
} = require("../lib/broadcastScoreEngine");
const { BASE, authHeader, makeUid, makeRecorder, assertAllPassed } = require("./integrationHelpers");

const uid = makeUid("bfazA");

async function makeTournament() {
  const gameId = uid("game");
  await prisma.game.create({ data: { id: gameId, name: gameId, slug: gameId } });
  const tId = uid("tournament");
  await prisma.tournament.create({ data: { id: tId, name: tId, slug: tId, gameId, startDate: new Date() } });
  return tId;
}

async function makeMatchWithTeams(tournamentId, teamsInput, { matchNo = 1, status = "PENDING" } = {}) {
  const match = await prisma.broadcastMatch.create({ data: { id: uid("bmatch"), tournamentId, matchNo, status } });
  const teams = [];
  for (const t of teamsInput) {
    const team = await prisma.team.create({ data: { id: uid("team"), name: t.name, slug: uid("slug") } });
    const matchTeam = await prisma.broadcastMatchTeam.create({
      data: { broadcastMatchId: match.id, teamId: team.id, teamNameSnapshot: t.name, kills: t.kills || 0, placement: t.placement ?? null },
    });
    teams.push({ team, matchTeam });
  }
  return { match, teams };
}

afterAll(async () => {
  await prisma.$disconnect();
});

describe("broadcastScoreEngine — assist/hasar puanı (Faz A)", () => {
  test("varsayılan oranlarla (0) mevcut davranış DEĞİŞMEZ", async () => {
    const tId = await makeTournament();
    const { match, teams } = await makeMatchWithTeams(tId, [{ name: uid("t"), placement: 1, kills: 3 }]);
    await prisma.broadcastMatchPlayer.create({ data: { broadcastMatchId: match.id, broadcastMatchTeamId: teams[0].matchTeam.id, nickname: uid("p"), damage: 500, assists: 4 } });

    const standings = await calculateMatchPoints(match.id);
    const t = standings.find((s) => s.teamId === teams[0].team.id);
    expect(t.totalPoints).toBe(10 + 3); // assist/hasar oranı 0 olduğu için hiç eklenmedi
    expect(t.assistPoints).toBe(0);
    expect(t.damagePoints).toBe(0);
  });

  test("assistPoint ve damagePointsPerHundred > 0 iken oyuncu toplamları takıma yansır", async () => {
    const tId = await makeTournament();
    await prisma.broadcastScoreRule.create({ data: { tournamentId: tId, assistPoint: 2, damagePointsPerHundred: 1 } });
    const { match, teams } = await makeMatchWithTeams(tId, [{ name: uid("t"), placement: 1, kills: 0 }]);
    await prisma.broadcastMatchPlayer.create({ data: { broadcastMatchId: match.id, broadcastMatchTeamId: teams[0].matchTeam.id, nickname: uid("p1"), damage: 250, assists: 3 } });
    await prisma.broadcastMatchPlayer.create({ data: { broadcastMatchId: match.id, broadcastMatchTeamId: teams[0].matchTeam.id, nickname: uid("p2"), damage: 60, assists: 1 } });

    const standings = await calculateMatchPoints(match.id);
    const t = standings.find((s) => s.teamId === teams[0].team.id);
    // toplam assist=4 * 2 = 8, toplam hasar=310 -> floor(310/100)=3 * 1 = 3
    expect(t.assistPoints).toBe(8);
    expect(t.damagePoints).toBe(3);
    expect(t.totalPoints).toBe(10 + 0 + 8 + 3); // yer(10) + kill(0) + assist(8) + hasar(3)
  });
});

describe("broadcastScoreEngine — bonus puanı (applyManualAdjustment, Faz A)", () => {
  test("bonusPointsDelta takımın bonusPoints'ini ve totalPoints'i artırır", async () => {
    const tId = await makeTournament();
    const { match, teams } = await makeMatchWithTeams(tId, [{ name: uid("t"), placement: 2, kills: 1 }]);

    const standings = await applyManualAdjustment(match.id, teams[0].matchTeam.id, { bonusPointsDelta: 5, reason: "MVP bonusu" });
    const t = standings.find((s) => s.id === teams[0].matchTeam.id);
    expect(t.bonusPoints).toBe(5);
    expect(t.totalPoints).toBe(6 + 1 + 5); // yer(6) + kill(1) + bonus(5)
  });
});

describe("broadcastScoreEngine — dinamik tie-break (Faz A)", () => {
  test("varsayılan tieBreakersJson ile eski sabit sıralamayla BİREBİR aynı sonuç", async () => {
    const tId = await makeTournament();
    const game = await prisma.tournament.findUnique({ where: { id: tId } });
    const teamA = await prisma.team.create({ data: { id: uid("team"), name: uid("A"), slug: uid("slug") } });
    const teamB = await prisma.team.create({ data: { id: uid("team"), name: uid("B"), slug: uid("slug") } });
    const match = await prisma.broadcastMatch.create({ data: { id: uid("bmatch"), tournamentId: tId, matchNo: 1, status: "FINALIZED" } });
    await prisma.broadcastMatchTeam.create({ data: { broadcastMatchId: match.id, teamId: teamA.id, teamNameSnapshot: "A", totalPoints: 10, kills: 5, placement: 2 } });
    await prisma.broadcastMatchTeam.create({ data: { broadcastMatchId: match.id, teamId: teamB.id, teamNameSnapshot: "B", totalPoints: 10, kills: 8, placement: 1 } });

    const ranking = await calculateOverallRanking(tId);
    // Eşit toplam puan (10=10) -> ikinci kriter wins (ikisi de 0) -> üçüncü kriter kills: B(8) > A(5) -> B önde
    expect(ranking[0].teamName).toBe("B");
    expect(ranking[1].teamName).toBe("A");
  });

  test("tie-break kriter sırası gerçekten fark yaratıyor (kills öncelikli vs placement öncelikli farklı kazanan verir)", async () => {
    const tId = await makeTournament();
    await prisma.broadcastScoreRule.create({ data: { tournamentId: tId, tieBreakersJson: JSON.stringify(["totalPoints", "bestPlacement"]) } });
    const teamA = await prisma.team.create({ data: { id: uid("team"), name: uid("A"), slug: uid("slug") } });
    const teamB = await prisma.team.create({ data: { id: uid("team"), name: uid("B"), slug: uid("slug") } });
    const match = await prisma.broadcastMatch.create({ data: { id: uid("bmatch"), tournamentId: tId, matchNo: 1, status: "FINALIZED" } });
    // A daha iyi placement'a (1) sahip ama daha az kill; B daha kötü placement (2) ama çok daha fazla kill
    await prisma.broadcastMatchTeam.create({ data: { broadcastMatchId: match.id, teamId: teamA.id, teamNameSnapshot: "A", totalPoints: 10, kills: 1, placement: 1 } });
    await prisma.broadcastMatchTeam.create({ data: { broadcastMatchId: match.id, teamId: teamB.id, teamNameSnapshot: "B", totalPoints: 10, kills: 20, placement: 2 } });

    const rankingByPlacement = await calculateOverallRanking(tId);
    expect(rankingByPlacement[0].teamName).toBe("A"); // bestPlacement kriteri kills'ten önce -> A kazanır

    await prisma.broadcastScoreRule.update({ where: { tournamentId: tId }, data: { tieBreakersJson: JSON.stringify(["totalPoints", "totalKills"]) } });
    const rankingByKills = await calculateOverallRanking(tId);
    expect(rankingByKills[0].teamName).toBe("B"); // şimdi kills önce -> B kazanır (AYNI veri, FARKLI kural -> farklı sonuç)
  });
});

test("4WOS yayın motoru Faz A — pause/resume state machine + skor kuralı endpoint'i (HTTP)", async () => {
  const { results, ok } = makeRecorder();

  const gameId = uid("game");
  await prisma.game.create({ data: { id: gameId, name: gameId, slug: gameId } });
  const tId = uid("tournament");
  await prisma.tournament.create({ data: { id: tId, name: tId, slug: tId, gameId, startDate: new Date() } });
  const actor = await prisma.user.create({ data: { id: uid(), username: uid(), email: `${uid()}@test.local`, password: "x", role: "SUPER_ADMIN" } });
  const actorAuth = authHeader(actor);

  const matchRes = await axios.post(`${BASE}/api/broadcast/tournaments/${tId}/matches`, { matchNo: 1 }, actorAuth);
  const matchId = matchRes.data.match.id;

  // 1) PENDING iken pause reddedilir
  try {
    await axios.post(`${BASE}/api/broadcast/matches/${matchId}/pause`, {}, actorAuth);
    ok("PENDING maç duraklatılamaz (reddedilmeli)", false, "istek başarılı oldu");
  } catch (e) {
    ok("PENDING maç duraklatılamaz (reddedilmeli)", e.response?.status === 400, `status=${e.response?.status}`);
  }

  // 2) start -> LIVE, sonra pause -> PAUSED
  await axios.post(`${BASE}/api/broadcast/matches/${matchId}/start`, { force: true }, actorAuth);
  const pauseRes = await axios.post(`${BASE}/api/broadcast/matches/${matchId}/pause`, {}, actorAuth);
  ok("LIVE maç duraklatılabildi", pauseRes.data.match.status === "PAUSED", JSON.stringify(pauseRes.data));

  // 3) PAUSED iken finalize reddedilir
  try {
    await axios.post(`${BASE}/api/broadcast/matches/${matchId}/finalize`, {}, actorAuth);
    ok("PAUSED maç finalize edilemez (reddedilmeli)", false, "istek başarılı oldu");
  } catch (e) {
    ok("PAUSED maç finalize edilemez (reddedilmeli)", e.response?.status === 400, `status=${e.response?.status}`);
  }

  // 4) resume -> LIVE
  const resumeRes = await axios.post(`${BASE}/api/broadcast/matches/${matchId}/resume`, {}, actorAuth);
  ok("PAUSED maç devam ettirilebildi", resumeRes.data.match.status === "LIVE", JSON.stringify(resumeRes.data));

  // 5) LIVE iken resume reddedilir
  try {
    await axios.post(`${BASE}/api/broadcast/matches/${matchId}/resume`, {}, actorAuth);
    ok("LIVE maç resume edilemez (reddedilmeli)", false, "istek başarılı oldu");
  } catch (e) {
    ok("LIVE maç resume edilemez (reddedilmeli)", e.response?.status === 400, `status=${e.response?.status}`);
  }

  // 6) Skor kuralı — geçersiz tie-break kriteri reddedilir
  try {
    await axios.put(`${BASE}/api/broadcast/tournaments/${tId}/score-rule`, { tieBreakers: ["totalPoints", "bilinmeyenKriter"] }, actorAuth);
    ok("Geçersiz tie-break kriteri reddedilir", false, "istek başarılı oldu");
  } catch (e) {
    ok("Geçersiz tie-break kriteri reddedilir", e.response?.status === 400, `status=${e.response?.status}`);
  }

  // 7) Geçerli skor kuralı kaydedilir ve GET ile doğrulanır
  const putRes = await axios.put(`${BASE}/api/broadcast/tournaments/${tId}/score-rule`, {
    killPoint: 2, assistPoint: 1, damagePointsPerHundred: 1,
    placementPoints: { 1: 15, 2: 10 }, tieBreakers: ["totalKills", "totalPoints"],
  }, actorAuth);
  ok("Skor kuralı kaydedildi", putRes.data.scoreRule.killPoint === 2 && putRes.data.scoreRule.tieBreakers[0] === "totalKills", JSON.stringify(putRes.data));

  const getRes = await axios.get(`${BASE}/api/broadcast/tournaments/${tId}/score-rule`, actorAuth);
  ok("Skor kuralı GET ile doğrulandı", getRes.data.scoreRule.placementPoints["1"] === 15, JSON.stringify(getRes.data));

  assertAllPassed(results);
}, 30000);
