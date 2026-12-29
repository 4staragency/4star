// 2026-12-29 — Yönetim paneli: oturumlar, doğrulama uygulaması (TOTP, RFC 6238), kurtarma kodları,
// şifre kuralı, yeniden doğrulama ve şüpheli giriş uyarıları.
//  • Oturum: en fazla 4 saat; 30 dakika işlem yapılmazsa kapanır. Panelin kendiliğinden yaptığı
//    yenilemeler ("X-Arka-Plan: 1") süreyi uzatmaz.
//  • TOTP gizli anahtarı veritabanında AES-256-GCM ile şifreli durur (FIELD_ENCRYPTION_KEY).
//  • Kurtarma kodlarının yalnız özetleri tutulur; her kod bir kez kullanılır.
//  • Acil durum: sunucuda `node scripts/panel-2fa-sifirla.js <kullanıcı>` doğrulama uygulamasını kapatır.
const crypto = require("crypto");
const prisma = require("./prisma");

const SESSION_HOURS = Math.min(Number(process.env.ADMIN_SESSION_HOURS) || 4, 12);
const IDLE_MINUTES = Math.min(Number(process.env.ADMIN_IDLE_MINUTES) || 30, 240);
const REAUTH_MINUTES = 10;
const MIN_PASSWORD = 12;
const ISSUER = "4STAR Panel";

const sha = (t) => crypto.createHash("sha256").update(String(t)).digest("hex");
const ipHash = (ip) => (ip ? crypto.createHmac("sha256", `4star-ip|${process.env.IP_HASH_SECRET || process.env.JWT_SECRET || ""}`).update(String(ip)).digest("hex").slice(0, 32) : null);

// ── Şifreleme (TOTP anahtarı) ────────────────────────────────────────────
const encKey = () => {
  const k = process.env.FIELD_ENCRYPTION_KEY || process.env.JWT_SECRET;
  if (!k) throw new Error("FIELD_ENCRYPTION_KEY yok");
  return crypto.createHash("sha256").update(`4star-totp|${k}`).digest();
};
function seal(plain) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", encKey(), iv);
  const data = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return `v1.${iv.toString("base64url")}.${c.getAuthTag().toString("base64url")}.${data.toString("base64url")}`;
}
function open(box) {
  const [v, iv, tag, data] = String(box || "").split(".");
  if (v !== "v1") return null;
  try {
    const d = crypto.createDecipheriv("aes-256-gcm", encKey(), Buffer.from(iv, "base64url"));
    d.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([d.update(Buffer.from(data, "base64url")), d.final()]).toString("utf8");
  } catch { return null; }
}

// ── TOTP ─────────────────────────────────────────────────────────────────
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
function b32encode(buf) {
  let bits = 0, val = 0, out = "";
  for (const b of buf) { val = (val << 8) | b; bits += 8; while (bits >= 5) { out += B32[(val >>> (bits - 5)) & 31]; bits -= 5; } }
  if (bits > 0) out += B32[(val << (5 - bits)) & 31];
  return out;
}
function b32decode(s) {
  const clean = String(s).toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = 0, val = 0; const out = [];
  for (const ch of clean) { val = (val << 5) | B32.indexOf(ch); bits += 5; if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; } }
  return Buffer.from(out);
}
function hotp(key, counter) {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const h = crypto.createHmac("sha1", key).update(msg).digest();
  const o = h[h.length - 1] & 15;
  return String(((h.readUInt32BE(o) & 0x7fffffff) % 1e6)).padStart(6, "0");
}
// Doğruysa kullanılan zaman adımını döner (saat kayması için ±1 adım), değilse null
function totpCheck(secretB32, code, lastStep) {
  const c = String(code || "").replace(/\D/g, "");
  if (c.length !== 6) return null;
  const key = b32decode(secretB32);
  const now = Math.floor(Date.now() / 30000);
  for (const s of [now, now - 1, now + 1]) {
    if (lastStep != null && s <= lastStep) continue; // aynı kod tekrar kullanılamaz
    const a = Buffer.from(hotp(key, s)); const b = Buffer.from(c);
    if (crypto.timingSafeEqual(a, b)) return s;
  }
  return null;
}
const newTotpSecret = () => b32encode(crypto.randomBytes(20));
const otpauthUrl = (secret, account) => `otpauth://totp/${encodeURIComponent(`${ISSUER}:${account}`)}?secret=${secret}&issuer=${encodeURIComponent(ISSUER)}&algorithm=SHA1&digits=6&period=30`;

// ── Kurtarma kodları ─────────────────────────────────────────────────────
const RC_ALPHA = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const newRecoveryCodes = () => Array.from({ length: 10 }, () => {
  const b = crypto.randomBytes(10); let s = "";
  for (let i = 0; i < 10; i++) s += RC_ALPHA[b[i] % RC_ALPHA.length];
  return `${s.slice(0, 5)}-${s.slice(5)}`;
});
const rcHash = (userId, code) => crypto.createHmac("sha256", `4star-rc|${process.env.JWT_SECRET || ""}`).update(`${userId}|${String(code).toUpperCase().replace(/[^A-Z0-9]/g, "")}`).digest("hex");

// Doğrulama: TOTP kodu ya da kurtarma kodu. Başarılıysa { ok, used: "totp"|"recovery", left }
async function verifySecondFactor(userId, input) {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { totpEnabled: true, totpSecret: true, totpRecovery: true, totpLastStep: true } });
  if (!u?.totpEnabled) return { ok: false };
  const raw = String(input || "").trim();
  if (/^\d{6}$/.test(raw.replace(/\s/g, ""))) {
    const secret = open(u.totpSecret);
    const step = secret ? totpCheck(secret, raw, u.totpLastStep) : null;
    if (step == null) return { ok: false };
    // Yarış: aynı adım iki istekte kullanılmasın
    const r = await prisma.user.updateMany({ where: { id: userId, OR: [{ totpLastStep: null }, { totpLastStep: { lt: step } }] }, data: { totpLastStep: step } });
    return r.count ? { ok: true, used: "totp" } : { ok: false };
  }
  const list = (() => { try { return JSON.parse(u.totpRecovery || "[]"); } catch { return []; } })();
  const h = rcHash(userId, raw);
  if (raw.replace(/[^A-Za-z0-9]/g, "").length !== 10 || !list.includes(h)) return { ok: false };
  const left = list.filter((x) => x !== h);
  await prisma.user.update({ where: { id: userId }, data: { totpRecovery: JSON.stringify(left) } });
  return { ok: true, used: "recovery", left: left.length };
}

// ── Şifre kuralı ─────────────────────────────────────────────────────────
// Yerel liste: dünyada en sık kullanılan şifreler ve Türkçe yaygın şifreler (dışarıya istek yok).
const COMMON = new Set(`123456789012 1234567890123 123456789123 qwertyuiop12 qwertyuiopas 1q2w3e4r5t6y 1qaz2wsx3edc qazwsxedcrfv password1234 password12345 passw0rd1234 iloveyou1234 sunshine1234 football1234 baseball1234 superman1234 starwars1234 princess1234 welcome12345 letmein12345 trustno11234 dragon123456 monkey123456 abc123456789 abcdefghijkl abcd12345678 aaaaaaaaaaaa 111111111111 000000000000 asdfghjkl123 zxcvbnm12345 qwerty123456 administrator admin1234567 adminadmin12 changeme1234 sifre1234567 sifresifre12 sifrem123456 parola123456 parola1234567 galatasaray1 galatasaray12 fenerbahce12 fenerbahce1907 besiktas1903 trabzonspor1 trabzonspor61 turkiye12345 istanbul1234 ankara123456 izmir1234567 mustafakemal1 ataturk19381 kartal123456 aslan1234567 kanarya12345 bjk190312345 gs1905123456 fb1907123456 pubgmobile12 pubgmobile123 esports12345 4star1234567 4staresports 4starpanel12`.split(/\s+/));
function passwordProblem(pw, ctx = {}) {
  const p = String(pw || "");
  if (p.length < MIN_PASSWORD) return `Şifre en az ${MIN_PASSWORD} karakter olmalı`;
  if (p.length > 128) return "Şifre en fazla 128 karakter olabilir";
  const low = p.toLocaleLowerCase("tr-TR");
  if (COMMON.has(low)) return "Bu şifre çok yaygın; başka bir şifre seçin";
  if (new Set(p).size < 6) return "Şifrede en az 6 farklı karakter olmalı";
  const words = ["4star", "star", "panel", "admin", "sifre", "şifre", "parola", "password", "qwerty", "123456"];
  for (const w of words) if (low.includes(w)) return `Şifre “${w}” gibi tahmin edilebilir bir kelime içermemeli`;
  for (const w of [ctx.username, String(ctx.email || "").split("@")[0]]) if (w && w.length >= 3 && low.includes(String(w).toLocaleLowerCase("tr-TR"))) return "Şifre kullanıcı adınızı ya da e-postanızı içermemeli";
  const kinds = [/[a-zçğıöşü]/, /[A-ZÇĞİÖŞÜ]/, /\d/, /[^A-Za-z0-9çğıöşüÇĞİÖŞÜ]/].filter((r) => r.test(p)).length;
  if (kinds < 3) return "Şifrede küçük harf, büyük harf, rakam ve işaretten en az üçü olmalı";
  return null;
}

// ── Oturumlar ────────────────────────────────────────────────────────────
function deviceLabel(ua) { return require("./adminSecurity").deviceLabel(ua); }
const countryOf = (req) => { const c = String(req.headers["cf-ipcountry"] || "").toUpperCase(); return /^[A-Z]{2}$/.test(c) && c !== "XX" && c !== "T1" ? c : null; };

async function createSession(req, userId) {
  const s = await prisma.adminSession.create({ data: { userId, label: deviceLabel(req.headers["user-agent"]), ipHash: ipHash(req.clientIp || req.ip), country: countryOf(req), expiresAt: new Date(Date.now() + SESSION_HOURS * 3600e3), reauthAt: new Date() } });
  // Eski kayıtlar: kullanıcı başına en fazla 30
  const old = await prisma.adminSession.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, skip: 30, select: { id: true } });
  if (old.length) await prisma.adminSession.deleteMany({ where: { id: { in: old.map((x) => x.id) } } });
  return s;
}

// protect içinden: oturum geçerli mi? Geçerliyse kaydı döner (gerekirse son görülmeyi günceller)
async function touchSession(sid, userId, req) {
  if (!sid) return { error: "Oturum geçersiz, lütfen tekrar giriş yapın" };
  const s = await prisma.adminSession.findUnique({ where: { id: sid } });
  const now = Date.now();
  if (!s || s.userId !== userId || s.revokedAt) return { error: "Oturum kapatıldı, lütfen tekrar giriş yapın" };
  if (s.expiresAt.getTime() < now) return { error: "Oturum süresi doldu (en fazla 4 saat). Lütfen tekrar giriş yapın" };
  if (now - s.lastSeenAt.getTime() > IDLE_MINUTES * 60e3) {
    await prisma.adminSession.update({ where: { id: s.id }, data: { revokedAt: new Date() } }).catch(() => {});
    return { error: `${IDLE_MINUTES} dakika işlem yapılmadığı için oturum kapandı. Lütfen tekrar giriş yapın` };
  }
  const background = req.headers["x-arka-plan"] === "1";
  if (!background && now - s.lastSeenAt.getTime() > 30e3) await prisma.adminSession.update({ where: { id: s.id }, data: { lastSeenAt: new Date() } }).catch(() => {});
  return { session: s };
}

const revokeSession = (id) => prisma.adminSession.updateMany({ where: { id, revokedAt: null }, data: { revokedAt: new Date() } });
const revokeOthers = (userId, keepId) => prisma.adminSession.updateMany({ where: { userId, revokedAt: null, ...(keepId ? { NOT: { id: keepId } } : {}) }, data: { revokedAt: new Date() } });

// Hassas işlemler: son 10 dakika içinde şifre (ve varsa uygulama kodu) yeniden girilmiş olmalı
const requireRecentAuth = (req, res, next) => {
  const at = req.adminSession?.reauthAt?.getTime() || 0;
  if (Date.now() - at <= REAUTH_MINUTES * 60e3) return next();
  return res.status(403).json({ success: false, needReauth: true, message: "Bu işlem için şifrenizi yeniden girin" });
};
// İçerikte yalnız güvenlik ayarları değişiyorsa yeniden doğrulama iste
const SENSITIVE_CONTENT = ["adminLoginCodeMode", "adminNotifyEmail", "maintenanceMode", "loginCodeMode", "contactEmail"];
const requireRecentAuthForContent = (req, res, next) => {
  const b = req.body || {};
  if (!SENSITIVE_CONTENT.some((k) => b[k] !== undefined)) return next();
  return require("./site").getContent().then((cur) => {
    if (!SENSITIVE_CONTENT.some((k) => b[k] !== undefined && JSON.stringify(b[k]) !== JSON.stringify(cur[k]))) return next();
    return requireRecentAuth(req, res, next);
  }).catch(() => requireRecentAuth(req, res, next));
};
// Toplu işlemde yalnız silme
const requireRecentAuthForBulkDelete = (req, res, next) => (req.body?.action === "DELETE" ? requireRecentAuth(req, res, next) : next());

// ── Şüpheli giriş uyarıları ──────────────────────────────────────────────
const lastAlert = new Map();
function alertOnce(key, minutes) {
  const t = lastAlert.get(key) || 0;
  if (Date.now() - t < minutes * 60e3) return false;
  lastAlert.set(key, Date.now());
  if (lastAlert.size > 500) lastAlert.delete(lastAlert.keys().next().value);
  return true;
}
async function sendAlert(user, kind, rows, req) {
  const mailer = require("./mailer");
  if (!mailer.isConfigured() || !user?.email || /\.(local|test|example|invalid)$/i.test(user.email)) return;
  const mails = require("./memberMails");
  mailer.send(mails.adminSuspicious(user, kind, rows)).catch(() => {});
}
const fmtTime = (d) => new Intl.DateTimeFormat("tr-TR", { timeZone: "Europe/Istanbul", dateStyle: "long", timeStyle: "short" }).format(d);

// Yanlış şifre / kod: 15 dakikada 5 hatalı denemede (saatte en fazla bir kez) uyarı
async function noteFailure(user, req, what) {
  const { writeLog } = require("../middleware/adminLog");
  await writeLog(user.id, "LOGIN_FAILED", "User", user.id, `${user.username}: ${what}`, req.clientIp || req.ip, req.headers["user-agent"]).catch(() => {});
  const n = await prisma.adminLog.count({ where: { adminId: user.id, action: "LOGIN_FAILED", createdAt: { gt: new Date(Date.now() - 15 * 60e3) } } }).catch(() => 0);
  if (n >= 5 && alertOnce(`fail:${user.id}`, 60)) {
    sendAlert(user, "failed", [["Hesap", user.username], ["Hatalı deneme", `${n} (son 15 dakika)`], ["Son deneme", what], ["Cihaz", deviceLabel(req.headers["user-agent"])], ["Tarih", `${fmtTime(new Date())} (TSİ)`]], req);
  }
}
// Daha önce görülmemiş bir ülkeden giriş (ülke bilgisi Cloudflare üzerinden geliyorsa)
async function checkNewCountry(user, session, req) {
  if (!session.country) return;
  const seen = await prisma.adminSession.count({ where: { userId: user.id, country: session.country, NOT: { id: session.id }, createdAt: { gt: new Date(Date.now() - 180 * 864e5) } } });
  const any = await prisma.adminSession.count({ where: { userId: user.id, country: { not: null }, NOT: { id: session.id } } });
  if (seen === 0 && any > 0) sendAlert(user, "country", [["Hesap", user.username], ["Ülke", session.country], ["Cihaz", session.label || "-"], ["Tarih", `${fmtTime(new Date())} (TSİ)`]], req);
}

function startCleanup() {
  const run = () => prisma.adminSession.deleteMany({ where: { OR: [{ expiresAt: { lt: new Date(Date.now() - 30 * 864e5) } }] } }).catch(() => {});
  setTimeout(run, 7 * 60e3).unref?.();
  setInterval(run, 12 * 3600e3).unref?.();
}

module.exports = {
  SESSION_HOURS, IDLE_MINUTES, REAUTH_MINUTES, MIN_PASSWORD,
  seal, open, newTotpSecret, otpauthUrl, totpCheck, hotp, b32decode, newRecoveryCodes, rcHash, verifySecondFactor,
  passwordProblem, createSession, touchSession, revokeSession, revokeOthers, requireRecentAuth, requireRecentAuthForContent, requireRecentAuthForBulkDelete,
  noteFailure, checkNewCountry, sendAlert, fmtTime, ipHash, startCleanup,
};
