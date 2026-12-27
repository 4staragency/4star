module.exports = {
  testEnvironment: "node",
  // SQLite tek dosya — testler paralel worker'larda aynı dosyaya eşzamanlı
  // yazarsa kilitlenme/flaky sonuç riski var, bu yüzden seri çalıştırılır.
  maxWorkers: 1,
  globalSetup: "./tests/globalSetup.js",
  globalTeardown: "./tests/globalTeardown.js",
  setupFiles: ["./tests/loadTestEnv.js"],
  testMatch: ["**/tests/**/*.test.js"],
  testTimeout: 20000,
};
