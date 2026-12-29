// 4WOS — giriş (routes/auth.js) ve şirket yönetimi (routes/manage.js) kuralları.
const axios = require("axios");
const bcrypt = require("bcryptjs");
const prisma = require("../lib/prisma");
const { BASE, FRONTEND_ORIGIN, authHeader, makeUid } = require("./integrationHelpers");

const uid = makeUid("fw");
const PW = "Mavi-Deniz-48271"; // 2026-12-29 şifre kuralına uygun
const created = [];
const tournaments = [];

async function mkUser(role, extra = {}) {
  const u = await prisma.user.create({ data: { username: uid().slice(0, 30), email: `${uid()}@4wos.test`, password: await bcrypt.hash(PW, 4), role, ...extra } });
  created.push(u.id);
  // Sunucu tarafı panel oturumu (yeniden doğrulama da yeni sayılır)
  const s = await prisma.adminSession.create({ data: { userId: u.id, expiresAt: new Date(Date.now() + 3600e3), reauthAt: new Date() } });
  return { ...u, sid: s.id };
}
const st = (p) => p.then((r) => r.status).catch((e) => e.response?.status);

afterAll(async () => {
  await prisma.tournament.deleteMany({ where: { id: { in: tournaments } } });
  const extra = await prisma.user.findMany({ where: { email: { endsWith: "@4wos.test" } }, select: { id: true } });
  const ids = [...new Set([...created, ...extra.map((u) => u.id)])];
  await prisma.adminLog.deleteMany({ where: { adminId: { in: ids } } });
  await prisma.adminSession.deleteMany({ where: { userId: { in: ids } } });
  await prisma.orgMember.deleteMany({ where: { userId: { in: ids } } });
  await prisma.user.deleteMany({ where: { id: { in: ids } } });
  await prisma.$disconnect();
});

describe("giriş", () => {
  test("doğru şifreyle çerez verilir; yanlış şifre ve pasif hesap reddedilir", async () => {
    const u = await mkUser("BROADCAST_OPERATOR");
    const h = { headers: { Origin: FRONTEND_ORIGIN } };
    const ok = await axios.post(`${BASE}/api/auth/login`, { login: u.username, password: PW }, h);
    expect(ok.data.user.role).toBe("BROADCAST_OPERATOR");
    expect(String(ok.headers["set-cookie"])).toMatch(/accessToken=.*HttpOnly/i);
    expect(await st(axios.post(`${BASE}/api/auth/login`, { login: u.email, password: "yanlis-sifre" }, h))).toBe(401);
    await prisma.user.update({ where: { id: u.id }, data: { isBanned: true } });
    expect(await st(axios.post(`${BASE}/api/auth/login`, { login: u.username, password: PW }, h))).toBe(403);
  });

  test("CSRF: yabancı Origin'den gelen yazma isteği reddedilir", async () => {
    expect(await st(axios.post(`${BASE}/api/auth/login`, { login: "x", password: "y" }, { headers: { Origin: "https://kotu-site.example" } }))).toBe(403);
  });

  test("her yerden çıkış eski token'ı geçersiz kılar", async () => {
    const u = await mkUser("ADMIN");
    const auth = authHeader(u);
    expect((await axios.get(`${BASE}/api/auth/me`, auth)).status).toBe(200);
    await axios.post(`${BASE}/api/auth/logout-all`, {}, auth);
    expect(await st(axios.get(`${BASE}/api/auth/me`, auth))).toBe(401);
  });
});

describe("ekip hesapları", () => {
  test("ADMIN operatör açar ama ADMIN/SUPER_ADMIN açamaz; operatör hesap açamaz", async () => {
    await mkUser("SUPER_ADMIN"); // şirket kaydı yoksa sahibe bağlı oluşturulur
    const admin = await mkUser("ADMIN");
    const op = await mkUser("BROADCAST_OPERATOR");
    const body = (role) => ({ username: uid().slice(0, 30), email: `${uid()}@4wos.test`, password: PW, role });
    const r = await axios.post(`${BASE}/api/manage/users`, body("BROADCAST_OPERATOR"), authHeader(admin));
    expect(r.data.user.role).toBe("BROADCAST_OPERATOR");
    expect(await prisma.orgMember.count({ where: { userId: r.data.user.id } })).toBe(1);
    expect(await st(axios.post(`${BASE}/api/manage/users`, body("ADMIN"), authHeader(admin)))).toBe(403);
    expect(await st(axios.post(`${BASE}/api/manage/users`, body("SUPER_ADMIN"), authHeader(admin)))).toBe(403);
    expect(await st(axios.post(`${BASE}/api/manage/users`, body("USER"), authHeader(op)))).toBe(403);
    expect(await st(axios.post(`${BASE}/api/manage/users`, { ...body("USER"), password: "kisa" }, authHeader(admin)))).toBe(400);
  });

  test("son şirket sahibi düşürülemez; kendi rolünü değiştiremez; pasif yapılınca oturumu kapanır", async () => {
    const others = await prisma.user.count({ where: { role: "SUPER_ADMIN", isBanned: false } });
    const owner = await mkUser("SUPER_ADMIN");
    const owner2 = await mkUser("SUPER_ADMIN");
    expect(await st(axios.patch(`${BASE}/api/manage/users/${owner.id}`, { role: "ADMIN" }, authHeader(owner)))).toBe(400);
    const op = await mkUser("BROADCAST_OPERATOR");
    const opAuth = authHeader(op);
    await axios.patch(`${BASE}/api/manage/users/${op.id}`, { isBanned: true }, authHeader(owner));
    expect(await st(axios.get(`${BASE}/api/auth/me`, opAuth))).toBe(403); // pasif hesap: açık oturum da reddedilir
    if (others === 0) {
      await axios.patch(`${BASE}/api/manage/users/${owner2.id}`, { role: "ADMIN" }, authHeader(owner));
      const r = await st(axios.patch(`${BASE}/api/manage/users/${owner.id}`, { isBanned: true }, authHeader(owner2)));
      expect(r).toBe(403); // owner2 artık ADMIN → sahibi düzenleyemez
    }
  });
});

describe("turnuva ve takım", () => {
  test("ADMIN turnuva açar (şirket organizasyonuna bağlı), iptal eder; operatör açamaz", async () => {
    const owner = await mkUser("SUPER_ADMIN");
    const admin = await mkUser("ADMIN");
    const op = await mkUser("BROADCAST_OPERATOR");
    if (!(await prisma.game.count())) await prisma.game.create({ data: { name: `Oyun ${uid()}`, slug: uid() } });
    void owner;
    const r = await axios.post(`${BASE}/api/manage/tournaments`, { name: "4WOS Test Ligi", startDate: new Date().toISOString() }, authHeader(admin));
    tournaments.push(r.data.tournament.id);
    const t = await prisma.tournament.findUnique({ where: { id: r.data.tournament.id }, select: { organizationId: true, slug: true } });
    expect(t.organizationId).toBeTruthy();
    expect(t.slug).toMatch(/^4wos-test-ligi/);
    expect(await st(axios.post(`${BASE}/api/manage/tournaments`, { name: "Olmamalı", startDate: new Date().toISOString() }, authHeader(op)))).toBe(403);
    expect(await st(axios.post(`${BASE}/api/manage/tournaments`, { name: "x", startDate: "dün" }, authHeader(admin)))).toBe(400);
    const c = await axios.post(`${BASE}/api/manage/tournaments/${r.data.tournament.id}/cancel`, { reason: "test" }, authHeader(admin));
    expect(c.data.tournament.status).toBe("CANCELLED");
    const logs = await prisma.adminLog.count({ where: { entityId: r.data.tournament.id } });
    expect(logs).toBeGreaterThanOrEqual(2);

    // İşlem kaydı: operatör yalnız tek turnuvanın kaydını görür (IP'siz); genel kayıt yöneticiye açık
    const scoped = await axios.get(`${BASE}/api/manage/audit-log`, { ...authHeader(op), params: { entity: "Tournament", entityId: r.data.tournament.id } });
    expect(scoped.data.logs.length).toBeGreaterThanOrEqual(2);
    expect(scoped.data.logs.every((l) => l.entityId === r.data.tournament.id && l.ip === undefined)).toBe(true);
    expect(await st(axios.get(`${BASE}/api/manage/audit-log`, authHeader(op)))).toBe(403);
    expect(await st(axios.get(`${BASE}/api/manage/audit-log`, { ...authHeader(op), params: { entity: "User", entityId: op.id } }))).toBe(400);
    const all = await axios.get(`${BASE}/api/manage/audit-log`, authHeader(admin));
    expect(all.data.rows.length).toBeGreaterThan(0);
  });

  test("takım: yalnız yüklenmiş görsel adresi logo olabilir", async () => {
    const op = await mkUser("BROADCAST_OPERATOR");
    expect(await st(axios.post(`${BASE}/api/manage/teams`, { name: `T ${uid()}`, logo: "https://baska-site.example/logo.png" }, authHeader(op)))).toBe(400);
    const r = await axios.post(`${BASE}/api/manage/teams`, { name: `T ${uid()}`, tag: "AB C", country: "tr" }, authHeader(op));
    expect(r.data.team.tag).toBe("ABC");
    expect(r.data.team.country).toBe("TR");
    await prisma.team.delete({ where: { id: r.data.team.id } });
  });
});
