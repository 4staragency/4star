// 2026-12-22 (A5) — OBS sahne koleksiyonu üretici.
// Şablon `assets/obs/4WOS-Yayin-OBS.template.json` (kullanıcının hazırladığı "4WOS Yayın"
// koleksiyonundan, anahtar ve yerel adresler çıkarılarak). Her indirmede turnuvaya
// özel, maç kimliği İÇERMEYEN (izlenen maçı sunucu seçer) yeni bir overlay anahtarı
// üretilir; anahtar yalnız bu dosyada bir kez görünür. OBS → Sahne Koleksiyonu → İçe aktar.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const TEMPLATE = path.join(__dirname, "..", "assets", "obs", "Yayin-OBS.template.json");
const ORIGIN_RE = /^https?:\/\/[a-zA-Z0-9.\-]+(:\d{1,5})?$/;

function safeName(s) {
  return String(s || "Turnuva").replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60) || "Turnuva";
}

/**
 * @param {object} o
 * @param {string} o.origin   overlay sayfalarının açılacağı adres (https://yayin.ornek.com)
 * @param {string} o.tournamentId
 * @param {string} o.tournamentName
 * @param {string} o.token    overlay anahtarı (ham)
 * @param {boolean} [o.lite]  ?hafif=1 ekle (zayıf bilgisayar)
 */
function buildCollection({ origin, tournamentId, tournamentName, token, lite }) {
  if (!ORIGIN_RE.test(String(origin || ""))) { const e = new Error("Geçersiz adres"); e.status = 400; throw e; }
  const tpl = JSON.parse(fs.readFileSync(TEMPLATE, "utf8"));
  const name = `${require("./brand").BRAND_NAME} Yayın · ${safeName(tournamentName)}`;
  tpl.name = name;
  // Kaynak kimlikleri her dosyada yeni olsun (aynı OBS'e iki turnuva içe aktarılınca çakışmasın)
  const map = new Map();
  for (const s of tpl.sources || []) { const id = crypto.randomUUID(); map.set(s.uuid, id); s.uuid = id; }
  for (const s of tpl.sources || []) {
    if (s.id === "browser_source" && s.settings && typeof s.settings.url === "string") {
      s.settings.url = s.settings.url
        .replace("{{ORIGIN}}", origin)
        .replace("{{TOURNAMENT_ID}}", encodeURIComponent(tournamentId))
        .replace("{{TOKEN}}", encodeURIComponent(token)) + (lite ? "&hafif=1" : "");
    }
    if (s.id === "scene" && s.settings && Array.isArray(s.settings.items)) {
      for (const it of s.settings.items) if (map.has(it.source_uuid)) it.source_uuid = map.get(it.source_uuid);
    }
  }
  if (tpl.current_scene === undefined && tpl.sources?.[0]) tpl.current_scene = tpl.sources[0].name;
  const fileName = `${require("./brand").BRAND_FILE}-Yayin-${safeName(tournamentName).replace(/\s+/g, "-")}.json`;
  return { name, fileName, json: JSON.stringify(tpl, null, 2) };
}

module.exports = { buildCollection, ORIGIN_RE, TEMPLATE };
