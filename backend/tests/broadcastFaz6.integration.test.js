// 4WOS yayın motoru — Faz 6 (Sponsor raporlama + tema versiyonlama + replay
// buffer, yayın motoru şartnamesi madde 14/16/17). broadcastCollector/ObsBridge
// integration testleriyle AYNI desen (ok/assertAllPassed, gerçek socket.io-client).
const axios = require("axios");
const { io: ioClient } = require("socket.io-client");
const prisma = require("../lib/prisma");
const { BASE, FRONTEND_ORIGIN, authHeader, makeUid, makeRecorder, assertAllPassed } = require("./integrationHelpers");

const uid = makeUid("bfaz6");
// Overlay sayfaları GERÇEK bir tarayıcıda çalışır ve fetch() cross-origin
// isteklerde Origin header'ını otomatik ekler — Node'un axios'u eklemediği
// için burada elle simüle ediyoruz (csrf.js Origin/Referer/X-Requested-With
// hiçbiri yoksa şüpheli sayıp 403 döner, gerçek tarayıcı davranışını
// yansıtmak test'in görevi, endpoint'i CSRF'den muaf tutmak değil).
const overlayHeaders = { headers: { Origin: FRONTEND_ORIGIN } };

async function makeOrgTournament() {
  const game = await prisma.game.create({ data: { id: uid(), name: uid(), slug: uid() } });
  const org = await prisma.organization.create({ data: { id: uid(), name: uid(), slug: uid(), contactEmail: `${uid()}@test.local`, status: "ACTIVE" } });
  const tournament = await prisma.tournament.create({ data: { id: uid(), name: "Faz6 Test", slug: uid(), gameId: game.id, organizationId: org.id, startDate: new Date() } });
  const actor = await prisma.user.create({ data: { id: uid(), username: uid(), email: `${uid()}@test.local`, password: "x", role: "SUPER_ADMIN" } });
  return { org, tournament, actorAuth: authHeader(actor) };
}

test("4WOS yayın motoru Faz 6 — sponsor raporlama, tema versiyonlama, replay buffer capture", async () => {
  const { results, ok } = makeRecorder();
  const sockets = [];

  try {
    const { org, tournament, actorAuth } = await makeOrgTournament();
    const { org: otherOrg, tournament: otherTournament, actorAuth: otherAuth } = await makeOrgTournament();

    // ── Sponsor raporlama ────────────────────────────────────────────────
    const sponsorRes = await axios.post(`${BASE}/api/broadcast/organizations/${org.id}/sponsors`, { name: "Test Sponsor" }, actorAuth);
    const sponsorId = sponsorRes.data.sponsor.id;
    const tokenRes = await axios.post(`${BASE}/api/broadcast/tournaments/${tournament.id}/overlay-token`, { label: "sponsor-test" }, actorAuth);
    const overlayToken = tokenRes.data.token;

    const impRes = await axios.post(`${BASE}/api/broadcast/sponsors/${sponsorId}/impression`, { token: overlayToken, sceneKey: "live" }, overlayHeaders);
    ok("Geçerli overlay token ile gösterim kaydedildi", impRes.data.success, JSON.stringify(impRes.data));

    try {
      await axios.post(`${BASE}/api/broadcast/sponsors/${sponsorId}/impression`, { token: "gecersiz-xyz" }, overlayHeaders);
      ok("Geçersiz token reddedilir", false, "istek başarılı oldu, reddedilmeliydi");
    } catch (e) {
      ok("Geçersiz token reddedilir", e.response?.status === 401, `status=${e.response?.status}`);
    }

    const otherTokenRes = await axios.post(`${BASE}/api/broadcast/tournaments/${otherTournament.id}/overlay-token`, {}, otherAuth);
    try {
      await axios.post(`${BASE}/api/broadcast/sponsors/${sponsorId}/impression`, { token: otherTokenRes.data.token }, overlayHeaders);
      ok("Başka org'un token'ı reddedilir", false, "istek başarılı oldu, reddedilmeliydi");
    } catch (e) {
      ok("Başka org'un token'ı reddedilir", e.response?.status === 403, `status=${e.response?.status}`);
    }

    const reportRes = await axios.get(`${BASE}/api/broadcast/organizations/${org.id}/sponsors/${sponsorId}/impressions`, actorAuth);
    ok("Rapor ucu 1 gösterim gösteriyor", reportRes.data.impressionCount === 1 && reportRes.data.recent.length === 1, JSON.stringify(reportRes.data));

    // ── Tema versiyonlama ─────────────────────────────────────────────────
    const put1 = await axios.put(`${BASE}/api/broadcast/tournaments/${tournament.id}/theme`, { primaryColor: "#111111" }, actorAuth);
    ok("İlk PUT versiyon 1 oluşturdu", put1.data.version === 1, JSON.stringify(put1.data));

    const put2 = await axios.put(`${BASE}/api/broadcast/tournaments/${tournament.id}/theme`, { primaryColor: "#222222" }, actorAuth);
    ok("İkinci PUT versiyon 2 oluşturdu", put2.data.version === 2 && put2.data.theme.primaryColor === "#222222", JSON.stringify(put2.data));

    const versionsRes = await axios.get(`${BASE}/api/broadcast/tournaments/${tournament.id}/theme/versions`, actorAuth);
    ok("2 versiyon listelendi (yeni→eski)", versionsRes.data.versions.length === 2 && versionsRes.data.versions[0].version === 2, JSON.stringify(versionsRes.data.versions));

    const v1 = versionsRes.data.versions.find((v) => v.version === 1);
    const restoreRes = await axios.post(`${BASE}/api/broadcast/tournaments/${tournament.id}/theme/versions/${v1.id}/restore`, {}, actorAuth);
    ok("v1'e dönüldü, canlı tema #111111 oldu", restoreRes.data.theme.primaryColor === "#111111" && restoreRes.data.version === 3, JSON.stringify(restoreRes.data));

    // ── Replay Buffer (OBS Bridge üzerinden) ────────────────────────────
    const matchRes = await axios.post(`${BASE}/api/broadcast/tournaments/${tournament.id}/matches`, { matchNo: 1 }, actorAuth);
    const matchId = matchRes.data.match.id;
    const markerRes = await axios.post(`${BASE}/api/broadcast/matches/${matchId}/replay-markers`, { timecodeSeconds: 30, eventType: "CLUTCH", description: "test" }, actorAuth);
    const markerId = markerRes.data.clip.id;

    try {
      await axios.post(`${BASE}/api/broadcast/matches/${matchId}/replay-markers/${markerId}/capture`, {}, actorAuth);
      ok("Bağlı bridge yokken capture reddedilir", false, "istek başarılı oldu, reddedilmeliydi");
    } catch (e) {
      ok("Bağlı bridge yokken capture reddedilir", e.response?.status === 409, `status=${e.response?.status}`);
    }

    // ── 2026-12-20: yayına al / düzenle / sil / kaldır → ekrana an + liste gider ──
    const screen = ioClient(`${BASE}/broadcast`, { query: { token: overlayToken }, transports: ["websocket"], reconnection: false, forceNew: true });
    sockets.push(screen);
    await new Promise((resolve, reject) => { screen.once("connect", resolve); screen.once("connect_error", reject); });
    const markers = `${BASE}/api/broadcast/matches/${matchId}/replay-markers`;
    const pushed = async (call) => {
      let timer;
      const got = new Promise((resolve, reject) => {
        timer = setTimeout(() => reject(new Error("replay:trigger gelmedi")), 5000);
        screen.once("replay:trigger", (p) => { clearTimeout(timer); resolve(p); });
      });
      const [p] = await Promise.all([got, call()]);
      return { clip: p.clip?.id || null, list: p.highlights.map((h) => h.id), raw: p };
    };
    const second = (await axios.post(markers, { timecodeSeconds: 10, eventType: "WIPE" }, actorAuth)).data.clip.id;
    let ev = await pushed(() => axios.post(`${markers}/${markerId}/trigger`, {}, actorAuth));
    ok("Yayına al: an + yalnız yayına alınanlar", ev.clip === markerId && ev.list.join() === markerId, JSON.stringify(ev));
    ev = await pushed(() => axios.post(`${markers}/${second}/trigger`, {}, actorAuth));
    ok("İkinci an: liste maç zamanına göre", ev.clip === second && ev.list.join() === [second, markerId].join(), JSON.stringify(ev));
    ev = await pushed(() => axios.patch(`${markers}/${markerId}`, { eventType: "HEADSHOT" }, actorAuth));
    ok("Listedeki eski an düzenlenince ekrandaki an değişmez", ev.clip === second && ev.raw.highlights[1].eventType === "HEADSHOT", JSON.stringify(ev));
    ev = await pushed(() => axios.delete(`${markers}/${second}`, actorAuth));
    ok("Ekrandaki an silinince önceki döner", ev.clip === markerId && ev.list.join() === markerId, JSON.stringify(ev));
    ev = await pushed(() => axios.post(`${markers}/clear`, {}, actorAuth));
    ok("Ekrandan kaldır: an ve liste boş", ev.clip === null && ev.list.length === 0, JSON.stringify(ev));

    const bridgeTokenRes =await axios.post(`${BASE}/api/broadcast/tournaments/${tournament.id}/obs-bridge-token`, { label: "replay-test" }, actorAuth);
    const bridgeSocket = ioClient(`${BASE}/broadcast`, { auth: { bridgeToken: bridgeTokenRes.data.token }, transports: ["websocket"], reconnection: false, forceNew: true });
    sockets.push(bridgeSocket);
    await new Promise((resolve, reject) => {
      bridgeSocket.once("connect", resolve);
      bridgeSocket.once("connect_error", reject);
      setTimeout(() => reject(new Error("bağlantı zaman aşımı")), 5000);
    });
    bridgeSocket.on("bridge:command", ({ command }, ack) => {
      if (command === "saveReplayBuffer") ack({ success: true, result: { savedReplayPath: "C:\\replays\\test-clip.mp4" } });
      else ack({ success: false, message: "beklenmeyen komut" });
    });

    // Bağlantı sonrası DB CONNECTED olması bir tık zaman alabilir.
    await new Promise((r) => setTimeout(r, 300));

    const captureRes = await axios.post(`${BASE}/api/broadcast/matches/${matchId}/replay-markers/${markerId}/capture`, {}, actorAuth);
    ok("Bridge bağlıyken capture başarılı, videoPath set edildi", captureRes.data.success && captureRes.data.clip.videoPath === "C:\\replays\\test-clip.mp4", JSON.stringify(captureRes.data));
  } finally {
    sockets.forEach((s) => s.disconnect());
  }

  assertAllPassed(results);
}, 30000);
