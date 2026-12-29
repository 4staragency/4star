// 4STAR — giriş istek sınırları.
const rateLimit = require("express-rate-limit");
const { ipKeyGenerator } = require("express-rate-limit"); // IPv6 /64 bloğunu tek anahtar sayar

const base = (windowMs, max, message) => rateLimit({
  windowMs,
  max,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => req.user?.id || ipKeyGenerator(req.ip),
  message: { success: false, message },
});

module.exports = {
  /** Giriş denemesi: 10/15dk (hesap + IP) */
  loginLimiter: rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => `${String(req.body?.login || "").toLowerCase()}|${ipKeyGenerator(req.ip)}`,
    message: { success: false, message: "Çok fazla giriş denemesi. 15 dakika sonra tekrar deneyin." },
  }),
  /** Tek IP'den çok hesaba deneme: 50/15dk */
  ipBruteForceLimiter: rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 50,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message: "Bu IP adresinden çok fazla deneme yapıldı. 15 dakika sonra tekrar deneyin." },
  }),
  /** Şifre değiştirme: 5/15dk */
  passwordChangeLimiter: base(15 * 60 * 1000, 5, "Çok fazla şifre değiştirme denemesi. 15 dakika sonra tekrar deneyin."),
  /** Panel giriş kodu denemesi: 20/15dk (IP) */
  adminCodeLimiter: rateLimit({ windowMs: 15 * 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false, message: { success: false, message: "Çok fazla deneme. 15 dakika sonra tekrar deneyin." } }),
  /** Panel yeniden doğrulama (hassas işlem öncesi şifre): 10/15dk (hesap) */
  reauthLimiter: base(15 * 60 * 1000, 10, "Çok fazla deneme. 15 dakika sonra tekrar deneyin."),
  /** Panel şifre sıfırlama isteği: 5/saat (IP) */
  adminResetLimiter: rateLimit({ windowMs: 60 * 60 * 1000, max: 5, standardHeaders: true, legacyHeaders: false, message: { success: false, message: "Çok fazla istek. 1 saat sonra tekrar deneyin." } }),
};
