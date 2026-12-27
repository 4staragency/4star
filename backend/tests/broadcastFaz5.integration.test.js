// 4WOS yayın motoru — Faz 5 (Güvenlik sertleştirme + Sistem Sağlık Paneli +
// Bildirimler, yayın motoru şartnamesi madde 10/21/23). broadcastCollector/Permissions
// integration testleriyle AYNI desen (ok/assertAllPassed).
const axios = require("axios");
const prisma = require("../lib/prisma");
const { BASE, authHeader, makeUid, makeRecorder, assertAllPassed } = require("./integrationHelpers");

const uid = makeUid("bfaz5");

test("4WOS yayın motoru Faz 5 — bildirimler (org staff'a), overlay token expiry/toplu iptal, sağlık paneli", async () => {
  const { results, ok } = makeRecorder();

  const game = await prisma.game.create({ data: { id: uid(), name: uid(), slug: uid() } });
  const org = await prisma.organization.create({ data: { id: uid(), name: uid(), slug: uid(), contactEmail: `${uid()}@test.local`, status: "ACTIVE" } });
  const tournament = await prisma.tournament.create({ data: { id: uid(), name: "Faz5 Test", slug: uid(), gameId: game.id, organizationId: org.id, startDate: new Date() } });

  // actor: SUPER_ADMIN (requireOrgScoped'un activation gate'ini bypass eder).
  // recipient: org'un OWNER'ı — notifyTournamentStaff'ın bildirim gönderdiği kişi.
  const actor = await prisma.user.create({ data: { id: uid(), username: uid(), email: `${uid()}@test.local`, password: "x", role: "SUPER_ADMIN" } });
  const owner = await prisma.user.create({ data: { id: uid(), username: uid(), email: `${uid()}@test.local`, password: "x", role: "USER" } });
  await prisma.orgMember.create({ data: { id: uid(), orgId: org.id, userId: owner.id, role: "OWNER" } });
  const actorAuth = authHeader(actor);

  const matchRes = await axios.post(`${BASE}/api/broadcast/tournaments/${tournament.id}/matches`, { matchNo: 1 }, actorAuth);
  const matchId = matchRes.data.match.id;
  const team = await prisma.team.create({ data: { id: uid(), name: uid(), slug: uid() } });
  const matchTeamRes = await axios.post(`${BASE}/api/broadcast/matches/${matchId}/teams`, { teamId: team.id }, actorAuth);
  const matchTeamId = matchTeamRes.data.matchTeam.id;

  // ── Bildirimler ──────────────────────────────────────────────────────
  await axios.post(`${BASE}/api/broadcast/matches/${matchId}/start`, { force: true }, actorAuth);
  const afterStart = await new Promise((r) => setTimeout(r, 300)).then(() =>
    prisma.notification.findMany({ where: { userId: owner.id, type: "BROADCAST_MATCH_STARTED" } })
  );
  ok("Maç başlayınca org staff'ına bildirim gitti", afterStart.length === 1 && afterStart[0].title.includes("ℹ️"), JSON.stringify(afterStart));

  await axios.post(`${BASE}/api/broadcast/matches/${matchId}/events`, { eventType: "WALKOVER", teamId: matchTeamId, reason: "test WO" }, actorAuth);
  const afterWo = await new Promise((r) => setTimeout(r, 300)).then(() =>
    prisma.notification.findMany({ where: { userId: owner.id, type: "BROADCAST_WALKOVER" } })
  );
  ok("Kritik skor değişikliği (WO) bildirimi gitti", afterWo.length === 1 && afterWo[0].title.includes("⚠️"), JSON.stringify(afterWo));

  await axios.post(`${BASE}/api/broadcast/matches/${matchId}/end`, {}, actorAuth);
  const finalizeRes = await axios.post(`${BASE}/api/broadcast/matches/${matchId}/finalize`, {}, actorAuth);
  ok("Finalize başarılı", finalizeRes.data.success, JSON.stringify(finalizeRes.data));
  const afterFinalize = await new Promise((r) => setTimeout(r, 300)).then(() =>
    prisma.notification.findMany({ where: { userId: owner.id, type: "BROADCAST_MATCH_FINALIZED" } })
  );
  ok("Finalize bildirimi (SUCCESS) gitti", afterFinalize.length === 1 && afterFinalize[0].title.includes("✅"), JSON.stringify(afterFinalize));

  const rollbackRes = await axios.post(`${BASE}/api/broadcast/matches/${matchId}/rollback`, { reason: "test rollback" }, actorAuth);
  ok("Rollback başarılı", rollbackRes.data.success, JSON.stringify(rollbackRes.data));
  const afterRollback = await new Promise((r) => setTimeout(r, 300)).then(() =>
    prisma.notification.findMany({ where: { userId: owner.id, type: "BROADCAST_MATCH_ROLLBACK" } })
  );
  ok("Rollback bildirimi (CRITICAL) gitti", afterRollback.length === 1 && afterRollback[0].title.includes("🔴"), JSON.stringify(afterRollback));

  // ── Overlay token expiry + toplu iptal ──────────────────────────────
  const tokenRes = await axios.post(`${BASE}/api/broadcast/tournaments/${tournament.id}/overlay-token`, { label: "expiry-test", expiresInHours: 1 }, actorAuth);
  ok("expiresInHours ile token üretildi ve expiresAt döndü", !!tokenRes.data.expiresAt, JSON.stringify(tokenRes.data));

  // DB'de manuel geçmişe alınan bir token artık kullanılamamalı.
  await prisma.broadcastOverlayToken.update({ where: { id: tokenRes.data.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
  try {
    await axios.get(`${BASE}/api/broadcast/tournaments/${tournament.id}/ranking?token=${tokenRes.data.token}`);
    ok("süresi dolmuş token reddedilir", false, "istek başarılı oldu, reddedilmeliydi");
  } catch (e) {
    ok("süresi dolmuş token reddedilir", e.response?.status === 401, `status=${e.response?.status}`);
  }

  const token2Res = await axios.post(`${BASE}/api/broadcast/tournaments/${tournament.id}/overlay-token`, { label: "revoke-all-test" }, actorAuth);
  const revokeAllRes = await axios.post(`${BASE}/api/broadcast/tournaments/${tournament.id}/overlay-tokens/revoke-all`, {}, actorAuth);
  ok("Toplu iptal en az 1 aktif token'ı iptal etti", revokeAllRes.data.success && revokeAllRes.data.count >= 1, JSON.stringify(revokeAllRes.data));
  const listAfterRevokeAll = await axios.get(`${BASE}/api/broadcast/tournaments/${tournament.id}/overlay-tokens`, actorAuth);
  const t2 = listAfterRevokeAll.data.tokens.find((t) => t.id === token2Res.data.id);
  ok("Toplu iptal edilen token listede İPTAL görünüyor", !!t2?.revokedAt, JSON.stringify(t2));

  // ── Sistem Sağlık Paneli ─────────────────────────────────────────────
  const healthRes = await axios.get(`${BASE}/api/broadcast/matches/${matchId}/health`, actorAuth);
  ok("Sağlık paneli başarılı yanıt döndü", healthRes.data.success, JSON.stringify(healthRes.data));
  const h = healthRes.data.health;
  ok("backend/database OK", h.backend === "OK" && h.database === "OK", JSON.stringify(h));
  ok("overlayTokens özet sayıları tutarlı (en az 1 revoked)", h.overlayTokens.revoked >= 1, JSON.stringify(h.overlayTokens));
  ok("dataSource henüz bağlanmadığı için null", h.dataSource === null, JSON.stringify(h.dataSource));
  ok("obsBridges boş dizi (hiç bridge kurulmadı)", Array.isArray(h.obsBridges) && h.obsBridges.length === 0, JSON.stringify(h.obsBridges));

  assertAllPassed(results);
}, 30000);
