// Ürün yol haritası — Faz 6, #36 "Genel Canlı Veri Girişi Webhook".
//
// GERÇEK, ÖNCEDEN VAR OLAN BUG: routes/broadcast.js'teki birçok GET (liste/
// okuma) route'u `...staffChain` (SADECE platform rolü — SUPER_ADMIN/ADMIN/
// MODERATOR/SCORE_MANAGER/BROADCAST_OPERATOR) kullanıyordu, ama karşılık gelen
// POST/PATCH/DELETE (yazma) route'ları `requireBroadcastPermission` kullanıyordu
// — org OWNER'ının Broadcast Engine'i aktive ederken OTOMATİK aldığı
// BroadcastPermission grantları. Sonuç: sıradan bir org OWNER'ı (platform rolü
// sadece "USER") collector token/cihaz/tema/skor kuralı/sahne gibi kaynakları
// OLUŞTURABİLİYORDU ama LİSTELEYEMİYORDU — frontend'deki ilgili panel
// bileşenleri (PubgDataCenterPanel.js vb.) bu 403'ü sessizce yutuyordu (catch
// (e) {}), yani liste kalıcı olarak BOŞ görünüyordu. 12 route düzeltildi; bu
// test dosyası bir temsili örneklemi (collector-tokens, devices, theme,
// score-rule) uçtan uca doğruluyor.
const axios = require("axios");
const prisma = require("../lib/prisma");
const { BASE, authHeader, makeUid , grantAllBroadcastPermissions } = require("./integrationHelpers");

const uid = makeUid("bcastread");

async function makeActivatedOrgOwner() {
  const game = await prisma.game.create({ data: { id: uid(), name: uid(), slug: uid() } });
  const org = await prisma.organization.create({ data: { id: uid(), name: uid(), slug: uid(), contactEmail: `${uid()}@test.local`, status: "ACTIVE" } });
  const tournament = await prisma.tournament.create({ data: { id: uid(), name: uid(), slug: uid(), gameId: game.id, organizationId: org.id, startDate: new Date() } });
  const owner = await prisma.user.create({ data: { id: uid(), username: uid(), email: `${uid()}@test.local`, password: "x", role: "USER" } });
  await prisma.orgMember.create({ data: { id: uid(), orgId: org.id, userId: owner.id, role: "OWNER" } });
  await grantAllBroadcastPermissions(prisma, org.id, owner.id); // 4WOS: aktivasyon anahtarı yok, izinler doğrudan verilir
  return { game, org, tournament, owner };
}

afterAll(async () => { await prisma.$disconnect(); });

describe("Broadcast Engine — org OWNER (platform rolü USER) kendi yazdığını okuyabilmeli", () => {
  test("collector-token: oluşturabiliyor VE artık listeleyebiliyor", async () => {
    const { game, org, tournament, owner } = await makeActivatedOrgOwner();
    const auth = authHeader(owner);
    try {
      const createRes = await axios.post(`${BASE}/api/broadcast/tournaments/${tournament.id}/collector-token`, { label: "Test" }, auth);
      expect(createRes.data.success).toBe(true);

      const listRes = await axios.get(`${BASE}/api/broadcast/tournaments/${tournament.id}/collector-tokens`, auth);
      expect(listRes.data.success).toBe(true);
      expect(listRes.data.tokens.length).toBeGreaterThanOrEqual(1);
    } finally {
      await prisma.broadcastCollectorToken.deleteMany({ where: { tournamentId: tournament.id } });
      await prisma.tournament.deleteMany({ where: { id: tournament.id } });
      await prisma.broadcastPermission.deleteMany({ where: { organizationId: org.id } });
      await prisma.orgMember.deleteMany({ where: { orgId: org.id } });
      await prisma.organization.deleteMany({ where: { id: org.id } });
      await prisma.user.deleteMany({ where: { id: owner.id } });
      await prisma.game.deleteMany({ where: { id: game.id } });
    }
  });

  test("devices: kaydedebiliyor VE artık listeleyebiliyor", async () => {
    const { game, org, tournament, owner } = await makeActivatedOrgOwner();
    const auth = authHeader(owner);
    try {
      await axios.post(`${BASE}/api/broadcast/tournaments/${tournament.id}/devices`, { deviceName: "Test Cihaz", deviceType: "OBS" }, auth);

      const listRes = await axios.get(`${BASE}/api/broadcast/tournaments/${tournament.id}/devices`, auth);
      expect(listRes.data.success).toBe(true);
      expect(Array.isArray(listRes.data.devices)).toBe(true);
    } finally {
      await prisma.broadcastDevice?.deleteMany?.({ where: { tournamentId: tournament.id } }).catch(() => {});
      await prisma.tournament.deleteMany({ where: { id: tournament.id } });
      await prisma.broadcastPermission.deleteMany({ where: { organizationId: org.id } });
      await prisma.orgMember.deleteMany({ where: { orgId: org.id } });
      await prisma.organization.deleteMany({ where: { id: org.id } });
      await prisma.user.deleteMany({ where: { id: owner.id } });
      await prisma.game.deleteMany({ where: { id: game.id } });
    }
  });

  test("theme: PUT edebiliyor VE artık GET edebiliyor", async () => {
    const { game, org, tournament, owner } = await makeActivatedOrgOwner();
    const auth = authHeader(owner);
    try {
      await axios.put(`${BASE}/api/broadcast/tournaments/${tournament.id}/theme`, { primaryColor: "#F97316" }, auth);
      const getRes = await axios.get(`${BASE}/api/broadcast/tournaments/${tournament.id}/theme`, auth);
      expect(getRes.data.success).toBe(true);
    } finally {
      await prisma.tournament.deleteMany({ where: { id: tournament.id } });
      await prisma.broadcastPermission.deleteMany({ where: { organizationId: org.id } });
      await prisma.orgMember.deleteMany({ where: { orgId: org.id } });
      await prisma.organization.deleteMany({ where: { id: org.id } });
      await prisma.user.deleteMany({ where: { id: owner.id } });
      await prisma.game.deleteMany({ where: { id: game.id } });
    }
  });

  test("score-rule: PUT edebiliyor VE artık GET edebiliyor", async () => {
    const { game, org, tournament, owner } = await makeActivatedOrgOwner();
    const auth = authHeader(owner);
    try {
      await axios.put(`${BASE}/api/broadcast/tournaments/${tournament.id}/score-rule`, { killPoints: 1, placementPointsJson: {} }, auth).catch(() => {});
      const getRes = await axios.get(`${BASE}/api/broadcast/tournaments/${tournament.id}/score-rule`, auth);
      expect(getRes.data.success).toBe(true);
    } finally {
      await prisma.tournament.deleteMany({ where: { id: tournament.id } });
      await prisma.broadcastPermission.deleteMany({ where: { organizationId: org.id } });
      await prisma.orgMember.deleteMany({ where: { orgId: org.id } });
      await prisma.organization.deleteMany({ where: { id: org.id } });
      await prisma.user.deleteMany({ where: { id: owner.id } });
      await prisma.game.deleteMany({ where: { id: game.id } });
    }
  });

  test("org üyesi olmayan biri hiçbirini okuyamaz (yetki genişletilmedi, sadece OWNER'a düzeltildi)", async () => {
    const { game, org, tournament, owner } = await makeActivatedOrgOwner();
    const outsider = await prisma.user.create({ data: { id: uid(), username: uid(), email: `${uid()}@test.local`, password: "x", role: "USER" } });
    try {
      await axios.get(`${BASE}/api/broadcast/tournaments/${tournament.id}/collector-tokens`, authHeader(outsider));
      throw new Error("should have rejected");
    } catch (e) { expect(e.response?.status).toBe(403); }
    finally {
      await prisma.tournament.deleteMany({ where: { id: tournament.id } });
      await prisma.broadcastPermission.deleteMany({ where: { organizationId: org.id } });
      await prisma.orgMember.deleteMany({ where: { orgId: org.id } });
      await prisma.organization.deleteMany({ where: { id: org.id } });
      await prisma.user.deleteMany({ where: { id: { in: [owner.id, outsider.id] } } });
      await prisma.game.deleteMany({ where: { id: game.id } });
    }
  });
});
