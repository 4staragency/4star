const prisma = require("../lib/prisma");
const {
  calculateMatchPoints,
  applyKillEvent,
  applyPlacement,
  applyManualAdjustment,
  applyDisqualification,
  finalizeMatch,
  rollbackFinalizeMatch,
  calculateOverallRanking,
} = require("../lib/broadcastScoreEngine");

const uid = (prefix) => `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2)}`;

async function makeTournament() {
  const gameId = uid("game");
  await prisma.game.create({ data: { id: gameId, name: gameId, slug: gameId } });
  const tId = uid("tournament");
  await prisma.tournament.create({ data: { id: tId, name: tId, slug: tId, gameId, startDate: new Date() } });
  return tId;
}

async function makeMatchWithTeams(tournamentId, teamsInput, { matchNo = 1, status = "PENDING" } = {}) {
  const match = await prisma.broadcastMatch.create({
    data: { id: uid("bmatch"), tournamentId, matchNo, status },
  });

  const teams = [];
  for (const t of teamsInput) {
    const team = await prisma.team.create({ data: { id: uid("team"), name: t.name, slug: uid("slug") } });
    const matchTeam = await prisma.broadcastMatchTeam.create({
      data: {
        broadcastMatchId: match.id,
        teamId: team.id,
        teamNameSnapshot: t.name,
        kills: t.kills || 0,
        placement: t.placement ?? null,
      },
    });
    teams.push({ team, matchTeam });
  }

  return { match, teams };
}

afterAll(async () => { await prisma.$disconnect(); });

describe("broadcastScoreEngine — calculateMatchPoints", () => {
  test("varsayılan puan tablosuyla placement + kill puanını doğru hesaplar", async () => {
    const tId = await makeTournament();
    const { match, teams } = await makeMatchWithTeams(tId, [
      { name: uid("t"), placement: 1, kills: 3 },
      { name: uid("t"), placement: 2, kills: 1 },
    ]);

    const standings = await calculateMatchPoints(match.id);
    const first = standings.find((s) => s.teamId === teams[0].team.id);
    expect(first.totalPoints).toBe(10 + 3); // yer 1 (10) + 3 kill*1
    expect(first.rank).toBe(1);
  });
});

describe("broadcastScoreEngine — canlı olaylar", () => {
  test("applyKillEvent: takım ve oyuncu kill sayısını artırır, kurbanı ELIMINATED yapar", async () => {
    const tId = await makeTournament();
    const { match, teams } = await makeMatchWithTeams(tId, [
      { name: uid("t"), kills: 0 },
      { name: uid("t"), kills: 0 },
    ]);
    const killerPlayer = await prisma.broadcastMatchPlayer.create({
      data: { broadcastMatchId: match.id, broadcastMatchTeamId: teams[0].matchTeam.id, nickname: "Killer" },
    });
    const victimPlayer = await prisma.broadcastMatchPlayer.create({
      data: { broadcastMatchId: match.id, broadcastMatchTeamId: teams[1].matchTeam.id, nickname: "Victim" },
    });

    await applyKillEvent(match.id, {
      killerTeamId: teams[0].matchTeam.id,
      killerPlayerId: killerPlayer.id,
      victimTeamId: teams[1].matchTeam.id,
      victimPlayerId: victimPlayer.id,
      createdBy: "admin-1",
    });

    const updatedTeam = await prisma.broadcastMatchTeam.findUnique({ where: { id: teams[0].matchTeam.id } });
    expect(updatedTeam.kills).toBe(1);
    expect(updatedTeam.totalPoints).toBe(1); // killPoint default 1

    const updatedVictim = await prisma.broadcastMatchPlayer.findUnique({ where: { id: victimPlayer.id } });
    expect(updatedVictim.aliveStatus).toBe("ELIMINATED");

    const events = await prisma.broadcastMatchEvent.findMany({ where: { broadcastMatchId: match.id } });
    expect(events).toHaveLength(1);
    expect(events[0].eventType).toBe("KILL");
  });

  test("applyPlacement: takımı elenmiş işaretler ve puanı yeniden hesaplar", async () => {
    const tId = await makeTournament();
    // 2026-12-14: sıra en fazla takım sayısı olabilir → 3. sıra için maçta 3 takım var.
    const { match, teams } = await makeMatchWithTeams(tId, [{ name: uid("t"), kills: 2 }, { name: uid("t") }, { name: uid("t") }]);

    const standings = await applyPlacement(match.id, teams[0].matchTeam.id, 3, "admin-1");
    const placed = standings.find((s) => s.id === teams[0].matchTeam.id);
    expect(placed.placement).toBe(3);
    expect(placed.totalPoints).toBe(5 + 2); // yer 3 (5) + 2 kill

    const updated = await prisma.broadcastMatchTeam.findUnique({ where: { id: teams[0].matchTeam.id } });
    expect(updated.isEliminated).toBe(true);
  });

  test("applyPlacement: geçersiz placement (0 veya >16) reddedilir", async () => {
    const tId = await makeTournament();
    const { match, teams } = await makeMatchWithTeams(tId, [{ name: uid("t") }]);
    await expect(applyPlacement(match.id, teams[0].matchTeam.id, 0, "admin-1")).rejects.toMatchObject({ status: 400 });
    await expect(applyPlacement(match.id, teams[0].matchTeam.id, 17, "admin-1")).rejects.toMatchObject({ status: 400 });
  });

  test("applyManualAdjustment: sebep zorunlu", async () => {
    const tId = await makeTournament();
    const { match, teams } = await makeMatchWithTeams(tId, [{ name: uid("t") }]);
    await expect(
      applyManualAdjustment(match.id, teams[0].matchTeam.id, { killsDelta: 1, reason: "", createdBy: "admin-1" })
    ).rejects.toMatchObject({ status: 400 });

    const standings = await applyManualAdjustment(match.id, teams[0].matchTeam.id, {
      killsDelta: 2,
      reason: "Gözden kaçan kill eklendi",
      createdBy: "admin-1",
    });
    expect(standings[0].kills).toBe(2);
  });
});

describe("broadcastScoreEngine — finalize", () => {
  test("başarılı finalize: Team.totalPoints/Kills/Wins artar, appliedDeltas kaydedilir", async () => {
    const tId = await makeTournament();
    const { match, teams } = await makeMatchWithTeams(tId, [
      { name: uid("t"), placement: 1, kills: 3 },
      { name: uid("t"), placement: 2, kills: 1 },
    ], { status: "ENDED" });

    const result = await finalizeMatch(match.id, "admin-1");
    expect(result.appliedDeltas).toHaveLength(2);

    const t1 = await prisma.team.findUnique({ where: { id: teams[0].team.id } });
    expect(t1.totalPoints).toBe(13);
    expect(t1.totalKills).toBe(3);
    expect(t1.totalWins).toBe(1);

    const row = await prisma.broadcastMatch.findUnique({ where: { id: match.id } });
    expect(row.status).toBe("FINALIZED");
    expect(row.finalizedBy).toBe("admin-1");
  });

  test("zaten FINALIZED olan maç tekrar finalize edilemez", async () => {
    const tId = await makeTournament();
    const { match } = await makeMatchWithTeams(tId, [{ name: uid("t"), placement: 1 }], { status: "ENDED" });
    await finalizeMatch(match.id, "admin-1");
    await expect(finalizeMatch(match.id, "admin-2")).rejects.toMatchObject({ status: 400 });
  });

  test("eşzamanlı iki finalize çağrısından sadece biri başarılı olur (çift puan oluşmaz)", async () => {
    const tId = await makeTournament();
    const { match, teams } = await makeMatchWithTeams(tId, [{ name: uid("t"), placement: 1, kills: 2 }], { status: "ENDED" });

    const results = await Promise.allSettled([
      finalizeMatch(match.id, "admin-1"),
      finalizeMatch(match.id, "admin-2"),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);

    const t1 = await prisma.team.findUnique({ where: { id: teams[0].team.id } });
    expect(t1.totalPoints).toBe(12); // 10 + 2, sadece bir kez
  });

  test("takımı olmayan maç finalize edilemez", async () => {
    const tId = await makeTournament();
    const match = await prisma.broadcastMatch.create({ data: { id: uid("bmatch"), tournamentId: tId, matchNo: 1 } });
    await expect(finalizeMatch(match.id, "admin-1")).rejects.toMatchObject({ status: 400 });
  });

  test("Denetim: bir takım hiç yerleştirilmeden/elenmeden finalize edilemez", async () => {
    const tId = await makeTournament();
    const { match, teams } = await makeMatchWithTeams(tId, [
      { name: uid("t"), placement: 1, kills: 2 },
      { name: uid("t") }, // placement hiç set edilmedi — hâlâ "alive" sayılır
    ], { status: "ENDED" });

    await expect(finalizeMatch(match.id, "admin-1")).rejects.toMatchObject({ status: 400 });
    // maç durumu FINALIZING'e sıkışıp kalmamalı — claim hiç yapılmadan reddedilmeli
    const row = await prisma.broadcastMatch.findUnique({ where: { id: match.id } });
    expect(row.status).toBe("ENDED");

    // yerleştirilince finalize artık başarılı olmalı
    await prisma.broadcastMatchTeam.update({ where: { id: teams[1].matchTeam.id }, data: { placement: 2 } });
    const result = await finalizeMatch(match.id, "admin-1");
    expect(result.appliedDeltas).toHaveLength(2);
  });

  test("Denetim: hata mesajı hangi takımların eksik olduğunu isimle listeler", async () => {
    const tId = await makeTournament();
    const { match } = await makeMatchWithTeams(tId, [
      { name: "Takım Hazır", placement: 1 },
      { name: "Takım Eksik", },
    ], { status: "ENDED" });

    await expect(finalizeMatch(match.id, "admin-1")).rejects.toMatchObject({
      status: 400,
      message: expect.stringContaining("Takım Eksik"),
    });
  });
});

describe("broadcastScoreEngine — rollback", () => {
  test("başarılı rollback: Team puanları tam olarak finalize-öncesi değerine döner", async () => {
    const tId = await makeTournament();
    const { match, teams } = await makeMatchWithTeams(tId, [{ name: uid("t"), placement: 1, kills: 5 }], { status: "ENDED" });
    await finalizeMatch(match.id, "admin-1");

    const { reversedDeltas } = await rollbackFinalizeMatch(match.id, "admin-2", "Yanlış yer bilgisi girildi");
    expect(reversedDeltas).toHaveLength(1);

    const t1 = await prisma.team.findUnique({ where: { id: teams[0].team.id } });
    expect(t1.totalPoints).toBe(0);
    expect(t1.totalKills).toBe(0);
    expect(t1.totalWins).toBe(0);

    const row = await prisma.broadcastMatch.findUnique({ where: { id: match.id } });
    expect(row.status).toBe("ROLLED_BACK");
    expect(row.rollbackReason).toBe("Yanlış yer bilgisi girildi");
  });

  test("sebep verilmeden rollback reddedilir", async () => {
    const tId = await makeTournament();
    const { match } = await makeMatchWithTeams(tId, [{ name: uid("t"), placement: 1 }], { status: "ENDED" });
    await finalizeMatch(match.id, "admin-1");
    await expect(rollbackFinalizeMatch(match.id, "admin-2", "")).rejects.toMatchObject({ status: 400 });
  });

  test("henüz finalize edilmemiş bir maç geri alınamaz", async () => {
    const tId = await makeTournament();
    const { match } = await makeMatchWithTeams(tId, [{ name: uid("t"), placement: 1 }]);
    await expect(rollbackFinalizeMatch(match.id, "admin-1", "test")).rejects.toMatchObject({ status: 400 });
  });

  test("rollback sonrası maç tekrar finalize edilebilir", async () => {
    const tId = await makeTournament();
    const { match, teams } = await makeMatchWithTeams(tId, [{ name: uid("t"), placement: 1, kills: 2 }], { status: "ENDED" });
    await finalizeMatch(match.id, "admin-1");
    await rollbackFinalizeMatch(match.id, "admin-2", "düzeltme");
    const second = await finalizeMatch(match.id, "admin-3");
    expect(second.appliedDeltas).toHaveLength(1);

    const t1 = await prisma.team.findUnique({ where: { id: teams[0].team.id } });
    expect(t1.totalPoints).toBe(12);
  });
});

describe("broadcastScoreEngine — Denetim madde-1: idempotency", () => {
  test("aynı idempotencyKey ile iki kez applyKillEvent çağrılırsa kill sadece bir kez sayılır", async () => {
    const tId = await makeTournament();
    const { match, teams } = await makeMatchWithTeams(tId, [{ name: uid("t"), kills: 0 }]);
    const key = uid("idem");

    await applyKillEvent(match.id, { killerTeamId: teams[0].matchTeam.id, createdBy: "admin-1", idempotencyKey: key });
    await applyKillEvent(match.id, { killerTeamId: teams[0].matchTeam.id, createdBy: "admin-1", idempotencyKey: key });

    const updated = await prisma.broadcastMatchTeam.findUnique({ where: { id: teams[0].matchTeam.id } });
    expect(updated.kills).toBe(1);
    const events = await prisma.broadcastMatchEvent.findMany({ where: { broadcastMatchId: match.id } });
    expect(events).toHaveLength(1);
  });

  test("idempotencyKey verilmezse eski davranış korunur (her çağrı uygulanır)", async () => {
    const tId = await makeTournament();
    const { match, teams } = await makeMatchWithTeams(tId, [{ name: uid("t"), kills: 0 }]);
    await applyKillEvent(match.id, { killerTeamId: teams[0].matchTeam.id, createdBy: "admin-1" });
    await applyKillEvent(match.id, { killerTeamId: teams[0].matchTeam.id, createdBy: "admin-1" });
    const updated = await prisma.broadcastMatchTeam.findUnique({ where: { id: teams[0].matchTeam.id } });
    expect(updated.kills).toBe(2);
  });
});

describe("broadcastScoreEngine — Denetim madde-2: live team state senkronu", () => {
  test("applyPlacement sonrası BroadcastLiveTeamState de aliveCount=0/eliminated olur", async () => {
    const tId = await makeTournament();
    // 2026-12-14: 5. sıra için maçta en az 5 takım olmalı.
    const { match, teams } = await makeMatchWithTeams(tId, Array.from({ length: 5 }, () => ({ name: uid("t") })));
    await prisma.broadcastLiveTeamState.create({ data: { broadcastMatchTeamId: teams[0].matchTeam.id, aliveCount: 3, knockedCount: 1, eliminatedCount: 0 } });

    await applyPlacement(match.id, teams[0].matchTeam.id, 5, "admin-1");

    const live = await prisma.broadcastLiveTeamState.findUnique({ where: { broadcastMatchTeamId: teams[0].matchTeam.id } });
    expect(live.aliveCount).toBe(0);
    expect(live.knockedCount).toBe(0);
    expect(live.eliminatedCount).toBe(4); // önceki 3+1 toplamı eliminated'a taşındı
    expect(live.lastEvent).toBe("ELIMINATED");
  });
});

describe("broadcastScoreEngine — Denetim madde-15: DQ/WO/Penalty", () => {
  test("PENALTY: penaltyPoints totalPoints'ten düşer, takım elenmez", async () => {
    const tId = await makeTournament();
    const { match, teams } = await makeMatchWithTeams(tId, [{ name: uid("t"), kills: 2 }]);

    const standings = await applyDisqualification(match.id, teams[0].matchTeam.id, { type: "PENALTY", penaltyPoints: 5, reason: "Kural ihlali", createdBy: "admin-1" });
    expect(standings[0].totalPoints).toBe(0); // placement yok -> placePoints 0; 0 + 2 kill - 5 ceza -> 0'da taban
    const updated = await prisma.broadcastMatchTeam.findUnique({ where: { id: teams[0].matchTeam.id } });
    expect(updated.isEliminated).toBe(false);
    expect(updated.placement).toBeNull();
  });

  test("totalPoints negatif olamaz (penalty toplam puanı aşarsa 0'da durur)", async () => {
    const tId = await makeTournament();
    const { match, teams } = await makeMatchWithTeams(tId, [{ name: uid("t"), kills: 0 }]);
    const standings = await applyDisqualification(match.id, teams[0].matchTeam.id, { type: "PENALTY", penaltyPoints: 999, reason: "ağır ihlal", createdBy: "admin-1" });
    expect(standings[0].totalPoints).toBe(0);
  });

  test("Denetim: zaten yerleştirilmiş takıma tekrar DQ/WO/Penalty uygulanamaz", async () => {
    const tId = await makeTournament();
    const { match, teams } = await makeMatchWithTeams(tId, [{ name: uid("t"), placement: 1, kills: 2 }]);

    await expect(
      applyDisqualification(match.id, teams[0].matchTeam.id, { type: "PENALTY", penaltyPoints: 5, reason: "geç fark edildi", createdBy: "admin-1" })
    ).rejects.toMatchObject({ status: 400, message: expect.stringContaining("1. sıraya yerleştirilmiş") });

    await expect(
      applyDisqualification(match.id, teams[0].matchTeam.id, { type: "WALKOVER", reason: "test", createdBy: "admin-1" })
    ).rejects.toMatchObject({ status: 400 });

    // placement değişmemiş olmalı — guard sessizce üzerine yazmadı
    const updated = await prisma.broadcastMatchTeam.findUnique({ where: { id: teams[0].matchTeam.id } });
    expect(updated.placement).toBe(1);
  });

  test("Denetim: idempotencyKey ile aynı isteğin tekrarı guard'a takılmaz", async () => {
    const tId = await makeTournament();
    const { match, teams } = await makeMatchWithTeams(tId, [{ name: uid("t") }]);
    const key = uid("idem");

    await applyDisqualification(match.id, teams[0].matchTeam.id, { type: "WALKOVER", reason: "test", createdBy: "admin-1", idempotencyKey: key });
    // aynı istek tekrar (ağ retry) — takım artık yerleştirilmiş olsa da idempotency
    // kontrolü guard'dan ÖNCE çalıştığı için reddedilmemeli
    await expect(
      applyDisqualification(match.id, teams[0].matchTeam.id, { type: "WALKOVER", reason: "test", createdBy: "admin-1", idempotencyKey: key })
    ).resolves.toBeDefined();

    const events = await prisma.broadcastMatchEvent.findMany({ where: { broadcastMatchId: match.id } });
    expect(events).toHaveLength(1);
  });

  test("WALKOVER: takımı eler, placement verilmemişse en sona sabitler", async () => {
    const tId = await makeTournament();
    const { match, teams } = await makeMatchWithTeams(tId, [{ name: uid("t1") }, { name: uid("t2") }]);
    await applyDisqualification(match.id, teams[0].matchTeam.id, { type: "WALKOVER", reason: "Maça çıkmadı", createdBy: "admin-1" });
    const updated = await prisma.broadcastMatchTeam.findUnique({ where: { id: teams[0].matchTeam.id } });
    expect(updated.isEliminated).toBe(true);
    expect(updated.placement).toBe(2); // maçtaki takım sayısı = en kötü yer
  });

  test("reason zorunlu", async () => {
    const tId = await makeTournament();
    const { match, teams } = await makeMatchWithTeams(tId, [{ name: uid("t") }]);
    await expect(applyDisqualification(match.id, teams[0].matchTeam.id, { type: "DISQUALIFICATION", reason: "", createdBy: "admin-1" })).rejects.toMatchObject({ status: 400 });
  });

  test("PENALTY için pozitif penaltyPoints zorunlu", async () => {
    const tId = await makeTournament();
    const { match, teams } = await makeMatchWithTeams(tId, [{ name: uid("t") }]);
    await expect(applyDisqualification(match.id, teams[0].matchTeam.id, { type: "PENALTY", penaltyPoints: 0, reason: "x", createdBy: "admin-1" })).rejects.toMatchObject({ status: 400 });
  });
});

describe("broadcastScoreEngine — Denetim madde-19: groupId bazlı overall ranking", () => {
  test("groupId verilirse sadece o gruptaki finalize maçlar toplanır", async () => {
    const tId = await makeTournament();
    const teamName = uid("t");

    const mA = await prisma.broadcastMatch.create({ data: { id: uid("bmatch"), tournamentId: tId, matchNo: 1, groupId: "A", status: "ENDED" } });
    const teamRow = await prisma.team.create({ data: { id: uid("team"), name: teamName, slug: uid("slug") } });
    await prisma.broadcastMatchTeam.create({ data: { broadcastMatchId: mA.id, teamId: teamRow.id, teamNameSnapshot: teamName, placement: 1, kills: 2 } });
    await finalizeMatch(mA.id, "admin-1");

    const mB = await prisma.broadcastMatch.create({ data: { id: uid("bmatch"), tournamentId: tId, matchNo: 2, groupId: "B", status: "ENDED" } });
    await prisma.broadcastMatchTeam.create({ data: { broadcastMatchId: mB.id, teamId: teamRow.id, teamNameSnapshot: teamName, placement: 1, kills: 9 } });
    await finalizeMatch(mB.id, "admin-1");

    const rankingA = await calculateOverallRanking(tId, "A");
    expect(rankingA).toHaveLength(1);
    expect(rankingA[0].matchesPlayed).toBe(1);
    expect(rankingA[0].kills).toBe(2);

    const rankingAll = await calculateOverallRanking(tId, null);
    expect(rankingAll[0].matchesPlayed).toBe(2);
  });
});

describe("broadcastScoreEngine — calculateOverallRanking", () => {
  test("birden fazla finalize edilmiş maçın puanlarını turnuva bazında toplar", async () => {
    const tId = await makeTournament();
    const teamName = uid("t");

    const m1 = await makeMatchWithTeams(tId, [{ name: teamName, placement: 1, kills: 2 }], { matchNo: 1, status: "ENDED" });
    await finalizeMatch(m1.match.id, "admin-1");

    // Aynı takım ikinci maçta farklı bir yer alıyor — aynı Team.id'yi kullanmak
    // için ikinci maçın takımını elle aynı team'e bağlıyoruz.
    const m2match = await prisma.broadcastMatch.create({ data: { id: uid("bmatch"), tournamentId: tId, matchNo: 2, status: "ENDED" } });
    const m2team = await prisma.broadcastMatchTeam.create({
      data: {
        broadcastMatchId: m2match.id,
        teamId: m1.teams[0].team.id,
        teamNameSnapshot: teamName,
        // 2026-12-14: tek takımlı maçta sıra en fazla 1 olabilir (sıra ≤ takım sayısı).
        placement: 1,
        kills: 1,
      },
    });
    await finalizeMatch(m2match.id, "admin-1");

    const ranking = await calculateOverallRanking(tId);
    expect(ranking).toHaveLength(1);
    expect(ranking[0].matchesPlayed).toBe(2);
    expect(ranking[0].totalPoints).toBe(12 + 11); // (10+2) + (10+1)
    expect(ranking[0].wins).toBe(2);
    expect(ranking[0].bestPlacement).toBe(1);
  });
});
