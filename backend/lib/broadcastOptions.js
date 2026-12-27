// 4WOS yayın motoru — yayın seçenekleri (2026-12-15, kullanıcı seçimi).
// BroadcastTheme satırında durur ama tema sürümlerine girmez.
//   overlayLang        "tr" | "en"  (f5)  — OBS ekranlarının sabit yazıları
//   keyArtUrl          "Yayın başlıyor" ana görseli (g8)
//   soundEnabled       sahne sesleri (b4) — yalnız master linkinde çalar
//   scenePlaylist      maç bitince sırayla gösterilecek sahneler (b1)
//   publicResults      herkese açık canlı sonuç sayfası (c1)
//   showWinProbability son 4 takımda WWCD olasılık kartları (g2, TAHMİN)
//   predictionStrip    izleyici tahmin şeridi (c2)
const prisma = require("./prisma");
const { BroadcastScoreEngineError: E } = require("./broadcastScoreEngine");

const LANGS = ["tr", "en"];
// Akışta kullanılabilecek tam ekran sahneler (sceneMeta ile aynı anahtarlar)
// anahtarlar overlay sahne rotalarıyla AYNI olmalı (frontend sceneMeta.js)
const PLAYLIST_SCENES = ["wwcd", "match-ranking", "overall-ranking", "top-eliminator", "damage-dealers", "team-spotlight", "highlight", "mvp", "endgame", "full-map", "starting", "live", "leaderboard", "sampiyon", "ara", "kapanis", "gun-ozeti", "karsilastir", "asamalar", "eleme-grafigi", "lig"];

// 2026-12-16 — harita fotoğrafları (kullanıcı: "Miramar'ın kendi fotoğrafını ekleyeceğiz").
// Anahtar = harita adı (maçın mapName'iyle büyük/küçük harf duyarsız eşlenir), değer = görsel.
const IMG_RE = /^\/uploads\/images\/[A-Za-z0-9._-]+$/;
const HTTPS_RE = /^https:\/\/[^\s"'<>]{4,400}$/;
// büyük/küçük ve I/İ/ı farkı yok sayılır ("MIRAMAR" = "Miramar" = "miramar")
const normMap = (s) => String(s || "").trim().replace(/[İIı]/g, "i").toLowerCase();
const validImg = (u) => typeof u === "string" && (IMG_RE.test(u) || HTTPS_RE.test(u));
function parseMapImages(s) {
  try {
    const o = JSON.parse(s || "{}");
    return o && typeof o === "object" && !Array.isArray(o) ? o : {};
  } catch { return {}; }
}
function cleanMapImages(v) {
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new E(400, "Harita fotoğrafları nesne olmalı");
  const out = {};
  const seen = new Set();
  for (const [k, u] of Object.entries(v)) {
    const name = String(k || "").trim();
    if (!name || name.length > 40) throw new E(400, "Harita adı 1-40 karakter olmalı");
    const low = normMap(name);
    if (seen.has(low)) throw new E(400, `"${name}" iki kez yazılmış`);
    seen.add(low);
    if (u === null || u === "") { out[name] = null; continue; }
    if (!validImg(u)) throw new E(400, `"${name}" için görsel adresi geçersiz`);
    out[name] = u;
  }
  if (Object.keys(out).length > 24) throw new E(400, "En fazla 24 harita");
  return out;
}

function shape(t) {
  let playlist = [];
  try { playlist = JSON.parse(t?.scenePlaylistJson || "[]"); } catch { playlist = []; }
  return {
    mapImages: parseMapImages(t?.mapImagesJson),
    overlayLang: t?.overlayLang || "tr",
    keyArtUrl: t?.keyArtUrl || null,
    soundEnabled: !!t?.soundEnabled,
    scenePlaylist: Array.isArray(playlist) ? playlist : [],
    publicResults: !!t?.publicResults,
    showWinProbability: !!t?.showWinProbability,
    predictionStrip: !!t?.predictionStrip,
    startingVideoUrl: t?.startingVideoUrl || null,
    startingVideoDim: t?.startingVideoDim ?? 55,
    startingVideoSound: !!t?.startingVideoSound,
    startingScreen: parseStartingScreen(t?.startingScreenJson),
    leaderboard: parseLeaderboard(t?.leaderboardJson),
    extraScreens: require("./broadcastExtraScreens").parseExtraScreens(t?.extraScreensJson), // 2026-12-21
  };
}

// 2026-12-16 — "Yayın başlıyor" ekranının düzenlenebilir içeriği (kullanıcı: "başka sponsor, başka
// yazı koyabileyim"). Boş yazı = ekranın varsayılanı (dil seçimine göre). Kaydederken HEPSİ birlikte
// gönderilir (tam değiştirme → geri al basit kalır).
const SOCIAL_PLATFORMS = ["YOUTUBE", "TWITCH", "KICK", "TIKTOK", "INSTAGRAM", "X", "DISCORD", "FACEBOOK", "WEB"];
const SCREEN_SECTIONS = ["clock", "nextLabel", "subtitle", "countdown", "info", "teams", "program", "ticker", "sponsors", "socials", "marquee"];
const SCREEN_TEXTS = { title: 40, subtitle: 90, nextLabel: 32, soonText: 24, marquee: 40, tickerLabel: 18, sponsorLabel: 24, hashtag: 32 };
const DEFAULT_SCREEN = {
  title: "", subtitle: "", nextLabel: "", soonText: "", marquee: "", tickerLabel: "", sponsorLabel: "", hashtag: "",
  ticker: [], sponsors: [], socials: [], sponsorSeconds: 8,
  show: Object.fromEntries(SCREEN_SECTIONS.map((k) => [k, true])),
};
const oneLine = (v, max, what) => {
  if (v === undefined || v === null) return "";
  if (typeof v !== "string") throw new E(400, `${what} yazı olmalı`);
  const s = v.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  if (s.length > max) throw new E(400, `${what} en fazla ${max} karakter olabilir`);
  return s;
};
function parseStartingScreen(s) {
  let o = {};
  try { o = JSON.parse(s || "{}") || {}; } catch { o = {}; }
  return { ...DEFAULT_SCREEN, ...o, show: { ...DEFAULT_SCREEN.show, ...(o.show || {}) } };
}
function cleanStartingScreen(v) {
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new E(400, "Ekran ayarları nesne olmalı");
  const out = { ...DEFAULT_SCREEN };
  const names = { title: "Başlık", subtitle: "Alt başlık", nextLabel: "Üst etiket", soonText: "Sayaç yoksa yazı", marquee: "Arka plan yazısı", tickerLabel: "Şerit etiketi", sponsorLabel: "Sponsor etiketi", hashtag: "Etiket (hashtag)" };
  for (const [k, max] of Object.entries(SCREEN_TEXTS)) out[k] = oneLine(v[k], max, names[k]);
  if (v.ticker !== undefined) {
    if (!Array.isArray(v.ticker) || v.ticker.length > 10) throw new E(400, "Duyuru şeridinde en fazla 10 satır olabilir");
    out.ticker = v.ticker.map((t, i) => oneLine(t, 140, `${i + 1}. duyuru`)).filter(Boolean);
  }
  if (v.sponsors !== undefined) {
    if (!Array.isArray(v.sponsors) || v.sponsors.length > 8) throw new E(400, "En fazla 8 sponsor eklenebilir");
    out.sponsors = v.sponsors.map((s, i) => {
      const name = oneLine(s?.name, 40, `${i + 1}. sponsorun adı`);
      const logoUrl = s?.logoUrl ? String(s.logoUrl) : null;
      if (logoUrl && !validImg(logoUrl)) throw new E(400, `${i + 1}. sponsorun logo adresi geçersiz`);
      if (!name && !logoUrl) return null;
      return { name, logoUrl };
    }).filter(Boolean);
  }
  if (v.socials !== undefined) {
    if (!Array.isArray(v.socials) || v.socials.length > 6) throw new E(400, "En fazla 6 sosyal medya hesabı eklenebilir");
    out.socials = v.socials.map((s, i) => {
      const platform = String(s?.platform || "").toUpperCase();
      if (!SOCIAL_PLATFORMS.includes(platform)) throw new E(400, `${i + 1}. hesabın platformu geçersiz`);
      const handle = oneLine(s?.handle, 40, `${i + 1}. hesap adı`);
      return handle ? { platform, handle } : null;
    }).filter(Boolean);
  }
  if (v.sponsorSeconds !== undefined) {
    const n = Math.round(Number(v.sponsorSeconds));
    if (!Number.isFinite(n) || n < 3 || n > 60) throw new E(400, "Sponsor değişim süresi 3-60 sn olmalı");
    out.sponsorSeconds = n;
  }
  out.show = { ...DEFAULT_SCREEN.show };
  if (v.show !== undefined) {
    if (!v.show || typeof v.show !== "object") throw new E(400, "Bölüm ayarları nesne olmalı");
    for (const k of SCREEN_SECTIONS) if (v.show[k] !== undefined) out.show[k] = !!v.show[k];
  }
  return out;
}
const screenImageUrls = (s) => (parseStartingScreen(s).sponsors || []).map((x) => x.logoUrl).filter(Boolean);

// 2026-12-16 — puan tablosu ayarları (kullanıcı: "puan tablosunu daha profesyonel, premium ve düzenlenebilir yap").
// Hem "Puan tablosu" sahnesi hem canlı maç ekranının sağındaki tablo (applyLive) okur. Tam değiştirme ile kaydedilir.
const LB_COLS = ["logo", "alive", "kills", "place", "flag"];
const DEFAULT_LB = {
  title: "",            // boş = "CANLI SIRALAMA"
  layout: "full",       // "Puan tablosu" sahnesi: full = tam ekran, side = oyun üstünde yan panel
  side: "right",        // yan panel hangi kenarda (canlı maç ekranı da)
  top: 200,             // yan panelin üstten uzaklığı (px, 1080 tuvalde)
  size: 100,            // yan panel boyutu (%)
  rows: 16,             // yan panelde en fazla kaç takım
  eliminated: "dim",    // dim = soluk, bottom = sona taşı, hide = gizle
  nameMode: "name",     // name = takım adı, tag = kısaltma
  highlightTop: 3,      // ilk N sıra vurgulu
  cols: { logo: true, alive: true, kills: true, place: false, flag: false },
  showSponsor: true,    // "leaderboard" yerleşimli sponsor tablonun altında
  applyLive: true,      // canlı maç ekranının sağındaki tablo da bu ayarlarla çizilsin
};
const LB_ENUMS = { layout: ["full", "side"], side: ["right", "left"], eliminated: ["dim", "bottom", "hide"], nameMode: ["name", "tag"] };
const LB_RANGES = { top: [40, 700, "Üstten uzaklık"], size: [70, 150, "Boyut"], rows: [4, 25, "Satır sayısı"], highlightTop: [0, 5, "Vurgulu sıra sayısı"] };
function parseLeaderboard(s) {
  let o = {};
  try { o = JSON.parse(s || "{}") || {}; } catch { o = {}; }
  return { ...DEFAULT_LB, ...o, cols: { ...DEFAULT_LB.cols, ...(o.cols || {}) } };
}
function cleanLeaderboard(v) {
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new E(400, "Puan tablosu ayarları nesne olmalı");
  const out = { ...DEFAULT_LB, cols: { ...DEFAULT_LB.cols } };
  out.title = oneLine(v.title, 32, "Başlık");
  for (const [k, list] of Object.entries(LB_ENUMS)) {
    if (v[k] === undefined) continue;
    if (!list.includes(v[k])) throw new E(400, `Geçersiz seçim: ${k}`);
    out[k] = v[k];
  }
  for (const [k, [min, max, name]] of Object.entries(LB_RANGES)) {
    if (v[k] === undefined) continue;
    const n = Math.round(Number(v[k]));
    if (!Number.isFinite(n) || n < min || n > max) throw new E(400, `${name} ${min}-${max} arası olmalı`);
    out[k] = n;
  }
  if (v.cols !== undefined) {
    if (!v.cols || typeof v.cols !== "object" || Array.isArray(v.cols)) throw new E(400, "Sütun ayarları nesne olmalı");
    for (const k of LB_COLS) if (v.cols[k] !== undefined) out.cols[k] = !!v.cols[k];
  }
  for (const k of ["showSponsor", "applyLive"]) if (v[k] !== undefined) out[k] = !!v[k];
  return out;
}

// 2026-12-16 — arka plan videosu: yalnız bizim yüklediğimiz dosya ya da doğrudan https video adresi
const VIDEO_RE = /^\/uploads\/videos\/[A-Za-z0-9._-]+\.(mp4|webm)$/;
const HTTPS_VIDEO_RE = /^https:\/\/[^\s"'<>]{4,400}\.(mp4|webm)(\?[^\s"'<>]*)?$/i;
const validVideo = (u) => typeof u === "string" && (VIDEO_RE.test(u) || HTTPS_VIDEO_RE.test(u));

async function get(tournamentId) {
  return shape(await prisma.broadcastTheme.findUnique({ where: { tournamentId } }));
}

function cleanPlaylist(v) {
  if (!Array.isArray(v)) throw new E(400, "Sahne akışı liste olmalı");
  if (v.length > 8) throw new E(400, "Sahne akışında en fazla 8 adım olabilir");
  return v.map((s, i) => {
    const scene = String(s?.scene || "");
    if (!PLAYLIST_SCENES.includes(scene)) throw new E(400, `${i + 1}. adımda geçersiz sahne`);
    const seconds = Math.round(Number(s?.seconds));
    if (!Number.isFinite(seconds) || seconds < 3 || seconds > 600) throw new E(400, `${i + 1}. adımın süresi 3-600 sn olmalı`);
    return { scene, seconds };
  });
}

async function update(tournamentId, body) {
  const data = {};
  if (body.overlayLang !== undefined) {
    if (!LANGS.includes(body.overlayLang)) throw new E(400, "Dil tr ya da en olmalı");
    data.overlayLang = body.overlayLang;
  }
  if (body.keyArtUrl !== undefined) {
    const u = body.keyArtUrl;
    if (u && !(typeof u === "string" && (/^\/uploads\/images\/[A-Za-z0-9._-]+$/.test(u) || /^https:\/\/[^\s"'<>]{4,400}$/.test(u)))) throw new E(400, "Görsel adresi geçersiz");
    data.keyArtUrl = u || null;
  }
  if (body.startingVideoUrl !== undefined) {
    const u = body.startingVideoUrl;
    if (u && !validVideo(u)) throw new E(400, "Video adresi geçersiz (yüklenen dosya ya da https ile başlayan .mp4/.webm adresi)");
    data.startingVideoUrl = u || null;
  }
  if (body.startingScreen !== undefined) data.startingScreenJson = JSON.stringify(cleanStartingScreen(body.startingScreen));
  if (body.leaderboard !== undefined) data.leaderboardJson = JSON.stringify(cleanLeaderboard(body.leaderboard));
  if (body.extraScreens !== undefined) data.extraScreensJson = JSON.stringify(require("./broadcastExtraScreens").cleanExtraScreens(body.extraScreens));
  if (body.startingVideoDim !== undefined) {
    const n = Math.round(Number(body.startingVideoDim));
    if (!Number.isFinite(n) || n < 0 || n > 90) throw new E(400, "Karartma 0-90 arası olmalı");
    data.startingVideoDim = n;
  }
  for (const k of ["soundEnabled", "publicResults", "showWinProbability", "predictionStrip", "startingVideoSound"]) {
    if (body[k] !== undefined) data[k] = !!body[k];
  }
  if (body.scenePlaylist !== undefined) data.scenePlaylistJson = JSON.stringify(cleanPlaylist(body.scenePlaylist));
  const prev = await prisma.broadcastTheme.findUnique({ where: { tournamentId } });
  // mapImages: gönderilen haritalar mevcut listeye işlenir (null = o haritanın fotoğrafı silinir,
  // ad listede kalır); "replaceMapImages: true" ile liste tamamen değiştirilir (geri al bunu kullanır).
  let removedMapImgs = [];
  if (body.mapImages !== undefined) {
    const incoming = cleanMapImages(body.mapImages);
    const cur = body.replaceMapImages ? {} : parseMapImages(prev?.mapImagesJson);
    const next = { ...cur };
    for (const [k, u] of Object.entries(incoming)) {
      const existing = Object.keys(next).find((x) => normMap(x) === normMap(k));
      if (existing && existing !== k) delete next[existing];
      next[k] = u;
    }
    if (body.removeMapNames !== undefined) {
      if (!Array.isArray(body.removeMapNames)) throw new E(400, "removeMapNames liste olmalı");
      for (const n of body.removeMapNames) delete next[String(n)];
    }
    if (Object.keys(next).length > 24) throw new E(400, "En fazla 24 harita");
    data.mapImagesJson = JSON.stringify(next);
    const oldUrls = Object.values(parseMapImages(prev?.mapImagesJson)).filter(Boolean);
    const newUrls = new Set(Object.values(next).filter(Boolean));
    removedMapImgs = oldUrls.filter((u) => !newUrls.has(u));
  }
  if (!Object.keys(data).length) throw new E(400, "Değişiklik yok");
  const t = await prisma.broadcastTheme.upsert({ where: { tournamentId }, update: data, create: { tournamentId, ...data } });
  if (data.keyArtUrl !== undefined && prev?.keyArtUrl && prev.keyArtUrl !== data.keyArtUrl) {
    await require("./broadcastMedia").releaseIfUnused(prev.keyArtUrl);
  }
  for (const u of removedMapImgs) await require("./broadcastMedia").releaseIfUnused(u);
  if (data.startingScreenJson !== undefined) {
    const keep = new Set(screenImageUrls(data.startingScreenJson));
    for (const u of screenImageUrls(prev?.startingScreenJson)) if (!keep.has(u)) require("./broadcastMedia").releaseLater(u);
  }
  if (data.startingVideoUrl !== undefined && prev?.startingVideoUrl && prev.startingVideoUrl !== data.startingVideoUrl) {
    // gecikmeli: bu arada yazılan "Geri al" kaydı videoyu kullanımda sayar
    require("./broadcastMedia").releaseLater(prev.startingVideoUrl);
  }
  return { before: shape(prev), after: shape(t) };
}

// Maçın harita adına göre fotoğraf (büyük/küçük harf duyarsız)
function mapImageFor(mapImages, mapName) {
  if (!mapName || !mapImages) return null;
  const low = normMap(mapName);
  const k = Object.keys(mapImages).find((x) => normMap(x) === low);
  return k ? mapImages[k] || null : null;
}

module.exports = { get, update, shape, PLAYLIST_SCENES, LANGS, parseMapImages, cleanMapImages, mapImageFor, normMap, validVideo, cleanStartingScreen, parseStartingScreen, SOCIAL_PLATFORMS, SCREEN_SECTIONS, cleanLeaderboard, parseLeaderboard, DEFAULT_LB };
