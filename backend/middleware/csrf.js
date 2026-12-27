// 4WOS — CSRF koruması (özel başlık + Origin/Referer doğrulaması).
// Tarayıcı dışı istemciler (veri toplayıcı, Stream Deck kısayolu) çerez kullanmaz; yetkileri
// yoldaki/başlıktaki anahtardadır → yol bazlı muaf.
const SAFE_METHODS = ["GET", "HEAD", "OPTIONS"];
const isProd = process.env.NODE_ENV === "production";

const CSRF_EXEMPT_PATTERNS = [
  /^\/api\/broadcast\/matches\/[^/]+\/collector\/(events|heartbeat)$/,
  /^\/api\/broadcast\/hotkey\/[^/]+\/[^/]+\/[a-z]+(\/[a-z0-9-]+)?$/,
  // 2026-12-27 — sponsor/turnuva başvuru formu girişsizdir, çerez kullanmaz. Takım kaydı, görsel yükleme
  // ve üyelik uçları üye çerezi kullandığı için muaf değil (Origin kontrolü: SITE_URL).
  /^\/api\/site\/applications$/,
];

const LAN = [
  /^http:\/\/localhost:\d+$/,
  /^http:\/\/127\.0\.0\.1:\d+$/,
  /^http:\/\/192\.168\.\d+\.\d+:\d+$/,
  /^http:\/\/10\.\d+\.\d+\.\d+:\d+$/,
  /^https:\/\/(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+):\d+$/,
];

function allowedOrigins() {
  const list = [process.env.FRONTEND_URL || "http://localhost:3000"];
  if (process.env.SITE_URL) list.push(process.env.SITE_URL.replace(/\/+$/, "")); // herkese açık site (üye girişi)
  if (process.env.SITE_PANEL_URL) list.push(process.env.SITE_PANEL_URL.replace(/\/+$/, "")); // 2026-12-27 — ayrı site paneli
  for (const extra of String(process.env.EXTRA_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean)) list.push(extra);
  return isProd ? list : [...list, ...LAN];
}
const isAllowedOrigin = (origin) => allowedOrigins().some((o) => (typeof o === "string" ? o === origin : o.test(origin)));

function csrfProtect(req, res, next) {
  if (SAFE_METHODS.includes(req.method)) return next();
  if (CSRF_EXEMPT_PATTERNS.some((p) => p.test(req.path))) return next();
  const origin = req.headers.origin;
  const referer = req.headers.referer;
  if (origin && !isAllowedOrigin(origin)) return res.status(403).json({ success: false, message: "CSRF koruması: Geçersiz origin." });
  if (!origin && referer) {
    let ro = null;
    try { ro = new URL(referer).origin; } catch { /* geçersiz */ }
    if (!ro || !isAllowedOrigin(ro)) return res.status(403).json({ success: false, message: "CSRF koruması: Geçersiz istek kaynağı." });
  }
  if (!origin && !referer && !req.headers["x-requested-with"] && !req.headers["x-csrf-protection"]) {
    return res.status(403).json({ success: false, message: "CSRF koruması: Geçersiz istek kaynağı." });
  }
  next();
}

module.exports = { csrfProtect, isAllowedOrigin };
