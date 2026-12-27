// 4WOS yayın motoru — Faz 2 (Data Collector). overlayToken.service.js ile
// AYNI hash-only desen (lib/refreshTokenEngine.js), farkı yön: overlay token
// SALT-OKUNUR yayın erişimi verir, collector token ise PCOB bilgisayarındaki
// ayrı Data Collector sürecinin backend'e normalize olay YAZABİLMESİ
// (ingest) için kullanılır — hiçbir admin API'sine, skor düzenlemeye veya
// OBS kontrolüne erişemez, SADECE /collector/events ve /collector/heartbeat.
const crypto = require("crypto");
const prisma = require("./prisma");

const hashToken = (token) => crypto.createHash("sha256").update(token).digest("hex");

async function createCollectorToken(tournamentId, adminUserId, label) {
  const raw = crypto.randomBytes(32).toString("hex");
  const row = await prisma.broadcastCollectorToken.create({
    data: { tournamentId, tokenHash: hashToken(raw), label: label || null, createdBy: adminUserId },
  });
  return { id: row.id, token: raw, label: row.label, createdAt: row.createdAt };
}

// Geçerliyse { tournamentId, tokenId } döner, aksi halde null. isApproved:false
// (Yol haritası Faz 6, #36 — admin kaynak onayını geri almışsa) da null
// döner — token silinmez, sadece ingest durur.
async function verifyCollectorToken(rawToken) {
  if (!rawToken) return null;
  const row = await prisma.broadcastCollectorToken.findUnique({ where: { tokenHash: hashToken(rawToken) } });
  if (!row || row.revokedAt || !row.isApproved) return null;
  prisma.broadcastCollectorToken.update({ where: { id: row.id }, data: { lastUsedAt: new Date() } }).catch(() => {});
  return { tournamentId: row.tournamentId, tokenId: row.id };
}

// Yol haritası Faz 6, #36 "Admin: Kaynak onaylama" — admin ŞÜPHELİ/kötüye
// kullanılan bir kaynağın onayını geri alır (silmeden) veya geri verir.
async function setCollectorTokenApproval(tokenId, approved, adminUserId) {
  return prisma.broadcastCollectorToken.update({
    where: { id: tokenId },
    data: approved
      ? { isApproved: true, approvalRevokedBy: null, approvalRevokedAt: null }
      : { isApproved: false, approvalRevokedBy: adminUserId, approvalRevokedAt: new Date() },
  });
}

async function revokeCollectorToken(tokenId, tournamentId) {
  const result = await prisma.broadcastCollectorToken.updateMany({
    where: { id: tokenId, tournamentId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  return result.count > 0;
}

async function listCollectorTokens(tournamentId) {
  return prisma.broadcastCollectorToken.findMany({
    where: { tournamentId },
    orderBy: { createdAt: "desc" },
    select: { id: true, label: true, createdBy: true, createdAt: true, lastUsedAt: true, revokedAt: true, isApproved: true, approvalRevokedAt: true },
  }); // tokenHash asla döndürülmez
}

module.exports = { createCollectorToken, verifyCollectorToken, revokeCollectorToken, listCollectorTokens, setCollectorTokenApproval };
