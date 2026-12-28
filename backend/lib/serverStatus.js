// Sunucu durumu (2026-12-28) — site panelinin "Sunucu" bölümü. Linux üretim sunucusunda (PM2 + Nginx)
// tam bilgi verir; Windows geliştirme makinesinde PM2/systemd olmadığından o bölümler "yok" döner.
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFile } = require("child_process");
const { X509Certificate } = require("crypto");

const IS_LINUX = process.platform === "linux";
const ROOT = path.join(__dirname, "..", "..");
const BACKEND = path.join(__dirname, "..");
// Paneldeki yeniden başlat / kayıt düğmelerinin kabul ettiği PM2 uygulamaları
const APPS = { "4star-api": "Sunucu (API)", "4star-site": "Site", "4star-panel": "Site paneli" };

const run = (cmd, args, timeout = 5000) => new Promise((resolve) => {
  execFile(cmd, args, { timeout, maxBuffer: 4 * 1024 * 1024, windowsHide: true }, (err, stdout) => resolve(err ? null : String(stdout)));
});

const readText = (p) => { try { return fs.readFileSync(p, "utf8"); } catch { return null; } };

// /proc/stat iki örnek arası CPU kullanımı (%)
const cpuSample = () => os.cpus().reduce((a, c) => {
  const t = c.times; const total = t.user + t.nice + t.sys + t.idle + t.irq;
  return { idle: a.idle + t.idle, total: a.total + total };
}, { idle: 0, total: 0 });
// Arka planda 5 sn'de bir ölçülür; panelin kendi isteği (sayfa kontrolleri) ölçümü şişirmesin diye
// istek anında değil, son tamamlanmış aralığın değeri döner. Örnekleyici ilk istekte başlar.
let cpuPrev = null, cpuLast = null, cpuTimer = null;
const cpuTick = () => {
  const s = cpuSample();
  if (cpuPrev) { const total = s.total - cpuPrev.total; cpuLast = total > 0 ? Math.round((1 - (s.idle - cpuPrev.idle) / total) * 1000) / 10 : 0; }
  cpuPrev = s;
};
async function cpuPercent() {
  if (!cpuTimer) {
    cpuTick();
    cpuTimer = setInterval(cpuTick, 5000);
    cpuTimer.unref();
    await new Promise((r) => setTimeout(r, 1000));
    cpuTick();
  }
  return cpuLast ?? 0;
}

function memory() {
  const mi = readText("/proc/meminfo");
  if (mi) {
    const kb = (k) => Number((new RegExp(`^${k}:\\s+(\\d+)`, "m").exec(mi) || [])[1] || 0) * 1024;
    const total = kb("MemTotal"), avail = kb("MemAvailable");
    const swapTotal = kb("SwapTotal"), swapFree = kb("SwapFree");
    return { total, used: total - avail, available: avail, swapTotal, swapUsed: swapTotal - swapFree };
  }
  const total = os.totalmem(), free = os.freemem();
  return { total, used: total - free, available: free, swapTotal: 0, swapUsed: 0 };
}

function disk() {
  try {
    const s = fs.statfsSync(IS_LINUX ? "/" : path.parse(ROOT).root);
    const total = s.blocks * s.bsize, free = s.bavail * s.bsize;
    return { total, used: total - free, free };
  } catch { return null; }
}

function dirSize(dir, depth = 0) {
  let size = 0, files = 0;
  if (depth > 6) return { size, files };
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return { size, files }; }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { const r = dirSize(p, depth + 1); size += r.size; files += r.files; }
    else if (e.isFile()) { try { size += fs.statSync(p).size; files += 1; } catch { /* silinmiş olabilir */ } }
  }
  return { size, files };
}

function osName() {
  const rel = readText("/etc/os-release");
  const m = rel && /^PRETTY_NAME="?([^"\n]+)"?/m.exec(rel);
  return m ? m[1] : `${os.type()} ${os.release()}`;
}

async function pm2List() {
  if (!IS_LINUX) return null;
  const out = await run("pm2", ["jlist"], 8000);
  if (!out) return null;
  try {
    const list = JSON.parse(out.slice(out.indexOf("[")));
    return list.map((p) => ({
      name: p.name,
      label: APPS[p.name] || p.name,
      status: p.pm2_env?.status || "unknown",
      pid: p.pid || null,
      cpu: p.monit?.cpu ?? 0,
      memory: p.monit?.memory ?? 0,
      restarts: p.pm2_env?.restart_time ?? 0,
      startedAt: p.pm2_env?.pm_uptime ? new Date(p.pm2_env.pm_uptime).toISOString() : null,
      version: p.pm2_env?.version || null,
      managed: Boolean(APPS[p.name]),
      outLog: p.pm2_env?.pm_out_log_path || null,
      errLog: p.pm2_env?.pm_err_log_path || null,
    }));
  } catch { return null; }
}

async function systemdState(unit) {
  if (!IS_LINUX) return null;
  const out = await run("systemctl", ["is-active", unit]);
  return out ? out.trim() : "inactive";
}

// Uygulama root olmayan kullanıcıyla çalışır; güvenlik duvarı, sertifika ve yedek bilgisini root'un
// 5 dakikada bir yazdığı dosyadan okur (/usr/local/bin/4star-durum, cron).
const ROOT_STATUS_FILE = "/var/lib/4star/durum.json";
function rootStatus() {
  const t = readText(ROOT_STATUS_FILE);
  if (!t) return null;
  try { return JSON.parse(t); } catch { return null; }
}

async function firewall() {
  if (!IS_LINUX) return null;
  const rs = rootStatus();
  if (rs?.firewall) return rs.firewall;
  const out = await run("ufw", ["status"]);
  if (!out) return { active: null, ports: [] };
  const active = /Status:\s*active/i.test(out);
  const ports = [...new Set(out.split("\n").map((l) => /^(\d+)\/tcp\s+ALLOW/i.exec(l.trim())).filter(Boolean).map((m) => m[1]))];
  return { active, ports };
}

function certificates() {
  if (!IS_LINUX) return null;
  const rs = rootStatus();
  if (Array.isArray(rs?.certificates)) {
    return rs.certificates.map((c) => {
      const validTo = c.validTo ? new Date(c.validTo) : null;
      return { name: c.name, domains: c.domains || [], validTo: validTo ? validTo.toISOString() : null, daysLeft: validTo ? Math.floor((validTo - Date.now()) / 86400000) : null };
    });
  }
  const dir = "/etc/letsencrypt/live";
  let names = [];
  try { names = fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name); } catch { return []; }
  return names.map((n) => {
    try {
      const c = new X509Certificate(fs.readFileSync(path.join(dir, n, "cert.pem")));
      const validTo = new Date(c.validTo);
      const domains = (c.subjectAltName || "").split(",").map((s) => s.trim().replace(/^DNS:/, "")).filter(Boolean);
      return { name: n, domains, validTo: validTo.toISOString(), daysLeft: Math.floor((validTo - Date.now()) / 86400000) };
    } catch { return { name: n, domains: [], validTo: null, daysLeft: null }; }
  });
}

async function gitInfo() {
  const out = await run("git", ["-C", ROOT, "log", "-1", "--format=%h%x1f%s%x1f%cI"]);
  if (!out) return null;
  const [hash, subject, date] = out.trim().split("\x1f");
  return { hash, subject, date };
}

async function probe(url) {
  const t = Date.now();
  try {
    const r = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(4000) });
    return { ok: r.status < 500, status: r.status, ms: Date.now() - t };
  } catch { return { ok: false, status: null, ms: null }; }
}

function dbFile() {
  const url = process.env.DATABASE_URL || "";
  const m = /^file:(.+)$/.exec(url.replace(/^"|"$/g, ""));
  if (!m) return null;
  const p = path.resolve(path.join(BACKEND, "prisma"), m[1]);
  const alt = path.resolve(BACKEND, m[1]);
  for (const f of [p, alt]) { try { return { size: fs.statSync(f).size }; } catch { /* sonraki */ } }
  return null;
}

async function collect({ io } = {}) {
  const cpu = await cpuPercent(); // önce: ilk ölçüm aşağıdaki kontrollerle çakışmasın
  const [pm2, nginx, certTimer, fw, git, site, panel] = await Promise.all([
    pm2List(), systemdState("nginx"), systemdState("certbot.timer"), firewall(), gitInfo(),
    probe("http://127.0.0.1:3200/"), probe("http://127.0.0.1:3300/"),
  ]);
  const mem = memory();
  const dsk = disk();
  const certs = certificates();
  const uploads = dirSize(path.join(BACKEND, "uploads"));
  const load = os.loadavg();
  const cores = os.cpus().length;

  // Uyarılar: panelin üstünde gösterilir
  const warnings = [];
  const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : 0);
  if (dsk && pct(dsk.used, dsk.total) >= 85) warnings.push({ level: "danger", text: `Disk %${pct(dsk.used, dsk.total)} dolu. Eski kayıt ve yedekleri temizleyin.` });
  if (pct(mem.used, mem.total) >= 92) warnings.push({ level: "warn", text: `Bellek %${pct(mem.used, mem.total)} kullanımda.` });
  if (mem.swapTotal && pct(mem.swapUsed, mem.swapTotal) >= 60) warnings.push({ level: "warn", text: "Yedek bellek (swap) yoğun kullanılıyor; sunucu yavaşlayabilir. RAM yükseltmesi düşünün." });
  if (cores && load[0] / cores >= 1.5) warnings.push({ level: "warn", text: `İşlemci yükü yüksek (${load[0].toFixed(2)}).` });
  for (const p of pm2 || []) {
    if (p.managed && p.status !== "online") warnings.push({ level: "danger", text: `${p.label} çalışmıyor (${p.status}).` });
  }
  for (const c of certs || []) {
    if (c.daysLeft != null && c.daysLeft < 14) warnings.push({ level: c.daysLeft < 5 ? "danger" : "warn", text: `HTTPS sertifikasının bitmesine ${c.daysLeft} gün kaldı.` });
  }
  if (nginx && nginx !== "active") warnings.push({ level: "danger", text: "Nginx (web sunucusu) çalışmıyor." });
  if (certTimer && certTimer !== "active") warnings.push({ level: "warn", text: "Sertifika otomatik yenileme zamanlayıcısı kapalı." });
  if (fw && fw.active === false) warnings.push({ level: "warn", text: "Güvenlik duvarı kapalı." });
  if (!site.ok) warnings.push({ level: "danger", text: "Site yanıt vermiyor." });
  if (!panel.ok) warnings.push({ level: "danger", text: "Site paneli yanıt vermiyor." });
  const rs = IS_LINUX ? rootStatus() : null;
  const backup = rs?.backup || null;
  const banned = rs?.fail2ban ?? null;
  if (rs?.time && Date.now() - new Date(rs.time).getTime() > 20 * 60000) warnings.push({ level: "warn", text: "Sistem durum bilgisi 20 dakikadır güncellenmedi." });
  if (IS_LINUX && rs && (!backup?.last || Date.now() - new Date(backup.last).getTime() > 36 * 3600000)) warnings.push({ level: "warn", text: "Son 36 saatte yedek alınmamış." });
  if (rs?.sshPassword === true) warnings.push({ level: "danger", text: "SSH şifreyle girişe açık." });
  if (IS_LINUX && os.userInfo().username === "root") warnings.push({ level: "warn", text: "Programlar root yetkisiyle çalışıyor." });

  return {
    time: new Date().toISOString(),
    production: IS_LINUX && Boolean(pm2),
    system: {
      hostname: os.hostname(), os: osName(), kernel: os.release(), arch: os.arch(),
      uptime: Math.floor(os.uptime()), cores, cpuModel: (os.cpus()[0]?.model || "").trim(), cpu, load,
      node: process.version,
    },
    memory: mem,
    disk: dsk,
    processes: pm2,
    services: { nginx, certTimer, firewall: fw, backup, fail2ban: banned, sshPassword: rs?.sshPassword ?? null, appUser: os.userInfo().username },
    certificates: certs,
    app: {
      git,
      db: dbFile(),
      uploads,
      apiUptime: Math.floor(process.uptime()),
      apiMemory: process.memoryUsage().rss,
      sockets: io?.engine?.clientsCount ?? null,
    },
    health: { api: { ok: true, status: 200, ms: null }, site, panel }, // API bu yanıtı veriyorsa ayakta
    warnings,
  };
}

// Son N satır kayıt (PM2 kayıt dosyası). Yalnız bilinen uygulamalar.
async function tailLog(app, kind, lines = 120) {
  const list = await pm2List();
  const p = (list || []).find((x) => x.name === app && x.managed);
  if (!p) return null;
  const file = kind === "error" ? p.errLog : p.outLog;
  if (!file) return "";
  try {
    const st = fs.statSync(file);
    const size = Math.min(st.size, 256 * 1024);
    const fd = fs.openSync(file, "r");
    const buf = Buffer.alloc(size);
    fs.readSync(fd, buf, 0, size, st.size - size);
    fs.closeSync(fd);
    return buf.toString("utf8").split("\n").slice(-lines).join("\n");
  } catch { return ""; }
}

// PM2 ile yeniden başlatma. API kendini başlatıyorsa yanıt gittikten sonra çalışır.
function restart(app) {
  if (!APPS[app]) return false;
  setTimeout(() => { execFile("pm2", ["restart", app], { timeout: 30000 }, () => {}); }, app === "4star-api" ? 800 : 0);
  return true;
}

module.exports = { collect, tailLog, restart, APPS, IS_LINUX };
