// 2026-12-29 — ACİL DURUM: telefon ve kurtarma kodları kaybolursa, sunucuda bir yöneticinin
// doğrulama uygulamasını kapatır ve o hesabın bütün panel oturumlarını sonlandırır.
// Kullanım (sunucuda, backend klasöründe):  node scripts/panel-2fa-sifirla.js <kullanıcı adı>
// İşlem denetim kaydına yazılır ve hesabın e-postasına bildirim gider.
require("dotenv").config({ path: require("path").join(__dirname, "..", ".env") });
const prisma = require("../lib/prisma");
const { writeLog } = require("../middleware/adminLog");

(async () => {
  const name = String(process.argv[2] || "").trim();
  if (!name) { console.log("Kullanım: node scripts/panel-2fa-sifirla.js <kullanıcı adı>"); process.exit(1); }
  const u = await prisma.user.findFirst({ where: { username: name }, select: { id: true, username: true, email: true, totpEnabled: true } });
  if (!u) { console.log("Hesap bulunamadı"); process.exit(1); }
  if (!u.totpEnabled) { console.log("Bu hesapta doğrulama uygulaması zaten kapalı"); process.exit(0); }
  await prisma.user.update({ where: { id: u.id }, data: { totpEnabled: false, totpSecret: null, totpRecovery: null, totpEnabledAt: null, totpLastStep: null, tokenVersion: { increment: 1 } } });
  await prisma.adminSession.updateMany({ where: { userId: u.id, revokedAt: null }, data: { revokedAt: new Date() } });
  await writeLog(u.id, "2FA_DISABLE", "User", u.id, `${u.username}: doğrulama uygulaması sunucudan acil durum betiğiyle kapatıldı`, "sunucu", "panel-2fa-sifirla");
  try {
    const mailer = require("../lib/mailer");
    if (mailer.isConfigured()) await mailer.send(require("../lib/memberMails").admin2fa(u, "disabled", "Sunucu (acil durum betiği)", new Intl.DateTimeFormat("tr-TR", { timeZone: "Europe/Istanbul", dateStyle: "long", timeStyle: "short" }).format(new Date())));
  } catch { /* e-posta gitmese de işlem tamam */ }
  console.log(`${u.username}: doğrulama uygulaması kapatıldı, bütün oturumlar sonlandırıldı.`);
  process.exit(0);
})().catch((e) => { console.log("HATA", e.message); process.exit(1); });
