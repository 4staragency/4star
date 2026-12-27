// 2026-12-21 (B9) — prova modu kuralları (sahte prisma)
jest.mock("../lib/prisma", () => {
  const m = () => ({ findUnique: jest.fn(), findMany: jest.fn(), findFirst: jest.fn(), create: jest.fn(), count: jest.fn(), deleteMany: jest.fn(), delete: jest.fn() });
  const p = {
    broadcastRehearsal: m(), tournament: m(), broadcastMatch: m(), broadcastTheme: m(), broadcastScoreRule: m(),
    broadcastGuestTeam: m(), broadcastMatchTeam: m(), broadcastMatchPlayer: m(),
    broadcastSceneLog: m(), broadcastSponsorImpression: m(), broadcastSlotBoard: m(),
    $transaction: jest.fn(async (ops) => ops),
  };
  return p;
});
const prisma = require("../lib/prisma");
const reh = require("../lib/broadcastRehearsal");

beforeEach(() => {
  jest.clearAllMocks();
  prisma.broadcastRehearsal.findUnique.mockResolvedValue(null);
  prisma.broadcastRehearsal.count.mockResolvedValue(0);
  prisma.tournament.findUnique.mockResolvedValue({ id: "T", name: "Kupa", banner: "/b.png", gameId: "g", organizationId: "o", prizePool: 100 });
  prisma.tournament.create.mockResolvedValue({ id: "P", name: "PROVA · Kupa" });
  prisma.broadcastTheme.findUnique.mockResolvedValue({ id: "th", tournamentId: "T", primaryColor: "#E10600", createdAt: new Date(), updatedAt: new Date() });
  prisma.broadcastScoreRule.findUnique.mockResolvedValue(null);
  prisma.broadcastMatch.create.mockResolvedValue({ id: "PM" });
  prisma.broadcastGuestTeam.create.mockImplementation(async ({ data }) => ({ id: `g-${data.name}` }));
  prisma.broadcastMatchTeam.create.mockImplementation(async ({ data }) => ({ id: `mt-${data.teamId}` }));
});

test("seçili maçın kadrosu misafir takım olarak, site hesabı bağı olmadan kopyalanır; tema kopyalanır", async () => {
  prisma.broadcastMatch.findFirst.mockResolvedValue({
    id: "M3", matchNo: 3, totalMatches: 6, mapName: "Erangel",
    teams: [{ teamNameSnapshot: "Kartallar", tagSnapshot: "DMK", logoUrlSnapshot: "/l.png", slotNo: 2, players: [{ nickname: "A", userId: "u1", photoUrl: null, kills: 5 }] }],
  });
  const r = await reh.create({ sourceTournamentId: "T", sourceMatchId: "M3", userId: "op" });
  expect(r).toMatchObject({ matchId: "PM", teams: 1 });
  expect(prisma.tournament.create.mock.calls[0][0].data).toMatchObject({ name: "PROVA · Kupa", broadcastOnly: true });
  expect(prisma.broadcastTheme.create.mock.calls[0][0].data).toEqual({ primaryColor: "#E10600", tournamentId: "P" });
  expect(prisma.broadcastMatchTeam.create.mock.calls[0][0].data).toMatchObject({ guest: true, slotNo: 2, teamId: "g-Kartallar" });
  const pl = prisma.broadcastMatchPlayer.create.mock.calls[0][0].data;
  expect(pl).toEqual({ broadcastMatchId: "PM", broadcastMatchTeamId: "mt-g-Kartallar", nickname: "A", photoUrl: null });
  expect(prisma.broadcastMatch.create.mock.calls[0][0].data).toMatchObject({ tournamentId: "P", status: "PENDING", matchNo: 3 });
});

test("provanın provası açılmaz, sınır aşılmaz, başka turnuvanın maçı reddedilir", async () => {
  prisma.broadcastRehearsal.findUnique.mockResolvedValueOnce({ tournamentId: "T" });
  await expect(reh.create({ sourceTournamentId: "T" })).rejects.toMatchObject({ code: "ALREADY_REHEARSAL" });
  prisma.broadcastRehearsal.count.mockResolvedValueOnce(3);
  await expect(reh.create({ sourceTournamentId: "T" })).rejects.toMatchObject({ code: "TOO_MANY" });
  prisma.broadcastMatch.findFirst.mockResolvedValueOnce(null);
  await expect(reh.create({ sourceTournamentId: "T", sourceMatchId: "X" })).rejects.toMatchObject({ status: 404 });
  expect(prisma.tournament.create).not.toHaveBeenCalled();
});

test("silme yalnız gizli prova turnuvasında çalışır", async () => {
  await expect(reh.remove("T")).rejects.toMatchObject({ code: "NOT_REHEARSAL" });
  prisma.broadcastRehearsal.findUnique.mockResolvedValueOnce({ tournamentId: "P", sourceTournamentId: "T" });
  prisma.tournament.findUnique.mockResolvedValueOnce({ broadcastOnly: false });
  await expect(reh.remove("P")).rejects.toMatchObject({ code: "NOT_REHEARSAL" });
  expect(prisma.tournament.delete).not.toHaveBeenCalled();
  prisma.broadcastRehearsal.findUnique.mockResolvedValueOnce({ tournamentId: "P", sourceTournamentId: "T" });
  prisma.tournament.findUnique.mockResolvedValueOnce({ broadcastOnly: true });
  expect(await reh.remove("P")).toEqual({ sourceTournamentId: "T" });
  expect(prisma.tournament.delete).toHaveBeenCalledWith({ where: { id: "P" } });
});

test("kopyalama yarıda hata verirse açılan prova geri silinir", async () => {
  prisma.broadcastMatch.create.mockRejectedValueOnce(new Error("db"));
  prisma.broadcastRehearsal.findUnique.mockResolvedValue(null);
  await expect(reh.create({ sourceTournamentId: "T" })).rejects.toThrow("db");
  expect(prisma.tournament.delete).toHaveBeenCalledWith({ where: { id: "P" } });
});
