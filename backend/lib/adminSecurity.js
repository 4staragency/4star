// 2026-12-29 — Yönetim paneli e-posta güvenliği.
//  • Girişte e-posta kodu: tanınmayan cihazda (ya da panel ayarı "her girişte" ise her girişte) şifreden sonra
//    yöneticinin kayıtlı e-postasına 6 haneli kod gider; kod girilmeden oturum açılmaz.
//  • Güvenilen cihaz: kod doğrulanınca tarayıcıya rastgele anahtar (wos_yonetici_cihaz, 90 gün); yalnız özeti tutulur.
//  • Şifremi unuttum: yöneticinin e-postasına 30 dakikalık tek kullanımlık bağlantı.
//  • Acil durum: sunucu .env'de ADMIN_LOGIN_CODE=off yazılırsa kod istenmez (e-posta çalışmazsa kilitlenmeyi önler).
const crypto = require("crypto");
const prisma = require("./prisma");

const DEVICE_COOKIE = "wos_yonetici_cihaz";
const DEVICE_DAYS = 90;
const CODE_MINUTES = 10;
const CODE_ATTEMPTS = 5;
const RESEND_SECONDS = 60;
const MAX_SENDS = 5;
const RESET_MINUTES = 30;
const SECRET = process.env.IP_HASH_SECRET || process.env.JWT_SECRET || "";
const isProd = process.env.NODE_ENV === "production";

const sha = (t) => crypto.createHash("sha256").update(String(t)).digest("hex");
const codeHash = (userId, purpose, code) => crypto.createHmac("sha256", `4star-panel|${SECRET}`).update(`${userId}|${purpose}|${code}`).digest("hex");
const newCode = () => String(crypto.randomInt(0, 1e6)).padStart(6, "0");
const safeEq = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
const mailer = () => require("./mailer");
const mails = () => require("./memberMails");

class AdminSecError extends Error { constructor(status, message, extra) { super(message); this.status = status; this.extra = extra || {}; } }

function deviceLabel(ua) {
  const u = String(ua || "");
  const b = /Edg\//.test(u) ? "Edge" : /OPR\/|Opera/.test(u) ? "Opera" : /SamsungBrowser/.test(u) ? "Samsung Internet" : /Firefox\//.test(u) ? "Firefox" : /Chrome\//.test(u) ? "Chrome" : /Safari\//.test(u) ? "Safari" : "Tarayıcı";
  const o = /iPhone/.test(u) ? "iPhone" : /iPad/.test(u) ? "iPad" : /Android/.test(u) ? "Android" : /Windows/.test(u) ? "Windows" : /Mac OS X|Macintosh/.test(u) ? "macOS" : /Linux/.test(u) ? "Linux" : "bilinmeyen sistem";
  return `${b} · ${o}`;
}
const fmtTime = (d) => new Intl.DateTimeFormat("tr-TR", { timeZone: "Europe/Istanbul", dateStyle: "long", timeStyle: "short" }).format(d);
const maskEmail = (e) => { const [u, d] = String(e).split("@"); return `${u.slice(0, 2)}${"•".repeat(Math.max(2, Math.min(6, u.length - 2)))}@${d}`; };
const cookieOpts = (maxAge) => ({ httpOnly: true, secure: isProd, sameSite: isProd ? "strict" : "lax", path: "/", ...(maxAge ? { maxAge } : {}) });

// Panelin adresi (e-postadaki bağlantılar için)
function panelUrl() {
  if (process.env.PANEL_URL) return process.env.PANEL_URL.replace(/\/+$/, "");
  const s = mailer().siteUrl();
  const m = s.match(/^https:\/\/(?:www\.)?([^/]+)$/);
  return m ? `https://panel.${m[1]}` : "http://localhost:3300";
}

// Kod istenecek mi? E-posta kapalıysa ya da acil durum anahtarı varsa hayır.
async function codeRequired(req, user) {
  if (process.env.ADMIN_LOGIN_CODE === "off") return false;
  if (!mailer().isConfigured()) return false;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(user.email || "") || /\.(local|test|example|invalid)$/i.test(user.email)) return false;
  const mode = (await require("./site").getContent()).adminLoginCodeMode === "ALWAYS" ? "ALWAYS" : "NEW_DEVICE";
  return mode === "ALWAYS" || !(await isTrustedDevice(req, user.id));
}

async function isTrustedDevice(req, userId) {
  const tok = req.cookies?.[DEVICE_COOKIE];
  if (!tok || typeof tok !== "string" || tok.length > 100) return false;
  const d = await prisma.adminDevice.findUnique({ where: { tokenHash: sha(tok) } });
  if (!d || d.userId !== userId || d.expiresAt < new Date()) return false;
  await prisma.adminDevice.update({ where: { id: d.id }, data: { lastSeenAt: new Date() } }).catch(() => {});
  return true;
}
async function trustDevice(req, res, userId) {
  if (await isTrustedDevice(req, userId)) return false;
  const tok = crypto.randomBytes(32).toString("base64url");
  await prisma.adminDevice.create({ data: { userId, tokenHash: sha(tok), label: deviceLabel(req.headers["user-agent"]), expiresAt: new Date(Date.now() + DEVICE_DAYS * 864e5) } });
  const old = await prisma.adminDevice.findMany({ where: { userId }, orderBy: { lastSeenAt: "desc" }, skip: 10, select: { id: true } });
  if (old.length) await prisma.adminDevice.deleteMany({ where: { id: { in: old.map((x) => x.id) } } });
  res.cookie(DEVICE_COOKIE, tok, cookieOpts(DEVICE_DAYS * 864e5));
  return true;
}
async function forgetDevices(userId, req) {
  const tok = req?.cookies?.[DEVICE_COOKIE];
  await prisma.adminDevice.deleteMany({ where: { userId, ...(tok ? { tokenHash: { not: sha(tok) } } : {}) } });
}

async function startLogin(user, req) {
  const recent = await prisma.adminCode.count({ where: { userId: user.id, purpose: "LOGIN", createdAt: { gt: new Date(Date.now() - 3600e3) } } });
  if (recent >= 8) throw new AdminSecError(429, "Çok fazla giriş denemesi. 1 saat sonra tekrar deneyin.");
  await prisma.adminCode.updateMany({ where: { userId: user.id, purpose: "LOGIN", usedAt: null }, data: { usedAt: new Date() } });
  const challenge = crypto.randomBytes(32).toString("base64url");
  const code = newCode();
  await prisma.adminCode.create({ data: { userId: user.id, purpose: "LOGIN", codeHash: codeHash(user.id, "LOGIN", code), challengeHash: sha(challenge), expiresAt: new Date(Date.now() + CODE_MINUTES * 60e3) } });
  try {
    await mailer().send(mails().adminLoginCode(user, code, CODE_MINUTES, deviceLabel(req.headers["user-agent"]), fmtTime(new Date())));
  } catch {
    throw new AdminSecError(502, "Giriş kodu e-postası gönderilemedi. Biraz sonra tekrar deneyin.");
  }
  return { challenge, email: maskEmail(user.email) };
}

const findChallenge = (c) => (typeof c === "string" && c.length >= 30 && c.length <= 100 ? prisma.adminCode.findUnique({ where: { challengeHash: sha(c) } }) : null);

async function resendLogin(challenge, req) {
  const row = await findChallenge(challenge);
  if (!row || row.usedAt || row.purpose !== "LOGIN" || row.expiresAt < new Date()) throw new AdminSecError(400, "Giriş oturumu sona erdi. Yeniden giriş yapın.", { restart: true });
  const wait = RESEND_SECONDS - Math.floor((Date.now() - new Date(row.sentAt).getTime()) / 1000);
  if (wait > 0) throw new AdminSecError(429, `Yeni kod için ${wait} saniye bekleyin`, { retryAfter: wait });
  if (row.sends >= MAX_SENDS) throw new AdminSecError(429, "Çok fazla kod istendi. Baştan giriş yapın.", { restart: true });
  const user = await prisma.user.findUnique({ where: { id: row.userId }, select: { id: true, username: true, email: true } });
  const code = newCode();
  await prisma.adminCode.update({ where: { id: row.id }, data: { codeHash: codeHash(row.userId, "LOGIN", code), attempts: 0, sentAt: new Date(), sends: { increment: 1 }, expiresAt: new Date(Date.now() + CODE_MINUTES * 60e3) } });
  await mailer().send(mails().adminLoginCode(user, code, CODE_MINUTES, deviceLabel(req.headers["user-agent"]), fmtTime(new Date())));
}

// Kod doğruysa kullanıcı kimliğini döner
async function confirmLogin(challenge, code) {
  const row = await findChallenge(challenge);
  if (!row || row.purpose !== "LOGIN" || row.usedAt) throw new AdminSecError(400, "Giriş oturumu sona erdi. Yeniden giriş yapın.", { restart: true });
  if (row.expiresAt < new Date()) throw new AdminSecError(400, "Kodun süresi doldu. Yeniden giriş yapın.", { restart: true });
  const c = String(code || "").replace(/\D/g, "");
  if (c.length !== 6 || !safeEq(codeHash(row.userId, "LOGIN", c), row.codeHash)) {
    const n = row.attempts + 1;
    await prisma.adminCode.update({ where: { id: row.id }, data: { attempts: n, ...(n >= CODE_ATTEMPTS ? { usedAt: new Date() } : {}) } });
    const left = CODE_ATTEMPTS - n;
    throw new AdminSecError(400, left > 0 ? `Kod hatalı. ${left} deneme hakkınız kaldı.` : "Çok fazla yanlış deneme. Yeniden giriş yapın.", left > 0 ? {} : { restart: true });
  }
  await prisma.adminCode.update({ where: { id: row.id }, data: { usedAt: new Date() } });
  return row.userId;
}

// Şifremi unuttum: kullanıcı yoksa ya da yönetici değilse sessizce hiçbir şey yapmaz
async function requestReset(login) {
  if (!mailer().isConfigured()) throw new AdminSecError(503, "E-posta servisi şu an çalışmıyor. Sunucu yöneticisine başvurun.");
  const l = String(login || "").trim().slice(0, 120);
  if (!l) throw new AdminSecError(400, "Kullanıcı adınızı ya da e-postanızı yazın");
  const u = await prisma.user.findFirst({ where: { OR: [{ email: l.toLowerCase() }, { username: l }] }, select: { id: true, username: true, email: true, role: true, isBanned: true } });
  if (!u || u.isBanned || !["ADMIN", "SUPER_ADMIN"].includes(u.role)) return;
  const recent = await prisma.adminCode.count({ where: { userId: u.id, purpose: "RESET", createdAt: { gt: new Date(Date.now() - 15 * 60e3) } } });
  if (recent >= 3) return;
  const token = crypto.randomBytes(32).toString("base64url");
  await prisma.adminCode.create({ data: { userId: u.id, purpose: "RESET", codeHash: "-", challengeHash: sha(token), expiresAt: new Date(Date.now() + RESET_MINUTES * 60e3) } });
  await mailer().send(mails().adminReset(u, `${panelUrl()}/sifre-sifirla?t=${token}`, RESET_MINUTES));
}
async function findReset(token) {
  const r = await findChallenge(token);
  if (!r || r.purpose !== "RESET" || r.usedAt || r.expiresAt < new Date()) return null;
  return r;
}
async function useReset(token) {
  const r = await findReset(token);
  if (!r) throw new AdminSecError(400, "Bağlantı geçersiz ya da süresi dolmuş. Yeniden şifre sıfırlama isteyin.");
  await prisma.adminCode.updateMany({ where: { userId: r.userId, purpose: "RESET", usedAt: null }, data: { usedAt: new Date() } });
  return r.userId;
}

function notify(kind, user, req, extra) {
  const m = mails();
  const dev = deviceLabel(req.headers["user-agent"]);
  const t = fmtTime(new Date());
  const msg = kind === "newDevice" ? m.adminNewDevice(user, dev, t) : m.adminPasswordChanged(user, dev, t, extra);
  if (!mailer().isConfigured() || !user.email || /\.(local|test|example|invalid)$/i.test(user.email)) return;
  mailer().send(msg).catch(() => {});
}

// Eski kod ve cihaz kayıtları temizliği
function startCleanup() {
  const run = async () => {
    await prisma.adminCode.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - 7 * 864e5) } } }).catch(() => {});
    await prisma.adminDevice.deleteMany({ where: { expiresAt: { lt: new Date() } } }).catch(() => {});
  };
  setTimeout(run, 6 * 60e3).unref?.();
  setInterval(run, 6 * 3600e3).unref?.();
}

module.exports = { deviceLabel, AdminSecError, DEVICE_COOKIE, codeRequired, startLogin, resendLogin, confirmLogin, trustDevice, isTrustedDevice, forgetDevices, requestReset, findReset, useReset, notify, panelUrl, startCleanup, cookieOpts };
