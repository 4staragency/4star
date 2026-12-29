// 2026-12-29 — Başvuru ve iletişim e-postaları. Hepsi arka planda gönderilir; e-posta
// gönderilemezse başvuru yine kaydedilir (hata yalnız e-posta kayıtlarına düşer).
const mailer = require("./mailer");
const mails = require("./memberMails");
const site = require("./site");
const logger = require("./logger");

const BUDGET = { "0-25K": "25.000 TL altı", "25K-50K": "25-50 bin TL", "50K-100K": "50-100 bin TL", "100K-250K": "100-250 bin TL", "250K+": "250 bin TL üstü", BELIRSIZ: "Belli değil" };
const okAddr = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e || "") && !/\.(local|test|example|invalid)$/i.test(e);
const fire = (p, what) => p.catch((e) => logger.warn(`${what} e-postası gönderilemedi: ${e.message}`));
const panel = (q) => `${require("./adminSecurity").panelUrl()}/?b=${q}`;

async function adminAddress() {
  const c = await site.getContent();
  const a = c.adminNotifyEmail || c.contactEmail || "";
  return okAddr(a) ? a : null;
}

function teamReceived(team, member) {
  if (!mailer.isConfigured()) return;
  const to = member?.email || team.captainEmail;
  if (okAddr(to)) fire(mailer.send(mails.teamReceived(to, member?.displayName || team.captainName || "", team.name)), "Takım başvurusu");
  fire((async () => {
    const admin = await adminAddress();
    if (!admin) return;
    const rows = [["Takım", team.name], ["Etiket", team.tag || "-"], ["Şehir", team.city || "-"], ["Kaptan", team.captainName || "-"], ["Başvuran üye", member ? `${member.displayName} (${member.email})` : "-"]];
    await mailer.send(mails.adminNewApplication(admin, "takım başvurusu", team.name, rows, panel("teams")));
  })(), "Yönetici takım bildirimi");
}

function appReceived(a) {
  if (!mailer.isConfigured()) return;
  if (okAddr(a.contactEmail)) fire(mailer.send(mails.appReceived(a)), "Başvuru alındı");
  fire((async () => {
    const admin = await adminAddress();
    if (!admin) return;
    let d = {};
    try { d = JSON.parse(a.dataJson || "{}"); } catch { d = {}; }
    const rows = a.type === "SPONSOR"
      ? [["Firma", a.title], ["Sektör", d.sector || "-"], ["Paket", d.package || "-"], ["Bütçe", BUDGET[d.budget] || "-"]]
      : [["Turnuva", a.title], ["Düzenleyen", d.organizer || "-"], ["Format", d.format || "-"], ["Takım sayısı", String(d.teamCount || "-")], ["Başlangıç", d.startDate || "-"]];
    rows.push(["İletişim", `${a.contactName} · ${a.contactEmail}${a.contactPhone ? ` · ${a.contactPhone}` : ""}`]);
    const msg = mails.adminNewApplication(admin, a.type === "SPONSOR" ? "sponsorluk başvurusu" : "turnuva düzenleme başvurusu", a.title, rows, panel(a.type === "SPONSOR" ? "sponsorApps" : "tournamentApps"));
    msg.replyTo = a.contactEmail;
    await mailer.send(msg);
  })(), "Yönetici başvuru bildirimi");
}

// Panelden durum değişince (yalnız "e-posta gönder" seçiliyse). true/false döner.
async function appStatus(a) {
  if (!mailer.isConfigured() || !okAddr(a.contactEmail)) return false;
  const m = mails.appStatus(a);
  if (!m) return false;
  await mailer.send(m);
  return true;
}

function contact(msg) {
  if (!mailer.isConfigured()) return;
  fire((async () => {
    const admin = await adminAddress();
    if (admin) await mailer.send(mails.contactToAdmin(admin, msg, panel("contact")));
  })(), "İletişim bildirimi");
  if (okAddr(msg.email)) fire(mailer.send(mails.contactReceived(msg)), "İletişim alındı");
}

module.exports = { adminAddress, teamReceived, appReceived, appStatus, contact, okAddr };
