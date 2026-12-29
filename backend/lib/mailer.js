// 4STAR e-posta gönderimi (2026-12-27, premium şablon 2026-12-29). SMTP ayarları .env'den gelir; ayar
// yoksa gönderim kapalıdır ve hiçbir yerde "gönderildi" denmez. Gerekenler: SMTP_HOST, SMTP_PORT,
// SMTP_USER, SMTP_PASS, MAIL_FROM (isteğe bağlı SMTP_SECURE=true).
//
// Şablon: koyu lacivert + altın (logo renkleri), tablo tabanlı ve satır içi stilli; Gmail, Outlook,
// Apple Mail ve telefonlarda çalışır. Her e-postanın düz metin sürümü de gönderilir.
// Parçalar: preheader, icon (site/public/brand/mail/<ad>.png), eyebrow, title, lead, paragraphs,
// code (rakam kutuları), codeNote, details (bilgi satırları), after, button, notice, unsubscribeUrl, footer.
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

// Renkler: gece laciverti zemin, logo laciverti başlık, altın vurgular
const C = {
  page: "#05070D", card: "#0B1124", cardLine: "#1B2545", panel: "#101935", panelLine: "#243058",
  head1: "#061446", head2: "#0F33A0", white: "#F4F6FB", text: "#BAC2D6", mute: "#7E89A6", faint: "#566080",
  gold: "#D4A22E", goldDark: "#8A6414", goldLight: "#F2CD55", blue: "#3D6BE0", ink: "#1A1203",
};
const FONT = "'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif";
const MONO = "'SFMono-Regular',Consolas,'Liberation Mono',Menlo,'Courier New',monospace";

const SOCIAL_LABEL = { instagram: "Instagram", youtube: "YouTube", tiktok: "TikTok", twitch: "Twitch", discord: "Discord", x: "X", kick: "Kick" };

// Sosyal hesaplar her e-postada görünür: panelde girilmeyen platform için varsayılan adres kullanılır
const SOCIAL_DEFAULT = {
  instagram: "https://instagram.com/4staresports", youtube: "https://youtube.com/@4staresports", tiktok: "https://tiktok.com/@4staresports",
  twitch: "https://twitch.tv/4staresports", discord: "https://discord.gg/4staresports", x: "https://x.com/4staresports", kick: "https://kick.com/4staresports",
};
function socialList(given = {}) {
  return Object.keys(SOCIAL_LABEL).map((k) => ({ key: k, label: SOCIAL_LABEL[k], url: safeUrl(given[k]) ? given[k] : SOCIAL_DEFAULT[k] }));
}

async function footerInfo() {
  try {
    const c = await require("./site").getContent();
    return { contactEmail: c.contactEmail || "info@4staresports.com", companyName: c.companyName || "", socials: socialList(c.socials || {}) };
  } catch { return { contactEmail: "info@4staresports.com", companyName: "", socials: socialList() }; }
}

// Gmail (iOS/Android) karanlık modu renkleri ters çevirir; koyu zeminler degrade görselle korunur.
// Beyaz/gri yazılar Gmail karanlık modunda tersine dönmesin: iki katmanlı karışım (yalnız Gmail'de etkin).
// Blok olarak sarılır (satır içi sarmal iOS'ta kenar çizgisi bırakıyordu). Altın yazılar sarılmaz.
const G = (s) => `<span class="gs" style="display:block"><span class="gd" style="display:block">${s}</span></span>`;
const GI = (s) => `<span class="gs" style="display:inline-block"><span class="gd" style="display:inline-block">${s}</span></span>`;
const para = (p) => `<p style="margin:0 0 16px;font-family:${FONT};font-size:16px;line-height:26px;color:${C.text}">${G(esc(p).replace(/\n/g, "<br>"))}</p>`;
const hairline = (m = "0") => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:${m}"><tr><td height="1" bgcolor="${C.goldDark}" style="height:1px;line-height:1px;font-size:0;background:${C.goldDark};background-image:linear-gradient(90deg,rgba(138,100,20,0),${C.goldLight} 50%,rgba(138,100,20,0))">&nbsp;</td></tr></table>`;

// Doğrulama kodu: her rakam ayrı kutuda (kopyalarken boşluksuz alınsın diye kutular arası boşluk yok, iç kenar boşluğu var)
function codeBox(code, note) {
  const cells = String(code).split("").map((d) => `<td class="dg" align="center" valign="middle" width="46" height="60" bgcolor="${C.page}" style="width:46px;height:60px;background:${C.page};border:1px solid ${C.goldDark};border-radius:10px;font-family:${MONO};font-size:30px;line-height:60px;font-weight:700;color:${C.goldLight};mso-line-height-rule:exactly">${esc(d)}</td>`).join(`<td class="gap" width="8" style="width:8px;font-size:0;line-height:0">&nbsp;</td>`);
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:6px 0 24px">
<tr><td class="nb" align="center" bgcolor="${C.panel}" style="background:${C.panel};border:1px solid ${C.panelLine};border-radius:16px;padding:26px 14px 22px">
<div style="font-family:${FONT};font-size:11px;line-height:14px;font-weight:700;letter-spacing:3px;text-transform:uppercase;color:${C.gold};margin:0 0 16px">Doğrulama kodu</div>
<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center"><tr>${cells}</tr></table>
${note ? `<div style="font-family:${FONT};font-size:13px;line-height:20px;color:${C.mute};margin:16px 0 0">${G(esc(note))}</div>` : ""}
</td></tr></table>`;
}

function detailRows(details) {
  const list = details.filter((d) => d && d[1]);
  if (!list.length) return "";
  const rows = list.map(([k, v], i) => `<tr>
<td class="nb" style="padding:14px 18px;${i ? `border-top:1px solid ${C.panelLine};` : ""}font-family:${FONT};font-size:12px;line-height:18px;letter-spacing:1px;text-transform:uppercase;color:${C.mute};width:34%;vertical-align:top">${G(esc(k))}</td>
<td class="nb" style="padding:14px 18px;${i ? `border-top:1px solid ${C.panelLine};` : ""}font-family:${FONT};font-size:14px;line-height:20px;color:${C.white};font-weight:600;vertical-align:top">${G(esc(v))}</td></tr>`).join("");
  return `<table class="nb" role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.panel}" style="margin:4px 0 24px;background:${C.panel};border:1px solid ${C.panelLine};border-radius:14px">${rows}</table>`;
}

function buttonHtml(button) {
  const url = safeUrl(button.url);
  if (!url) return "";
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:6px 0 10px"><tr><td align="center">
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
<td align="center" bgcolor="${C.gold}" style="border-radius:12px;background:${C.gold};background-image:linear-gradient(135deg,${C.goldLight},${C.gold} 55%,${C.goldDark})">
<!--[if mso]><v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" href="${esc(url)}" style="height:52px;v-text-anchor:middle;width:280px" arcsize="23%" stroke="f" fillcolor="${C.gold}"><center style="color:${C.ink};font-family:Arial,sans-serif;font-size:15px;font-weight:bold;letter-spacing:1px">${esc(button.label)}</center></v:roundrect><![endif]-->
<!--[if !mso]><!--><a href="${esc(url)}" target="_blank" style="display:inline-block;padding:16px 38px;font-family:${FONT};font-size:15px;line-height:20px;font-weight:700;letter-spacing:1px;color:${C.ink};text-decoration:none;border-radius:12px">${esc(button.label)}</a><!--<![endif]-->
</td></tr></table></td></tr></table>
<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:0 auto 24px"><tr>
<td style="font-family:${FONT};font-size:12px;line-height:16px;white-space:nowrap;text-align:center"><a href="${esc(url)}" style="color:${C.mute};text-decoration:none"><img src="${esc(siteUrl())}/brand/mail/kilit.png" width="11" height="11" alt="" style="display:inline-block;width:11px;height:11px;border:0;vertical-align:-1px;margin-right:5px">${GI(esc(shortUrl(url)))}</a></td>
</tr></table>`;
}

function noticeBox(text) {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 4px"><tr>
<td width="3" bgcolor="${C.gold}" style="width:3px;background:${C.gold};border-radius:3px 0 0 3px;font-size:0">&nbsp;</td>
<td bgcolor="${C.panel}" style="background:${C.panel};border-radius:0 12px 12px 0;padding:16px 18px">
<div style="font-family:${FONT};font-size:11px;line-height:14px;font-weight:700;letter-spacing:2px;text-transform:uppercase;color:${C.gold};margin:0 0 6px">Güvenlik</div>
<div style="font-family:${FONT};font-size:13px;line-height:21px;color:${C.text}">${G(esc(text).replace(/\n/g, "<br>"))}</div></td></tr></table>`;
}

// Bağlantının kısa ve okunur hali (alan adı + yol; sorgu ve anahtar gösterilmez)
function shortUrl(u) {
  try { const x = new URL(u); const p = x.pathname.replace(/\/+$/, ""); const s = x.host.replace(/^www\./, "") + p; return s.length > 42 ? s.slice(0, 40) + "…" : s; } catch { return String(u).slice(0, 42); }
}

function layout(o, info) {
  const site = siteUrl();
  const year = new Date().getFullYear();
  // Sosyal medya: altın simgeler (site/public/brand/mail/s-<ad>.png), her biri hesaba bağlı
  const socials = info.socials.length ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:0 auto"><tr>${info.socials.map((s) => `<td class="sp" style="padding:0 5px"><a href="${esc(s.url)}" target="_blank" title="${esc(s.label)}" style="text-decoration:none"><img class="si" src="${esc(site)}/brand/mail/s-${esc(s.key)}.png" width="38" height="38" alt="${esc(s.label)}" style="display:block;width:38px;height:38px;border:0"></a></td>`).join("")}</tr></table>` : "";
  // Alt bilgi kartı: destek e-postası ve web sitesi (telefonda alt alta)
  const label = (x) => `<div style="font-size:10px;line-height:14px;letter-spacing:2.5px;text-transform:uppercase;color:${C.gold};font-weight:700;margin:0 0 6px">${x}</div>`;
  const siteHost = site.replace(/^https?:\/\//, "");
  const cell = (lab, href, val, sub, extra) => `<td class="nb col${extra ? " col2" : ""}" width="50%" valign="top" style="width:50%;padding:18px 20px;${extra ? `border-left:1px solid ${C.cardLine};` : ""}font-family:${FONT};text-align:left">${label(lab)}<a href="${esc(href)}" style="display:block;color:${C.white};font-size:15px;line-height:22px;font-weight:700;text-decoration:none;word-break:break-all">${G(esc(val))}</a><div style="color:${C.mute};font-size:12px;line-height:18px;margin-top:4px">${G(sub)}</div></td>`;
  const contact = `<table class="nb" role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;background:${C.card};border:1px solid ${C.cardLine};border-radius:16px;margin:0 0 22px"><tr>${
    info.contactEmail ? cell("Destek", `mailto:${info.contactEmail}`, info.contactEmail, "Sorularınız için bize yazın") : ""}${
    cell("Web sitesi", site, siteHost, "Turnuvalar, takımlar ve duyurular", !!info.contactEmail)}</tr></table>`;
  const legalLinks = [["Gizlilik Politikası", "/gizlilik"], ["KVKK Aydınlatma Metni", "/kvkk"], ["Çerez Politikası", "/cerez"]]
    .map(([l, p]) => `<a href="${esc(site)}${p}" style="color:${C.mute};text-decoration:none">${l}</a>`).join(`<span style="color:${C.faint}">&nbsp;&nbsp;|&nbsp;&nbsp;</span>`);
  const owner = info.companyName || `${BRAND_NAME} Esports`;
  const unsub = safeUrl(o.unsubscribeUrl);
  const icon = o.icon ? `<img src="${esc(site)}/brand/mail/${esc(o.icon)}.png" width="88" height="88" alt="" style="display:block;margin:0 auto 18px;width:88px;height:88px">` : "";
  return `<!doctype html>
<html lang="tr" xmlns="http://www.w3.org/1999/xhtml" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="X-UA-Compatible" content="IE=edge">
<meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark">
<title>${esc(o.subject || o.title)}</title>
<!--[if mso]><noscript><xml><o:OfficeDocumentSettings><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml></noscript><![endif]-->
<style>
  :root{color-scheme:light dark;supported-color-schemes:light dark}
  body{margin:0!important;padding:0!important;width:100%!important;-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%}
  table,td{border-collapse:separate;mso-table-lspace:0;mso-table-rspace:0}
  img{border:0;outline:none;text-decoration:none;-ms-interpolation-mode:bicubic}
  a[x-apple-data-detectors]{color:inherit!important;text-decoration:none!important}
  u + .body .gs{background:#000;mix-blend-mode:screen}
  u + .body .gd{background:#000;mix-blend-mode:difference}
  u + .body .nb{border-color:transparent!important}
  @media only screen and (max-width:620px){
    .w{width:100%!important}
    .px{padding-left:22px!important;padding-right:22px!important}
    .h1{font-size:24px!important;line-height:32px!important}
    .dg{width:38px!important;height:52px!important;font-size:26px!important;line-height:52px!important}
    .gap{width:5px!important}
    .sp{padding:0 3px!important}
    .si{width:32px!important;height:32px!important}
    .col{display:block!important;width:100%!important;box-sizing:border-box}
    .col2{border-left:0!important;border-top:1px solid ${C.cardLine}!important}
  }
</style></head>
<body class="body" style="margin:0;padding:0">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all">${esc(o.preheader || "")}&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
<tr><td align="center" style="padding:36px 12px 44px">

<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.card}" class="w nb" style="width:600px;max-width:600px;background:${C.card};border:1px solid ${C.cardLine};border-radius:20px">
  <tr><td align="center" bgcolor="${C.head1}" style="background:${C.head1};background-image:radial-gradient(120% 140% at 50% 0%,${C.head2} 0%,${C.head1} 62%);border-radius:20px 20px 0 0;padding:34px 24px 30px">
    <a href="${esc(site)}" target="_blank" style="text-decoration:none"><img src="${esc(site)}/brand/logo-192.png" width="60" height="60" alt="${esc(BRAND_NAME)}" style="display:block;margin:0 auto 14px;width:60px;height:60px"></a>
    <img src="${esc(site)}/brand/mail/baslik.png" width="240" height="48" alt="${esc(BRAND_NAME)} · PUBG Mobile E-Spor" style="display:block;margin:0 auto;width:240px;height:48px;border:0">
  </td></tr>
  <tr><td style="padding:0">${hairline()}</td></tr>
  <tr><td class="px" style="padding:40px 46px 10px" align="center">
    ${icon}
    ${o.eyebrow ? `<div style="font-family:${FONT};font-size:11px;line-height:14px;font-weight:700;letter-spacing:3.5px;text-transform:uppercase;color:${C.gold};margin:0 0 12px">${esc(o.eyebrow)}</div>` : ""}
    <h1 class="h1" style="margin:0 0 14px;font-family:${FONT};font-size:30px;line-height:38px;font-weight:800;letter-spacing:-.3px;color:${C.white}">${G(esc(o.title))}</h1>
    ${o.lead ? `<p style="margin:0 auto 6px;max-width:440px;font-family:${FONT};font-size:16px;line-height:26px;color:${C.text}">${G(esc(o.lead))}</p>` : ""}
  </td></tr>
  <tr><td class="px" style="padding:22px 46px 8px">
    ${(o.paragraphs || []).map(para).join("")}
    ${o.code ? codeBox(o.code, o.codeNote) : ""}
    ${o.details?.length ? detailRows(o.details) : ""}
    ${(o.after || []).map(para).join("")}
    ${o.button ? buttonHtml(o.button) : ""}
    ${o.notice ? noticeBox(o.notice) : ""}
  </td></tr>
  <tr><td class="px" style="padding:22px 46px 38px">
    ${hairline("0 0 22px")}
    <p style="margin:0;font-family:${FONT};font-size:14px;line-height:22px;color:${C.mute}">${G("Saygılarımızla,")}</p>
    <p style="margin:2px 0 0;font-family:${FONT};font-size:16px;line-height:24px;font-weight:700;letter-spacing:.5px;color:${C.white}">${GI(esc(BRAND_NAME))} <span style="color:${C.gold}">Ekibi</span></p>
  </td></tr>
</table>

<table role="presentation" class="w" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:600px">
  <tr><td class="px" align="center" style="padding:28px 30px 0;font-family:${FONT};font-size:12px;line-height:20px;color:${C.mute}">
    ${socials ? `<div style="margin:0 0 6px;font-size:11px;letter-spacing:3px;text-transform:uppercase;color:${C.gold};font-weight:700">Bizi takip edin</div><div style="margin:10px 0 20px">${socials}</div>` : ""}
    ${o.footer ? `<div style="margin:0 0 10px">${esc(o.footer)}</div>` : ""}
    ${contact}
    ${unsub ? `<div style="margin:0 0 14px">Bu e-postaları almak istemiyorsanız <a href="${esc(unsub)}" style="color:${C.goldLight};text-decoration:underline">abonelikten çıkabilirsiniz</a>.</div>` : ""}
    <div style="margin:0 0 14px;font-size:11px;line-height:18px;letter-spacing:.4px">${legalLinks}</div>
    <div style="height:1px;line-height:1px;font-size:1px;background:${C.cardLine};margin:0 auto 14px;width:64px">&nbsp;</div>
    <div style="color:${C.mute};font-size:11px;line-height:18px;letter-spacing:.3px">© ${year} ${esc(owner)}. Tüm hakları saklıdır.</div>
    <div style="color:${C.faint};font-size:11px;line-height:18px;margin-top:2px">Bu e-posta ${esc(BRAND_NAME)} hesabınızla ilgili olarak otomatik gönderilmiştir.</div>
  </td></tr>
</table>

</td></tr></table>
</body></html>`;
}

function textVersion(o, info) {
  const L = [`${BRAND_NAME}`, "=".repeat(BRAND_NAME.length), ""];
  if (o.eyebrow) L.push(o.eyebrow.toUpperCase());
  L.push(o.title, "");
  if (o.lead) L.push(o.lead, "");
  for (const p of o.paragraphs || []) L.push(p, "");
  if (o.code) L.push(`Doğrulama kodu: ${o.code}`, ...(o.codeNote ? [o.codeNote] : []), "");
  for (const [k, v] of (o.details || []).filter((d) => d && d[1])) L.push(`${k}: ${v}`);
  if (o.details?.length) L.push("");
  for (const p of o.after || []) L.push(p, "");
  if (o.button && safeUrl(o.button.url)) L.push(`${o.button.label}: ${o.button.url}`, "");
  if (o.notice) L.push(`Güvenlik: ${o.notice}`, "");
  L.push("Saygılarımızla,", `${BRAND_NAME} Ekibi`, "", "—");
  if (o.footer) L.push(o.footer);
  for (const s of info.socials) L.push(`${s.label}: ${s.url}`);
  if (info.contactEmail) L.push(`Destek: ${info.contactEmail}`);
  L.push(`Web sitesi: ${siteUrl()}`);
  if (safeUrl(o.unsubscribeUrl)) L.push(`Abonelikten çıkmak için: ${o.unsubscribeUrl}`);
  L.push(siteUrl());
  return L.join("\n");
}

function protectBg(html) {
  const dark = [C.card, C.panel, C.page, C.head1, C.gold];
  return html.replace(/background:(#[0-9A-Fa-f]{6})(?=[;"])/g, (m, c) => (dark.includes(c) ? `background:${c};background-image:linear-gradient(${c},${c})` : m))
    .replace(/background-image:linear-gradient\((#[0-9A-Fa-f]{6}),\1\);background-image:/g, "background-image:");
}

async function render(o) {
  const info = await footerInfo();
  return { html: protectBg(layout(o, info)), text: textVersion(o, info) };
}

async function send(o) {
  const t = getTransport();
  if (!t) throw Object.assign(new Error("E-posta servisi kurulu değil"), { status: 503, code: "MAIL_OFF" });
  const { html, text } = await render(o);
  const headers = { ...(o.headers || {}) };
  if (safeUrl(o.unsubscribeUrl) && !headers["List-Unsubscribe"]) headers["List-Unsubscribe"] = `<${o.unsubscribeUrl}>`;
  // Kayıt: tür, alıcı, konu, sonuç (kodlar konuda geçtiği için konu kaydında 6 haneli sayılar gizlenir)
  const logRow = (status, error) => require("./prisma").siteMailLog.create({ data: { kind: String(o.kind || "diger").slice(0, 40), to: String(o.to).slice(0, 160), subject: String(o.subject || "").replace(/\b\d{6}\b/g, "••••••").slice(0, 200), status, error: error ? String(error).slice(0, 200) : null } }).catch(() => {});
  try {
    await t.sendMail({ from: process.env.MAIL_FROM, to: o.to, ...(o.replyTo ? { replyTo: o.replyTo } : {}), subject: o.subject, text, html, headers });
    logRow("SENT");
  } catch (e) {
    logger.warn(`E-posta gönderilemedi (${o.kind || o.subject}): ${e.message}`);
    logRow("FAILED", e.message);
    throw Object.assign(new Error("E-posta gönderilemedi"), { status: 502, code: "MAIL_FAIL" });
  }
}

async function verify() {
  const t = getTransport();
  if (!t) return { configured: false, ok: false };
  try { await t.verify(); return { configured: true, ok: true }; } catch (e) { return { configured: true, ok: false, error: e.message.slice(0, 160) }; }
}

// 90 günden eski e-posta kayıtları ve iletişim mesajları silinir
function startLogCleanup() {
  const run = async () => {
    const p = require("./prisma"); const before = new Date(Date.now() - 90 * 864e5);
    await p.siteMailLog.deleteMany({ where: { createdAt: { lt: before } } }).catch(() => {});
    await p.siteContactMessage.deleteMany({ where: { createdAt: { lt: before } } }).catch(() => {});
  };
  setTimeout(run, 10 * 60e3).unref?.();
  setInterval(run, 12 * 3600e3).unref?.();
}

module.exports = { isConfigured, send, render, verify, siteUrl, startLogCleanup };
