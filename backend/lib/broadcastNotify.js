// 4WOS — yayın olaylarını organizasyon ekibine iletir: panel bildirimi (Notification + socket) ve
// isteğe bağlı webhook (Organization.broadcastWebhookUrl; Discord `content` + Slack `text`).
// E-posta kanalı ayrı bir posta altyapısına bağlıydı, 4WOS'a alınmadı.
const https = require("https");
const http = require("http");
const prisma = require("./prisma");

const LEVEL_EMOJI = { INFO: "ℹ️", SUCCESS: "✅", WARNING: "⚠️", CRITICAL: "🔴" };

// İkinci tur Faz F (yayın motoru v2 şartnamesi bölüm 23/26 — çok kanallı bildirim).
// lib/monitor.js'teki sendDiscord ile AYNI ham http/https istek deseni
// (fire-and-forget, hata sessizce yutulur) — farkı: URL sabit bir env
// değişkeni değil, org bazlı DB alanından (Organization.broadcastWebhookUrl)
// geliyor. Payload hem Discord'un okuduğu `content` hem Slack'in okuduğu
// `text` alanını taşır — ikisi de kendi alanını okur, diğerini yoksayar,
// sağlayıcıya özel ayrı bir entegrasyon İCAT EDİLMEDİ.
function sendWebhook(webhookUrl, { title, body }) {
  if (!webhookUrl) return;
  try {
    const text = body ? `${title}\n${body}` : title;
    const payload = JSON.stringify({ content: text, text });
    const parsed = new URL(webhookUrl);
    const isHttps = parsed.protocol === "https:";
    const req = (isHttps ? https : http).request({
      hostname: parsed.hostname,
      path: parsed.pathname + parsed.search,
      method: "POST",
      headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) },
    });
    req.on("error", () => {});
    req.write(payload);
    req.end();
  } catch {
    // sessizce yut — üçüncü parti bir webhook URL'i, ana akışı asla bozmamalı
  }
}

async function notifyTournamentStaff(io, tournamentId, { level = "INFO", title, body, link, type }) {
  if (!tournamentId) return;
  try {
    const tournament = await prisma.tournament.findUnique({ where: { id: tournamentId }, select: { organizationId: true } });
    if (!tournament?.organizationId) return;
    const [members, organization] = await Promise.all([
      prisma.orgMember.findMany({ where: { orgId: tournament.organizationId }, select: { userId: true } }),
      prisma.organization.findUnique({ where: { id: tournament.organizationId }, select: { broadcastWebhookUrl: true } }),
    ]);
    if (!members.length) return;

    const fullTitle = `${LEVEL_EMOJI[level] || ""} ${title}`.trim();
    const safeBody = body || ""; // Notification.body zorunlu alan — çağıranların hepsi body vermiyor
    await prisma.notification.createMany({
      data: members.map((m) => ({ userId: m.userId, title: fullTitle, body: safeBody, type: type || "BROADCAST_ENGINE", link: link || null })),
    });
    if (io) {
      members.forEach((m) => io.to(`user_${m.userId}`).emit("broadcast_notification", { title: fullTitle, body: safeBody, link }));
    }

    if (organization?.broadcastWebhookUrl) sendWebhook(organization.broadcastWebhookUrl, { title: fullTitle, body: safeBody });
  } catch {
    // Bildirim gönterilememesi ANA akışı (skor/maç işlemleri) asla bozmamalı —
    // her çağıran zaten fire-and-forget (.catch) ile çağırıyor, burada da
    // sessizce yutuluyor (defense in depth).
  }
}

module.exports = { notifyTournamentStaff, LEVEL_EMOJI };
