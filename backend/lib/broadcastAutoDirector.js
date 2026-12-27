// 2026-12-22 (C1/C2) — otomatik yönetmen.
// C1: maç kesinleşince ayarlardaki sahneleri sırayla oynatır (mevcut sahne akışı zamanlayıcısını
//     kullanır: broadcastLiveExtras.startPlaylist — operatör elle sahne seçerse akış durur).
// C2: seri öldürmede (aynı oyuncu kısa sürede N vuruş) OBS'e "tekrar kaydını kaydet" isteği gönderir —
//     bu sunucudan OBS'e doğrudan bağlanmaz; panel/masaüstü uygulamasındaki OBS bağlantısına
//     `obs:replay-save` olayı yayınlanır, kaydı OBS'in kendi Replay Buffer'ı alır.
const prisma = require("./prisma");
const settings = require("./broadcastAdvancedSettings");
const plans = require("./broadcastPlans");

async function enabledFor(tournamentId) {
  const t = await prisma.tournament.findUnique({ where: { id: tournamentId }, select: { organizationId: true } });
  const ent = await plans.getEntitlement(t?.organizationId || null);
  if (!plans.hasFeature(ent.plan, "autoDirector")) return null;
  const theme = await prisma.broadcastTheme.findUnique({ where: { tournamentId } });
  const raw = settings.parse(theme?.autoDirectorJson);
  if (!raw) return null;
  const cfg = settings.KINDS.autoDirector.clean(raw);
  return cfg;
}

function stepsFrom(cfg) {
  const steps = cfg.steps.map((s) => ({ scene: s.scene, seconds: s.holdSec }));
  if (cfg.thenScene) steps.push({ scene: cfg.thenScene, seconds: 5 });
  return steps;
}

async function onFinalized(io, matchId) {
  const m = await prisma.broadcastMatch.findUnique({ where: { id: matchId }, select: { tournamentId: true } });
  if (!m) return false;
  const cfg = await enabledFor(m.tournamentId);
  if (!cfg?.enabled) return false;
  await require("./broadcastLiveExtras").startPlaylist(io, matchId, stepsFrom(cfg));
  return true;
}

// C2 — seri takibi (bellekte, tek süreç). killerPlayerId başına son vuruş zamanları.
const streaks = new Map();
const STREAK_WINDOW_MS = 20000;
async function onKill(io, matchId, { killerPlayerId, killerTeamId }) {
  if (!killerPlayerId) return null;
  const key = `${matchId}:${killerPlayerId}`;
  const now = Date.now();
  const list = (streaks.get(key) || []).filter((t) => now - t < STREAK_WINDOW_MS);
  list.push(now);
  streaks.set(key, list);
  if (streaks.size > 2000) for (const k of streaks.keys()) { streaks.delete(k); if (streaks.size < 1000) break; }
  const m = await prisma.broadcastMatch.findUnique({ where: { id: matchId }, select: { tournamentId: true } });
  if (!m) return null;
  const cfg = await enabledFor(m.tournamentId);
  if (!cfg?.enabled || !cfg.replayOnStreak || list.length !== cfg.streakMin) return null;
  const payload = { matchId, killerPlayerId, killerTeamId, count: list.length, at: new Date(now).toISOString() };
  // Panel odasına (operatörler) — OBS bağlantısı açık olan panel/masaüstü kaydı alır
  require("./broadcastRealtime").emit(io, m.tournamentId, "obs:replay-save", payload);
  return payload;
}

module.exports = { onFinalized, onKill, stepsFrom, enabledFor };
