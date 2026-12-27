// 4WOS yayın motoru — İkinci tur Faz D (Overlay Sağlık Merkezi, yayın motoru
// v2 spec bölüm 24). broadcastObsBridge.integration.test.js ile AYNI altyapı
// (gerçek sunucu + socket.io-client) — overlay token ile bağlanma, heartbeat
// ile FPS/çözünürlük güncelleme, komut relay (RELOAD ack), disconnect sonrası
// oturumun kapalı görünmesi test edilir.
const axios = require("axios");
const { io: ioClient } = require("socket.io-client");
const prisma = require("../lib/prisma");
const { BASE, authHeader, makeUid, makeRecorder, assertAllPassed } = require("./integrationHelpers");

const uid = makeUid("bfazD");

function waitFor(conditionFn, { timeoutMs = 5000, intervalMs = 100 } = {}) {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve, reject) => {
    const tryOnce = async () => {
      const result = await conditionFn();
      if (result) return resolve(result);
      if (Date.now() > deadline) return reject(new Error("waitFor zaman aşımı"));
      setTimeout(tryOnce, intervalMs);
    };
    tryOnce();
  });
}

test("4WOS yayın motoru Faz D — overlay sağlık oturumu (bağlan, heartbeat, komut, disconnect)", async () => {
  const { results, ok } = makeRecorder();
  const sockets = [];

  try {
    const org = await prisma.organization.create({ data: { id: uid(), name: uid(), slug: uid(), contactEmail: `${uid()}@test.local`, status: "ACTIVE" } });
    const game = await prisma.game.create({ data: { id: uid(), name: uid(), slug: uid() } });
    const tournament = await prisma.tournament.create({
      data: { id: uid(), name: "Overlay Health Test", slug: uid(), gameId: game.id, organizationId: org.id, startDate: new Date() },
    });
    const admin = await prisma.user.create({ data: { id: uid(), username: uid(), email: `${uid()}@test.local`, password: "x", role: "SUPER_ADMIN" } });
    const auth = authHeader(admin);

    const tokenRes = await axios.post(`${BASE}/api/broadcast/tournaments/${tournament.id}/overlay-token`, { label: "test-overlay" }, auth);
    const overlayToken = tokenRes.data.token;

    // ── Overlay token ile bağlan (scene+matchId query'de) ──
    const overlaySocket = ioClient(`${BASE}/broadcast`, {
      query: { token: overlayToken, scene: "live", matchId: "test-match-1" },
      transports: ["websocket"], reconnection: false, forceNew: true,
    });
    sockets.push(overlaySocket);
    await new Promise((resolve, reject) => {
      overlaySocket.once("connect", resolve);
      overlaySocket.once("connect_error", reject);
      setTimeout(() => reject(new Error("bağlantı zaman aşımı")), 5000);
    });
    ok("overlay token ile bağlanıldı", overlaySocket.connected, "");

    // ── Bağlanınca oturum kaydı oluşur ──
    const afterConnect = await waitFor(async () => {
      const r = await axios.get(`${BASE}/api/broadcast/tournaments/${tournament.id}/overlay-sessions`, auth);
      const s = r.data.sessions.find((x) => x.scene === "live" && !x.disconnectedAt);
      return s || null;
    });
    ok("bağlanınca oturum listede görünüyor", afterConnect.matchId === "test-match-1", JSON.stringify(afterConnect));
    const sessionId = afterConnect.id;

    // ── Heartbeat — FPS/çözünürlük DB'ye yansımalı ──
    overlaySocket.emit("overlay:heartbeat", { fps: 59, resolutionW: 1920, resolutionH: 1080 });
    const afterHb = await waitFor(async () => {
      const r = await axios.get(`${BASE}/api/broadcast/tournaments/${tournament.id}/overlay-sessions`, auth);
      const s = r.data.sessions.find((x) => x.id === sessionId);
      return s?.fps != null ? s : null;
    });
    ok("heartbeat FPS/çözünürlüğü günceller", afterHb.fps === 59 && afterHb.resolutionW === 1920, JSON.stringify(afterHb));

    // ── Komut relay — overlay tarafında sahte handler ack eder ──
    overlaySocket.on("overlay:command", ({ command }, ack) => ack({ ok: true, received: command }));
    const cmdRes = await axios.post(`${BASE}/api/broadcast/overlay-sessions/${sessionId}/command`, { command: "RELOAD" }, auth);
    ok("RELOAD komutu overlay'e ulaştı ve ack alındı", cmdRes.data.success === true, JSON.stringify(cmdRes.data));

    // ── Geçersiz command reddedilir ──
    try {
      await axios.post(`${BASE}/api/broadcast/overlay-sessions/${sessionId}/command`, { command: "BOGUS" }, auth);
      ok("geçersiz command reddedilir", false, "istek başarılı oldu");
    } catch (e) {
      ok("geçersiz command reddedilir", e.response?.status === 400, `status=${e.response?.status}`);
    }

    // ── Disconnect sonrası oturum kapalı görünür + komut 409 ──
    overlaySocket.disconnect();
    const afterDisconnect = await waitFor(async () => {
      const r = await axios.get(`${BASE}/api/broadcast/tournaments/${tournament.id}/overlay-sessions`, auth);
      const s = r.data.sessions.find((x) => x.id === sessionId);
      return s?.disconnectedAt ? s : null;
    });
    ok("disconnect sonrası oturum kapalı görünüyor", !!afterDisconnect.disconnectedAt, JSON.stringify(afterDisconnect));

    try {
      await axios.post(`${BASE}/api/broadcast/overlay-sessions/${sessionId}/command`, { command: "RELOAD" }, auth);
      ok("kopmuş overlay'e komut reddedilir", false, "istek başarılı oldu");
    } catch (e) {
      ok("kopmuş overlay'e komut reddedilir", e.response?.status === 409, `status=${e.response?.status}`);
    }
  } finally {
    sockets.forEach((s) => s.disconnect());
  }

  assertAllPassed(results);
}, 30000);
