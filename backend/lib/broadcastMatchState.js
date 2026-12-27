// 4WOS yayın motoru — maç durum makinesi (engine.txt bölüm 14). Geçiş kuralları
// TEK yerde: route'lar ve skor motoru buradan sorar.
//
// 2026-12-14 öncesi /start ve /end hiç durum kontrolü yapmıyordu. Bu yüzden şunlar
// mümkündü:
//   - FINALIZED bir maç "Bitir" ile ENDED'a dönüp yeniden finalize edilebiliyordu.
//     Bu durumda Team.totalPoints İKİ KEZ artıyordu.
//   - FINALIZED maç "Başlat" ile LIVE'a dönebiliyordu.
//   - FINALIZED maça kill/placement girilebiliyordu. Bu da turnuva sıralamasını
//     Team toplamlarından ayırıyordu.
//
// Durumlar: PENDING (hazır, başlamadı) → LIVE ⇄ PAUSED → ENDED → REVIEW →
// FINALIZING → FINALIZED → ROLLED_BACK. FAILED, finalize uygulanırken hata olunca
// oluşur ve yeniden denenebilir.
//
// Bilinçli olarak eklenmeyenler: spec'teki DRAFT/READY ayrımı. Mevcut maçların
// hepsi PENDING ile başlıyor; "eşleştirme tamam mı" kontrolü durum yerine /start
// anında yapılıyor (lobby doğrulaması). Ayrıca PENDING → ENDED serbest bırakıldı,
// çünkü sonuçları maçtan sonra elle girme akışı gerçek bir kullanım.

class MatchStateError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    if (details) this.details = details;
  }
}

const ACTIONS = {
  start: { from: ["PENDING"], to: "LIVE" },
  pause: { from: ["LIVE"], to: "PAUSED" },
  resume: { from: ["PAUSED"], to: "LIVE" },
  end: { from: ["PENDING", "LIVE", "PAUSED"], to: "ENDED" },
  review: { from: ["ENDED"], to: "REVIEW" },
  // İncelemede hata görülürse veri alımına geri dönmek için (ör. API geç geldi).
  reopen: { from: ["REVIEW"], to: "ENDED" },
};

const STATUS_LABELS = {
  PENDING: "Hazır (başlamadı)",
  LIVE: "Canlı",
  PAUSED: "Duraklatıldı",
  ENDED: "Bitti",
  REVIEW: "İncelemede",
  FINALIZING: "Kesinleştiriliyor",
  FINALIZED: "Kesinleşti",
  FAILED: "Kesinleştirme başarısız",
  ROLLED_BACK: "Geri alındı",
  CANCELLED: "İptal",
};

// 2026-12-16 (kullanıcı: "skorlar hiçbir zaman kilitlenmesin, yanlış bir şey düzeltme
// amacıyla") — kesinleşmiş (FINALIZED) ve iptal edilmiş maçta da skor düzeltilir.
// Kesinleşmiş maçta düzeltmeden sonra broadcastScoreEngine.resyncFinalizedTotals
// site takım toplamlarına (Team.totalPoints/Kills/Wins) YALNIZ FARKI yazar ve
// appliedDeltas'ı günceller → toplamlar iki kez sayılmaz, geri alma yine doğru çalışır.
// Tek bekleme: FINALIZING (kesinleştirme o an yazılıyor, birkaç saniye sürer).
const SCORE_LOCKED_STATUSES = ["FINALIZING"];

const FINALIZABLE_STATUSES = ["ENDED", "REVIEW", "FAILED", "ROLLED_BACK"];

function label(status) {
  return STATUS_LABELS[status] || status;
}

function assertTransition(action, currentStatus) {
  const rule = ACTIONS[action];
  if (!rule) throw new MatchStateError(400, "INVALID_STATE_TRANSITION", `Bilinmeyen işlem: ${action}`);
  if (!rule.from.includes(currentStatus)) {
    const code = currentStatus === "FINALIZED" ? "MATCH_ALREADY_FINALIZED" : "INVALID_STATE_TRANSITION";
    // 400: eski /pause ve /resume uçlarının geçersiz durumda döndüğü kodla aynı.
    throw new MatchStateError(
      400,
      code,
      `Bu işlem şu an yapılamaz: maç "${label(currentStatus)}" durumunda. ` +
        `İzin verilen durumlar: ${rule.from.map(label).join(", ")}.`,
      { currentStatus, allowedFrom: rule.from, action }
    );
  }
  return rule.to;
}

function assertScoreEditable(status) {
  if (SCORE_LOCKED_STATUSES.includes(status)) {
    throw new MatchStateError(
      409,
      "MATCH_FINALIZING",
      "Sonuç şu an kesinleştiriliyor; birkaç saniye sonra tekrar deneyin.",
      { currentStatus: status }
    );
  }
}

// OTOMATİK kaynaklar (yapay zekâ gözlemci vuruşu / maç sonu, PUBG veri adaptörü) kesinleşmiş
// ya da iptal edilmiş maça YAZMAZ: gözlemci yanlış maçta açık kalırsa kesin sonuç sessizce
// bozulmasın. Düzeltme elle yapılır (operatör) — o yol kilitsizdir (assertScoreEditable).
const AUTO_LOCKED_STATUSES = ["FINALIZING", "FINALIZED", "CANCELLED"];
function assertAutoSourceWritable(status) {
  if (AUTO_LOCKED_STATUSES.includes(status)) {
    throw new MatchStateError(
      409,
      "MATCH_ALREADY_FINALIZED",
      `Maç "${label(status)}" durumunda: otomatik kaynak (yapay zekâ / veri bağlantısı) yazmaz. Düzeltmeyi panelden elle yapın.`,
      { currentStatus: status }
    );
  }
}

// Durumu yalnız beklenen durumdaysa değiştirir (iki operatör aynı anda basarsa
// biri kazanır). Dönen değer güncel maç satırıdır.
async function transition(prisma, matchId, action, extraData = {}) {
  const current = await prisma.broadcastMatch.findUnique({ where: { id: matchId }, select: { status: true } });
  if (!current) throw new MatchStateError(404, "MATCH_NOT_FOUND", "Maç bulunamadı");
  const to = assertTransition(action, current.status);
  const claim = await prisma.broadcastMatch.updateMany({
    where: { id: matchId, status: current.status },
    data: { status: to, ...extraData },
  });
  if (claim.count === 0) {
    throw new MatchStateError(409, "INVALID_STATE_TRANSITION", "Maçın durumu az önce başka bir işlemle değişti. Sayfayı yenileyip tekrar deneyin.");
  }
  return prisma.broadcastMatch.findUnique({ where: { id: matchId } });
}

module.exports = {
  MatchStateError,
  ACTIONS,
  STATUS_LABELS,
  SCORE_LOCKED_STATUSES,
  FINALIZABLE_STATUSES,
  label,
  assertTransition,
  assertScoreEditable,
  AUTO_LOCKED_STATUSES,
  assertAutoSourceWritable,
  transition,
};
