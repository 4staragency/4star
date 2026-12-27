// 4WOS yayın motoru — canlı harita akışı (2026-12-19, kullanıcı: "oyundaki haritayı çizeceğim,
// gerçek harita canlı olarak buraya aktarılacak").
//
// Gözlemci ekranı (yayınlayan) çizilen harita alanını WebRTC ile doğrudan OBS ekranına (izleyen)
// gönderir. Burası yalnız iki tarafı tanıştırır; görüntü sunucudan GEÇMEZ. Tek istisna: doğrudan
// bağlantı kurulamazsa JPEG kareler buradan aktarılır (diske ya da veritabanına yazılmaz).
// Durum bellekte tutulur: yayınlayan kopunca akış biter.
const jwt = require("jsonwebtoken");

const MAX_VIEWERS = 8;
const MAX_SIGNAL = 64 * 1024;
const MAX_FRAME = 700 * 1024;
// 2026-12-19 (ikinci tur): iki kanal — "map" (oyundaki harita) ve "match" (maç görüntüsü).
const CHANNELS = ["map", "match"];
const cleanChannel = (c) => (CHANNELS.includes(c) ? c : "map");
const keyOf = (matchId, ch) => `${matchId}|${ch}`;
const feeds = new Map(); // matchId|kanal → { socket, tournamentId, viewers: Map<socketId, { socket, frames }> }

// Kısa ömürlü anahtar: yetki REST ucunda (requireBroadcastPermission) denetlenir, her bağlanışta yenisi alınır.
const issueKey = ({ matchId, tournamentId, userId, ch }) =>
  jwt.sign({ typ: "mapfeed", ch: cleanChannel(ch), matchId, tournamentId, uid: userId }, process.env.JWT_SECRET, { expiresIn: "2m" });
function verifyKey(token) {
  try {
    const d = jwt.verify(token, process.env.JWT_SECRET);
    return d.typ === "mapfeed" && d.matchId && d.tournamentId ? d : null;
  } catch { return null; }
}

const one = (matchId, ch) => { const f = feeds.get(keyOf(matchId, ch)); return { live: !!f, viewers: f?.viewers.size || 0 }; };
const status = (matchId) => ({ ...one(matchId, "map"), match: one(matchId, "match") });

const signalOk = (d) => { try { return d && typeof d === "object" && JSON.stringify(d).length <= MAX_SIGNAL; } catch { return false; } };
const tellFrames = (feed) => feed.socket.emit("map:frames", { on: [...feed.viewers.values()].some((v) => v.frames) });

function attachPublisher(ns, socket) {
  const { matchId, tournamentId, ch } = socket.mapFeed;
  const key = keyOf(matchId, ch);
  const old = feeds.get(key);
  const feed = { socket, tournamentId, viewers: new Map() };
  feeds.set(key, feed);
  if (old) { old.socket.emit("map:replaced"); old.socket.disconnect(true); }
  ns.to(tournamentId).emit("map:live", { matchId, ch, live: true });

  socket.on("map:signal", ({ to, data } = {}) => {
    const v = feed.viewers.get(to);
    if (v && signalOk(data)) v.socket.emit("map:signal", { matchId, ch, data });
  });
  socket.on("map:frame", (buf) => {
    if (!Buffer.isBuffer(buf) || buf.length > MAX_FRAME) return;
    for (const v of feed.viewers.values()) if (v.frames) v.socket.volatile.emit("map:frame", { matchId, ch, buf });
  });
  socket.on("disconnect", () => {
    if (feeds.get(key) !== feed) return; // yerine yenisi geçti
    feeds.delete(key);
    ns.to(tournamentId).emit("map:live", { matchId, ch, live: false });
  });
}

function attachViewer(socket) {
  const watching = new Map(); // kanal → feed
  const leave = (ch) => {
    const feed = watching.get(ch);
    if (!feed) return;
    watching.delete(ch);
    if (!feed.viewers.delete(socket.id)) return;
    feed.socket.emit("map:viewer-gone", { id: socket.id });
    tellFrames(feed);
  };
  socket.on("map:watch", ({ matchId, small, ch: rawCh } = {}, ack) => {
    const ch = cleanChannel(rawCh);
    leave(ch);
    const feed = feeds.get(keyOf(matchId, ch));
    const ok = !!feed && feed.tournamentId === socket.tournamentId && feed.viewers.size < MAX_VIEWERS;
    if (typeof ack === "function") ack({ live: ok });
    if (!ok) return;
    feed.viewers.set(socket.id, { socket, frames: false });
    watching.set(ch, feed);
    feed.socket.emit("map:viewer", { id: socket.id, small: !!small });
  });
  socket.on("map:unwatch", (p) => leave(cleanChannel(p?.ch)));
  socket.on("map:signal", ({ data, ch } = {}) => {
    const feed = watching.get(cleanChannel(ch));
    if (feed?.viewers.has(socket.id) && signalOk(data)) feed.socket.emit("map:signal", { from: socket.id, data });
  });
  socket.on("map:frames", ({ on, ch } = {}) => {
    const feed = watching.get(cleanChannel(ch));
    const v = feed?.viewers.get(socket.id);
    if (!v) return;
    v.frames = !!on;
    tellFrames(feed);
  });
  socket.on("disconnect", () => CHANNELS.forEach(leave));
}

module.exports = { cleanChannel, issueKey, verifyKey, status, attachPublisher, attachViewer };
