// 2026-12-28 — 4STAR ↔ R7 Broadcast Engine Partner API köprüsü (lib/r7Client.js + site uçları).
// R7 burada SAHTE (MOCK) bir HTTP sunucusudur: yalnız Partner API'nin yanıt biçimini taklit eder.
// Gerçek R7 davranışı R7 deposundaki tests/partnerApi.integration.test.js ile ayrıca kanıtlanır.
const http = require("http");
const express = require("express");
const prisma = require("../lib/prisma");
const site = require("../lib/site");

const KEY = "r7p_" + "A".repeat(43);
const calls = [];
let mock; let app; let appServer; let base;

// ── MOCK R7 ──
const RID = "11111111-2222-3333-4444-555555555555";
const MATCHES = [
  { id: "m-done", matchNo: 1, mapName: "Erangel", status: "FINALIZED", scheduledAt: new Date(Date.now() - 3600e3).toISOString(), dayLabel: "1. Gün", stageName: null, teams: [] },
  { id: "m-live", matchNo: 2, mapName: "Miramar", status: "LIVE", scheduledAt: new Date(Date.now() + 600e3).toISOString(), dayLabel: "1. Gün", stageName: null, teams: [] },
];
const TEAMS = (winner) => [
  { id: "mt1", teamId: "g-anka", teamName: "Anka", tag: "ANK", logo: null, kills: 7, placement: winner ? 1 : null, totalPoints: 17, isEliminated: false },
  { id: "mt2", teamId: "g-kurt", teamName: "Kurtlar", tag: "KRT", logo: null, kills: 2, placement: winner ? 2 : null, totalPoints: 8, isEliminated: !winner },
];
function mockHandler(req, res) {
  let body = "";
  req.on("data", (c) => { body += c; });
  req.on("end", () => {
    calls.push({ method: req.method, url: req.url, auth: req.headers.authorization, body });
    const send = (s, d) => { res.writeHead(s, { "Content-Type": "application/json" }); res.end(JSON.stringify(d)); };
    if (req.headers.authorization !== `Bearer ${KEY}`) return send(401, { success: false, code: "PARTNER_KEY_INVALID" });
    const u = req.url;
    if (u === "/api/partner/v1/me") return send(200, { success: true, organization: { id: "o1", name: "4STAR" }, dataSources: ["OFFICIAL_PCOB"] });
    if (u === "/api/partner/v1/broadcast/hidden-tournaments") return send(200, { success: true, tournaments: [{ id: RID, name: "4STAR Kış Kupası", _count: { broadcastMatches: 2 } }] });
    if (u === `/api/partner/v1/broadcast/tournaments/${RID}/matches`) return send(200, { success: true, matches: MATCHES });
    if (u === `/api/partner/v1/broadcast/tournaments/${RID}/ranking`) return send(200, { success: true, ranking: [{ teamId: "g-anka", teamName: "Anka", tag: "ANK", totalPoints: 30, kills: 12, wins: 1, matchesPlayed: 1 }, { teamId: "g-kurt", teamName: "Kurtlar", totalPoints: 11, kills: 3, wins: 0 }] });
    if (u === "/api/partner/v1/broadcast/matches/m-live") return send(200, { success: true, match: { teams: TEAMS(false), players: [{ teamId: "mt1", aliveStatus: "ALIVE" }, { teamId: "mt2", aliveStatus: "ELIMINATED" }] } });
    if (u === "/api/partner/v1/broadcast/matches/m-done") return send(200, { success: true, match: { teams: TEAMS(true), players: [] } });
    if (u === "/api/partner/v1/broadcast/matches/m-live/guest-teams" && req.method === "POST") return send(201, { success: true, guestTeam: { id: "g-yeni" }, matchTeam: { slotNo: 5 }, players: [] });
    send(404, { success: false, code: "NOT_FOUND" });
  });
}

beforeAll(async () => {
  mock = http.createServer(mockHandler);
  await new Promise((r) => mock.listen(0, "127.0.0.1", r));
  process.env.R7_API_URL = `http://127.0.0.1:${mock.address().port}`;
  process.env.R7_API_KEY = KEY;
  app = express();
  app.use(express.json());
  app.use("/api/site", require("../routes/siteExtra"));
  app.use("/api/site", require("../routes/site"));
  appServer = app.listen(0, "127.0.0.1");
  await new Promise((r) => appServer.once("listening", r));
  base = `http://127.0.0.1:${appServer.address().port}/api/site`;
});
afterAll(async () => {
  appServer?.close(); mock?.close();
  delete process.env.R7_API_URL; delete process.env.R7_API_KEY;
  await prisma.$disconnect();
});

const get = async (p) => { const r = await fetch(base + p); return { status: r.status, data: await r.json().catch(() => null) }; };

test("bağlı turnuvanın sıralama, maç, canlı tablo ve takvimi R7'den gelir; anahtar yalnız sunucudan gider", async () => {
  const game = await prisma.game.findFirst() || await prisma.game.create({ data: { name: "PUBG Mobile", slug: `pubgm-${Date.now()}` } });
  const t = await prisma.tournament.create({ data: { name: "Kış Kupası", slug: `kis-${Date.now()}`, gameId: game.id, startDate: new Date(), status: "ONGOING", r7TournamentId: RID } });
  const plain = await prisma.tournament.create({ data: { name: "Bağsız Kupa", slug: `bagsiz-${Date.now()}`, gameId: game.id, startDate: new Date(), status: "UPCOMING" } });
  await site.saveContent({ tournamentIds: [t.id, plain.id] }, null);

  let r = await get(`/tournaments/${t.id}`);
  expect(r.status).toBe(200);
  expect(r.data.ranking.map((x) => [x.rank, x.name, x.points])).toEqual([[1, "Anka", 30], [2, "Kurtlar", 11]]);
  expect(r.data.matches.map((m) => m.matchNo)).toEqual([1, 2]);
  expect(JSON.stringify(r.data)).not.toContain(KEY);
  expect(JSON.stringify(r.data)).not.toContain(RID); // R7 kimliği herkese açık yanıtta yok

  r = await get(`/tournaments/${t.id}/live`);
  expect(r.status).toBe(200);
  expect(r.data.live).toMatchObject({ matchNo: 2, aliveTeams: 1 });
  expect(r.data.live.teams[0]).toMatchObject({ name: "Anka", alive: 1, eliminated: false });
  expect(r.data.live.teams[1]).toMatchObject({ name: "Kurtlar", eliminated: true });
  expect(r.data.summaries[0]).toMatchObject({ matchNo: 1, final: true, winner: { name: "Anka" }, topKills: { name: "Anka", kills: 7 } });

  r = await get("/calendar");
  expect(r.data.matches.some((m) => m.id === "m-live" && m.live && m.tournament.id === t.id)).toBe(true);

  // R7'ye bağlı olmayan turnuva: boş ama sayfa açılır
  r = await get(`/tournaments/${plain.id}`);
  expect(r.status).toBe(200);
  expect(r.data).toMatchObject({ ranking: [], matches: [] });

  expect(calls.length).toBeGreaterThan(0);
  expect(calls.every((c) => c.auth === `Bearer ${KEY}`)).toBe(true);
});

test("R7 ayarı yoksa ya da R7'ye ulaşılamazsa okuma boş döner, yazma anlaşılır hata verir", async () => {
  const r7 = require("../lib/r7Client");
  const keepUrl = process.env.R7_API_URL;
  process.env.R7_API_KEY = "";
  r7.clearCache();
  expect(r7.isConfigured()).toBe(false);
  expect(await r7.ranking(RID)).toEqual([]);
  expect(await r7.status()).toMatchObject({ configured: false, connected: false });
  await expect(r7.addGuestTeam("m-live", { name: "X" })).rejects.toMatchObject({ status: 503, code: "R7_NOT_CONFIGURED" });

  process.env.R7_API_KEY = KEY;
  process.env.R7_API_URL = "http://127.0.0.1:1"; // kapalı port
  r7.clearCache();
  expect(await r7.matches(RID)).toEqual([]);
  expect(await r7.status()).toMatchObject({ configured: true, connected: false });
  process.env.R7_API_URL = keepUrl;
  r7.clearCache();
  expect(await r7.status()).toMatchObject({ connected: true, organization: "4STAR" });
  const g = await r7.addGuestTeam("m-live", { name: "Yeni" });
  expect(g.guestTeam.id).toBe("g-yeni");
});
