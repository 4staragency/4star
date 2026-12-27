// 4WOS yayın motoru — Faz 3 (Güvenli OBS Bridge). collectorToken.service.js
// ile AYNI hash-only desen — bridge token, yayın bilgisayarında çalışan
// tools/wos-obs-bridge/ sürecinin backend'e kalıcı bir socket.io bağlantısı
// kurup komut alabilmesi için kullanılır. Overlay/collector token'lardan farklı
// olarak bu token GERÇEK ZAMANLI bir bağlantıyı yetkilendirir (bkz.
// socket/broadcast.js bridge auth branch), tek seferlik HTTP isteği değil.
const crypto = require("crypto");
const prisma = require("./prisma");

const hashToken = (token) => crypto.createHash("sha256").update(token).digest("hex");

async function createBridgeToken(tournamentId, adminUserId, label) {
  const raw = crypto.randomBytes(32).toString("hex");
  const row = await prisma.broadcastObsBridge.create({
    data: { tournamentId, bridgeTokenHash: hashToken(raw), label: label || null, createdBy: adminUserId },
  });
  return { id: row.id, token: raw, label: row.label, createdAt: row.createdAt };
}

// Geçerliyse { tournamentId, bridgeId } döner, aksi halde null.
async function verifyBridgeToken(rawToken) {
  if (!rawToken) return null;
  const row = await prisma.broadcastObsBridge.findUnique({ where: { bridgeTokenHash: hashToken(rawToken) } });
  if (!row || row.revokedAt) return null;
  return { tournamentId: row.tournamentId, bridgeId: row.id };
}

async function revokeBridgeToken(bridgeId, tournamentId) {
  const result = await prisma.broadcastObsBridge.updateMany({
    where: { id: bridgeId, tournamentId, revokedAt: null },
    data: { revokedAt: new Date(), connectionStatus: "DISCONNECTED" },
  });
  return result.count > 0;
}

async function listBridges(tournamentId) {
  return prisma.broadcastObsBridge.findMany({
    where: { tournamentId },
    orderBy: { createdAt: "desc" },
    select: {
      id: true, label: true, deviceTag: true, studioName: true, ip: true,
      obsVersion: true, bridgeVersion: true, connectionStatus: true,
      scenesJson: true, sourcesJson: true, lastHeartbeatAt: true,
      createdBy: true, createdAt: true, revokedAt: true,
    },
  }); // bridgeTokenHash asla döndürülmez
}

module.exports = { createBridgeToken, verifyBridgeToken, revokeBridgeToken, listBridges };
