// 4WOS yayın motoru — Faz 1. yayın motoru şartnamesi "ÖNEMLİ KURAL": gerçek PUBG
// MOBILE PCOB bağlantı adresi, portu, mesaj şeması ya da kimlik doğrulama
// bilgisi VERİLMEDİĞİ için burada UYDURULMAZ. Bu adapter sadece ortak arayüzü
// karşılayan bir stub'tır — asla gerçek bir sunucuya bağlanmaz, her zaman
// NOT_CONFIGURED durumunda kalır. Gerçek PCOB dokümanı geldiğinde SADECE bu
// dosya gerçek bağlantı mantığıyla doldurulacak; adapterManager, skor motoru,
// overlay katmanı DEĞİŞMEDEN çalışmaya devam edecek (adapter arayüzü sabit).
const BaseAdapter = require("./baseAdapter");

class OfficialPcobAdapter extends BaseAdapter {
  async connect() {
    this.status = "NOT_CONFIGURED";
    const err = new Error(
      "Official PCOB Adapter yapılandırılmadı — gerçek PUBG MOBILE PCOB bağlantı bilgisi (endpoint/port/kimlik doğrulama) henüz sağlanmadı. Şimdilik MOCK, MANUAL veya REPLAY_FILE kullanın."
    );
    err.status = 501;
    throw err;
  }
}

module.exports = OfficialPcobAdapter;
