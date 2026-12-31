// 4STAR sunucusu — herkese açık site + site paneli API'si (Express + Prisma/SQLite).
// 2026-12-28 — yayın motoru kopyası kaldırıldı; yayın verisi R7 Broadcast Engine Partner API'den (lib/r7Client.js).
require("dotenv").config();
const path = require("path");
const http = require("http");
const express = require("express");
const helmet = require("helmet");
const cors = require("cors");
const cookieParser = require("cookie-parser");
const logger = require("./lib/logger");
const { csrfProtect, isAllowedOrigin } = require("./middleware/csrf");

if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
  console.error("JWT_SECRET eksik ya da çok kısa (en az 32 karakter). backend/.env dosyasını doldurun (bkz. .env.example).");
  process.exit(1);
}

const app = express();
const server = http.createServer(app);
app.set("trust proxy", 1);

// Origin göndermeyen istemciler CORS'tan etkilenmez; tarayıcıdan gelen istekte Origin izinli listede olmalı (FRONTEND_URL + EXTRA_ORIGINS; geliştirmede yerel ağ).
const corsOriginCheck = (origin, cb) => cb(null, !origin || isAllowedOrigin(origin));

app.use(helmet({
  contentSecurityPolicy: false, // API sunucusu; sayfaları site ve site paneli (Next.js) sunar
  crossOriginEmbedderPolicy: false,
  crossOriginResourcePolicy: { policy: "cross-origin" }, // site ve panel görselleri başka porttan yükler
}));
app.use(cors({ origin: corsOriginCheck, credentials: true }));
app.use(cookieParser());
app.use(express.json({ limit: "2mb" }));
app.use(express.urlencoded({ extended: true, limit: "2mb" }));

// Yüklenen görseller ve videolar herkese açık
app.use("/uploads", express.static(path.join(__dirname, "uploads")));

app.use(csrfProtect);

const health = (req, res) => res.json({ success: true, name: "4STAR", time: new Date().toISOString() });
app.get("/api/health", health);
app.get("/healthz", health);
app.use("/api/auth", require("./routes/auth"));
app.use("/api/manage", require("./routes/manage"));
// 2026-12-27 — herkese açık 4WOS sitesi (Desktop/4WOS/site) ve panelden yönetimi
app.use("/api/site/hesap", require("./routes/siteMember"));
app.use("/api/site", require("./routes/siteExtra"));
app.use("/api/site", require("./routes/site"));
app.use("/api/site-admin", require("./routes/siteAdmin"));
app.use("/api/yayin", require("./routes/pcobYayin")); // 2026-12-31 PCOB yayın ekranları (OBS)

app.use("/api", (req, res) => res.status(404).json({ success: false, message: "Uç bulunamadı" }));
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err?.name === "MulterError" || /yüklenebilir/.test(err?.message || "")) return res.status(400).json({ success: false, message: err.message });
  logger.error(err);
  res.status(500).json({ success: false, message: "Sunucu hatası" });
});

const PORT = Number(process.env.PORT) || 5100;
server.listen(PORT, "0.0.0.0", () => logger.info(`4STAR sunucusu :${PORT} üzerinde çalışıyor`));
require("./lib/uploadCleanup").start(); // 2026-12-29 — kullanılmayan üye görselleri
require("./lib/siteMember").startCleanup();
require("./lib/adminSecurity").startCleanup();
require("./lib/panelAuth").startCleanup(); // 2026-12-29 — eski panel oturum kayıtları // 2026-12-29 — panel giriş kodları ve cihazlar
require("./lib/mailer").startLogCleanup();
require("./lib/pcob").start(); // 2026-12-31 — PCOB köprüsü ayarlıysa veriyi okumaya başlar // 2026-12-29 — 90 günlük e-posta kaydı ve iletişim mesajları // 2026-12-29 — süresinde doğrulanmayan yeni hesaplar

module.exports = { app, server };
