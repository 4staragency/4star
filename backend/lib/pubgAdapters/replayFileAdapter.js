// 4WOS yayın motoru — Faz 1. Replay File Adapter (spec madde "ÖNEMLİ KURAL" —
// adapter mimarisinin dördüncüsü). Dosya sistemine değil, başka bir maçın
// (ör. daha önce MOCK ile oynatılmış bir test maçının) değiştirilemez
// BroadcastRawEvent log'una dayanır — her adapter'ın olayları zaten bu tabloya
// yazıldığı için "kayıt" ayrıca bir dosya formatı gerektirmez, DB tek kaynak.
const BaseAdapter = require("./baseAdapter");
const prisma = require("../prisma");

class ReplayFileAdapter extends BaseAdapter {
  constructor(opts) {
    super(opts);
    this.sourceMatchId = this.config.sourceMatchId;
    this.speed = this.config.speed && this.config.speed > 0 ? this.config.speed : 1;
    this.queue = [];
    this.index = 0;
    this.timer = null;
  }

  async connect() {
    if (!this.sourceMatchId) throw new Error("Replay File Adapter için config.sourceMatchId zorunlu");
    this.status = "CONNECTING";
    this.queue = await prisma.broadcastRawEvent.findMany({
      where: { broadcastMatchId: this.sourceMatchId },
      orderBy: { receivedAt: "asc" },
    });
    this.index = 0;
    if (!this.queue.length) {
      this.status = "FAILED";
      throw new Error("Kaynak maçta replay edilecek ham event bulunamadı");
    }
    this.status = "CONNECTED";
    this._scheduleNext();
  }

  _scheduleNext() {
    if (this.isPaused) {
      this.timer = setTimeout(() => this._scheduleNext(), 500);
      return;
    }
    if (this.index >= this.queue.length) {
      this.disconnect();
      return;
    }
    const delay = Math.max(200, 1500 / this.speed);
    this.timer = setTimeout(() => this._playNext(), delay);
  }

  async _playNext() {
    const row = this.queue[this.index];
    this.index += 1;
    let payload = {};
    try {
      payload = JSON.parse(row.payloadJson || "{}");
    } catch {
      payload = {};
    }
    // Hedef maçta kaynak maçtaki ham kayıtla ÇAKIŞMASIN diye önek eklenir —
    // aynı sourceEventId iki farklı maçta bağımsız olarak dedupe edilebilsin.
    this.emitEvent(row.eventType, payload, `replay:${row.id}`);
    this._scheduleNext();
  }

  async disconnect() {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.status = "DISCONNECTED";
  }

  async pause() {
    this.isPaused = true;
  }

  async resume() {
    this.isPaused = false;
  }
}

module.exports = ReplayFileAdapter;
