// Aşama B — globalSetup ve globalTeardown arasında paylaşılan test sunucusu
// yardımcıları. Gerçek `node server.js` sürecini ayrı bir process olarak
// başlatır (server.js'e HİÇBİR dokunma yapılmaz), .env.test'teki PORT'ta
// /healthz yanıt verene kadar bekler. PID diske yazılır çünkü Jest
// globalSetup/globalTeardown ayrı yürütme bağlamlarında çalışır — modül
// seviyesinde değişken paylaşımı güvenilir değildir.
const path = require("path");
const fs = require("fs");
const http = require("http");
const { spawn, execSync } = require("child_process");

const BACKEND_DIR = path.join(__dirname, "..");
const PID_FILE = path.join(__dirname, ".test-server.pid");
const LOG_FILE = path.join(__dirname, ".test-server.log");

function waitForHealth(port, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve, reject) => {
    const tryOnce = () => {
      const req = http.get({ host: "127.0.0.1", port, path: "/healthz", timeout: 2000 }, (res) => {
        res.resume();
        if (res.statusCode && res.statusCode < 500) return resolve();
        retry();
      });
      req.on("timeout", () => req.destroy());
      req.on("error", retry);
    };
    const retry = () => {
      if (Date.now() > deadline) {
        return reject(new Error("Test sunucusu zaman aşımına uğradı (/healthz yanıt vermedi). Log: " + LOG_FILE));
      }
      setTimeout(tryOnce, 300);
    };
    tryOnce();
  });
}

async function startTestServer() {
  const dotenv = require("dotenv");
  const env = dotenv.parse(fs.readFileSync(path.join(BACKEND_DIR, ".env.test")));
  const port = env.PORT || "5057";

  const logFd = fs.openSync(LOG_FILE, "w");
  const child = spawn(process.execPath, ["server.js"], {
    cwd: BACKEND_DIR,
    env: { ...process.env, ...env, PORT: port },
    stdio: ["ignore", logFd, logFd],
    windowsHide: true,
  });

  fs.writeFileSync(PID_FILE, String(child.pid));

  child.on("exit", (code) => {
    // stopTestServer() PID dosyasını silmeden önce kill çağırmaz — dosya hâlâ
    // duruyorsa bu kapanma kasıtlı teardown değil, gerçek bir çökme demektir.
    if (fs.existsSync(PID_FILE) && code !== null && code !== 0) {
      console.error(`[testServer] Test sunucusu beklenmedik şekilde kapandı (kod ${code}). Log: ${LOG_FILE}`);
    }
  });

  await waitForHealth(port, 25000);
  return child;
}

function stopTestServer() {
  if (!fs.existsSync(PID_FILE)) return;
  const pid = parseInt(fs.readFileSync(PID_FILE, "utf8"), 10);
  fs.unlinkSync(PID_FILE);
  if (!pid) return;
  try {
    if (process.platform === "win32") {
      execSync(`taskkill /pid ${pid} /t /f`, { stdio: "ignore" });
    } else {
      process.kill(pid, "SIGTERM");
    }
  } catch {
    // Süreç zaten kapanmışsa sorun değil.
  }
}

module.exports = { startTestServer, stopTestServer, PID_FILE, LOG_FILE };
