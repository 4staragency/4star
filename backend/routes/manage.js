// 4STAR — şirket yönetimi: ekip hesapları, turnuvalar, takımlar, oyunlar, denetim kaydı, görsel yükleme.
// 2026-12-28 — yayın motoru 4STAR'da yok; turnuva R7 Broadcast Engine'deki yayın turnuvasına
// r7TournamentId ile bağlanır (Partner API, lib/r7Client.js).
const express = require("express");
const bcrypt = require("bcryptjs");
const prisma = require("../lib/prisma");
const { protect, requireAnyRole, superAdminOnly } = require("../middleware/auth");
const { writeLog } = require("../middleware/adminLog");
const { getCompanyOrgId } = require("../middleware/org");
const { ROLES, ALL_ROLES, TOURNAMENT_MANAGE_ROLES, USER_MANAGE_ROLES, BROADCAST_MANAGE_ROLES } = require("../lib/permissions");
const { makeUpload } = require("../lib/imageUpload");
const { checkMimeType, safeDelete, scanForMalware } = require("../lib/fileUtils");
const pa = require("../lib/panelAuth"); // 2026-12-29 şifre kuralı ve yeniden doğrulama
const logger = require("../lib/logger");

const router = express.Router();
router.use(protect);

const fail = (res, status, message, code) => res.status(status).json({ success: false, message, ...(code ? { code } : {}) });
const handle = (fn) => async (req, res) => {
  try { await fn(req, res); } catch (e) {
    if (e?.code === "P2002") return fail(res, 409, "Bu ad ya da adres zaten kullanılıyor", "DUPLICATE");
    if (e?.code === "P2025") return fail(res, 404, "Kayıt bulunamadı", "NOT_FOUND");
    logger.error(e);
    fail(res, 500, "Sunucu hatası");
  }
};
const log = (req, action, entity, id, detail) => writeLog(req.user.id, action, entity, id, `${req.user.username} → ${detail}`, req.ip, req.headers["user-agent"]);
const str = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const slugify = (s) => String(s || "").toLocaleLowerCase("tr").replace(/ı/g, "i").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
  .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "kayit";
const uniqueSlug = async (model, base, exceptId) => {
  let slug = slugify(base);
  for (let i = 2; ; i++) {
    const hit = await prisma[model].findFirst({ where: { slug, ...(exceptId ? { id: { not: exceptId } } : {}) }, select: { id: true } });
    if (!hit) return slug;
    slug = `${slugify(base)}-${i}`;
  }
};
const UPLOAD_URL_RE = /^\/uploads\/images\/[A-Za-z0-9_.-]+$/;
const imageUrl = (v) => (v === null || v === "" ? null : (typeof v === "string" && UPLOAD_URL_RE.test(v) ? v : undefined));

// ── Ekip hesapları ─────────────────────────────────────────────────────────
// SUPER_ADMIN herkesi yönetir. ADMIN yalnız yayın rollerini ve USER'ı açar/düzenler;
// ADMIN/SUPER_ADMIN hesabına dokunamaz.
const USER_SELECT = { id: true, username: true, email: true, role: true, isBanned: true, createdAt: true };
const canManageRole = (actor, role) => actor.role === ROLES.SUPER_ADMIN || ![ROLES.SUPER_ADMIN, ROLES.ADMIN].includes(role);

router.get("/users", requireAnyRole(USER_MANAGE_ROLES), handle(async (req, res) => {
  const users = await prisma.user.findMany({ select: USER_SELECT, orderBy: { createdAt: "asc" } });
  res.json({ success: true, users, roles: ALL_ROLES });
}));

router.post("/users", requireAnyRole(USER_MANAGE_ROLES), pa.requireRecentAuth, handle(async (req, res) => {
  const username = str(req.body?.username, 32);
  const email = str(req.body?.email, 120).toLowerCase();
  const password = String(req.body?.password || "");
  const role = ALL_ROLES.includes(req.body?.role) ? req.body.role : ROLES.BROADCAST_OPERATOR;
  if (!/^[A-Za-z0-9_.-]{3,32}$/.test(username)) return fail(res, 400, "Kullanıcı adı 3-32 karakter olmalı (harf, rakam, _ . -)");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail(res, 400, "Geçerli bir e-posta girin");
  { const p = pa.passwordProblem(password, { username, email }); if (p) return fail(res, 400, p); }
  if (!canManageRole(req.user, role)) return fail(res, 403, "Bu rolü yalnız şirket sahibi verebilir");
  const user = await prisma.user.create({ data: { username, email, password: await bcrypt.hash(password, 12), role, isVerified: true }, select: USER_SELECT });
  const orgId = await getCompanyOrgId();
  await prisma.orgMember.create({ data: { orgId, userId: user.id, role: "ADMIN" } });
  await log(req, "USER_CREATE", "User", user.id, `Hesap açıldı: ${username} (${role})`);
  res.json({ success: true, user });
}));

router.patch("/users/:id", requireAnyRole(USER_MANAGE_ROLES), pa.requireRecentAuth, handle(async (req, res) => {
  const target = await prisma.user.findUnique({ where: { id: req.params.id }, select: USER_SELECT });
  if (!target) return fail(res, 404, "Hesap bulunamadı");
  if (!canManageRole(req.user, target.role)) return fail(res, 403, "Bu hesabı yalnız şirket sahibi düzenleyebilir");
  const data = {};
  const changes = [];
  if (req.body?.role !== undefined) {
    if (!ALL_ROLES.includes(req.body.role)) return fail(res, 400, "Geçersiz rol");
    if (!canManageRole(req.user, req.body.role)) return fail(res, 403, "Bu rolü yalnız şirket sahibi verebilir");
    if (target.id === req.user.id) return fail(res, 400, "Kendi rolünüzü değiştiremezsiniz");
    data.role = req.body.role; changes.push(`rol ${target.role} → ${req.body.role}`);
  }
  if (req.body?.isBanned !== undefined) {
    if (target.id === req.user.id) return fail(res, 400, "Kendi hesabınızı pasif yapamazsınız");
    data.isBanned = !!req.body.isBanned; changes.push(data.isBanned ? "pasif yapıldı" : "aktif yapıldı");
    data.tokenVersion = { increment: 1 }; // açık oturumlar kapanır
  }
  if (req.body?.password !== undefined) {
    { const p = pa.passwordProblem(String(req.body.password), target); if (p) return fail(res, 400, p); }
    await prisma.adminSession.updateMany({ where: { userId: target.id, revokedAt: null }, data: { revokedAt: new Date() } });
    data.password = await bcrypt.hash(String(req.body.password), 12);
    data.tokenVersion = { increment: 1 };
    changes.push("şifre sıfırlandı");
  }
  if (!changes.length) return fail(res, 400, "Değişiklik yok");
  // Son şirket sahibi düşürülemez/pasif yapılamaz
  if (target.role === ROLES.SUPER_ADMIN && (data.role && data.role !== ROLES.SUPER_ADMIN || data.isBanned)) {
    const owners = await prisma.user.count({ where: { role: ROLES.SUPER_ADMIN, isBanned: false } });
    if (owners <= 1) return fail(res, 409, "Son şirket sahibi hesabı değiştirilemez", "LAST_OWNER");
  }
  const user = await prisma.user.update({ where: { id: target.id }, data, select: USER_SELECT });
  await log(req, "USER_UPDATE", "User", target.id, `${target.username}: ${changes.join(", ")}`);
  res.json({ success: true, user });
}));

// ── Oyunlar ────────────────────────────────────────────────────────────────
router.get("/games", handle(async (req, res) => {
  res.json({ success: true, games: await prisma.game.findMany({ where: { isActive: true }, orderBy: { name: "asc" } }) });
}));
router.post("/games", superAdminOnly, handle(async (req, res) => {
  const name = str(req.body?.name, 60);
  if (name.length < 2) return fail(res, 400, "Oyun adı zorunlu");
  const game = await prisma.game.create({ data: { name, slug: await uniqueSlug("game", name) } });
  await log(req, "GAME_CREATE", "Game", game.id, `Oyun eklendi: ${name}`);
  res.json({ success: true, game });
}));

// ── Turnuvalar ─────────────────────────────────────────────────────────────
const T_SELECT = {
  id: true, name: true, slug: true, banner: true, description: true, status: true, startDate: true, endDate: true,
  maxSlots: true, isTeamBased: true, maxTeamSize: true, gameId: true, game: { select: { name: true } }, createdAt: true,
  prizePool: true, streamUrl: true, r7TournamentId: true,
};
const T_STATUSES = ["UPCOMING", "ONGOING", "COMPLETED", "CANCELLED"];

function tournamentData(body, partial) {
  const d = {};
  if (body.name !== undefined || !partial) {
    const name = str(body.name, 100);
    if (name.length < 3) throw Object.assign(new Error("Turnuva adı en az 3 karakter olmalı"), { status: 400 });
    d.name = name;
  }
  if (body.description !== undefined) d.description = str(body.description, 2000) || null;
  if (body.prizePool !== undefined) d.prizePool = str(body.prizePool, 80) || null;
  if (body.streamUrl !== undefined) {
    const u = str(body.streamUrl, 300);
    if (u && !/^https:\/\/[^\s"'<>]+$/.test(u)) throw Object.assign(new Error("Yayın adresi https:// ile başlamalı"), { status: 400 });
    d.streamUrl = u || null;
  }
  // R7'deki yayın turnuvasının kimliği (R7 panelinden ya da 4STAR panelindeki listeden seçilir)
  if (body.r7TournamentId !== undefined) {
    const v = str(body.r7TournamentId, 64);
    if (v && !/^[A-Za-z0-9-]{8,64}$/.test(v)) throw Object.assign(new Error("Geçersiz R7 turnuva kimliği"), { status: 400 });
    d.r7TournamentId = v || null;
  }
  if (body.startDate !== undefined || !partial) {
    const dt = new Date(body.startDate);
    if (Number.isNaN(dt.getTime())) throw Object.assign(new Error("Geçerli bir başlangıç tarihi girin"), { status: 400 });
    d.startDate = dt;
  }
  if (body.endDate !== undefined) {
    const dt = body.endDate ? new Date(body.endDate) : null;
    if (dt && Number.isNaN(dt.getTime())) throw Object.assign(new Error("Geçersiz bitiş tarihi"), { status: 400 });
    d.endDate = dt;
  }
  if (body.status !== undefined) {
    if (!T_STATUSES.includes(body.status)) throw Object.assign(new Error("Geçersiz durum"), { status: 400 });
    d.status = body.status;
  }
  if (body.maxSlots !== undefined) {
    const n = Number(body.maxSlots);
    if (!Number.isInteger(n) || n < 2 || n > 100) throw Object.assign(new Error("Takım sayısı 2-100 olmalı"), { status: 400 });
    d.maxSlots = n;
  }
  if (body.maxTeamSize !== undefined) {
    const n = Number(body.maxTeamSize);
    if (!Number.isInteger(n) || n < 1 || n > 8) throw Object.assign(new Error("Kadro 1-8 kişi olmalı"), { status: 400 });
    d.maxTeamSize = n;
  }
  if (body.banner !== undefined) {
    const b = imageUrl(body.banner);
    if (b === undefined) throw Object.assign(new Error("Görsel önce yüklenmeli"), { status: 400 });
    d.banner = b;
  }
  return d;
}

router.get("/tournaments", handle(async (req, res) => {
  const tournaments = await prisma.tournament.findMany({ select: T_SELECT, orderBy: { startDate: "desc" } });
  res.json({ success: true, tournaments });
}));

router.get("/tournaments/:id", handle(async (req, res) => {
  const t = await prisma.tournament.findUnique({ where: { id: req.params.id }, select: T_SELECT });
  if (!t) return fail(res, 404, "Turnuva bulunamadı");
  res.json({ success: true, tournament: t });
}));

router.post("/tournaments", requireAnyRole(TOURNAMENT_MANAGE_ROLES), handle(async (req, res) => {
  let data;
  try { data = tournamentData(req.body || {}, false); } catch (e) { return fail(res, e.status || 400, e.message); }
  const gameId = str(req.body?.gameId, 64);
  let game = gameId ? await prisma.game.findUnique({ where: { id: gameId } }) : await prisma.game.findFirst({ where: { isActive: true }, orderBy: { createdAt: "asc" } });
  // Boş kurulumda oyun kaydı yoksa 4STAR'ın tek oyunu açılır (site paneli oyun seçtirmez)
  if (!game && !gameId) game = await prisma.game.upsert({ where: { slug: "pubg-mobile" }, update: {}, create: { name: "PUBG Mobile", slug: "pubg-mobile" } });
  if (!game) return fail(res, 400, "Oyun bulunamadı");
  const t = await prisma.tournament.create({
    data: {
      ...data, gameId: game.id, slug: await uniqueSlug("tournament", data.name), organizationId: await getCompanyOrgId(),
      isTeamBased: true, publishState: "PUBLISHED", publishedAt: new Date(),
      // 4WOS'ta katılım/ödeme/doğrulama akışı yok; eski varsayılanları kapat
      requirePubgVerification: false, requireEmailVerification: false, autoWaitlistEnabled: false,
    },
    select: T_SELECT,
  });
  await log(req, "TOURNAMENT_CREATE", "Tournament", t.id, `Turnuva oluşturuldu: ${t.name}`);
  res.json({ success: true, tournament: t });
}));

router.patch("/tournaments/:id", requireAnyRole(TOURNAMENT_MANAGE_ROLES), handle(async (req, res) => {
  let data;
  try { data = tournamentData(req.body || {}, true); } catch (e) { return fail(res, e.status || 400, e.message); }
  if (!Object.keys(data).length) return fail(res, 400, "Değişiklik yok");
  const t = await prisma.tournament.update({ where: { id: req.params.id }, data, select: T_SELECT });
  await log(req, "TOURNAMENT_UPDATE", "Tournament", t.id, `Turnuva güncellendi: ${t.name} (${Object.keys(data).join(", ")})`);
  res.json({ success: true, tournament: t });
}));

// Silme yerine iptal: denetim kaydı ve site geçmişi korunur.
router.post("/tournaments/:id/cancel", requireAnyRole(TOURNAMENT_MANAGE_ROLES), handle(async (req, res) => {
  const reason = str(req.body?.reason, 300);
  const t = await prisma.tournament.update({ where: { id: req.params.id }, data: { status: "CANCELLED", cancelledAt: new Date(), cancelReason: reason || null }, select: T_SELECT });
  await log(req, "TOURNAMENT_CANCEL", "Tournament", t.id, `Turnuva iptal edildi: ${t.name}${reason ? ` — ${reason}` : ""}`);
  res.json({ success: true, tournament: t });
}));

// ── Takımlar (şirketin kalıcı takım kayıtları: ad, kısaltma, logo, ülke) ──
// Oyuncular maç kadrosunda girilir (yayın motoru: Kadro / Slotlar).
const TEAM_SELECT = { id: true, name: true, slug: true, tag: true, logo: true, country: true, isActive: true, createdAt: true };
router.get("/teams", handle(async (req, res) => {
  const q = str(req.query.q, 40);
  const teams = await prisma.team.findMany({
    where: { ...(req.query.all === "1" ? {} : { isActive: true }), ...(q ? { OR: [{ name: { contains: q } }, { tag: { contains: q } }] } : {}) },
    select: TEAM_SELECT, orderBy: { name: "asc" }, take: 1000,
  });
  res.json({ success: true, teams });
}));

function teamData(body, partial) {
  const d = {};
  if (body.name !== undefined || !partial) {
    const name = str(body.name, 60);
    if (name.length < 2) throw Object.assign(new Error("Takım adı en az 2 karakter olmalı"), { status: 400 });
    d.name = name;
  }
  if (body.tag !== undefined) d.tag = str(body.tag, 12).replace(/\s+/g, "") || null;
  if (body.country !== undefined) {
    const c = str(body.country, 2).toUpperCase();
    if (c && !/^[A-Z]{2}$/.test(c)) throw Object.assign(new Error("Ülke kodu iki harf olmalı (TR, DE…)"), { status: 400 });
    d.country = c || null;
  }
  if (body.logo !== undefined) {
    const l = imageUrl(body.logo);
    if (l === undefined) throw Object.assign(new Error("Logo önce yüklenmeli"), { status: 400 });
    d.logo = l;
  }
  if (body.isActive !== undefined) d.isActive = !!body.isActive;
  return d;
}

router.post("/teams", requireAnyRole(BROADCAST_MANAGE_ROLES), handle(async (req, res) => {
  let data;
  try { data = teamData(req.body || {}, false); } catch (e) { return fail(res, e.status || 400, e.message); }
  const team = await prisma.team.create({ data: { ...data, slug: await uniqueSlug("team", data.name) }, select: TEAM_SELECT });
  await log(req, "TEAM_CREATE", "Team", team.id, `Takım eklendi: ${team.name}`);
  res.json({ success: true, team });
}));

router.patch("/teams/:id", requireAnyRole(BROADCAST_MANAGE_ROLES), handle(async (req, res) => {
  let data;
  try { data = teamData(req.body || {}, true); } catch (e) { return fail(res, e.status || 400, e.message); }
  if (!Object.keys(data).length) return fail(res, 400, "Değişiklik yok");
  const team = await prisma.team.update({ where: { id: req.params.id }, data, select: TEAM_SELECT });
  await log(req, "TEAM_UPDATE", "Team", team.id, `Takım güncellendi: ${team.name} (${Object.keys(data).join(", ")})`);
  res.json({ success: true, team });
}));

// ── Görsel yükleme (turnuva afişi, takım logosu) ───────────────────────────
router.post("/upload", requireAnyRole(BROADCAST_MANAGE_ROLES), makeUpload(5 * 1024 * 1024).single("image"), handle(async (req, res) => {
  if (!req.file) return fail(res, 400, "Dosya seçilmedi");
  if (!checkMimeType(req.file.path, ["jpg", "png", "webp"])) { safeDelete(req.file.path); return fail(res, 400, "Yalnız PNG, JPG ya da WEBP yüklenebilir"); }
  const scan = await scanForMalware(req.file.path);
  if (scan.infected) { safeDelete(req.file.path); return fail(res, 400, "Dosya güvenlik taramasından geçemedi"); }
  res.json({ success: true, url: `/uploads/images/${req.file.filename}` });
}));

// ── Denetim kaydı ─────────────────────────────────────────────────────────
// Genel kayıt yalnız yöneticilere açık. Tek bir turnuva/maçın yayın kaydı (entity + entityId,
// yayın panelindeki "Kayıtlar" bölümü) yayın ekibine de açık; IP o görünümde verilmez.
const AUDIT_ENTITIES = ["Tournament", "BroadcastMatch"];
router.get("/audit-log", requireAnyRole(BROADCAST_MANAGE_ROLES), handle(async (req, res) => {
  const entity = str(req.query.entity, 40);
  const entityId = str(req.query.entityId, 64);
  const scoped = !!(entity && entityId);
  if (scoped && !AUDIT_ENTITIES.includes(entity)) return fail(res, 400, "Geçersiz kayıt türü");
  const isManager = USER_MANAGE_ROLES.includes(req.user.role);
  if (!scoped && !isManager) return fail(res, 403, "Genel kayıt yalnız yöneticilere açık");
  const take = Math.min(200, Math.max(1, Number(req.query.limit) || 100));
  const before = req.query.before ? new Date(String(req.query.before)) : null;
  const where = {
    ...(before && !Number.isNaN(before.getTime()) ? { createdAt: { lt: before } } : {}),
    ...(scoped ? { entity, entityId } : {}),
  };
  const rows = await prisma.adminLog.findMany({
    where, orderBy: { createdAt: "desc" }, take,
    select: {
      id: true, action: true, entity: true, entityId: true, detail: true, before: true, after: true, createdAt: true,
      ...(isManager ? { ip: true } : {}), admin: { select: { username: true } },
    },
  });
  res.json({ success: true, rows, logs: rows });
}));

module.exports = router;
