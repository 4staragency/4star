// 4WOS — giriş/çıkış. Hesaplar yalnız yönetici tarafından açılır (kayıt ol yok).
// Token httpOnly çerezde (accessToken, 12 saat). "Her yerden çıkış" tokenVersion'ı artırır.
const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const prisma = require("../lib/prisma");
const { protect } = require("../middleware/auth");
const { loginLimiter, ipBruteForceLimiter, passwordChangeLimiter, adminCodeLimiter, adminResetLimiter } = require("../middleware/rateLimits");
const sec = require("../lib/adminSecurity");
const { writeLog } = require("../middleware/adminLog");

const router = express.Router();
const isProd = process.env.NODE_ENV === "production";
const TOKEN_HOURS = Number(process.env.SESSION_HOURS) || 12;
const cookieOpts = () => ({
  httpOnly: true,
  secure: isProd,
  sameSite: isProd ? "strict" : "lax",
  path: "/",
  maxAge: TOKEN_HOURS * 3600 * 1000,
});
const publicUser = (u) => ({ id: u.id, username: u.username, email: u.email, role: u.role, avatar: u.avatar || null });
const MIN_PASSWORD = 10;

router.post("/login", ipBruteForceLimiter, loginLimiter, async (req, res) => {
  try {
    const login = String(req.body?.login || "").trim();
    const password = String(req.body?.password || "");
    if (!login || !password) return res.status(400).json({ success: false, message: "Kullanıcı adı/e-posta ve şifre zorunlu" });
    const userSelect = { id: true, username: true, email: true, role: true, avatar: true, password: true, isBanned: true, tokenVersion: true };
    let user = await prisma.user.findFirst({
      where: { OR: [{ email: login.toLowerCase() }, { username: login }] },
      select: userSelect,
    });
    // Kullanıcı adı büyük-küçük harf duyarsız (telefon klavyesi ilk harfi büyütebilir).
    // Yalnız tek bir eşleşme varsa kabul edilir.
    if (!user) {
      const rows = await prisma.$queryRaw`SELECT id FROM "User" WHERE lower(username) = lower(${login}) LIMIT 2`;
      if (rows.length === 1) user = await prisma.user.findUnique({ where: { id: rows[0].id }, select: userSelect });
    }
    // Aynı yanıt: hesabın var olup olmadığı belli olmasın
    const ok = user && (await bcrypt.compare(password, user.password));
    if (!ok) return res.status(401).json({ success: false, message: "Kullanıcı adı ya da şifre hatalı" });
    if (user.isBanned) return res.status(403).json({ success: false, message: "Hesabınız pasif. Yöneticinize başvurun." });
    // 2026-12-29 — tanınmayan cihazda (ya da "her girişte" ayarında) e-posta kodu
    if (await sec.codeRequired(req, user)) {
      const ch = await sec.startLogin(user, req);
      writeLog(user.id, "LOGIN_CODE_SENT", "User", user.id, `${user.username} için giriş kodu gönderildi`, req.ip, req.headers["user-agent"]).catch(() => {});
      return res.json({ success: true, needCode: true, challenge: ch.challenge, email: ch.email });
    }
    openSession(res, user);
    writeLog(user.id, "LOGIN", "User", user.id, `${user.username} giriş yaptı`, req.ip, req.headers["user-agent"]).catch(() => {});
    res.json({ success: true, user: publicUser(user) });
  } catch (e) {
    if (e instanceof sec.AdminSecError) return res.status(e.status).json({ success: false, message: e.message, ...e.extra });
    require("../lib/logger").error(e);
    res.status(500).json({ success: false, message: "Sunucu hatası" });
  }
});

function openSession(res, user) {
  const token = jwt.sign({ id: user.id, version: user.tokenVersion }, process.env.JWT_SECRET, { expiresIn: `${TOKEN_HOURS}h` });
  res.cookie("accessToken", token, cookieOpts());
}
const secFail = (res, e) => {
  if (e instanceof sec.AdminSecError) return res.status(e.status).json({ success: false, message: e.message, ...e.extra });
  if (e?.code === "MAIL_FAIL") return res.status(502).json({ success: false, message: "E-posta gönderilemedi. Biraz sonra tekrar deneyin." });
  require("../lib/logger").error(e);
  return res.status(500).json({ success: false, message: "Sunucu hatası" });
};

// Giriş kodu doğrulama → oturum (+ cihazı hatırla)
router.post("/login/code", adminCodeLimiter, async (req, res) => {
  try {
    const userId = await sec.confirmLogin(req.body?.challenge, req.body?.code);
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, username: true, email: true, role: true, avatar: true, isBanned: true, tokenVersion: true } });
    if (!user || user.isBanned) return res.status(403).json({ success: false, message: "Hesabınız pasif. Yöneticinize başvurun." });
    openSession(res, user);
    let isNew = false;
    if (req.body?.remember !== false) isNew = await sec.trustDevice(req, res, user.id);
    if (isNew) sec.notify("newDevice", user, req);
    writeLog(user.id, "LOGIN", "User", user.id, `${user.username} e-posta koduyla giriş yaptı${isNew ? " (yeni cihaz)" : ""}`, req.ip, req.headers["user-agent"]).catch(() => {});
    res.json({ success: true, user: publicUser(user) });
  } catch (e) { secFail(res, e); }
});
router.post("/login/resend", adminCodeLimiter, async (req, res) => {
  try { await sec.resendLogin(req.body?.challenge, req); res.json({ success: true }); } catch (e) { secFail(res, e); }
});

// Şifremi unuttum (yanıt her durumda aynı: hesabın var olup olmadığı belli olmasın)
router.post("/forgot", adminResetLimiter, async (req, res) => {
  try {
    await sec.requestReset(req.body?.login);
    res.json({ success: true, message: "Hesap bir yöneticiye aitse kayıtlı e-posta adresine sıfırlama bağlantısı gönderildi." });
  } catch (e) {
    if (e instanceof sec.AdminSecError && e.status !== 503 && e.status !== 400) return res.json({ success: true, message: "Hesap bir yöneticiye aitse kayıtlı e-posta adresine sıfırlama bağlantısı gönderildi." });
    secFail(res, e);
  }
});
router.get("/reset/check", adminCodeLimiter, async (req, res) => {
  const r = await sec.findReset(String(req.query.t || "")).catch(() => null);
  res.json({ success: true, valid: !!r });
});
router.post("/reset", adminCodeLimiter, async (req, res) => {
  try {
    const next = String(req.body?.password || "");
    if (next.length < MIN_PASSWORD) return res.status(400).json({ success: false, message: `Yeni şifre en az ${MIN_PASSWORD} karakter olmalı` });
    const userId = await sec.useReset(req.body?.token);
    const user = await prisma.user.update({ where: { id: userId }, data: { password: await bcrypt.hash(next, 12), tokenVersion: { increment: 1 } }, select: { id: true, username: true, email: true, role: true, avatar: true, isBanned: true, tokenVersion: true } });
    await sec.forgetDevices(user.id);
    writeLog(user.id, "PASSWORD_RESET", "User", user.id, `${user.username} panel şifresini e-posta bağlantısıyla sıfırladı`, req.ip, req.headers["user-agent"]).catch(() => {});
    sec.notify("passwordChanged", user, req, "reset");
    res.json({ success: true });
  } catch (e) { secFail(res, e); }
});

router.post("/logout", (req, res) => {
  res.clearCookie("accessToken", { path: "/", httpOnly: true, sameSite: isProd ? "strict" : "lax", secure: isProd });
  res.json({ success: true });
});

router.post("/logout-all", protect, async (req, res) => {
  await prisma.user.update({ where: { id: req.user.id }, data: { tokenVersion: { increment: 1 } } });
  res.clearCookie("accessToken", { path: "/", httpOnly: true, sameSite: isProd ? "strict" : "lax", secure: isProd });
  res.json({ success: true });
});

router.get("/me", protect, async (req, res) => {
  const u = await prisma.user.findUnique({ where: { id: req.user.id }, select: { id: true, username: true, email: true, role: true, avatar: true } });
  res.json({ success: true, user: publicUser(u) });
});

router.post("/change-password", protect, passwordChangeLimiter, async (req, res) => {
  try {
    const current = String(req.body?.currentPassword || "");
    const next = String(req.body?.newPassword || "");
    if (next.length < MIN_PASSWORD) return res.status(400).json({ success: false, message: `Yeni şifre en az ${MIN_PASSWORD} karakter olmalı` });
    const u = await prisma.user.findUnique({ where: { id: req.user.id }, select: { password: true, username: true, email: true } });
    if (!(await bcrypt.compare(current, u.password))) return res.status(400).json({ success: false, message: "Mevcut şifre hatalı" });
    // Şifre değişince diğer oturumlar kapanır; bu oturum yeni token alır
    const updated = await prisma.user.update({
      where: { id: req.user.id },
      data: { password: await bcrypt.hash(next, 12), tokenVersion: { increment: 1 } },
      select: { id: true, tokenVersion: true },
    });
    const token = jwt.sign({ id: updated.id, version: updated.tokenVersion }, process.env.JWT_SECRET, { expiresIn: `${TOKEN_HOURS}h` });
    res.cookie("accessToken", token, cookieOpts());
    await sec.forgetDevices(req.user.id, req);
    sec.notify("passwordChanged", { id: req.user.id, username: u.username, email: u.email }, req, "change");
    writeLog(req.user.id, "PASSWORD_CHANGE", "User", req.user.id, `${req.user.username} şifresini değiştirdi`, req.ip, req.headers["user-agent"]).catch(() => {});
    res.json({ success: true });
  } catch (e) {
    require("../lib/logger").error(e);
    res.status(500).json({ success: false, message: "Sunucu hatası" });
  }
});

module.exports = router;
module.exports.MIN_PASSWORD = MIN_PASSWORD;
