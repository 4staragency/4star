// 4WOS yayın motoru — Faz 2 (Data Collector). Collector token ile
// girişsiz (cookie/JWT olmadan) event ingest/heartbeat uçlarının HTTP
// entegrasyon testi. broadcastPermissionsDelegation.integration.test.js ile
// AYNI desen (ok/assertAllPassed).
const axios = require("axios");
const prisma = require("../lib/prisma");
const { BASE, authHeader, makeUid, makeRecorder, assertAllPassed , grantAllBroadcastPermissions } = require("./integrationHelpers");

const uid = makeUid("bcol");

async function makeActivatedOrgTournament() {
  const game = await prisma.game.create({ data: { id: uid(), name: uid(), slug: uid() } });
  const org = await prisma.organization.create({
    data: { id: uid(), name: uid(), slug: uid(), contactEmail: `${uid()}@test.local`, status: "ACTIVE" },
  });
  const tournament = await prisma.tournament.create({
    data: { id: uid(), name: "Collector Test", slug: uid(), gameId: game.id, organizationId: org.id, startDate: new Date() },
  });
  const owner = await prisma.user.create({ data: { id: uid(), username: uid(), email: `${uid()}@test.local`, password: "x", role: "ADMIN" } });
  await prisma.orgMember.create({ data: { id: uid(), orgId: org.id, userId: owner.id, role: "OWNER" } });
  await grantAllBroadcastPermissions(prisma, org.id, owner.id); // 4WOS: aktivasyon anahtarı yok, izinler doğrudan verilir
  return { org, tournament, owner, ownerAuth: authHeader(owner) };
}

test("Data Collector — token ile ingest/heartbeat, tokensız/yanlış turnuva reddedilir", async () => {
  const { results, ok } = makeRecorder();

  const { tournament, ownerAuth } = await makeActivatedOrgTournament();
  const { tournament: otherTournament, ownerAuth: otherOwnerAuth } = await makeActivatedOrgTournament();

  const matchRes = await axios.post(`${BASE}/api/broadcast/tournaments/${tournament.id}/matches`, { matchNo: 1 }, ownerAuth);
  const matchId = matchRes.data.match.id;
  const team = await prisma.team.create({ data: { id: uid(), name: uid(), slug: uid() } });
  const matchTeamRes = await axios.post(`${BASE}/api/broadcast/matches/${matchId}/teams`, { teamId: team.id }, ownerAuth);
  const matchTeamId = matchTeamRes.data.matchTeam.id;

  // 1) Token üretimi
  const tokenRes = await axios.post(`${BASE}/api/broadcast/tournaments/${tournament.id}/collector-token`, { label: "test-collector" }, ownerAuth);
  ok("Collector token üretildi", tokenRes.data.success && !!tokenRes.data.token, JSON.stringify(tokenRes.data));
  const collectorToken = tokenRes.data.token;
  const collectorAuth = { headers: { Authorization: `Bearer ${collectorToken}` } };

  // 2) Token olmadan ingest reddedilir
  try {
    await axios.post(`${BASE}/api/broadcast/matches/${matchId}/collector/events`, { events: [{ eventType: "MATCH_STARTED", sourceEventId: uid() }] });
    ok("Tokensız ingest reddedilir", false, "istek başarılı oldu, reddedilmeliydi");
  } catch (e) {
    ok("Tokensız ingest reddedilir", e.response?.status === 401, `status=${e.response?.status}`);
  }

  // 3) Başka turnuvanın token'ı bu maça yazamaz
  const otherTokenRes = await axios.post(`${BASE}/api/broadcast/tournaments/${otherTournament.id}/collector-token`, {}, otherOwnerAuth);
  try {
    await axios.post(`${BASE}/api/broadcast/matches/${matchId}/collector/events`,
      { events: [{ eventType: "MATCH_STARTED", sourceEventId: uid() }] },
      { headers: { Authorization: `Bearer ${otherTokenRes.data.token}` } });
    ok("Başka turnuvanın token'ı reddedilir", false, "istek başarılı oldu, reddedilmeliydi");
  } catch (e) {
    ok("Başka turnuvanın token'ı reddedilir", e.response?.status === 403, `status=${e.response?.status}`);
  }

  // 4) Geçerli token ile KILL event'i gönderilir, skor motoruna yansır
  const players = await Promise.all([
    prisma.broadcastMatchPlayer.create({ data: { broadcastMatchId: matchId, broadcastMatchTeamId: matchTeamId, nickname: uid("p") } }),
  ]);
  const ingestRes = await axios.post(`${BASE}/api/broadcast/matches/${matchId}/collector/events`, {
    events: [{ eventType: "KILL", sourceEventId: uid(), payload: { killerTeamId: matchTeamId, killerPlayerId: players[0].id } }],
  }, collectorAuth);
  ok("Collector token ile ingest başarılı", ingestRes.data.success && ingestRes.data.processed === 1, JSON.stringify(ingestRes.data));

  const updatedTeam = await prisma.broadcastMatchTeam.findUnique({ where: { id: matchTeamId } });
  ok("Collector'dan gelen KILL skor motoruna yansıdı", updatedTeam.kills === 1, `kills=${updatedTeam.kills}`);

  const dataSource = await prisma.broadcastDataSource.findUnique({ where: { broadcastMatchId: matchId } });
  ok("BroadcastDataSource adapterType=OFFICIAL_PCOB olarak işaretlendi", dataSource?.adapterType === "OFFICIAL_PCOB", JSON.stringify(dataSource));

  // 5) Heartbeat — pending/version alanlarını günceller
  const hbRes = await axios.post(`${BASE}/api/broadcast/matches/${matchId}/collector/heartbeat`, { pendingCount: 3, collectorVersion: "1.0.0-test" }, collectorAuth);
  ok("Heartbeat başarılı", hbRes.data.success, JSON.stringify(hbRes.data));
  const afterHb = await prisma.broadcastDataSource.findUnique({ where: { broadcastMatchId: matchId } });
  ok("Heartbeat pendingCount/collectorVersion günceller", afterHb.collectorPendingCount === 3 && afterHb.collectorVersion === "1.0.0-test", JSON.stringify(afterHb));

  // 6) Token iptal edilince artık kullanılamaz
  await axios.delete(`${BASE}/api/broadcast/tournaments/${tournament.id}/collector-tokens/${tokenRes.data.id}`, ownerAuth);
  try {
    await axios.post(`${BASE}/api/broadcast/matches/${matchId}/collector/events`,
      { events: [{ eventType: "MATCH_STARTED", sourceEventId: uid() }] }, collectorAuth);
    ok("İptal edilen token reddedilir", false, "istek başarılı oldu, reddedilmeliydi");
  } catch (e) {
    ok("İptal edilen token reddedilir", e.response?.status === 401, `status=${e.response?.status}`);
  }

  assertAllPassed(results);
}, 30000);
