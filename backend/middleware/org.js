// 4WOS — tek şirket. Veritabanında bir organizasyon kaydı ("4WOS") var; bütün turnuvalar ona bağlı.
// Yayın motoru önceki sürümdeki organizasyon kapsamı denetimini korur: yayın rolleri her zaman geçer,
// role=USER ekip üyesi OrgMember kaydıyla (panelden eklenir) organizasyona bağlı olmalıdır.
const prisma = require("../lib/prisma");
const { BROADCAST_MANAGE_ROLES } = require("../lib/permissions");

const isOrgMemberOf = async (userId, organizationId) => {
  if (!organizationId) return true;
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { role: true } });
  if (user && BROADCAST_MANAGE_ROLES.includes(user.role)) return true;
  const member = await prisma.orgMember.findFirst({ where: { userId, orgId: organizationId } });
  return !!member;
};

const requireOrgScoped = (getOrganizationId) => async (req, res, next) => {
  try {
    if (BROADCAST_MANAGE_ROLES.includes(req.user?.role)) return next();
    const organizationId = await getOrganizationId(req);
    if (!(await isOrgMemberOf(req.user.id, organizationId))) {
      return res.status(403).json({ success: false, message: "Bu kaynakta yetkiniz yok" });
    }
    next();
  } catch {
    res.status(500).json({ success: false, message: "Sunucu hatası" });
  }
};

// Şirketin tek organizasyon kaydı (yoksa oluşturur). Turnuva oluştururken kullanılır.
let cachedOrgId = null;
async function getCompanyOrgId() {
  if (cachedOrgId) return cachedOrgId;
  const name = process.env.COMPANY_NAME || "4STAR";
  let org = await prisma.organization.findFirst({ orderBy: { createdAt: "asc" }, select: { id: true } });
  if (!org) {
    const owner = await prisma.user.findFirst({ where: { role: "SUPER_ADMIN" }, orderBy: { createdAt: "asc" }, select: { id: true } });
    if (!owner) throw new Error("Önce şirket sahibi hesabı oluşturulmalı (npm run setup)");
    const ownerUser = await prisma.user.findUnique({ where: { id: owner.id }, select: { email: true } });
    org = await prisma.organization.create({
      data: {
        name, slug: name.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "sirket", contactEmail: ownerUser.email,
        status: "ACTIVE", broadcastEngineActive: true, broadcastEngineActivatedAt: new Date(), isCorporate: true,
        members: { create: { userId: owner.id, role: "OWNER" } },
      },
      select: { id: true },
    });
  }
  cachedOrgId = org.id;
  return cachedOrgId;
}

module.exports = { isOrgMemberOf, requireOrgScoped, getCompanyOrgId };
