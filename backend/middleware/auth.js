// 4WOS — giriş ve yetki ara katmanları. önceki sürümdeki ban/dondurma/IP yasağı/finans/TOTP kuralları
// alınmadı; yerine: hesap pasifse giriş yok, token sürümü (tokenVersion) eşleşmeli.
const jwt = require("jsonwebtoken");
const prisma = require("../lib/prisma");
const { BROADCAST_MANAGE_ROLES } = require("../lib/permissions");

const getClientIp = (req) =>
  (req.headers["x-forwarded-for"] || "").split(",")[0].trim() || req.socket?.remoteAddress || null;

function readToken(req) {
  const cookieToken = req.cookies?.accessToken;
  const h = req.headers.authorization;
  const bearer = h?.startsWith("Bearer ") ? h.slice(7) : null;
  for (const t of [cookieToken, bearer]) {
    if (!t) continue;
    try { return jwt.verify(t, process.env.JWT_SECRET); } catch { /* sıradaki aday */ }
  }
  return null;
}

const USER_SELECT = { id: true, username: true, email: true, role: true, isBanned: true, tokenVersion: true };

const protect = async (req, res, next) => {
  try {
    const decoded = readToken(req);
    if (!decoded) return res.status(401).json({ success: false, message: "Giriş yapmanız gerekiyor" });
    const user = await prisma.user.findUnique({ where: { id: decoded.id }, select: USER_SELECT });
    if (!user) return res.status(401).json({ success: false, message: "Kullanıcı bulunamadı" });
    if (user.isBanned) return res.status(403).json({ success: false, message: "Hesabınız pasif. Yöneticinize başvurun." });
    if (decoded.version === undefined || decoded.version !== user.tokenVersion) {
      return res.status(401).json({ success: false, message: "Oturum geçersiz, lütfen tekrar giriş yapın" });
    }
    req.user = user;
    req.clientIp = getClientIp(req);
    next();
  } catch {
    return res.status(401).json({ success: false, message: "Geçersiz token" });
  }
};

// Token yoksa reddetmez; varsa req.user'ı doldurur.
const getOptionalUser = async (req, res, next) => {
  try {
    const decoded = readToken(req);
    if (decoded) {
      const user = await prisma.user.findUnique({ where: { id: decoded.id }, select: USER_SELECT });
      if (user && !user.isBanned && decoded.version === user.tokenVersion) req.user = user;
    }
  } catch { /* asla reddetmez */ }
  next();
};

const requireAnyRole = (roles) => (req, res, next) => {
  if (!roles.includes(req.user?.role)) return res.status(403).json({ success: false, message: "Bu işlem için yetkiniz yok" });
  next();
};

const strictAdminOnly = (req, res, next) => {
  if (!["ADMIN", "SUPER_ADMIN"].includes(req.user?.role)) {
    return res.status(403).json({ success: false, message: "Bu işlem için yönetici yetkisi gerekiyor" });
  }
  next();
};
const adminOnly = strictAdminOnly;

const superAdminOnly = (req, res, next) => {
  if (req.user?.role !== "SUPER_ADMIN") return res.status(403).json({ success: false, message: "Bu işlem için şirket sahibi yetkisi gerekiyor" });
  next();
};

// Yayın rolleri her zaman geçer; role=USER için BroadcastPermission kaydı aranır.
const requireBroadcastPermission = (permission, getOrganizationId) => async (req, res, next) => {
  try {
    if (BROADCAST_MANAGE_ROLES.includes(req.user?.role)) return next();
    const organizationId = await getOrganizationId(req);
    if (organizationId) {
      const grant = await prisma.broadcastPermission.findUnique({
        where: { organizationId_userId_permission: { organizationId, userId: req.user.id, permission } },
      });
      if (grant) return next();
    }
    return res.status(403).json({ success: false, message: `Bu işlem için "${permission}" yetkisi gerekiyor.` });
  } catch {
    res.status(500).json({ success: false, message: "Sunucu hatası" });
  }
};

module.exports = {
  protect, getOptionalUser, adminOnly, strictAdminOnly, superAdminOnly,
  requireAnyRole, requireBroadcastPermission, getClientIp,
};
