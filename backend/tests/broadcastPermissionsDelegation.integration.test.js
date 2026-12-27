// 4WOS yayın motoru — org OWNER'ının kendi ekibine granüler broadcast izni
// devredebilmesi (2026-07-31 düzeltmesi). Önceden bu uçlar (GET/PUT
// .../broadcast-permissions) sadece platform staff'ına açıktı — PermissionsPanel'in
// belgelenen asıl amacına ("org sahibi ekibine dar yetki versin") aykırıydı.
const axios = require("axios");
const prisma = require("../lib/prisma");
const { BASE, authHeader, makeUid, makeRecorder, assertAllPassed , grantAllBroadcastPermissions } = require("./integrationHelpers");

const uid = makeUid("bperm");

test("4WOS yayın motoru — org OWNER kendi ekibine granüler izin devredebilir", async () => {
  const { results, ok } = makeRecorder();

  const game = await prisma.game.create({ data: { id: uid(), name: uid(), slug: uid() } });
  const org = await prisma.organization.create({
    data: { id: uid(), name: uid(), slug: uid(), contactEmail: `${uid()}@test.local`, status: "ACTIVE" },
  });
  const tournament = await prisma.tournament.create({
    data: { id: uid(), name: "Delegasyon Test", slug: uid(), gameId: game.id, organizationId: org.id, startDate: new Date() },
  });

  const owner = await prisma.user.create({ data: { id: uid(), username: uid(), email: `${uid()}@test.local`, password: "x", role: "ADMIN" } });
  await prisma.orgMember.create({ data: { id: uid(), orgId: org.id, userId: owner.id, role: "OWNER" } });

  const scorekeeper = await prisma.user.create({ data: { id: uid(), username: uid(), email: `${uid()}@test.local`, password: "x", role: "USER" } });
  await prisma.orgMember.create({ data: { id: uid(), orgId: org.id, userId: scorekeeper.id, role: "ADMIN" } });

  // Başka bir org'un OWNER'ı — bu org'un izinlerine hiç erişememeli
  const otherOrg = await prisma.organization.create({ data: { id: uid(), name: uid(), slug: uid(), contactEmail: `${uid()}@test.local`, status: "ACTIVE" } });
  const otherOwner = await prisma.user.create({ data: { id: uid(), username: uid(), email: `${uid()}@test.local`, password: "x", role: "USER" } });
  await prisma.orgMember.create({ data: { id: uid(), orgId: otherOrg.id, userId: otherOwner.id, role: "OWNER" } });

  const ownerAuth = authHeader(owner);
  const scorekeeperAuth = authHeader(scorekeeper);
  const otherOwnerAuth = authHeader(otherOwner);

  // Org'u aktive et (OWNER'a otomatik tam izin gelir)
  await grantAllBroadcastPermissions(prisma, org.id, owner.id); // 4WOS: aktivasyon anahtarı yok, izinler doğrudan verilir

  // 1) OWNER kendi org'unun izin listesini görebilir
  const listRes = await axios.get(`${BASE}/api/broadcast/organizations/${org.id}/broadcast-permissions`, ownerAuth);
  ok("OWNER izin listesini görebiliyor", listRes.data.success, JSON.stringify(listRes.data));
  const ownerEntry = listRes.data.members.find(m => m.userId === owner.id);
  // Faz 1 — broadcast.manage_data_source (8->9). Faz 3 — broadcast.obs_bridge_manage (9->10).
  // İkinci tur Faz F — 8 yeni granüler izin (match_create/start/pause/end,
  // lobby_manage, lock_manage, replay_manage, manage_notifications) (10->18).
  // Masaüstü uygulaması Faz M-A — broadcast.device_manage (18->19).
  ok("OWNER'ın kendi tam izinleri listede görünüyor", ownerEntry?.permissions.length === 19, JSON.stringify(ownerEntry));

  // 2) OWNER, scorekeeper'a SADECE broadcast.edit_score yetkisi verir
  const grantRes = await axios.put(`${BASE}/api/broadcast/organizations/${org.id}/broadcast-permissions/${scorekeeper.id}`,
    { permissions: ["broadcast.view", "broadcast.edit_score"] }, ownerAuth);
  ok("OWNER scorekeeper'a dar yetki verebildi", grantRes.data.success, JSON.stringify(grantRes.data));

  // 3) Scorekeeper artık maç oluşturamaz (broadcast.edit_score yeterli değil — ayrı
  // broadcast.match_create izni gerekir, bkz. İkinci tur Faz F) ama skor event'i
  // girebilir (broadcast.edit_score sahibi)
  const matchRes = await axios.post(`${BASE}/api/broadcast/tournaments/${tournament.id}/matches`, { matchNo: 1 }, ownerAuth);
  const matchId = matchRes.data.match.id;
  const team = await prisma.team.create({ data: { id: uid(), name: uid(), slug: uid() } });
  const matchTeamRes = await axios.post(`${BASE}/api/broadcast/matches/${matchId}/teams`, { teamId: team.id }, ownerAuth);
  const matchTeamId = matchTeamRes.data.matchTeam.id;

  const scoreEventRes = await axios.post(`${BASE}/api/broadcast/matches/${matchId}/events`,
    { eventType: "PLACEMENT", teamId: matchTeamId, placement: 1 }, scorekeeperAuth);
  ok("scorekeeper (broadcast.edit_score) skor event'i girebiliyor", scoreEventRes.data.success, JSON.stringify(scoreEventRes.data));

  // 4) Scorekeeper'a HİÇ verilmeyen broadcast.control_scene ile korunan bir uç reddedilmeli
  try {
    await axios.patch(`${BASE}/api/broadcast/matches/${matchId}/live-state`, { timerSeconds: 60 }, scorekeeperAuth);
    ok("scorekeeper control_scene'e erişemez (reddedilmeli)", false, "istek başarılı oldu, reddedilmeliydi");
  } catch (e) {
    ok("scorekeeper control_scene'e erişemez (reddedilmeli)", e.response?.status === 403, `status=${e.response?.status}`);
  }

  // 5) Scorekeeper'ın KENDİSİ izin listesini/atamasını göremez/değiştiremez (OWNER değil)
  try {
    await axios.get(`${BASE}/api/broadcast/organizations/${org.id}/broadcast-permissions`, scorekeeperAuth);
    ok("scorekeeper izin panelini göremez (reddedilmeli)", false, "istek başarılı oldu, reddedilmeliydi");
  } catch (e) {
    ok("scorekeeper izin panelini göremez (reddedilmeli)", e.response?.status === 403, `status=${e.response?.status}`);
  }

  // 6) Başka bir org'un OWNER'ı bu org'un izinlerine hiç erişemez
  try {
    await axios.get(`${BASE}/api/broadcast/organizations/${org.id}/broadcast-permissions`, otherOwnerAuth);
    ok("başka org'un OWNER'ı reddedilir", false, "istek başarılı oldu, reddedilmeliydi");
  } catch (e) {
    ok("başka org'un OWNER'ı reddedilir", e.response?.status === 403, `status=${e.response?.status}`);
  }

  assertAllPassed(results);
}, 30000);
