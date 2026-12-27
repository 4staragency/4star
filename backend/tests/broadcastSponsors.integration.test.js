// Sponsor CRUD (routes/broadcast.js) — 4WOS'a uyarlandı:
// abonelik planı kotası yok (sponsor sayısı sınırsız); role=USER ekip üyesi izinlerle çalışır.
const axios = require("axios");
const prisma = require("../lib/prisma");
const { BASE, authHeader, makeUid, grantAllBroadcastPermissions } = require("./integrationHelpers");

const uid = makeUid("sponsorint");

async function makeOrgWithMember() {
  const org = await prisma.organization.create({ data: { id: uid(), name: uid(), slug: uid(), contactEmail: `${uid()}@test.local`, status: "ACTIVE" } });
  const owner = await prisma.user.create({ data: { id: uid(), username: uid(), email: `${uid()}@test.local`, password: "x", role: "USER" } });
  await prisma.orgMember.create({ data: { id: uid(), orgId: org.id, userId: owner.id, role: "OWNER" } });
  await grantAllBroadcastPermissions(prisma, org.id, owner.id);
  return { org, owner };
}

async function cleanup(org, userIds) {
  await prisma.broadcastSponsor.deleteMany({ where: { organizationId: org.id } });
  await prisma.broadcastPermission.deleteMany({ where: { organizationId: org.id } });
  await prisma.orgMember.deleteMany({ where: { orgId: org.id } });
  await prisma.organization.deleteMany({ where: { id: org.id } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
}

afterAll(async () => { await prisma.$disconnect(); });

describe("Sponsor CRUD — izinli ekip üyesi", () => {
  test("oluşturur, listeler, gösterim sayısını okur, günceller, siler", async () => {
    const { org, owner } = await makeOrgWithMember();
    const auth = authHeader(owner);
    try {
      const createRes = await axios.post(`${BASE}/api/broadcast/organizations/${org.id}/sponsors`, { name: uid("Sponsor") }, auth);
      expect(createRes.data.success).toBe(true);
      const sponsorId = createRes.data.sponsor.id;

      const listRes = await axios.get(`${BASE}/api/broadcast/organizations/${org.id}/sponsors`, auth);
      expect(listRes.data.sponsors.find((s) => s.id === sponsorId)).toBeDefined();

      const impressionsRes = await axios.get(`${BASE}/api/broadcast/organizations/${org.id}/sponsors/${sponsorId}/impressions`, auth);
      expect(impressionsRes.data.success).toBe(true);
      expect(impressionsRes.data.impressionCount).toBe(0);

      const patchRes = await axios.patch(`${BASE}/api/broadcast/organizations/${org.id}/sponsors/${sponsorId}`, { slogan: "Test slogan" }, auth);
      expect(patchRes.data.sponsor.slogan).toBe("Test slogan");

      await axios.delete(`${BASE}/api/broadcast/organizations/${org.id}/sponsors/${sponsorId}`, auth);
      const listAfter = await axios.get(`${BASE}/api/broadcast/organizations/${org.id}/sponsors`, auth);
      expect(listAfter.data.sponsors).toHaveLength(0);
    } finally {
      await cleanup(org, [owner.id]);
    }
  });

  test("organizasyon üyesi olmayan kullanıcı sponsor listeleyemez", async () => {
    const { org, owner } = await makeOrgWithMember();
    const outsider = await prisma.user.create({ data: { id: uid(), username: uid(), email: `${uid()}@test.local`, password: "x", role: "USER" } });
    try {
      await axios.get(`${BASE}/api/broadcast/organizations/${org.id}/sponsors`, authHeader(outsider));
      throw new Error("should have rejected");
    } catch (e) { expect(e.response?.status).toBe(403); }
    finally {
      await cleanup(org, [owner.id, outsider.id]);
    }
  });

  test("4WOS: sponsor sayısı sınırsız (farklı yerlerde birden çok aktif sponsor)", async () => {
    const { org, owner } = await makeOrgWithMember();
    const auth = authHeader(owner);
    try {
      for (let i = 0; i < 4; i++) {
        const r = await axios.post(`${BASE}/api/broadcast/organizations/${org.id}/sponsors`, { name: uid(`S${i}`), rotationOrder: i }, auth);
        expect(r.data.success).toBe(true);
      }
      const list = await axios.get(`${BASE}/api/broadcast/organizations/${org.id}/sponsors`, auth);
      expect(list.data.sponsors.length).toBe(4);
    } finally {
      await cleanup(org, [owner.id]);
    }
  });

  test("aynı sahne + rotationOrder'da ikinci aktif sponsor reddedilir (çakışma koruması)", async () => {
    const { org, owner } = await makeOrgWithMember();
    const auth = authHeader(owner);
    try {
      await axios.post(`${BASE}/api/broadcast/organizations/${org.id}/sponsors`,
        { name: uid("Sponsor1"), placementsJson: ["live-lower-third"], rotationOrder: 0 }, auth);
      await axios.post(`${BASE}/api/broadcast/organizations/${org.id}/sponsors`,
        { name: uid("Sponsor2"), placementsJson: ["live-lower-third"], rotationOrder: 0 }, auth);
      throw new Error("should have rejected");
    } catch (e) { expect(e.response?.status).toBe(400); }
    finally {
      await cleanup(org, [owner.id]);
    }
  });
});
