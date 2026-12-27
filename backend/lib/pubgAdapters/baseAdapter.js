// 4WOS yayın motoru — Faz 1. Tüm PUBG veri adapter'larının uyduğu ortak
// arayüz. Bir adapter bir BroadcastMatch'e bağlanır, normalize edilmiş olaylar
// üretir ("event" eventi ile) — adapterManager bu olayları dinleyip
// BroadcastRawEvent'e yazar ve ilgili olanları skor motoruna yönlendirir.
const { randomUUID } = require("crypto");
const EventEmitter = require("events");

class BaseAdapter extends EventEmitter {
  constructor({ broadcastMatchId, config } = {}) {
    super();
    this.broadcastMatchId = broadcastMatchId;
    this.config = config || {};
    this.status = "DISCONNECTED";
    this.isPaused = false;
  }

  // Alt sınıflar override eder. Bağlantı kurulduğunda this.status = "CONNECTED"
  // (veya OFFICIAL_PCOB gibi kuramıyorsa "NOT_CONFIGURED"/"FAILED") set edilmeli.
  async connect() {
    throw new Error("connect() alt sınıfta uygulanmalı");
  }

  async disconnect() {
    this.status = "DISCONNECTED";
  }

  async pause() {
    this.isPaused = true;
  }

  async resume() {
    this.isPaused = false;
  }

  getStatus() {
    return this.status;
  }

  // Alt sınıflar normalize bir olay ürettiğinde bunu çağırır.
  emitEvent(eventType, payload, sourceEventId) {
    this.emit("event", { eventType, payload, sourceEventId: sourceEventId || randomUUID() });
  }
}

module.exports = BaseAdapter;
