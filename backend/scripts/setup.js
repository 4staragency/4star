// 4WOS ilk kurulum: veritabanını hazırlar, şirket sahibi hesabını ve şirket kaydını oluşturur.
// Kullanım:  node scripts/setup.js --username <ad> --email <e-posta> --password <şifre> [--company "4WOS"]
// Şirket sahibi zaten varsa yeni hesap açmaz (yalnız eksik oyun/şirket kaydını tamamlar).
require("dotenv").config();
const bcrypt = require("bcryptjs");
const prisma = require("../lib/prisma");

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
}

(async () => {
  const owner = await prisma.user.findFirst({ where: { role: "SUPER_ADMIN" } });
  if (!owner) {
    const username = arg("username");
    const email = (arg("email") || "").toLowerCase();
    const password = arg("password") || "";
    if (!username || !email || password.length < 10) {
      console.error("Şirket sahibi hesabı yok. Oluşturmak için:\n  node scripts/setup.js --username <ad> --email <e-posta> --password <en az 10 karakter>");
      process.exit(1);
    }
    await prisma.user.create({ data: { username, email, password: await bcrypt.hash(password, 12), role: "SUPER_ADMIN", isVerified: true } });
    console.log(`Şirket sahibi hesabı oluşturuldu: ${username}`);
  } else {
    console.log(`Şirket sahibi hesabı zaten var: ${owner.username}`);
  }
  if (arg("company")) process.env.COMPANY_NAME = arg("company");
  const orgId = await require("../middleware/org").getCompanyOrgId();
  console.log(`Şirket kaydı hazır (${orgId})`);
  if (!(await prisma.game.count())) {
    await prisma.game.create({ data: { name: "PUBG Mobile", slug: "pubg-mobile" } });
    console.log("Oyun eklendi: PUBG Mobile");
  }
  await prisma.$disconnect();
})().catch(async (e) => { console.error(e); await prisma.$disconnect(); process.exit(1); });
