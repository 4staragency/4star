// 2026-12-14 — engine.txt Faz 1 (skor doğruluğu): durum makinesi, placement
// kuralları, kaynak/manuel kill ayrımı + çakışma, geri alma, tie-break açıklaması.
const prisma = require("../lib/prisma");
const engine = require("../lib/broadcastScoreEngine");
const matchState = require("../lib/broadcastMatchState");

const uid = (p) => `${p}-${Date.now()}-${Math.random().toString(36).slice(2)}`;

async function makeTournament() {
  const gameId = uid("game");
  await prisma.game.create({ data: { id: gameId, name: gameId, slug: gameId } });
  const tId = uid("tournament");
  await prisma.tournament.create({ data: { id: tId, name: tId, slug: tId, gameId, startDate: new Date() } });
  return tId;
}

async function makeMatch(tournamentId, teamsInput, { matchNo = 1, status = "LIVE" } = {}) {
  const match = await prisma.broadcastMatch.create({ data: { id: uid("bm"), tournamentId, matchNo, status } });
  const teams = [];
  for (const t of teamsInput) {
    const team = t.teamId
      ? await prisma.team.findUnique({ where: { id: t.teamId } })
      : await prisma.team.create({ data: { id: uid("team"), name: t.name || uid("T"), slug: uid("s") } });
    const mt = await prisma.broadcastMatchTeam.create({
      data: { broadcastMatchId: match.id, teamId: team.id, teamNameSnapshot: team.name, kills: t.kills || 0, placement: t.placement ?? null },
    });
    teams.push({ team, mt });
  }
  return { match, teams };
}

afterAll(async () => { await prisma.$disconnect(); });

describe("durum makinesi", () => {
  test("kesinleşmiş maç Bitir/Başlat ile açılamaz (puan iki kez eklenme hatası)", async () => {
    const tId = await makeTournament();
    const { match } = await makeMatch(tId, [{ placement: 1 }], { status: "FINALIZED" });
    await expect(matchState.transition(prisma, match.id, "end")).rejects.toMatchObject({ status: 400, code: "MATCH_ALREADY_FINALIZED" });
    await expect(matchState.transition(prisma, match.id, "start")).rejects.toMatchObject({ status: 400 });
    const after = await prisma.broadcastMatch.findUnique({ where: { id: match.id } });
    expect(after.status).toBe("FINALIZED");
  });

  test("LIVE → ENDED → REVIEW → finalize çalışır; REVIEW'dan kesinleştirilebilir", async () => {
    const tId = await makeTournament();
    const { match } = await makeMatch(tId, [{ placement: 1, kills: 2 }, { placement: 2 }]);
    await matchState.transition(prisma, match.id, "end");
    await matchState.transition(prisma, match.id, "review");
    const res = await engine.finalizeMatch(match.id, "admin-1");
    expect(res.standings).toHaveLength(2);
    const m = await prisma.broadcastMatch.findUnique({ where: { id: match.id } });
    expect(m.status).toBe("FINALIZED");
  });

  test("PENDING maç doğrudan kesinleştirilemez", async () => {
    const tId = await makeTournament();
    const { match } = await makeMatch(tId, [{ placement: 1 }], { status: "PENDING" });
    await expect(engine.finalizeMatch(match.id, "admin-1")).rejects.toMatchObject({ status: 400 });
  });
});

// 2026-12-16 (kullanıcı: "skorlar hiçbir zaman kilitlenmesin, yanlış bir şey düzeltme amacıyla")
describe("kesinleşmiş maçta skor düzeltilir, site toplamları doğru kalır", () => {
  const totals = async (teamId) => prisma.team.findUnique({ where: { id: teamId }, select: { totalPoints: true, totalKills: true, totalWins: true } });

  test("kill / sıra / düzeltme / ceza yazılır; Team toplamlarına yalnız fark gider; geri alma tam düşer", async () => {
    const tId = await makeTournament();
    const { match, teams } = await makeMatch(tId, [{ placement: 1, kills: 2 }, { placement: 2, kills: 1 }]);
    const [A, B] = teams;
    const base = { a: await totals(A.team.id), b: await totals(B.team.id) };
    await matchState.transition(prisma, match.id, "end");
    await engine.finalizeMatch(match.id, "admin-1");
    const afterFin = { a: await totals(A.team.id), b: await totals(B.team.id) };
    expect(afterFin.a.totalWins - base.a.totalWins).toBe(1);

    // yanlış girilmiş: aslında B kazandı, A'nın 1 kill'i fazla
    // sıra değişimini çakışmasız yap: A'yı 2'ye, B'yi 1'e taşı (A önce boşaltılır)
    await prisma.broadcastMatchTeam.update({ where: { id: B.mt.id }, data: { placement: null } });
    await engine.applyPlacement(match.id, A.mt.id, 2, "a");
    await engine.applyPlacement(match.id, B.mt.id, 1, "a");
    await engine.applyManualAdjustment(match.id, A.mt.id, { killsDelta: -1, reason: "fazla kill" });
    await engine.applyManualAdjustment(match.id, B.mt.id, { bonusPointsDelta: -2, reason: "ceza" });

    const m = await prisma.broadcastMatch.findUnique({ where: { id: match.id } });
    expect(m.status).toBe("FINALIZED");
    const standings = await engine.calculateMatchPoints(match.id);
    const sA = standings.find((s) => s.id === A.mt.id);
    const sB = standings.find((s) => s.id === B.mt.id);
    const now = { a: await totals(A.team.id), b: await totals(B.team.id) };
    // Team toplamı = başlangıç + maçın GÜNCEL puanı (iki kez sayılmadı)
    expect(now.a.totalPoints - base.a.totalPoints).toBe(sA.totalPoints);
    expect(now.b.totalPoints - base.b.totalPoints).toBe(sB.totalPoints);
    expect(now.a.totalKills - base.a.totalKills).toBe(sA.kills);
    expect(now.a.totalWins - base.a.totalWins).toBe(0);
    expect(now.b.totalWins - base.b.totalWins).toBe(1);
    const deltas = JSON.parse(m.appliedDeltas);
    expect(deltas.find((d) => d.teamId === B.team.id)).toMatchObject({ pointsDelta: sB.totalPoints, winsDelta: 1 });

    // kesinleştirmeyi geri al → toplamlar tam başlangıca döner
    await engine.rollbackFinalizeMatch(match.id, "admin-1", "test");
    expect(await totals(A.team.id)).toEqual(base.a);
    expect(await totals(B.team.id)).toEqual(base.b);
  });

  test("yalnız kesinleştirme yazılırken (FINALIZING) beklenir", async () => {
    const tId = await makeTournament();
    const { match, teams } = await makeMatch(tId, [{ placement: 1 }], { status: "FINALIZING" });
    await expect(engine.applyKillEvent(match.id, { killerTeamId: teams[0].mt.id })).rejects.toMatchObject({ status: 409, code: "MATCH_FINALIZING" });
  });

  test("kesinleşmemiş maçta resync hiçbir şey yapmaz", async () => {
    const tId = await makeTournament();
    const { match, teams } = await makeMatch(tId, [{}]);
    const before = await totals(teams[0].team.id);
    await engine.applyManualAdjustment(match.id, teams[0].mt.id, { killsDelta: 3, reason: "x" });
    expect(await totals(teams[0].team.id)).toEqual(before);
    expect(await engine.resyncFinalizedTotals(match.id)).toEqual({ synced: false });
  });
});

describe("sıra kuralları", () => {
  test("sıra takım sayısını aşamaz, 25 takımlı lobide 25. sıra geçerli", async () => {
    const tId = await makeTournament();
    const { match, teams } = await makeMatch(tId, Array.from({ length: 25 }, () => ({})));
    await expect(engine.applyPlacement(match.id, teams[0].mt.id, 26, "a")).rejects.toMatchObject({ status: 400, code: "INVALID_PLACEMENT" });
    const st = await engine.applyPlacement(match.id, teams[0].mt.id, 25, "a");
    expect(st.find((s) => s.id === teams[0].mt.id).placement).toBe(25);
  });

  test("aynı sıra iki takıma verilemez", async () => {
    const tId = await makeTournament();
    const { match, teams } = await makeMatch(tId, [{}, {}, {}]);
    await engine.applyPlacement(match.id, teams[0].mt.id, 1, "a");
    await expect(engine.applyPlacement(match.id, teams[1].mt.id, 1, "a")).rejects.toMatchObject({ status: 409, code: "DUPLICATE_PLACEMENT" });
    await expect(engine.applyManualAdjustment(match.id, teams[1].mt.id, { placement: 1, reason: "x" })).rejects.toMatchObject({ code: "DUPLICATE_PLACEMENT" });
  });

  test("iki DQ farklı (en kötü boş) sıraları alır", async () => {
    const tId = await makeTournament();
    const { match, teams } = await makeMatch(tId, [{}, {}, {}, {}]);
    await engine.applyDisqualification(match.id, teams[0].mt.id, { type: "DISQUALIFICATION", reason: "hile" });
    await engine.applyDisqualification(match.id, teams[1].mt.id, { type: "WALKOVER", reason: "gelmedi" });
    const a = await prisma.broadcastMatchTeam.findUnique({ where: { id: teams[0].mt.id } });
    const b = await prisma.broadcastMatchTeam.findUnique({ where: { id: teams[1].mt.id } });
    expect(a.placement).toBe(4);
    expect(b.placement).toBe(3);
  });

  test("eski veride aynı sırayı alan takımlar varsa kesinleştirme reddedilir", async () => {
    const tId = await makeTournament();
    const { match } = await makeMatch(tId, [{ placement: 1 }, { placement: 1 }], { status: "ENDED" });
    await expect(engine.finalizeMatch(match.id, "a")).rejects.toMatchObject({ code: "FINALIZATION_VALIDATION_FAILED" });
    const review = await engine.reviewMatch(match.id);
    expect(review.canFinalize).toBe(false);
    expect(review.checks.duplicates[0].placement).toBe(1);
  });
});

describe("kaynak / manuel kill ayrımı ve çakışma", () => {
  test("manuel düzeltme ayrı tutulur, sonradan kaynak kill gelirse çakışma çıkar ve çözülür", async () => {
    const tId = await makeTournament();
    const { match, teams } = await makeMatch(tId, [{}, {}]);
    const id = teams[0].mt.id;
    await engine.applyKillEvent(match.id, { killerTeamId: id });
    await engine.applyManualAdjustment(match.id, id, { killsDelta: 1, reason: "kaçan kill" });
    let list = await engine.listScoreConflicts(match.id);
    expect(list[0]).toMatchObject({ sourceKills: 1, manualKillDelta: 1, finalKills: 2, isConflict: false });

    await new Promise((r) => setTimeout(r, 10));
    await engine.applyKillEvent(match.id, { killerTeamId: id }); // API sonradan aynı kill'i getirdi
    list = await engine.listScoreConflicts(match.id);
    expect(list[0]).toMatchObject({ sourceKills: 2, manualKillDelta: 1, finalKills: 3, isConflict: true });

    const { after } = await engine.resolveScoreConflict(match.id, id, { choice: "SOURCE", reason: "API doğru" });
    expect(after.kills).toBe(2);
    expect(after.manualKillDelta).toBe(0);
    expect(await engine.listScoreConflicts(match.id)).toHaveLength(0);
  });

  test("MANUAL seçimi düzeltmeyi korur ve çakışmayı kapatır", async () => {
    const tId = await makeTournament();
    const { match, teams } = await makeMatch(tId, [{}]);
    const id = teams[0].mt.id;
    await engine.applyManualAdjustment(match.id, id, { killsDelta: 2, reason: "x" });
    await new Promise((r) => setTimeout(r, 10));
    await engine.applyKillEvent(match.id, { killerTeamId: id });
    expect((await engine.listScoreConflicts(match.id))[0].isConflict).toBe(true);
    await engine.resolveScoreConflict(match.id, id, { choice: "MANUAL", reason: "hakem kararı" });
    const c = (await engine.listScoreConflicts(match.id))[0];
    expect(c.isConflict).toBe(false);
    expect(c.finalKills).toBe(3);
  });

  test("kill sayısı eksiye düşürülemez", async () => {
    const tId = await makeTournament();
    const { match, teams } = await makeMatch(tId, [{ kills: 1 }]);
    await expect(engine.applyManualAdjustment(match.id, teams[0].mt.id, { killsDelta: -2, reason: "x" })).rejects.toMatchObject({ code: "INVALID_KILLS" });
  });
});

describe("geri alma", () => {
  test("ceza geri alınır, ikinci kez geri alınamaz", async () => {
    const tId = await makeTournament();
    // Mevcut kural: sırası verilmiş takıma ceza verilemez → sırasız takım.
    const { match, teams } = await makeMatch(tId, [{ kills: 3 }]);
    await engine.applyDisqualification(match.id, teams[0].mt.id, { type: "PENALTY", penaltyPoints: 2, reason: "geç giriş" });
    const ev = await prisma.broadcastMatchEvent.findFirst({ where: { broadcastMatchId: match.id, eventType: "PENALTY" } });
    const { standings } = await engine.revertScoreEvent(match.id, ev.id, { reason: "itiraz kabul", revertedBy: "a" });
    expect(standings[0].penaltyPoints).toBe(0);
    expect(standings[0].totalPoints).toBe(3);
    await expect(engine.revertScoreEvent(match.id, ev.id, { reason: "tekrar" })).rejects.toMatchObject({ status: 409 });
  });

  test("DQ geri alınınca takım yeniden sırasız ve canlı olur", async () => {
    const tId = await makeTournament();
    const { match, teams } = await makeMatch(tId, [{}, {}]);
    const id = teams[0].mt.id;
    await engine.applyDisqualification(match.id, id, { type: "DISQUALIFICATION", reason: "yanlış takım" });
    const ev = await prisma.broadcastMatchEvent.findFirst({ where: { broadcastMatchId: match.id, eventType: "DISQUALIFICATION" } });
    await engine.revertScoreEvent(match.id, ev.id, { reason: "hata", revertedBy: "a" });
    const t = await prisma.broadcastMatchTeam.findUnique({ where: { id } });
    expect(t.placement).toBeNull();
    expect(t.isEliminated).toBe(false);
    const live = await prisma.broadcastLiveTeamState.findUnique({ where: { broadcastMatchTeamId: id } });
    expect(live.aliveCount).toBeGreaterThan(0);
  });

  test("kill/bonus düzeltmesi geri alınır; manuel pay da sıfırlanır", async () => {
    const tId = await makeTournament();
    const { match, teams } = await makeMatch(tId, [{}]);
    const id = teams[0].mt.id;
    await engine.applyManualAdjustment(match.id, id, { killsDelta: 2, bonusPointsDelta: 5, reason: "x" });
    const ev = await prisma.broadcastMatchEvent.findFirst({ where: { broadcastMatchId: match.id, eventType: "MANUAL_ADJUSTMENT" } });
    const { standings } = await engine.revertScoreEvent(match.id, ev.id, { reason: "yanlış takım", revertedBy: "a" });
    expect(standings[0]).toMatchObject({ kills: 0, manualKillDelta: 0, bonusPoints: 0, totalPoints: 0 });
  });

  test("kesinleşmiş maçta da geri alma yapılır (kilit yok, 2026-12-16)", async () => {
    const tId = await makeTournament();
    const { match, teams } = await makeMatch(tId, [{}, {}]);
    await engine.applyDisqualification(match.id, teams[0].mt.id, { type: "WALKOVER", reason: "x" });
    const ev = await prisma.broadcastMatchEvent.findFirst({ where: { broadcastMatchId: match.id, eventType: "WALKOVER" } });
    await prisma.broadcastMatch.update({ where: { id: match.id }, data: { status: "FINALIZED", appliedDeltas: "[]" } });
    const { standings } = await engine.revertScoreEvent(match.id, ev.id, { reason: "yanlış takım", revertedBy: "a" });
    expect(standings.find((s) => s.id === teams[0].mt.id).isEliminated).toBe(false);
  });
});

describe("beraberlik kuralları", () => {
  test("eşit puanlı takımlara hangi kuralla ayrıldıkları yazılır", async () => {
    const tId = await makeTournament();
    // A: 2. sıra (6) + 0 kill = 6 · B: 3. sıra (5) + 1 kill = 6 → eşit puan, eşit WWCD (0), kill B'de fazla.
    const { match, teams } = await makeMatch(tId, [{ placement: 1, kills: 0 }, { placement: 2, kills: 0 }, { placement: 3, kills: 1 }], { status: "ENDED" });
    await engine.finalizeMatch(match.id, "a");
    const ranking = await engine.calculateOverallRanking(tId);
    const b = ranking.find((r) => r.teamId === teams[2].team.id);
    const a = ranking.find((r) => r.teamId === teams[1].team.id);
    expect(a.totalPoints).toBe(b.totalPoints);
    expect(b.rank).toBeLessThan(a.rank);
    expect(b.tieBreak).toMatchObject({ criterion: "totalKills", label: "Toplam kill", ahead: true });
    expect(a.tieBreak).toMatchObject({ criterion: "totalKills", ahead: false });
  });

  test("yeni kurallar seçilebilir: sıralama puanı önce gelirse sıra değişir", async () => {
    const tId = await makeTournament();
    await prisma.broadcastScoreRule.create({ data: { tournamentId: tId, tieBreakersJson: JSON.stringify(["totalPoints", "placementPoints", "totalKills"]) } });
    const { match, teams } = await makeMatch(tId, [{ placement: 1 }, { placement: 2, kills: 0 }, { placement: 3, kills: 1 }], { status: "ENDED" });
    await engine.finalizeMatch(match.id, "a");
    const ranking = await engine.calculateOverallRanking(tId);
    const a = ranking.find((r) => r.teamId === teams[1].team.id);
    const b = ranking.find((r) => r.teamId === teams[2].team.id);
    expect(a.rank).toBeLessThan(b.rank);
    expect(a.tieBreak.label).toBe("Sıralama puanı");
  });
});
