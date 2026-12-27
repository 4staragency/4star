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
    data: { email: e, displayName: name, passwordHash: await bcrypt.hash(b.password, 12), consentAt: new Date(), consentVersion: site.CONSENT_VERSION, ipHash: site.ipHash(ip), lastLoginAt: new Date() },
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
  await prisma.$transaction(async (tx) => {
    await tx.siteTeam.deleteMany({ where: { ownerId: member.id, status: { in: ["PENDING", "REJECTED"] } } });
    await tx.siteTeam.updateMany({ where: { ownerId: member.id }, data: { ownerId: null, captainPhone: null, captainEmail: null, captainDiscord: null } });
    await tx.siteMemberReset.deleteMany({ where: { memberId: member.id } });
    await tx.siteMember.delete({ where: { id: member.id } });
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
  await mailer.send({
    to: m.email, subject: "Şifre sıfırlama bağlantınız",
    title: "Şifrenizi sıfırlayın",
    paragraphs: [`Merhaba ${m.displayName},`, `Hesabınız için şifre sıfırlama istendi. Aşağıdaki bağlantı ${RESET_MINUTES} dakika geçerlidir ve yalnız bir kez kullanılabilir.`, "Bu isteği siz yapmadıysanız bu e-postayı yok sayabilirsiniz; şifreniz değişmez."],
    button: { label: "Şifremi sıfırla", url: `${mailer.siteUrl()}/sifre-sifirla?t=${token}` },
  });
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
    prisma.siteMember.update({ where: { id: m.id }, data: { passwordHash } }),
    prisma.siteMemberReset.updateMany({ where: { memberId: m.id, usedAt: null }, data: { usedAt: new Date() } }),
    prisma.siteMemberSession.deleteMany({ where: { memberId: m.id } }),
  ]);
  return m;
}

module.exports = { requestReset, findReset, resetPassword, COOKIE, publicMember, startSession, endSession, memberFromReq, requireMember, register, login, updateProfile, changePassword, deleteAccount, myTeams };
