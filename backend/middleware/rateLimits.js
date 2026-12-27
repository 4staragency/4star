// 4WOS — istek sınırları (yalnız yayın motorunun ve girişin kullandıkları).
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

  /** Herkese açık / token ile okunan uçlar (sonuç, gömme, tahmin, oy, davet, kısayol): 120/dk */
  broadcastOverlayReadLimiter: base(60 * 1000, 120, "Overlay isteği çok sık. 1 dakika bekleyin."),
  /** OBS ekranlarının yayın verisi okumaları: 600/dk (bir yayın bilgisayarında 8-10 ekran aynı IP'den okur) */
  broadcastOverlayDataLimiter: base(60 * 1000, 600, "Yayın ekranı isteği çok sık. 1 dakika bekleyin."),
  /** Veri toplayıcı (collector token) yazma ucu: 300/dk */
  broadcastCollectorIngestLimiter: base(60 * 1000, 300, "Collector isteği çok sık. 1 dakika bekleyin."),
};
