// Ortak resim yükleme altyapısı — routes/upload.js ve routes/broadcast.js (asset
// yükleme, Faz 2) tarafından paylaşılır. Davranış routes/upload.js'in orijinal
// inline tanımıyla birebir aynıdır, sadece tekrar kullanılabilir hale getirildi.
const multer = require("multer");
const path = require("path");
const fs = require("fs");

const UPLOAD_DIR = path.join(__dirname, "../uploads/images");
if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });

// Destek ekleri (fotoğraf/belge) — BİLİNÇLİ OLARAK uploads/images'tan AYRI bir
// klasör: images/ genel-static (express.static, herkese açık) servis
// edilirken, support/ middleware/supportAttachmentGuard.js ile korunuyor
// (sadece ilgili kullanıcı + destek personeli). Aynı klasörde tutmak, tüm
// klasörü ya herkese açık ya da tamamen kapalı yapmak zorunda bırakırdı.
const SUPPORT_UPLOAD_DIR = path.join(__dirname, "../uploads/support");
if (!fs.existsSync(SUPPORT_UPLOAD_DIR)) fs.mkdirSync(SUPPORT_UPLOAD_DIR, { recursive: true });

function makeStorage(dir) {
  return multer.diskStorage({
    destination: (req, file, cb) => cb(null, dir),
    filename: (req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      cb(null, `img_${Date.now()}_${Math.random().toString(36).slice(2)}${ext}`);
    },
  });
}

const storage = makeStorage(UPLOAD_DIR);
const supportStorage = makeStorage(SUPPORT_UPLOAD_DIR);

// Ortak upload factory — fileSize parametresiyle genişletilebilir
function makeUpload(maxBytes) {
  return multer({
    storage,
    limits: { fileSize: maxBytes },
    fileFilter: (req, file, cb) => {
      const allowed = [".jpg", ".jpeg", ".png", ".webp", ".gif"];
      if (allowed.includes(path.extname(file.originalname).toLowerCase())) cb(null, true);
      else cb(new Error("Sadece JPG, PNG, WEBP veya GIF yüklenebilir"));
    },
  });
}

// Destek ekleri için — Faz D: resimlere ek olarak PDF/belge de kabul eder
// (spec: "fotoğraf/PDF/belge gönderebilmeli"). Magic-byte doğrulaması
// routes/upload.js'te checkMimeType(['jpg','png','webp','gif','pdf']) ile
// yapılıyor — lib/fileUtils.js zaten pdf imzasını (%PDF) destekliyordu.
function makeSupportUpload(maxBytes) {
  return multer({
    storage: supportStorage,
    limits: { fileSize: maxBytes },
    fileFilter: (req, file, cb) => {
      const allowed = [".jpg", ".jpeg", ".png", ".webp", ".gif", ".pdf", ".m4a"]; // .m4a: 2026-12-07 canlı destek sesli mesajı
      if (allowed.includes(path.extname(file.originalname).toLowerCase())) cb(null, true);
      else cb(new Error("Sadece JPG, PNG, WEBP, GIF, PDF veya M4A yüklenebilir"));
    },
  });
}

// 2026-12-16 — yayın motoru "Yayın başlıyor" arka plan videosu (MP4/WEBM). Herkese açık
// /uploads/videos altında (OBS ekranı girişsiz oynatır; express.static parça isteğini destekler).
const VIDEO_UPLOAD_DIR = path.join(__dirname, "../uploads/videos");
if (!fs.existsSync(VIDEO_UPLOAD_DIR)) fs.mkdirSync(VIDEO_UPLOAD_DIR, { recursive: true });
const videoStorage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, VIDEO_UPLOAD_DIR),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase() === ".webm" ? ".webm" : ".mp4";
    cb(null, `vid_${Date.now()}_${Math.random().toString(36).slice(2)}${ext}`);
  },
});
function makeVideoUpload(maxBytes) {
  return multer({
    storage: videoStorage,
    limits: { fileSize: maxBytes, files: 1 },
    fileFilter: (req, file, cb) => {
      if ([".mp4", ".webm", ".m4v"].includes(path.extname(file.originalname).toLowerCase())) cb(null, true);
      else cb(new Error("Sadece MP4 ya da WEBM video yüklenebilir"));
    },
  });
}

// Multer hata yakalayıcı — JSON döndür
function handleMulterError(err, req, res, next) {
  if (err && err.code === "LIMIT_FILE_SIZE") {
    return res.status(400).json({ success: false, message: "Dosya çok büyük. Maksimum boyutu aşıldı." });
  }
  if (err && err.message) {
    return res.status(400).json({ success: false, message: err.message });
  }
  next(err);
}

module.exports = { UPLOAD_DIR, SUPPORT_UPLOAD_DIR, VIDEO_UPLOAD_DIR, makeUpload, makeSupportUpload, makeVideoUpload, handleMulterError };
