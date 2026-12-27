// 2026-12-22 (C4) — maç kesinleşince sonucu Discord kanalına otomatik gönderir.
// Webhook şifreli saklanır (broadcastAdvancedSettings.setAutoPostWebhook), yalnız Discord adresi kabul edilir.
// Instagram/X gibi kanallar uygulama onayı istediği için YOK (dürüstlük notu).
// Gönderim hatası kesinleştirmeyi asla bozmaz: çağıran yer catch'ler, sonuç AdminLog'a yazılır.
const prisma = require("./prisma");
const settings = require("./broadcastAdvancedSettings");
const scoreEngine = require("./broadcastScoreEngine");

const E = (status, message, code) => Object.assign(new Error(message), { status, code });
const md = (s) => String(s ?? "").replace(/([\\*_~`|>[\]()#@<-])/g, "\\$1");
const pad = (n, w = 2) => String(n).padStart(w, " ");

async function post(webhook, body, fetchImpl = global.fetch) {
  let res;
  try {
    res = await fetchImpl(webhook, {
      method: "POST", redirect: "error", headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(10000), body: JSON.stringify({ allowed_mentions: { parse: [] }, ...body }),
    });
  } catch { throw E(502, "Discord'a ulaşılamadı", "DISCORD_UNREACHABLE"); }
  if (res.status === 401 || res.status === 404) throw E(400, "Discord webhook silinmiş ya da geçersiz", "WEBHOOK_INVALID");
  if (res.status === 429) throw E(429, "Discord bekletiyor, biraz sonra tekrar deneyin", "DISCORD_RATE_LIMIT");
  if (!res.ok) throw E(502, `Discord mesajı kabul etmedi (kod ${res.status})`, "DISCORD_ERROR");
  return true;
}

function matchLines(standings) {
  return standings.slice(0, 16).map((t, i) =>
    `\`${pad(t.placement || i + 1)}.\` **${md(t.teamNameSnapshot || t.teamName || "Takım")}** · ${t.kills ?? 0} kill · ${t.totalPoints ?? 0} puan`).join("\n");
}
function overallLines(ranking) {
  return ranking.slice(0, 10).map((t) => `\`${pad(t.rank)}.\` **${md(t.teamName || "Takım")}** · ${t.totalPoints ?? 0} puan`).join("\n");
}

async function buildMatchEmbeds(matchId) {
  const match = await prisma.broadcastMatch.findUnique({ where: { id: matchId }, select: { id: true, matchNo: true, mapName: true, tournamentId: true, groupId: true } });
  if (!match) throw E(404, "Maç bulunamadı");
  const t = await prisma.tournament.findUnique({ where: { id: match.tournamentId }, select: { name: true } });
  const teams = await prisma.broadcastMatchTeam.findMany({ where: { broadcastMatchId: matchId }, orderBy: [{ totalPoints: "desc" }, { kills: "desc" }] });
  const sorted = teams.slice().sort((a, b) => (a.placement || 99) - (b.placement || 99) || b.totalPoints - a.totalPoints);
  const winner = sorted.find((x) => x.placement === 1);
  const embeds = [{
    title: `${t?.name || "Turnuva"} · Maç ${match.matchNo}${match.mapName ? ` · ${match.mapName}` : ""}`.slice(0, 250),
    description: (winner ? `Kazanan: **${md(winner.teamNameSnapshot)}**\n\n` : "") + (matchLines(sorted) || "Sonuç yok"),
    color: 0xe0102a, timestamp: new Date().toISOString(),
  }];
  return { match, tournamentName: t?.name, embeds };
}

async function onMatchFinalized(matchId, fetchImpl) {
  const m = await prisma.broadcastMatch.findUnique({ where: { id: matchId }, select: { tournamentId: true, groupId: true } });
  if (!m) return { sent: false, reason: "no-match" };
  const tournament = await prisma.tournament.findUnique({ where: { id: m.tournamentId }, select: { organizationId: true } });
  const ent = await require("./broadcastPlans").getEntitlement(tournament?.organizationId || null);
  if (!require("./broadcastPlans").hasFeature(ent.plan, "autoPost")) return { sent: false, reason: "plan" };
  const cfg = await settings.rawAutoPost(m.tournamentId);
  if (!cfg?.enabled || !cfg.onMatchFinalized || !cfg.webhook) return { sent: false, reason: "off" };
  const { embeds } = await buildMatchEmbeds(matchId);
  if (cfg.includeOverall) {
    const ranking = await scoreEngine.calculateOverallRanking(m.tournamentId, m.groupId || null).catch(() => []);
    if (ranking.length) embeds.push({ title: "Genel sıralama", description: overallLines(ranking), color: 0x0a0a0a });
  }
  await post(cfg.webhook, { embeds }, fetchImpl);
  return { sent: true };
}

async function sendTest(tournamentId, fetchImpl) {
  const cfg = await settings.rawAutoPost(tournamentId);
  if (!cfg?.webhook) throw E(400, "Önce Discord webhook adresini kaydedin", "WEBHOOK_MISSING");
  const t = await prisma.tournament.findUnique({ where: { id: tournamentId }, select: { name: true } });
  await post(cfg.webhook, { embeds: [{ title: `${t?.name || "Turnuva"} · Deneme`.slice(0, 250), description: `${require("./brand").BRAND_NAME} yayın motoru bağlantısı çalışıyor. Maç kesinleşince sonuçlar buraya gelecek.`, color: require("./brand").BRAND_EMBED_COLOR }] }, fetchImpl);
  return { sent: true };
}

module.exports = { onMatchFinalized, sendTest, buildMatchEmbeds, post };
