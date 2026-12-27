// Jest globalSetup — tüm test dosyalarından ÖNCE bir kez çalışır (ana process'te).
// Ayrı bir test SQLite veritabanı oluşturur/şemayı senkronlar — dev/prod DB'ye
// asla dokunmaz.
const path = require("path");
const fs = require("fs");
const { execSync } = require("child_process");
const dotenv = require("dotenv");

module.exports = async () => {
  const envPath = path.join(__dirname, "..", ".env.test");
  const env = dotenv.parse(fs.readFileSync(envPath));

  // Önceki test çalışmasından kalan DB varsa temiz başla
  const testDbPath = path.join(__dirname, "..", "prisma", "test.db");
  for (const suffix of ["", "-journal", "-wal", "-shm"]) {
    const p = testDbPath + suffix;
    if (fs.existsSync(p)) fs.unlinkSync(p);
  }

  // NOT: --accept-data-loss KULLANILMAZ — DB dosyası yukarıda her zaman silinip
  // sıfırdan oluşturulduğu için (boş DB) "veri kaybı" uyarısı zaten tetiklenmez.
  execSync("npx prisma db push --skip-generate", {
    cwd: path.join(__dirname, ".."),
    env: { ...process.env, ...env },
    stdio: "inherit",
  });

  // AŞAMA B: HTTP entegrasyon testleri gerçek bir sunucu sürecine ihtiyaç
  // duyar. server.js'e dokunmadan ayrı process olarak başlatılır;
  // globalTeardown'da kapatılır.
  const { startTestServer } = require("./testServer");
  await startTestServer();
};
