// 2026-12-15 — Kadro düzenleme + siteye kayıtsız (misafir) takımlar (lib/broadcastRoster.js).
const prisma = require("../lib/prisma");
const roster = require("../lib/broadcastRoster");
const scoreEngine = require("../lib/broadcastScoreEngine");

const uid = (p) => `${p}-${Date.now()}-${Math.random().toString(36).slice(2)}`;

async function tournament() {
  const gameId = uid("game");
  await prisma.game.create({ data: { id: gameId, name: gameId, slug: gameId } });
  const tId = uid("tournament");
  await prisma.tournament.create({ data: { id: tId, name: tId, slug: tId, gameId, startDate: new Date() } });
  return tId;
}
const newMatch = (tId, matchNo = 1, status = "PENDING") => prisma.broadcastMatch.create({ data: { id: uid("bm"), tournamentId: tId, matchNo, status } });

afterAll(async () => { await prisma.$disconnect(); });

test("siteye kayıtsız takım + oyuncular eklenir, site Team tablosuna hiçbir şey yazılmaz", async () => {
  const tId = await tournament();
  const m = await newMatch(tId);
  const before = await prisma.team.count();
  const r = await roster.addGuestTeam(m.id, { name: "Gece Kurtları", tag: "GK", slotNo: 3, players: ["Ayaz", "Bora", "ayaz", ""] }, null);
  expect(r.matchTeam).toMatchObject({ guest: true, slotNo: 3, teamNameSnapshot: "Gece Kurtları", tagSnapshot: "GK" });
  expect(r.players).toBe(2); // tekrar ve boş ad atlanır
  expect(await prisma.team.count()).toBe(before);
  await expect(roster.addGuestTeam(m.id, { name: "Başka", slotNo: 3 })).rejects.toMatchObject({ status: 409, code: "SLOT_TAKEN" });
  await expect(roster.addGuestTeam(m.id, { name: "" })).rejects.toMatchObject({ status: 400 });
  await expect(roster.addGuestTeam(m.id, { name: "Kötü logo", logoUrl: "javascript:alert(1)" })).rejects.toMatchObject({ status: 400 });
});

test("toplu giriş: satırlar eklenir, hatalı/tekrarlı satır atlanır", async () => {
  const tId = await tournament();
  const m = await newMatch(tId);
  const text = "# yorum\n1; Anka; ANK; A1, A2, A3, A4\n2\tKurt\tKRT\tK1, K2\n2; Tekrar; TK\n";
  const r = await roster.bulkAdd(m.id, text, null);
  expect(r.added.map((x) => x.slotNo)).toEqual([1, 2]);
  expect(r.added[0].players).toBe(4);
  expect(r.skipped).toHaveLength(1);
  await expect(roster.bulkAdd(m.id, "x; Ad", null)).rejects.toMatchObject({ code: "BULK_INVALID" });
});

test("takım adı/etiket/logo değişir, turnuvanın diğer maçlarına da yansır; misafir kaydı güncellenir", async () => {
  const tId = await tournament();
  const m1 = await newMatch(tId, 1);
  const m2 = await newMatch(tId, 2);
  const g = await roster.addGuestTeam(m1.id, { name: "Eski Ad", tag: "ESK", slotNo: 1 });
  const g2 = await roster.addGuestTeam(m2.id, { guestTeamId: g.guestTeam.id, slotNo: 5 });
  expect(g2.matchTeam.teamId).toBe(g.guestTeam.id);
  const r = await roster.updateTeam(m1.id, g.matchTeam.id, { name: "Yeni Ad", tag: "YN", logoUrl: "/uploads/images/abc.png" });
  expect(r.changedMatches.sort()).toEqual([m1.id, m2.id].sort());
  const other = await prisma.broadcastMatchTeam.findUnique({ where: { id: g2.matchTeam.id } });
  expect(other).toMatchObject({ teamNameSnapshot: "Yeni Ad", tagSnapshot: "YN", logoUrlSnapshot: "/uploads/images/abc.png", slotNo: 5 });
  const guest = await prisma.broadcastGuestTeam.findUnique({ where: { id: g.guestTeam.id } });
  expect(guest).toMatchObject({ name: "Yeni Ad", tag: "YN" });
  // yalnız bu maç
  await roster.updateTeam(m1.id, g.matchTeam.id, { name: "Sadece M1", allMatches: false });
  expect((await prisma.broadcastMatchTeam.findUnique({ where: { id: g2.matchTeam.id } })).teamNameSnapshot).toBe("Yeni Ad");
});

test("oyuncu yeniden adlandırılır (site bağı kalkar), taşınır; puanlıysa taşınamaz/silinemez", async () => {
  const tId = await tournament();
  const m = await newMatch(tId, 1, "LIVE");
  const a = await roster.addGuestTeam(m.id, { name: "A", slotNo: 1, players: ["P1"] });
  const b = await roster.addGuestTeam(m.id, { name: "B", slotNo: 2, players: ["Q1"] });
  const [p1] = await prisma.broadcastMatchPlayer.findMany({ where: { broadcastMatchTeamId: a.matchTeam.id } });
  const [q1] = await prisma.broadcastMatchPlayer.findMany({ where: { broadcastMatchTeamId: b.matchTeam.id } });
  await prisma.broadcastMatchPlayer.update({ where: { id: q1.id }, data: { userId: null } });
  const r = await roster.updatePlayer(m.id, p1.id, { nickname: "Yeni Oyuncu" });
  expect(r.player).toMatchObject({ nickname: "Yeni Oyuncu", userId: null });
  const moved = await roster.updatePlayer(m.id, p1.id, { matchTeamId: b.matchTeam.id });
  expect(moved.player.broadcastMatchTeamId).toBe(b.matchTeam.id);
  // puan alan oyuncu
  await scoreEngine.applyKillEvent(m.id, { killerTeamId: b.matchTeam.id, killerPlayerId: q1.id, victimTeamId: a.matchTeam.id, createdBy: "test" });
  await expect(roster.updatePlayer(m.id, q1.id, { matchTeamId: a.matchTeam.id })).rejects.toMatchObject({ code: "PLAYER_HAS_SCORE" });
  await expect(roster.removePlayer(m.id, q1.id)).rejects.toMatchObject({ code: "PLAYER_HAS_SCORE" });
  // adı yine değiştirilebilir
  await expect(roster.updatePlayer(m.id, q1.id, { nickname: "Düzeltilmiş" })).resolves.toBeTruthy();
  // puanlı takım silinemez, kadro toptan temizlenemez
  await expect(roster.removeTeam(m.id, b.matchTeam.id)).rejects.toMatchObject({ code: "TEAM_HAS_SCORE" });
  await expect(roster.clearRoster(m.id, "TEMIZLE")).rejects.toMatchObject({ code: "MATCH_HAS_SCORE" });
  // başka maçın oyuncusu bu maçtan düzenlenemez
  const m2 = await newMatch(tId, 2);
  await expect(roster.updatePlayer(m2.id, p1.id, { nickname: "x" })).rejects.toMatchObject({ status: 404 });
});

test("kadroyu temizle: onay ister, olay yoksa her şeyi siler", async () => {
  const tId = await tournament();
  const m = await newMatch(tId);
  await roster.bulkAdd(m.id, "1; A; A; a1\n2; B; B; b1", null);
  await expect(roster.clearRoster(m.id, "evet")).rejects.toMatchObject({ status: 400 });
  const r = await roster.clearRoster(m.id, "TEMIZLE");
  expect(r.removedTeams).toBe(2);
  expect(await prisma.broadcastMatchPlayer.count({ where: { broadcastMatchId: m.id } })).toBe(0);
});

test("misafir takımlı maç kesinleşir; site takım toplamlarına dokunulmaz, genel sıralamada görünür", async () => {
  const tId = await tournament();
  const m = await newMatch(tId, 1, "LIVE");
  const a = await roster.addGuestTeam(m.id, { name: "Misafir A", slotNo: 1, players: ["X"] });
  const b = await roster.addGuestTeam(m.id, { name: "Misafir B", slotNo: 2, players: ["Y"] });
  await scoreEngine.applyKillEvent(m.id, { killerTeamId: a.matchTeam.id, createdBy: "test" });
  await scoreEngine.applyPlacement(m.id, a.matchTeam.id, 1, "test");
  await scoreEngine.applyPlacement(m.id, b.matchTeam.id, 2, "test");
  await prisma.broadcastMatch.update({ where: { id: m.id }, data: { status: "REVIEW" } });
  const f = await scoreEngine.finalizeMatch(m.id, "test-admin");
  expect(f.appliedDeltas).toHaveLength(0);
  const rank = await scoreEngine.calculateOverallRanking(tId);
  expect(rank.map((x) => x.teamName)).toEqual(expect.arrayContaining(["Misafir A", "Misafir B"]));
});
