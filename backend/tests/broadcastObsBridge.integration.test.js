// 4WOS yayın motoru — Faz 3 (Güvenli/sunucu-taraflı OBS Bridge, yayın motoru
// spec madde 3). broadcastSocket.integration.test.js ile AYNI altyapı
// (gerçek sunucu + socket.io-client) — bridge token auth, heartbeat, komut
// relay (ack+timeout) ve iptal edilen/geçersiz token reddi test edilir.
const axios = require("axios");
const { io: ioClient } = require("socket.io-client");
const prisma = require("../lib/prisma");
const { BASE, authHeader, makeUid, makeRecorder, assertAllPassed } = require("./integrationHelpers");

const uid = makeUid("bobs");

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

test("OBS Bridge — token auth, heartbeat, komut relay, iptal/geçersiz token reddi", async () => {
  const { results, ok } = makeRecorder();
  const sockets = [];

  try {
    const org = await prisma.organization.create({ data: { id: uid(), name: uid(), slug: uid(), contactEmail: `${uid()}@test.local`, status: "ACTIVE" } });
    const game = await prisma.game.create({ data: { id: uid(), name: uid(), slug: uid() } });
    const tournament = await prisma.tournament.create({
      data: { id: uid(), name: "OBS Bridge Test", slug: uid(), gameId: game.id, organizationId: org.id, startDate: new Date() },
    });
    // SUPER_ADMIN — requireOrgScoped'un broadcastEngineActive gate'ini bypass
    // eder (broadcastSocket.integration.test.js ile AYNI desen).
    const admin = await prisma.user.create({ data: { id: uid(), username: uid(), email: `${uid()}@test.local`, password: "x", role: "SUPER_ADMIN" } });
    const auth = authHeader(admin);

    // 1) Token üretimi
    const tokenRes = await axios.post(`${BASE}/api/broadcast/tournaments/${tournament.id}/obs-bridge-token`, { label: "test-bridge" }, auth);
    ok("Bridge token üretildi", tokenRes.data.success && !!tokenRes.data.token, JSON.stringify(tokenRes.data));
    const bridgeId = tokenRes.data.id;
    const bridgeToken = tokenRes.data.token;

    // 2) Geçersiz token — bağlantı reddedilmeli
    const badSocket = ioClient(`${BASE}/broadcast`, { auth: { bridgeToken: "gecersiz-xyz" }, transports: ["websocket"], reconnection: false, forceNew: true });
    sockets.push(badSocket);
    const badConnectError = await new Promise((resolve) => {
      badSocket.once("connect_error", (err) => resolve(err));
      badSocket.once("connect", () => resolve(null));
      setTimeout(() => resolve("timeout"), 5000);
    });
    ok("geçersiz bridge token reddedildi", !!badConnectError && badConnectError !== "timeout", String(badConnectError));

    // 3) Geçerli token — bağlanmalı, DB CONNECTED olmalı
    const bridgeSocket = ioClient(`${BASE}/broadcast`, { auth: { bridgeToken }, transports: ["websocket"], reconnection: false, forceNew: true });
    sockets.push(bridgeSocket);
    await new Promise((resolve, reject) => {
      bridgeSocket.once("connect", resolve);
      bridgeSocket.once("connect_error", reject);
      setTimeout(() => reject(new Error("bağlantı zaman aşımı")), 5000);
    });
    ok("geçerli bridge token ile bağlanıldı", bridgeSocket.connected, "");

    await waitFor(async () => {
      const r = await axios.get(`${BASE}/api/broadcast/tournaments/${tournament.id}/obs-bridges`, auth);
      const b = r.data.bridges.find((x) => x.id === bridgeId);
      return b?.connectionStatus === "CONNECTED" ? b : null;
    });
    ok("bağlanınca DB'de CONNECTED oldu", true, "");

    // 4) Heartbeat — sahne/kaynak listesi + OBS sürümü DB'ye yansımalı
    bridgeSocket.emit("bridge:heartbeat", {
      obsConnected: true, obsVersion: "30.0.0", bridgeVersion: "1.0.0",
      scenes: ["Master", "Live Gameplay"], sources: ["Kill Feed", "Team HUD"],
    });
    const afterHb = await waitFor(async () => {
      const r = await axios.get(`${BASE}/api/broadcast/tournaments/${tournament.id}/obs-bridges`, auth);
      const b = r.data.bridges.find((x) => x.id === bridgeId);
      return b?.scenes?.length ? b : null;
    });
    ok("heartbeat sahne/kaynak listesini günceller", JSON.stringify(afterHb.scenes) === JSON.stringify(["Master", "Live Gameplay"]) && afterHb.obsVersion === "30.0.0", JSON.stringify(afterHb));

    // 5) Komut relay — bridge tarafında sahte bir handler, backend REST'ten geleni alıp ack eder
    bridgeSocket.on("bridge:command", ({ command, params }, ack) => {
      ack({ success: true, echo: { command, params } });
    });
    const cmdRes = await axios.post(`${BASE}/api/broadcast/obs-bridges/${bridgeId}/command`, { command: "switchScene", params: { sceneName: "Live Gameplay" } }, auth);
    ok("komut relay başarılı", cmdRes.data.success && cmdRes.data.response?.echo?.command === "switchScene", JSON.stringify(cmdRes.data));

    // 6) Bağlı olmayan bir bridge'e komut → 409 (timeout beklenmeden hemen)
    const tokenRes2 = await axios.post(`${BASE}/api/broadcast/tournaments/${tournament.id}/obs-bridge-token`, { label: "bağlanmamış" }, auth);
    try {
      await axios.post(`${BASE}/api/broadcast/obs-bridges/${tokenRes2.data.id}/command`, { command: "switchScene", params: {} }, auth);
      ok("bağlı olmayan bridge'e komut reddedilir", false, "istek başarılı oldu, reddedilmeliydi");
    } catch (e) {
      ok("bağlı olmayan bridge'e komut reddedilir", e.response?.status === 409, `status=${e.response?.status}`);
    }

    // 7) Token iptal edilince bağlantı kesilse bile (test amaçlı doğrudan) yeni bağlantı reddedilmeli
    await axios.delete(`${BASE}/api/broadcast/tournaments/${tournament.id}/obs-bridges/${bridgeId}`, auth);
    const revokedSocket = ioClient(`${BASE}/broadcast`, { auth: { bridgeToken }, transports: ["websocket"], reconnection: false, forceNew: true });
    sockets.push(revokedSocket);
    const revokedConnectError = await new Promise((resolve) => {
      revokedSocket.once("connect_error", (err) => resolve(err));
      revokedSocket.once("connect", () => resolve(null));
      setTimeout(() => resolve("timeout"), 5000);
    });
    ok("iptal edilen bridge token reddedilir", !!revokedConnectError && revokedConnectError !== "timeout", String(revokedConnectError));
  } finally {
    sockets.forEach((s) => s.disconnect());
  }

  assertAllPassed(results);
}, 30000);
