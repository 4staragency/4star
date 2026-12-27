// PCOB (PUBG Mobile resmî gözlemci programı) bağlantısı — YER TUTUCU (2026-12-15, f10).
//
// Durum: PCOB resmî erişim belgesi henüz verilmedi. PCOB'un veri ucu, kimlik doğrulaması ve
// olay biçimi hakkında doğrulanmış bir belge elimizde olmadığı için hiçbir uç,
// alan adı ya da paket biçimi UYDURULMADI. Bu dosya yalnız:
//   - panelde "PCOB bağlı değil" durumunu dürüstçe göstermek,
//   - erişim gelince yazılacak adaptörün nereye ve hangi sözleşmeyle bağlanacağını
//     belgelemek için vardır.
//
// Erişim gelince yapılacaklar:
//   1. Resmî kılavuzdaki veri akışına göre `connect(config)` yazılır (ör. yerel ağ
//      soketi / HTTP), kimlik bilgileri YALNIZ backend/.env'de (PCOB_*).
//   2. Gelen her olay normalleştirilip `adapterManager.ingestNormalizedEvent(matchId,
//      "OFFICIAL_PCOB", { eventType, payload, sourceEventId }, io, tournamentId)`
//      ile işlenir — gözlemci (AI_VISION) ile aynı yol, aynı tekilleştirme.
//   3. Takım numarası = BroadcastMatchTeam.slotNo (PCOB logo paketiyle aynı eşleme).
//   4. tests/ altına gerçek örnek paketlerle test eklenir.
const configured = () => Boolean(process.env.PCOB_ENDPOINT && process.env.PCOB_ENABLED === "1");

function status() {
  return {
    adapter: "OFFICIAL_PCOB",
    available: false,
    configured: configured(),
    message: "PCOB bağlantısı yok: resmî erişim/kılavuz olmadan veri ucu yazılmadı. Şimdilik veri yapay zekâ gözlemci ya da elle giriş ile gelir; PCOB'a takım logoları/renkleri \"PCOB logo paketi\" ile verilir.",
  };
}

function connect() {
  throw Object.assign(new Error("PCOB adaptörü yazılmadı — resmî erişim gerekli"), { status: 501, code: "PCOB_NOT_IMPLEMENTED" });
}

module.exports = { status, connect };
