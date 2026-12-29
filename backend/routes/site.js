// 4WOS herkese açık site uçları (2026-12-27) — girişsiz. Kurallar lib/site.js.
// Okuma: ana sayfa, takımlar, oyuncular, sponsorlar, turnuvalar. Yazma: takım kaydı, başvuru, görsel.
// Kişisel alanlar (telefon, e-posta, PUBG ID, Discord) burada ASLA dönmez.
const fs = require("fs");
const path = require("path");
const express = require("express");
const { rateLimit, ipKeyGenerator } = require("express-rate-limit");
const prisma = require("../lib/prisma");
const site = require("../lib/site");
const { makeUpload } = require("../lib/imageUpload");
const { checkMimeType, safeDelete, scanForMalware } = require("../lib/fileUtils");
const logger = require("../lib/logger");
const { requireMember, requireVerified } = require("../lib/siteMember");
const r7 = require("../lib/r7Client");

const router = express.Router();

// skipFailed: hatalı doldurulup reddedilen form denemesi sayılmaz (yalnız kaydedilen başvuru sayılır)
const limiter = (windowMs, max, message, skipFailed = false, skip) => rateLimit({
  windowMs, max, standardHeaders: true, legacyHeaders: false, skipFailedRequests: skipFailed, ...(skip ? { skip } : {}),
  keyGenerator: (req) => ipKeyGenerator(req.ip),
  message: { success: false, message },
});
const readLimiter = limiter(60 * 1000, 240, "Çok sık istek. Biraz bekleyin.", false, site.isInternalSsr);
const TOO_MANY = "Bu bağlantıdan çok fazla başvuru gönderildi. 1 saat sonra tekrar deneyin.";
const teamSubmitLimiter = limiter(60 * 60 * 1000, 5, TOO_MANY, true);
const appSubmitLimiter = limiter(60 * 60 * 1000, 5, TOO_MANY, true);
const contactLimiter = limiter(60 * 60 * 1000, 5, TOO_MANY, true);
const notify = require("../lib/siteNotify");
const uploadLimiter = limiter(60 * 60 * 1000, 30, "Çok fazla görsel yüklendi. 1 saat sonra tekrar deneyin.");

const handle = (fn) => async (req, res) => {
  try { await fn(req, res); } catch (e) {
    if (e instanceof site.SiteError) return res.status(e.status).json({ success: false, message: e.message, ...(e.extra || {}) });
    logger.error(e);
    res.status(500).json({ success: false, message: "Sunucu hatası" });
  }
};

// Bot süzgeci (lib/site.js isBot): gizli alan doluysa ya da form 3 saniyeden kısa sürede doldurulduysa
// sessizce "alındı" denir, hiçbir şey kaydedilmez.
const isBot = (b) => site.isBot(b, 3000);

const TOURNAMENT_SELECT = { id: true, name: true, slug: true, banner: true, description: true, prizePool: true, status: true, startDate: true, endDate: true, mode: true };
const STATUS_ORDER = { ONGOING: 0, UPCOMING: 1, COMPLETED: 2, CANCELLED: 3 };

async function siteTournaments(content) {
  if (!content.tournamentIds?.length) return [];
  const list = await prisma.tournament.findMany({ where: { id: { in: content.tournamentIds }, status: { not: "CANCELLED" } }, select: TOURNAMENT_SELECT });
  return list.sort((a, b) => (STATUS_ORDER[a.status] ?? 9) - (STATUS_ORDER[b.status] ?? 9) || new Date(b.startDate) - new Date(a.startDate));
}

// Sıralama ve maçlar R7 Broadcast Engine'den (Partner API). Turnuva R7'ye bağlı değilse ya da
// bağlantı yoksa boş döner; sayfa yine açılır.
const r7IdOf = async (tournamentId) => (await prisma.tournament.findUnique({ where: { id: tournamentId }, select: { r7TournamentId: true } }))?.r7TournamentId || null;
async function rankingOf(tournamentId) {
  const rid = await r7IdOf(tournamentId);
  return rid ? r7.ranking(rid) : [];
}

const teamInclude = { players: { orderBy: [{ isSubstitute: "asc" }, { sortOrder: "asc" }] } };

router.use(readLimiter);

router.get("/home", handle(async (req, res) => {
  const content = await site.getContent();
  const [featured, sponsors, tournaments, teamCount, playerCount] = await Promise.all([
    prisma.siteTeam.findMany({ where: { status: "APPROVED" }, include: { _count: { select: { players: true } } }, orderBy: [{ verified: "desc" }, { featured: "desc" }, { sortOrder: "asc" }, { createdAt: "desc" }], take: 8 }),
    prisma.siteSponsor.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] }),
    siteTournaments(content),
    prisma.siteTeam.count({ where: { status: "APPROVED" } }),
    prisma.sitePlayer.count({ where: { team: { status: "APPROVED" } } }),
  ]);
  res.json({
    success: true,
    content: site.publicContent(content),
    featuredTeams: featured.map((t) => site.publicTeam(t, { withPlayers: false })),
    sponsors: sponsors.map(site.publicSponsor),
    tournaments: tournaments.slice(0, 6),
    stats: { teams: teamCount, players: playerCount, tournaments: tournaments.length },
  });
}));

router.get("/content", handle(async (req, res) => {
  res.json({ success: true, content: site.publicContent(await site.getContent()) });
}));

router.get("/teams", handle(async (req, res) => {
  const q = site.str(req.query.q, 40);
  const where = { status: "APPROVED", ...(q ? { OR: [{ name: { contains: q } }, { tag: { contains: q.toUpperCase() } }] } : {}) };
  const teams = await prisma.siteTeam.findMany({ where, include: { _count: { select: { players: true } } }, orderBy: [{ verified: "desc" }, { sortOrder: "asc" }, { featured: "desc" }, { name: "asc" }], take: 300 });
  res.json({ success: true, teams: teams.map((t) => site.publicTeam(t, { withPlayers: false })) });
}));

router.get("/teams/:slug", handle(async (req, res) => {
  const t = await prisma.siteTeam.findFirst({ where: { slug: site.str(req.params.slug, 80), status: "APPROVED" }, include: teamInclude });
  if (!t) return res.status(404).json({ success: false, message: "Takım bulunamadı" });
  // Katıldığı turnuvalar: R7 yayın motoruna aktarıldıysa, sitede gösterilen turnuvaların sıralamasında aranır
  const results = [];
  if (t.guestTeamId) {
    const content = await site.getContent();
    const tours = (content.tournamentIds || []).length ? await prisma.tournament.findMany({ where: { id: { in: content.tournamentIds }, r7TournamentId: { not: null } }, select: { id: true, name: true, status: true, startDate: true, r7TournamentId: true }, orderBy: { startDate: "desc" }, take: 10 }) : [];
    for (const tour of tours) {
      const rk = (await r7.ranking(tour.r7TournamentId)).find((r) => r.teamId === t.guestTeamId);
      if (rk) results.push({ tournament: { id: tour.id, name: tour.name, status: tour.status, startDate: tour.startDate }, rank: rk.rank, points: rk.points, kills: rk.kills });
    }
  }
  res.json({ success: true, team: site.publicTeam(t), results });
}));

router.get("/players", handle(async (req, res) => {
  const q = site.str(req.query.q, 40);
  const players = await prisma.sitePlayer.findMany({
    where: { team: { status: "APPROVED" }, ...(q ? { nickname: { contains: q } } : {}) },
    include: { team: { select: { name: true, slug: true, tag: true, logoUrl: true } } },
    orderBy: [{ team: { name: "asc" } }, { isSubstitute: "asc" }, { sortOrder: "asc" }],
    take: 600,
  });
  res.json({ success: true, players: players.map((p) => ({ id: p.id, nickname: p.nickname, role: p.role, photoUrl: p.photoUrl, isSubstitute: p.isSubstitute, team: p.team })) });
}));

router.get("/sponsors", handle(async (req, res) => {
  const [sponsors, content] = await Promise.all([
    prisma.siteSponsor.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] }),
    site.getContent(),
  ]);
  res.json({ success: true, sponsors: sponsors.map(site.publicSponsor), packages: content.sponsorPackages });
}));

router.get("/sponsors/:slug", handle(async (req, res) => {
  const s = await prisma.siteSponsor.findFirst({ where: { slug: site.str(req.params.slug, 80), isActive: true } });
  if (!s) return res.status(404).json({ success: false, message: "Sponsor bulunamadı" });
  res.json({ success: true, sponsor: site.publicSponsor(s) });
}));

router.get("/tournaments", handle(async (req, res) => {
  res.json({ success: true, tournaments: await siteTournaments(await site.getContent()) });
}));

router.get("/tournaments/:id", handle(async (req, res) => {
  const content = await site.getContent();
  const id = site.str(req.params.id, 64);
  const ids = content.tournamentIds || [];
  const tour = ids.length ? await prisma.tournament.findFirst({ where: { id: { in: ids }, OR: [{ id }, { slug: id }] }, select: TOURNAMENT_SELECT }) : null;
  if (!tour) return res.status(404).json({ success: false, message: "Turnuva bulunamadı" });
  const rid = await r7IdOf(tour.id);
  const matches = rid ? (await r7.matches(rid)).slice(0, 60).map((m) => ({ matchNo: m.matchNo, mapName: m.mapName, status: m.status, scheduledAt: m.scheduledAt, dayLabel: m.dayLabel })) : [];
  res.json({ success: true, tournament: tour, ranking: rid ? await r7.ranking(rid) : [], matches });
}));

router.get("/form-options", handle(async (req, res) => {
  const content = await site.getContent();
  res.json({
    success: true,
    registrationOpen: content.registrationOpen !== false,
    minPlayers: site.MIN_PLAYERS, maxPlayers: site.MAX_PLAYERS, roles: site.PLAYER_ROLES,
    budgets: site.BUDGETS, sectors: site.SPONSOR_SECTORS, formats: site.TOURNAMENT_FORMATS, needs: site.TOURNAMENT_NEEDS,
    packages: content.sponsorPackages.map((p) => ({ key: p.key, name: p.name })),
  });
}));

// ── Başvurular ───────────────────────────────────────────────────────────
router.post("/teams/register", site.blockInMaintenance, teamSubmitLimiter, requireMember, requireVerified, handle(async (req, res) => {
  if (isBot(req.body)) return res.status(201).json({ success: true });
  const content = await site.getContent();
  if (content.registrationOpen === false) return res.status(403).json({ success: false, message: "Takım kaydı şu an kapalı" });
  const t = await site.createTeam(req.body, { fromSite: true, ip: req.ip, ownerId: req.member.id });
  logger.info(`Site: yeni takım başvurusu ${t.name} (${t.id})`);
  notify.teamReceived(t, req.member);
  res.status(201).json({ success: true, team: { name: t.name, status: t.status } });
}));

router.post("/applications", site.blockInMaintenance, appSubmitLimiter, handle(async (req, res) => {
  if (isBot(req.body)) return res.status(201).json({ success: true });
  const clean = site.cleanApplication(req.body);
  const a = await prisma.siteApplication.create({ data: { ...clean, consentAt: new Date(), consentVersion: site.CONSENT_VERSION, ipHash: site.ipHash(req.ip) } });
  logger.info(`Site: yeni ${a.type} başvurusu ${a.title} (${a.id})`);
  notify.appReceived(a);
  res.status(201).json({ success: true });
}));

// 2026-12-29 — İletişim formu: mesaj kaydedilir, info@ adresine gider, gönderene "alındı" e-postası
router.post("/contact", site.blockInMaintenance, contactLimiter, handle(async (req, res) => {
  if (isBot(req.body)) return res.status(201).json({ success: true });
  const b = req.body || {};
  const name = site.str(b.name, 80);
  const email = site.str(b.email, 160).toLowerCase();
  const subject = site.str(b.subject, 120);
  const message = site.text(b.message, 3000);
  const errors = {};
  if (name.length < 2) errors.name = "Adınızı yazın";
  if (!notify.okAddr(email)) errors.email = "Geçerli bir e-posta girin";
  if (subject.length < 3) errors.subject = "Konu yazın";
  if (message.length < 10) errors.message = "Mesajınız en az 10 karakter olmalı";
  if (!b.consent) errors.consent = "Devam etmek için aydınlatma metnini onaylayın";
  if (Object.keys(errors).length) return res.status(400).json({ success: false, message: "Formdaki hataları düzeltin", errors });
  const m = await prisma.siteContactMessage.create({ data: { name, email, subject, message, ipHash: site.ipHash(req.ip) } });
  logger.info(`Site: yeni iletişim mesajı (${m.id})`);
  notify.contact(m);
  res.status(201).json({ success: true });
}));

router.post("/upload", site.blockInMaintenance, uploadLimiter, requireMember, requireVerified, makeUpload(3 * 1024 * 1024).single("image"), handle(async (req, res) => {
  if (!req.file) return res.status(400).json({ success: false, message: "Dosya seçilmedi" });
  if (!checkMimeType(req.file.path, ["jpg", "png", "webp"])) { safeDelete(req.file.path); return res.status(400).json({ success: false, message: "Yalnız PNG, JPG ya da WEBP yüklenebilir" }); }
  const scan = await scanForMalware(req.file.path);
  if (scan.infected) { safeDelete(req.file.path); return res.status(400).json({ success: false, message: "Dosya güvenlik taramasından geçemedi" }); }
  // 2026-12-29 — üye yüklemeleri "uye_" önekli: başvuruda kullanılmayanlar lib/uploadCleanup.js ile temizlenir
  const name = `uye_${req.file.filename.replace(/^img_/, "")}`;
  fs.renameSync(req.file.path, path.join(path.dirname(req.file.path), name));
  res.json({ success: true, url: `/uploads/images/${name}` });
}));

module.exports = router;
