// AŞAMA B — HTTP entegrasyon testleri için paylaşılan yardımcılar.
// scripts/verify_*.js scriptleriyle aynı pattern: tests/testServer.js
// tarafından globalSetup'ta başlatılan gerçek sunucuya axios ile HTTP isteği
// atar, DB durumunu doğrudan Prisma ile doğrular.
const jwt = require("jsonwebtoken");

const BASE = `http://localhost:${process.env.PORT || 5057}`;
const FRONTEND_ORIGIN = process.env.FRONTEND_URL || "http://localhost:3000";

function tokenFor(user) {
  return jwt.sign({ id: user.id, version: user.tokenVersion ?? 0 }, process.env.JWT_SECRET, { expiresIn: "1h" });
}

function authHeader(user, extra = {}) {
  return { headers: { Authorization: `Bearer ${tokenFor(user)}`, Origin: FRONTEND_ORIGIN, ...extra } };
}

function makeUid(prefix) {
  return () => `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

// Orijinal scriptlerdeki ok(name, cond, detail) pattern'i — tüm alt-kontroller
// toplanır, en sonda tek bir Jest assertion'ıyla (assertAllPassed) topluca
// değerlendirilir. Bu, ~120 orijinal HTTP kontrolünü davranış değişikliği
// olmadan Jest'e taşımayı sağlar (sıralı/duruma-bağlı akış korunur).
function makeRecorder() {
  const results = [];
  function ok(name, cond, detail = "") {
    results.push({ name, pass: !!cond, detail });
    if (!cond) console.log(`❌ ${name}${detail ? " — " + detail : ""}`);
  }
  return { results, ok };
}

function assertAllPassed(results) {
  const failed = results.filter((r) => !r.pass);
  if (failed.length) {
    const detail = failed.map((f) => `  - ${f.name}${f.detail ? " (" + f.detail + ")" : ""}`).join("\n");
    throw new Error(`${failed.length}/${results.length} alt-kontrol başarısız:\n${detail}`);
  }
}

// 4WOS: önceki sürümdeki aktivasyon anahtarı organizasyon sahibine bütün yayın izinlerini otomatik veriyordu.
// 4WOS'ta anahtar yok; role=USER bir ekip üyesine izinler panelden tek tek verilir. Testler aynı
// başlangıç durumunu bununla kurar.
async function grantAllBroadcastPermissions(prisma, organizationId, userId) {
  const { BROADCAST_PERMISSIONS } = require("../lib/permissions");
  await prisma.organization.update({ where: { id: organizationId }, data: { broadcastEngineActive: true } });
  for (const permission of BROADCAST_PERMISSIONS) {
    await prisma.broadcastPermission.upsert({
      where: { organizationId_userId_permission: { organizationId, userId, permission } },
      update: {},
      create: { organizationId, userId, permission, grantedBy: userId },
    });
  }
}

module.exports = { BASE, FRONTEND_ORIGIN, tokenFor, authHeader, makeUid, makeRecorder, assertAllPassed, grantAllBroadcastPermissions };
