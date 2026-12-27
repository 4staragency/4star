// 2026-12-16 — kullanıcı seçimi paketi 2. kısım, HTTP uçları (gerçek test sunucusu):
// maç bilgisi + uçuş rotası (g7/g8/g11), turnuva PDF raporu (c4), herkese açık sonuçlar (c1),
// davet önizlemesinde "benim takımlarım" (e4), yetkisiz erişim.
const axios = require("axios");
const prisma = require("../lib/prisma");
const roster = require("../lib/broadcastRoster");
const pub = require("../lib/broadcastPublic");
const { BASE, authHeader, makeUid } = require("./integrationHelpers");

const uid = makeUid("bp2");
const http = axios.create({ baseURL: `${BASE}/api/broadcast`, validateStatus: () => true });

afterAll(async () => { await prisma.$disconnect(); });

async function setup() {
  const game = await prisma.game.create({ data: { id: uid(), name: uid(), slug: uid() } });
  const t = await prisma.tournament.create({ data: { id: uid(), name: "Paket2 Test Kupası", slug: uid(), gameId: game.id, startDate: new Date() } });
  const admin = await prisma.user.create({ data: { id: uid(), username: uid().slice(0, 20), email: `${uid()}@test.4wos.local`, password: "x", role: "SUPER_ADMIN" } });
  const match = await prisma.broadcastMatch.create({ data: { id: uid(), tournamentId: t.id, matchNo: 1, status: "LIVE" } });
  const a = await roster.addGuestTeam(match.id, { name: "Anka", tag: "ANK", slotNo: 1, players: ["Ayaz", "Bora"] });
  await roster.addGuestTeam(match.id, { name: "Kurt", tag: "KRT", slotNo: 2, players: ["Cem"] });
  return { t, admin, match, a: a.matchTeam };
}

test("maç bilgisi: doğrulanır, kaydedilir, yayın verisine gider", async () => {
  const { admin, match } = await setup();
  const url = `/matches/${match.id}/info`;
  let r = await http.patch(url, { mapName: "Erangel", dayLabel: "1. GÜN", stageName: "Final", groupId: "A", totalMatches: 6, scheduledAt: "2026-12-20T18:00:00.000Z", flightPath: { from: { x: 0.1, y: 0.2 }, to: { x: 0.9, y: 0.8 } } }, authHeader(admin));
  expect(r.status).toBe(200);
  const row = await prisma.broadcastMatch.findUnique({ where: { id: match.id } });
  expect(row).toMatchObject({ mapName: "Erangel", dayLabel: "1. GÜN", stageName: "Final", groupId: "A", totalMatches: 6 });
  expect(JSON.parse(row.flightPathJson)).toEqual({ from: { x: 0.1, y: 0.2 }, to: { x: 0.9, y: 0.8 } });
  expect(row.scheduledAt.toISOString()).toBe("2026-12-20T18:00:00.000Z");

  expect((await http.patch(url, { totalMatches: 0 }, authHeader(admin))).status).toBe(400);
  expect((await http.patch(url, { flightPath: { from: { x: 2, y: 0 }, to: { x: 0, y: 0 } } }, authHeader(admin))).status).toBe(400);
  expect((await http.patch(url, { scheduledAt: "dün akşam" }, authHeader(admin))).status).toBe(400);
  expect((await http.patch(url, { mapName: "x".repeat(41) }, authHeader(admin))).status).toBe(400);
  expect((await http.patch(url, { mapName: "Erangel" })).status).toBe(403); // Origin yok → CSRF reddi
  expect((await http.patch(url, { mapName: "Erangel" }, { headers: { Origin: process.env.FRONTEND_URL || "http://localhost:3000" } })).status).toBe(401);

  r = await http.get(`/matches/${match.id}`, authHeader(admin));
  expect(r.status).toBe(200);
  const p = r.data.match;
  expect(p.flightPath).toEqual({ from: { x: 0.1, y: 0.2 }, to: { x: 0.9, y: 0.8 } });
  expect(p.dayLabel).toBe("1. GÜN");
  expect(p.totalMatches).toBe(6);

  r = await http.patch(url, { flightPath: null, dayLabel: "" }, authHeader(admin));
  expect(r.status).toBe(200);
  expect(await prisma.broadcastMatch.findUnique({ where: { id: match.id } })).toMatchObject({ flightPathJson: null, dayLabel: null, mapName: "Erangel" });
});

test("PDF raporu: girişli yönetici gerçek PDF alır, girişsiz alamaz", async () => {
  const { t, admin } = await setup();
  const r = await http.get(`/tournaments/${t.id}/report.pdf`, { ...authHeader(admin), responseType: "arraybuffer" });
  expect(r.status).toBe(200);
  expect(r.headers["content-type"]).toMatch(/application\/pdf/);
  expect(r.headers["content-disposition"]).toMatch(/attachment; filename="turnuva-raporu-/);
  const buf = Buffer.from(r.data);
  expect(buf.subarray(0, 5).toString()).toBe("%PDF-");
  expect(buf.length).toBeGreaterThan(1500);
  expect((await http.get(`/tournaments/${t.id}/report.pdf`)).status).toBe(401);
});

test("herkese açık sonuçlar: kapalıyken 404, açılınca kişisel veri olmadan döner", async () => {
  const { t } = await setup();
  expect((await http.get(`/public/tournaments/${t.id}/results`)).status).toBe(404);
  await prisma.broadcastTheme.create({ data: { tournamentId: t.id, publicResults: true } });
  const r = await http.get(`/public/tournaments/${t.id}/results`);
  expect(r.status).toBe(200);
  const d = r.data.data || r.data;
  expect(d.tournament.name).toBe("Paket2 Test Kupası");
  expect(d.live.teams).toHaveLength(2);
  expect(d.prediction).toBeNull(); // tahmin şeridi kapalı
  expect(JSON.stringify(d)).not.toMatch(/email|password|voterHash/);
});

test("davet önizlemesi: girişsiz myTeams null, takım sahibine yalnız lideri olduğu takımlar", async () => {
  const { t, a } = await setup();
  const inv = await pub.createInvite(t.id, a.teamId);
  const token = inv.url.split("/").pop();
  let r = await http.get(`/invite/${token}`);
  expect(r.status).toBe(200);
  expect(r.data.invite.teamName).toBe("Anka");
  expect(r.data.myTeams).toBeNull();

  const u = await prisma.user.create({ data: { id: uid(), username: uid().slice(0, 20), email: `${uid()}@test.4wos.local`, password: "x" } });
  const own = await prisma.team.create({ data: { id: uid(), name: uid(), slug: uid(), tag: "OWN" } });
  const other = await prisma.team.create({ data: { id: uid(), name: uid(), slug: uid() } });
  await prisma.teamMember.create({ data: { teamId: own.id, userId: u.id, role: "OWNER" } });
  await prisma.teamMember.create({ data: { teamId: other.id, userId: u.id, role: "MEMBER" } });
  r = await http.get(`/invite/${token}`, authHeader(u));
  expect(r.status).toBe(200);
  expect(r.data.myTeams.map((x) => x.id)).toEqual([own.id]);
  expect(r.data.myTeams[0]).toMatchObject({ tag: "OWN", role: "OWNER" });
  expect((await http.get(`/invite/yanlis-${token}`)).status).toBe(404);
});
