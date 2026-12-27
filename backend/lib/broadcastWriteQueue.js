// 2026-12-25 — Yayın motoru skor yazımları için tek sıra (dayanıklılık provası bulgusu 1).
//
// Sorun: SQLite aynı anda yalnız bir yazmaya izin verir. Skor motorunun etkileşimli
// transaction'ları (oku → yaz) aynı anda 15+ gelince birbirini kilitliyordu: istekler 6-11 sn
// bekleyip "Sunucu hatası" ile düşüyor, kill hiç sayılmıyordu (20 eşzamanlı kill'de 13 kayıp).
// Çözüm: skor değiştiren her motor çağrısı bu sıradan geçer, sırayla çalışır; yoğunlukta hata
// yerine kısa bekleme olur.
//
// İç içe çağrı (ör. applyKillEvent → autoPlaceIfWiped → applyPlacement) AsyncLocalStorage ile
// tanınır ve sıraya YENİDEN girmez (aksi halde kendini bekleyip kilitlenirdi).
// Bir iş SLOT_TIMEOUT_MS'den uzun sürerse sıra bir sonrakine geçer (iş arka planda biter);
// tek takılan istek bütün yayını durdurmaz.
const { AsyncLocalStorage } = require("async_hooks");

const als = new AsyncLocalStorage();
const SLOT_TIMEOUT_MS = 15000;
let tail = Promise.resolve();
let waiting = 0;

function runQueued(fn) {
  if (als.getStore()) return fn(); // zaten sıranın içindeyiz
  waiting++;
  const job = tail.then(() => als.run(true, fn));
  const settled = job.catch(() => {});
  let timer;
  const guard = new Promise((resolve) => { timer = setTimeout(resolve, SLOT_TIMEOUT_MS); });
  tail = Promise.race([settled, guard]).then(() => { clearTimeout(timer); waiting--; });
  return job;
}

// Fonksiyonu sıraya bağlı hâle getirir (imza aynı kalır)
const queued = (fn) => (...args) => runQueued(() => fn(...args));

module.exports = { runQueued, queued, pending: () => waiting, SLOT_TIMEOUT_MS };
