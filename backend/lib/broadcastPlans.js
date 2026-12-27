// 4WOS — paket/abonelik YOK. Tek şirket kendi motorunu kullanır: her özellik açık, sınır yok.
// Önceki kodun çağırdığı arayüz (getEntitlement, hasFeature, assert*) aynı adlarla korunur ki
// yayın motoru dosyaları değişmeden çalışsın.
const PLAN = "PLATFORM";
const LIMITS = { operators: null, tournaments: null };
const ENTITLEMENT = Object.freeze({ plan: PLAN, source: "COMPANY", active: true, limits: LIMITS });

const prisma = require("./prisma");

const hasFeature = () => true;
async function getEntitlement() { return ENTITLEMENT; }
async function assertActive() { return ENTITLEMENT; }
async function assertFeature() { return ENTITLEMENT; }
const requireBroadcastFeature = () => (req, res, next) => next();
async function assertTournamentQuota() {}
async function assertOperatorQuota() {}

async function usage(orgId) {
  const rows = orgId
    ? await prisma.broadcastPermission.findMany({ where: { organizationId: orgId }, select: { userId: true }, distinct: ["userId"] })
    : [];
  return { operators: rows.length, tournaments: null, limits: LIMITS };
}

module.exports = {
  PLAN_NAMES: { PLATFORM: "4STAR" },
  LIMITS, hasFeature, getEntitlement, assertActive, assertFeature, requireBroadcastFeature,
  assertTournamentQuota, assertOperatorQuota, usage,
};
