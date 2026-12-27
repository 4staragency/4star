// 2026-12-19 — canlı ekran katmanları (aç/kapa)
const axios = require("axios");
const prisma = require("../lib/prisma");
const { DEFAULT_LAYERS, parseLayers, applyLayers } = require("../lib/broadcastLayers");
const { BASE, authHeader, makeUid } = require("./integrationHelpers");

const uid = makeUid("blay");
const http = axios.create({ baseURL: `${BASE}/api/broadcast`, validateStatus: () => true });
afterAll(async () => { await prisma.$disconnect(); });

test("okuma: kayıt yok / bozuk / yabancı değer → varsayılan", () => {
  expect(parseLayers(null)).toEqual(DEFAULT_LAYERS);
  expect(parseLayers("{bozuk")).toEqual(DEFAULT_LAYERS);
  expect(parseLayers('{"sponsor":false,"map":"evet","x":true}')).toEqual({ ...DEFAULT_LAYERS, sponsor: false });
});

test("uygulama: tam ekranlardan yalnız biri açık kalır, geçersiz istek reddedilir", () => {
  const map = applyLayers(DEFAULT_LAYERS, { map: true });
  expect(applyLayers(map, { board: true })).toMatchObject({ map: false, board: true, sponsor: true });
  expect(applyLayers(map, { sponsor: false })).toMatchObject({ map: true, sponsor: false });
  for (const bad of [null, [], {}, { yok: true }, { toString: true }, { map: 1 }, { map: true, replay: true }]) expect(() => applyLayers(DEFAULT_LAYERS, bad)).toThrow();
});

test("HTTP: aynı anda basılan düğmeler birbirini ezmez, sahne değişmez, denetim kaydı yazılır, kısayol çalışır", async () => {
  const game = await prisma.game.create({ data: { id: uid(), name: uid(), slug: uid() } });
  const t = await prisma.tournament.create({ data: { id: uid(), name: uid(), slug: uid(), gameId: game.id, startDate: new Date() } });
  const admin = await prisma.user.create({ data: { id: uid(), username: uid().slice(0, 20), email: `${uid()}@test.4wos.local`, password: "x", role: "SUPER_ADMIN" } });
  const m = await prisma.broadcastMatch.create({ data: { id: uid(), tournamentId: t.id, matchNo: 1, status: "LIVE" } });
  await prisma.broadcastLiveMatchState.create({ data: { broadcastMatchId: m.id, activeScene: "live" } });
  const row = () => prisma.broadcastLiveMatchState.findUnique({ where: { broadcastMatchId: m.id } });
  const patch = (layers) => http.patch(`/matches/${m.id}/live-state`, { layers }, authHeader(admin));

  const rs = await Promise.all([{ sponsor: false }, { killfeed: false }, { camera: false }, { endgame: true }].map(patch));
  expect(rs.map((r) => r.status)).toEqual([200, 200, 200, 200]);
  let s = await row();
  expect(s.activeScene).toBe("live");
  expect(parseLayers(s.layersJson)).toEqual({ ...DEFAULT_LAYERS, sponsor: false, killfeed: false, camera: false, endgame: true });
  expect(await prisma.adminLog.count({ where: { action: "BROADCAST_LAYERS", entityId: m.id } })).toBe(4);

  expect((await patch({ yok: true })).status).toBe(400);
  expect((await http.patch(`/matches/${m.id}/live-state`, { circleStage: 3 }, authHeader(admin))).status).toBe(200);
  expect(parseLayers((await row()).layersJson).sponsor).toBe(false); // başka alan katmanları sıfırlamaz
  expect((await http.get(`/matches/${m.id}`, authHeader(admin))).data.match.liveState.layersJson).toBeTruthy();

  const tok = (await http.post(`/tournaments/${t.id}/control-token`, {}, authHeader(admin))).data.token;
  expect((await http.get(`/hotkey/${tok}/${m.id}/layer/sponsor`)).status).toBe(200);
  expect(parseLayers((await row()).layersJson).sponsor).toBe(true);
  expect((await http.get(`/hotkey/${tok}/${m.id}/layer/yok`)).status).toBe(400);
});
