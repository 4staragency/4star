// 2026-12-29 — Sitede üyelerin yüklediği ama hiçbir kayıtta kullanılmayan görselleri temizler.
// Yalnız "uye_" önekli dosyalara dokunur (panel yüklemeleri img_ önekli, hiç silinmez).
// 48 saatten yeni dosyalar beklenir (üye formu doldururken yüklediği görsel silinmesin).
const fs = require("fs");
const path = require("path");
const prisma = require("./prisma");
const logger = require("./logger");

const DIR = path.join(__dirname, "../uploads/images");
const MIN_AGE_MS = 48 * 3600e3;
const EVERY_MS = 6 * 3600e3;

async function referencedText() {
  const [teams, players, sponsors, news, gallery, settings] = await Promise.all([
    prisma.siteTeam.findMany({ select: { logoUrl: true, bannerUrl: true } }),
    prisma.sitePlayer.findMany({ select: { photoUrl: true } }),
    prisma.siteSponsor.findMany({ select: { logoUrl: true } }),
    prisma.siteNews.findMany({ select: { coverUrl: true, body: true } }),
    prisma.siteGalleryItem.findMany({ select: { url: true } }),
    prisma.siteSetting.findMany({ select: { value: true } }),
  ]);
  return [teams.flatMap((t) => [t.logoUrl, t.bannerUrl]), players.map((p) => p.photoUrl), sponsors.map((s) => s.logoUrl),
    news.flatMap((n) => [n.coverUrl, n.body]), gallery.map((g) => g.url), settings.map((s) => s.value)].flat().filter(Boolean).join("\n");
}

async function cleanOnce() {
  if (!fs.existsSync(DIR)) return 0;
  const files = fs.readdirSync(DIR).filter((f) => f.startsWith("uye_"));
  if (!files.length) return 0;
  const refs = await referencedText();
  let n = 0;
  for (const f of files) {
    const p = path.join(DIR, f);
    try {
      if (Date.now() - fs.statSync(p).mtimeMs < MIN_AGE_MS) continue;
      if (refs.includes(f)) continue;
      fs.unlinkSync(p); n++;
    } catch { /* dosya o an silinmiş olabilir */ }
  }
  if (n) logger.info(`Görsel temizliği: kullanılmayan ${n} üye görseli silindi`);
  return n;
}

function start() {
  const run = () => cleanOnce().catch((e) => logger.warn(`Görsel temizliği çalışmadı: ${e.message}`));
  setTimeout(run, 10 * 60e3).unref();
  setInterval(run, EVERY_MS).unref();
}

module.exports = { start, cleanOnce };
