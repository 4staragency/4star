// Gelişmiş özellikler (2. dosya) — C5 kesinleştirme denetimi, C3 sayaç karşılaştırması, F1 lig.
// 4WOS: takipçi bildirimi (D3) ve paket kapısı (D2) bu üründe yok, testleri çıkarıldı.
const prisma = require("../lib/prisma");
const verify = require("../lib/broadcastVerify");

const uid = `adv2-${Date.now()}`;
let tournament; let match; let followers = []; let teamA; let teamB;

beforeAll(async () => {
  const game = (await prisma.game.findFirst()) || (await prisma.game.create({ data: { name: `G ${uid}`, slug: `g-${uid}` } }));
  tournament = await prisma.tournament.create({ data: { name: `Adv2 ${uid}`, slug: uid, gameId: game.id, startDate: new Date() } });
  match = await prisma.broadcastMatch.create({ data: { tournamentId: tournament.id, matchNo: 1, mapName: "Erangel", status: "ENDED" } });
  teamA = await prisma.broadcastMatchTeam.create({ data: { broadcastMatchId: match.id, teamId: `${uid}-a`, slotNo: 1, teamNameSnapshot: "Alfa", kills: 3, placement: 1 } });
  teamB = await prisma.broadcastMatchTeam.create({ data: { broadcastMatchId: match.id, teamId: `${uid}-b`, slotNo: 2, teamNameSnapshot: "Beta", kills: 1, placement: 1, isEliminated: true } });
  await prisma.broadcastMatchPlayer.create({ data: { broadcastMatchId: match.id, broadcastMatchTeamId: teamA.id, nickname: "a1", kills: 2 } });
  await prisma.broadcastMatchPlayer.create({ data: { broadcastMatchId: match.id, broadcastMatchTeamId: teamB.id, nickname: "b1", kills: 1 } });
});

afterAll(async () => {
  const ids = followers.map((u) => u.id);
  await prisma.broadcastMatchEvent.deleteMany({ where: { broadcastMatchId: match.id } });
  await prisma.broadcastMatchPlayer.deleteMany({ where: { broadcastMatchId: match.id } });
  await prisma.broadcastMatchTeam.deleteMany({ where: { broadcastMatchId: match.id } });
  await prisma.broadcastMatch.deleteMany({ where: { tournamentId: tournament.id } });
  await prisma.tournament.delete({ where: { id: tournament.id } }).catch(() => {});
  await prisma.user.deleteMany({ where: { id: { in: ids } } });
  await prisma.$disconnect();
});

test("C5: kill toplamı, aynı sıra, eksik sıra uyarı; onay bekleyen vuruş engel", async () => {
  let v = await verify.verifyBeforeFinalize(match.id);
  expect(v.ok).toBe(true);
  const codes = v.warnings.map((w) => w.code);
  expect(codes).toEqual(expect.arrayContaining(["KILL_SUM", "PLACE_DUP", "PLACE_GAP"]));
  expect(v.warnings.find((w) => w.code === "KILL_SUM").text).toMatch(/Alfa \(3 \/ 2\)/);

  await prisma.broadcastMatchEvent.create({ data: { broadcastMatchId: match.id, eventType: "KILL_HELD", teamId: teamA.id, createdBy: "ai-vision" } });
  v = await verify.verifyBeforeFinalize(match.id);
  expect(v.ok).toBe(false);
  expect(v.blocking[0].code).toBe("VISION_HELD");
});

test("C3: gözlemci yokken sayaç uyumsuzluğu bildirilmez, motor sayısı doğru", async () => {
  const cc = await verify.counterCheck(match.id);
  expect(cc.active).toBe(false);
  expect(cc.mismatch).toBe(false);
  expect(cc.engine.teams).toBe(1);
  expect(cc.engine.players).toBe(2);
});

test("F1: lig — iki turnuvanın toplamı, misafir takım adla eşlenir, başka org'un ligi reddedilir", async () => {
  const L = require("../lib/broadcastLeague");
  const game = await prisma.game.findFirst();
  const t2 = await prisma.tournament.create({ data: { name: `Adv2b ${uid}`, slug: `${uid}-2`, gameId: game.id, startDate: new Date(Date.now() + 86400000) } });
  const mk = async (tid, rows) => {
    const m = await prisma.broadcastMatch.create({ data: { tournamentId: tid, matchNo: 9, status: "FINALIZED" } });
    for (const [i, r] of rows.entries()) {
      await prisma.broadcastGuestTeam.create({ data: { id: `${uid}-${tid.slice(0, 4)}-${i}`, tournamentId: tid, name: r.name } });
      await prisma.broadcastMatchTeam.create({ data: { broadcastMatchId: m.id, teamId: `${uid}-${tid.slice(0, 4)}-${i}`, guest: true, slotNo: i + 1, teamNameSnapshot: r.name, kills: r.kills, totalPoints: r.pts, placePoints: r.pts - r.kills, killPoints: r.kills, placement: i + 1 } });
    }
    return m;
  };
  const lt = await prisma.tournament.create({ data: { name: `AdvL ${uid}`, slug: `${uid}-l`, gameId: game.id, startDate: new Date() } });
  const m1 = await mk(lt.id, [{ name: "Kartal", pts: 20, kills: 8 }, { name: "Şahin", pts: 12, kills: 4 }]);
  const m2 = await mk(t2.id, [{ name: "şahin ", pts: 25, kills: 9 }, { name: "Kartal", pts: 5, kills: 2 }]);
  try {
    const r = await L.assign(lt.id, { newName: "Kış Ligi" }, { username: "test" });
    await L.assign(t2.id, { circuitId: r.circuitId }, { username: "test" });
    const tb = await L.standings(r.circuitId);
    expect(tb.tournaments).toHaveLength(2);
    expect(tb.ranking[0]).toMatchObject({ teamName: "Şahin", points: 37, tournaments: 2 });
    expect(tb.ranking[1]).toMatchObject({ teamName: "Kartal", points: 25 });
    const rk = await L.standings(r.circuitId, { mode: "rank" });
    expect(rk.ranking.map((x) => x.points)).toEqual([160, 160]);
    const foreign = await prisma.tournamentCircuit.create({ data: { name: "Yabancı", slug: `${uid}-yab`, organizationId: (await prisma.organization.findFirst())?.id || null, createdBy: "t" } });
    if (foreign.organizationId) await expect(L.assign(lt.id, { circuitId: foreign.id })).rejects.toThrow(/başka bir organizasyon/);
    await prisma.tournament.updateMany({ where: { id: { in: [lt.id, t2.id] } }, data: { circuitId: null } });
    await prisma.tournamentCircuit.deleteMany({ where: { id: { in: [r.circuitId, foreign.id] } } });
  } finally {
    for (const m of [m1, m2]) { await prisma.broadcastMatchTeam.deleteMany({ where: { broadcastMatchId: m.id } }); await prisma.broadcastMatch.delete({ where: { id: m.id } }); }
    await prisma.broadcastGuestTeam.deleteMany({ where: { tournamentId: { in: [lt.id, t2.id] } } });
    await prisma.tournament.deleteMany({ where: { id: { in: [lt.id, t2.id] } } });
  }
});
