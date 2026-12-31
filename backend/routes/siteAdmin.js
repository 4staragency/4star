// 4WOS site yönetimi (2026-12-27) — panelin "Site" bölümü. Yalnız şirket sahibi ve yönetici
// (başvurularda kişisel iletişim bilgisi var). Her değişiklik işlem kaydına yazılır.
const express = require("express");
const prisma = require("../lib/prisma");
const site = require("../lib/site");
const r7 = require("../lib/r7Client");
const { protect, requireAnyRole } = require("../middleware/auth");
const { writeLog } = require("../middleware/adminLog");
const { TOURNAMENT_MANAGE_ROLES } = require("../lib/permissions");
const logger = require("../lib/logger");
const pa = require("../lib/panelAuth"); // 2026-12-29 hassas işlemlerde yeniden doğrulama

const router = express.Router();
router.use(protect, requireAnyRole(TOURNAMENT_MANAGE_ROLES));

const handle = (fn) => async (req, res) => {
  try { await fn(req, res); } catch (e) {
    if (e instanceof site.SiteError) return res.status(e.status).json({ success: false, message: e.message, ...(e.extra || {}) });
    if (e?.status && e?.message && e.status < 500) return res.status(e.status).json({ success: false, message: e.message });
    if (e instanceof r7.R7Error) return res.status(e.status).json({ success: false, message: e.message, code: e.code });
    if (e?.code === "P2025") return res.status(404).json({ success: false, message: "Kayıt bulunamadı" });
    logger.error(e);
    res.status(500).json({ success: false, message: "Sunucu hatası" });
  }
};
const log = (req, action, entity, id, detail) => writeLog(req.user.id, action, entity, id, `${req.user.username} → ${detail}`, req.ip, req.headers["user-agent"]);
const teamInclude = { players: { orderBy: [{ isSubstitute: "asc" }, { sortOrder: "asc" }] }, owner: { select: { id: true, email: true, displayName: true } } };

router.get("/summary", handle(async (req, res) => {
  const [pendingTeams, newSponsor, newTournament, teams, verified, sponsors, newContact] = await Promise.all([
    prisma.siteTeam.count({ where: { status: "PENDING" } }),
    prisma.siteApplication.count({ where: { type: "SPONSOR", status: "NEW" } }),
    prisma.siteApplication.count({ where: { type: "TOURNAMENT", status: "NEW" } }),
    prisma.siteTeam.count({ where: { status: "APPROVED" } }),
    prisma.siteTeam.count({ where: { status: "APPROVED", verified: true } }),
    prisma.siteSponsor.count({ where: { isActive: true } }),
    prisma.siteContactMessage.count({ where: { status: "NEW" } }),
  ]);
  const members = await prisma.siteMember.count();
  res.json({ success: true, summary: { pendingTeams, newSponsor, newTournament, teams, verified, sponsors, members, newContact } });
}));

// ── Takımlar ─────────────────────────────────────────────────────────────
router.get("/teams", handle(async (req, res) => {
  const verifiedOnly = req.query.status === "VERIFIED";
  const status = site.TEAM_STATUSES.includes(req.query.status) ? req.query.status : undefined;
  const q = site.str(req.query.q, 40);
  const teams = await prisma.siteTeam.findMany({
    where: { ...(status ? { status } : {}), ...(verifiedOnly ? { verified: true } : {}), ...(q ? { OR: [{ name: { contains: q } }, { tag: { contains: q.toUpperCase() } }] } : {}) },
    include: teamInclude, orderBy: [{ createdAt: "desc" }], take: 500,
  });
  res.json({ success: true, teams: teams.map(site.adminTeam) });
}));

router.post("/teams", handle(async (req, res) => {
  const t = await site.createTeam(req.body, { fromSite: false, userId: req.user.id });
  await log(req, "SITE_TEAM_CREATE", "SiteTeam", t.id, `Site takımı eklendi: ${t.name}`);
  res.status(201).json({ success: true, team: site.adminTeam(t) });
}));

router.patch("/teams/:id", handle(async (req, res) => {
  const before = await prisma.siteTeam.findUnique({ where: { id: req.params.id }, select: { name: true, status: true, verified: true } });
  if (!before) return res.status(404).json({ success: false, message: "Takım bulunamadı" });
  const t = await site.updateTeam(req.params.id, req.body || {}, req.user.id);
  const what = req.body?.verified !== undefined && !!req.body.verified !== before.verified ? (req.body.verified ? "mavi tik verildi" : "mavi tik kaldırıldı") : req.body?.status && req.body.status !== before.status ? `durum ${before.status} → ${t.status}` : Object.keys(req.body || {}).join(", ");
  await log(req, "SITE_TEAM_UPDATE", "SiteTeam", t.id, `Site takımı güncellendi: ${t.name} (${what})`);
  let notified = false;
  if (req.body?.notify && req.body?.status && req.body.status !== before.status) notified = await notifyTeam(t.id).catch(() => false);
  res.json({ success: true, team: site.adminTeam(t), notified });
}));

router.delete("/teams/:id", pa.requireRecentAuth, handle(async (req, res) => {
  const t = await prisma.siteTeam.delete({ where: { id: req.params.id } });
  await log(req, "SITE_TEAM_DELETE", "SiteTeam", t.id, `Site takımı silindi: ${t.name}`);
  res.json({ success: true });
}));

// ── Site üyeleri ─────────────────────────────────────────────────────────
// Şifre özeti ve oturumlar asla dönmez. Askıya alınan üyenin tüm oturumları kapanır.
router.get("/members", handle(async (req, res) => {
  const q = site.str(req.query.q, 60).toLowerCase();
  const members = await prisma.siteMember.findMany({
    where: q ? { OR: [{ email: { contains: q } }, { displayName: { contains: q } }] } : {},
    select: { id: true, email: true, displayName: true, phone: true, pubgId: true, discord: true, status: true, createdAt: true, lastLoginAt: true, emailVerifiedAt: true, _count: { select: { teams: true } } },
    orderBy: { createdAt: "desc" }, take: 500,
  });
  res.json({ success: true, members: members.map(({ _count, ...m }) => ({ ...m, teamCount: _count.teams })) });
}));

router.patch("/members/:id", handle(async (req, res) => {
  const status = req.body?.status;
  if (!["ACTIVE", "SUSPENDED"].includes(status)) return res.status(400).json({ success: false, message: "Geçersiz durum" });
  const m = await prisma.siteMember.update({ where: { id: req.params.id }, data: { status }, select: { id: true, email: true, status: true } });
  if (status === "SUSPENDED") await prisma.siteMemberSession.deleteMany({ where: { memberId: m.id } });
  await log(req, status === "SUSPENDED" ? "SITE_MEMBER_SUSPEND" : "SITE_MEMBER_ACTIVATE", "SiteMember", m.id, `Site üyesi ${status === "SUSPENDED" ? "askıya alındı" : "yeniden açıldı"}: ${m.email}`);
  res.json({ success: true, member: m });
}));

// ── R7 Broadcast Engine bağlantısı (Partner API, lib/r7Client.js) ─────────
// 4STAR ve R7 ayrı sistemlerdir; yayın motoru R7'nin, 4STAR yalnız kendi alanını API ile kullanır.
router.get("/r7/status", handle(async (req, res) => {
  res.json({ success: true, r7: await r7.status() });
}));
// R7'deki yayın turnuvaları (4STAR turnuvasına bağlamak için)
router.get("/r7/tournaments", handle(async (req, res) => {
  const list = await r7.tournaments();
  res.json({ success: true, connected: r7.isConfigured(), tournaments: list.map((t) => ({ id: t.id, name: t.name, matchCount: t._count?.broadcastMatches ?? null, createdAt: t.createdAt })) });
}));

// Yayın motoruna aktarma hedefleri: R7'deki yayın turnuvaları ve maçları
router.get("/broadcast-targets", handle(async (req, res) => {
  if (!r7.isConfigured()) return res.json({ success: true, connected: false, tournaments: [] });
  const list = (await r7.tournaments()).slice(0, 20);
  const tournaments = [];
  for (const t of list) {
    const matches = await r7.matches(t.id);
    tournaments.push({ id: t.id, name: t.name, status: null, matches: matches.map((m) => ({ id: m.id, matchNo: m.matchNo, status: m.status, mapName: m.mapName, teamCount: Array.isArray(m.teams) ? m.teams.length : null })) });
  }
  res.json({ success: true, connected: true, tournaments });
}));

// Onaylı takımı seçilen maça misafir takım olarak ekler (ad, kısaltma, logo, oyuncu adları).
// Aynı turnuvaya daha önce aktarıldıysa aynı misafir kaydı kullanılır (genel sıralama maçlar arasında eşleşsin).
router.post("/teams/:id/transfer", handle(async (req, res) => {
  const t = await prisma.siteTeam.findUnique({ where: { id: req.params.id }, include: teamInclude });
  if (!t) return res.status(404).json({ success: false, message: "Takım bulunamadı" });
  if (t.status !== "APPROVED") return res.status(400).json({ success: false, message: "Önce takımı onaylayın" });
  const matchId = site.str(req.body?.matchId, 64);
  if (!matchId) return res.status(400).json({ success: false, message: "Maç seçin" });
  if (!r7.isConfigured()) return res.status(503).json({ success: false, message: "R7 yayın motoru bağlantısı ayarlanmadı" });
  // Logo R7'ye https adresiyle gider (R7 başka sitenin /uploads yolunu okuyamaz)
  const siteUrl = String(process.env.SITE_URL || "").replace(/\/+$/, "");
  const logoUrl = t.logoUrl && /^https:\/\//.test(t.logoUrl) ? t.logoUrl : (t.logoUrl && /^https:\/\//.test(siteUrl) ? siteUrl + t.logoUrl : null);
  const base = { slotNo: req.body?.slotNo, players: t.players.filter((p) => !p.isSubstitute).map((p) => p.nickname) };
  let r;
  try {
    // Aynı turnuvaya daha önce aktarıldıysa aynı misafir kaydı (genel sıralama maçlar arasında eşleşsin)
    r = t.guestTeamId ? await r7.addGuestTeam(matchId, { ...base, guestTeamId: t.guestTeamId }) : null;
  } catch (e) {
    // Yalnız "bu turnuvada böyle bir takım yok" (404: önceki aktarım başka turnuvaya) ise yeni kayıt açılır.
    // "Maça zaten eklenmiş" (400) gibi hatalar kullanıcıya iletilir — aynı takım iki kez eklenmez.
    if (e.status !== 404) throw e;
    r = null;
  }
  if (!r) r = await r7.addGuestTeam(matchId, { ...base, name: t.name, tag: t.tag, logoUrl });
  if (r.guestTeam?.id) await prisma.siteTeam.update({ where: { id: t.id }, data: { guestTeamId: r.guestTeam.id } });
  const slotNo = r.matchTeam?.slotNo || null;
  await log(req, "SITE_TEAM_TRANSFER", "SiteTeam", t.id, `R7 yayın motoruna aktarıldı: ${t.name} → maç ${matchId.slice(0, 8)} (#${slotNo || "-"})`);
  res.json({ success: true, slotNo, players: r.players || [] });
}));

// ── Sponsorlar ───────────────────────────────────────────────────────────
router.get("/sponsors", handle(async (req, res) => {
  res.json({ success: true, sponsors: await prisma.siteSponsor.findMany({ orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] }) });
}));

router.post("/sponsors", handle(async (req, res) => {
  const data = site.cleanSponsorInput(req.body);
  const s = await prisma.siteSponsor.create({ data: { ...data, slug: await site.uniqueSlug("siteSponsor", data.name) } });
  await log(req, "SITE_SPONSOR_CREATE", "SiteSponsor", s.id, `Sponsor eklendi: ${s.name} (${s.tier})`);
  res.status(201).json({ success: true, sponsor: s });
}));

router.patch("/sponsors/:id", handle(async (req, res) => {
  const data = site.cleanSponsorInput(req.body, true);
  if (data.name) data.slug = await site.uniqueSlug("siteSponsor", data.name, req.params.id);
  const s = await prisma.siteSponsor.update({ where: { id: req.params.id }, data });
  await log(req, "SITE_SPONSOR_UPDATE", "SiteSponsor", s.id, `Sponsor güncellendi: ${s.name} (${Object.keys(data).join(", ")})`);
  res.json({ success: true, sponsor: s });
}));

router.delete("/sponsors/:id", handle(async (req, res) => {
  const s = await prisma.siteSponsor.delete({ where: { id: req.params.id } });
  await log(req, "SITE_SPONSOR_DELETE", "SiteSponsor", s.id, `Sponsor silindi: ${s.name}`);
  res.json({ success: true });
}));

// ── Başvurular ───────────────────────────────────────────────────────────
router.get("/applications", handle(async (req, res) => {
  const type = site.APP_TYPES.includes(req.query.type) ? req.query.type : undefined;
  const status = site.APP_STATUSES.includes(req.query.status) ? req.query.status : undefined;
  const list = await prisma.siteApplication.findMany({ where: { ...(type ? { type } : {}), ...(status ? { status } : {}) }, orderBy: { createdAt: "desc" }, take: 500 });
  res.json({ success: true, applications: list.map(site.adminApplication) });
}));

router.patch("/applications/:id", handle(async (req, res) => {
  const data = {};
  if (req.body?.status !== undefined) {
    if (!site.APP_STATUSES.includes(req.body.status)) return res.status(400).json({ success: false, message: "Geçersiz durum" });
    data.status = req.body.status; data.reviewedBy = req.user.id; data.reviewedAt = new Date();
  }
  if (req.body?.note !== undefined) data.note = site.text(req.body.note, 1000) || null;
  if (!Object.keys(data).length) return res.status(400).json({ success: false, message: "Değişiklik yok" });
  const before = await prisma.siteApplication.findUnique({ where: { id: req.params.id }, select: { status: true } });
  if (!before) return res.status(404).json({ success: false, message: "Başvuru bulunamadı" });
  const a = await prisma.siteApplication.update({ where: { id: req.params.id }, data });
  await log(req, "SITE_APPLICATION_UPDATE", "SiteApplication", a.id, `${a.type} başvurusu: ${a.title} (${Object.keys(data).join(", ")}${data.status ? ` → ${data.status}` : ""})`);
  // 2026-12-29 — durum değişti ve "e-posta gönder" seçiliyse başvurana bildirim
  let notified = false;
  if (req.body?.notify && data.status && data.status !== before.status) notified = await require("../lib/siteNotify").appStatus(a).catch(() => false);
  if (notified) await log(req, "SITE_APPLICATION_NOTIFY", "SiteApplication", a.id, `Başvurana durum e-postası gönderildi (${a.status})`);
  res.json({ success: true, application: site.adminApplication(a), notified });
}));

router.delete("/applications/:id", handle(async (req, res) => {
  const a = await prisma.siteApplication.delete({ where: { id: req.params.id } });
  await log(req, "SITE_APPLICATION_DELETE", "SiteApplication", a.id, `${a.type} başvurusu silindi: ${a.title}`);
  res.json({ success: true });
}));

// ── İçerik ───────────────────────────────────────────────────────────────
router.get("/content", handle(async (req, res) => {
  const [content, tournaments] = await Promise.all([
    site.getContent(),
    prisma.tournament.findMany({ select: { id: true, name: true, status: true, startDate: true }, orderBy: { startDate: "desc" }, take: 100 }),
  ]);
  res.json({ success: true, content, tournaments, tiers: site.SPONSOR_TIERS, socials: site.SOCIALS });
}));

router.put("/content", pa.requireRecentAuthForContent, handle(async (req, res) => {
  const content = await site.saveContent(req.body || {}, req.user.id);
  await log(req, "SITE_CONTENT_UPDATE", "SiteSetting", "content", `Site içerikleri güncellendi (${Object.keys(req.body || {}).join(", ")})`);
  res.json({ success: true, content });
}));

// ── Haberler (2026-12-27) ────────────────────────────────────────────────
const cleanNews = (b, partial) => {
  const d = {};
  if (!partial || b.title !== undefined) { d.title = site.str(b.title, 140); if (!d.title) throw new site.SiteError(400, "Başlık gerekli"); }
  if (!partial || b.body !== undefined) { d.body = site.text(b.body, 20000); if (!d.body) throw new site.SiteError(400, "Haber metni gerekli"); }
  if (b.summary !== undefined) d.summary = site.text(b.summary, 300) || null;
  if (b.coverUrl !== undefined) d.coverUrl = site.img(b.coverUrl);
  if (b.status !== undefined) d.status = b.status === "PUBLISHED" ? "PUBLISHED" : "DRAFT";
  if (b.publishedAt !== undefined) { const t = b.publishedAt ? new Date(b.publishedAt) : null; d.publishedAt = t && !isNaN(t) ? t : null; }
  return d;
};
router.get("/news", handle(async (req, res) => {
  res.json({ success: true, news: await prisma.siteNews.findMany({ orderBy: [{ createdAt: "desc" }], take: 300 }) });
}));
router.post("/news", handle(async (req, res) => {
  const d = cleanNews(req.body || {}, false);
  if (d.status === "PUBLISHED" && !d.publishedAt) d.publishedAt = new Date();
  const n = await prisma.siteNews.create({ data: { ...d, slug: await site.uniqueSlug("siteNews", d.title), authorId: req.user.id } });
  await log(req, "SITE_NEWS_CREATE", "SiteNews", n.id, `Haber eklendi: ${n.title} (${n.status})`);
  res.status(201).json({ success: true, news: n });
}));
router.patch("/news/:id", handle(async (req, res) => {
  const cur = await prisma.siteNews.findUnique({ where: { id: req.params.id } });
  if (!cur) return res.status(404).json({ success: false, message: "Haber bulunamadı" });
  const d = cleanNews(req.body || {}, true);
  if (d.status === "PUBLISHED" && !cur.publishedAt && !d.publishedAt) d.publishedAt = new Date();
  const n = await prisma.siteNews.update({ where: { id: cur.id }, data: d });
  await log(req, "SITE_NEWS_UPDATE", "SiteNews", n.id, `Haber güncellendi: ${n.title} (${n.status})`);
  res.json({ success: true, news: n });
}));
router.delete("/news/:id", handle(async (req, res) => {
  const n = await prisma.siteNews.delete({ where: { id: req.params.id } });
  await log(req, "SITE_NEWS_DELETE", "SiteNews", n.id, `Haber silindi: ${n.title}`);
  res.json({ success: true });
}));

// ── Galeri ve tanıtım videosu ────────────────────────────────────────────
const VIDEO_RE = /^\/uploads\/videos\/[A-Za-z0-9_.-]+\.(mp4|webm)$/i;
router.get("/gallery", handle(async (req, res) => {
  res.json({ success: true, items: await prisma.siteGalleryItem.findMany({ orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }] }) });
}));
router.post("/gallery", handle(async (req, res) => {
  const b = req.body || {};
  const kind = b.kind === "VIDEO" ? "VIDEO" : "IMAGE";
  const url = kind === "VIDEO" ? (VIDEO_RE.test(String(b.url || "")) ? b.url : null) : site.img(b.url);
  if (!url) throw new site.SiteError(400, kind === "VIDEO" ? "Önce videoyu yükleyin" : "Önce görseli yükleyin");
  const tournamentId = site.str(b.tournamentId, 64) || null;
  const it = await prisma.siteGalleryItem.create({ data: { kind, url, caption: site.str(b.caption, 160) || null, tournamentId, sortOrder: Number.isInteger(b.sortOrder) ? b.sortOrder : 0 } });
  await log(req, "SITE_GALLERY_CREATE", "SiteGalleryItem", it.id, `Galeriye ${kind === "VIDEO" ? "video" : "görsel"} eklendi`);
  res.status(201).json({ success: true, item: it });
}));
router.patch("/gallery/:id", handle(async (req, res) => {
  const b = req.body || {}; const d = {};
  if (b.caption !== undefined) d.caption = site.str(b.caption, 160) || null;
  if (b.tournamentId !== undefined) d.tournamentId = site.str(b.tournamentId, 64) || null;
  if (Number.isInteger(b.sortOrder)) d.sortOrder = b.sortOrder;
  const it = await prisma.siteGalleryItem.update({ where: { id: req.params.id }, data: d });
  res.json({ success: true, item: it });
}));
router.delete("/gallery/:id", handle(async (req, res) => {
  const it = await prisma.siteGalleryItem.delete({ where: { id: req.params.id } });
  await log(req, "SITE_GALLERY_DELETE", "SiteGalleryItem", it.id, "Galeriden öğe silindi");
  res.json({ success: true });
}));

// Video yükleme (MP4/WEBM, en çok 60 MB) — uploads/videos (herkese açık static)
const multer = require("multer");
const path = require("path");
const fs = require("fs");
const VIDEO_DIR = path.join(__dirname, "../uploads/videos");
if (!fs.existsSync(VIDEO_DIR)) fs.mkdirSync(VIDEO_DIR, { recursive: true });
const videoUpload = multer({
  storage: multer.diskStorage({ destination: (r, f, cb) => cb(null, VIDEO_DIR), filename: (r, f, cb) => cb(null, `vid_${Date.now()}_${Math.random().toString(36).slice(2)}${path.extname(f.originalname).toLowerCase()}`) }),
  limits: { fileSize: 60 * 1024 * 1024 },
  fileFilter: (r, f, cb) => ([".mp4", ".webm"].includes(path.extname(f.originalname).toLowerCase()) ? cb(null, true) : cb(new Error("Yalnız MP4 ya da WEBM video yüklenebilir"))),
});
function videoMagicOk(file) {
  const fd = fs.openSync(file, "r"); const buf = Buffer.alloc(12); fs.readSync(fd, buf, 0, 12, 0); fs.closeSync(fd);
  return buf.slice(4, 8).toString("latin1") === "ftyp" || buf.slice(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]));
}
router.post("/upload-video", (req, res, next) => videoUpload.single("video")(req, res, (err) => (err ? res.status(400).json({ success: false, message: err.code === "LIMIT_FILE_SIZE" ? "Video en çok 60 MB olabilir" : err.message }) : next())), handle(async (req, res) => {
  if (!req.file) return res.status(400).json({ success: false, message: "Dosya seçilmedi" });
  if (!videoMagicOk(req.file.path)) { fs.unlink(req.file.path, () => {}); return res.status(400).json({ success: false, message: "Dosya geçerli bir MP4/WEBM videosu değil" }); }
  await log(req, "SITE_VIDEO_UPLOAD", "SiteGalleryItem", req.file.filename, `Video yüklendi (${Math.round(req.file.size / 1024 / 1024)} MB)`);
  res.json({ success: true, url: `/uploads/videos/${req.file.filename}` });
}));

// ── E-posta durumu, bülten aboneleri ve gönderim ─────────────────────────
const mailer = require("../lib/mailer");
router.get("/mail-status", handle(async (req, res) => {
  res.json({ success: true, mail: await mailer.verify() });
}));
router.get("/subscribers", handle(async (req, res) => {
  const [counts, list, sent] = await Promise.all([
    prisma.siteSubscriber.groupBy({ by: ["status"], _count: true }),
    prisma.siteSubscriber.findMany({ where: { status: "CONFIRMED" }, select: { id: true, email: true, confirmedAt: true }, orderBy: { confirmedAt: "desc" }, take: 500 }),
    prisma.siteNewsletter.findMany({ orderBy: { createdAt: "desc" }, take: 30 }),
  ]);
  res.json({ success: true, counts: Object.fromEntries(counts.map((c) => [c.status, c._count])), subscribers: list, sent, mailConfigured: mailer.isConfigured() });
}));
let sending = false;
router.post("/newsletter/send", handle(async (req, res) => {
  if (!mailer.isConfigured()) return res.status(503).json({ success: false, message: "E-posta servisi kurulu değil (.env SMTP ayarları)" });
  if (sending) return res.status(409).json({ success: false, message: "Bir bülten zaten gönderiliyor" });
  const subject = site.str(req.body?.subject, 140); const body = site.text(req.body?.body, 8000);
  if (!subject || !body) return res.status(400).json({ success: false, message: "Konu ve metin gerekli" });
  const subs = await prisma.siteSubscriber.findMany({ where: { status: "CONFIRMED" }, select: { id: true, email: true } });
  if (!subs.length) return res.status(400).json({ success: false, message: "Onaylı abone yok" });
  const nl = await prisma.siteNewsletter.create({ data: { subject, body, createdBy: req.user.id } });
  await log(req, "SITE_NEWSLETTER_SEND", "SiteNewsletter", nl.id, `Bülten gönderimi başladı: ${subject} (${subs.length} abone)`);
  res.status(202).json({ success: true, id: nl.id, total: subs.length });
  sending = true;
  (async () => {
    let ok = 0; let fail = 0;
    for (const s of subs) {
      // Her alıcıya kendine özel abonelikten çıkma bağlantısı (yeni anahtar; eskisi geçersizleşir)
      const tok = require("crypto").randomBytes(24).toString("base64url");
      try {
        await prisma.siteSubscriber.update({ where: { id: s.id }, data: { unsubTokenHash: require("crypto").createHash("sha256").update(tok).digest("hex") } });
        const unsubUrl = `${mailer.siteUrl()}/bulten?ayril=${tok}`;
        await mailer.send(require("../lib/memberMails").newsletter(s.email, subject, body, unsubUrl));
        ok++;
      } catch { fail++; }
      await new Promise((r) => setTimeout(r, 250));
    }
    await prisma.siteNewsletter.update({ where: { id: nl.id }, data: { sentCount: ok, failCount: fail } }).catch(() => {});
    logger.info(`Bülten gönderildi: ${ok} başarılı, ${fail} başarısız`);
  })().finally(() => { sending = false; });
}));

// ═══ Profesyonel panel ekleri (2026-12-27): genel bakış, arama, toplu işlem, dışa aktarma, kayıtlar ═══
const DAY = 864e5;

// Genel bakış: bekleyen işler, sayılar, son hareketler
router.get("/dashboard", handle(async (req, res) => {
  const since7 = new Date(Date.now() - 7 * DAY);
  const [pendingTeams, approvedTeams, verifiedTeams, players, newSponsor, newTournament, members, members7, subsConfirmed, subsPending, newsPublished, newsDraft, gallery, sponsors, content] = await Promise.all([
    prisma.siteTeam.count({ where: { status: "PENDING" } }),
    prisma.siteTeam.count({ where: { status: "APPROVED" } }),
    prisma.siteTeam.count({ where: { status: "APPROVED", verified: true } }),
    prisma.sitePlayer.count({ where: { team: { status: "APPROVED" } } }),
    prisma.siteApplication.count({ where: { type: "SPONSOR", status: "NEW" } }),
    prisma.siteApplication.count({ where: { type: "TOURNAMENT", status: "NEW" } }),
    prisma.siteMember.count(),
    prisma.siteMember.count({ where: { createdAt: { gte: since7 } } }),
    prisma.siteSubscriber.count({ where: { status: "CONFIRMED" } }),
    prisma.siteSubscriber.count({ where: { status: "PENDING" } }),
    prisma.siteNews.count({ where: { status: "PUBLISHED" } }),
    prisma.siteNews.count({ where: { status: "DRAFT" } }),
    prisma.siteGalleryItem.count(),
    prisma.siteSponsor.count({ where: { isActive: true } }),
    site.getContent(),
  ]);
  const [recentTeams, recentApps, recentMembers, logs] = await Promise.all([
    prisma.siteTeam.findMany({ orderBy: { createdAt: "desc" }, take: 6, select: { id: true, name: true, tag: true, logoUrl: true, status: true, source: true, createdAt: true } }),
    prisma.siteApplication.findMany({ orderBy: { createdAt: "desc" }, take: 6, select: { id: true, type: true, title: true, contactName: true, status: true, createdAt: true } }),
    prisma.siteMember.findMany({ orderBy: { createdAt: "desc" }, take: 6, select: { id: true, displayName: true, email: true, createdAt: true } }),
    prisma.adminLog.findMany({ where: { action: { startsWith: "SITE_" } }, orderBy: { createdAt: "desc" }, take: 12, select: { id: true, action: true, detail: true, createdAt: true, admin: { select: { username: true } } } }),
  ]);
  // Ana sayfada boş kalan / eksik ayarlar (yapılacaklar listesi)
  const todo = [];
  if (!content.tournamentIds?.length) todo.push({ key: "tournaments", text: "Sitede gösterilecek turnuva seçilmedi", tab: "content", section: "home" });
  if (!content.companyName) todo.push({ key: "company", text: "Şirket unvanı girilmedi (yasal sayfalarda taslak uyarısı görünüyor)", tab: "content", section: "company" });
  if (!content.contactEmail) todo.push({ key: "email", text: "İletişim e-postası girilmedi", tab: "content", section: "company" });
  if (!require("../lib/mailer").isConfigured()) todo.push({ key: "mail", text: "E-posta servisi kurulu değil (şifre sıfırlama ve bülten kapalı)", tab: "newsletter" });
  if (!sponsors) todo.push({ key: "sponsors", text: "Sitede gösterilen sponsor yok", tab: "sponsors" });
  if (!newsPublished) todo.push({ key: "news", text: "Yayında haber yok", tab: "news" });
  // Geçici "ÖRNEK" bilgiler gerçekleriyle değiştirilene kadar uyarı ver
  const ornekAlan = [["companyName", "şirket unvanı"], ["contactAddress", "adres"], ["contactEmail", "e-posta"], ["contactPhone", "telefon"], ["companyTaxOffice", "vergi dairesi"], ["companyTaxNo", "vergi no"], ["mersisNo", "MERSİS"]]
    .filter(([k]) => { const v = String(content[k] || ""); return /ÖRNEK|\.example$|^0850 000|^1111111111$|^0{16}$/i.test(v); }).map(([, l]) => l);
  if (ornekAlan.length) todo.unshift({ key: "ornek", text: `Örnek (geçici) bilgiler var: ${ornekAlan.join(", ")}. Gerçekleriyle değiştirin`, tab: "content", section: "company", danger: true });
  const ornekSponsor = await prisma.siteSponsor.count({ where: { name: { startsWith: "ÖRNEK" } } });
  const [ornekTakim, ornekHaber, ornekGaleri, ornekBasvuru] = await Promise.all([
    prisma.siteTeam.count({ where: { name: { startsWith: "ÖRNEK" } } }),
    prisma.siteNews.count({ where: { title: { startsWith: "ÖRNEK" } } }),
    prisma.siteGalleryItem.count({ where: { caption: { startsWith: "ÖRNEK" } } }),
    prisma.siteApplication.count({ where: { title: { startsWith: "ÖRNEK" } } }),
  ]);
  const ornekDiger = [
    ornekTakim && `${ornekTakim} takım`, ornekHaber && `${ornekHaber} haber`, ornekGaleri && `${ornekGaleri} galeri görseli`, ornekBasvuru && `${ornekBasvuru} başvuru`,
    (content.audienceStats || []).some((s) => /ÖRNEK/i.test(s.note || "")) && "kitle rakamları",
    Object.values(content.socials || {}).some((v) => /example\.com/i.test(v)) && "sosyal medya bağlantıları",
    /ÖRNEK/i.test(content.announcement || "") && "duyuru şeridi",
  ].filter(Boolean);
  if (ornekDiger.length) todo.unshift({ key: "ornekKayit", text: `Örnek içerik var: ${ornekDiger.join(", ")}. Gerçekleriyle değiştirin ya da silin`, tab: "overview", danger: true });
  if (ornekSponsor) todo.unshift({ key: "ornekSponsor", text: `${ornekSponsor} örnek sponsor sitede görünüyor. Gerçek sponsorlarla değiştirin ya da silin`, tab: "sponsors", danger: true });
  if (content.maintenanceMode) todo.unshift({ key: "maint", text: "Bakım modu açık: site ziyaretçilere kapalı", tab: "content", section: "maintenance", danger: true });
  res.json({
    success: true,
    counts: { pendingTeams, approvedTeams, verifiedTeams, players, newSponsor, newTournament, members, members7, subsConfirmed, subsPending, newsPublished, newsDraft, gallery, sponsors },
    recent: { teams: recentTeams, applications: recentApps, members: recentMembers }, logs, todo,
    maintenance: !!content.maintenanceMode,
  });
}));

// Her yerden arama: takım, oyuncu, üye, başvuru, haber, sponsor
router.get("/search", handle(async (req, res) => {
  const q = site.str(req.query.q, 60);
  if (q.length < 2) return res.json({ success: true, results: [] });
  const ql = q.toLowerCase();
  const [teams, players, members, apps, news, sponsors] = await Promise.all([
    prisma.siteTeam.findMany({ where: { OR: [{ name: { contains: q } }, { tag: { contains: q.toUpperCase() } }, { captainName: { contains: q } }, { captainEmail: { contains: ql } }, { captainPhone: { contains: q } }] }, take: 6, select: { id: true, name: true, tag: true, status: true } }),
    prisma.sitePlayer.findMany({ where: { OR: [{ nickname: { contains: q } }, { pubgId: { contains: q } }] }, take: 6, select: { id: true, nickname: true, team: { select: { id: true, name: true, status: true } } } }),
    prisma.siteMember.findMany({ where: { OR: [{ email: { contains: ql } }, { displayName: { contains: q } }, { phone: { contains: q } }] }, take: 6, select: { id: true, displayName: true, email: true } }),
    prisma.siteApplication.findMany({ where: { OR: [{ title: { contains: q } }, { contactName: { contains: q } }, { contactEmail: { contains: ql } }] }, take: 6, select: { id: true, type: true, title: true, status: true } }),
    prisma.siteNews.findMany({ where: { title: { contains: q } }, take: 4, select: { id: true, title: true, status: true } }),
    prisma.siteSponsor.findMany({ where: { name: { contains: q } }, take: 4, select: { id: true, name: true } }),
  ]);
  const results = [
    ...teams.map((t) => ({ kind: "team", id: t.id, title: `${t.name}${t.tag ? ` (${t.tag})` : ""}`, sub: "Takım", status: t.status, tab: "teams" })),
    ...players.map((p) => ({ kind: "player", id: p.team.id, title: p.nickname, sub: `Oyuncu · ${p.team.name}`, status: p.team.status, tab: "teams" })),
    ...members.map((m) => ({ kind: "member", id: m.id, title: m.displayName, sub: `Üye · ${m.email}`, tab: "members" })),
    ...apps.map((a) => ({ kind: "application", id: a.id, title: a.title, sub: a.type === "SPONSOR" ? "Sponsor başvurusu" : "Turnuva başvurusu", status: a.status, tab: a.type === "SPONSOR" ? "sponsorApps" : "tournamentApps" })),
    ...news.map((n) => ({ kind: "news", id: n.id, title: n.title, sub: n.status === "PUBLISHED" ? "Haber · yayında" : "Haber · taslak", tab: "news" })),
    ...sponsors.map((s) => ({ kind: "sponsor", id: s.id, title: s.name, sub: "Sponsor", tab: "sponsors" })),
  ];
  res.json({ success: true, results });
}));

// İşlem kayıtları (yalnız site işlemleri)
router.get("/logs", handle(async (req, res) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const q = site.str(req.query.q, 60);
  const where = { action: { startsWith: "SITE_" }, ...(q ? { OR: [{ detail: { contains: q } }, { action: { contains: q.toUpperCase() } }] } : {}) };
  const [total, logs] = await Promise.all([
    prisma.adminLog.count({ where }),
    prisma.adminLog.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * 50, take: 50, select: { id: true, action: true, entity: true, entityId: true, detail: true, ip: true, createdAt: true, admin: { select: { username: true } } } }),
  ]);
  res.json({ success: true, total, page, pages: Math.max(1, Math.ceil(total / 50)), logs });
}));

// ── Sunucu durumu (2026-12-28) ───────────────────────────────────────────
// Okuma: şirket sahibi + yönetici. Kayıt okuma ve yeniden başlatma yalnız şirket sahibi.
const serverStatus = require("../lib/serverStatus");
const ownerOnly = requireAnyRole(["SUPER_ADMIN"]);
router.get("/server", handle(async (req, res) => {
  const status = await serverStatus.collect({ io: req.app.get("io") });
  res.json({ success: true, canManage: req.user.role === "SUPER_ADMIN", ...status });
}));
router.get("/server/logs", ownerOnly, handle(async (req, res) => {
  const app = String(req.query.app || "");
  if (!serverStatus.APPS[app]) return res.status(400).json({ success: false, message: "Geçersiz uygulama" });
  const text = await serverStatus.tailLog(app, req.query.kind === "error" ? "error" : "out");
  if (text == null) return res.status(404).json({ success: false, message: "Bu uygulama sunucuda bulunamadı" });
  res.json({ success: true, text });
}));
router.post("/server/restart", ownerOnly, handle(async (req, res) => {
  const app = String(req.body?.app || "");
  if (!serverStatus.APPS[app]) return res.status(400).json({ success: false, message: "Geçersiz uygulama" });
  if (!serverStatus.IS_LINUX) return res.status(400).json({ success: false, message: "Yeniden başlatma yalnız canlı sunucuda çalışır" });
  await log(req, "SITE_SERVER_RESTART", "Server", app, `${serverStatus.APPS[app]} yeniden başlatıldı`);
  serverStatus.restart(app);
  res.json({ success: true, message: `${serverStatus.APPS[app]} yeniden başlatılıyor` });
}));

// ── PCOB (2026-12-31) ────────────────────────────────────────────────────
// Durum ve veri: şirket sahibi + yönetici. Bağlantı ayarı ve maç kayıtlarını indirme yalnız şirket sahibi.
const pcob = require("../lib/pcob");
router.get("/pcob", handle(async (req, res) => {
  res.json({ success: true, canManage: req.user.role === "SUPER_ADMIN", hasKey: await pcob.hasKey(), endpoints: pcob.ENDPOINTS, ...pcob.status() });
}));
router.get("/pcob/raw/:ep", handle(async (req, res) => {
  const data = pcob.raw(String(req.params.ep));
  if (data === undefined) return res.status(400).json({ success: false, message: "Geçersiz veri adı" });
  res.json({ success: true, data });
}));
const cleanPcobInput = (b) => {
  const url = pcob.cleanUrl(site.str(b?.url, 200));
  if (url && !pcob.validUrl(url)) return { error: "Köprü adresi https://....trycloudflare.com biçiminde olmalı" };
  const key = b?.key === undefined || b?.key === null ? undefined : site.str(b.key, 128);
  if (key && !/^[A-Za-z0-9_-]{16,128}$/.test(key)) return { error: "Köprü anahtarı geçersiz (köprü penceresinde yazan anahtarı kopyalayın)" };
  return { url, key };
};
router.post("/pcob/test", ownerOnly, handle(async (req, res) => {
  const v = cleanPcobInput(req.body);
  if (v.error) return res.status(400).json({ success: false, message: v.error });
  if (!v.url) return res.status(400).json({ success: false, message: "Köprü adresini girin" });
  let key = v.key;
  if (!key) { key = (await pcob.hasKey()) ? undefined : ""; }
  if (key === "") return res.status(400).json({ success: false, message: "Köprü anahtarını girin" });
  const r = key ? await pcob.test(v.url, key) : await pcob.testSaved(v.url);
  res.json({ success: true, ...r });
}));
router.put("/pcob/config", ownerOnly, pa.requireRecentAuth, handle(async (req, res) => {
  const v = cleanPcobInput(req.body);
  if (v.error) return res.status(400).json({ success: false, message: v.error });
  await pcob.saveConfig({ url: v.url, key: req.body?.clear ? "" : v.key }, req.user.id);
  await log(req, "SITE_PCOB_CONFIG", "Pcob", "-", v.url ? `PCOB köprü ayarı güncellendi (${v.url.replace(/^https?:\/\//, "").slice(0, 60)})` : "PCOB bağlantısı kapatıldı");
  res.json({ success: true, ...pcob.status() });
}));
router.get("/pcob/captures", ownerOnly, handle(async (req, res) => { res.json({ success: true, captures: pcob.listCaptures() }); }));
router.get("/pcob/captures/:name", ownerOnly, handle(async (req, res) => {
  const p = pcob.capturePath(req.params.name);
  if (!p) return res.status(404).json({ success: false, message: "Kayıt bulunamadı" });
  await log(req, "SITE_PCOB_CAPTURE_DOWNLOAD", "Pcob", "-", `PCOB maç kaydı indirildi: ${req.params.name}`);
  res.download(p, req.params.name);
}));
// Takım logo paketi (TeamLogoAndColor.ini + logolar) — ZIP
// Yayın ekranları (OBS): bağlantı anahtarı ve takım eşleşmesi
router.get("/pcob/yayin", handle(async (req, res) => {
  const y = require("../lib/pcobYayin");
  res.json({ success: true, token: await y.getToken(), ...(await y.teamsInfo()) });
}));
router.post("/pcob/yayin/yenile", ownerOnly, pa.requireRecentAuth, handle(async (req, res) => {
  const token = await require("../lib/pcobYayin").rotateToken(req.user.id);
  await log(req, "SITE_PCOB_OVERLAY_ROTATE", "Pcob", "-", "Yayın ekranı bağlantıları yenilendi (eski bağlantılar artık açılmaz)");
  res.json({ success: true, token });
}));
router.post("/pcob/logo-package", handle(async (req, res) => {
  const pcobLogo = require("../lib/pcobLogo");
  const list = (Array.isArray(req.body?.teams) ? req.body.teams : []).slice(0, pcobLogo.MAX_TEAMS + 1);
  const ids = list.map((x) => site.str(x?.id, 64)).filter(Boolean);
  const rows = await prisma.siteTeam.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, tag: true, logoUrl: true } });
  const byId = new Map(rows.map((r) => [r.id, r]));
  const hex = (v) => (/^#[0-9a-f]{6}$/i.test(String(v || "")) ? v : "");
  const teams = list.filter((x) => byId.has(x?.id)).map((x) => {
    const r = byId.get(x.id);
    return { no: Number(x.no), name: x.useTag && r.tag ? r.tag : r.name, logoUrl: r.logoUrl, color: hex(x.color), playerColor: hex(x.playerColor) };
  });
  try {
    const out = await pcobLogo.buildPackage({ teams, logoDir: site.str(req.body?.logoDir, 120), killFeed: !!req.body?.killFeed });
    await log(req, "SITE_PCOB_LOGO_PACKAGE", "Pcob", "-", `PCOB logo paketi oluşturuldu (${teams.length} takım)`);
    // Yayın ekranları PCOB takım numarasını bu sıraya göre 4STAR takımının adı ve logosuyla gösterir
    await require("../lib/pcobYayin").saveTeams(list.filter((x) => byId.has(x?.id)).map((x) => { const r = byId.get(x.id); return { no: Number(x.no), name: r.name, tag: r.tag, logoUrl: r.logoUrl }; }), req.user.id);
    res.setHeader("Content-Type", "application/zip");
    res.setHeader("Content-Disposition", 'attachment; filename="4STAR-PCOB-logo-paketi.zip"');
    res.setHeader("X-Logo-Eksik", encodeURIComponent(out.missing.join("|")).slice(0, 2000));
    res.send(out.buffer);
  } catch (e) {
    if (e.status) return res.status(e.status).json({ success: false, message: e.message });
    throw e;
  }
}));

// Toplu işlemler
router.post("/teams/bulk", pa.requireRecentAuthForBulkDelete, handle(async (req, res) => {
  const ids = (Array.isArray(req.body?.ids) ? req.body.ids : []).map((x) => site.str(x, 64)).filter(Boolean).slice(0, 200);
  const action = req.body?.action;
  if (!ids.length) return res.status(400).json({ success: false, message: "Takım seçilmedi" });
  if (action === "DELETE") {
    const r = await prisma.siteTeam.deleteMany({ where: { id: { in: ids } } });
    await log(req, "SITE_TEAM_BULK_DELETE", "SiteTeam", ids.join(",").slice(0, 190), `${r.count} takım toplu silindi`);
    return res.json({ success: true, count: r.count });
  }
  if (action === "VERIFY" || action === "UNVERIFY") {
    const on = action === "VERIFY";
    // Mavi tik yalnız yayındaki takıma verilir
    const r = await prisma.siteTeam.updateMany({ where: { id: { in: ids }, ...(on ? { status: "APPROVED" } : {}) }, data: { verified: on, verifiedAt: on ? new Date() : null } });
    await log(req, "SITE_TEAM_BULK_VERIFY", "SiteTeam", ids.join(",").slice(0, 190), `${r.count} takıma mavi tik ${on ? "verildi" : "kaldırıldı"}`);
    return res.json({ success: true, count: r.count });
  }
  if (!site.TEAM_STATUSES.includes(action)) return res.status(400).json({ success: false, message: "Geçersiz işlem" });
  const r = await prisma.siteTeam.updateMany({ where: { id: { in: ids } }, data: { status: action, reviewedAt: new Date(), reviewedBy: req.user.id, ...(action !== "APPROVED" ? { verified: false, verifiedAt: null } : {}) } });
  await log(req, "SITE_TEAM_BULK_STATUS", "SiteTeam", ids.join(",").slice(0, 190), `${r.count} takım toplu güncellendi → ${action}`);
  if (req.body?.notify) for (const id of ids) await notifyTeam(id).catch(() => {});
  res.json({ success: true, count: r.count });
}));
router.post("/applications/bulk", pa.requireRecentAuthForBulkDelete, handle(async (req, res) => {
  const ids = (Array.isArray(req.body?.ids) ? req.body.ids : []).map((x) => site.str(x, 64)).filter(Boolean).slice(0, 200);
  const action = req.body?.action;
  if (!ids.length) return res.status(400).json({ success: false, message: "Başvuru seçilmedi" });
  if (action === "DELETE") {
    const r = await prisma.siteApplication.deleteMany({ where: { id: { in: ids } } });
    await log(req, "SITE_APPLICATION_BULK_DELETE", "SiteApplication", ids.join(",").slice(0, 190), `${r.count} başvuru toplu silindi`);
    return res.json({ success: true, count: r.count });
  }
  if (!site.APP_STATUSES.includes(action)) return res.status(400).json({ success: false, message: "Geçersiz işlem" });
  const changed = await prisma.siteApplication.findMany({ where: { id: { in: ids }, status: { not: action } }, select: { id: true } });
  const r = await prisma.siteApplication.updateMany({ where: { id: { in: ids } }, data: { status: action, reviewedBy: req.user.id, reviewedAt: new Date() } });
  await log(req, "SITE_APPLICATION_BULK_STATUS", "SiteApplication", ids.join(",").slice(0, 190), `${r.count} başvuru toplu güncellendi → ${action}`);
  let notified = 0;
  if (req.body?.notify) for (const a of await prisma.siteApplication.findMany({ where: { id: { in: changed.map((x) => x.id) } } })) if (await require("../lib/siteNotify").appStatus(a).catch(() => false)) notified++;
  res.json({ success: true, count: r.count, notified });
}));

// Takım sahibine sonuç e-postası (yalnız onay/ret; e-posta servisi kuruluysa)
async function notifyTeam(id) {
  const mailer = require("../lib/mailer");
  if (!mailer.isConfigured()) return false;
  const t = await prisma.siteTeam.findUnique({ where: { id }, include: { owner: { select: { email: true, displayName: true } } } });
  const to = t?.owner?.email || t?.captainEmail;
  if (!t || !to || !["APPROVED", "REJECTED"].includes(t.status)) return false;
  const ok = t.status === "APPROVED";
  await mailer.send(require("../lib/memberMails").teamDecision(to, t.owner?.displayName || t.captainName || "", t.name, ok, ok ? `${mailer.siteUrl()}/takimlar/${t.slug}` : `${mailer.siteUrl()}/hesabim`));
  return true;
}
router.post("/teams/:id/notify", handle(async (req, res) => {
  const sent = await notifyTeam(req.params.id);
  if (!sent) return res.status(400).json({ success: false, message: "E-posta gönderilemedi: e-posta servisi kurulu değil, takımın e-postası yok ya da durum onay/ret değil" });
  await log(req, "SITE_TEAM_NOTIFY", "SiteTeam", req.params.id, "Takıma sonuç e-postası gönderildi");
  res.json({ success: true });
}));

// Üye ayrıntısı, oturum kapatma, silme
router.get("/members/:id", handle(async (req, res) => {
  const m = await prisma.siteMember.findUnique({
    where: { id: req.params.id },
    select: { id: true, email: true, displayName: true, phone: true, pubgId: true, discord: true, status: true, createdAt: true, lastLoginAt: true, consentAt: true, consentVersion: true,
      teams: { select: { id: true, name: true, tag: true, status: true, createdAt: true } }, _count: { select: { sessions: true } } },
  });
  if (!m) return res.status(404).json({ success: false, message: "Üye bulunamadı" });
  const { _count, ...rest } = m;
  res.json({ success: true, member: { ...rest, sessionCount: _count.sessions } });
}));
router.post("/members/:id/logout-all", handle(async (req, res) => {
  const r = await prisma.siteMemberSession.deleteMany({ where: { memberId: req.params.id } });
  await log(req, "SITE_MEMBER_LOGOUT_ALL", "SiteMember", req.params.id, `Üyenin tüm oturumları kapatıldı (${r.count})`);
  res.json({ success: true, count: r.count });
}));
router.delete("/members/:id", pa.requireRecentAuth, handle(async (req, res) => {
  const m = await prisma.siteMember.findUnique({ where: { id: req.params.id }, select: { id: true, email: true } });
  if (!m) return res.status(404).json({ success: false, message: "Üye bulunamadı" });
  await prisma.$transaction(async (tx) => {
    await tx.siteTeam.deleteMany({ where: { ownerId: m.id, status: { in: ["PENDING", "REJECTED"] } } });
    await tx.siteTeam.updateMany({ where: { ownerId: m.id }, data: { ownerId: null } });
    await tx.siteMemberReset.deleteMany({ where: { memberId: m.id } });
    await tx.siteMember.delete({ where: { id: m.id } });
  });
  await log(req, "SITE_MEMBER_DELETE", "SiteMember", m.id, `Site üyesi silindi: ${m.email}`);
  res.json({ success: true });
}));

// CSV dışa aktarma (Excel'de Türkçe karakter için BOM'lu, ; ayraçlı)
const csvCell = (v) => { let s = v == null ? "" : v instanceof Date ? v.toISOString().replace("T", " ").slice(0, 16) : String(v); if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const toCsv = (head, rows) => "\uFEFF" + [head, ...rows].map((r) => r.map(csvCell).join(";")).join("\r\n");
router.get("/export/:kind", handle(async (req, res) => {
  const kind = req.params.kind;
  let name; let csv;
  if (kind === "teams") {
    const teams = await prisma.siteTeam.findMany({ include: { players: true, owner: { select: { email: true } } }, orderBy: { createdAt: "desc" } });
    name = "takimlar";
    csv = toCsv(["Takım", "Kısaltma", "Şehir", "Durum", "Resmi (mavi tik)", "Kaynak", "Kaptan", "Telefon", "E-posta", "Discord", "Hesap", "Oyuncular (ad / PUBG ID)", "Kayıt"],
      teams.map((t) => [t.name, t.tag, t.city, t.status, t.verified ? "Evet" : "Hayır", t.source, t.captainName, t.captainPhone, t.captainEmail, t.captainDiscord, t.owner?.email, t.players.map((p) => `${p.nickname}${p.pubgId ? ` / ${p.pubgId}` : ""}${p.isSubstitute ? " (yedek)" : ""}`).join(", "), t.createdAt]));
  } else if (kind === "members") {
    const ms = await prisma.siteMember.findMany({ orderBy: { createdAt: "desc" }, select: { displayName: true, email: true, phone: true, pubgId: true, discord: true, status: true, createdAt: true, lastLoginAt: true } });
    name = "uyeler";
    csv = toCsv(["Ad", "E-posta", "Telefon", "PUBG ID", "Discord", "Durum", "Kayıt", "Son giriş"], ms.map((m) => [m.displayName, m.email, m.phone, m.pubgId, m.discord, m.status, m.createdAt, m.lastLoginAt]));
  } else if (kind === "sponsor-applications" || kind === "tournament-applications") {
    const type = kind.startsWith("sponsor") ? "SPONSOR" : "TOURNAMENT";
    const as = await prisma.siteApplication.findMany({ where: { type }, orderBy: { createdAt: "desc" } });
    name = type === "SPONSOR" ? "sponsor-basvurulari" : "turnuva-basvurulari";
    csv = toCsv(["Başlık", "Kişi", "Telefon", "E-posta", "Durum", "İç not", "Ayrıntılar", "Tarih"], as.map((a) => [a.title, a.contactName, a.contactPhone, a.contactEmail, a.status, a.note, Object.entries(site.parseJson(a.dataJson, {})).map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(", ") : v}`).join(" | "), a.createdAt]));
  } else if (kind === "subscribers") {
    const ss = await prisma.siteSubscriber.findMany({ where: { status: "CONFIRMED" }, orderBy: { confirmedAt: "desc" }, select: { email: true, confirmedAt: true, consentVersion: true } });
    name = "bulten-aboneleri";
    csv = toCsv(["E-posta", "Onay tarihi", "Onay metni sürümü"], ss.map((s) => [s.email, s.confirmedAt, s.consentVersion]));
  } else return res.status(404).json({ success: false, message: "Bilinmeyen liste" });
  await log(req, "SITE_EXPORT", "SiteExport", kind, `Dışa aktarıldı: ${name}.csv`);
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${name}-${new Date().toISOString().slice(0, 10)}.csv"`);
  res.setHeader("Cache-Control", "no-store");
  res.send(csv);
}));


// ── 2026-12-29 İletişim mesajları ────────────────────────────────────────
router.get("/contact", handle(async (req, res) => {
  const status = ["NEW", "READ"].includes(req.query.status) ? req.query.status : undefined;
  const list = await prisma.siteContactMessage.findMany({ where: status ? { status } : {}, orderBy: { createdAt: "desc" }, take: 300, select: { id: true, name: true, email: true, subject: true, message: true, status: true, createdAt: true } });
  const unread = await prisma.siteContactMessage.count({ where: { status: "NEW" } });
  res.json({ success: true, messages: list, unread });
}));
router.patch("/contact/:id", handle(async (req, res) => {
  const status = req.body?.status === "READ" ? "READ" : "NEW";
  const m = await prisma.siteContactMessage.update({ where: { id: req.params.id }, data: { status } });
  res.json({ success: true, message: { id: m.id, status: m.status } });
}));
router.delete("/contact/:id", handle(async (req, res) => {
  const m = await prisma.siteContactMessage.delete({ where: { id: req.params.id } });
  await log(req, "SITE_CONTACT_DELETE", "SiteContactMessage", m.id, `İletişim mesajı silindi: ${m.subject}`);
  res.json({ success: true });
}));

// ── 2026-12-29 E-posta kayıtları ve deneme e-postası ─────────────────────
const MAIL_KINDS = {
  verify: "Hesap doğrulama kodu", loginCode: "Giriş kodu", welcome: "Hoş geldiniz", newDevice: "Yeni cihaz uyarısı", reset: "Şifre sıfırlama",
  passwordChanged: "Şifre değişti", deleted: "Hesap silindi", newsletterConfirm: "Bülten onayı", newsletter: "Bülten", teamDecision: "Takım kararı",
  teamReceived: "Takım başvurusu alındı", appReceived: "Başvuru alındı", appStatus: "Başvuru durumu", adminNewApplication: "Yeni başvuru (yönetici)",
  contactToAdmin: "İletişim mesajı (yönetici)", contactReceived: "İletişim alındı", emailChangeCode: "E-posta değişikliği kodu", emailChanged: "E-posta değişti uyarısı",
  adminLoginCode: "Panel giriş kodu", adminNewDevice: "Panel yeni cihaz", adminReset: "Panel şifre sıfırlama", adminPasswordChanged: "Panel şifre değişti", test: "Deneme",
};
const maskTo = (e) => { const [u, d] = String(e).split("@"); return d ? `${u.slice(0, 2)}${"•".repeat(Math.max(2, Math.min(5, u.length - 2)))}@${d}` : "•••"; };
router.get("/mail-log", handle(async (req, res) => {
  const where = {};
  if (req.query.status === "FAILED" || req.query.status === "SENT") where.status = req.query.status;
  if (typeof req.query.kind === "string" && MAIL_KINDS[req.query.kind]) where.kind = req.query.kind;
  const [list, day, dayFailed, week] = await Promise.all([
    prisma.siteMailLog.findMany({ where, orderBy: { createdAt: "desc" }, take: 300 }),
    prisma.siteMailLog.count({ where: { createdAt: { gt: new Date(Date.now() - 864e5) } } }),
    prisma.siteMailLog.count({ where: { status: "FAILED", createdAt: { gt: new Date(Date.now() - 864e5) } } }),
    prisma.siteMailLog.count({ where: { createdAt: { gt: new Date(Date.now() - 7 * 864e5) } } }),
  ]);
  const limit = Number(process.env.MAIL_DAILY_LIMIT) || 0;
  const mailer = require("../lib/mailer");
  res.json({
    success: true,
    configured: mailer.isConfigured(),
    stats: { day, dayFailed, week, limit },
    kinds: MAIL_KINDS,
    logs: list.map((l) => ({ id: l.id, kind: l.kind, kindLabel: MAIL_KINDS[l.kind] || l.kind, to: maskTo(l.to), subject: l.subject, status: l.status, error: l.error, createdAt: l.createdAt })),
  });
}));
router.post("/mail-test", handle(async (req, res) => {
  const mailer = require("../lib/mailer");
  if (!mailer.isConfigured()) return res.status(400).json({ success: false, message: "E-posta servisi kurulu değil" });
  const u = await prisma.user.findUnique({ where: { id: req.user.id }, select: { email: true, username: true } });
  const to = site.str(req.body?.to, 160).toLowerCase() || u.email;
  if (!require("../lib/siteNotify").okAddr(to)) return res.status(400).json({ success: false, message: "Geçerli bir e-posta adresi yazın" });
  try {
    await mailer.send(require("../lib/memberMails").test(to, u.username));
  } catch {
    return res.status(502).json({ success: false, message: "Deneme e-postası gönderilemedi. E-posta kayıtlarındaki hata ayrıntısına bakın." });
  }
  await log(req, "SITE_MAIL_TEST", "SiteMailLog", "-", `Deneme e-postası gönderildi: ${maskTo(to)}`);
  res.json({ success: true, to });
}));

module.exports = router;
