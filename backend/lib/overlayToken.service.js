// OBS Browser Source için salt-okunur yayın token'ı — lib/refreshTokenEngine.js
// ile AYNI desen: sadece SHA-256 hash saklanır, plain değer sadece üretim anında
// bir kez döner ve bir daha asla okunmaz/loglanmaz. Bu token overlay sayfalarının
// /broadcast socket namespace'ine ve GET /api/broadcast/... salt-okunur uçlarına
// bağlanmasını sağlar — admin girişi (cookie) GEREKTİRMEZ, sadece o turnuvanın
// verisini okuyabilir, hiçbir yazma/kontrol yetkisi taşımaz.
//
// Denetim madde-9: opsiyonel allowedIp/allowedReferrer kısıtı — token
// sızarsa üçüncü bir taraf kendi yayınında kullanamasın diye. İkisi de
// null'sa (varsayılan) hiçbir kısıt uygulanmaz, mevcut davranış korunur.
const crypto = require("crypto");
const prisma = require("./prisma");
const { encryptField, decryptField } = require("./crypto");

const hashToken = (token) => crypto.createHash("sha256").update(token).digest("hex");

// Faz 5 — expiresInHours opsiyonel (spec madde 10 "Son kullanma tarihi").
// 2026-12-15 (f1/o3): `purpose` verilirse (ör. "obs:live:<maçId>") ve aynı amaçlı
// süresi dolmamış, iptal edilmemiş link varsa YENİSİ ÜRETİLMEZ, o verilir (her
// "Linki kopyala" basışı yeni süresiz link biriktiriyordu). Bunun için ham değer
// yalnız amaçlı linklerde alan şifrelemesiyle saklanır. `maxDevices` = en fazla
// kaç cihaz (IP + tarayıcı) bu linki kullanabilir; dolunca yeni cihaz reddedilir.
async function createOverlayToken(tournamentId, adminUserId, label, { allowedIp, allowedReferrer, expiresInHours, purpose, maxDevices, reuse = true } = {}) {
  const now = new Date();
  if (purpose && reuse) {
    const existing = await prisma.broadcastOverlayToken.findFirst({
      where: { tournamentId, purpose, revokedAt: null, tokenEnc: { not: null }, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
      orderBy: { createdAt: "desc" },
    });
    if (existing) {
      try {
        const raw = decryptField(existing.tokenEnc);
        return { id: existing.id, token: raw, label: existing.label, createdAt: existing.createdAt, expiresAt: existing.expiresAt, maxDevices: existing.maxDevices, reused: true };
      } catch { /* anahtar değişmişse yeni üret */ }
    }
  }
  const raw = crypto.randomBytes(32).toString("hex");
  const expiresAt = expiresInHours && expiresInHours > 0 ? new Date(Date.now() + expiresInHours * 60 * 60 * 1000) : null;
  const md = Number.isInteger(maxDevices) && maxDevices > 0 ? Math.min(maxDevices, 20) : null;
  const row = await prisma.broadcastOverlayToken.create({
    data: {
      tournamentId,
      tokenHash: hashToken(raw),
      label: label || null,
      allowedIp: allowedIp || null,
      allowedReferrer: allowedReferrer || null,
      createdBy: adminUserId,
      expiresAt,
      purpose: purpose || null,
      tokenEnc: purpose ? encryptField(raw) : null,
      maxDevices: md,
    },
  });
  return { id: row.id, token: raw, label: row.label, createdAt: row.createdAt, expiresAt: row.expiresAt, maxDevices: row.maxDevices, reused: false };
}

const normIp = (ip) => String(ip || "").replace(/^::ffff:/, "");
const deviceHash = (ctx) => crypto.createHash("sha256").update(`${normIp(ctx.ip)}|${ctx.ua || ""}`).digest("hex").slice(0, 16);
const parseDevices = (row) => { try { const a = JSON.parse(row.devicesJson || "[]"); return Array.isArray(a) ? a : []; } catch { return []; } };

// Geçerliyse { tournamentId, tokenId } döner, aksi halde null. `ctx` (ip/referrer)
// verilirse ve token'a bir kısıt tanımlıysa eşleşmeyen istek reddedilir (null döner)
// — bu isteğin kendisi bloklanır ama token iptal edilmez (admin panelden ayrıca
// iptal edilebilir, bkz. revokeOverlayToken).
async function verifyOverlayToken(rawToken, ctx = {}) {
  if (!rawToken) return null;
  const row = await prisma.broadcastOverlayToken.findUnique({ where: { tokenHash: hashToken(rawToken) } });
  if (!row || row.revokedAt) return null;
  if (row.expiresAt && row.expiresAt.getTime() < Date.now()) return null;
  if (row.allowedIp && ctx.ip && normIp(row.allowedIp) !== normIp(ctx.ip)) return null;
  if (row.allowedReferrer && ctx.referrer && !ctx.referrer.startsWith(row.allowedReferrer)) return null;
  // 2026-12-15 (o3) — cihaz sınırı. Cihaz bilgisi (ip/ua) verilmeyen iç çağrılar sınırdan muaf.
  if (row.maxDevices && (ctx.ip || ctx.ua)) {
    const h = deviceHash(ctx);
    const devices = parseDevices(row);
    if (!devices.some((d) => d.h === h)) {
      if (devices.length >= row.maxDevices) {
        prisma.broadcastOverlayToken.update({ where: { id: row.id }, data: { blockedCount: { increment: 1 } } }).catch(() => {});
        return null;
      }
      devices.push({ h, ip: normIp(ctx.ip) || null, ua: (ctx.ua || "").slice(0, 120), at: new Date().toISOString() });
      // yarış: iki yeni cihaz aynı anda gelirse ikisi de yazabilir — sınır en fazla 1 aşılır, kabul edilebilir
      await prisma.broadcastOverlayToken.update({ where: { id: row.id }, data: { devicesJson: JSON.stringify(devices) } }).catch(() => {});
    }
  }
  // best-effort — token kullanımını izlemek audit için faydalı, isteği bloklamamalı
  prisma.broadcastOverlayToken.update({ where: { id: row.id }, data: { lastUsedAt: new Date() } }).catch(() => {});
  return { tournamentId: row.tournamentId, tokenId: row.id, purpose: row.purpose || null, createdBy: row.createdBy, label: row.label };
}

async function revokeOverlayToken(tokenId, tournamentId) {
  const result = await prisma.broadcastOverlayToken.updateMany({
    where: { id: tokenId, tournamentId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  return result.count > 0;
}

// Faz 5 — spec madde 10 "Tüm oturumları kapat". Bir turnuvanın TÜM aktif
// overlay token'larını tek seferde iptal eder (ör. token sızıntısı şüphesi).
async function revokeAllTokens(tournamentId) {
  const result = await prisma.broadcastOverlayToken.updateMany({
    where: { tournamentId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  return result.count;
}

async function listOverlayTokens(tournamentId) {
  const rows = await prisma.broadcastOverlayToken.findMany({
    where: { tournamentId },
    orderBy: { createdAt: "desc" },
    select: { id: true, label: true, allowedIp: true, allowedReferrer: true, createdBy: true, createdAt: true, lastUsedAt: true, revokedAt: true, expiresAt: true, purpose: true, maxDevices: true, devicesJson: true, blockedCount: true },
  });
  // tokenHash / tokenEnc asla döndürülmez; cihazlar yalnız sayı + kısa bilgi
  return rows.map(({ devicesJson, ...r }) => ({ ...r, devices: parseDevices({ devicesJson }).map((d) => ({ ip: d.ip, ua: d.ua, at: d.at })) }));
}

// 2026-12-15 (f1) — kullanılmayan linkleri toplu iptal: hiç kullanılmamış ve 1 günden
// eski, ya da 14 günden beri kullanılmayan. Panel önizleme linkleri dahil.
async function revokeUnused(tournamentId) {
  const now = Date.now();
  const r = await prisma.broadcastOverlayToken.updateMany({
    where: {
      tournamentId, revokedAt: null,
      OR: [
        { lastUsedAt: null, createdAt: { lt: new Date(now - 24 * 3600e3) } },
        { lastUsedAt: { lt: new Date(now - 14 * 24 * 3600e3) } },
      ],
    },
    data: { revokedAt: new Date() },
  });
  return r.count;
}

async function resetDevices(tokenId, tournamentId) {
  const r = await prisma.broadcastOverlayToken.updateMany({ where: { id: tokenId, tournamentId }, data: { devicesJson: null, blockedCount: 0 } });
  return r.count > 0;
}

module.exports = { createOverlayToken, verifyOverlayToken, revokeOverlayToken, revokeAllTokens, listOverlayTokens, revokeUnused, resetDevices };
