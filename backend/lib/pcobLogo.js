// 2026-12-31 — PCOB takım logo paketi: TeamLogoAndColor.ini + her takım için 4 boyutta PNG logo.
// Biçim, Tencent'in "PUBGM PCOB Guidelines" belgesindeki 13. bölümden ("Display team logos") alındı:
//   [/Script/ShadowTrackerExtra.FCustomTeamLogoAndColor]
//   EnableTeamLogoAndColor=1
//   TeamLogoAndColor=(TeamNo=1,TeamName=AAA,TeamLogoPath=c:/logo/001.png,TeamColorR=..,..,CornerMarkPath=,fin)
//   Logolar: 001.png (256), 001_64.png, 001_128.png, 001_256.png. İsteğe bağlı KillInfoPath, TeamLogoPath ile
//   TeamColorR arasına yazılır (öldürme akışında bayrak yerine takım logosu).
// Belge KillInfoPath için boyut vermiyor; burada 64 piksellik logo kullanılır (bizim seçimimiz).
const fs = require("fs");
const path = require("path");
const sharp = require("sharp");
const yazl = require("yazl");

const UPLOADS = path.join(__dirname, "../uploads");
const MAX_TEAMS = 25; // belgedeki örnek 25 takıma kadar
const SIZES = [["", 256], ["_64", 64], ["_128", 128], ["_256", 256]];

const pad = (n) => String(n).padStart(3, "0");
// ini satırını bozacak karakterler çıkarılır: virgül, parantez, eşittir, satır sonu
const iniName = (s) => String(s || "").replace(/[,()=\r\n\t]/g, " ").replace(/\s+/g, " ").trim().slice(0, 32) || "TEAM";
// Logo klasörü: Windows yolu, ileri eğik çizgiyle, sonda "/" (belgedeki örnek: c:/logo/)
function cleanDir(d) {
  let s = String(d || "c:/logo/").trim().replace(/\\/g, "/");
  if (!/^[A-Za-z]:\/[A-Za-z0-9_\-./ ]*$/.test(s)) s = "c:/logo/";
  return s.endsWith("/") ? s : s + "/";
}
function rgb(hex, fallback) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ""));
  const h = m ? m[1] : fallback;
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
}

function logoFile(url) {
  // Yalnız kendi yüklemelerimiz: /uploads/images/<dosya>
  const m = /^\/uploads\/(images\/[A-Za-z0-9_.-]+\.(png|jpe?g|webp))$/i.exec(String(url || ""));
  if (!m) return null;
  const p = path.join(UPLOADS, m[1]);
  return p.startsWith(UPLOADS) && fs.existsSync(p) ? p : null;
}

// Logosu olmayan takım için baş harflerle sade bir logo (altın zemin, lacivert yazı)
function placeholderSvg(name) {
  const letters = iniName(name).replace(/[^A-Za-z0-9ÇĞİÖŞÜçğıöşü]/g, "").slice(0, 3).toLocaleUpperCase("tr-TR") || "4S";
  const esc = letters.replace(/[&<>]/g, "");
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" rx="40" fill="#0B1124"/><circle cx="128" cy="128" r="104" fill="none" stroke="#D4A22E" stroke-width="8"/><text x="128" y="150" font-family="Arial, sans-serif" font-size="${esc.length > 2 ? 64 : 84}" font-weight="700" fill="#F2CD55" text-anchor="middle">${esc}</text></svg>`);
}

async function renderLogos(src) {
  const out = {};
  for (const [suffix, size] of SIZES) {
    out[suffix] = await sharp(src, { density: 300 }).resize(size, size, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
  }
  return out;
}

// teams: [{ no, name, logoUrl, color, playerColor }] — no: 1..25 (PCOB takım numarası)
async function buildPackage({ teams, logoDir, killFeed }) {
  if (!Array.isArray(teams) || !teams.length) throw Object.assign(new Error("En az bir takım seçin"), { status: 400 });
  if (teams.length > MAX_TEAMS) throw Object.assign(new Error(`En fazla ${MAX_TEAMS} takım`), { status: 400 });
  const nos = new Set();
  for (const t of teams) {
    if (!Number.isInteger(t.no) || t.no < 1 || t.no > MAX_TEAMS) throw Object.assign(new Error("Takım numarası 1 ile 25 arasında olmalı"), { status: 400 });
    if (nos.has(t.no)) throw Object.assign(new Error(`${t.no} numarası iki kez kullanıldı`), { status: 400 });
    nos.add(t.no);
  }
  const dir = cleanDir(logoDir);
  const zip = new yazl.ZipFile();
  const lines = ["[/Script/ShadowTrackerExtra.FCustomTeamLogoAndColor]", "EnableTeamLogoAndColor=1"];
  const missing = [];
  for (const t of [...teams].sort((a, b) => a.no - b.no)) {
    const id = pad(t.no);
    const file = logoFile(t.logoUrl);
    if (!file) missing.push(t.name);
    const imgs = await renderLogos(file || placeholderSvg(t.name));
    for (const [suffix] of SIZES) zip.addBuffer(imgs[suffix], `logo/${id}${suffix}.png`);
    const [tr, tg, tb] = rgb(t.color, "D4A22E");
    const [pr, pg, pb] = rgb(t.playerColor || t.color, "D4A22E");
    lines.push(`TeamLogoAndColor=(TeamNo=${t.no},TeamName=${iniName(t.name)},TeamLogoPath=${dir}${id}.png,`
      + (killFeed ? `KillInfoPath=${dir}${id}_64.png,` : "")
      + `TeamColorR=${tr},TeamColorG=${tg},TeamColorB=${tb},TeamColorA=255,PlayerColorR=${pr},PlayerColorG=${pg},PlayerColorB=${pb},PlayerColorA=255,CornerMarkPath=,fin)`);
  }
  const ini = lines.join("\r\n") + "\r\n";
  // UTF-8 BOM: oyun motoru Türkçe harfleri BOM varsa doğru okur
  zip.addBuffer(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(ini, "utf8")]), "TeamLogoAndColor.ini");
  zip.addBuffer(Buffer.from(readme(dir, teams.length, killFeed, missing), "utf8"), "OKU-BENI.txt");
  zip.end();
  const chunks = [];
  for await (const c of zip.outputStream) chunks.push(c);
  return { buffer: Buffer.concat(chunks), ini, missing };
}

function readme(dir, count, killFeed, missing) {
  return [
    "4STAR - PCOB takim logo paketi",
    "",
    `Takim sayisi: ${count}`,
    "",
    "KURULUM (her PCOB bilgisayarinda ayni sekilde yapilmali):",
    `1. "logo" klasorunun ICINDEKI dosyalari ${dir.replace(/\//g, "\\")} klasorune kopyalayin.`,
    "   (Klasor yoksa olusturun. Dosya adlari 001.png, 001_64.png ... seklinde kalmali.)",
    "2. PCOB'u yonetici olarak acin (Client.bat), Ctrl+F ile \"iniconfigpath\" aratin,",
    "   gosterilen klasore gidin.",
    "3. TeamLogoAndColor.ini dosyasini o klasore kopyalayin (varsa uzerine yazin).",
    "4. PCOB'u yeniden baslatin.",
    "",
    "Takim numarasi (TeamNo), oyundaki takim numarasiyla ayni olmali.",
    killFeed ? "Oldurme akisinda bayrak yerine takim logosu gosterilir (KillInfoPath)." : "",
    missing.length ? `Logosu olmayan takimlar icin bas harflerle gecici logo konuldu: ${missing.join(", ")}` : "",
    "",
    "Not: Belgeye gore takim/oyuncu rengi ozelligi PCOB'un bazi surumlerinde henuz calismiyor.",
  ].filter((l, i, a) => l !== "" || a[i - 1] !== "").join("\r\n") + "\r\n";
}

module.exports = { buildPackage, cleanDir, iniName, MAX_TEAMS };
