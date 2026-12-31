// 2026-12-31 — 4STAR yayın ekranları (OBS tarayıcı kaynağı) için PCOB verisini yorumlar.
//
// Alan adları gerçek PCOB verisinden alındı (31.12.2026, canlı bir maçın köprüden okunan hali):
//   getallinfo.allinfo.TotalPlayerList[]: uId, playerName, teamId, teamName, health, healthMax, liveState,
//     killNum, damage, assists, knockouts, headShotNum ...
//   getallinfo.allinfo.TeamInfoList[]: teamId, teamName, killNum, liveMemberNum
//   getkillinfo.killInfo[] (yenisi başta): CauserName, VictimName, CauserUID, VictimUID, ResultHealthStatus, CurGameTime
//   getobservingplayer.observingPlayer["0"]: izlenen oyuncunun uId'si
// Örnekten çıkarılan anlamlar (belgede yazmıyor, veriyle tutarlı):
//   liveState 5 + health 0 = elendi, liveState 4 = bayıldı (yerde), diğerleri ayakta. bHasDied hep false geldi, kullanılmıyor.
//   ResultHealthStatus "1" = bayılttı, "2" = eledi (77 kayıtta 41 / 36).
// Silah kimliği (ItemID) ve mesafe (Distance) birimleri doğrulanamadığı için gösterilmiyor.
//
// Ekrana gönderilen veride oyuncu kimlikleri (uId, openId) YOKTUR; akış satırları özetlenmiş kimlikle ayırt edilir.
const crypto = require("crypto");
const prisma = require("./prisma");
const pcob = require("./pcob");

const TOKEN_KEY = "pcobOverlay";
const TEAMS_KEY = "pcobTeams";
const FEED_MAX = 8;

let tokenCache = null;
let teamsCache = { at: 0, list: [] };

async function readSetting(key) {
  const row = await prisma.siteSetting.findUnique({ where: { key } });
  try { return row ? JSON.parse(row.value || "null") : null; } catch { return null; }
}
async function writeSetting(key, obj, userId) {
  const value = JSON.stringify(obj);
  await prisma.siteSetting.upsert({ where: { key }, create: { key, value, updatedBy: userId }, update: { value, updatedBy: userId } });
}

// --- Ekran bağlantısı anahtarı (bağlantıyı bilmeyen ekranı açamaz) ---
async function getToken() {
  if (tokenCache) return tokenCache;
  const s = await readSetting(TOKEN_KEY);
  if (s?.token && /^[a-f0-9]{40}$/.test(s.token)) return (tokenCache = s.token);
  const token = crypto.randomBytes(20).toString("hex");
  await writeSetting(TOKEN_KEY, { token }, null);
  return (tokenCache = token);
}
async function rotateToken(userId) {
  const token = crypto.randomBytes(20).toString("hex");
  await writeSetting(TOKEN_KEY, { token }, userId);
  return (tokenCache = token);
}
async function tokenOk(t) {
  const a = Buffer.from(String(t || ""));
  const b = Buffer.from(await getToken());
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// --- PCOB takım numarası → 4STAR takımı (en son indirilen logo paketindeki sıra) ---
async function saveTeams(list, userId) {
  const clean = list.map((t) => ({ no: Number(t.no), name: String(t.name || "").slice(0, 60), tag: String(t.tag || "").slice(0, 12), logoUrl: String(t.logoUrl || "").slice(0, 300) }))
    .filter((t) => Number.isInteger(t.no) && t.no > 0);
  await writeSetting(TEAMS_KEY, { teams: clean, at: new Date().toISOString() }, userId);
  teamsCache = { at: 0, list: [] };
}
async function loadTeams() {
  if (Date.now() - teamsCache.at < 10000) return teamsCache.list;
  const s = await readSetting(TEAMS_KEY);
  teamsCache = { at: Date.now(), list: Array.isArray(s?.teams) ? s.teams : [], savedAt: s?.at || null };
  return teamsCache.list;
}
async function teamsInfo() { await loadTeams(); return { teams: teamsCache.list, savedAt: teamsCache.savedAt || null }; }

// Yalnız kendi sunucumuzdaki yüklemeler ya da https adresler logo olarak verilir
const safeLogo = (u) => (/^\/uploads\/[\w./-]+$/.test(u) || /^https:\/\/[\w.-]+\/[\w./%-]+$/.test(u) ? u : "");

// --- Elenme sırası (maç içinde bellekte; maç kimliği değişince sıfırlanır) ---
const elim = { gameId: null, order: new Map() };

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const hid = (...p) => crypto.createHash("sha1").update(p.join("|")).digest("hex").slice(0, 12);
function playerState(p) {
  if (num(p.liveState) === 5 || num(p.health) <= 0) return "dead";
  if (num(p.liveState) === 4) return "knocked";
  return "alive";
}

async function buildState() {
  const live = pcob.live();
  const all = live.data.getallinfo?.allinfo || {};
  const players = Array.isArray(all.TotalPlayerList) ? all.TotalPlayerList : [];
  const teamRows = Array.isArray(all.TeamInfoList) ? all.TeamInfoList : [];
  const base = { connected: live.connected, inGame: live.inGame, updatedAt: live.lastOkAt };
  if (!live.connected || !players.length) return { ...base, hasData: false, teams: [], feed: [], observed: null };

  const map = new Map((await loadTeams()).map((t) => [t.no, t]));
  const pcobNames = new Map(players.map((p) => [num(p.teamId), p.teamName]));
  const display = (id, pcobName = pcobNames.get(num(id))) => {
    const t = map.get(num(id));
    return t ? { name: t.name, tag: t.tag || t.name, logo: safeLogo(t.logoUrl) } : { name: String(pcobName || `Takım ${id}`), tag: String(pcobName || `T${id}`), logo: "" };
  };

  const gameId = String(all.GameID || "");
  if (gameId !== elim.gameId) { elim.gameId = gameId; elim.order = new Map(); }

  const byTeam = new Map();
  for (const p of players) {
    const id = num(p.teamId);
    if (!byTeam.has(id)) byTeam.set(id, { alive: 0, knocked: 0, dead: 0, pcobName: p.teamName });
    byTeam.get(id)[playerState(p)]++;
  }
  const killsOf = new Map(teamRows.map((t) => [num(t.teamId), num(t.killNum)]));
  const teams = [...byTeam.entries()].map(([id, c]) => {
    const total = c.alive + c.knocked + c.dead;
    const eliminated = total > 0 && c.alive + c.knocked === 0;
    if (eliminated && !elim.order.has(id)) elim.order.set(id, elim.order.size + 1);
    if (!eliminated) elim.order.delete(id); // diriltme ile geri dönen takım
    const kills = killsOf.has(id) ? killsOf.get(id) : players.filter((p) => num(p.teamId) === id).reduce((s, p) => s + num(p.killNum), 0);
    return { id, ...display(id, c.pcobName), kills, alive: c.alive, knocked: c.knocked, dead: c.dead, total, eliminated, out: elim.order.get(id) || 0 };
  });
  // Ayakta olanlar önce (öldürme, sonra ayakta kalan sayısına göre); elenenler son elenen üstte
  teams.sort((a, b) => (a.eliminated - b.eliminated) || (a.eliminated ? b.out - a.out : (b.kills - a.kills) || (b.alive + b.knocked - a.alive - a.knocked)) || a.id - b.id);

  const teamOfUid = new Map(players.map((p) => [String(p.uId), num(p.teamId)]));
  const kills = Array.isArray(live.data.getkillinfo?.killInfo) ? live.data.getkillinfo.killInfo : [];
  const feed = kills.slice(0, FEED_MAX).map((k) => {
    const ct = teamOfUid.get(String(k.CauserUID));
    const vt = teamOfUid.get(String(k.VictimUID));
    return {
      id: hid(k.CauserUID, k.VictimUID, k.CurGameTime, k.ResultHealthStatus),
      type: String(k.ResultHealthStatus) === "1" ? "knock" : "kill",
      causer: String(k.CauserName || "").slice(0, 32), causerTeam: ct ? display(ct).tag : "", causerLogo: ct ? display(ct).logo : "",
      victim: String(k.VictimName || "").slice(0, 32), victimTeam: vt ? display(vt).tag : "", victimLogo: vt ? display(vt).logo : "",
    };
  });

  const obsUid = String(live.data.getobservingplayer?.observingPlayer?.["0"] || "");
  const op = obsUid ? players.find((p) => String(p.uId) === obsUid) : null;
  const observed = op ? {
    key: hid(obsUid), name: String(op.playerName || "").slice(0, 32), team: display(op.teamId, op.teamName),
    state: playerState(op), health: num(op.health), healthMax: num(op.healthMax) || 100,
    kills: num(op.killNum), damage: Math.round(num(op.damage)), assists: num(op.assists), knockouts: num(op.knockouts), headshots: num(op.headShotNum),
  } : null;

  const aliveTeams = teams.filter((t) => !t.eliminated).length;
  const alivePlayers = teams.reduce((s, t) => s + t.alive + t.knocked, 0);
  return { ...base, hasData: true, aliveTeams, alivePlayers, teams, feed, observed };
}

module.exports = { getToken, rotateToken, tokenOk, saveTeams, teamsInfo, buildState };
