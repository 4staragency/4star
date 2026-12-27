// Masaüstü uygulaması Uygulaması — Faz M-A. `obsBridgeToken.service.js` ile BİREBİR
// AYNI hash-only desen — plaintext secret SADECE üretim anında bir kez döner,
// DB'ye asla düz metin yazılmaz. Farkı: bu secret AYNI ANDA hem OBS uzaktan
// kontrolünü hem PUBG veri toplamayı yetkilendirir (bkz. socket/broadcast.js
// deviceSecret auth dalı + routes/broadcast.js collector/events'in bunu da
// kabul etmesi) — mevcut bridge/collector token'ların İKİSİNE de dokunulmadı.
const crypto = require("crypto");
const prisma = require("./prisma");

const hashSecret = (secret) => crypto.createHash("sha256").update(secret).digest("hex");

async function issueDevice(tournamentId, adminUserId, label) {
  const raw = crypto.randomBytes(32).toString("hex");
  const row = await prisma.broadcastDevice.create({
    data: { tournamentId, deviceSecretHash: hashSecret(raw), label: label || null, createdBy: adminUserId },
  });
  return { id: row.id, secret: raw, label: row.label, createdAt: row.createdAt };
}

// Geçerliyse { tournamentId, deviceId } döner, aksi halde null. İlk başarılı
// doğrulamada status PENDING ise PAIRED'a geçer (kurulum sihirbazının "cihaz
// eşleştirildi" onayı için — bir daha PENDING'e dönmez, sadece REVOKED olabilir).
async function verifyDeviceSecret(rawSecret) {
  if (!rawSecret) return null;
  const row = await prisma.broadcastDevice.findUnique({ where: { deviceSecretHash: hashSecret(rawSecret) } });
  if (!row || row.revokedAt) return null;
  if (row.status === "PENDING") {
    await prisma.broadcastDevice.update({ where: { id: row.id }, data: { status: "PAIRED", pairedAt: new Date() } }).catch(() => {});
  }
  return { tournamentId: row.tournamentId, deviceId: row.id };
}

async function revokeDevice(deviceId, tournamentId) {
  const result = await prisma.broadcastDevice.updateMany({
    where: { id: deviceId, tournamentId, revokedAt: null },
    data: { revokedAt: new Date(), status: "REVOKED", obsConnected: false, collectorConnected: false },
  });
  return result.count > 0;
}

async function listDevices(tournamentId) {
  return prisma.broadcastDevice.findMany({
    where: { tournamentId },
    orderBy: { createdAt: "desc" },
    select: {
      id: true, label: true, status: true, obsConnected: true, collectorConnected: true,
      lastHeartbeatAt: true, deviceVersion: true, hostname: true,
      createdBy: true, createdAt: true, pairedAt: true, revokedAt: true,
    },
  }); // deviceSecretHash asla döndürülmez
}

module.exports = { issueDevice, verifyDeviceSecret, revokeDevice, listDevices };
