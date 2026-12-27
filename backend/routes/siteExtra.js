// 4STAR site ekleri (2026-12-27) — girişsiz uçlar: haberler, galeri, maç takvimi (+ .ics), canlı turnuva,
// Discord, haber bülteni, site haritası verisi. Kişisel veri dönmez. /api/site altında, routes/site.js'ten önce bağlanır.
const crypto = require("crypto");
const express = require("express");
const { rateLimit, ipKeyGenerator } = require("express-rate-limit");
const prisma = require("../lib/prisma");
const site = require("../lib/site");
const mailer = require("../lib/mailer");
const logger = require("../lib/logger");
const { BRAND_NAME } = require("../lib/brand");

const router = express.Router();
const limiter = (windowMs, max, message, extra = {}) => rateLimit({
  windowMs, max, standardHeaders: true, legacyHeaders: false, keyGenerator: (req) => ipKeyGenerator(req.ip),
  message: { success: false, message }, ...extra,
});
const readLimiter = limiter(60 * 1000, 240, "Çok sık istek. Biraz bekleyin.");
const subscribeLimiter = limiter(60 * 60 * 1000, 5, "Bu bağlantıdan çok fazla abonelik isteği geldi. 1 saat sonra tekrar deneyin.");
const handle = (fn) => async (req, res) => {
  try { await fn(req, res); } catch (e) {
    if (e instanceof site.SiteError) return res.status(e.status).json({ success: false, message: e.message, ...(e.extra || {}) });
    if (e?.status && e.status < 500) return res.status(e.status).json({ success: false, message: e.message });
    logger.error(e);
    res.status(500).json({ success: false, message: "Sunucu hatası" });
  }
};
const sha = (t) => crypto.createHash("sha256").update(String(t)).digest("hex");
const isBot = (b) => !!(b && (b.website2 || (Number(b.startedAt) && Date.now() - Number(b.startedAt) < 2000)));
const LIVE_STATUSES = ["LIVE", "PAUSED"];
const DONE_STATUSES = ["FINALIZED", "ENDED", "REVIEW", "FINALIZING"];

async function shownTournamentIds() {
  const c = await site.getContent();
  return { content: c, ids: c.tournamentIds || [] };
}

// ── Haberler ─────────────────────────────────────────────────────────────
const newsCard = (n) => ({ slug: n.slug, title: n.title, summary: n.summary, coverUrl: n.coverUrl, publishedAt: n.publishedAt });
const PUBLISHED = () => ({ status: "PUBLISHED", publishedAt: { lte: new Date() } });

router.get("/news", readLimiter, handle(async (req, res) => {
  const take = Math.min(Math.max(Number(req.query.limit) || 24, 1), 60);
  const list = await prisma.siteNews.findMany({ where: PUBLISHED(), orderBy: { publishedAt: "desc" }, take });
  res.json({ success: true, news: list.map(newsCard) });
}));
router.get("/news/:slug", readLimiter, handle(async (req, res) => {
  const n = await prisma.siteNews.findFirst({ where: { slug: site.str(req.params.slug, 120), ...PUBLISHED() } });
  if (!n) return res.status(404).json({ success: false, message: "Haber bulunamadı" });
  const more = await prisma.siteNews.findMany({ where: { ...PUBLISHED(), id: { not: n.id } }, orderBy: { publishedAt: "desc" }, take: 3 });
  res.json({ success: true, news: { ...newsCard(n), body: n.body, updatedAt: n.updatedAt }, more: more.map(newsCard) });
}));

// ── Galeri ───────────────────────────────────────────────────────────────
router.get("/gallery", readLimiter, handle(async (req, res) => {
  const items = await prisma.siteGalleryItem.findMany({ orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }], take: 200 });
  const { ids } = await shownTournamentIds();
  const tours = ids.length ? await prisma.tournament.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : [];
  const tName = Object.fromEntries(tours.map((t) => [t.id, t.name]));
  res.json({ success: true, items: items.map((i) => ({ id: i.id, kind: i.kind, url: i.url, caption: i.caption, tournament: i.tournamentId && tName[i.tournamentId] ? { id: i.tournamentId, name: tName[i.tournamentId] } : null })) });
}));

// ── Maç takvimi ──────────────────────────────────────────────────────────
async function calendarMatches({ from, matchId } = {}) {
  const { ids } = await shownTournamentIds();
  if (!ids.length) return [];
  const where = { tournamentId: { in: ids }, scheduledAt: { not: null }, ...(matchId ? { id: matchId } : {}), ...(from ? { OR: [{ scheduledAt: { gte: from } }, { status: { in: LIVE_STATUSES } }] } : {}) };
  const rows = await prisma.broadcastMatch.findMany({ where, select: { id: true, matchNo: true, mapName: true, status: true, scheduledAt: true, dayLabel: true, stageName: true, tournamentId: true }, orderBy: { scheduledAt: "asc" }, take: 120 });
  const tours = await prisma.tournament.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.tournamentId))] } }, select: { id: true, name: true, status: true } });
  const t = Object.fromEntries(tours.map((x) => [x.id, x]));
  return rows.filter((r) => t[r.tournamentId] && t[r.tournamentId].status !== "CANCELLED").map((r) => ({
    id: r.id, matchNo: r.matchNo, mapName: r.mapName, status: r.status, scheduledAt: r.scheduledAt, dayLabel: r.dayLabel, stageName: r.stageName,
    live: LIVE_STATUSES.includes(r.status), tournament: { id: r.tournamentId, name: t[r.tournamentId].name },
  }));
}
router.get("/calendar", readLimiter, handle(async (req, res) => {
  res.set("Cache-Control", "public, max-age=30");
  res.json({ success: true, matches: await calendarMatches({ from: new Date(Date.now() - 3 * 3600e3) }) });
}));

const icsEsc = (s) => String(s || "").replace(/\\/g, "\\\\").replace(/[,;]/g, (c) => `\\${c}`).replace(/\r?\n/g, "\\n");
const icsDate = (d) => new Date(d).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
router.get("/calendar/:matchId.ics", readLimiter, handle(async (req, res) => {
  const [m] = await calendarMatches({ matchId: site.str(req.params.matchId, 64) });
  if (!m) return res.status(404).type("text/plain").send("Maç bulunamadı");
  const start = new Date(m.scheduledAt);
  const end = new Date(start.getTime() + 45 * 60e3); // bir PUBG Mobile maçı yaklaşık 30-40 dk
  const title = `${m.tournament.name} · ${m.matchNo}. maç${m.mapName ? ` (${m.mapName})` : ""}`;
  const url = `${mailer.siteUrl()}/turnuvalar/${m.tournament.id}`;
  const body = [
    "BEGIN:VCALENDAR", "VERSION:2.0", `PRODID:-//${BRAND_NAME}//Mac takvimi//TR`, "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    "BEGIN:VEVENT", `UID:${m.id}@4star`, `DTSTAMP:${icsDate(new Date())}`, `DTSTART:${icsDate(start)}`, `DTEND:${icsDate(end)}`,
    `SUMMARY:${icsEsc(title)}`, `DESCRIPTION:${icsEsc(`Canlı sonuçlar ve yayın: ${url}`)}`, `URL:${url}`,
    "BEGIN:VALARM", "TRIGGER:-PT15M", "ACTION:DISPLAY", `DESCRIPTION:${icsEsc(title)}`, "END:VALARM",
    "END:VEVENT", "END:VCALENDAR",
  ].join("\r\n");
  res.set("Content-Type", "text/calendar; charset=utf-8");
  res.set("Content-Disposition", `attachment; filename="mac-${m.matchNo}.ics"`);
  res.send(body);
}));

// ── Canlı turnuva ────────────────────────────────────────────────────────
// Yalnız sitede gösterilen turnuvalar. Sıralama yayın motorunun puan hesabından; maç özetleri
// yalnız takım düzeyinde (kazanan, en çok eleme yapan takım).
router.get("/tournaments/:id/live", readLimiter, handle(async (req, res) => {
  const { content, ids } = await shownTournamentIds();
  const id = site.str(req.params.id, 64);
  const tour = ids.length ? await prisma.tournament.findFirst({ where: { id: { in: ids }, OR: [{ id }, { slug: id }] }, select: { id: true, name: true, status: true, streamUrl: true } }) : null;
  if (!tour) return res.status(404).json({ success: false, message: "Turnuva bulunamadı" });
  const scoreEngine = require("../lib/broadcastScoreEngine");
  const [overall, matches] = await Promise.all([
    scoreEngine.calculateOverallRanking(tour.id).catch(() => []),
    prisma.broadcastMatch.findMany({ where: { tournamentId: tour.id }, select: { id: true, matchNo: true, mapName: true, status: true, scheduledAt: true, dayLabel: true }, orderBy: { matchNo: "asc" }, take: 80 }),
  ]);
  const rows = Array.isArray(overall) ? overall : overall?.ranking || [];
  const ranking = rows.map((t, i) => ({ rank: i + 1, teamId: t.teamId, name: t.teamName, tag: t.tag || null, logo: t.logo || null, points: t.totalPoints || 0, kills: t.kills || 0, wins: t.wins || 0, played: t.matchesPlayed ?? null }));

  const liveMatch = matches.find((m) => LIVE_STATUSES.includes(m.status)) || null;
  let live = null;
  if (liveMatch) {
    const teams = await prisma.broadcastMatchTeam.findMany({ where: { broadcastMatchId: liveMatch.id }, orderBy: [{ totalPoints: "desc" }, { kills: "desc" }], select: { teamNameSnapshot: true, tagSnapshot: true, logoUrlSnapshot: true, kills: true, totalPoints: true, isEliminated: true, players: { select: { aliveStatus: true } } } });
    live = {
      matchNo: liveMatch.matchNo, mapName: liveMatch.mapName, paused: liveMatch.status === "PAUSED",
      teams: teams.map((t, i) => {
        const alive = t.players.filter((p) => p.aliveStatus !== "ELIMINATED").length;
        return { rank: i + 1, name: t.teamNameSnapshot, tag: t.tagSnapshot, logo: t.logoUrlSnapshot, kills: t.kills, points: t.totalPoints, alive, eliminated: !!t.isEliminated || (t.players.length > 0 && alive === 0) };
      }),
    };
    live.aliveTeams = live.teams.filter((t) => !t.eliminated).length;
  }

  const done = matches.filter((m) => DONE_STATUSES.includes(m.status));
  const doneTeams = done.length ? await prisma.broadcastMatchTeam.findMany({ where: { broadcastMatchId: { in: done.map((m) => m.id) } }, select: { broadcastMatchId: true, teamNameSnapshot: true, logoUrlSnapshot: true, placement: true, kills: true, totalPoints: true } }) : [];
  const summaries = done.map((m) => {
    const ts = doneTeams.filter((t) => t.broadcastMatchId === m.id);
    const winner = ts.find((t) => t.placement === 1) || [...ts].sort((a, b) => (b.totalPoints || 0) - (a.totalPoints || 0))[0] || null;
    const topKills = [...ts].sort((a, b) => (b.kills || 0) - (a.kills || 0))[0] || null;
    return {
      matchNo: m.matchNo, mapName: m.mapName, dayLabel: m.dayLabel, final: m.status === "FINALIZED",
      winner: winner ? { name: winner.teamNameSnapshot, logo: winner.logoUrlSnapshot, kills: winner.kills, points: winner.totalPoints } : null,
      topKills: topKills && topKills.kills > 0 ? { name: topKills.teamNameSnapshot, logo: topKills.logoUrlSnapshot, kills: topKills.kills } : null,
    };
  }).reverse();

  res.set("Cache-Control", "no-store");
  res.json({
    success: true, tournament: { id: tour.id, name: tour.name, status: tour.status }, ranking, live, summaries,
    matches: matches.map((m) => ({ id: m.id, matchNo: m.matchNo, mapName: m.mapName, status: m.status, scheduledAt: m.scheduledAt, dayLabel: m.dayLabel })),
    stream: content.liveStreams?.[tour.id] || site.streamUrl(tour.streamUrl) || null,
    updatedAt: new Date().toISOString(),
  });
}));

// ── Discord ──────────────────────────────────────────────────────────────
// Çevrimiçi sayısı Discord'un herkese açık sunucu bileşeninden (sunucu ayarlarında "Sunucu bileşeni" açık olmalı).
let discordCache = { at: 0, key: "", data: null };
router.get("/discord", readLimiter, handle(async (req, res) => {
  const c = await site.getContent();
  if (!c.discordInvite && !c.discordGuildId) return res.json({ success: true, discord: null });
  let online = null; let name = null;
  if (c.discordGuildId) {
    if (discordCache.key === c.discordGuildId && Date.now() - discordCache.at < 5 * 60e3) ({ online, name } = discordCache.data || {});
    else {
      try {
        const r = await fetch(`https://discord.com/api/guilds/${c.discordGuildId}/widget.json`, { signal: AbortSignal.timeout(4000) });
        if (r.ok) { const j = await r.json(); online = Number.isFinite(j.presence_count) ? j.presence_count : null; name = j.name || null; }
      } catch { /* Discord'a ulaşılamadı: sayı gösterilmez */ }
      discordCache = { at: Date.now(), key: c.discordGuildId, data: { online, name } };
    }
  }
  res.set("Cache-Control", "public, max-age=120");
  res.json({ success: true, discord: { invite: c.discordInvite || null, online, name } });
}));

// ── Haber bülteni (çift onaylı) ──────────────────────────────────────────
const cleanEmail = (v) => { const e = site.str(v, 120).toLowerCase(); return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e) ? e : ""; };
router.post("/newsletter", subscribeLimiter, handle(async (req, res) => {
  const ok = { success: true, message: "Onay e-postası gönderildi. Aboneliğiniz e-postadaki bağlantıya tıkladığınızda başlar." };
  if (isBot(req.body)) return res.json(ok);
  const c = await site.getContent();
  if (!mailer.isConfigured() || c.newsletterEnabled === false) return res.status(503).json({ success: false, message: "Bülten aboneliği şu an kapalı" });
  const email = cleanEmail(req.body?.email);
  if (!email) return res.status(400).json({ success: false, message: "Geçerli bir e-posta adresi yazın" });
  if (req.body?.consent !== true) return res.status(400).json({ success: false, message: "Bülten için onay kutusunu işaretleyin" });
  const cur = await prisma.siteSubscriber.findUnique({ where: { email } });
  if (cur?.status === "CONFIRMED") return res.json(ok); // var olduğunu belli etme
  if (cur && Date.now() - new Date(cur.createdAt).getTime() < 10 * 60e3 && cur.status === "PENDING") return res.json(ok);
  const confirm = crypto.randomBytes(24).toString("base64url");
  const unsub = crypto.randomBytes(24).toString("base64url");
  const data = { status: "PENDING", confirmTokenHash: sha(confirm), unsubTokenHash: sha(unsub), consentAt: new Date(), consentVersion: site.CONSENT_VERSION, ipHash: site.ipHash(req.ip), createdAt: new Date(), unsubscribedAt: null };
  if (cur) await prisma.siteSubscriber.update({ where: { id: cur.id }, data }); else await prisma.siteSubscriber.create({ data: { email, ...data } });
  await mailer.send({
    to: email, subject: `${BRAND_NAME} bülten aboneliğinizi onaylayın`, title: "Aboneliğinizi onaylayın",
    paragraphs: [`${BRAND_NAME} turnuva duyuruları, sonuçlar ve haberler için bülten aboneliği istendi.`, "Onaylamak için aşağıdaki bağlantıya tıklayın. Bu isteği siz yapmadıysanız e-postayı yok sayın; abone olmazsınız."],
    button: { label: "Aboneliği onayla", url: `${mailer.siteUrl()}/bulten?onay=${confirm}` },
  });
  res.json(ok);
}));
router.post("/newsletter/confirm", subscribeLimiter, handle(async (req, res) => {
  const t = site.str(req.body?.token, 100);
  const s = t ? await prisma.siteSubscriber.findUnique({ where: { confirmTokenHash: sha(t) } }) : null;
  if (!s || s.status === "UNSUBSCRIBED") return res.status(400).json({ success: false, message: "Bağlantı geçersiz ya da süresi dolmuş" });
  if (s.status !== "CONFIRMED") await prisma.siteSubscriber.update({ where: { id: s.id }, data: { status: "CONFIRMED", confirmedAt: new Date() } });
  res.json({ success: true });
}));
router.post("/newsletter/unsubscribe", subscribeLimiter, handle(async (req, res) => {
  const t = site.str(req.body?.token, 100);
  const s = t ? await prisma.siteSubscriber.findUnique({ where: { unsubTokenHash: sha(t) } }) : null;
  if (!s) return res.status(400).json({ success: false, message: "Bağlantı geçersiz" });
  if (s.status !== "UNSUBSCRIBED") await prisma.siteSubscriber.update({ where: { id: s.id }, data: { status: "UNSUBSCRIBED", unsubscribedAt: new Date() } });
  res.json({ success: true });
}));

// ── Site haritası verisi ─────────────────────────────────────────────────
router.get("/sitemap-data", readLimiter, handle(async (req, res) => {
  const { ids } = await shownTournamentIds();
  const [teams, news, tours] = await Promise.all([
    prisma.siteTeam.findMany({ where: { status: "APPROVED" }, select: { slug: true, updatedAt: true }, take: 2000 }),
    prisma.siteNews.findMany({ where: PUBLISHED(), select: { slug: true, updatedAt: true }, take: 2000 }),
    ids.length ? prisma.tournament.findMany({ where: { id: { in: ids }, status: { not: "CANCELLED" } }, select: { id: true, startDate: true } }) : [],
  ]);
  res.set("Cache-Control", "public, max-age=600");
  res.json({ success: true, teams, news, tournaments: tours });
}));

module.exports = router;
module.exports.calendarMatches = calendarMatches;
