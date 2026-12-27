// 2026-12-21 (B2-B5) — yeni ekranların düzenlenebilir yazıları + yorumcu listesi.
// BroadcastTheme.extraScreensJson'da durur; "Yayın seçenekleri" ile kaydedilir
// (AdminLog + Geri al o yoldan gelir). Boş yazı = ekranın varsayılanı (dile göre).
//
//   champion     Turnuva şampiyonu ekranı: başlık, ödül yazısı (boşsa turnuvanın ödül havuzu)
//   intermission Maç arası ekranı: başlık, mesaj
//   closing      Kapanış ekranı: başlık, mesaj, sonraki yayın yazısı (ör. "YARIN 20:00")
//   casters      Yorumcu isim bandı: en fazla 4 kişi {name, role, handle, on}
//   casterSide   bandın konumu: left | right
class E extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

const LIMITS = {
  champion: { title: 40, prizeText: 60 },
  intermission: { title: 40, message: 90 },
  closing: { title: 40, message: 90, nextText: 60 },
};
const CASTER_MAX = 4;
const CASTER_SIDES = ["left", "right"];

const DEFAULT = {
  champion: { title: "", prizeText: "" },
  intermission: { title: "", message: "" },
  closing: { title: "", message: "", nextText: "" },
  casters: [],
  casterSide: "left",
};

const oneLine = (v, max, what) => {
  if (v === undefined || v === null) return "";
  if (typeof v !== "string") throw new E(400, `${what} yazı olmalı`);
  const s = v.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  if (s.length > max) throw new E(400, `${what} en fazla ${max} karakter olabilir`);
  return s;
};

const NAMES = { title: "Başlık", prizeText: "Ödül yazısı", message: "Mesaj", nextText: "Sonraki yayın" };

function parseExtraScreens(s) {
  let o = {};
  try { o = JSON.parse(s || "{}") || {}; } catch { o = {}; }
  return {
    champion: { ...DEFAULT.champion, ...(o.champion || {}) },
    intermission: { ...DEFAULT.intermission, ...(o.intermission || {}) },
    closing: { ...DEFAULT.closing, ...(o.closing || {}) },
    casters: Array.isArray(o.casters) ? o.casters : [],
    casterSide: CASTER_SIDES.includes(o.casterSide) ? o.casterSide : "left",
  };
}

// Tam değiştirme: gönderilmeyen bölüm varsayılana döner (geri al basit kalsın).
function cleanExtraScreens(v) {
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new E(400, "Ekran ayarları nesne olmalı");
  const out = parseExtraScreens("{}");
  for (const [sec, fields] of Object.entries(LIMITS)) {
    const src = v[sec];
    if (src === undefined) continue;
    if (!src || typeof src !== "object" || Array.isArray(src)) throw new E(400, `${sec} ayarları nesne olmalı`);
    for (const [k, max] of Object.entries(fields)) out[sec][k] = oneLine(src[k], max, NAMES[k]);
  }
  if (v.casters !== undefined) {
    if (!Array.isArray(v.casters) || v.casters.length > CASTER_MAX) throw new E(400, `En fazla ${CASTER_MAX} yorumcu eklenebilir`);
    out.casters = v.casters.map((c, i) => {
      const name = oneLine(c?.name, 32, `${i + 1}. yorumcunun adı`);
      if (!name) return null;
      return { name, role: oneLine(c?.role, 24, `${i + 1}. yorumcunun görevi`), handle: oneLine(c?.handle, 32, `${i + 1}. yorumcunun hesabı`), on: c?.on !== false };
    }).filter(Boolean);
  }
  if (v.casterSide !== undefined) {
    if (!CASTER_SIDES.includes(v.casterSide)) throw new E(400, "Bant konumu left ya da right olmalı");
    out.casterSide = v.casterSide;
  }
  return out;
}

module.exports = { parseExtraScreens, cleanExtraScreens, CASTER_MAX, DEFAULT_EXTRA: DEFAULT };
