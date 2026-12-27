// 2026-12-22 (E4) — aynı anda düzenleme uyarısı. Panel her 15 sn'de "buradayım" der (turnuva + sekme +
// maç). Aynı turnuvada son 40 sn içinde görülen DİĞER kişiler döner; panel aynı sekmedeyse uyarır.
// Yalnız bellekte tutulur (kalıcı değil, kayıt yazılmaz); sunucu yeniden başlayınca boşalır.
const TTL_MS = 40000;
const MAX_PER_TOURNAMENT = 50;
const byTournament = new Map(); // tid → Map(userId → { username, tab, matchId, at })

function clean(v, max) { return typeof v === "string" ? v.replace(/[^\w\-]/g, "").slice(0, max) : null; }

function sweep(m, now) { for (const [k, v] of m) if (now - v.at > TTL_MS) m.delete(k); }

function beat(tournamentId, user, { tab, matchId } = {}, now = Date.now()) {
  let m = byTournament.get(tournamentId);
  if (!m) { m = new Map(); byTournament.set(tournamentId, m); }
  sweep(m, now);
  if (m.size >= MAX_PER_TOURNAMENT && !m.has(user.id)) return others(tournamentId, user.id, now);
  m.set(user.id, { username: user.username, tab: clean(tab, 40), matchId: clean(matchId, 64), at: now });
  return others(tournamentId, user.id, now);
}

function leave(tournamentId, userId) { byTournament.get(tournamentId)?.delete(userId); }

function others(tournamentId, userId, now = Date.now()) {
  const m = byTournament.get(tournamentId);
  if (!m) return [];
  sweep(m, now);
  return [...m.entries()].filter(([k]) => k !== userId).map(([k, v]) => ({ userId: k, username: v.username, tab: v.tab, matchId: v.matchId, secondsAgo: Math.round((now - v.at) / 1000) }));
}

module.exports = { beat, leave, others, TTL_MS };
