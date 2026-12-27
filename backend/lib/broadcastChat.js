// 2026-12-22 (D1) — Twitch / YouTube sohbetinden anket oyu.
// Twitch: girişsiz (anonim "justinfan" kullanıcı adıyla) IRC — yalnız okur, sohbete yazmaz.
//   Bağlantı TLS irc.chat.twitch.tv:6697 (Node'un kendi tls modülü; ek paket yok).
// YouTube: Data API v3 liveChatMessages — sunucuda YOUTUBE_API_KEY gerekir; yoksa çalışmaz (dürüst).
// Okuyucu yalnız turnuvada AÇIK bir anket varken ve ayar + paket uygunken çalışır; anket kapanınca durur.
// Oy anahtarı: "tw:<kullanıcı adı>" / "yt:<kanal kimliği>" — kişi başı tek oy (değiştirilebilir).
const tls = require("tls");
const prisma = require("./prisma");
const polls = require("./broadcastPolls");
const settings = require("./broadcastAdvancedSettings");
const plans = require("./broadcastPlans");

const readers = new Map(); // tournamentId → { twitch, youtube, pollId, cfgKey }

function parseVote(message, command) {
  const m = String(message || "").trim().toLowerCase();
  if (!m.startsWith(command)) return null;
  const rest = m.slice(command.length).trim();
  const n = rest.match(/^(\d{1,2})\b/);
  return n ? n[1].replace(/^0+/, "") || "0" : null;
}

// ── Twitch (anonim IRC) ──
function startTwitch(channel, onMessage, { connect = tls.connect } = {}) {
  let sock = null; let closed = false; let retry = 0; let buf = "";
  const open = () => {
    if (closed) return;
    sock = connect(6697, "irc.chat.twitch.tv", { servername: "irc.chat.twitch.tv" });
    sock.setEncoding("utf8");
    sock.on("secureConnect", () => {
      retry = 0;
      const nick = `justinfan${Math.floor(10000 + Math.random() * 80000)}`;
      sock.write(`PASS SCHMOOPIIE\r\nNICK ${nick}\r\nJOIN #${channel}\r\n`);
    });
    sock.on("data", (chunk) => {
      buf += chunk;
      const lines = buf.split("\r\n"); buf = lines.pop();
      for (const line of lines) {
        if (line.startsWith("PING")) { sock.write(`PONG${line.slice(4)}\r\n`); continue; }
        const m = line.match(/^:([^!]+)![^ ]+ PRIVMSG #[^ ]+ :(.*)$/);
        if (m) onMessage(m[1].toLowerCase(), m[2]);
      }
      if (buf.length > 16384) buf = "";
    });
    const again = () => { if (closed) return; retry = Math.min(retry + 1, 6); const t = setTimeout(open, 1000 * 2 ** retry); if (t.unref) t.unref(); };
    sock.on("error", () => {});
    sock.on("close", again);
  };
  open();
  return { stop() { closed = true; try { sock?.end(); sock?.destroy(); } catch { /* yok */ } } };
}

// ── YouTube (Data API, yoklama) ──
function startYouTube(videoId, onMessage, { fetchImpl = global.fetch, key = process.env.YOUTUBE_API_KEY } = {}) {
  if (!key) return { stop() {}, unavailable: "YOUTUBE_API_KEY tanımlı değil" };
  let closed = false; let chatId = null; let pageToken = null; let timer = null; let first = true;
  const schedule = (ms) => { if (closed) return; timer = setTimeout(tick, Math.max(2000, Math.min(ms || 5000, 30000))); if (timer.unref) timer.unref(); };
  const tick = async () => {
    try {
      if (!chatId) {
        const r = await fetchImpl(`https://www.googleapis.com/youtube/v3/videos?part=liveStreamingDetails&id=${encodeURIComponent(videoId)}&key=${encodeURIComponent(key)}`, { signal: AbortSignal.timeout(8000) });
        const j = await r.json();
        chatId = j?.items?.[0]?.liveStreamingDetails?.activeLiveChatId || null;
        if (!chatId) return schedule(30000);
      }
      const url = `https://www.googleapis.com/youtube/v3/liveChat/messages?part=snippet,authorDetails&liveChatId=${encodeURIComponent(chatId)}&key=${encodeURIComponent(key)}${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ""}`;
      const r = await fetchImpl(url, { signal: AbortSignal.timeout(8000) });
      const j = await r.json();
      pageToken = j?.nextPageToken || pageToken;
      // ilk sayfa geçmiş mesajlardır: oylamadan önceki mesajlar sayılmaz
      if (!first) for (const it of j?.items || []) onMessage(it?.authorDetails?.channelId, it?.snippet?.displayMessage);
      first = false;
      schedule(j?.pollingIntervalMillis);
    } catch { schedule(10000); }
  };
  tick();
  return { stop() { closed = true; if (timer) clearTimeout(timer); } };
}

async function eligible(tournamentId) {
  const t = await prisma.tournament.findUnique({ where: { id: tournamentId }, select: { organizationId: true } });
  const ent = await plans.getEntitlement(t?.organizationId || null);
  if (!plans.hasFeature(ent.plan, "chat")) return null;
  const theme = await prisma.broadcastTheme.findUnique({ where: { tournamentId } });
  const cfg = settings.KINDS.chat.clean(settings.parse(theme?.chatJson) || {});
  return cfg.enabled ? cfg : null;
}

// Turnuvanın okuyucularını açık anket + ayara göre aç/kapat (anket açılınca/kapanınca, ayar kaydedilince çağrılır).
async function sync(tournamentId, deps = {}) {
  const cfg = await eligible(tournamentId);
  const poll = cfg ? await polls.openPoll(tournamentId) : null;
  const cur = readers.get(tournamentId);
  const key = cfg && poll ? `${poll.id}|${cfg.twitchChannel}|${cfg.youtubeVideoId}|${cfg.command}` : null;
  if (cur && cur.cfgKey === key) return status(tournamentId);
  if (cur) { cur.twitch?.stop(); cur.youtube?.stop(); readers.delete(tournamentId); }
  if (!key) return status(tournamentId);
  const pollId = poll.id;
  const handler = (src) => (who, msg) => {
    const opt = parseVote(msg, cfg.command);
    if (!opt || !who) return;
    polls.vote(pollId, `${src === "TWITCH" ? "tw" : "yt"}:${who}`, opt, src).catch(() => {});
  };
  const r = { pollId, cfgKey: key, twitch: null, youtube: null, youtubeUnavailable: null };
  if (cfg.twitchChannel) r.twitch = startTwitch(cfg.twitchChannel, handler("TWITCH"), deps);
  if (cfg.youtubeVideoId) { r.youtube = startYouTube(cfg.youtubeVideoId, handler("YOUTUBE"), deps); r.youtubeUnavailable = r.youtube.unavailable || null; }
  readers.set(tournamentId, r);
  return status(tournamentId);
}

function status(tournamentId) {
  const r = readers.get(tournamentId);
  return { running: !!r, pollId: r?.pollId || null, twitch: !!r?.twitch, youtube: !!(r?.youtube && !r.youtubeUnavailable), youtubeUnavailable: r?.youtubeUnavailable || null };
}

function stopAll() { for (const [, r] of readers) { r.twitch?.stop(); r.youtube?.stop(); } readers.clear(); }

module.exports = { parseVote, startTwitch, startYouTube, sync, status, stopAll };
