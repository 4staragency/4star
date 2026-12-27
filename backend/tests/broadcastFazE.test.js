// 4WOS yayın motoru — İkinci tur Faz E (Player Camera PIP, yayın motoru v2
// spec bölüm 25). broadcastFazB.test.js ile AYNI HTTP entegrasyon deseni.
const axios = require("axios");
const prisma = require("../lib/prisma");
const { BASE, authHeader, makeUid, makeRecorder, assertAllPassed } = require("./integrationHelpers");

const uid = makeUid("bfazE");

test("4WOS yayın motoru Faz E — Player Camera PIP CRUD + validasyon + liveState yansıması", async () => {
  const { results, ok } = makeRecorder();

  const gameId = uid("game");
  await prisma.game.create({ data: { id: gameId, name: gameId, slug: gameId } });
  const tId = uid("tournament");
  await prisma.tournament.create({ data: { id: tId, name: tId, slug: tId, gameId, startDate: new Date() } });
  const actor = await prisma.user.create({ data: { id: uid(), username: uid(), email: `${uid()}@test.local`, password: "x", role: "SUPER_ADMIN" } });
  const auth = authHeader(actor);

  const matchRes = await axios.post(`${BASE}/api/broadcast/tournaments/${tId}/matches`, { matchNo: 1 }, auth);
  const matchId = matchRes.data.match.id;

  // ── Geçersiz sourceType reddedilir ──
  try {
    await axios.post(`${BASE}/api/broadcast/matches/${matchId}/camera-sources`, { label: "P1", sourceType: "BOGUS" }, auth);
    ok("geçersiz sourceType reddedilir", false, "istek başarılı oldu");
  } catch (e) {
    ok("geçersiz sourceType reddedilir", e.response?.status === 400, `status=${e.response?.status}`);
  }

  // ── BROWSER_URL için http(s) olmayan url reddedilir ──
  try {
    await axios.post(`${BASE}/api/broadcast/matches/${matchId}/camera-sources`, { label: "P1", sourceType: "BROWSER_URL", url: "javascript:alert(1)" }, auth);
    ok("BROWSER_URL için http(s) olmayan url reddedilir", false, "istek başarılı oldu");
  } catch (e) {
    ok("BROWSER_URL için http(s) olmayan url reddedilir", e.response?.status === 400, `status=${e.response?.status}`);
  }

  // ── Geçerli BROWSER_URL kaynağı oluşturulur ──
  const createRes = await axios.post(`${BASE}/api/broadcast/matches/${matchId}/camera-sources`, {
    label: "Oyuncu1", sourceType: "BROWSER_URL", url: "https://example.com/cam1", posXPct: 0.6, posYPct: 0.5, scalePct: 0.2,
  }, auth);
  ok("kamera kaynağı oluşturuldu", createRes.data.cameraSource.sourceType === "BROWSER_URL", JSON.stringify(createRes.data));
  const sourceId = createRes.data.cameraSource.id;

  // ── SRT gibi stub tip de kabul edilir (sadece kayıt, dürüstlük notu — gerçek bağlantı yok) ──
  const stubRes = await axios.post(`${BASE}/api/broadcast/matches/${matchId}/camera-sources`, { label: "Oyuncu2", sourceType: "SRT" }, auth);
  ok("stub tip (SRT) kabul edilir (sadece metadata)", stubRes.data.cameraSource.sourceType === "SRT", JSON.stringify(stubRes.data));

  // ── Maçın canlı durumunda (admin GET) her iki aktif kaynak da görünür ──
  const stateRes1 = await axios.get(`${BASE}/api/broadcast/matches/${matchId}`, auth);
  ok("liveState.cameraSources'ta 2 aktif kaynak var", stateRes1.data.match.cameraSources.length === 2, JSON.stringify(stateRes1.data.match.cameraSources));

  // ── isActive=false yapılınca liveState'ten düşer ──
  await axios.patch(`${BASE}/api/broadcast/matches/${matchId}/camera-sources/${sourceId}`, { isActive: false }, auth);
  const stateRes2 = await axios.get(`${BASE}/api/broadcast/matches/${matchId}`, auth);
  ok("devre dışı bırakılan kaynak liveState'ten düşer", stateRes2.data.match.cameraSources.length === 1, JSON.stringify(stateRes2.data.match.cameraSources));

  // ── Geçersiz posXPct (aralık dışı) reddedilir ──
  try {
    await axios.patch(`${BASE}/api/broadcast/matches/${matchId}/camera-sources/${sourceId}`, { posXPct: 5 }, auth);
    ok("aralık dışı posXPct reddedilir", false, "istek başarılı oldu");
  } catch (e) {
    ok("aralık dışı posXPct reddedilir", e.response?.status === 400, `status=${e.response?.status}`);
  }

  // ── Silme ──
  await axios.delete(`${BASE}/api/broadcast/matches/${matchId}/camera-sources/${sourceId}`, auth);
  const listRes = await axios.get(`${BASE}/api/broadcast/matches/${matchId}/camera-sources`, auth);
  ok("silinen kaynak listede kalmıyor", listRes.data.cameraSources.length === 1, JSON.stringify(listRes.data.cameraSources));

  assertAllPassed(results);
}, 30000);
