// 4WOS site üyelik uçları (2026-12-27): /api/site/hesap
// CSRF: bu uçlar muaf DEĞİL — sitenin adresi (SITE_URL ya da geliştirmede yerel ağ) Origin kontrolünden geçer.
const express = require("express");
const { rateLimit, ipKeyGenerator } = require("express-rate-limit");
const sm = require("../lib/siteMember");
const site = require("../lib/site");
const logger = require("../lib/logger");

const router = express.Router();

const limiter = (windowMs, max, message, opts = {}) => rateLimit({
  windowMs, max, standardHeaders: true, legacyHeaders: false, keyGenerator: (req) => ipKeyGenerator(req.ip),
  message: { success: false, message }, ...opts,
});
const registerLimiter = limiter(60 * 60 * 1000, 5, "Bu bağlantıdan çok fazla hesap açıldı. 1 saat sonra tekrar deneyin.", { skipFailedRequests: true });
const loginLimiter = limiter(15 * 60 * 1000, 10, "Çok fazla hatalı giriş denemesi. 15 dakika sonra tekrar deneyin.", { skipSuccessfulRequests: true });
const sensitiveLimiter = limiter(15 * 60 * 1000, 10, "Çok fazla deneme. 15 dakika sonra tekrar deneyin.", { skipSuccessfulRequests: true });

const handle = (fn) => async (req, res) => {
  try { await fn(req, res); } catch (e) {
    if (e instanceof site.SiteError) return res.status(e.status).json({ success: false, message: e.message, ...(e.extra || {}) });
    logger.error(e);
    res.status(500).json({ success: false, message: "Sunucu hatası" });
  }
};
const isBot = (b) => site.isBot(b, 3000);

// Oturum yoksa 200 + member:null (tarayıcı konsolunda gereksiz hata olmasın)
router.get("/me", handle(async (req, res) => {
  const m = await sm.memberFromReq(req);
  res.set("Cache-Control", "no-store");
  res.json({ success: true, member: sm.publicMember(m) });
}));

// Kayıt: hesap açılır, oturum başlar, e-postaya 6 haneli doğrulama kodu gider. Doğrulanmadan takım kaydı
// ve yükleme yapılamaz; 48 saatte doğrulanmayan hesap silinir.
router.post("/register", site.blockInMaintenance, registerLimiter, handle(async (req, res) => {
  if (isBot(req.body)) return res.status(400).json({ success: false, message: "Kayıt tamamlanamadı, tekrar deneyin" });
  if (!sm.mailOn()) return res.status(503).json({ success: false, message: "Kayıt şu an geçici olarak kapalı (doğrulama e-postası gönderilemiyor). Lütfen daha sonra tekrar deneyin." });
  const m = await sm.register(req.body, req.ip);
  await sm.startSession(res, m.id);
  logger.info(`Site: yeni üye ${m.id}`);
  let mailError = null;
  try { await sm.sendVerifyCode(m); } catch (e) { mailError = e.message || "Kod gönderilemedi"; }
  res.status(201).json({ success: true, member: sm.publicMember(m), needVerify: true, mailError });
}));

// Giriş: şifre doğruysa —
//  • e-posta doğrulanmamışsa oturum açılır ve doğrulama kodu gönderilir (needVerify)
//  • güvenilen cihaz değilse (ya da panelde "her girişte kod" seçiliyse) oturum AÇILMAZ; e-postaya giriş
//    kodu gider, tarayıcıya geçici challenge verilir (needCode)
//  • aksi halde doğrudan oturum açılır
router.post("/login", loginLimiter, handle(async (req, res) => {
  const m = await sm.login(req.body);
  if (!m.emailVerifiedAt) {
    await sm.startSession(res, m.id);
    let mailError = null;
    try { await sm.sendVerifyCode(m); } catch (e) { mailError = e.status === 429 ? null : (e.message || "Kod gönderilemedi"); }
    return res.json({ success: true, member: sm.publicMember(m), needVerify: true, mailError });
  }
  const mode = (await site.getContent()).loginCodeMode === "ALWAYS" ? "ALWAYS" : "NEW_DEVICE";
  const trusted = await sm.isTrustedDevice(req, m.id);
  if (sm.mailOn() && (mode === "ALWAYS" || !trusted)) {
    const ch = await sm.startLoginChallenge(m, req.headers["user-agent"]);
    return res.json({ success: true, needCode: true, challenge: ch.challenge, email: ch.email, newDevice: !trusted });
  }
  await sm.startSession(res, m.id);
  res.json({ success: true, member: sm.publicMember(m) });
}));

const codeLimiter = limiter(15 * 60 * 1000, 20, "Çok fazla kod denemesi. 15 dakika sonra tekrar deneyin.", { skipSuccessfulRequests: true });
const resendLimiter = limiter(60 * 60 * 1000, 10, "Çok fazla kod isteği. 1 saat sonra tekrar deneyin.");

router.post("/login/code", codeLimiter, handle(async (req, res) => {
  const m = await sm.confirmLogin(req.body?.challenge, req.body?.code);
  const trustedBefore = await sm.isTrustedDevice(req, m.id);
  await sm.startSession(res, m.id);
  if (req.body?.remember !== false) await sm.trustDevice(req, res, m.id);
  if (!trustedBefore) sm.notifyNewDevice(m, req);
  res.json({ success: true, member: sm.publicMember(m) });
}));
router.post("/login/resend", resendLimiter, handle(async (req, res) => {
  await sm.resendLoginCode(req.body?.challenge, req.headers["user-agent"]);
  res.json({ success: true, message: "Yeni kod gönderildi" });
}));

// Hesap doğrulama (oturum açık, e-posta doğrulanmamış üye)
router.post("/verify", codeLimiter, sm.requireMember, handle(async (req, res) => {
  const m = await sm.confirmVerify(req.member, req.body?.code);
  await sm.trustDevice(req, res, m.id);
  logger.info(`Site: üye e-postasını doğruladı ${m.id}`);
  res.json({ success: true, member: sm.publicMember(m) });
}));
router.post("/verify/resend", resendLimiter, sm.requireMember, handle(async (req, res) => {
  if (req.member.emailVerifiedAt) return res.json({ success: true, already: true });
  await sm.sendVerifyCode(req.member);
  res.json({ success: true, message: "Yeni kod gönderildi" });
}));

router.post("/logout", handle(async (req, res) => {
  await sm.endSession(req, res);
  res.json({ success: true });
}));

router.patch("/me", sm.requireMember, sm.requireVerified, handle(async (req, res) => {
  const m = await sm.updateProfile(req.member.id, req.body);
  res.json({ success: true, member: sm.publicMember(m) });
}));

router.post("/password", sensitiveLimiter, sm.requireMember, handle(async (req, res) => {
  await sm.changePassword(req.member, req.body, req.siteSessionId);
  await sm.forgetDevices(req.member.id, req);
  sm.notifyPasswordChanged(req.member, req, "change");
  res.json({ success: true });
}));

// 2026-12-29 — e-posta adresi değiştirme
router.post("/email", sensitiveLimiter, sm.requireMember, sm.requireVerified, handle(async (req, res) => {
  const masked = await sm.startEmailChange(req.member, req.body);
  res.json({ success: true, email: masked });
}));
router.post("/email/confirm", codeLimiter, sm.requireMember, sm.requireVerified, handle(async (req, res) => {
  const m = await sm.confirmEmailChange(req.member, req.body?.code, req.siteSessionId);
  logger.info(`Site: üye e-posta adresini değiştirdi ${m.id}`);
  res.json({ success: true, member: sm.publicMember(m) });
}));

router.post("/delete", sensitiveLimiter, sm.requireMember, handle(async (req, res) => {
  await sm.deleteAccount(req.member, req.body?.password);
  res.clearCookie(sm.COOKIE, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/" });
  res.clearCookie("wos_cihaz", { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/" });
  sm.notifyDeleted(req.member);
  logger.info(`Site: üye hesabını sildi ${req.member.id}`);
  res.json({ success: true });
}));

// Şifremi unuttum — hesap olsun olmasın aynı yanıt (kimin üye olduğu anlaşılmasın)
const resetLimiter = limiter(60 * 60 * 1000, 5, "Çok fazla şifre sıfırlama isteği. 1 saat sonra tekrar deneyin.");
router.post("/forgot", resetLimiter, handle(async (req, res) => {
  if (isBot(req.body)) return res.json({ success: true });
  await sm.requestReset(req.body);
  res.json({ success: true, message: "Bu adresle bir hesap varsa şifre sıfırlama bağlantısı gönderildi. Gelen kutunuzu ve gereksiz klasörünü kontrol edin." });
}));
router.get("/reset/:token", handle(async (req, res) => {
  res.set("Cache-Control", "no-store");
  res.json({ success: true, valid: !!(await sm.findReset(req.params.token)) });
}));
router.post("/reset", sensitiveLimiter, handle(async (req, res) => {
  const m0 = await sm.resetPassword(req.body);
  const m = await require("../lib/prisma").siteMember.findUnique({ where: { id: m0.id } });
  await sm.forgetDevices(m.id, null);
  await sm.startSession(res, m.id);
  await sm.trustDevice(req, res, m.id);
  sm.notifyPasswordChanged(m, req, "reset");
  logger.info(`Site: üye şifresini sıfırladı ${m.id}`);
  res.json({ success: true, member: sm.publicMember(m) });
}));

router.get("/teams", sm.requireMember, handle(async (req, res) => {
  res.set("Cache-Control", "no-store");
  res.json({ success: true, teams: await sm.myTeams(req.member.id) });
}));

module.exports = router;
