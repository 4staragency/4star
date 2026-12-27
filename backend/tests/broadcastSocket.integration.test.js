// Aşama 10 — Broadcast Engine socket/event testi. Önceden HİÇ yoktu (sadece
// REST üzerinden dolaylı doğrulama vardı). Gerçek sunucuya (tests/testServer.js,
// broadcastApi.integration.test.js ile AYNI altyapı) socket.io-client ile
// bağlanır: overlay token doğrulaması, kill event'i sonrası killfeed:add +
// leaderboard:update yayınlandığını, ve yetkisiz/geçersiz token'ın
// reddedildiğini doğrular.
const axios = require("axios");
const { io: ioClient } = require("socket.io-client");
const prisma = require("../lib/prisma");
const { BASE, authHeader, makeUid, makeRecorder, assertAllPassed } = require("./integrationHelpers");

const uid = makeUid("bsock");

function waitForEvent(socket, eventName, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`"${eventName}" eventi ${timeoutMs}ms içinde gelmedi`)), timeoutMs);
    socket.once(eventName, (payload) => { clearTimeout(timer); resolve(payload); });
  });
}

test("4WOS yayın Socket — overlay token ile bağlan, kill event sonrası killfeed:add + leaderboard:update al, geçersiz token reddedilir", async () => {
  const { results, ok } = makeRecorder();
  const sockets = [];

  try {
    const org = await prisma.organization.create({ data: { id: uid(), name: uid(), slug: uid(), contactEmail: `${uid()}@test.local`, status: "ACTIVE" } });
    // Aşama 5 plan-gate'i: overlay token üretimi Pro/Pro Max gerektirir.
    const game = await prisma.game.create({ data: { id: uid(), name: uid(), slug: uid() } });
    const tournament = await prisma.tournament.create({
      data: { id: uid(), name: "Socket Test Turnuva", slug: uid(), gameId: game.id, organizationId: org.id, startDate: new Date() },
    });
    const admin = await prisma.user.create({
      data: { id: uid(), username: uid(), email: `${uid()}@test.local`, password: "x", role: "SUPER_ADMIN" },
    });
    const team1 = await prisma.team.create({ data: { id: uid(), name: uid(), slug: uid() } });
    const team2 = await prisma.team.create({ data: { id: uid(), name: uid(), slug: uid() } });
    const auth = authHeader(admin);

    const matchRes = await axios.post(`${BASE}/api/broadcast/tournaments/${tournament.id}/matches`, { matchNo: 1, totalMatches: 1 }, auth);
    const matchId = matchRes.data.match.id;
    const t1Res = await axios.post(`${BASE}/api/broadcast/matches/${matchId}/teams`, { teamId: team1.id }, auth);
    const t2Res = await axios.post(`${BASE}/api/broadcast/matches/${matchId}/teams`, { teamId: team2.id }, auth);
    const matchTeam1Id = t1Res.data.matchTeam.id;
    const matchTeam2Id = t2Res.data.matchTeam.id;
    await axios.post(`${BASE}/api/broadcast/matches/${matchId}/start`, { force: true }, auth);

    const tokenRes = await axios.post(`${BASE}/api/broadcast/tournaments/${tournament.id}/overlay-token`, { label: "socket-test" }, auth);
    ok("overlay token üretildi", tokenRes.data.success && !!tokenRes.data.token, JSON.stringify(tokenRes.data));
    const overlayToken = tokenRes.data.token;

    // 1) Geçersiz token — bağlantı reddedilmeli (connect_error)
    const badSocket = ioClient(`${BASE}/broadcast`, { query: { token: "gecersiz-token-xyz" }, transports: ["websocket"], reconnection: false, forceNew: true });
    sockets.push(badSocket);
    const badConnectError = await new Promise((resolve) => {
      badSocket.once("connect_error", (err) => resolve(err));
      badSocket.once("connect", () => resolve(null));
      setTimeout(() => resolve("timeout"), 5000);
    });
    ok("geçersiz overlay token reddedildi", !!badConnectError && badConnectError !== "timeout", String(badConnectError));

    // 2) Geçerli overlay token — bağlanabilmeli ve otomatik odaya katılmalı
    const socket = ioClient(`${BASE}/broadcast`, { query: { token: overlayToken }, transports: ["websocket"], reconnection: false, forceNew: true });
    sockets.push(socket);
    await new Promise((resolve, reject) => {
      socket.once("connect", resolve);
      socket.once("connect_error", reject);
      setTimeout(() => reject(new Error("bağlantı zaman aşımı")), 5000);
    });
    ok("geçerli overlay token ile bağlanıldı", socket.connected, "");

    // 3) Kill event tetikle, killfeed:add + leaderboard:update geldiğini doğrula
    const killfeedPromise = waitForEvent(socket, "killfeed:add");
    const leaderboardPromise = waitForEvent(socket, "leaderboard:update");

    const killRes = await axios.post(`${BASE}/api/broadcast/matches/${matchId}/events`,
      { eventType: "KILL", killerTeamId: matchTeam1Id, victimTeamId: matchTeam2Id }, auth);
    ok("kill event REST üzerinden işlendi", killRes.data.success, JSON.stringify(killRes.data));

    const killfeedPayload = await killfeedPromise;
    ok("killfeed:add socket üzerinden geldi", killfeedPayload.matchId === matchId && killfeedPayload.killerTeamId === matchTeam1Id, JSON.stringify(killfeedPayload));

    const leaderboardPayload = await leaderboardPromise;
    ok("leaderboard:update socket üzerinden geldi", leaderboardPayload.matchId === matchId && Array.isArray(leaderboardPayload.standings), JSON.stringify(leaderboardPayload));
    const t1InBoard = leaderboardPayload.standings.find((s) => s.id === matchTeam1Id);
    ok("leaderboard'da güncel kill sayısı doğru", t1InBoard?.kills === 1, JSON.stringify(t1InBoard));

    // 4) scene:change de aynı kanaldan gelir (TAKE akışı) — Program/Preview ayrımı canlı doğrulanır
    await axios.patch(`${BASE}/api/broadcast/matches/${matchId}/live-state`, { previewScene: "live" }, auth);
    const scenePromise = waitForEvent(socket, "scene:change");
    const takeRes = await axios.post(`${BASE}/api/broadcast/matches/${matchId}/take`, {}, auth);
    ok("take başarılı", takeRes.data.success, JSON.stringify(takeRes.data));
    const scenePayload = await scenePromise;
    ok("scene:change socket üzerinden geldi", scenePayload.activeScene === "live", JSON.stringify(scenePayload));
  } finally {
    sockets.forEach((s) => s.disconnect());
  }

  assertAllPassed(results);
}, 30000);
