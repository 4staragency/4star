// 2026-12-19 — canlı ekran katmanları (kullanıcı: "hepsi farklı ekranlar yerine tek bir ekranda,
// istediğimde açayım, istediğimde kapatayım"). "Canlı maç" sahnesinin üstündeki her parça maç
// başına ayrı ayrı açılıp kapanır: BroadcastLiveMatchState.layersJson. Kayıt yoksa varsayılan.
// Anahtarlar frontend/components/broadcast/liveLayers.js ile AYNI olmalı.
const { BroadcastScoreEngineError: E } = require("./broadcastScoreEngine");

const DEFAULT_LAYERS = {
  leaderboard: true, killfeed: true, events: true, camera: true, sponsor: true,
  endgame: false, board: false, map: false, replay: false,
  caster: false, // 2026-12-21 yorumcu isim bandı (B5)
  ticker: true, poll: true, // 2026-12-22 kayan şerit / ekrandaki anket (içerik yoksa görünmez)
  playercard: false, // 2026-12-22 (B2): seçili oyuncunun kartı
};
// Ekranın tamamını kullananlar: aynı anda yalnız biri açık olur.
const COVERS = ["board", "map", "replay"];

function parseLayers(json) {
  let o = {};
  try { o = JSON.parse(json || "{}") || {}; } catch { o = {}; }
  return Object.fromEntries(Object.entries(DEFAULT_LAYERS).map(([k, d]) => [k, typeof o[k] === "boolean" ? o[k] : d]));
}

function applyLayers(current, patch) {
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) throw new E(400, "Katman ayarı nesne olmalı");
  const keys = Object.keys(patch);
  if (!keys.length) throw new E(400, "Değiştirilecek katman yok");
  for (const k of keys) {
    if (!Object.hasOwn(DEFAULT_LAYERS, k)) throw new E(400, `Bilinmeyen katman: ${k.slice(0, 30)}`);
    if (typeof patch[k] !== "boolean") throw new E(400, "Katman yalnız açık ya da kapalı olabilir");
  }
  const opened = COVERS.filter((k) => patch[k] === true);
  if (opened.length > 1) throw new E(400, "Tam ekran katmanlardan aynı anda yalnız biri açılabilir");
  const next = { ...current, ...patch };
  if (opened.length) for (const k of COVERS) if (k !== opened[0]) next[k] = false;
  return next;
}

// Art arda iki düğmeye basılınca oku-değiştir-yaz işlemleri birbirini ezmesin (maç başına sıra).
const chains = new Map();
function withLayerLock(matchId, fn) {
  const run = (chains.get(matchId) || Promise.resolve()).then(fn);
  const tail = run.catch(() => {});
  chains.set(matchId, tail);
  tail.then(() => { if (chains.get(matchId) === tail) chains.delete(matchId); });
  return run;
}

module.exports = { DEFAULT_LAYERS, COVERS, parseLayers, applyLayers, withLayerLock };
