// 4WOS yayın motoru — İkinci tur Faz F (Granüler izin genişletmesi + çok
// kanallı bildirim, yayın motoru v2 şartnamesi bölüm 22/23/26).
// broadcastPermissionsDelegation.integration.test.js ile AYNI desen (org
// OWNER + role=USER granüler grant sahibi bir "operatör").
const axios = require("axios");
const prisma = require("../lib/prisma");
const { BASE, authHeader, makeUid, makeRecorder, assertAllPassed , grantAllBroadcastPermissions } = require("./integrationHelpers");

const uid = makeUid("bfazF");

test("4WOS yayın motoru Faz F — yeni granüler izinler (match lifecycle/lobby/lock/replay) + bildirim ayarları", async () => {
  const { results, ok } = makeRecorder();

  const game = await prisma.game.create({ data: { id: uid(), name: uid(), slug: uid() } });
  const org = await prisma.organization.create({ data: { id: uid(), name: uid(), slug: uid(), contactEmail: `${uid()}@test.local`, status: "ACTIVE" } });
  const tournament = await prisma.tournament.create({ data: { id: uid(), name: uid(), slug: uid(), gameId: game.id, organizationId: org.id, startDate: new Date() } });

  const owner = await prisma.user.create({ data: { id: uid(), username: uid(), email: `${uid()}@test.local`, password: "x", role: "ADMIN" } });
  await prisma.orgMember.create({ data: { id: uid(), orgId: org.id, userId: owner.id, role: "OWNER" } });
  const ownerAuth = authHeader(owner);
  await grantAllBroadcastPermissions(prisma, org.id, owner.id); // 4WOS: aktivasyon anahtarı yok, izinler doğrudan verilir

  // Sadece broadcast.match_create + broadcast.lobby_manage verilen dar yetkili bir operatör
  const operator = await prisma.user.create({ data: { id: uid(), username: uid(), email: `${uid()}@test.local`, password: "x", role: "USER" } });
  await prisma.orgMember.create({ data: { id: uid(), orgId: org.id, userId: operator.id, role: "ADMIN" } });
  const operatorAuth = authHeader(operator);
  await axios.put(`${BASE}/api/broadcast/organizations/${org.id}/broadcast-permissions/${operator.id}`,
    { permissions: ["broadcast.view", "broadcast.match_create", "broadcast.lobby_manage"] }, ownerAuth);

  // ── match_create sahibi maç oluşturabilir ──
  const matchRes = await axios.post(`${BASE}/api/broadcast/tournaments/${tournament.id}/matches`, { matchNo: 1 }, operatorAuth);
  ok("broadcast.match_create sahibi maç oluşturabildi", matchRes.data.success === true, JSON.stringify(matchRes.data));
  const matchId = matchRes.data.match.id;

  // ── match_start İZNİ OLMAYAN operatör maçı başlatamaz (403) ──
  try {
    await axios.post(`${BASE}/api/broadcast/matches/${matchId}/start`, { force: true }, operatorAuth);
    ok("match_start izni olmayan operatör maçı başlatamaz (reddedilmeli)", false, "istek başarılı oldu");
  } catch (e) {
    ok("match_start izni olmayan operatör maçı başlatamaz (reddedilmeli)", e.response?.status === 403, `status=${e.response?.status}`);
  }

  // ── lobby_manage sahibi takım ekleyebilir ──
  const team = await prisma.team.create({ data: { id: uid(), name: uid(), slug: uid() } });
  const teamRes = await axios.post(`${BASE}/api/broadcast/matches/${matchId}/teams`, { teamId: team.id }, operatorAuth);
  ok("broadcast.lobby_manage sahibi takım ekleyebildi", teamRes.data.success === true, JSON.stringify(teamRes.data));

  // ── lock_manage İZNİ OLMAYAN operatör kaynak kilidi alamaz (403) ──
  try {
    await axios.post(`${BASE}/api/broadcast/locks/SCORE_EDITING/${matchId}`, {}, operatorAuth);
    ok("lock_manage izni olmayan operatör kilit alamaz (reddedilmeli)", false, "istek başarılı oldu");
  } catch (e) {
    ok("lock_manage izni olmayan operatör kilit alamaz (reddedilmeli)", e.response?.status === 403, `status=${e.response?.status}`);
  }

  // ── OWNER (platform ADMIN rolü) her zaman geçer — yeni izinler onu etkilemez ──
  const ownerStartRes = await axios.post(`${BASE}/api/broadcast/matches/${matchId}/start`, { force: true }, ownerAuth);
  ok("OWNER (platform rolü) yeni izinlerden etkilenmeden maçı başlatabildi", ownerStartRes.data.match.status === "LIVE", JSON.stringify(ownerStartRes.data));

  // ── Bildirim ayarları: varsayılan kapalı, operatör (manage_notifications yok) değiştiremez ──
  const settingsGet1 = await axios.get(`${BASE}/api/broadcast/organizations/${org.id}/notification-settings`, ownerAuth);
  ok("varsayılan bildirim ayarları kapalı", settingsGet1.data.settings.webhookConfigured === false && settingsGet1.data.settings.notifyEmail === false, JSON.stringify(settingsGet1.data));

  try {
    await axios.patch(`${BASE}/api/broadcast/organizations/${org.id}/notification-settings`, { notifyEmail: true }, operatorAuth);
    ok("manage_notifications izni olmayan operatör ayar değiştiremez (reddedilmeli)", false, "istek başarılı oldu");
  } catch (e) {
    ok("manage_notifications izni olmayan operatör ayar değiştiremez (reddedilmeli)", e.response?.status === 403, `status=${e.response?.status}`);
  }

  // ── Geçersiz webhook URL reddedilir ──
  try {
    await axios.patch(`${BASE}/api/broadcast/organizations/${org.id}/notification-settings`, { webhookUrl: "ftp://bad" }, ownerAuth);
    ok("http(s) olmayan webhook URL reddedilir", false, "istek başarılı oldu");
  } catch (e) {
    ok("http(s) olmayan webhook URL reddedilir", e.response?.status === 400, `status=${e.response?.status}`);
  }

  // ── Geçerli webhook + e-posta ayarı kaydedilir, URL asla düz döndürülmez ──
  const patchRes = await axios.patch(`${BASE}/api/broadcast/organizations/${org.id}/notification-settings`,
    { webhookUrl: "https://discord.com/api/webhooks/test/token", notifyEmail: true }, ownerAuth);
  ok("webhook+e-posta ayarı kaydedildi", patchRes.data.settings.webhookConfigured === true && patchRes.data.settings.notifyEmail === true, JSON.stringify(patchRes.data));
  ok("webhook URL yanıtta düz metin olarak dönmüyor", JSON.stringify(patchRes.data).includes("discord.com/api/webhooks") === false, JSON.stringify(patchRes.data));

  assertAllPassed(results);
}, 30000);
