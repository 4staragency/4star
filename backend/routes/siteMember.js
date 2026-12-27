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
const isBot = (b) => !!(b && (b.website2 || (Number(b.startedAt) && Date.now() - Number(b.startedAt) < 3000)));

// Oturum yoksa 200 + member:null (tarayıcı konsolunda gereksiz hata olmasın)
router.get("/me", handle(async (req, res) => {
  const m = await sm.memberFromReq(req);
  res.set("Cache-Control", "no-store");
  res.json({ success: true, member: sm.publicMember(m) });
}));

router.post("/register", registerLimiter, handle(async (req, res) => {
  if (isBot(req.body)) return res.status(400).json({ success: false, message: "Kayıt tamamlanamadı, tekrar deneyin" });
  const m = await sm.register(req.body, req.ip);
  await sm.startSession(res, m.id);
  logger.info(`Site: yeni üye ${m.id}`);
  res.status(201).json({ success: true, member: sm.publicMember(m) });
}));

router.post("/login", loginLimiter, handle(async (req, res) => {
  const m = await sm.login(req.body);
  await sm.startSession(res, m.id);
  res.json({ success: true, member: sm.publicMember(m) });
}));

router.post("/logout", handle(async (req, res) => {
  await sm.endSession(req, res);
  res.json({ success: true });
}));

router.patch("/me", sm.requireMember, handle(async (req, res) => {
  const m = await sm.updateProfile(req.member.id, req.body);
  res.json({ success: true, member: sm.publicMember(m) });
}));

router.post("/password", sensitiveLimiter, sm.requireMember, handle(async (req, res) => {
  await sm.changePassword(req.member, req.body, req.siteSessionId);
  res.json({ success: true });
}));

router.post("/delete", sensitiveLimiter, sm.requireMember, handle(async (req, res) => {
  await sm.deleteAccount(req.member, req.body?.password);
  res.clearCookie(sm.COOKIE, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/" });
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
  const m = await sm.resetPassword(req.body);
  await sm.startSession(res, m.id);
  logger.info(`Site: üye şifresini sıfırladı ${m.id}`);
  res.json({ success: true, member: sm.publicMember(m) });
}));

router.get("/teams", sm.requireMember, handle(async (req, res) => {
  res.set("Cache-Control", "no-store");
  res.json({ success: true, teams: await sm.myTeams(req.member.id) });
}));

module.exports = router;
