// 4WOS yayın motoru — sunucu (Express + Socket.io + Prisma/SQLite).
require("dotenv").config();
const path = require("path");
const http = require("http");
const express = require("express");
const helmet = require("helmet");
const cors = require("cors");
const cookieParser = require("cookie-parser");
const { Server } = require("socket.io");
const logger = require("./lib/logger");
const { csrfProtect, isAllowedOrigin } = require("./middleware/csrf");

if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
  console.error("JWT_SECRET eksik ya da çok kısa (en az 32 karakter). backend/.env dosyasını doldurun (bkz. .env.example).");
  process.exit(1);
}

const app = express();
const server = http.createServer(app);
app.set("trust proxy", 1);

// Origin göndermeyen istemciler (OBS tarayıcı kaynağı, veri toplayıcı) CORS'tan etkilenmez;
// tarayıcıdan gelen istekte Origin izinli listede olmalı (FRONTEND_URL + EXTRA_ORIGINS; geliştirmede yerel ağ).
const corsOriginCheck = (origin, cb) => cb(null, !origin || isAllowedOrigin(origin));

const io = new Server(server, {
  cors: { origin: corsOriginCheck, methods: ["GET", "POST"], credentials: true },
  pingTimeout: 60000,
  pingInterval: 25000,
  transports: ["websocket", "polling"],
});
app.set("io", io);
require("./lib/ioRegistry").setIo(io);

app.use(helmet({
  contentSecurityPolicy: false, // API sunucusu; sayfaları frontend (Next.js) sunar
  crossOriginEmbedderPolicy: false,
  crossOriginResourcePolicy: { policy: "cross-origin" }, // OBS ve panel görselleri başka porttan yükler
}));
app.use(cors({ origin: corsOriginCheck, credentials: true }));
app.use(cookieParser());
app.use(express.json({ limit: "2mb" }));
app.use(express.urlencoded({ extended: true, limit: "2mb" }));

// Yüklenen görseller ve "yayın başlıyor" videoları herkese açık (OBS girişsiz okur)
app.use("/uploads", express.static(path.join(__dirname, "uploads")));

app.use(csrfProtect);

const health = (req, res) => res.json({ success: true, name: "4STAR", time: new Date().toISOString() });
app.get("/api/health", health);
app.get("/healthz", health);
app.use("/api/auth", require("./routes/auth"));
app.use("/api/manage", require("./routes/manage"));
app.use("/api/broadcast", require("./routes/broadcast"));
// 2026-12-27 — herkese açık 4WOS sitesi (Desktop/4WOS/site) ve panelden yönetimi
app.use("/api/site/hesap", require("./routes/siteMember"));
app.use("/api/site", require("./routes/siteExtra"));
app.use("/api/site", require("./routes/site"));
app.use("/api/site-admin", require("./routes/siteAdmin"));

app.use("/api", (req, res) => res.status(404).json({ success: false, message: "Uç bulunamadı" }));
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err?.name === "MulterError" || /yüklenebilir/.test(err?.message || "")) return res.status(400).json({ success: false, message: err.message });
  logger.error(err);
  res.status(500).json({ success: false, message: "Sunucu hatası" });
});

require("./socket/broadcast")(io);

// Bakım: kullanılmayan yayın görselleri (6 saatte bir), yarım kalmış sahne akışları (açılışta)
if (process.env.NODE_ENV !== "test") {
  setInterval(() => { require("./lib/broadcastMedia").cleanupOrphans().catch(() => {}); }, 6 * 60 * 60 * 1000);
  require("./lib/broadcastLiveExtras").clearStalePlaylists();
}

const PORT = Number(process.env.PORT) || 5100;
server.listen(PORT, "0.0.0.0", () => logger.info(`4STAR sunucusu :${PORT} üzerinde çalışıyor`));

module.exports = { app, server, io };
