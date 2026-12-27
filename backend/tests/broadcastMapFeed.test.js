// 2026-12-19 — canlı harita akışı: yetki, tanıştırma, yedek kare yolu, kopma
const axios = require("axios");
const { io } = require("socket.io-client");
const prisma = require("../lib/prisma");
const tokens = require("../lib/overlayToken.service");
const { BASE, authHeader, makeUid } = require("./integrationHelpers");

const uid = makeUid("bmap");
const http = axios.create({ baseURL: `${BASE}/api/broadcast`, validateStatus: () => true });
const socks = [];
afterAll(async () => { socks.forEach((s) => s.disconnect()); await prisma.$disconnect(); });
const connect = (opts) => new Promise((ok, no) => {
  const s = io(`${BASE}/broadcast`, { transports: ["websocket"], forceNew: true, reconnection: false, ...opts });
  socks.push(s); s.on("connect", () => ok(s)); s.on("connect_error", no);
});
const next = (s, ev) => new Promise((ok, no) => { const t = setTimeout(() => no(new Error(`${ev} gelmedi`)), 5000); s.once(ev, (d) => { clearTimeout(t); ok(d); }); });

test("yalnız yetkili yayınlar; görüntü yalnız aynı turnuvanın izleyenine gider; kopunca akış biter", async () => {
  const mk = (role) => prisma.user.create({ data: { id: uid(), username: uid().slice(0, 20), email: `${uid()}@test.4wos.local`, password: "x", role } });
  const [admin, user] = [await mk("SUPER_ADMIN"), await mk("USER")];
  const game = await prisma.game.create({ data: { id: uid(), name: uid(), slug: uid() } });
  const [t, t2] = [1, 2].map(() => ({ id: uid(), name: uid(), slug: uid(), gameId: game.id, startDate: new Date() }));
  await prisma.tournament.create({ data: t }); await prisma.tournament.create({ data: t2 });
  const m = await prisma.broadcastMatch.create({ data: { id: uid(), tournamentId: t.id, matchNo: 1, status: "LIVE" } });
  const key = (who) => http.post(`/matches/${m.id}/map-feed/key`, {}, who ? authHeader(who) : undefined);
  expect((await key(user)).status).toBe(403);
  expect((await key(null)).status).toBeGreaterThanOrEqual(401);
  const live = async () => (await http.get(`/matches/${m.id}/map-feed/status`, authHeader(admin))).data;
  expect(await live()).toMatchObject({ live: false, viewers: 0 });
  await expect(connect({ auth: { mapFeedKey: "sahte" } })).rejects.toThrow();

  const tok = async (x) => (await tokens.createOverlayToken(x.id, admin.id, "test", { reuse: false, expiresInHours: 1 })).token;
  const viewer = await connect({ query: { token: await tok(t) } });
  const other = await connect({ query: { token: await tok(t2) } });
  const went = next(viewer, "map:live");
  const pub = await connect({ auth: { mapFeedKey: (await key(admin)).data.key } });
  expect(await went).toEqual({ matchId: m.id, ch: "map", live: true });

  expect(await other.emitWithAck("map:watch", { matchId: m.id })).toEqual({ live: false });
  const came = next(pub, "map:viewer");
  expect(await viewer.emitWithAck("map:watch", { matchId: m.id, small: true })).toEqual({ live: true });
  expect(await came).toEqual({ id: viewer.id, small: true });
  expect((await live()).viewers).toBe(1);

  const s1 = next(viewer, "map:signal"); pub.emit("map:signal", { to: viewer.id, data: { sdp: "a" } });
  expect((await s1).data).toEqual({ sdp: "a" });
  const s2 = next(pub, "map:signal"); viewer.emit("map:signal", { data: { sdp: "b" } });
  expect(await s2).toEqual({ from: viewer.id, data: { sdp: "b" } });

  const leaked = []; other.on("map:frame", () => leaked.push(1)); other.on("map:signal", () => leaked.push(1));
  pub.emit("map:signal", { to: other.id, data: { sdp: "x" } });
  const fr = next(pub, "map:frames"); viewer.emit("map:frames", { on: true }); expect(await fr).toEqual({ on: true });
  const f = next(viewer, "map:frame"); pub.emit("map:frame", Buffer.from([1, 2, 3]));
  expect(Buffer.from((await f).buf)).toEqual(Buffer.from([1, 2, 3]));
  expect(leaked).toEqual([]);

  // ikinci kanal (maç görüntüsü) haritadan bağımsız: aynı izleyici ikisini birden alır, sinyaller karışmaz
  const mKey = (await http.post(`/matches/${m.id}/map-feed/key`, { channel: "match" }, authHeader(admin))).data.key;
  const mUp = next(viewer, "map:live"); const pubM = await connect({ auth: { mapFeedKey: mKey } });
  expect(await mUp).toEqual({ matchId: m.id, ch: "match", live: true });
  expect((await viewer.emitWithAck("map:watch", { matchId: m.id, ch: "match" })).live).toBe(true);
  expect(await live()).toMatchObject({ live: true, viewers: 1, match: { live: true, viewers: 1 } });
  const toMap = []; pub.on("map:signal", () => toMap.push(1));
  const ms = next(pubM, "map:signal"); viewer.emit("map:signal", { ch: "match", data: { sdp: "m" } });
  expect((await ms).data).toEqual({ sdp: "m" }); expect(toMap).toEqual([]);
  const mDown = next(viewer, "map:live"); pubM.disconnect(); expect(await mDown).toEqual({ matchId: m.id, ch: "match", live: false });
  expect(await live()).toMatchObject({ live: true, match: { live: false } });

  // ikinci gözlemci açılırsa eskisinin yerine geçer, akış "bitti" görünmez
  const rep = next(pub, "map:replaced"); const pub2 = await connect({ auth: { mapFeedKey: (await key(admin)).data.key } }); await rep;
  expect((await live()).live).toBe(true);
  const end = next(viewer, "map:live"); pub2.disconnect();
  const e = await end; expect(e.matchId).toBe(m.id);
  if (e.live) expect((await next(viewer, "map:live")).live).toBe(false);
  expect((await live()).live).toBe(false);
  expect(await prisma.adminLog.count({ where: { action: "BROADCAST_MAP_FEED", entityId: m.id } })).toBe(2); // yeniden bağlanma kaydı şişirmez
});
