const winston = require("winston");
const path    = require("path");
const fs      = require("fs");

const LOG_DIR = path.join(__dirname, "../logs");
if (!fs.existsSync(LOG_DIR)) fs.mkdirSync(LOG_DIR, { recursive: true });

// ── Hassas veri maskeleme ─────────────────────────────────────────────────────
// E-posta, şifre, token, kart, IBAN gibi verilerin log'a geçmesini engelle
const SENSITIVE_PATTERNS = [
  // E-posta → ilk 3 karakter + *** + domain
  { pattern: /([a-zA-Z0-9._%+-]{1,3})[a-zA-Z0-9._%+-]+@([a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/g,
    replace: "$1***@$2" },
  // JWT token (3 noktalı base64)
  { pattern: /eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g,
    replace: "***JWT***" },
  // IBAN  TR00 0000 0000...
  { pattern: /TR\d{2}[\s]?\d{4}[\s]?\d{4}[\s]?\d{4}[\s]?\d{4}[\s]?\d{4}[\s]?\d{2}/g,
    replace: "TR***IBAN***" },
  // Kart numarası (16 rakam)
  { pattern: /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/g,
    replace: "****-****-****-****" },
  // API key/secret benzeri uzun hex
  { pattern: /\b[a-f0-9]{32,}\b/gi,
    replace: "***KEY***" },
  // password/secret/token field içeren JSON key-value çiftleri
  { pattern: /"(password|secret|token|apiKey|api_key|merchantKey|merchantSalt|smtpPass|vapidPrivate)":\s*"[^"]+"/gi,
    replace: '"$1":"***"' },
];

function maskSensitive(str) {
  if (typeof str !== "string") return str;
  let result = str;
  for (const { pattern, replace } of SENSITIVE_PATTERNS) {
    result = result.replace(pattern, replace);
  }
  return result;
}

// ── Log formatı ───────────────────────────────────────────────────────────────
const fmt = winston.format.combine(
  winston.format.timestamp({ format: "YYYY-MM-DD HH:mm:ss" }),
  winston.format.errors({ stack: true }),
  winston.format.printf(({ timestamp, level, message, ...meta }) => {
    const safeMsg  = maskSensitive(String(message));
    const metaStr  = Object.keys(meta).length
      ? " " + maskSensitive(JSON.stringify(meta))
      : "";
    return `[${timestamp}] ${level.toUpperCase().padEnd(7)} ${safeMsg}${metaStr}`;
  })
);

const logger = winston.createLogger({
  level: process.env.LOG_LEVEL || "info",
  format: fmt,
  transports: [
    // Uygulama logları — tüm seviyeler
    new winston.transports.File({
      filename: path.join(LOG_DIR, "app.log"),
      maxsize: 10 * 1024 * 1024, // 10 MB
      maxFiles: 7,
      tailable: true,
    }),
    // Sadece hatalar
    new winston.transports.File({
      filename: path.join(LOG_DIR, "error.log"),
      level: "error",
      maxsize: 5 * 1024 * 1024,
      maxFiles: 5,
      tailable: true,
    }),
    // Güvenlik olayları
    new winston.transports.File({
      filename: path.join(LOG_DIR, "security.log"),
      level: "warn",
      maxsize: 5 * 1024 * 1024,
      maxFiles: 5,
      tailable: true,
    }),
  ],
});

// Geliştirmede konsola da yaz (sadece warn ve üstü)
if (process.env.NODE_ENV !== "production") {
  logger.add(new winston.transports.Console({
    format: winston.format.combine(
      winston.format.colorize(),
      winston.format.printf(({ level, message }) => `${level}: ${maskSensitive(String(message))}`)
    ),
    level: "warn",
  }));
}

module.exports = logger;
