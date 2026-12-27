// 4WOS yayın motoru — yüklenen görseller (2026-12-15, kullanıcı seçimi f4 + e1).
//
//  - Kadro ekranından yüklenen her görsel BroadcastLogo'ya kaydedilir:
//      TEAM_LOGO    → logo kütüphanesi (başka turnuvalarda da seçilir)
//      PLAYER_PHOTO → oyuncu fotoğrafı (kütüphanede görünmez)
//      KEY_ART      → "Yayın başlıyor" ana görseli
//  - Dosya YALNIZ şu durumda silinir: kaydı bizde (BroadcastLogo) olan, kütüphanede
//    tutulmayan (TEAM_LOGO değil ya da kütüphaneden kaldırılmış) ve hiçbir yerde
//    kullanılmayan görsel. Sitenin başka yerlerinin yüklediği dosyalara dokunulmaz.
const fs = require("fs");
const path = require("path");
const prisma = require("./prisma");
const logger = require("./logger");

const UPLOAD_DIR = path.join(__dirname, "..", "uploads", "images");
// 2026-12-16 — "Yayın başlıyor" arka plan videoları ayrı klasörde (STARTING_VIDEO)
const VIDEO_DIR = path.join(__dirname, "..", "uploads", "videos");
const KINDS = new Set(["TEAM_LOGO", "PLAYER_PHOTO", "KEY_ART", "MAP_IMAGE", "STARTING_VIDEO", "SPONSOR_LOGO"]);

async function registerUpload({ url, name, kind, organizationId, createdBy }) {
  const k = KINDS.has(kind) ? kind : "TEAM_LOGO";
  const clean = String(name || "").replace(/\.[a-z0-9]+$/i, "").replace(/[^\p{L}\p{N} _.-]/gu, "").trim().slice(0, 60) || "Logo";
  return prisma.broadcastLogo.create({ data: { url, name: clean, kind: k, organizationId: organizationId || null, createdBy } });
}

// Görsel hâlâ bir yerde kullanılıyor mu (yayın tabloları + site takım logosu + sponsor/varlık)?
async function isReferenced(url) {
  if (!url) return false;
  const checks = await Promise.all([
    prisma.broadcastMatchTeam.count({ where: { logoUrlSnapshot: url } }),
    prisma.broadcastGuestTeam.count({ where: { logoUrl: url } }),
    prisma.broadcastMatchPlayer.count({ where: { photoUrl: url } }),
    prisma.broadcastTheme.count({ where: { keyArtUrl: url } }),
    prisma.broadcastTheme.count({ where: { startingVideoUrl: url } }),
    prisma.broadcastTheme.count({ where: { startingScreenJson: { contains: `"${url}"` } } }), // yayın başlıyor sponsor logoları
    prisma.broadcastTheme.count({ where: { mapImagesJson: { contains: `"${url}"` } } }), // 2026-12-16 harita fotoğrafları
    prisma.broadcastAsset.count({ where: { url } }),
    prisma.tournament.count({ where: { banner: url, OR: [{ broadcastOnly: true }, { broadcastOnly: false }] } }), // gizli yayın turnuvasının logosu
    prisma.broadcastSlotBoard.count({ where: { sharedJson: { contains: `"${url}"` } } }), // odaya paylaşılmış slot listesi
    prisma.team.count({ where: { logo: url } }),
    prisma.broadcastSponsor.count({ where: { OR: [{ logoUrl: url }, { bannerUrl: url }, { productImageUrl: url }] } }).catch(() => 0),
    // geri alınabilir değişiklik (7 gün) görseli hâlâ gösterebilir
    prisma.broadcastUndoAction.count({ where: { undoneAt: null, createdAt: { gt: new Date(Date.now() - 7 * 24 * 3600e3) }, payloadJson: { contains: url } } }),
  ]);
  return checks.some((n) => n > 0);
}

function deleteFile(url) {
  const m = /^\/uploads\/(images|videos)\/([A-Za-z0-9._-]+)$/.exec(url || "");
  if (!m) return false;
  const p = path.join(m[1] === "videos" ? VIDEO_DIR : UPLOAD_DIR, m[2]);
  try { if (fs.existsSync(p)) { fs.unlinkSync(p); return true; } } catch (e) { logger.warn?.(`broadcastMedia: silinemedi ${p}: ${e.message}`); }
  return false;
}

// Değiştirilen/silinen görseli, artık hiçbir yerde kullanılmıyorsa ve kütüphanede
// tutulmuyorsa siler. Hata işlemi durdurmaz (temizlik ikincil iş).
async function releaseIfUnused(url) {
  try {
    if (!url) return false;
    const row = await prisma.broadcastLogo.findUnique({ where: { url } });
    if (!row) return false; // bizim kaydımız değil → dokunma
    if (row.kind === "TEAM_LOGO" && !row.hidden) return false; // kütüphanede duruyor
    if (await isReferenced(url)) return false;
    deleteFile(url);
    await prisma.broadcastLogo.delete({ where: { id: row.id } }).catch(() => {});
    return true;
  } catch (e) {
    logger.warn?.(`broadcastMedia.releaseIfUnused: ${e.message}`);
    return false;
  }
}

// Değişiklik anında silmek yerine kısa bir gecikmeyle bakılır: bu arada "Geri al"
// kaydı yazılmış olur ve isReferenced onu da kullanım sayar (geri alınınca görsel
// yerinde olsun). Sunucu yeniden başlarsa kuyruk kaybolur; düzenli temizlik yakalar.
const pending = new Set();
let timer = null;
function releaseLater(url) {
  if (!url) return;
  pending.add(url);
  if (timer) return;
  timer = setTimeout(() => { timer = null; flushPending().catch(() => {}); }, Number(process.env.BROADCAST_MEDIA_RELEASE_MS || 15000));
  timer.unref?.();
}
async function flushPending() {
  const list = [...pending];
  pending.clear();
  if (timer) { clearTimeout(timer); timer = null; }
  let n = 0;
  for (const u of list) if (await releaseIfUnused(u)) n++;
  return n;
}

// Düzenli temizlik: 1 günden eski, kütüphanede olmayan ve kullanılmayan kayıtlı görseller.
async function cleanupOrphans() {
  const rows = await prisma.broadcastLogo.findMany({
    where: { createdAt: { lt: new Date(Date.now() - 24 * 3600e3) }, OR: [{ kind: { not: "TEAM_LOGO" } }, { hidden: true }] },
    select: { url: true },
    take: 500,
  });
  let removed = 0;
  for (const r of rows) if (await releaseIfUnused(r.url)) removed++;
  return removed;
}

// Logo kütüphanesi: organizasyonun logoları; organizasyonsuz (platform) turnuvada
// yükleyen kişinin kendi logoları.
async function listLibrary({ organizationId, userId, q }) {
  const where = { kind: "TEAM_LOGO", hidden: false, ...(organizationId ? { organizationId } : { organizationId: null, createdBy: userId }) };
  if (q) where.name = { contains: String(q).slice(0, 40) };
  return prisma.broadcastLogo.findMany({ where, orderBy: { createdAt: "desc" }, take: 300, select: { id: true, name: true, url: true, createdAt: true } });
}

async function renameLogo(id, name, scope) {
  const row = await prisma.broadcastLogo.findUnique({ where: { id } });
  if (!row || !inScope(row, scope)) return null;
  const clean = String(name || "").trim().slice(0, 60);
  if (!clean) return null;
  return prisma.broadcastLogo.update({ where: { id }, data: { name: clean } });
}

// Kütüphaneden kaldır: kullanılıyorsa yalnız gizlenir (yayın bozulmaz), değilse dosya da silinir.
async function removeFromLibrary(id, scope) {
  const row = await prisma.broadcastLogo.findUnique({ where: { id } });
  if (!row || !inScope(row, scope)) return null;
  await prisma.broadcastLogo.update({ where: { id }, data: { hidden: true } });
  const deleted = await releaseIfUnused(row.url);
  return { deleted };
}

function inScope(row, { organizationId, userId }) {
  return organizationId ? row.organizationId === organizationId : (row.organizationId === null && row.createdBy === userId);
}

module.exports = { registerUpload, isReferenced, releaseIfUnused, releaseLater, flushPending, cleanupOrphans, listLibrary, renameLogo, removeFromLibrary, UPLOAD_DIR, VIDEO_DIR };
