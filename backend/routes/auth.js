// 4WOS — giriş/çıkış. Hesaplar yalnız yönetici tarafından açılır (kayıt ol yok).
// Token httpOnly çerezde (accessToken, 12 saat). "Her yerden çıkış" tokenVersion'ı artırır.
const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const prisma = require("../lib/prisma");
const { protect } = require("../middleware/auth");
const { loginLimiter, ipBruteForceLimiter, passwordChangeLimiter } = require("../middleware/rateLimits");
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
    const token = jwt.sign({ id: user.id, version: user.tokenVersion }, process.env.JWT_SECRET, { expiresIn: `${TOKEN_HOURS}h` });
    res.cookie("accessToken", token, cookieOpts());
    writeLog(user.id, "LOGIN", "User", user.id, `${user.username} giriş yaptı`, req.ip, req.headers["user-agent"]).catch(() => {});
    res.json({ success: true, user: publicUser(user) });
  } catch (e) {
    require("../lib/logger").error(e);
    res.status(500).json({ success: false, message: "Sunucu hatası" });
  }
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
    const u = await prisma.user.findUnique({ where: { id: req.user.id }, select: { password: true } });
    if (!(await bcrypt.compare(current, u.password))) return res.status(400).json({ success: false, message: "Mevcut şifre hatalı" });
    // Şifre değişince diğer oturumlar kapanır; bu oturum yeni token alır
    const updated = await prisma.user.update({
      where: { id: req.user.id },
      data: { password: await bcrypt.hash(next, 12), tokenVersion: { increment: 1 } },
      select: { id: true, tokenVersion: true },
    });
    const token = jwt.sign({ id: updated.id, version: updated.tokenVersion }, process.env.JWT_SECRET, { expiresIn: `${TOKEN_HOURS}h` });
    res.cookie("accessToken", token, cookieOpts());
    writeLog(req.user.id, "PASSWORD_CHANGE", "User", req.user.id, `${req.user.username} şifresini değiştirdi`, req.ip, req.headers["user-agent"]).catch(() => {});
    res.json({ success: true });
  } catch (e) {
    require("../lib/logger").error(e);
    res.status(500).json({ success: false, message: "Sunucu hatası" });
  }
});

module.exports = router;
module.exports.MIN_PASSWORD = MIN_PASSWORD;
