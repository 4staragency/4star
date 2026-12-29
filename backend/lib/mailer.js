// 4STAR e-posta gönderimi (2026-12-27, şablon 2026-12-29). SMTP ayarları .env'den gelir; ayar yoksa
// gönderim kapalıdır ve hiçbir yerde "gönderildi" denmez. Gerekenler: SMTP_HOST, SMTP_PORT, SMTP_USER,
// SMTP_PASS, MAIL_FROM (isteğe bağlı SMTP_SECURE=true).
//
// Şablon: tablo tabanlı, satır içi stilli (Gmail / Outlook / Apple Mail / mobil uyumlu), 600 px.
// Lacivert başlık + altın vurgu (logo renkleri), beyaz içerik kartı, ayrıca düz metin sürümü.
// Parçalar: preheader, eyebrow, title, paragraphs, code (doğrulama kodu kutusu), details (bilgi satırları),
// button, notice (güvenlik notu), unsubscribeUrl (bülten), footer (ek alt bilgi).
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
const safeUrl = (u) => (/^(https?:|mailto:)/i.test(String(u || "")) ? String(u) : "");

// Renkler (logo): lacivert #00287A / #1745B8, altın #8A6414 / #D4A22E / #F2CD55
const C = {
  page: "#EDF0F5", card: "#FFFFFF", navy: "#00287A", navy2: "#1745B8", ink: "#0B1B3F", body: "#3A4458",
  mute: "#6B7488", line: "#E4E8EF", gold: "#D4A22E", goldDark: "#8A6414", goldLight: "#F2CD55",
  codeBg: "#FBF6E8", codeLine: "#E8D6A6", noteBg: "#F2F5FC",
};
const FONT = "'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif";

const SOCIAL_LABEL = { instagram: "Instagram", youtube: "YouTube", tiktok: "TikTok", twitch: "Twitch", discord: "Discord", x: "X", kick: "Kick" };

async function footerInfo() {
  try {
    const c = await require("./site").getContent();
    const socials = Object.entries(c.socials || {}).filter(([k, v]) => SOCIAL_LABEL[k] && safeUrl(v)).map(([k, v]) => ({ label: SOCIAL_LABEL[k], url: v }));
    return { contactEmail: c.contactEmail || "", socials };
  } catch { return { contactEmail: "", socials: [] }; }
}

function para(p) {
  return `<p style="margin:0 0 16px;font-family:${FONT};font-size:16px;line-height:26px;color:${C.body}">${esc(p).replace(/\n/g, "<br>")}</p>`;
}

function codeBox(code, note) {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 22px">
<tr><td align="center" bgcolor="${C.codeBg}" style="background:${C.codeBg};border:1px solid ${C.codeLine};border-radius:14px;padding:26px 16px 22px">
<div style="font-family:${FONT};font-size:11px;font-weight:700;letter-spacing:3px;text-transform:uppercase;color:${C.goldDark};margin:0 0 12px">Doğrulama kodu</div>
<div class="code" style="font-family:'SFMono-Regular',Consolas,'Liberation Mono',Menlo,'Courier New',monospace;font-size:38px;line-height:44px;font-weight:700;letter-spacing:10px;white-space:nowrap;color:${C.navy};margin:0;padding-left:10px">${esc(String(code))}</div>
${note ? `<div style="font-family:${FONT};font-size:13px;line-height:20px;color:${C.mute};margin:12px 0 0">${esc(note)}</div>` : ""}
</td></tr></table>`;
}

function detailRows(details) {
  const rows = details.filter((d) => d && d[1]).map(([k, v], i) => `<tr>
<td style="padding:12px 0;${i ? `border-top:1px solid ${C.line};` : ""}font-family:${FONT};font-size:13px;line-height:20px;color:${C.mute};width:38%;vertical-align:top">${esc(k)}</td>
<td style="padding:12px 0;${i ? `border-top:1px solid ${C.line};` : ""}font-family:${FONT};font-size:14px;line-height:20px;color:${C.ink};font-weight:600;vertical-align:top">${esc(v)}</td></tr>`).join("");
  return rows ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:4px 0 22px;border-top:1px solid ${C.line};border-bottom:1px solid ${C.line}">${rows}</table>` : "";
}

function buttonHtml(button) {
  const url = safeUrl(button.url);
  if (!url) return "";
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:6px 0 18px"><tr>
<td align="center" bgcolor="${C.gold}" style="border-radius:10px;background:${C.gold}">
<!--[if mso]><v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" href="${esc(url)}" style="height:50px;v-text-anchor:middle;width:260px" arcsize="20%" stroke="f" fillcolor="${C.gold}"><center style="color:#1B1405;font-family:Arial,sans-serif;font-size:15px;font-weight:bold">${esc(button.label)}</center></v:roundrect><![endif]-->
<!--[if !mso]><!--><a href="${esc(url)}" target="_blank" style="display:inline-block;padding:15px 32px;font-family:${FONT};font-size:15px;font-weight:700;letter-spacing:.3px;color:#1B1405;text-decoration:none;border-radius:10px;background:${C.gold}">${esc(button.label)}</a><!--<![endif]-->
</td></tr></table>
<p style="margin:0 0 20px;font-family:${FONT};font-size:12px;line-height:18px;color:${C.mute}">Düğme çalışmazsa bu bağlantıyı tarayıcınıza yapıştırın:<br><a href="${esc(url)}" style="color:${C.navy2};word-break:break-all;text-decoration:underline">${esc(url)}</a></p>`;
}

function noticeBox(text) {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:6px 0 6px"><tr>
<td bgcolor="${C.noteBg}" style="background:${C.noteBg};border-left:3px solid ${C.navy2};border-radius:6px;padding:14px 16px;font-family:${FONT};font-size:13px;line-height:20px;color:${C.body}">${esc(text).replace(/\n/g, "<br>")}</td></tr></table>`;
}

function layout(o, info) {
  const site = siteUrl();
  const year = new Date().getFullYear();
  const socials = info.socials.map((s) => `<a href="${esc(s.url)}" target="_blank" style="color:${C.navy2};text-decoration:none;font-weight:600">${esc(s.label)}</a>`).join(`<span style="color:#B7BECC">&nbsp;&nbsp;·&nbsp;&nbsp;</span>`);
  const contact = info.contactEmail ? `Sorularınız için <a href="mailto:${esc(info.contactEmail)}" style="color:${C.navy2};text-decoration:none">${esc(info.contactEmail)}</a>` : "";
  const unsub = safeUrl(o.unsubscribeUrl);
  return `<!doctype html>
<html lang="tr" xmlns="http://www.w3.org/1999/xhtml" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="X-UA-Compatible" content="IE=edge">
<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light">
<title>${esc(o.subject || o.title)}</title>
<!--[if mso]><noscript><xml><o:OfficeDocumentSettings><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml></noscript><![endif]-->
<style>
  body{margin:0!important;padding:0!important;width:100%!important;-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%}
  table,td{border-collapse:collapse;mso-table-lspace:0;mso-table-rspace:0}
  img{border:0;outline:none;text-decoration:none;-ms-interpolation-mode:bicubic}
  a[x-apple-data-detectors]{color:inherit!important;text-decoration:none!important}
  @media only screen and (max-width:620px){
    .w{width:100%!important}
    .px{padding-left:22px!important;padding-right:22px!important}
    .h1{font-size:22px!important;line-height:30px!important}
    .code{font-size:32px!important;letter-spacing:7px!important;padding-left:7px!important}
  }
</style></head>
<body style="margin:0;padding:0;background:${C.page}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all">${esc(o.preheader || "")}&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.page}" style="background:${C.page}">
<tr><td align="center" style="padding:32px 12px 40px">

<table role="presentation" class="w" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:600px">
  <tr><td height="4" bgcolor="${C.gold}" style="height:4px;line-height:4px;font-size:0;border-radius:14px 14px 0 0;background:${C.gold};background-image:linear-gradient(90deg,${C.goldDark},${C.goldLight} 50%,${C.goldDark})">&nbsp;</td></tr>
  <tr><td align="center" bgcolor="${C.navy}" style="background:${C.navy};background-image:linear-gradient(135deg,${C.navy} 0%,${C.navy2} 100%);padding:30px 24px 26px">
    <a href="${esc(site)}" target="_blank" style="text-decoration:none"><img src="${esc(site)}/brand/logo-192.png" width="64" height="64" alt="${esc(BRAND_NAME)}" style="display:block;margin:0 auto 12px;width:64px;height:64px"></a>
    <div style="font-family:${FONT};font-size:22px;line-height:26px;font-weight:800;letter-spacing:6px;color:${C.goldLight}">${esc(BRAND_NAME)}</div>
    <div style="font-family:${FONT};font-size:11px;line-height:16px;font-weight:600;letter-spacing:3px;color:#B9C8EE;margin-top:6px;text-transform:uppercase">PUBG Mobile E-Spor</div>
  </td></tr>
  <tr><td class="px" bgcolor="${C.card}" style="background:${C.card};padding:38px 44px 30px;border-radius:0 0 14px 14px">
    ${o.eyebrow ? `<div style="font-family:${FONT};font-size:12px;line-height:16px;font-weight:700;letter-spacing:2.5px;text-transform:uppercase;color:${C.goldDark};margin:0 0 10px">${esc(o.eyebrow)}</div>` : ""}
    <h1 class="h1" style="margin:0 0 20px;font-family:${FONT};font-size:26px;line-height:34px;font-weight:800;color:${C.ink}">${esc(o.title)}</h1>
    ${(o.paragraphs || []).map(para).join("")}
    ${o.code ? codeBox(o.code, o.codeNote) : ""}
    ${o.details?.length ? detailRows(o.details) : ""}
    ${(o.after || []).map(para).join("")}
    ${o.button ? buttonHtml(o.button) : ""}
    ${o.notice ? noticeBox(o.notice) : ""}
    <p style="margin:26px 0 0;font-family:${FONT};font-size:15px;line-height:24px;color:${C.body}">Saygılarımızla,<br><b style="color:${C.ink}">${esc(BRAND_NAME)} Ekibi</b></p>
  </td></tr>
</table>

<table role="presentation" class="w" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:600px">
  <tr><td class="px" align="center" style="padding:26px 30px 0;font-family:${FONT};font-size:12px;line-height:20px;color:${C.mute}">
    ${socials ? `<div style="margin:0 0 12px;font-size:13px">${socials}</div>` : ""}
    ${o.footer ? `<div style="margin:0 0 10px">${esc(o.footer)}</div>` : ""}
    ${contact ? `<div style="margin:0 0 10px">${contact}</div>` : ""}
    ${unsub ? `<div style="margin:0 0 10px">Bu e-postaları almak istemiyorsanız <a href="${esc(unsub)}" style="color:${C.navy2};text-decoration:underline">abonelikten çıkabilirsiniz</a>.</div>` : ""}
    <div style="margin:0 0 6px"><a href="${esc(site)}" style="color:${C.mute};text-decoration:none">${esc(site.replace(/^https?:\/\//, ""))}</a>&nbsp;&nbsp;·&nbsp;&nbsp;<a href="${esc(site)}/gizlilik" style="color:${C.mute};text-decoration:none">Gizlilik</a>&nbsp;&nbsp;·&nbsp;&nbsp;<a href="${esc(site)}/kvkk" style="color:${C.mute};text-decoration:none">KVKK</a></div>
    <div style="color:#9AA2B3">© ${year} ${esc(BRAND_NAME)}. Bu e-posta ${esc(BRAND_NAME)} sitesi tarafından otomatik gönderildi.</div>
  </td></tr>
</table>

</td></tr></table>
</body></html>`;
}

function textVersion(o, info) {
  const L = [];
  if (o.eyebrow) L.push(o.eyebrow.toUpperCase());
  L.push(o.title, "");
  for (const p of o.paragraphs || []) L.push(p, "");
  if (o.code) L.push(`Doğrulama kodu: ${o.code}`, ...(o.codeNote ? [o.codeNote] : []), "");
  for (const [k, v] of (o.details || []).filter((d) => d && d[1])) L.push(`${k}: ${v}`);
  if (o.details?.length) L.push("");
  for (const p of o.after || []) L.push(p, "");
  if (o.button && safeUrl(o.button.url)) L.push(`${o.button.label}: ${o.button.url}`, "");
  if (o.notice) L.push(o.notice, "");
  L.push("Saygılarımızla,", `${BRAND_NAME} Ekibi`, "", "—");
  if (o.footer) L.push(o.footer);
  if (info.contactEmail) L.push(`Sorularınız için: ${info.contactEmail}`);
  if (safeUrl(o.unsubscribeUrl)) L.push(`Abonelikten çıkmak için: ${o.unsubscribeUrl}`);
  L.push(siteUrl());
  return L.join("\n");
}

async function render(o) {
  const info = await footerInfo();
  return { html: layout(o, info), text: textVersion(o, info) };
}

async function send(o) {
  const t = getTransport();
  if (!t) throw Object.assign(new Error("E-posta servisi kurulu değil"), { status: 503, code: "MAIL_OFF" });
  const { html, text } = await render(o);
  const headers = { ...(o.headers || {}) };
  if (safeUrl(o.unsubscribeUrl) && !headers["List-Unsubscribe"]) headers["List-Unsubscribe"] = `<${o.unsubscribeUrl}>`;
  try {
    await t.sendMail({ from: process.env.MAIL_FROM, to: o.to, subject: o.subject, text, html, headers });
  } catch (e) {
    logger.warn(`E-posta gönderilemedi (${o.subject}): ${e.message}`);
    throw Object.assign(new Error("E-posta gönderilemedi"), { status: 502, code: "MAIL_FAIL" });
  }
}

async function verify() {
  const t = getTransport();
  if (!t) return { configured: false, ok: false };
  try { await t.verify(); return { configured: true, ok: true }; } catch (e) { return { configured: true, ok: false, error: e.message.slice(0, 160) }; }
}

module.exports = { isConfigured, send, render, verify, siteUrl };
