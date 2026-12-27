// Denetim madde-8: eşzamanlı admin çakışması — soft-lock.
const prisma = require("../lib/prisma");
const { acquireLock, releaseLock, assertNotLockedByOther, LOCK_TTL_MS } = require("../lib/broadcastLock");

const uid = (prefix) => `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2)}`;

async function makeMatch() {
  const gameId = uid("game");
  await prisma.game.create({ data: { id: gameId, name: gameId, slug: gameId } });
  const tId = uid("tournament");
  await prisma.tournament.create({ data: { id: tId, name: tId, slug: tId, gameId, startDate: new Date() } });
  const match = await prisma.broadcastMatch.create({ data: { id: uid("bmatch"), tournamentId: tId, matchNo: 1 } });
  return match.id;
}

afterAll(async () => { await prisma.$disconnect(); });

describe("broadcastLock", () => {
  test("boş kilidi almak başarılı olur", async () => {
    const matchId = await makeMatch();
    const result = await acquireLock(matchId, "user-1", "Admin One");
    expect(result.ok).toBe(true);
    const state = await prisma.broadcastLiveMatchState.findUnique({ where: { broadcastMatchId: matchId } });
    expect(state.lockedBy).toBe("user-1");
  });

  test("başka biri tutuyorsa 2. admin reddedilir", async () => {
    const matchId = await makeMatch();
    await acquireLock(matchId, "user-1", "Admin One");
    const result = await acquireLock(matchId, "user-2", "Admin Two");
    expect(result.ok).toBe(false);
    expect(result.holder.userId).toBe("user-1");
  });

  test("aynı kullanıcı kendi kilidini tekrar tekrar alabilir (heartbeat)", async () => {
    const matchId = await makeMatch();
    await acquireLock(matchId, "user-1", "Admin One");
    const result = await acquireLock(matchId, "user-1", "Admin One");
    expect(result.ok).toBe(true);
  });

  test("release sonrası başka biri alabilir", async () => {
    const matchId = await makeMatch();
    await acquireLock(matchId, "user-1", "Admin One");
    await releaseLock(matchId, "user-1");
    const result = await acquireLock(matchId, "user-2", "Admin Two");
    expect(result.ok).toBe(true);
  });

  test("süresi dolmuş kilit otomatik düşer (TTL)", async () => {
    const matchId = await makeMatch();
    await prisma.broadcastLiveMatchState.create({
      data: { broadcastMatchId: matchId, lockedBy: "user-1", lockedByName: "Admin One", lockedAt: new Date(Date.now() - LOCK_TTL_MS - 1000) },
    });
    const result = await acquireLock(matchId, "user-2", "Admin Two");
    expect(result.ok).toBe(true);
  });

  test("assertNotLockedByOther: kilit yoksa hiçbir zaman fırlatmaz (opsiyonel akış)", async () => {
    const matchId = await makeMatch();
    await expect(assertNotLockedByOther(matchId, "user-1")).resolves.toBeUndefined();
  });

  test("assertNotLockedByOther: başka biri tutuyorsa 409 fırlatır", async () => {
    const matchId = await makeMatch();
    await acquireLock(matchId, "user-1", "Admin One");
    await expect(assertNotLockedByOther(matchId, "user-2")).rejects.toMatchObject({ status: 409 });
  });

  test("assertNotLockedByOther: aynı kullanıcı için engellemez", async () => {
    const matchId = await makeMatch();
    await acquireLock(matchId, "user-1", "Admin One");
    await expect(assertNotLockedByOther(matchId, "user-1")).resolves.toBeUndefined();
  });
});
