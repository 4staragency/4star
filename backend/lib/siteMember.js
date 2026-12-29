// 4WOS site üyelikleri (2026-12-27). Panel hesaplarından tamamen ayrı tablo ve çerez.
// Oturum: httpOnly çerezde 32 baytlık rastgele anahtar; veritabanında yalnız SHA-256 özeti.
const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const prisma = require("./prisma");
const site = require("./site");

const { SiteError } = site;
const COOKIE = "wos_uye"; // panel çerezi (accessToken) ile karışmasın: localhost'ta çerezler portlar arasında ortaktır
const SESSION_DAYS = 30;
const MAX_SESSIONS = 10;
const isProd = process.env.NODE_ENV === "production";

const sha = (t) => crypto.createHash("sha256").update(String(t)).digest("hex");
const str = (v, max) => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "");
const email = (v) => { const e = str(v, 120).toLowerCase(); return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e) ? e : ""; };
const phone = (v) => { const p = str(v, 30).replace(/[^\d+ ()-]/g, ""); return p.replace(/\D/g, "").length >= 10 ? p : ""; };

function checkPassword(pw) {
  if (typeof pw !== "string" || pw.length < 8) return "Şifre en az 8 karakter olmalı";
  if (pw.length > 72) return "Şifre en fazla 72 karakter olabilir";
  if (!/[A-Za-zÇĞİÖŞÜçğıöşü]/.test(pw) || !/\d/.test(pw)) return "Şifrede en az bir harf ve bir rakam olmalı";
  return null;
}

const cookieOpts = (maxAge) => ({ httpOnly: true, sameSite: "lax", secure: isProd, path: "/", ...(maxAge ? { maxAge } : {}) });

const publicMember = (m) => (m ? {
  id: m.id, email: m.email, displayName: m.displayName, phone: m.phone, pubgId: m.pubgId, discord: m.discord, createdAt: m.createdAt,
  emailVerified: !!m.emailVerifiedAt,
} : null);

async function startSession(res, memberId) {
  const token = crypto.randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 864e5);
  await prisma.siteMemberSession.create({ data: { memberId, tokenHash: sha(token), expiresAt } });
  // Eski ve fazla oturumları temizle (yalnız bu üyenin)
  const old = await prisma.siteMemberSession.findMany({ where: { memberId }, orderBy: { createdAt: "desc" }, skip: MAX_SESSIONS, select: { id: true } });
  if (old.length) await prisma.siteMemberSession.deleteMany({ where: { id: { in: old.map((s) => s.id) } } });
  await prisma.siteMemberSession.deleteMany({ where: { memberId, expiresAt: { lt: new Date() } } });
  res.cookie(COOKIE, token, cookieOpts(SESSION_DAYS * 864e5));
}

async function endSession(req, res) {
  const token = req.cookies?.[COOKIE];
  if (token) await prisma.siteMemberSession.deleteMany({ where: { tokenHash: sha(token) } });
  res.clearCookie(COOKIE, cookieOpts());
}

// Çerezden üyeyi bulur; yoksa null. Askıya alınmış üye oturumsuz sayılır.
async function memberFromReq(req) {
  const token = req.cookies?.[COOKIE];
  if (!token || typeof token !== "string" || token.length > 100) return null;
  const s = await prisma.siteMemberSession.findUnique({ where: { tokenHash: sha(token) }, include: { member: true } });
  if (!s || s.expiresAt < new Date() || s.member.status !== "ACTIVE") return null;
  if (Date.now() - new Date(s.lastSeenAt).getTime() > 3600e3) {
    await prisma.siteMemberSession.update({ where: { id: s.id }, data: { lastSeenAt: new Date() } }).catch(() => {});
  }
  req.siteSessionId = s.id;
  return s.member;
}

const requireMember = async (req, res, next) => {
  try {
    const m = await memberFromReq(req);
    if (!m) return res.status(401).json({ success: false, message: "Bu işlem için giriş yapın", needLogin: true });
    req.member = m;
    next();
  } catch (e) { next(e); }
};

// E-postası doğrulanmamış üye takım kaydı, görsel yükleme, profil değişikliği yapamaz.
const requireVerified = async (req, res, next) => {
  try {
    const m = req.member || await memberFromReq(req);
    if (!m) return res.status(401).json({ success: false, message: "Bu işlem için giriş yapın", needLogin: true });
    if (!m.emailVerifiedAt) return res.status(403).json({ success: false, message: "Önce e-posta adresini doğrula", needVerify: true });
    req.member = m;
    next();
  } catch (e) { next(e); }
};

async function register(body, ip) {
  const b = body || {};
  const errors = {};
  const e = email(b.email);
  if (!e) errors.email = "Geçerli bir e-posta girin";
  const name = str(b.displayName, 30);
  if (name.length < 3) errors.displayName = "Görünen ad en az 3 karakter olmalı";
  const pwErr = checkPassword(b.password);
  if (pwErr) errors.password = pwErr;
  if (b.consent !== true) errors.consent = "KVKK aydınlatma metnini onaylayın";
  if (b.adult !== true) errors.adult = "18 yaş onayı gerekli";
  if (Object.keys(errors).length) throw new SiteError(400, Object.values(errors)[0], { errors });
  const exists = await prisma.siteMember.findUnique({ where: { email: e }, select: { id: true } });
  if (exists) throw new SiteError(409, "Bu e-posta ile kayıtlı bir hesap var. Giriş yapmayı deneyin.", { errors: { email: "Bu e-posta kayıtlı" } });
  return prisma.siteMember.create({
    data: { email: e, displayName: name, passwordHash: await bcrypt.hash(b.password, 12), consentAt: new Date(), consentVersion: site.CONSENT_VERSION, ipHash: site.ipHash(ip), lastLoginAt: new Date(),
      emailVerifiedAt: null, verifyDeadline: new Date(Date.now() + VERIFY_HOURS * 3600e3) },
  });
}

// Zamanlama farkıyla e-posta varlığı sızmasın diye hesap yoksa da sahte karşılaştırma yapılır.
const DUMMY_HASH = bcrypt.hashSync("4wos-yok-boyle-bir-hesap", 12);
async function login(body) {
  const e = email(body?.email);
  const pw = typeof body?.password === "string" ? body.password.slice(0, 72) : "";
  const m = e ? await prisma.siteMember.findUnique({ where: { email: e } }) : null;
  const ok = await bcrypt.compare(pw, m ? m.passwordHash : DUMMY_HASH);
  if (!m || !ok) throw new SiteError(401, "E-posta ya da şifre hatalı");
  if (m.status !== "ACTIVE") throw new SiteError(403, "Bu hesap askıya alınmış. Bizimle iletişime geçin.");
  await prisma.siteMember.update({ where: { id: m.id }, data: { lastLoginAt: new Date() } });
  return m;
}

async function updateProfile(id, body) {
  const b = body || {};
  const data = {};
  const errors = {};
  if (b.displayName !== undefined) { data.displayName = str(b.displayName, 30); if (data.displayName.length < 3) errors.displayName = "Görünen ad en az 3 karakter olmalı"; }
  if (b.phone !== undefined) { const p = str(b.phone, 30); data.phone = p ? phone(p) || null : null; if (p && !data.phone) errors.phone = "Geçerli bir telefon numarası girin"; }
  if (b.pubgId !== undefined) { const p = str(b.pubgId, 14).replace(/\D/g, ""); if (p && p.length < 5) errors.pubgId = "PUBG ID en az 5 rakam"; data.pubgId = p || null; }
  if (b.discord !== undefined) data.discord = str(b.discord, 40) || null;
  if (Object.keys(errors).length) throw new SiteError(400, Object.values(errors)[0], { errors });
  return prisma.siteMember.update({ where: { id }, data });
}

async function changePassword(member, body, keepSessionId) {
  if (!(await bcrypt.compare(String(body?.current || "").slice(0, 72), member.passwordHash))) throw new SiteError(400, "Mevcut şifre hatalı", { errors: { current: "Mevcut şifre hatalı" } });
  const err = checkPassword(body?.next);
  if (err) throw new SiteError(400, err, { errors: { next: err } });
  await prisma.siteMember.update({ where: { id: member.id }, data: { passwordHash: await bcrypt.hash(body.next, 12) } });
  // Diğer cihazlardaki oturumlar kapanır
  await prisma.siteMemberSession.deleteMany({ where: { memberId: member.id, id: { not: keepSessionId || "" } } });
}

// Hesap silme: bekleyen/reddedilen başvurular silinir; onaylı takım sitede kalır ama hesapla bağı ve
// kaptan iletişim bilgileri kaldırılır (takımın kaldırılması ayrıca istenebilir).
async function deleteAccount(member, password) {
  if (!(await bcrypt.compare(String(password || "").slice(0, 72), member.passwordHash))) throw new SiteError(400, "Şifre hatalı", { errors: { password: "Şifre hatalı" } });
  await purgeMember(member.id);
}
async function purgeMember(id) {
  await prisma.$transaction(async (tx) => {
    await tx.siteTeam.deleteMany({ where: { ownerId: id, status: { in: ["PENDING", "REJECTED"] } } });
    await tx.siteTeam.updateMany({ where: { ownerId: id }, data: { ownerId: null, captainPhone: null, captainEmail: null, captainDiscord: null } });
    await tx.siteMemberReset.deleteMany({ where: { memberId: id } });
    await tx.siteMember.delete({ where: { id } });
  });
}

const TEAM_STATUS_TEXT = { PENDING: "İnceleniyor", APPROVED: "Yayında", REJECTED: "Reddedildi", HIDDEN: "Yayından kaldırıldı" };
async function myTeams(memberId) {
  const list = await prisma.siteTeam.findMany({ where: { ownerId: memberId }, orderBy: { createdAt: "desc" }, include: { _count: { select: { players: true } } } });
  return list.map((t) => ({ id: t.id, slug: t.slug, name: t.name, tag: t.tag, logoUrl: t.logoUrl, status: t.status, statusText: TEAM_STATUS_TEXT[t.status], playerCount: t._count.players, createdAt: t.createdAt }));
}

// ── Şifremi unuttum (2026-12-27) ─────────────────────────────────────────
// Bağlantı 1 saat geçerli, tek kullanımlık; veritabanında yalnız özeti tutulur. Hesap var mı yok mu
// asla söylenmez (her durumda aynı yanıt). E-posta servisi kurulu değilse 503 döner.
const RESET_MINUTES = 60;
async function requestReset(body) {
  const mailer = require("./mailer");
  if (!mailer.isConfigured()) throw new SiteError(503, "Şifre sıfırlama e-postası şu an gönderilemiyor. Lütfen bizimle iletişime geçin.");
  const e = email(body?.email);
  if (!e) throw new SiteError(400, "Geçerli bir e-posta adresi yazın");
  const m = await prisma.siteMember.findUnique({ where: { email: e } });
  if (!m || m.status !== "ACTIVE") return;
  const recent = await prisma.siteMemberReset.count({ where: { memberId: m.id, createdAt: { gt: new Date(Date.now() - 15 * 60e3) } } });
  if (recent >= 3) return;
  const token = crypto.randomBytes(32).toString("base64url");
  await prisma.siteMemberReset.create({ data: { memberId: m.id, tokenHash: sha(token), expiresAt: new Date(Date.now() + RESET_MINUTES * 60e3) } });
  await mailer.send(mails.reset(m, `${mailer.siteUrl()}/sifre-sifirla?t=${token}`, RESET_MINUTES));
}
async function findReset(token) {
  if (typeof token !== "string" || token.length < 30 || token.length > 100) return null;
  const r = await prisma.siteMemberReset.findUnique({ where: { tokenHash: sha(token) } });
  if (!r || r.usedAt || r.expiresAt < new Date()) return null;
  return r;
}
async function resetPassword(body) {
  const r = await findReset(body?.token);
  if (!r) throw new SiteError(400, "Bağlantı geçersiz ya da süresi dolmuş. Yeniden şifre sıfırlama isteyin.");
  const bad = checkPassword(body?.password);
  if (bad) throw new SiteError(400, bad);
  const m = await prisma.siteMember.findUnique({ where: { id: r.memberId } });
  if (!m || m.status !== "ACTIVE") throw new SiteError(400, "Bu hesap için şifre sıfırlanamıyor");
  const passwordHash = await bcrypt.hash(body.password, 12);
  await prisma.$transaction([
    // Sıfırlama bağlantısı e-postaya gittiği için adres sahipliği de kanıtlanmış olur
    prisma.siteMember.update({ where: { id: m.id }, data: { passwordHash, ...(m.emailVerifiedAt ? {} : { emailVerifiedAt: new Date(), verifyDeadline: null }) } }),
    prisma.siteMemberReset.updateMany({ where: { memberId: m.id, usedAt: null }, data: { usedAt: new Date() } }),
    prisma.siteMemberSession.deleteMany({ where: { memberId: m.id } }),
  ]);
  return m;
}

// ── E-posta doğrulama kodları ve güvenilen cihazlar (2026-12-29) ─────────────
const mails = require("./memberMails");
const VERIFY_HOURS = 48;        // yeni hesap bu sürede doğrulanmazsa silinir
const CODE_MINUTES = 15;        // kod geçerlilik süresi
const CODE_ATTEMPTS = 5;        // bir kod için en fazla yanlış deneme
const RESEND_SECONDS = 60;      // yeniden gönderme aralığı
const MAX_SENDS = 5;            // bir kod kaydı için en fazla gönderim
const LOGIN_CODES_PER_HOUR = 8; // bir üye için saatte en fazla yeni giriş kodu
const DEVICE_COOKIE = "wos_cihaz";
const DEVICE_DAYS = 180;
const CODE_SECRET = process.env.IP_HASH_SECRET || process.env.JWT_SECRET || "";
const codeHash = (memberId, purpose, code) => crypto.createHmac("sha256", `4star-kod|${CODE_SECRET}`).update(`${memberId}|${purpose}|${code}`).digest("hex");
const newCode = () => String(crypto.randomInt(0, 1e6)).padStart(6, "0");
const safeEq = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
const mailOn = () => require("./mailer").isConfigured();

// "Chrome · Windows" gibi kısa cihaz etiketi (yalnız bilgilendirme için)
function deviceLabel(ua) {
  const u = String(ua || "");
  const b = /Edg\//.test(u) ? "Edge" : /OPR\/|Opera/.test(u) ? "Opera" : /SamsungBrowser/.test(u) ? "Samsung Internet" : /Firefox\//.test(u) ? "Firefox" : /Chrome\//.test(u) ? "Chrome" : /Safari\//.test(u) ? "Safari" : "Tarayıcı";
  const o = /iPhone/.test(u) ? "iPhone" : /iPad/.test(u) ? "iPad" : /Android/.test(u) ? "Android" : /Windows/.test(u) ? "Windows" : /Mac OS X|Macintosh/.test(u) ? "macOS" : /Linux/.test(u) ? "Linux" : "bilinmeyen sistem";
  return `${b} · ${o}`;
}
const fmtTime = (d) => new Intl.DateTimeFormat("tr-TR", { timeZone: "Europe/Istanbul", dateStyle: "long", timeStyle: "short" }).format(d);
const maskEmail = (e) => { const [u, d] = String(e).split("@"); return `${u.slice(0, 2)}${"•".repeat(Math.max(2, Math.min(6, u.length - 2)))}@${d}`; };

function tooSoon(row) {
  const wait = RESEND_SECONDS - Math.floor((Date.now() - new Date(row.sentAt).getTime()) / 1000);
  if (wait > 0) throw new SiteError(429, `Yeni kod için ${wait} saniye bekleyin`, { retryAfter: wait });
  if (row.sends >= MAX_SENDS) throw new SiteError(429, "Bu kod için çok fazla gönderim yapıldı. Bir süre sonra baştan deneyin.");
}

// Hesap doğrulama kodu gönderir (varsa aynı kaydı yeni kodla günceller).
async function sendVerifyCode(member) {
  if (!mailOn()) throw new SiteError(503, "Doğrulama e-postası şu an gönderilemiyor. Lütfen bizimle iletişime geçin.");
  const code = newCode();
  const row = await prisma.siteMemberCode.findFirst({ where: { memberId: member.id, purpose: "VERIFY", usedAt: null }, orderBy: { createdAt: "desc" } });
  const data = { codeHash: codeHash(member.id, "VERIFY", code), attempts: 0, expiresAt: new Date(Date.now() + CODE_MINUTES * 60e3), sentAt: new Date() };
  if (row) { tooSoon(row); await prisma.siteMemberCode.update({ where: { id: row.id }, data: { ...data, sends: { increment: 1 } } }); }
  else await prisma.siteMemberCode.create({ data: { memberId: member.id, purpose: "VERIFY", ...data } });
  await require("./mailer").send(mails.verify(member, code, CODE_MINUTES));
}

// Kodu denetler; doğruysa kaydı kullanılmış yapar. Yanlışsa deneme sayar, sınır dolunca kodu yakar.
async function checkCode(row, purpose, code) {
  const c = String(code || "").replace(/\D/g, "");
  if (!row || row.usedAt || row.purpose !== purpose) throw new SiteError(400, "Kod geçersiz. Yeni kod isteyin.", { expired: true });
  if (row.expiresAt < new Date()) throw new SiteError(400, "Kodun süresi doldu. Yeni kod isteyin.", { expired: true });
  if (row.attempts >= CODE_ATTEMPTS) throw new SiteError(400, "Çok fazla yanlış deneme. Yeni kod isteyin.", { expired: true });
  if (c.length !== 6 || !safeEq(codeHash(row.memberId, purpose, c), row.codeHash)) {
    const n = row.attempts + 1;
    await prisma.siteMemberCode.update({ where: { id: row.id }, data: { attempts: n, ...(n >= CODE_ATTEMPTS ? { usedAt: new Date() } : {}) } });
    const left = CODE_ATTEMPTS - n;
    throw new SiteError(400, left > 0 ? `Kod hatalı. ${left} deneme hakkın kaldı.` : "Çok fazla yanlış deneme. Yeni kod isteyin.", left > 0 ? {} : { expired: true });
  }
  await prisma.siteMemberCode.update({ where: { id: row.id }, data: { usedAt: new Date() } });
}

async function confirmVerify(member, code) {
  if (member.emailVerifiedAt) return member;
  const row = await prisma.siteMemberCode.findFirst({ where: { memberId: member.id, purpose: "VERIFY", usedAt: null }, orderBy: { createdAt: "desc" } });
  await checkCode(row, "VERIFY", code);
  const m = await prisma.siteMember.update({ where: { id: member.id }, data: { emailVerifiedAt: new Date(), verifyDeadline: null } });
  require("./mailer").send(mails.welcome(m)).catch(() => {});
  return m;
}

// Şifre doğru girildikten sonra yeni cihaz için kod: tarayıcıya yalnız geçici "challenge" anahtarı verilir.
async function startLoginChallenge(member, ua) {
  const recent = await prisma.siteMemberCode.count({ where: { memberId: member.id, purpose: "LOGIN", createdAt: { gt: new Date(Date.now() - 3600e3) } } });
  if (recent >= LOGIN_CODES_PER_HOUR) throw new SiteError(429, "Çok fazla giriş denemesi. 1 saat sonra tekrar deneyin.");
  await prisma.siteMemberCode.updateMany({ where: { memberId: member.id, purpose: "LOGIN", usedAt: null }, data: { usedAt: new Date() } });
  const challenge = crypto.randomBytes(32).toString("base64url");
  const code = newCode();
  await prisma.siteMemberCode.create({ data: { memberId: member.id, purpose: "LOGIN", codeHash: codeHash(member.id, "LOGIN", code), challengeHash: sha(challenge), expiresAt: new Date(Date.now() + CODE_MINUTES * 60e3) } });
  await require("./mailer").send(mails.loginCode(member, code, CODE_MINUTES, deviceLabel(ua), fmtTime(new Date())));
  return { challenge, email: maskEmail(member.email) };
}
const findChallenge = (challenge) => (typeof challenge === "string" && challenge.length >= 30 && challenge.length <= 100
  ? prisma.siteMemberCode.findUnique({ where: { challengeHash: sha(challenge) }, include: { member: true } }) : null);
async function resendLoginCode(challenge, ua) {
  const row = await findChallenge(challenge);
  if (!row || row.usedAt || row.purpose !== "LOGIN" || row.expiresAt < new Date()) throw new SiteError(400, "Giriş oturumu sona erdi. Yeniden giriş yapın.", { restart: true });
  tooSoon(row);
  const code = newCode();
  await prisma.siteMemberCode.update({ where: { id: row.id }, data: { codeHash: codeHash(row.memberId, "LOGIN", code), attempts: 0, sentAt: new Date(), sends: { increment: 1 }, expiresAt: new Date(Date.now() + CODE_MINUTES * 60e3) } });
  await require("./mailer").send(mails.loginCode(row.member, code, CODE_MINUTES, deviceLabel(ua), fmtTime(new Date())));
}
async function confirmLogin(challenge, code) {
  const row = await findChallenge(challenge);
  if (!row) throw new SiteError(400, "Giriş oturumu sona erdi. Yeniden giriş yapın.", { restart: true });
  await checkCode(row, "LOGIN", code);
  if (row.member.status !== "ACTIVE") throw new SiteError(403, "Bu hesap askıya alınmış. Bizimle iletişime geçin.");
  await prisma.siteMember.update({ where: { id: row.memberId }, data: { lastLoginAt: new Date() } });
  return row.member;
}

async function isTrustedDevice(req, memberId) {
  const tok = req.cookies?.[DEVICE_COOKIE];
  if (!tok || typeof tok !== "string" || tok.length > 100) return false;
  const d = await prisma.siteMemberDevice.findUnique({ where: { tokenHash: sha(tok) } });
  if (!d || d.memberId !== memberId || d.expiresAt < new Date()) return false;
  await prisma.siteMemberDevice.update({ where: { id: d.id }, data: { lastSeenAt: new Date() } }).catch(() => {});
  return true;
}
async function trustDevice(req, res, memberId) {
  if (await isTrustedDevice(req, memberId)) return;
  const tok = crypto.randomBytes(32).toString("base64url");
  await prisma.siteMemberDevice.create({ data: { memberId, tokenHash: sha(tok), label: deviceLabel(req.headers["user-agent"]), expiresAt: new Date(Date.now() + DEVICE_DAYS * 864e5) } });
  const old = await prisma.siteMemberDevice.findMany({ where: { memberId }, orderBy: { lastSeenAt: "desc" }, skip: 20, select: { id: true } });
  if (old.length) await prisma.siteMemberDevice.deleteMany({ where: { id: { in: old.map((x) => x.id) } } });
  res.cookie(DEVICE_COOKIE, tok, cookieOpts(DEVICE_DAYS * 864e5));
}
// Şifre değişince / sıfırlanınca tüm güvenilen cihazlar unutulur (bu cihaz hariç tutulabilir)
async function forgetDevices(memberId, req) {
  const tok = req?.cookies?.[DEVICE_COOKIE];
  await prisma.siteMemberDevice.deleteMany({ where: { memberId, ...(tok ? { tokenHash: { not: sha(tok) } } : {}) } });
}

function notifyNewDevice(member, req) {
  require("./mailer").send(mails.newDevice(member, deviceLabel(req.headers["user-agent"]), fmtTime(new Date()))).catch(() => {});
}
function notifyPasswordChanged(member, req, how) {
  require("./mailer").send(mails.passwordChanged(member, deviceLabel(req.headers["user-agent"]), fmtTime(new Date()), how)).catch(() => {});
}
function notifyDeleted(member) {
  require("./mailer").send(mails.deleted(member)).catch(() => {});
}

// Süresinde doğrulanmayan yeni hesaplar (yalnız verifyDeadline dolu olanlar) ve eski kodlar temizlenir.
async function cleanupUnverified() {
  const list = await prisma.siteMember.findMany({ where: { emailVerifiedAt: null, verifyDeadline: { lt: new Date() } }, select: { id: true } });
  for (const m of list) await purgeMember(m.id).catch(() => {});
  await prisma.siteMemberCode.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - 7 * 864e5) } } });
  await prisma.siteMemberDevice.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  return list.length;
}
function startCleanup() {
  const run = () => cleanupUnverified().then((n) => { if (n) require("./logger").info(`Site: doğrulanmayan ${n} hesap silindi`); }).catch(() => {});
  setTimeout(run, 5 * 60e3).unref?.();
  setInterval(run, 3600e3).unref?.();
}

// ── 2026-12-29 E-posta adresi değiştirme ──────────────────────────────────
// 1) Mevcut şifre + yeni adres → yeni adrese 6 haneli kod (yeni adres kodun yanında saklanır)
// 2) Kod doğru → adres değişir, eski adrese uyarı, diğer oturumlar ve hatırlanan cihazlar kapanır
async function startEmailChange(member, body) {
  if (!mailOn()) throw new SiteError(503, "E-posta servisi şu an çalışmıyor. Bizimle iletişime geçin.");
  if (!(await bcrypt.compare(String(body?.password || "").slice(0, 72), member.passwordHash))) throw new SiteError(400, "Şifre hatalı", { errors: { password: "Şifre hatalı" } });
  const e = email(body?.email);
  if (!e) throw new SiteError(400, "Geçerli bir e-posta girin", { errors: { email: "Geçerli bir e-posta girin" } });
  if (e === member.email) throw new SiteError(400, "Bu zaten şu anki e-posta adresiniz", { errors: { email: "Şu anki adresiniz" } });
  if (await prisma.siteMember.findUnique({ where: { email: e }, select: { id: true } })) throw new SiteError(409, "Bu e-posta başka bir hesapta kayıtlı", { errors: { email: "Bu e-posta kayıtlı" } });
  const row = await prisma.siteMemberCode.findFirst({ where: { memberId: member.id, purpose: "EMAIL", usedAt: null }, orderBy: { createdAt: "desc" } });
  if (row && row.payload === e) tooSoon(row);
  const recent = await prisma.siteMemberCode.count({ where: { memberId: member.id, purpose: "EMAIL", createdAt: { gt: new Date(Date.now() - 3600e3) } } });
  if (recent >= 5) throw new SiteError(429, "Çok fazla deneme. 1 saat sonra tekrar deneyin.");
  await prisma.siteMemberCode.updateMany({ where: { memberId: member.id, purpose: "EMAIL", usedAt: null }, data: { usedAt: new Date() } });
  const code = newCode();
  await prisma.siteMemberCode.create({ data: { memberId: member.id, purpose: "EMAIL", payload: e, codeHash: codeHash(member.id, "EMAIL", code), expiresAt: new Date(Date.now() + CODE_MINUTES * 60e3) } });
  await require("./mailer").send(mails.emailChangeCode(member, e, code, CODE_MINUTES));
  return maskEmail(e);
}
async function confirmEmailChange(member, code, keepSessionId) {
  const row = await prisma.siteMemberCode.findFirst({ where: { memberId: member.id, purpose: "EMAIL", usedAt: null }, orderBy: { createdAt: "desc" } });
  await checkCode(row, "EMAIL", code);
  const e = row.payload;
  if (await prisma.siteMember.findFirst({ where: { email: e, NOT: { id: member.id } }, select: { id: true } })) throw new SiteError(409, "Bu e-posta başka bir hesapta kayıtlı");
  const old = member.email;
  const m = await prisma.siteMember.update({ where: { id: member.id }, data: { email: e, emailVerifiedAt: new Date(), verifyDeadline: null } });
  if (keepSessionId) await prisma.siteMemberSession.deleteMany({ where: { memberId: member.id, NOT: { id: keepSessionId } } }).catch(() => {});
  await prisma.siteMemberDevice.deleteMany({ where: { memberId: member.id } }).catch(() => {});
  require("./mailer").send(mails.emailChanged(old, m, e, fmtTime(new Date()))).catch(() => {});
  return m;
}

module.exports = { startEmailChange, confirmEmailChange, mailOn, requireVerified, sendVerifyCode, confirmVerify, startLoginChallenge, resendLoginCode, confirmLogin, isTrustedDevice, trustDevice, forgetDevices, notifyNewDevice, notifyPasswordChanged, notifyDeleted, cleanupUnverified, startCleanup, requestReset, findReset, resetPassword, COOKIE, publicMember, startSession, endSession, memberFromReq, requireMember, register, login, updateProfile, changePassword, deleteAccount, myTeams };
