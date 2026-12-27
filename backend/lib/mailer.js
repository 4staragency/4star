// 4STAR e-posta gönderimi (2026-12-27). SMTP ayarları .env'den gelir; ayar yoksa gönderim kapalıdır
// ve hiçbir yerde "gönderildi" denmez. Gerekenler: SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, MAIL_FROM
// (isteğe bağlı SMTP_SECURE=true). Her sağlayıcı (Brevo, Resend SMTP, Gmail iş hesabı, Yandex vb.) olur.
const nodemailer = require("nodemailer");
const logger = require("./logger");
const { BRAND_NAME } = require("./brand");

let transport = null;
const isConfigured = () => !!(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS && process.env.MAIL_FROM);

function getTransport() {
  if (!isConfigured()) return null;
  if (!transport) {
    const port = Number(process.env.SMTP_PORT) || 587;
    transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST, port,
      secure: process.env.SMTP_SECURE === "true" || port === 465,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
      pool: true, maxConnections: 2, maxMessages: 200,
    });
  }
  return transport;
}

const siteUrl = () => (process.env.SITE_URL || "http://localhost:3200").replace(/\/+$/, "");
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// Sade, markalı HTML şablonu (koyu zemin, altın vurgu). Metin sürümü de eklenir.
function layout({ title, paragraphs = [], button, footer }) {
  const ps = paragraphs.map((p) => `<p style="margin:0 0 14px;color:#C9CEDB;font-size:15px;line-height:1.6">${esc(p).replace(/\n/g, "<br>")}</p>`).join("");
  const btn = button ? `<p style="margin:22px 0"><a href="${esc(button.url)}" style="display:inline-block;background:#D4A22E;color:#120D02;text-decoration:none;font-weight:700;padding:12px 22px;letter-spacing:.06em">${esc(button.label)}</a></p><p style="margin:0 0 14px;color:#7C88AA;font-size:12px;word-break:break-all">${esc(button.url)}</p>` : "";
  return `<!doctype html><html lang="tr"><body style="margin:0;background:#07080B;font-family:Segoe UI,Arial,sans-serif">
<table width="100%" cellpadding="0" cellspacing="0" style="background:#07080B;padding:28px 12px"><tr><td align="center">
<table width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:#0E1016;border-top:3px solid #D4A22E">
<tr><td style="padding:26px 28px 6px"><img src="${siteUrl()}/brand/logo-192.png" width="44" height="44" alt="" style="vertical-align:middle"> <b style="color:#F2CD55;font-size:20px;letter-spacing:.1em;vertical-align:middle">${esc(BRAND_NAME)}</b></td></tr>
<tr><td style="padding:10px 28px 24px"><h1 style="margin:0 0 16px;color:#F3F1EA;font-size:20px">${esc(title)}</h1>${ps}${btn}</td></tr>
<tr><td style="padding:16px 28px;border-top:1px solid #1C2030;color:#6F7585;font-size:12px;line-height:1.5">${footer ? esc(footer) : `Bu e-posta ${esc(BRAND_NAME)} sitesinden gönderildi.`}</td></tr>
</table></td></tr></table></body></html>`;
}

async function send({ to, subject, title, paragraphs, button, footer, headers }) {
  const t = getTransport();
  if (!t) throw Object.assign(new Error("E-posta servisi kurulu değil"), { status: 503, code: "MAIL_OFF" });
  const text = [title, "", ...(paragraphs || []), button ? `\n${button.label}: ${button.url}` : "", footer ? `\n${footer}` : ""].join("\n");
  try {
    await t.sendMail({ from: process.env.MAIL_FROM, to, subject, text, html: layout({ title, paragraphs, button, footer }), headers });
  } catch (e) {
    logger.warn(`E-posta gönderilemedi (${subject}): ${e.message}`);
    throw Object.assign(new Error("E-posta gönderilemedi"), { status: 502, code: "MAIL_FAIL" });
  }
}

async function verify() {
  const t = getTransport();
  if (!t) return { configured: false, ok: false };
  try { await t.verify(); return { configured: true, ok: true }; } catch (e) { return { configured: true, ok: false, error: e.message.slice(0, 160) }; }
}

module.exports = { isConfigured, send, verify, siteUrl };
