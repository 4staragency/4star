// 4WOS yayın motoru — İkinci tur Faz H (Raporlama, yayın motoru v2 şartnamesi bölüm
// 40). broadcastFazE.test.js ile AYNI HTTP entegrasyon deseni. Yeni bir veri
// kaynağı yok — mevcut BroadcastMatchPlayer/BroadcastMatchEvent/AdminLog'dan
// türetilen kill/ceza/audit raporlarının JSON+CSV çıktısı doğrulanır.
const axios = require("axios");
const prisma = require("../lib/prisma");
const { BASE, authHeader, makeUid, makeRecorder, assertAllPassed } = require("./integrationHelpers");

const uid = makeUid("bfazH");

test("4WOS yayın motoru Faz H — kill/ceza/audit raporları (JSON+CSV)", async () => {
  const { results, ok } = makeRecorder();

  const gameId = uid("game");
  await prisma.game.create({ data: { id: gameId, name: gameId, slug: gameId } });
  const tId = uid("tournament");
  await prisma.tournament.create({ data: { id: tId, name: tId, slug: tId, gameId, startDate: new Date() } });
  const actor = await prisma.user.create({ data: { id: uid(), username: uid(), email: `${uid()}@test.local`, password: "x", role: "SUPER_ADMIN" } });
  const auth = authHeader(actor);

  const matchRes = await axios.post(`${BASE}/api/broadcast/tournaments/${tId}/matches`, { matchNo: 1 }, auth);
  const matchId = matchRes.data.match.id;
  const team = await prisma.team.create({ data: { id: uid("team"), name: uid("t1"), slug: uid("slug") } });
  const teamRes = await axios.post(`${BASE}/api/broadcast/matches/${matchId}/teams`, { teamId: team.id }, auth);
  const matchTeamId = teamRes.data.matchTeam.id;
  await axios.post(`${BASE}/api/broadcast/matches/${matchId}/teams/${matchTeamId}/players`, { nickname: "Oyuncu1" }, auth);

  await axios.post(`${BASE}/api/broadcast/matches/${matchId}/events`, { eventType: "KILL", killerTeamId: matchTeamId }, auth);
  await axios.post(`${BASE}/api/broadcast/matches/${matchId}/events`, {
    eventType: "PENALTY", teamId: matchTeamId, reason: "Gecikme cezası", penaltyPoints: 5,
  }, auth);

  // ── Kill/Hasar raporu (JSON) — takım bazlı, kills BroadcastMatchTeam.kills'ten ──
  const killsJson = await axios.get(`${BASE}/api/broadcast/tournaments/${tId}/reports/kills`, auth);
  ok("kill raporu takım satırı içeriyor ve kill sayısı doğru", killsJson.data.rows.some((r) => r.matchNo === 1 && r.kills === 1), JSON.stringify(killsJson.data.rows));

  // ── Kill/Hasar raporu (CSV) ──
  const killsCsv = await axios.get(`${BASE}/api/broadcast/tournaments/${tId}/reports/kills`, { ...auth, params: { format: "csv" } });
  ok("kill raporu CSV içerik tipiyle döner", killsCsv.headers["content-type"]?.includes("text/csv"), killsCsv.headers["content-type"]);
  ok("kill raporu CSV başlık satırı doğru", killsCsv.data.split("\r\n")[0] === "Maç,Takım,Kill,Kill Puanı,Toplam Hasar,Toplam Asist,Toplam Puan", killsCsv.data.split("\r\n")[0]);

  // ── Ceza/DQ/WO raporu ──
  const penaltiesJson = await axios.get(`${BASE}/api/broadcast/tournaments/${tId}/reports/penalties`, auth);
  ok("ceza raporu PENALTY satırı içeriyor", penaltiesJson.data.rows.some((r) => r.type === "PENALTY" && r.reason === "Gecikme cezası"), JSON.stringify(penaltiesJson.data.rows));

  // ── Audit raporu ──
  const auditJson = await axios.get(`${BASE}/api/broadcast/tournaments/${tId}/reports/audit`, auth);
  ok("audit raporu maç oluşturma logunu içeriyor", auditJson.data.rows.some((r) => r.action === "BROADCAST_MATCH_CREATE"), JSON.stringify(auditJson.data.rows.map((r) => r.action)));

  // ── Yetkisiz kullanıcı reddedilir (broadcast.view_logs yok) ──
  const outsider = await prisma.user.create({ data: { id: uid(), username: uid(), email: `${uid()}@test.local`, password: "x", role: "USER" } });
  try {
    await axios.get(`${BASE}/api/broadcast/tournaments/${tId}/reports/kills`, authHeader(outsider));
    ok("org üyesi olmayan kullanıcı raporlara erişemez (reddedilmeli)", false, "istek başarılı oldu");
  } catch (e) {
    ok("org üyesi olmayan kullanıcı raporlara erişemez (reddedilmeli)", e.response?.status === 403, `status=${e.response?.status}`);
  }

  assertAllPassed(results);
}, 30000);
