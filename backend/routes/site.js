// 4WOS herkese açık site uçları (2026-12-27) — girişsiz. Kurallar lib/site.js.
// Okuma: ana sayfa, takımlar, oyuncular, sponsorlar, turnuvalar. Yazma: takım kaydı, başvuru, görsel.
// Kişisel alanlar (telefon, e-posta, PUBG ID, Discord) burada ASLA dönmez.
const express = require("express");
const { rateLimit, ipKeyGenerator } = require("express-rate-limit");
const prisma = require("../lib/prisma");
const site = require("../lib/site");
const { makeUpload } = require("../lib/imageUpload");
const { checkMimeType, safeDelete, scanForMalware } = require("../lib/fileUtils");
const logger = require("../lib/logger");
const { requireMember } = require("../lib/siteMember");

const router = express.Router();

// skipFailed: hatalı doldurulup reddedilen form denemesi sayılmaz (yalnız kaydedilen başvuru sayılır)
const limiter = (windowMs, max, message, skipFailed = false) => rateLimit({
  windowMs, max, standardHeaders: true, legacyHeaders: false, skipFailedRequests: skipFailed,
  keyGenerator: (req) => ipKeyGenerator(req.ip),
  message: { success: false, message },
});
const readLimiter = limiter(60 * 1000, 240, "Çok sık istek. Biraz bekleyin.");
const TOO_MANY = "Bu bağlantıdan çok fazla başvuru gönderildi. 1 saat sonra tekrar deneyin.";
const teamSubmitLimiter = limiter(60 * 60 * 1000, 5, TOO_MANY, true);
const appSubmitLimiter = limiter(60 * 60 * 1000, 5, TOO_MANY, true);
const uploadLimiter = limiter(60 * 60 * 1000, 30, "Çok fazla görsel yüklendi. 1 saat sonra tekrar deneyin.");

const handle = (fn) => async (req, res) => {
  try { await fn(req, res); } catch (e) {
    if (e instanceof site.SiteError) return res.status(e.status).json({ success: false, message: e.message, ...(e.extra || {}) });
    logger.error(e);
    res.status(500).json({ success: false, message: "Sunucu hatası" });
  }
};

// Bot süzgeci: gizli alan doluysa ya da form 3 saniyeden kısa sürede gönderildiyse
// sessizce "alındı" denir, hiçbir şey kaydedilmez.
const isBot = (b) => !!(b && (b.website2 || (Number(b.startedAt) && Date.now() - Number(b.startedAt) < 3000)));

const TOURNAMENT_SELECT = { id: true, name: true, slug: true, banner: true, description: true, prizePool: true, status: true, startDate: true, endDate: true, mode: true };
const STATUS_ORDER = { ONGOING: 0, UPCOMING: 1, COMPLETED: 2, CANCELLED: 3 };

async function siteTournaments(content) {
  if (!content.tournamentIds?.length) return [];
  const list = await prisma.tournament.findMany({ where: { id: { in: content.tournamentIds }, status: { not: "CANCELLED" } }, select: TOURNAMENT_SELECT });
  return list.sort((a, b) => (STATUS_ORDER[a.status] ?? 9) - (STATUS_ORDER[b.status] ?? 9) || new Date(b.startDate) - new Date(a.startDate));
}

async function rankingOf(tournamentId) {
  try {
    const { calculateOverallRanking } = require("../lib/broadcastScoreEngine");
    const r = await calculateOverallRanking(tournamentId);
    const rows = Array.isArray(r) ? r : r?.ranking || [];
    return rows.map((t, i) => ({ rank: i + 1, teamId: t.teamId, name: t.teamName, tag: t.tag || null, logo: t.logo || null, points: t.totalPoints || 0, kills: t.kills || 0, wins: t.wins || 0 }));
  } catch (e) { logger.warn(`site sıralaması okunamadı: ${e.message}`); return []; }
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
  // Katıldığı turnuvalar: yayın motoruna aktarıldıysa o kayıtların sıralaması
  let results = [];
  if (t.guestTeamId) {
    const content = await site.getContent();
    const shown = new Set(content.tournamentIds || []);
    const rows = await prisma.broadcastMatchTeam.findMany({ where: { teamId: t.guestTeamId }, select: { broadcastMatch: { select: { tournamentId: true } } } }).catch(() => []);
    const tids = [...new Set(rows.map((r) => r.broadcastMatch?.tournamentId).filter((id) => id && shown.has(id)))].slice(0, 10);
    for (const tid of tids) {
      const tour = await prisma.tournament.findUnique({ where: { id: tid }, select: { id: true, name: true, status: true, startDate: true } });
      const rk = (await rankingOf(tid)).find((r) => r.teamId === t.guestTeamId);
      if (tour) results.push({ tournament: tour, rank: rk?.rank || null, points: rk?.points ?? null, kills: rk?.kills ?? null });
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
  const tour = (content.tournamentIds || []).includes(id) ? await prisma.tournament.findFirst({ where: { OR: [{ id }, { slug: id }] }, select: TOURNAMENT_SELECT }) : null;
  if (!tour) return res.status(404).json({ success: false, message: "Turnuva bulunamadı" });
  const matches = await prisma.broadcastMatch.findMany({ where: { tournamentId: tour.id }, select: { matchNo: true, mapName: true, status: true, scheduledAt: true, dayLabel: true }, orderBy: { matchNo: "asc" }, take: 60 }).catch(() => []);
  res.json({ success: true, tournament: tour, ranking: await rankingOf(tour.id), matches });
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
router.post("/teams/register", teamSubmitLimiter, requireMember, handle(async (req, res) => {
  if (isBot(req.body)) return res.status(201).json({ success: true });
  const content = await site.getContent();
  if (content.registrationOpen === false) return res.status(403).json({ success: false, message: "Takım kaydı şu an kapalı" });
  const t = await site.createTeam(req.body, { fromSite: true, ip: req.ip, ownerId: req.member.id });
  logger.info(`Site: yeni takım başvurusu ${t.name} (${t.id})`);
  res.status(201).json({ success: true, team: { name: t.name, status: t.status } });
}));

router.post("/applications", appSubmitLimiter, handle(async (req, res) => {
  if (isBot(req.body)) return res.status(201).json({ success: true });
  const clean = site.cleanApplication(req.body);
  const a = await prisma.siteApplication.create({ data: { ...clean, consentAt: new Date(), consentVersion: site.CONSENT_VERSION, ipHash: site.ipHash(req.ip) } });
  logger.info(`Site: yeni ${a.type} başvurusu ${a.title} (${a.id})`);
  res.status(201).json({ success: true });
}));

router.post("/upload", uploadLimiter, requireMember, makeUpload(3 * 1024 * 1024).single("image"), handle(async (req, res) => {
  if (!req.file) return res.status(400).json({ success: false, message: "Dosya seçilmedi" });
  if (!checkMimeType(req.file.path, ["jpg", "png", "webp"])) { safeDelete(req.file.path); return res.status(400).json({ success: false, message: "Yalnız PNG, JPG ya da WEBP yüklenebilir" }); }
  const scan = await scanForMalware(req.file.path);
  if (scan.infected) { safeDelete(req.file.path); return res.status(400).json({ success: false, message: "Dosya güvenlik taramasından geçemedi" }); }
  res.json({ success: true, url: `/uploads/images/${req.file.filename}` });
}));

module.exports = router;
