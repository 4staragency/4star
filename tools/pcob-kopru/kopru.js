// 4STAR PCOB Koprusu (2026-12-31)
// PCOB bilgisayarinda calisir. Tencent'in ObToolsNew araci (ob.js) 10086 portunda sifresiz calisir;
// bu kopru onu disari acmadan, yalniz OKUMA uclarini ve yalniz dogru anahtarla 10087 uzerinden verir.
// Cloudflare koprusu (BASLAT.bat) 10087'yi https adresiyle 4STAR sunucusuna acar.
// Eski Node surumleriyle de calismasi icin sade yazildi (ObToolsNew icindeki node.exe kullanilabilir).
var http = require("http");
var fs = require("fs");
var path = require("path");
var crypto = require("crypto");

var PCOB_PORT = 10086;
var KOPRU_PORT = 10087;
var KEY_FILE = path.join(__dirname, "anahtar.txt");

// ob.js'teki okuma uclari (set... yazma uclari disariya ASLA acilmaz)
var ALLOWED = ["isingame", "getallinfo", "gettotalplayerlist", "getteaminfolist", "getobservingplayer", "getkillinfo",
  "getkillbossinfo", "getconsumeitem", "getunpossessemergencycall", "getemergencycallland", "getplayerassistinfo",
  "getgameglobalinfo", "getcircleinfo", "getteamreportdata", "getplayerreportdata", "getplayerweaponinfo",
  "getplayerweapondetailinfo", "getteambackpackinfo", "getallplayerthrowinfo", "getairdropboxinfo", "gettdmresultinfo",
  "getplayersaminfo", "getplayerssightusageinfo", "getreviveplayer", "getplayerdeadafterrevive",
  "getentertopeightafterrevive", "getmortarplaced", "getmortarfire", "getmortarkill", "getpickupitem", "getplayerpickupinfo"];

var key = "";
try { key = fs.readFileSync(KEY_FILE, "utf8").trim(); } catch (e) { key = ""; }
if (!/^[A-Za-z0-9_-]{16,128}$/.test(key)) {
  key = crypto.randomBytes(24).toString("hex");
  fs.writeFileSync(KEY_FILE, key);
}
var keyBuf = Buffer.from(key);

function okKey(given) {
  var b = Buffer.from(String(given || ""));
  if (b.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(b, keyBuf);
}
function send(res, code, obj) {
  res.writeHead(code, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(obj));
}

var fails = {};
var server = http.createServer(function (req, res) {
  var ip = req.headers["cf-connecting-ip"] || req.socket.remoteAddress || "";
  var now = Date.now();
  var f = fails[ip];
  if (f && f.n >= 20 && now - f.t < 10 * 60 * 1000) return send(res, 429, { hata: "Cok fazla hatali deneme" });
  if (req.method !== "GET") return send(res, 405, { hata: "Yalniz okuma" });
  if (!okKey(req.headers["x-4star-anahtar"])) {
    fails[ip] = { n: (f && now - f.t < 10 * 60 * 1000 ? f.n : 0) + 1, t: now };
    return send(res, 401, { hata: "Anahtar gecersiz" });
  }
  var name = String(req.url || "").split("?")[0].replace(/^\/+/, "");
  if (ALLOWED.indexOf(name) === -1) return send(res, 404, { hata: "Bilinmeyen veri" });

  var up = http.get({ host: "127.0.0.1", port: PCOB_PORT, path: "/" + name, timeout: 4000 }, function (r) {
    var chunks = [];
    r.on("data", function (c) { chunks.push(c); });
    r.on("end", function () {
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
      res.end(Buffer.concat(chunks));
    });
  });
  up.on("timeout", function () { up.destroy(new Error("zaman asimi")); });
  up.on("error", function () { send(res, 502, { hata: "PCOB API kapali: ObToolsNew\\launch.bat calisiyor mu?" }); });
});

server.listen(KOPRU_PORT, "127.0.0.1", function () {
  console.log("");
  console.log("  4STAR PCOB Koprusu calisiyor (127.0.0.1:" + KOPRU_PORT + " -> PCOB " + PCOB_PORT + ")");
  console.log("");
  console.log("  KOPRU ANAHTARI:  " + key);
  console.log("");
  console.log("  Bu anahtari 4STAR paneline (Sistem > PCOB) yapistirin. Kimseyle paylasmayin.");
  console.log("  Bu pencereyi KAPATMAYIN.");
  console.log("");
});
server.on("error", function (e) {
  console.log("Kopru baslatilamadi: " + e.message + " (baska bir kopru zaten acik olabilir)");
});

// PCOB API acik mi, 30 saniyede bir kontrol (yalniz bilgi)
var last = null;
setInterval(function () {
  var q = http.get({ host: "127.0.0.1", port: PCOB_PORT, path: "/isingame", timeout: 3000 }, function (r) {
    var d = "";
    r.on("data", function (c) { d += c; });
    r.on("end", function () {
      var s = d.indexOf("true") !== -1 ? "PCOB API acik - mac oynaniyor" : "PCOB API acik - mac yok";
      if (s !== last) { console.log("  [" + new Date().toLocaleTimeString() + "] " + s); last = s; }
    });
  });
  q.on("timeout", function () { q.destroy(); });
  q.on("error", function () {
    var s = "PCOB API kapali (API Enable + ObToolsNew\\launch.bat gerekli)";
    if (s !== last) { console.log("  [" + new Date().toLocaleTimeString() + "] " + s); last = s; }
  });
}, 30000);
