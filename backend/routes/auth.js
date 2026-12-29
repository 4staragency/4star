// 4STAR yönetim paneli — giriş, oturumlar ve hesap güvenliği. Hesaplar yalnız yönetici tarafından açılır.
// 2026-12-29: sunucu tarafı oturum (4 saat, 30 dk işlemsizlik), doğrulama uygulaması (TOTP) ve kurtarma
// kodları, yeni cihazda e-posta kodu, yeniden doğrulama, oturum listesi, şüpheli giriş uyarıları.
const express = require("express");
const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const prisma = require("../lib/prisma");
const { protect } = require("../middleware/auth");
const { loginLimiter, ipBruteForceLimiter, passwordChangeLimiter, adminCodeLimiter, adminResetLimiter, reauthLimiter } = require("../middleware/rateLimits");
const sec = require("../lib/adminSecurity");
const pa = require("../lib/panelAuth");
const { writeLog } = require("../middleware/adminLog");

const router = express.Router();
const isProd = process.env.NODE_ENV === "production";
const cookieOpts = () => ({ httpOnly: true, secure: isProd, sameSite: isProd ? "strict" : "lax", path: "/", maxAge: pa.SESSION_HOURS * 3600 * 1000 });
const clearOpts = { path: "/", httpOnly: true, sameSite: isProd ? "strict" : "lax", secure: isProd };
const publicUser = (u) => ({ id: u.id, username: u.username, email: u.email, role: u.role, avatar: u.avatar || null });
const USER_SELECT = { id: true, username: true, email: true, role: true, avatar: true, isBanned: true, tokenVersion: true, totpEnabled: true };
const MIN_PASSWORD = pa.MIN_PASSWORD;
const sha = (t) => crypto.createHash("sha256").update(String(t)).digest("hex");
const ua = (req) => req.headers["user-agent"];
const log = (req, userId, action, detail) => writeLog(userId, action, "User", userId, detail, req.ip, ua(req)).catch(() => {});

const secFail = (res, e) => {
  if (e instanceof sec.AdminSecError) return res.status(e.status).json({ success: false, message: e.message, ...e.extra });
  if (e?.code === "MAIL_FAIL") return res.status(502).json({ success: false, message: "E-posta gönderilemedi. Biraz sonra tekrar deneyin." });
  require("../lib/logger").error(e);
  return res.status(500).json({ success: false, message: "Sunucu hatası" });
};

// Oturum aç: sunucu kaydı + çerez. Ülke daha önce görülmediyse uyarı.
async function openSession(req, res, user, how) {
  const s = await pa.createSession(req, user.id);
  const token = jwt.sign({ id: user.id, version: user.tokenVersion, sid: s.id }, process.env.JWT_SECRET, { expiresIn: `${pa.SESSION_HOURS}h` });
  res.cookie("accessToken", token, cookieOpts());
  log(req, user.id, "LOGIN", `${user.username} giriş yaptı (${how})`);
  pa.checkNewCountry(user, s, req).catch(() => {});
  return s;
}

// ── Giriş ────────────────────────────────────────────────────────────────
router.post("/login", ipBruteForceLimiter, loginLimiter, async (req, res) => {
  try {
    const login = String(req.body?.login || "").trim();
    const password = String(req.body?.password || "");
    if (!login || !password) return res.status(400).json({ success: false, message: "Kullanıcı adı/e-posta ve şifre zorunlu" });
    const userSelect = { ...USER_SELECT, password: true };
    let user = await prisma.user.findFirst({ where: { OR: [{ email: login.toLowerCase() }, { username: login }] }, select: userSelect });
    // Kullanıcı adı büyük-küçük harf duyarsız; yalnız tek eşleşme kabul edilir
    if (!user) {
      const rows = await prisma.$queryRaw`SELECT id FROM "User" WHERE lower(username) = lower(${login}) LIMIT 2`;
      if (rows.length === 1) user = await prisma.user.findUnique({ where: { id: rows[0].id }, select: userSelect });
    }
    const ok = user && (await bcrypt.compare(password, user.password));
    if (!ok) {
      if (user) pa.noteFailure(user, req, "hatalı şifre").catch(() => {});
      return res.status(401).json({ success: false, message: "Kullanıcı adı ya da şifre hatalı" });
    }
    if (user.isBanned) return res.status(403).json({ success: false, message: "Hesabınız pasif. Yöneticinize başvurun." });
    // Doğrulama uygulaması açıksa her girişte uygulama kodu istenir (e-posta gönderilmez)
    if (user.totpEnabled) {
      const challenge = crypto.randomBytes(32).toString("base64url");
      await prisma.adminCode.updateMany({ where: { userId: user.id, purpose: "TOTP", usedAt: null }, data: { usedAt: new Date() } });
      await prisma.adminCode.create({ data: { userId: user.id, purpose: "TOTP", codeHash: "-", challengeHash: sha(challenge), expiresAt: new Date(Date.now() + 10 * 60e3) } });
      return res.json({ success: true, needTotp: true, challenge });
    }
    // Yoksa tanınmayan cihazda (ya da "her girişte" ayarında) e-posta kodu
    if (await sec.codeRequired(req, user)) {
      const ch = await sec.startLogin(user, req);
      log(req, user.id, "LOGIN_CODE_SENT", `${user.username} için giriş kodu gönderildi`);
      return res.json({ success: true, needCode: true, challenge: ch.challenge, email: ch.email });
    }
    await openSession(req, res, user, "şifre");
    res.json({ success: true, user: publicUser(user) });
  } catch (e) { secFail(res, e); }
});

// Uygulama kodu ya da kurtarma kodu ile girişi tamamla
router.post("/login/totp", adminCodeLimiter, async (req, res) => {
  try {
    const c = String(req.body?.challenge || "");
    const row = c.length >= 30 && c.length <= 100 ? await prisma.adminCode.findUnique({ where: { challengeHash: sha(c) } }) : null;
    if (!row || row.purpose !== "TOTP" || row.usedAt || row.expiresAt < new Date()) return res.status(400).json({ success: false, restart: true, message: "Giriş oturumu sona erdi. Yeniden giriş yapın." });
    const user = await prisma.user.findUnique({ where: { id: row.userId }, select: USER_SELECT });
    if (!user || user.isBanned) return res.status(403).json({ success: false, message: "Hesabınız pasif. Yöneticinize başvurun." });
    const r = await pa.verifySecondFactor(user.id, req.body?.code);
    if (!r.ok) {
      const n = row.attempts + 1;
      await prisma.adminCode.update({ where: { id: row.id }, data: { attempts: n, ...(n >= 5 ? { usedAt: new Date() } : {}) } });
      pa.noteFailure(user, req, "hatalı doğrulama kodu").catch(() => {});
      const left = 5 - n;
      return res.status(400).json({ success: false, ...(left > 0 ? {} : { restart: true }), message: left > 0 ? `Kod hatalı. ${left} deneme hakkınız kaldı.` : "Çok fazla yanlış deneme. Yeniden giriş yapın." });
    }
    await prisma.adminCode.update({ where: { id: row.id }, data: { usedAt: new Date() } });
    await openSession(req, res, user, r.used === "recovery" ? "kurtarma kodu" : "doğrulama uygulaması");
    if (r.used === "recovery") {
      log(req, user.id, "2FA_RECOVERY_USED", `${user.username} kurtarma koduyla giriş yaptı (${r.left} kod kaldı)`);
      pa.sendAlert(user, "recovery", [["Hesap", user.username], ["Kalan kurtarma kodu", String(r.left)], ["Tarih", `${pa.fmtTime(new Date())} (TSİ)`]], req);
    }
    res.json({ success: true, user: publicUser(user), recoveryLeft: r.used === "recovery" ? r.left : undefined });
  } catch (e) { secFail(res, e); }
});

// E-posta koduyla girişi tamamla (+ cihazı hatırla)
router.post("/login/code", adminCodeLimiter, async (req, res) => {
  try {
    let userId;
    try { userId = await sec.confirmLogin(req.body?.challenge, req.body?.code); } catch (e) {
      const c = String(req.body?.challenge || "");
      const row = c.length >= 30 && c.length <= 100 ? await prisma.adminCode.findUnique({ where: { challengeHash: sha(c) }, select: { userId: true } }).catch(() => null) : null;
      if (row) { const u = await prisma.user.findUnique({ where: { id: row.userId }, select: { id: true, username: true, email: true } }); if (u) pa.noteFailure(u, req, "hatalı e-posta kodu").catch(() => {}); }
      throw e;
    }
    const user = await prisma.user.findUnique({ where: { id: userId }, select: USER_SELECT });
    if (!user || user.isBanned) return res.status(403).json({ success: false, message: "Hesabınız pasif. Yöneticinize başvurun." });
    let isNew = false;
    if (req.body?.remember !== false) isNew = await sec.trustDevice(req, res, user.id);
    await openSession(req, res, user, `e-posta kodu${isNew ? ", yeni cihaz" : ""}`);
    if (isNew) sec.notify("newDevice", user, req);
    res.json({ success: true, user: publicUser(user) });
  } catch (e) { secFail(res, e); }
});
router.post("/login/resend", adminCodeLimiter, async (req, res) => {
  try { await sec.resendLogin(req.body?.challenge, req); res.json({ success: true }); } catch (e) { secFail(res, e); }
});

// ── Şifremi unuttum ──────────────────────────────────────────────────────
const FORGOT_MSG = "Hesap bir yöneticiye aitse kayıtlı e-posta adresine sıfırlama bağlantısı gönderildi.";
router.post("/forgot", adminResetLimiter, async (req, res) => {
  try {
    await sec.requestReset(req.body?.login);
    res.json({ success: true, message: FORGOT_MSG });
  } catch (e) {
    if (e instanceof sec.AdminSecError && e.status !== 503 && e.status !== 400) return res.json({ success: true, message: FORGOT_MSG });
    if (e?.code === "MAIL_FAIL") return res.json({ success: true, message: FORGOT_MSG });
    secFail(res, e);
  }
});
router.get("/reset/check", adminCodeLimiter, async (req, res) => {
  const r = await sec.findReset(String(req.query.t || "")).catch(() => null);
  res.json({ success: true, valid: !!r, needTotp: r ? !!(await prisma.user.findUnique({ where: { id: r.userId }, select: { totpEnabled: true } }))?.totpEnabled : false });
});
router.post("/reset", adminCodeLimiter, async (req, res) => {
  try {
    const next = String(req.body?.password || "");
    const r = await sec.findReset(req.body?.token);
    if (!r) return res.status(400).json({ success: false, message: "Bağlantı geçersiz ya da süresi dolmuş. Yeniden şifre sıfırlama isteyin." });
    const u0 = await prisma.user.findUnique({ where: { id: r.userId }, select: { username: true, email: true, totpEnabled: true } });
    const problem = pa.passwordProblem(next, u0);
    if (problem) return res.status(400).json({ success: false, message: problem });
    // Doğrulama uygulaması açıksa yalnız e-posta bağlantısı yetmez: uygulama ya da kurtarma kodu da istenir
    if (u0.totpEnabled) {
      const v = await pa.verifySecondFactor(r.userId, req.body?.code);
      if (!v.ok) return res.status(400).json({ success: false, needTotp: true, message: "Doğrulama uygulamasındaki kodu ya da bir kurtarma kodunu girin" });
    }
    const userId = await sec.useReset(req.body?.token);
    const user = await prisma.user.update({ where: { id: userId }, data: { password: await bcrypt.hash(next, 12), tokenVersion: { increment: 1 } }, select: USER_SELECT });
    await sec.forgetDevices(user.id);
    await pa.revokeOthers(user.id);
    log(req, user.id, "PASSWORD_RESET", `${user.username} panel şifresini e-posta bağlantısıyla sıfırladı`);
    sec.notify("passwordChanged", user, req, "reset");
    res.json({ success: true });
  } catch (e) { secFail(res, e); }
});

// ── Çıkış ────────────────────────────────────────────────────────────────
router.post("/logout", async (req, res) => {
  try {
    const d = jwt.verify(req.cookies?.accessToken || "", process.env.JWT_SECRET);
    if (d?.sid) await pa.revokeSession(d.sid);
  } catch { /* zaten geçersiz */ }
  res.clearCookie("accessToken", clearOpts);
  res.json({ success: true });
});
router.post("/logout-all", protect, async (req, res) => {
  await prisma.user.update({ where: { id: req.user.id }, data: { tokenVersion: { increment: 1 } } });
  await pa.revokeOthers(req.user.id);
  log(req, req.user.id, "SESSION_REVOKE_ALL", `${req.user.username} bütün oturumlarını kapattı`);
  res.clearCookie("accessToken", clearOpts);
  res.json({ success: true });
});

router.get("/me", protect, async (req, res) => {
  const u = await prisma.user.findUnique({ where: { id: req.user.id }, select: { id: true, username: true, email: true, role: true, avatar: true } });
  res.json({ success: true, user: publicUser(u), session: { expiresAt: req.adminSession.expiresAt, idleMinutes: pa.IDLE_MINUTES } });
});

// ── Yeniden doğrulama (hassas işlemlerden önce) ──────────────────────────
router.post("/reauth", protect, reauthLimiter, async (req, res) => {
  try {
    const u = await prisma.user.findUnique({ where: { id: req.user.id }, select: { id: true, username: true, email: true, password: true, totpEnabled: true } });
    if (!(await bcrypt.compare(String(req.body?.password || ""), u.password))) {
      pa.noteFailure(u, req, "yeniden doğrulamada hatalı şifre").catch(() => {});
      return res.status(400).json({ success: false, message: "Şifre hatalı" });
    }
    if (u.totpEnabled) {
      const v = await pa.verifySecondFactor(u.id, req.body?.code);
      if (!v.ok) return res.status(400).json({ success: false, needTotp: true, message: "Doğrulama uygulamasındaki kodu girin" });
    }
    await prisma.adminSession.update({ where: { id: req.adminSession.id }, data: { reauthAt: new Date() } });
    res.json({ success: true, minutes: pa.REAUTH_MINUTES });
  } catch (e) { secFail(res, e); }
});

// ── Şifre değiştirme ─────────────────────────────────────────────────────
router.post("/change-password", protect, passwordChangeLimiter, async (req, res) => {
  try {
    const current = String(req.body?.currentPassword || "");
    const next = String(req.body?.newPassword || "");
    const u = await prisma.user.findUnique({ where: { id: req.user.id }, select: { password: true, username: true, email: true } });
    if (!(await bcrypt.compare(current, u.password))) return res.status(400).json({ success: false, message: "Mevcut şifre hatalı" });
    if (current === next) return res.status(400).json({ success: false, message: "Yeni şifre eskisiyle aynı olamaz" });
    const problem = pa.passwordProblem(next, u);
    if (problem) return res.status(400).json({ success: false, message: problem });
    const updated = await prisma.user.update({ where: { id: req.user.id }, data: { password: await bcrypt.hash(next, 12), tokenVersion: { increment: 1 } }, select: { id: true, tokenVersion: true } });
    // Diğer oturumlar kapanır; bu oturum aynı kayıtla yeni çerez alır
    await pa.revokeOthers(req.user.id, req.adminSession.id);
    const token = jwt.sign({ id: updated.id, version: updated.tokenVersion, sid: req.adminSession.id }, process.env.JWT_SECRET, { expiresIn: `${Math.max(1, Math.round((req.adminSession.expiresAt - Date.now()) / 60000))}m` });
    res.cookie("accessToken", token, cookieOpts());
    await sec.forgetDevices(req.user.id, req);
    sec.notify("passwordChanged", { id: req.user.id, username: u.username, email: u.email }, req, "change");
    log(req, req.user.id, "PASSWORD_CHANGE", `${req.user.username} şifresini değiştirdi`);
    res.json({ success: true });
  } catch (e) { secFail(res, e); }
});

// ── Güvenlik özeti, oturumlar ────────────────────────────────────────────
const EVENT_LABEL = {
  LOGIN: "Giriş", LOGIN_FAILED: "Başarısız deneme", LOGIN_CODE_SENT: "Giriş kodu gönderildi", PASSWORD_CHANGE: "Şifre değişti", PASSWORD_RESET: "Şifre sıfırlandı",
  "2FA_ENABLE": "Doğrulama uygulaması açıldı", "2FA_DISABLE": "Doğrulama uygulaması kapatıldı", "2FA_RECOVERY_NEW": "Yeni kurtarma kodları", "2FA_RECOVERY_USED": "Kurtarma koduyla giriş",
  SESSION_REVOKE: "Oturum kapatıldı", SESSION_REVOKE_ALL: "Bütün oturumlar kapatıldı",
};
router.get("/security", protect, async (req, res) => {
  const uid = req.user.id;
  const week = new Date(Date.now() - 7 * 864e5);
  const [u, sessions, events, logins, failed, newDevices] = await Promise.all([
    prisma.user.findUnique({ where: { id: uid }, select: { totpEnabled: true, totpEnabledAt: true, totpRecovery: true, email: true } }),
    prisma.adminSession.findMany({ where: { userId: uid, revokedAt: null, expiresAt: { gt: new Date() }, lastSeenAt: { gt: new Date(Date.now() - pa.IDLE_MINUTES * 60e3) } }, orderBy: { lastSeenAt: "desc" } }),
    prisma.adminLog.findMany({ where: { adminId: uid, action: { in: Object.keys(EVENT_LABEL) } }, orderBy: { createdAt: "desc" }, take: 40, select: { id: true, action: true, detail: true, userAgent: true, createdAt: true } }),
    prisma.adminLog.count({ where: { adminId: uid, action: "LOGIN", createdAt: { gt: week } } }),
    prisma.adminLog.count({ where: { adminId: uid, action: "LOGIN_FAILED", createdAt: { gt: week } } }),
    prisma.adminLog.count({ where: { adminId: uid, action: "LOGIN", detail: { contains: "yeni cihaz" }, createdAt: { gt: week } } }),
  ]);
  const left = (() => { try { return JSON.parse(u.totpRecovery || "[]").length; } catch { return 0; } })();
  res.json({
    success: true,
    totp: { enabled: u.totpEnabled, since: u.totpEnabledAt, recoveryLeft: u.totpEnabled ? left : 0 },
    email: u.email,
    policy: { sessionHours: pa.SESSION_HOURS, idleMinutes: pa.IDLE_MINUTES, minPassword: pa.MIN_PASSWORD, reauthMinutes: pa.REAUTH_MINUTES },
    stats: { logins, failed, newDevices },
    sessions: sessions.map((s) => ({ id: s.id, label: s.label, country: s.country, createdAt: s.createdAt, lastSeenAt: s.lastSeenAt, expiresAt: s.expiresAt, current: s.id === req.adminSession.id })),
    events: events.map((e) => ({ id: e.id, action: e.action, label: EVENT_LABEL[e.action] || e.action, detail: e.detail, device: e.userAgent ? sec.deviceLabel(e.userAgent) : null, createdAt: e.createdAt })),
  });
});
router.delete("/sessions/:id", protect, async (req, res) => {
  const s = await prisma.adminSession.findUnique({ where: { id: String(req.params.id) } });
  if (!s || s.userId !== req.user.id) return res.status(404).json({ success: false, message: "Oturum bulunamadı" });
  await pa.revokeSession(s.id);
  log(req, req.user.id, "SESSION_REVOKE", `${req.user.username} bir oturumu kapattı (${s.label || "cihaz"})`);
  res.json({ success: true, current: s.id === req.adminSession.id });
});
router.post("/sessions/revoke-others", protect, pa.requireRecentAuth, async (req, res) => {
  const r = await pa.revokeOthers(req.user.id, req.adminSession.id);
  await sec.forgetDevices(req.user.id, req);
  log(req, req.user.id, "SESSION_REVOKE_ALL", `${req.user.username} diğer bütün oturumlarını kapattı (${r.count})`);
  res.json({ success: true, count: r.count });
});

// ── Doğrulama uygulaması (TOTP) ──────────────────────────────────────────
const notify2fa = (req, user, what) => {
  const mailer = require("../lib/mailer");
  if (!mailer.isConfigured() || !user.email || /\.(local|test|example|invalid)$/i.test(user.email)) return;
  mailer.send(require("../lib/memberMails").admin2fa(user, what, sec.deviceLabel(ua(req)), pa.fmtTime(new Date()))).catch(() => {});
};
router.post("/2fa/setup", protect, pa.requireRecentAuth, async (req, res) => {
  try {
    const u = await prisma.user.findUnique({ where: { id: req.user.id }, select: { totpEnabled: true, username: true } });
    if (u.totpEnabled) return res.status(400).json({ success: false, message: "Doğrulama uygulaması zaten açık" });
    const secret = pa.newTotpSecret();
    await prisma.user.update({ where: { id: req.user.id }, data: { totpSecret: pa.seal(secret), totpLastStep: null } });
    const url = pa.otpauthUrl(secret, u.username);
    const qr = await require("qrcode").toDataURL(url, { margin: 1, width: 240, errorCorrectionLevel: "M", color: { dark: "#0B1124", light: "#FFFFFF" } });
    res.json({ success: true, qr, secret: secret.replace(/(.{4})/g, "$1 ").trim(), url });
  } catch (e) { secFail(res, e); }
});
router.post("/2fa/enable", protect, adminCodeLimiter, async (req, res) => {
  try {
    const u = await prisma.user.findUnique({ where: { id: req.user.id }, select: { id: true, username: true, email: true, totpEnabled: true, totpSecret: true } });
    if (u.totpEnabled) return res.status(400).json({ success: false, message: "Doğrulama uygulaması zaten açık" });
    const secret = pa.open(u.totpSecret);
    const step = secret ? pa.totpCheck(secret, req.body?.code, null) : null;
    if (step == null) return res.status(400).json({ success: false, message: "Kod hatalı. Uygulamadaki güncel 6 haneli kodu yazın." });
    const codes = pa.newRecoveryCodes();
    await prisma.user.update({ where: { id: u.id }, data: { totpEnabled: true, totpEnabledAt: new Date(), totpLastStep: step, totpRecovery: JSON.stringify(codes.map((c) => pa.rcHash(u.id, c))) } });
    log(req, u.id, "2FA_ENABLE", `${u.username} doğrulama uygulamasını açtı`);
    notify2fa(req, u, "enabled");
    res.json({ success: true, recoveryCodes: codes });
  } catch (e) { secFail(res, e); }
});
router.post("/2fa/disable", protect, pa.requireRecentAuth, adminCodeLimiter, async (req, res) => {
  try {
    const u = await prisma.user.findUnique({ where: { id: req.user.id }, select: { id: true, username: true, email: true, totpEnabled: true } });
    if (!u.totpEnabled) return res.status(400).json({ success: false, message: "Doğrulama uygulaması zaten kapalı" });
    const v = await pa.verifySecondFactor(u.id, req.body?.code);
    if (!v.ok) return res.status(400).json({ success: false, message: "Kod hatalı" });
    await prisma.user.update({ where: { id: u.id }, data: { totpEnabled: false, totpSecret: null, totpRecovery: null, totpEnabledAt: null, totpLastStep: null } });
    log(req, u.id, "2FA_DISABLE", `${u.username} doğrulama uygulamasını kapattı`);
    notify2fa(req, u, "disabled");
    res.json({ success: true });
  } catch (e) { secFail(res, e); }
});
router.post("/2fa/recovery", protect, pa.requireRecentAuth, async (req, res) => {
  try {
    const u = await prisma.user.findUnique({ where: { id: req.user.id }, select: { id: true, username: true, email: true, totpEnabled: true } });
    if (!u.totpEnabled) return res.status(400).json({ success: false, message: "Önce doğrulama uygulamasını açın" });
    const codes = pa.newRecoveryCodes();
    await prisma.user.update({ where: { id: u.id }, data: { totpRecovery: JSON.stringify(codes.map((c) => pa.rcHash(u.id, c))) } });
    log(req, u.id, "2FA_RECOVERY_NEW", `${u.username} yeni kurtarma kodları oluşturdu`);
    notify2fa(req, u, "recovery");
    res.json({ success: true, recoveryCodes: codes });
  } catch (e) { secFail(res, e); }
});
router.post("/password-check", protect, (req, res) => {
  const p = pa.passwordProblem(req.body?.password, { username: req.user.username, email: req.user.email });
  res.json({ success: true, ok: !p, message: p });
});

module.exports = router;
module.exports.MIN_PASSWORD = MIN_PASSWORD;
