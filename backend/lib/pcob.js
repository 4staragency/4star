// 2026-12-31 — PUBG MOBILE PCOB (resmî bilgisayar gözlemci istemcisi) veri okuyucusu. 4STAR'ın kendi bağlantısıdır.
//
// Kaynak: Tencent'in verdiği ObToolsNew paketi (ob.js). Bu araç gözlemci bilgisayarında 10086 portunda
// küçük bir HTTP sunucusu açar; oyun verileri oraya "set..." uçlarıyla yazar, biz "get..." uçlarından okuruz.
// Uç adları ob.js'ten birebir alındı. Gelen verinin iç alan adları ob.js'te yoktur (oyun gönderir); bu yüzden
// burada alanlar YORUMLANMAZ: veri olduğu gibi saklanır, yalnız güvenli sayımlar (dizi uzunluğu) gösterilir.
// Alan eşleştirmesi gerçek maç kaydı (aşağıdaki "kayıt" dosyaları) incelenince eklenecek.
//
// Bağlantı: gözlemci bilgisayarı başka bir yerde olduğundan, orada çalışan "4STAR PCOB Köprüsü"
// (tools/pcob-kopru) 10086'yı anahtarla korur ve Cloudflare köprüsüyle dışarı açar. Ayar panelden girilir.
const fs = require("fs");
const path = require("path");
const logger = require("./logger");

// ob.js'teki okuma uçları (yalnız GET; "set..." uçlarına asla istek atılmaz)
const FAST = ["isingame", "getallinfo", "getkillinfo", "getcircleinfo", "getgameglobalinfo", "getobservingplayer"];
const SLOW = ["getteamreportdata", "getplayerreportdata", "getplayerassistinfo", "getreviveplayer", "getairdropboxinfo",
  "getplayerweaponinfo", "getteambackpackinfo", "getplayerweapondetailinfo", "getkillbossinfo", "getconsumeitem"];
const ENDPOINTS = [...FAST, ...SLOW];

const TIMEOUT_MS = 4000;
const FAST_MS = 2000;
const SLOW_EVERY = 5; // her 5 turda bir yavaş uçlar
const MAX_BACKOFF_MS = 30000;
const CAPTURE_DIR = path.join(__dirname, "../private/pcob");
const CAPTURE_KEEP = 30;
const SNAPSHOT_MS = 10000;

const state = {
  configured: false, running: false, connected: false,
  url: "", lastOkAt: null, lastError: "", lastErrorAt: null, failures: 0,
  inGame: false, inGameSince: null, data: {}, capture: null, turns: 0,
};
let timer = null;
let cfg = { url: "", key: "" };

const cleanUrl = (u) => String(u || "").trim().replace(/\/+$/, "");
const validUrl = (u) => /^https?:\/\/[A-Za-z0-9.-]+(:\d{2,5})?$/.test(cleanUrl(u));

async function fetchJson(ep) {
  const r = await fetch(`${cfg.url}/${ep}`, {
    headers: { "X-4Star-Anahtar": cfg.key, Accept: "application/json" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (r.status === 401 || r.status === 403) throw Object.assign(new Error("Köprü anahtarı kabul edilmedi"), { code: "KEY" });
  if (!r.ok) throw Object.assign(new Error(`Köprü yanıtı ${r.status}`), { code: "HTTP" });
  const text = await r.text();
  try { return JSON.parse(text); } catch { throw Object.assign(new Error("PCOB verisi okunamadı (JSON değil)"), { code: "PARSE" }); }
}

// Sayımlar: alan adını tahmin etmeden, gelen nesnenin içindeki dizilerin uzunluğu
const len = (v) => (Array.isArray(v) ? v.length : v && typeof v === "object" ? Object.keys(v).length : 0);
function summary() {
  const d = state.data;
  const all = d.getallinfo?.allinfo || {};
  return {
    players: len(all.TotalPlayerList), // ob.js'in kendi kullandığı anahtar
    teams: len(all.TeamInfoList), // ob.js'in kendi kullandığı anahtar
    kills: len(d.getkillinfo?.killInfo),
    allInfoKeys: Object.keys(all).slice(0, 40),
    received: ENDPOINTS.filter((e) => d[e] && (e === "isingame" || len(Object.values(d[e])[0]) > 0)),
  };
}

// --- Maç kaydı: maç başlayınca anlık görüntüler dosyaya yazılır (alan eşleştirmesi için gerçek örnek) ---
function ensureDir() { if (!fs.existsSync(CAPTURE_DIR)) fs.mkdirSync(CAPTURE_DIR, { recursive: true }); }
function writeLine(obj) {
  if (!state.capture) return;
  try { fs.appendFileSync(state.capture.file, JSON.stringify({ t: new Date().toISOString(), ...obj }) + "\n"); } catch (e) { logger.warn(`PCOB kayıt yazılamadı: ${e.message}`); }
}
function startCapture() {
  ensureDir();
  const name = `mac-${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)}.jsonl`;
  state.capture = { name, file: path.join(CAPTURE_DIR, name), lastSnap: 0, kills: 0 };
  writeLine({ type: "start" });
  pruneCaptures();
}
function stopCapture() {
  if (!state.capture) return;
  writeLine({ type: "end", data: pick(["getallinfo", "getteamreportdata", "getplayerreportdata", "getkillinfo", "getplayerassistinfo"]) });
  state.capture = null;
}
function pick(keys) { const o = {}; for (const k of keys) if (state.data[k] !== undefined) o[k] = state.data[k]; return o; }
function pruneCaptures() {
  try {
    const files = fs.readdirSync(CAPTURE_DIR).filter((f) => f.endsWith(".jsonl")).sort();
    for (const f of files.slice(0, Math.max(0, files.length - CAPTURE_KEEP))) fs.unlinkSync(path.join(CAPTURE_DIR, f));
  } catch { /* klasör yoksa */ }
}
function listCaptures() {
  try {
    return fs.readdirSync(CAPTURE_DIR).filter((f) => /^mac-[\dT-]+\.jsonl$/.test(f)).sort().reverse()
      .map((f) => { const s = fs.statSync(path.join(CAPTURE_DIR, f)); return { name: f, size: s.size, at: s.mtime }; });
  } catch { return []; }
}
function capturePath(name) {
  if (!/^mac-[\dT-]+\.jsonl$/.test(String(name))) return null;
  const p = path.join(CAPTURE_DIR, name);
  return fs.existsSync(p) ? p : null;
}

// --- Okuma döngüsü ---
async function tick() {
  timer = null;
  if (!state.running) return;
  state.turns++;
  const eps = state.turns % SLOW_EVERY === 1 ? ENDPOINTS : FAST;
  const results = await Promise.allSettled(eps.map((e) => fetchJson(e)));
  const firstErr = results.find((r) => r.status === "rejected");
  const anyOk = results.some((r) => r.status === "fulfilled");
  results.forEach((r, i) => { if (r.status === "fulfilled") state.data[eps[i]] = r.value; });

  if (anyOk) {
    if (!state.connected) logger.info("PCOB köprüsüne bağlanıldı");
    state.connected = true; state.lastOkAt = new Date(); state.failures = 0;
    if (firstErr) { state.lastError = firstErr.reason.message; state.lastErrorAt = new Date(); }
    const inGame = state.data.isingame?.isInGame === true;
    if (inGame && !state.inGame) { state.inGameSince = new Date(); startCapture(); }
    if (!inGame && state.inGame) { state.inGameSince = null; stopCapture(); }
    state.inGame = inGame;
    if (state.capture) {
      const kills = state.data.getkillinfo?.killInfo;
      if (Array.isArray(kills) && kills.length > state.capture.kills) {
        writeLine({ type: "kills", data: kills.slice(0, kills.length - state.capture.kills) }); // ob.js yeniyi başa ekler
        state.capture.kills = kills.length;
      }
      if (Date.now() - state.capture.lastSnap > SNAPSHOT_MS) {
        writeLine({ type: "snapshot", data: pick(["getallinfo", "getcircleinfo", "getgameglobalinfo"]) });
        state.capture.lastSnap = Date.now();
      }
    }
  } else {
    state.failures++;
    if (state.connected) logger.warn(`PCOB köprüsü koptu: ${firstErr?.reason?.message}`);
    state.connected = false;
    state.lastError = firstErr?.reason?.code === "KEY" ? firstErr.reason.message
      : firstErr?.reason?.name === "TimeoutError" || firstErr?.reason?.name === "AbortError" ? "Köprü yanıt vermiyor (zaman aşımı)"
      : firstErr?.reason?.code ? firstErr.reason.message : "Köprüye ulaşılamıyor";
    state.lastErrorAt = new Date();
    if (state.inGame) { stopCapture(); state.inGame = false; state.inGameSince = null; }
  }
  const wait = anyOk ? FAST_MS : Math.min(MAX_BACKOFF_MS, FAST_MS * 2 ** Math.min(state.failures, 4));
  if (state.running) timer = setTimeout(tick, wait);
}

function stop() {
  state.running = false;
  if (timer) clearTimeout(timer);
  timer = null;
  stopCapture();
  Object.assign(state, { connected: false, inGame: false, inGameSince: null, data: {}, failures: 0 });
}

// Ayar: ayrı bir ayar kaydında (herkese açık site içeriğinde DEĞİL); anahtar şifreli saklanır.
// Ortam değişkenleri (PCOB_URL, PCOB_KEY) yedek olarak okunur.
const SETTING_KEY = "pcobConfig";
async function loadConfig() {
  let url = "", key = "";
  try {
    const row = await require("./prisma").siteSetting.findUnique({ where: { key: SETTING_KEY } });
    const c = row ? JSON.parse(row.value || "{}") : {};
    url = c.url || "";
    if (c.key) key = require("./panelAuth").open(c.key) || "";
  } catch { /* kayıt yok */ }
  url = cleanUrl(url || process.env.PCOB_URL);
  key = key || String(process.env.PCOB_KEY || "").trim();
  return { url, key };
}
async function saveConfig({ url, key }, userId) {
  const prisma = require("./prisma");
  const row = await prisma.siteSetting.findUnique({ where: { key: SETTING_KEY } });
  const cur = row ? JSON.parse(row.value || "{}") : {};
  const next = { url: cleanUrl(url), key: key === undefined ? cur.key || "" : key ? require("./panelAuth").seal(String(key)) : "" };
  const value = JSON.stringify(next);
  await prisma.siteSetting.upsert({ where: { key: SETTING_KEY }, create: { key: SETTING_KEY, value, updatedBy: userId }, update: { value, updatedBy: userId } });
  await restart();
}
async function hasKey() { return !!(await loadConfig()).key; }

async function restart() {
  stop();
  cfg = await loadConfig();
  state.url = cfg.url;
  state.configured = validUrl(cfg.url) && cfg.key.length >= 16;
  state.lastError = ""; state.lastErrorAt = null; state.lastOkAt = null; state.turns = 0;
  if (!state.configured) return;
  state.running = true;
  tick();
}

// Tek seferlik deneme (kaydetmeden): bağlantı ve anahtar doğru mu
async function test(url, key) {
  const saved = cfg;
  cfg = { url: cleanUrl(url), key: String(key || "") };
  try {
    const r = await fetchJson("isingame");
    return { ok: true, inGame: r?.isInGame === true };
  } catch (e) {
    return { ok: false, message: e.code === "KEY" ? e.message : e.name === "TimeoutError" ? "Köprü yanıt vermiyor (zaman aşımı)" : e.code ? e.message : "Köprüye ulaşılamıyor" };
  } finally { cfg = saved; }
}

async function testSaved(url) { return test(url, (await loadConfig()).key); }

function status() {
  return {
    configured: state.configured, connected: state.connected, url: state.url ? state.url.replace(/^(https?:\/\/)(.{0,60}).*$/, "$1$2") : "",
    lastOkAt: state.lastOkAt, lastError: state.lastError, lastErrorAt: state.lastErrorAt,
    inGame: state.inGame, inGameSince: state.inGameSince, capturing: state.capture?.name || null,
    summary: summary(),
  };
}

// Ham veri (panelde inceleme için): uç adı ob.js listesinde olmalı
function raw(ep) { return ENDPOINTS.includes(ep) ? state.data[ep] ?? null : undefined; }

// Yayın ekranları için canlı veri (lib/pcobYayin.js yorumlar; burada yalnız okunur)
function live() { return { connected: state.connected, inGame: state.inGame, lastOkAt: state.lastOkAt, data: state.data }; }

function start() { restart().catch((e) => logger.warn(`PCOB başlatılamadı: ${e.message}`)); }

module.exports = { live, start, restart, saveConfig, hasKey, stop, test, testSaved, status, raw, listCaptures, capturePath, validUrl, cleanUrl, ENDPOINTS };
