// 2026-09-13 — Hub Özellik Haritası #37 "İki Yönlü Discord Köprüsü". server.js
// io'yu SADECE `app.set("io", io)` ile route'lara açıyordu (req.app.get("io")
// üzerinden) — Discord Gateway olayları gibi bir HTTP isteği/req OLMAYAN
// bağlamlarda io'ya erişmenin bir yolu yoktu. Bu, server.js'in io'yu
// oluşturduğu ANDA kaydettiği minimal bir paylaşımlı referans — mevcut
// req.app.get("io") deseni DEĞİŞMEDİ, sadece bu YENİ ek bir erişim yolu.
let ioInstance = null;

function setIo(io) {
  ioInstance = io;
}

function getIo() {
  return ioInstance;
}

module.exports = { setIo, getIo };
