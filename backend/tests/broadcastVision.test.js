// 2026-12-15 — Yapay zekâ gözlemci (lib/broadcastVision.js): okunan vuruş puana
// işlenir + tekrar okunan aynı ölüm ikinci kez sayılmaz, reddedilen geri alınır,
// sayaç/izlenen oyuncu canlı duruma yazılır, "Maç sona erdi" → son ayakta kalan 1.
const prisma = require("../lib/prisma");
const vision = require("../lib/broadcastVision");

const uid = (p) => `${p}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
const user = { id: "vision-test-user", username: "gozlemci" };

async function setup({ status = "LIVE", teamCount = 3 } = {}) {
  const gameId = uid("game");
  await prisma.game.create({ data: { id: gameId, name: gameId, slug: gameId } });
  const tId = uid("tournament");
  await prisma.tournament.create({ data: { id: tId, name: tId, slug: tId, gameId, startDate: new Date() } });
  const match = await prisma.broadcastMatch.create({ data: { id: uid("bm"), tournamentId: tId, matchNo: 1, status } });
  const teams = [];
  for (let i = 0; i < teamCount; i++) {
    const team = await prisma.team.create({ data: { id: uid("team"), name: uid("T"), slug: uid("s") } });
    const mt = await prisma.broadcastMatchTeam.create({ data: { broadcastMatchId: match.id, teamId: team.id, teamNameSnapshot: team.name, slotNo: i + 1 } });
    const players = []
    for (let j = 0; j < 2; j++) {
      players.push(await prisma.broadcastMatchPlayer.create({ data: { broadcastMatchId: match.id, broadcastMatchTeamId: mt.id, nickname: `P${i + 1}${j}` } }));
    }
    teams.push({ mt, players });
  }
  return { match, teams };
}

afterAll(async () => { await prisma.$disconnect(); });

describe("vuruş", () => {
  test("okunan vuruş puana işlenir, aynı ölüm ikinci kez sayılmaz", async () => {
    const { match, teams } = await setup();
    const [a, b] = teams;
    const body = { killerTeamId: a.mt.id, killerPlayerId: a.players[0].id, victimTeamId: b.mt.id, victimPlayerId: b.players[0].id, killerName: "P10", victimName: "P20", confidence: 0.95 };
    const r1 = await vision.recordKill(match.id, body, { io: null, user });
    expect(r1.duplicate).toBe(false);
    const r2 = await vision.recordKill(match.id, body, { io: null, user });
    expect(r2.duplicate).toBe(true);
    const t = await prisma.broadcastMatchTeam.findUnique({ where: { id: a.mt.id } });
    expect(t.kills).toBe(1);
    const v = await prisma.broadcastMatchPlayer.findUnique({ where: { id: b.players[0].id } });
    expect(v.aliveStatus).toBe("ELIMINATED");
    const list = await vision.listKills(match.id);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ review: "PENDING", killerName: "P10", victimName: "P20" });
  });

  test("vuruş satırı OBS'e TEK kez ve puanlamadan önce gider", async () => {
    const { match, teams } = await setup();
    const [a, b] = teams;
    const events = [];
    const io = { of: () => ({ to: () => ({ emit: (name, p) => events.push({ name, p }) }) }) };
    const body = { killerTeamId: a.mt.id, killerPlayerId: a.players[0].id, victimTeamId: b.mt.id, victimPlayerId: b.players[0].id, killerName: "P10", victimName: "P20", confidence: 1 };
    await vision.recordKill(match.id, body, { io, user });
    await vision.recordKill(match.id, body, { io, user });
    const kf = events.filter((e) => e.name === "killfeed:add");
    expect(kf).toHaveLength(1);
    expect(kf[0].p).toMatchObject({ source: "AI_VISION", killerPlayerId: a.players[0].id, victimPlayerId: b.players[0].id });
    const names = events.map((e) => e.name);
    expect(names.indexOf("killfeed:add")).toBeLessThan(names.indexOf("leaderboard:update"));
  });

  test("bayıltma (KNOCK) puana yazılmaz, yalnız yayın satırı gider; sonra bitirme (FINISH) sayılır", async () => {
    const { match, teams } = await setup();
    const [a, b] = teams;
    const events = [];
    const io = { of: () => ({ to: () => ({ emit: (name, p) => events.push({ name, p }) }) }) };
    const icon = "data:image/png;base64,iVBORw0KGgo=";
    const base = { killerTeamId: a.mt.id, killerPlayerId: a.players[0].id, victimTeamId: b.mt.id, victimPlayerId: b.players[0].id, killerName: "P10", victimName: "P20", confidence: 1 };
    const k1 = await vision.recordKill(match.id, { ...base, kind: "KNOCK", icon }, { io, user });
    expect(k1).toMatchObject({ knock: true, duplicate: false });
    const k2 = await vision.recordKill(match.id, { ...base, kind: "KNOCK", icon }, { io, user });
    expect(k2.duplicate).toBe(true);
    let t = await prisma.broadcastMatchTeam.findUnique({ where: { id: a.mt.id } });
    expect(t.kills).toBe(0);
    let v = await prisma.broadcastMatchPlayer.findUnique({ where: { id: b.players[0].id } });
    expect(v.aliveStatus).not.toBe("ELIMINATED");
    expect(await vision.listKills(match.id)).toHaveLength(0);
    const kf = events.filter((e) => e.name === "killfeed:add");
    expect(kf).toHaveLength(1);
    expect(kf[0].p).toMatchObject({ kind: "KNOCK", icon });

    const f = await vision.recordKill(match.id, { ...base, kind: "FINISH", icon: "javascript:alert(1)" }, { io, user });
    expect(f.duplicate).toBe(false);
    t = await prisma.broadcastMatchTeam.findUnique({ where: { id: a.mt.id } });
    expect(t.kills).toBe(1);
    v = await prisma.broadcastMatchPlayer.findUnique({ where: { id: b.players[0].id } });
    expect(v.aliveStatus).toBe("ELIMINATED");
    const last = events.filter((e) => e.name === "killfeed:add").pop();
    expect(last.p).toMatchObject({ kind: "FINISH", icon: null }); // geçersiz simge verisi yayına gitmez
    const list = await vision.listKills(match.id);
    expect(list).toHaveLength(1);
  });

  test("oyuncu kimliği olmadan (yalnız ad) de çalışır; ada göre tekilleşir", async () => {
    const { match, teams } = await setup();
    const [a, b] = teams;
    const body = { killerTeamId: a.mt.id, victimTeamId: b.mt.id, killerName: "Oyundaki Ad", victimName: "Kurban 7" };
    expect((await vision.recordKill(match.id, body, { io: null, user })).duplicate).toBe(false);
    expect((await vision.recordKill(match.id, { ...body, victimName: "KURBAN-7" }, { io: null, user })).duplicate).toBe(true);
  });

  test("başka maçın takımı ve takım arkadaşı vuruşu reddedilir", async () => {
    const { match, teams } = await setup();
    const other = await setup();
    await expect(vision.recordKill(match.id, { killerTeamId: other.teams[0].mt.id, victimName: "x y" }, { io: null, user })).rejects.toMatchObject({ status: 400 });
    await expect(vision.recordKill(match.id, { killerTeamId: teams[0].mt.id, victimTeamId: teams[0].mt.id, victimName: "abc" }, { io: null, user })).rejects.toMatchObject({ status: 400 });
    await expect(vision.recordKill(match.id, { killerTeamId: teams[0].mt.id, victimPlayerId: other.teams[1].players[0].id }, { io: null, user })).rejects.toMatchObject({ status: 400 });
  });

  test("kesinleşmiş maça vuruş yazılmaz", async () => {
    const { match, teams } = await setup({ status: "FINALIZED" });
    await expect(vision.recordKill(match.id, { killerTeamId: teams[0].mt.id, victimTeamId: teams[1].mt.id, victimName: "abc" }, { io: null, user })).rejects.toMatchObject({ code: "MATCH_ALREADY_FINALIZED" });
  });

  test("onay işaretlenir; red kill'i düşürür, vurulanı hayata döndürür, iki kez reddedilmez", async () => {
    const { match, teams } = await setup();
    const [a, b] = teams;
    const k1 = await vision.recordKill(match.id, { killerTeamId: a.mt.id, killerPlayerId: a.players[0].id, victimTeamId: b.mt.id, victimPlayerId: b.players[0].id }, { io: null, user });
    const k2 = await vision.recordKill(match.id, { killerTeamId: a.mt.id, killerPlayerId: a.players[0].id, victimTeamId: b.mt.id, victimPlayerId: b.players[1].id }, { io: null, user });
    await vision.approveKill(match.id, k1.eventId, user);
    await vision.rejectKill(match.id, k2.eventId, user, "yanlış okudu", { io: null });
    await expect(vision.rejectKill(match.id, k2.eventId, user, "x", { io: null })).rejects.toMatchObject({ status: 409 });
    await expect(vision.approveKill(match.id, k2.eventId, user)).rejects.toMatchObject({ status: 409 });
    const t = await prisma.broadcastMatchTeam.findUnique({ where: { id: a.mt.id } });
    expect(t.kills).toBe(1);
    const killer = await prisma.broadcastMatchPlayer.findUnique({ where: { id: a.players[0].id } });
    expect(killer.kills).toBe(1);
    const revived = await prisma.broadcastMatchPlayer.findUnique({ where: { id: b.players[1].id } });
    expect(revived.aliveStatus).toBe("ALIVE");
    const list = await vision.listKills(match.id);
    const byId = Object.fromEntries(list.map((k) => [k.id, k]));
    expect(byId[k1.eventId].review).toBe("APPROVED");
    expect(byId[k2.eventId]).toMatchObject({ review: "REJECTED", revertReason: "yanlış okudu" });
  });
});

describe("sayaçlar ve izlenen oyuncu", () => {
  test("yalnız değişen alan yazılır; izlenen oyuncu takımı da seçer", async () => {
    const { match, teams } = await setup();
    const r1 = await vision.recordState(match.id, { remainingPlayers: 41, remainingTeams: 12, spectatedPlayerId: teams[1].players[1].id }, { io: null, user });
    expect(r1.changed.sort()).toEqual(["remainingPlayers", "remainingTeams", "selectedPlayerId", "selectedTeamId"].sort());
    const ls = await prisma.broadcastLiveMatchState.findUnique({ where: { broadcastMatchId: match.id } });
    expect(ls).toMatchObject({ remainingPlayers: 41, remainingTeams: 12, selectedPlayerId: teams[1].players[1].id, selectedTeamId: teams[1].mt.id });
    const r2 = await vision.recordState(match.id, { remainingPlayers: 41, remainingTeams: 12 }, { io: null, user });
    expect(r2.changed).toEqual([]);
    expect(vision.readerStatus(match.id).active).toBe(true);
  });

  test("aralık dışı sayı ve başka maçın oyuncusu kabul edilmez", async () => {
    const { match } = await setup();
    const other = await setup();
    const r = await vision.recordState(match.id, { remainingPlayers: 5000, remainingTeams: -1 }, { io: null, user });
    expect(r.changed).toEqual([]);
    await expect(vision.recordState(match.id, { spectatedPlayerId: other.teams[0].players[0].id }, { io: null, user })).rejects.toMatchObject({ status: 400 });
  });
});

describe("maç sona erdi", () => {
  test("son ayakta kalan takım 1. olur, WWCD yayına alınır, ikinci okuma bir şey yapmaz", async () => {
    const { match, teams } = await setup();
    const [a, b, c] = teams;
    for (const t of [b, c]) for (const p of t.players) await prisma.broadcastMatchPlayer.update({ where: { id: p.id }, data: { aliveStatus: "ELIMINATED" } });
    const r = await vision.matchFinished(match.id, { autoScene: true }, { io: null, user });
    expect(r).toMatchObject({ winnerTeamId: a.mt.id, method: "LAST_STANDING", sceneTaken: true });
    const win = await prisma.broadcastMatchTeam.findUnique({ where: { id: a.mt.id } });
    expect(win.placement).toBe(1);
    const ls = await prisma.broadcastLiveMatchState.findUnique({ where: { broadcastMatchId: match.id } });
    expect(ls.activeScene).toBe("wwcd");
    const again = await vision.matchFinished(match.id, { autoScene: true }, { io: null, user });
    expect(again.alreadyHandled).toBe(true);
  });

  test("birden çok takım ayakta görünüyorsa izlenen takım; o da yoksa kazanan boş kalır", async () => {
    const one = await setup();
    const r1 = await vision.matchFinished(one.match.id, { spectatedTeamId: one.teams[2].mt.id, autoScene: false }, { io: null, user });
    expect(r1).toMatchObject({ winnerTeamId: one.teams[2].mt.id, method: "SPECTATED", sceneTaken: false });
    const two = await setup();
    const r2 = await vision.matchFinished(two.match.id, { autoScene: false }, { io: null, user });
    expect(r2.winnerTeamId).toBeNull();
    const placed = await prisma.broadcastMatchTeam.count({ where: { broadcastMatchId: two.match.id, placement: { not: null } } });
    expect(placed).toBe(0);
  });
});
