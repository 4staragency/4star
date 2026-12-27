// Jest globalTeardown — tüm testler bittikten sonra bir kez çalışır. Test DB
// dosyasını temizler (dev/prod DB'ye dokunmaz).
const path = require("path");
const fs = require("fs");

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

module.exports = async () => {
  const { stopTestServer } = require("./testServer");
  stopTestServer();

  // Windows'ta taskkill /F dönmesi, işletim sisteminin dosya kilidini
  // (SQLite handle'ı) serbest bırakmasından hemen önce olabiliyor — kısa bir
  // bekleme + birkaç deneme ile EBUSY/EPERM'i tolere ediyoruz.
  await sleep(300);

  const testDbPath = path.join(__dirname, "..", "prisma", "test.db");
  for (const suffix of ["", "-journal", "-wal", "-shm"]) {
    const p = testDbPath + suffix;
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        if (fs.existsSync(p)) fs.unlinkSync(p);
        break;
      } catch (err) {
        if (attempt === 4) {
          console.warn(`[globalTeardown] ${p} silinemedi (${err.message}) — bir sonraki test çalışması zaten temiz DB oluşturuyor, sorun değil.`);
          break;
        }
        await sleep(300);
      }
    }
  }
};
