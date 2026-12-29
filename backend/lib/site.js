// 4WOS herkese açık site — kurallar tek yerde (2026-12-27).
// Takım kaydı, sponsor ve turnuva başvuruları, site içerikleri. Herkese açık uçlar (routes/site.js)
// yalnız publicTeam/publicSponsor çıktısını verir: telefon, e-posta, PUBG ID, Discord, IP ASLA dönmez.
const crypto = require("crypto");
const prisma = require("./prisma");

class SiteError extends Error {
  constructor(status, message, extra) { super(message); this.status = status; this.extra = extra; }
}

const CONSENT_VERSION = "kvkk-taslak-2026-12-27";
const TEAM_STATUSES = ["PENDING", "APPROVED", "REJECTED", "HIDDEN"];
const APP_STATUSES = ["NEW", "IN_REVIEW", "ACCEPTED", "REJECTED"];
const APP_TYPES = ["SPONSOR", "TOURNAMENT"];
const SPONSOR_TIERS = ["MAIN", "GOLD", "SILVER", "SUPPORTER"];
const PLAYER_ROLES = ["IGL", "FRAGGER", "SUPPORT", "SNIPER", "SCOUT", "FLEX"];
const SOCIALS = ["instagram", "youtube", "tiktok", "twitch", "discord", "x", "kick"];
const MIN_PLAYERS = 4;
const MAX_PLAYERS = 6;

const UPLOAD_URL_RE = /^\/uploads\/images\/[A-Za-z0-9_.-]+$/;

const str = (v, max) => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "");
const text = (v, max) => (typeof v === "string" ? v.replace(/\r\n/g, "\n").replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, "").trim().slice(0, max) : "");
const img = (v) => (typeof v === "string" && UPLOAD_URL_RE.test(v) ? v : null);
const email = (v) => { const e = str(v, 120).toLowerCase(); return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e) ? e : ""; };
const phone = (v) => { const p = str(v, 30).replace(/[^\d+ ()-]/g, ""); return p.replace(/\D/g, "").length >= 10 ? p : ""; };
const url = (v) => {
  const u = str(v, 300);
  if (!u) return "";
  try { const x = new URL(/^https?:\/\//i.test(u) ? u : `https://${u}`); return ["http:", "https:"].includes(x.protocol) ? x.toString() : ""; } catch { return ""; }
};
// 2026-12-29 — IP özeti sunucudaki gizli anahtarla (HMAC) alınır: anahtar bilinmeden IP geri bulunamaz.
const IP_SECRET = process.env.IP_HASH_SECRET || process.env.JWT_SECRET || "";
const ipHash = (ip) => crypto.createHmac("sha256", `4star-ip|${IP_SECRET}`).update(String(ip || "")).digest("hex").slice(0, 32);

// 2026-12-29 — bot süzgeci: formun doldurulma süresi tarayıcıda ölçülür (elapsed, ms). Telefon saati ileri/geri
// olsa da doğru çalışır. Eski istemciler için startedAt da okunur; saat farkından eksi çıkarsa bot sayılmaz.
function isBot(b, minMs = 3000) {
  if (!b) return false;
  if (b.website2) return true;
  let el = null;
  if (b.elapsed !== undefined && Number.isFinite(Number(b.elapsed))) el = Number(b.elapsed);
  else if (Number(b.startedAt)) el = Date.now() - Number(b.startedAt);
  return el !== null && el >= 0 && el < minMs;
}

// 2026-12-29 — sitenin sunucu tarafı (Next getServerSideProps) API'ye doğrudan 127.0.0.1'den, X-Forwarded-For
// olmadan bağlanır. Bu istekler tüm ziyaretçilerin ortak trafiğidir; kişi başı okuma sınırına sayılmaz.
// Tarayıcıdan gelen her istek Nginx → Next üzerinden X-Forwarded-For ile gelir ve sınıra tabidir.
const LOOPBACK = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);
const isInternalSsr = (req) => !req.headers["x-forwarded-for"] && !req.headers["x-real-ip"] && LOOPBACK.has(req.socket?.remoteAddress);

// 2026-12-29 — bakım modunda yeni kayıt/başvuru/yükleme alınmaz
async function blockInMaintenance(req, res, next) {
  try {
    if ((await getContent()).maintenanceMode) return res.status(503).json({ success: false, message: "Site şu an bakımda. Lütfen biraz sonra tekrar deneyin.", maintenance: true });
    next();
  } catch (e) { next(e); }
}

const slugify = (s) => String(s || "").toLocaleLowerCase("tr").replace(/ı/g, "i").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
  .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "kayit";
async function uniqueSlug(model, base, exceptId) {
  const root = slugify(base);
  for (let i = 1; i < 500; i++) {
    const slug = i === 1 ? root : `${root}-${i}`;
    const hit = await prisma[model].findFirst({ where: { slug, ...(exceptId ? { id: { not: exceptId } } : {}) }, select: { id: true } });
    if (!hit) return slug;
  }
  return `${root}-${Date.now().toString(36)}`;
}

function cleanSocials(o) {
  const out = {};
  if (!o || typeof o !== "object") return out;
  for (const k of SOCIALS) {
    const v = str(o[k], 200);
    if (!v) continue;
    out[k] = k === "discord" && !/^https?:\/\//i.test(v) && !/\./.test(v) ? v : (url(v) || "");
    if (!out[k]) delete out[k];
  }
  return out;
}
const parseJson = (s, d) => { try { const v = JSON.parse(s || ""); return v == null ? d : v; } catch { return d; } };

// ── Takım ────────────────────────────────────────────────────────────────
// fromSite=true: başvuru formu (kaptan iletişimi + KVKK onayı zorunlu, oyuncu 4-6).
function cleanTeamInput(body, { fromSite = false, partial = false } = {}) {
  const b = body || {};
  const errors = {};
  const data = {};
  const set = (k, v) => { if (!partial || b[k] !== undefined) data[k] = v; };

  const name = str(b.name, 40);
  if (!partial || b.name !== undefined) { if (name.length < 2) errors.name = "Takım adı en az 2 karakter olmalı"; data.name = name; }
  const tag = str(b.tag, 6).toUpperCase().replace(/[^A-Z0-9ÇĞİÖŞÜ]/g, "");
  if (!partial || b.tag !== undefined) { if (fromSite && (tag.length < 2 || tag.length > 6)) errors.tag = "Kısaltma 2-6 harf/rakam olmalı"; data.tag = tag || null; }
  if (!partial || b.logoUrl !== undefined) { data.logoUrl = img(b.logoUrl); if (fromSite && !data.logoUrl) errors.logoUrl = "Takım logosu yükleyin"; }
  set("bannerUrl", img(b.bannerUrl));
  set("description", text(b.description, 600) || null);
  set("city", str(b.city, 40) || null);
  if (!partial || b.socials !== undefined) data.socialsJson = JSON.stringify(cleanSocials(b.socials));

  if (!partial || b.captainName !== undefined) { data.captainName = str(b.captainName, 60) || null; if (fromSite && (!data.captainName || data.captainName.length < 3)) errors.captainName = "Kaptanın adı soyadı"; }
  if (!partial || b.captainPhone !== undefined) { data.captainPhone = phone(b.captainPhone) || null; if (fromSite && !data.captainPhone) errors.captainPhone = "Geçerli bir telefon numarası girin"; }
  if (!partial || b.captainEmail !== undefined) { data.captainEmail = email(b.captainEmail) || null; if (fromSite && !data.captainEmail) errors.captainEmail = "Geçerli bir e-posta girin"; }
  set("captainDiscord", str(b.captainDiscord, 40) || null);

  let players;
  if (!partial || b.players !== undefined) {
    const raw = Array.isArray(b.players) ? b.players.slice(0, MAX_PLAYERS + 2) : [];
    players = raw.map((p, i) => ({
      nickname: str(p?.nickname, 24),
      pubgId: str(p?.pubgId, 14).replace(/\D/g, "") || null,
      role: PLAYER_ROLES.includes(p?.role) ? p.role : null,
      photoUrl: img(p?.photoUrl),
      isSubstitute: !!p?.isSubstitute,
      sortOrder: i,
    })).filter((p) => p.nickname);
    const seen = new Set();
    for (const p of players) {
      const k = p.nickname.toLocaleLowerCase("tr");
      if (seen.has(k)) errors.players = `"${p.nickname}" iki kez yazılmış`;
      seen.add(k);
    }
    if (players.length > MAX_PLAYERS) errors.players = `En fazla ${MAX_PLAYERS} oyuncu`;
    if (fromSite) {
      if (players.length < MIN_PLAYERS) errors.players = `En az ${MIN_PLAYERS} oyuncu girin`;
      players.forEach((p, i) => { if (!p.pubgId || p.pubgId.length < 5) errors[`player${i}`] = `${p.nickname}: PUBG ID girin (yalnız rakam)`; });
    }
  }
  if (fromSite) {
    if (b.consent !== true) errors.consent = "KVKK aydınlatma metnini onaylayın";
    if (b.adult !== true) errors.adult = "18 yaş onayı gerekli";
  }
  if (Object.keys(errors).length) throw new SiteError(400, Object.values(errors)[0], { errors });
  return { data, players };
}

function publicTeam(t, { withPlayers = true } = {}) {
  if (!t) return null;
  return {
    id: t.id, slug: t.slug, name: t.name, tag: t.tag, logoUrl: t.logoUrl, bannerUrl: t.bannerUrl,
    description: t.description, city: t.city, socials: parseJson(t.socialsJson, {}), featured: t.featured, verified: !!t.verified,
    ...(withPlayers && t.players ? {
      players: t.players.map((p) => ({ id: p.id, nickname: p.nickname, role: p.role, photoUrl: p.photoUrl, isSubstitute: p.isSubstitute })),
    } : {}),
    playerCount: t.players ? t.players.length : t._count?.players,
  };
}

// Panel görünümü: gizli alanlar dahil (yalnız yetkili uçlarda).
function adminTeam(t) {
  return { ...publicTeam(t), status: t.status, sortOrder: t.sortOrder, captainName: t.captainName, captainPhone: t.captainPhone,
    captainEmail: t.captainEmail, captainDiscord: t.captainDiscord, source: t.source, reviewNote: t.reviewNote, reviewedAt: t.reviewedAt,
    guestTeamId: t.guestTeamId, consentAt: t.consentAt, createdAt: t.createdAt, owner: t.owner || null,
    players: (t.players || []).map((p) => ({ id: p.id, nickname: p.nickname, pubgId: p.pubgId, role: p.role, photoUrl: p.photoUrl, isSubstitute: p.isSubstitute })) };
}

async function createTeam(body, { fromSite, ip, userId, ownerId }) {
  const { data, players } = cleanTeamInput(body, { fromSite });
  if (ownerId) {
    data.ownerId = ownerId;
    const pending = await prisma.siteTeam.count({ where: { ownerId, status: "PENDING" } });
    if (pending >= 3) throw new SiteError(429, "İncelenmeyi bekleyen 3 başvurun var. Sonuçlanınca yenisini gönderebilirsin.");
  }
  const dupe = await prisma.siteTeam.findFirst({ where: { name: data.name, status: { in: ["PENDING", "APPROVED"] } }, select: { id: true, status: true } });
  if (dupe) throw new SiteError(409, dupe.status === "PENDING" ? "Bu adla bekleyen bir başvuru zaten var" : "Bu adda kayıtlı bir takım zaten var", { errors: { name: "Bu ad kullanılıyor" } });
  const slug = await uniqueSlug("siteTeam", data.name);
  return prisma.siteTeam.create({
    data: {
      ...data, slug,
      status: fromSite ? "PENDING" : "APPROVED",
      source: fromSite ? "SITE" : "PANEL",
      ...(fromSite ? { consentAt: new Date(), consentVersion: CONSENT_VERSION, ipHash: ipHash(ip) } : { reviewedBy: userId || null, reviewedAt: new Date() }),
      players: { create: players || [] },
    },
    include: { players: { orderBy: { sortOrder: "asc" } } },
  });
}

async function updateTeam(id, body, userId) {
  const { data, players } = cleanTeamInput(body, { partial: true });
  if (body.status !== undefined) {
    if (!TEAM_STATUSES.includes(body.status)) throw new SiteError(400, "Geçersiz durum");
    data.status = body.status;
    if (body.status !== "APPROVED") { data.verified = false; data.verifiedAt = null; }
    data.reviewedBy = userId || null;
    data.reviewedAt = new Date();
  }
  if (body.reviewNote !== undefined) data.reviewNote = text(body.reviewNote, 500) || null;
  if (body.featured !== undefined) data.featured = !!body.featured;
  // Mavi tik yalnız panelden verilir (siteden gelen başvuruda bu alan hiç okunmaz)
  if (body.verified !== undefined && !(data.status && data.status !== "APPROVED")) { data.verified = !!body.verified; data.verifiedAt = body.verified ? new Date() : null; }
  if (body.sortOrder !== undefined) data.sortOrder = Math.max(-999, Math.min(999, Number.parseInt(body.sortOrder, 10) || 0));
  if (data.name) {
    const dupe = await prisma.siteTeam.findFirst({ where: { name: data.name, id: { not: id }, status: { in: ["PENDING", "APPROVED"] } }, select: { id: true } });
    if (dupe) throw new SiteError(409, "Bu adda başka bir takım var");
    data.slug = await uniqueSlug("siteTeam", data.name, id);
  }
  return prisma.$transaction(async (tx) => {
    if (players) {
      await tx.sitePlayer.deleteMany({ where: { teamId: id } });
      for (const p of players) await tx.sitePlayer.create({ data: { ...p, teamId: id } });
    }
    return tx.siteTeam.update({ where: { id }, data, include: { players: { orderBy: { sortOrder: "asc" } } } });
  });
}

// ── Sponsor ──────────────────────────────────────────────────────────────
function cleanSponsorInput(body, partial = false) {
  const b = body || {};
  const data = {};
  if (!partial || b.name !== undefined) { data.name = str(b.name, 60); if (data.name.length < 2) throw new SiteError(400, "Sponsor adı en az 2 karakter olmalı"); }
  if (!partial || b.tier !== undefined) data.tier = SPONSOR_TIERS.includes(b.tier) ? b.tier : "SUPPORTER";
  if (!partial || b.logoUrl !== undefined) data.logoUrl = img(b.logoUrl);
  if (!partial || b.description !== undefined) data.description = text(b.description, 600) || null;
  if (!partial || b.websiteUrl !== undefined) data.websiteUrl = url(b.websiteUrl) || null;
  if (!partial || b.isActive !== undefined) data.isActive = b.isActive === undefined ? true : !!b.isActive;
  if (!partial || b.sortOrder !== undefined) data.sortOrder = Math.max(-999, Math.min(999, Number.parseInt(b.sortOrder, 10) || 0));
  return data;
}
const publicSponsor = (s) => ({ id: s.id, slug: s.slug, name: s.name, tier: s.tier, logoUrl: s.logoUrl, description: s.description, websiteUrl: s.websiteUrl });

// ── Başvurular (sponsor ol / turnuva düzenletme) ─────────────────────────
const BUDGETS = ["0-25K", "25K-50K", "50K-100K", "100K-250K", "250K+", "BELIRSIZ"];
const SPONSOR_SECTORS = ["Teknoloji", "Oyun ve donanım", "Telekom", "Gıda ve içecek", "Enerji içeceği", "Giyim", "Finans", "Otomotiv", "Eğitim", "Diğer"];
const TOURNAMENT_FORMATS = ["Tek gün", "Haftalık lig", "Sezon / lig", "Elemeli + final", "Diğer"];
const TOURNAMENT_NEEDS = ["Canlı yayın ve puan tablosu", "Yorumcu", "Sponsor bulma", "Organizasyon ve hakem", "Ödül dağıtımı", "Sosyal medya tanıtımı"];

function cleanApplication(body) {
  const b = body || {};
  const type = APP_TYPES.includes(b.type) ? b.type : null;
  if (!type) throw new SiteError(400, "Geçersiz başvuru türü");
  const errors = {};
  const contactName = str(b.contactName, 60);
  const contactEmail = email(b.contactEmail);
  const contactPhone = phone(b.contactPhone);
  if (contactName.length < 3) errors.contactName = "Adınızı ve soyadınızı yazın";
  if (!contactEmail) errors.contactEmail = "Geçerli bir e-posta girin";
  if (!contactPhone) errors.contactPhone = "Geçerli bir telefon numarası girin";
  const message = text(b.message, 2000);
  const budget = BUDGETS.includes(b.budget) ? b.budget : "BELIRSIZ";
  let title; let data;
  if (type === "SPONSOR") {
    const company = str(b.company, 80);
    if (company.length < 2) errors.company = "Firma adını yazın";
    title = company;
    data = {
      company, role: str(b.role, 60), sector: SPONSOR_SECTORS.includes(b.sector) ? b.sector : "Diğer",
      website: url(b.website), package: str(b.package, 60), budget, message,
    };
  } else {
    const organizer = str(b.organizer, 80);
    const tournamentName = str(b.tournamentName, 80);
    if (organizer.length < 2) errors.organizer = "Kişi ya da kurum adını yazın";
    const teamCount = Math.max(0, Math.min(1000, Number.parseInt(b.teamCount, 10) || 0));
    if (!teamCount) errors.teamCount = "Yaklaşık takım sayısını yazın";
    const startDate = str(b.startDate, 10);
    if (startDate && !/^\d{4}-\d{2}-\d{2}$/.test(startDate)) errors.startDate = "Tarih geçersiz";
    title = tournamentName || organizer;
    data = {
      organizer, tournamentName, game: str(b.game, 40) || "PUBG Mobile",
      format: TOURNAMENT_FORMATS.includes(b.format) ? b.format : "Diğer", teamCount, startDate,
      prizePool: str(b.prizePool, 60), needs: (Array.isArray(b.needs) ? b.needs : []).filter((n) => TOURNAMENT_NEEDS.includes(n)),
      budget, message,
    };
  }
  if (b.consent !== true) errors.consent = "KVKK aydınlatma metnini onaylayın";
  if (Object.keys(errors).length) throw new SiteError(400, Object.values(errors)[0], { errors });
  return { type, title, contactName, contactEmail, contactPhone, dataJson: JSON.stringify(data) };
}

const adminApplication = (a) => ({ ...a, data: parseJson(a.dataJson, {}), dataJson: undefined, ipHash: undefined });

// ── Site içerikleri ──────────────────────────────────────────────────────
// Varsayılanlar yer tutucu değil, sitenin ilk açılış metni. İletişim/şirket bilgisi uydurulmaz (boş).
const DEFAULT_CONTENT = {
  heroKicker: "PUBG Mobile e-spor organizasyonu",
  heroTitle: "Sahne senin. Yıldız sen ol.",
  heroText: "4STAR turnuvaları, profesyonel canlı yayın ve sponsorlu ödüllerle takımları sahneye taşıyor. Takımını kaydet, 4STAR organizasyonu altında sahneye çık.",
  announcement: "",
  aboutTitle: "4STAR kimdir?",
  aboutText: "4STAR, PUBG Mobile odaklı turnuvalar düzenleyen ve bu turnuvaları profesyonel canlı yayınla sunan bir e-spor organizasyonudur. Amacımız takımlara düzenli, adil ve profesyonel bir rekabet sahnesi; sponsorlara ise markalarını doğru kitleye ulaştıran bir sahne sağlamaktır.",
  contactEmail: "",
  contactPhone: "",
  contactAddress: "",
  socials: {},
  companyName: "",
  registrationOpen: true,
  sponsorPackages: [
    { key: "MAIN", name: "Ana sponsor", perks: ["Turnuva adında marka (ör. \"Marka 4STAR Kupası\")", "Tüm yayın ekranlarında logo", "Yayın başında ve arasında tanıtım", "Sitede en üstte logo ve tanıtım sayfası", "Sosyal medya paylaşımlarında etiket"] },
    { key: "GOLD", name: "Altın sponsor", perks: ["Canlı maç ekranında logo", "Maç arası ve sonuç ekranlarında tanıtım", "Sitede sponsor vitrini", "Sosyal medya paylaşımlarında etiket"] },
    { key: "SILVER", name: "Gümüş sponsor", perks: ["Sonuç ekranlarında logo", "Sitede sponsor vitrini", "Turnuva duyurularında anılma"] },
    { key: "SUPPORTER", name: "Destekçi", perks: ["Sitede sponsor vitrini", "Yayın kapanışında teşekkür"] },
  ],
  tournamentIds: [],
  // 2026-12-27 ekleri — hepsi boşsa sitede ilgili bölüm görünmez (uydurma değer yok)
  discordInvite: "",
  discordGuildId: "",
  liveStreams: {}, // { [tournamentId]: "https://youtube.com/... | twitch.tv/... | kick.com/..." }
  heroVideoUrl: "",
  audienceStats: [], // [{ label, value, note }] — panelden girilen gerçek rakamlar
  companyTaxOffice: "",
  companyTaxNo: "",
  mersisNo: "",
  gaMeasurementId: "",
  newsletterEnabled: true,
  // 2026-12-27 (profesyonel panel) — boş bırakılan her alan sitedeki varsayılan metni kullanır
  pageTexts: {}, // { [sayfa]: { kicker, title, lead, seo } }
  homeSections: { tournaments: true, teams: true, sponsors: true, news: true, discord: true, cta: true },
  heroCtaLabel: "",
  ctaTitle: "",
  ctaText: "",
  ctaLabel: "",
  footerTagline: "",
  announcementUrl: "",
  announcementUntil: "",
  maintenanceMode: false,
  adminLoginCodeMode: "NEW_DEVICE", // 2026-12-29 yönetim paneli girişinde e-posta kodu: NEW_DEVICE | ALWAYS
  adminNotifyEmail: "", // yeni başvuru / iletişim bildirimlerinin gideceği adres (boşsa iletişim e-postası)
  loginCodeMode: "NEW_DEVICE", // 2026-12-29 girişte e-posta kodu: NEW_DEVICE (yalnız yeni cihaz) | ALWAYS (her giriş)
  hostingProvider: "", // KVKK: barındırma sağlayıcısı ve ülkesi (panelden)
  retentionPeriod: "", // KVKK: başvuru verisi saklama süresi (panelden)
  maintenanceText: "",
  legalTexts: {}, // { kvkk, gizlilik, cerez } — doluysa sitedeki taslak metnin yerine geçer
  aboutValues: [], // [{ title, text }] — boşsa varsayılan değerler
};
const PAGE_KEYS = ["takimlar", "oyuncular", "turnuvalar", "takvim", "haberler", "galeri", "sponsorlar", "sponsorOl", "turnuvaDuzenle", "hakkimizda", "iletisim", "kayit"];
const LEGAL_KEYS = ["kvkk", "gizlilik", "cerez"];
const HOME_SECTIONS = ["tournaments", "teams", "sponsors", "news", "discord", "cta"];
const CONTENT_KEY = "content";
const STREAM_HOSTS = /^(www\.|m\.)?(youtube\.com|youtu\.be|twitch\.tv|kick\.com)$/i;
const VIDEO_URL_RE = /^\/uploads\/(videos|images)\/[A-Za-z0-9_.-]+\.(mp4|webm)$/i;
function streamUrl(v) {
  const s = str(v, 300);
  if (!s) return "";
  try { const u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`); return STREAM_HOSTS.test(u.hostname) ? u.toString() : ""; } catch { return ""; }
}

async function getContent() {
  const row = await prisma.siteSetting.findUnique({ where: { key: CONTENT_KEY } });
  return { ...DEFAULT_CONTENT, ...parseJson(row?.value, {}) };
}

function cleanContent(b) {
  const c = {};
  const S = (k, n) => { if (b[k] !== undefined) c[k] = str(b[k], n); };
  const T = (k, n) => { if (b[k] !== undefined) c[k] = text(b[k], n); };
  S("heroKicker", 60); S("heroTitle", 80); T("heroText", 300); T("announcement", 200);
  S("aboutTitle", 60); T("aboutText", 2000); S("companyName", 120); T("contactAddress", 300);
  if (b.contactEmail !== undefined) c.contactEmail = email(b.contactEmail);
  if (b.contactPhone !== undefined) c.contactPhone = phone(b.contactPhone);
  if (b.socials !== undefined) c.socials = cleanSocials(b.socials);
  if (b.registrationOpen !== undefined) c.registrationOpen = !!b.registrationOpen;
  if (b.sponsorPackages !== undefined) {
    c.sponsorPackages = (Array.isArray(b.sponsorPackages) ? b.sponsorPackages : []).slice(0, 6).map((p) => ({
      key: SPONSOR_TIERS.includes(p?.key) ? p.key : "SUPPORTER",
      name: str(p?.name, 40),
      perks: (Array.isArray(p?.perks) ? p.perks : []).map((x) => str(x, 120)).filter(Boolean).slice(0, 10),
    })).filter((p) => p.name);
  }
  if (b.tournamentIds !== undefined) c.tournamentIds = (Array.isArray(b.tournamentIds) ? b.tournamentIds : []).map((x) => str(x, 64)).filter(Boolean).slice(0, 50);
  if (b.discordInvite !== undefined) {
    const d = str(b.discordInvite, 120);
    let ok = "";
    try { const u = new URL(/^https?:\/\//i.test(d) ? d : `https://${d}`); if (/^(www\.)?(discord\.gg|discord\.com)$/i.test(u.hostname)) ok = u.toString(); } catch { /* geçersiz */ }
    c.discordInvite = ok;
  }
  if (b.discordGuildId !== undefined) { const g = str(b.discordGuildId, 24).replace(/\D/g, ""); c.discordGuildId = g.length >= 17 && g.length <= 20 ? g : ""; }
  if (b.liveStreams !== undefined && b.liveStreams && typeof b.liveStreams === "object") {
    c.liveStreams = {};
    for (const [k, v] of Object.entries(b.liveStreams).slice(0, 50)) { const u = streamUrl(v); if (u) c.liveStreams[str(k, 64)] = u; }
  }
  if (b.heroVideoUrl !== undefined) { const v = str(b.heroVideoUrl, 200); c.heroVideoUrl = VIDEO_URL_RE.test(v) ? v : ""; }
  if (b.audienceStats !== undefined) {
    c.audienceStats = (Array.isArray(b.audienceStats) ? b.audienceStats : []).slice(0, 6)
      .map((s) => ({ label: str(s?.label, 40), value: str(s?.value, 20), note: str(s?.note, 80) })).filter((s) => s.label && s.value);
  }
  S("companyTaxOffice", 60);
  if (b.companyTaxNo !== undefined) { const n = str(b.companyTaxNo, 14).replace(/\D/g, ""); c.companyTaxNo = n.length === 10 || n.length === 11 ? n : ""; }
  if (b.mersisNo !== undefined) { const n = str(b.mersisNo, 20).replace(/\D/g, ""); c.mersisNo = n.length === 16 ? n : ""; }
  if (b.gaMeasurementId !== undefined) { const g = str(b.gaMeasurementId, 20).toUpperCase(); c.gaMeasurementId = /^G-[A-Z0-9]{4,14}$/.test(g) ? g : ""; }
  if (b.newsletterEnabled !== undefined) c.newsletterEnabled = !!b.newsletterEnabled;
  if (b.pageTexts !== undefined && b.pageTexts && typeof b.pageTexts === "object") {
    c.pageTexts = {};
    for (const k of PAGE_KEYS) {
      const p = b.pageTexts[k];
      if (!p || typeof p !== "object") continue;
      const v = { kicker: str(p.kicker, 40), title: str(p.title, 80), lead: text(p.lead, 400), seo: str(p.seo, 170) };
      if (v.kicker || v.title || v.lead || v.seo) c.pageTexts[k] = v;
    }
  }
  if (b.homeSections !== undefined && b.homeSections && typeof b.homeSections === "object") {
    c.homeSections = Object.fromEntries(HOME_SECTIONS.map((k) => [k, b.homeSections[k] !== false]));
  }
  S("heroCtaLabel", 30); S("ctaTitle", 70); T("ctaText", 200); S("ctaLabel", 30); T("footerTagline", 200); T("maintenanceText", 500); S("hostingProvider", 120); S("retentionPeriod", 80);
  if (b.announcementUrl !== undefined) { const u = str(b.announcementUrl, 200); c.announcementUrl = /^\/(?!\/)[\w\-/?=&#.%]*$/.test(u) || /^https:\/\/[^\s]+$/i.test(u) ? u : ""; }
  if (b.announcementUntil !== undefined) { const d = b.announcementUntil ? new Date(b.announcementUntil) : null; c.announcementUntil = d && !isNaN(d) ? d.toISOString() : ""; }
  if (b.maintenanceMode !== undefined) c.maintenanceMode = !!b.maintenanceMode;
  if (b.adminLoginCodeMode !== undefined) c.adminLoginCodeMode = b.adminLoginCodeMode === "ALWAYS" ? "ALWAYS" : "NEW_DEVICE";
  if (b.adminNotifyEmail !== undefined) { const e = str(b.adminNotifyEmail, 160).toLowerCase(); c.adminNotifyEmail = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e) ? e : ""; }
  if (b.loginCodeMode !== undefined) c.loginCodeMode = b.loginCodeMode === "ALWAYS" ? "ALWAYS" : "NEW_DEVICE";
  if (b.legalTexts !== undefined && b.legalTexts && typeof b.legalTexts === "object") {
    c.legalTexts = {};
    for (const k of LEGAL_KEYS) { const v = text(b.legalTexts[k], 40000); if (v) c.legalTexts[k] = v; }
  }
  if (b.aboutValues !== undefined) {
    c.aboutValues = (Array.isArray(b.aboutValues) ? b.aboutValues : []).slice(0, 8).map((v) => ({ title: str(v?.title, 50), text: text(v?.text, 300) })).filter((v) => v.title);
  }
  return c;
}

async function saveContent(body, userId) {
  const cur = await getContent();
  const next = { ...cur, ...cleanContent(body || {}) };
  if (next.tournamentIds.length) {
    const found = await prisma.tournament.findMany({ where: { id: { in: next.tournamentIds } }, select: { id: true } });
    const ok = new Set(found.map((t) => t.id));
    next.tournamentIds = next.tournamentIds.filter((id) => ok.has(id));
  }
  await prisma.siteSetting.upsert({ where: { key: CONTENT_KEY }, create: { key: CONTENT_KEY, value: JSON.stringify(next), updatedBy: userId }, update: { value: JSON.stringify(next), updatedBy: userId } });
  return next;
}

// İletişim yalnız doluysa; turnuva listesi ayrıca verilir.
function publicContent(c) {
  const { tournamentIds, discordGuildId, liveStreams, ...rest } = c;
  const mail = require("./mailer").isConfigured();
  // Süresi geçen duyuru gösterilmez
  const annOn = rest.announcement && (!rest.announcementUntil || new Date(rest.announcementUntil) > new Date());
  return { ...rest, announcement: annOn ? rest.announcement : "", homeSections: { ...DEFAULT_CONTENT.homeSections, ...(rest.homeSections || {}) }, hasDiscordWidget: !!discordGuildId, mailEnabled: mail, newsletterOn: mail && c.newsletterEnabled !== false };
}

module.exports = {
  SiteError, CONSENT_VERSION, TEAM_STATUSES, APP_STATUSES, APP_TYPES, SPONSOR_TIERS, PLAYER_ROLES, SOCIALS, MIN_PLAYERS, MAX_PLAYERS,
  BUDGETS, SPONSOR_SECTORS, TOURNAMENT_FORMATS, TOURNAMENT_NEEDS,
  str, text, img, ipHash, isBot, isInternalSsr, blockInMaintenance, uniqueSlug, parseJson,
  cleanTeamInput, publicTeam, adminTeam, createTeam, updateTeam,
  cleanSponsorInput, publicSponsor, cleanApplication, adminApplication,
  getContent, saveContent, publicContent, DEFAULT_CONTENT, slugify, streamUrl,
};
