// 2026-12-18 — maç kimliksiz yayın linkinin izlediği maç
jest.mock("../lib/prisma", () => ({
  broadcastMatch: { findFirst: jest.fn() },
  broadcastLiveMatchState: { findFirst: jest.fn() },
}));
const prisma = require("../lib/prisma");
const { resolveActiveMatch } = require("../lib/broadcastActiveMatch");

beforeEach(() => jest.clearAllMocks());

test("canlı ya da duraklatılmış maç varsa o seçilir", async () => {
  prisma.broadcastMatch.findFirst.mockResolvedValueOnce({ id: "m3", status: "PAUSED" });
  expect((await resolveActiveMatch("t")).id).toBe("m3");
  expect(prisma.broadcastMatch.findFirst.mock.calls[0][0].where.status).toEqual({ in: ["LIVE", "PAUSED"] });
  expect(prisma.broadcastLiveMatchState.findFirst).not.toHaveBeenCalled();
});

test("canlı yoksa operatörün en son dokunduğu maç (sıradaki maçın Yayın başlıyor ekranı)", async () => {
  prisma.broadcastMatch.findFirst.mockResolvedValueOnce(null);
  prisma.broadcastLiveMatchState.findFirst.mockResolvedValueOnce({ broadcastMatch: { id: "m4", status: "PENDING" } });
  expect((await resolveActiveMatch("t")).id).toBe("m4");
  const q = prisma.broadcastLiveMatchState.findFirst.mock.calls[0][0];
  expect(q.orderBy).toEqual({ sceneChangedAt: "desc" });
  expect(q.where).toEqual({ sceneChangedAt: { not: null }, broadcastMatch: { tournamentId: "t", status: { not: "CANCELLED" } } });
});

test("hiç canlı durum kaydı yoksa en son oluşturulan maç", async () => {
  prisma.broadcastMatch.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: "m6" });
  prisma.broadcastLiveMatchState.findFirst.mockResolvedValueOnce(null);
  expect((await resolveActiveMatch("t")).id).toBe("m6");
  expect(prisma.broadcastMatch.findFirst.mock.calls[1][0].orderBy).toEqual({ createdAt: "desc" });
});
