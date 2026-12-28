// 2026-12-28 — R7 Broadcast Engine API istemcisi (yalnız sunucu tarafı).
// 4STAR ile R7 ayrı şirketler ve ayrı sistemlerdir. Tek bağlantı bu dosyadır: 4STAR, R7'nin
// verdiği Partner API anahtarıyla yalnız KENDİ yayın turnuvalarını okur/yönetir.
// Ortam: R7_API_URL (ör. https://api.ornek.com), R7_API_KEY (r7p_...). Anahtar tarayıcıya ASLA gitmez.
// Ayar yoksa ya da R7'ye ulaşılamazsa site "bağlı değil" gösterir, hata fırlatmaz (okumalarda).
const logger = require("./logger");

const TIMEOUT_MS = 6000;
const CACHE_MS = 15 * 1000;
const cache = new Map(); // yol → { at, data }

class R7Error extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}

const baseUrl = () => String(process.env.R7_API_URL || "").trim().replace(/\/+$/, "");
const apiKey = () => String(process.env.R7_API_KEY || "").trim();
const isConfigured = () => /^https?:\/\/[^\s]+$/.test(baseUrl()) && /^r7p_[A-Za-z0-9_-]{20,}$/.test(apiKey());

async function request(method, path, body) {
  if (!isConfigured()) throw new R7Error(503, "R7_NOT_CONFIGURED", "Yayın motoru bağlantısı ayarlanmadı");
  let r;
  try {
    r = await fetch(`${baseUrl()}/api/partner/v1${path}`, {
      method,
      headers: { Authorization: `Bearer ${apiKey()}`, Accept: "application/json", ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (e) {
    throw new R7Error(503, "R7_UNREACHABLE", "Yayın motoruna şu an ulaşılamıyor");
  }
  let data = null;
  try { data = await r.json(); } catch { /* boş ya da JSON değil */ }
  if (!r.ok) throw new R7Error(r.status === 401 ? 503 : r.status, data?.code || "R7_ERROR", data?.message || `Yayın motoru hatası (${r.status})`);
  return data || {};
}

async function cachedGet(path) {
  const hit = cache.get(path);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.data;
  const data = await request("GET", path);
  cache.set(path, { at: Date.now(), data });
  if (cache.size > 500) cache.delete(cache.keys().next().value);
  return data;
}

// Okumalar: hata yerine boş sonuç (site sayfası çalışmaya devam eder). Sebep günlüğe yazılır.
async function safe(fn, fallback) {
  try { return await fn(); } catch (e) {
    if (e.code !== "R7_NOT_CONFIGURED") logger.warn(`R7 API: ${e.code || ""} ${e.message}`);
    return fallback;
  }
}

const enc = encodeURIComponent;

const api = {
  isConfigured,
  R7Error,
  clearCache: () => cache.clear(),

  async status() {
    if (!isConfigured()) return { configured: false, connected: false, message: "R7_API_URL ve R7_API_KEY ayarlanmadı" };
    try {
      const me = await request("GET", "/me");
      return { configured: true, connected: true, organization: me.organization?.name || null, dataSources: me.dataSources || [] };
    } catch (e) { return { configured: true, connected: false, message: e.message }; }
  },

  tournaments: () => safe(async () => (await cachedGet("/broadcast/hidden-tournaments")).tournaments || [], []),

  matches: (tid) => safe(async () => (await cachedGet(`/broadcast/tournaments/${enc(tid)}/matches`)).matches || [], []),

  // Genel sıralama: motorun kendi hesabı. Satırlar site biçimine çevrilir.
  ranking: (tid) => safe(async () => {
    const d = await cachedGet(`/broadcast/tournaments/${enc(tid)}/ranking`);
    const rows = Array.isArray(d.ranking) ? d.ranking : [];
    return rows.map((t, i) => ({ rank: i + 1, teamId: t.teamId, name: t.teamName, tag: t.tag || null, logo: t.logo || null, points: t.totalPoints || 0, kills: t.kills || 0, wins: t.wins || 0, played: t.matchesPlayed ?? null }));
  }, []),

  // Maçın tam görünümü (takımlar, oyuncu durumu, sıra). Canlı tablo için.
  match: (mid) => safe(async () => (await cachedGet(`/broadcast/matches/${enc(mid)}`)).match || null, null),

  // Yazma: hata çağırana iletilir (panel kullanıcıya gösterir).
  async addGuestTeam(matchId, body) {
    const d = await request("POST", `/broadcast/matches/${enc(matchId)}/guest-teams`, body);
    cache.clear();
    return d;
  },
};

module.exports = api;
