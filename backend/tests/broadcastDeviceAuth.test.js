// Masaüstü uygulaması Uygulaması — Faz M-A (birleşik cihaz eşleştirme).
// broadcastObsBridge.integration.test.js ile AYNI altyapı (gerçek sunucu +
// socket.io-client) — device secret auth, heartbeat, komut relay (ack+timeout),
// iptal edilen/geçersiz secret reddi, VE collector/events'in device secret'ı
// da (eski collector token'a EK olarak) kabul ettiği test edilir.
const axios = require("axios");
const { io: ioClient } = require("socket.io-client");
const prisma = require("../lib/prisma");
const { BASE, authHeader, makeUid, makeRecorder, assertAllPassed } = require("./integrationHelpers");

const uid = makeUid("bdev");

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

test("Masaüstü uygulaması — cihaz secret auth, heartbeat, komut relay, collector/events ile ortak kullanım, iptal/geçersiz secret reddi", async () => {
  const { results, ok } = makeRecorder();
  const sockets = [];

  try {
    const org = await prisma.organization.create({ data: { id: uid(), name: uid(), slug: uid(), contactEmail: `${uid()}@test.local`, status: "ACTIVE" } });
    const game = await prisma.game.create({ data: { id: uid(), name: uid(), slug: uid() } });
    const tournament = await prisma.tournament.create({
      data: { id: uid(), name: "Device Test", slug: uid(), gameId: game.id, organizationId: org.id, startDate: new Date() },
    });
    const admin = await prisma.user.create({ data: { id: uid(), username: uid(), email: `${uid()}@test.local`, password: "x", role: "SUPER_ADMIN" } });
    const auth = authHeader(admin);

    // 1) Cihaz eşleştirme kodu üretimi
    const issueRes = await axios.post(`${BASE}/api/broadcast/tournaments/${tournament.id}/devices`, { label: "test-desktop" }, auth);
    ok("cihaz eşleştirme kodu üretildi", issueRes.data.success && !!issueRes.data.secret, JSON.stringify(issueRes.data));
    const deviceId = issueRes.data.id;
    const deviceSecret = issueRes.data.secret;

    const listAfterIssue = await axios.get(`${BASE}/api/broadcast/tournaments/${tournament.id}/devices`, auth);
    ok("yeni cihaz PENDING durumunda listede", listAfterIssue.data.devices.find((d) => d.id === deviceId)?.status === "PENDING", JSON.stringify(listAfterIssue.data.devices));

    // 2) Geçersiz secret — bağlantı reddedilmeli
    const badSocket = ioClient(`${BASE}/broadcast`, { auth: { deviceSecret: "gecersiz-xyz" }, transports: ["websocket"], reconnection: false, forceNew: true });
    sockets.push(badSocket);
    const badConnectError = await new Promise((resolve) => {
      badSocket.once("connect_error", (err) => resolve(err));
      badSocket.once("connect", () => resolve(null));
      setTimeout(() => resolve("timeout"), 5000);
    });
    ok("geçersiz cihaz secret'ı reddedilir", !!badConnectError && badConnectError !== "timeout", String(badConnectError));

    // 3) Geçerli secret — bağlanmalı, DB PAIRED olmalı
    const deviceSocket = ioClient(`${BASE}/broadcast`, { auth: { deviceSecret, hostname: "TEST-PC" }, transports: ["websocket"], reconnection: false, forceNew: true });
    sockets.push(deviceSocket);
    await new Promise((resolve, reject) => {
      deviceSocket.once("connect", resolve);
      deviceSocket.once("connect_error", reject);
      setTimeout(() => reject(new Error("bağlantı zaman aşımı")), 5000);
    });
    ok("geçerli cihaz secret'ıyla bağlanıldı", deviceSocket.connected, "");

    const afterConnect = await waitFor(async () => {
      const r = await axios.get(`${BASE}/api/broadcast/tournaments/${tournament.id}/devices`, auth);
      const d = r.data.devices.find((x) => x.id === deviceId);
      return d?.status === "PAIRED" ? d : null;
    });
    ok("bağlanınca PENDING->PAIRED geçişi oldu", afterConnect.status === "PAIRED", JSON.stringify(afterConnect));

    // 4) Heartbeat — obsConnected/collectorConnected/deviceVersion DB'ye yansımalı
    deviceSocket.emit("device:heartbeat", { obsConnected: true, collectorConnected: true, deviceVersion: "1.0.0", hostname: "TEST-PC" });
    const afterHb = await waitFor(async () => {
      const r = await axios.get(`${BASE}/api/broadcast/tournaments/${tournament.id}/devices`, auth);
      const d = r.data.devices.find((x) => x.id === deviceId);
      return d?.deviceVersion ? d : null;
    });
    ok("heartbeat durum bilgisini günceller", afterHb.obsConnected === true && afterHb.collectorConnected === true, JSON.stringify(afterHb));

    // 5) Komut relay — cihaz tarafında sahte bir handler, backend REST'ten geleni alıp ack eder
    deviceSocket.on("bridge:command", ({ command, params }, ack) => ack({ success: true, echo: { command, params } }));
    const cmdRes = await axios.post(`${BASE}/api/broadcast/devices/${deviceId}/command`, { command: "switchScene", params: { sceneName: "Live" } }, auth);
    ok("komut relay başarılı", cmdRes.data.success && cmdRes.data.response?.echo?.command === "switchScene", JSON.stringify(cmdRes.data));

    // 6) collector/events — AYNI device secret'ı Bearer token olarak da kabul edilmeli
    const matchRes = await axios.post(`${BASE}/api/broadcast/tournaments/${tournament.id}/matches`, { matchNo: 1 }, auth);
    const matchId = matchRes.data.match.id;
    const eventRes = await axios.post(
      `${BASE}/api/broadcast/matches/${matchId}/collector/events`,
      { events: [{ eventType: "MATCH_STARTED", sourceEventId: uid("evt"), payload: {} }] },
      { headers: { Authorization: `Bearer ${deviceSecret}` } }
    );
    ok("collector/events device secret'ını Bearer olarak kabul eder", eventRes.data.success === true, JSON.stringify(eventRes.data));

    // 7) İptal edilen cihaz — yeni bağlantı reddedilmeli
    await axios.delete(`${BASE}/api/broadcast/tournaments/${tournament.id}/devices/${deviceId}`, auth);
    const revokedSocket = ioClient(`${BASE}/broadcast`, { auth: { deviceSecret }, transports: ["websocket"], reconnection: false, forceNew: true });
    sockets.push(revokedSocket);
    const revokedConnectError = await new Promise((resolve) => {
      revokedSocket.once("connect_error", (err) => resolve(err));
      revokedSocket.once("connect", () => resolve(null));
      setTimeout(() => resolve("timeout"), 5000);
    });
    ok("iptal edilen cihaz secret'ı reddedilir", !!revokedConnectError && revokedConnectError !== "timeout", String(revokedConnectError));
  } finally {
    sockets.forEach((s) => s.disconnect());
  }

  assertAllPassed(results);
}, 30000);
