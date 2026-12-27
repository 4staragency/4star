// 4WOS yayın motoru — Faz 1 (PUBG Adapter mimarisi). yayın motoru şartnamesi madde 1
// ve madde "ÖNEMLİ KURAL"a göre: gerçek PUBG MOBILE PCOB bağlantı bilgisi
// (endpoint/port/mesaj şeması/kimlik doğrulama) verilmediği için burada
// UYDURULMAZ — sadece adapter arayüzü + sabitler tanımlanır. Sadece MOCK/
// MANUAL/REPLAY_FILE adapter'lar gerçekten çalışır, OFFICIAL_PCOB bir stub'tır.
const ADAPTER_TYPES = ["MOCK", "MANUAL", "OFFICIAL_PCOB", "REPLAY_FILE"];

const CONNECTION_STATUSES = [
  "DISCONNECTED",
  "CONNECTING",
  "CONNECTED",
  "DEGRADED",
  "RECONNECTING",
  "FAILED",
  "MANUAL_MODE",
  "NOT_CONFIGURED", // OFFICIAL_PCOB — bağlantı bilgisi olmadığı için hiçbir zaman CONNECTED olamaz
];

// Spec madde 1 örnek normalize olay tipleri + mevcut broadcastScoreEngine'in
// kendi eventType vocabulary'si (KILL/PLACEMENT/...). Bilinçli tercih: yeni bir
// paralel isimlendirme icat ETMEDEN, skor etkisi olan olaylar zaten var olan
// KILL/PLACEMENT/TEAM_ELIMINATED/CIRCLE_CHANGED vocabulary'sini kullanır (bkz.
// routes/broadcast.js POST /events, broadcastScoreEngine.js) — gerçek bir PCOB
// entegrasyonu geldiğinde o adapter, PUBG'in kendi vendor event isimlerini bu
// listeye normalize eder. Hepsi BroadcastRawEvent.eventType olarak saklanır;
// adapterManager.ingestNormalizedEvent sadece skor/canlı-state etkisi olanları
// mevcut prisma tablolarına yansıtır, geri kalanı ham log + realtime bildirim
// olarak kalır.
const NORMALIZED_EVENT_TYPES = [
  "MATCH_CREATED",
  "MATCH_STARTED",
  "MATCH_ENDED",
  "PLAYER_JOINED",
  "PLAYER_LEFT",
  "PLAYER_KNOCKED",
  "PLAYER_REVIVED",
  "KILL", // spec'teki PLAYER_ELIMINATED ile eş anlamlı — skor motoruna KILL olarak yansır
  "PLAYER_HEALTH_CHANGED",
  "PLAYER_POSITION_CHANGED",
  "PLAYER_DAMAGE_DEALT",
  "TEAM_ELIMINATED",
  "CIRCLE_CHANGED",
  "ZONE_CHANGED",
  "AIRDROP_SPAWNED",
  "OBSERVER_TARGET_CHANGED",
  "PLACEMENT", // spec'teki PLACEMENT_CONFIRMED ile eş anlamlı
  "MATCH_RESULT_RECEIVED",
];

class PubgAdapterError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

module.exports = { ADAPTER_TYPES, CONNECTION_STATUSES, NORMALIZED_EVENT_TYPES, PubgAdapterError };
