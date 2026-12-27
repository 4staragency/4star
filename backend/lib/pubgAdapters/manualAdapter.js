// 4WOS yayın motoru — Faz 1. "MANUAL" veri kaynağı modu — panelden elle
// kill/placement/vb. girişi zaten mevcut POST /matches/:id/events ucuyla
// yapılıyor (bilinçli olarak DEĞİŞTİRİLMEDİ — geniş test kapsamı olan mevcut
// bir akışı regresyon riskine sokmamak için buraya yeniden bağlanmadı, bkz.
// plan dosyası "Genel ilkeler"). Bu adapter'ın tek işi, PUBG Veri Merkezi
// panelinde "veri kaynağı: MANUAL" durumunu doğru göstermek — kendi başına
// event ÜRETMEZ.
const BaseAdapter = require("./baseAdapter");

class ManualAdapter extends BaseAdapter {
  async connect() {
    this.status = "MANUAL_MODE";
  }

  async disconnect() {
    this.status = "DISCONNECTED";
  }
}

module.exports = ManualAdapter;
