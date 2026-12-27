// Denetim madde-8: eşzamanlı admin çakışması. İki operatör aynı maçın
// sahnesini/canlı durumunu aynı anda değiştirirse önceden son yazan sessizce
// diğerini eziyordu. Burada TTL'li bir "soft lock" var — sert bir kilit değil
// (bağlantı kopan admin turnuvayı süresiz kilitlemesin diye LOCK_TTL_MS sonra
// otomatik düşer), sadece "şu an kim kontrol ediyor" görünürlüğü + kazara
// üzerine yazmayı engeller.
const prisma = require("./prisma");

const LOCK_TTL_MS = 30_000; // 30 sn — heartbeat bundan kısa aralıkla yenilenmeli

function isExpired(lockedAt) {
  if (!lockedAt) return true;
  return Date.now() - new Date(lockedAt).getTime() > LOCK_TTL_MS;
}

// Uçtan uca denetim Bulgu #16 (2026-09-11) — eski sürüm önce findUnique ile
// OKUYUP sonra upsert ile YAZIYORDU (check-then-act): iki eşzamanlı acquireLock
// çağrısı ikisi de kilidi boş/süresi-dolmuş görüp geçebiliyordu, upsert
// sahiplik kontrolü yapmadan koşulsuz üzerine yazdığı için ikisi de {ok:true}
// alıyordu (son yazan sessizce kazanıyordu — TOCTOU/lost-update). Şimdi tek bir
// koşullu `updateMany` (WHERE lockedBy boş/süresi-dolmuş/zaten-bizim İSE yaz)
// kullanılıyor — SQLite bu WHERE+UPDATE'i TEK bir atomik ifade olarak
// çalıştırır, aradan başka bir transaction giremez. `count===0` dönerse ya
// kilit gerçekten başkasında ya da satır hiç yok — ikinci durumda atomik
// `create()` denenir (P2002'ye düşerse, updateMany bir kez daha denenir).
async function acquireLock(broadcastMatchId, userId, userName) {
  const now = new Date();
  const expiredCutoff = new Date(now.getTime() - LOCK_TTL_MS);
  const freeOrOursCondition = {
    OR: [{ lockedBy: null }, { lockedBy: userId }, { lockedAt: { lt: expiredCutoff } }],
  };

  const claimed = await prisma.broadcastLiveMatchState.updateMany({
    where: { broadcastMatchId, ...freeOrOursCondition },
    data: { lockedBy: userId, lockedByName: userName, lockedAt: now },
  });
  if (claimed.count > 0) return { ok: true };

  // Satır hiç yoksa (ilk kilitleme denemesi) updateMany 0 satır bulur — atomik create dene.
  try {
    await prisma.broadcastLiveMatchState.create({
      data: { broadcastMatchId, lockedBy: userId, lockedByName: userName, lockedAt: now },
    });
    return { ok: true };
  } catch (err) {
    if (err.code !== "P2002") throw err; // beklenmeyen hata — olduğu gibi fırlat
    // Aradaki anda başka bir istek satırı oluşturdu — koşullu update'i bir kez daha dene.
    const retried = await prisma.broadcastLiveMatchState.updateMany({
      where: { broadcastMatchId, ...freeOrOursCondition },
      data: { lockedBy: userId, lockedByName: userName, lockedAt: now },
    });
    if (retried.count > 0) return { ok: true };
  }

  const state = await prisma.broadcastLiveMatchState.findUnique({ where: { broadcastMatchId } });
  return { ok: false, holder: { userId: state?.lockedBy, userName: state?.lockedByName, lockedAt: state?.lockedAt } };
}

async function releaseLock(broadcastMatchId, userId) {
  await prisma.broadcastLiveMatchState.updateMany({
    where: { broadcastMatchId, lockedBy: userId },
    data: { lockedBy: null, lockedByName: null, lockedAt: null },
  });
}

// Yazma uçlarında kullanılır: kilit başka birinde ve süresi dolmamışsa reddeder.
// Kilit hiç alınmamışsa (state hiç kurulmamış/lockedBy null) engellemez — lock
// akışı OPSİYONELDİR, eski davranış (kilitsiz kontrol) bozulmaz.
async function assertNotLockedByOther(broadcastMatchId, userId) {
  const state = await prisma.broadcastLiveMatchState.findUnique({ where: { broadcastMatchId } });
  if (state?.lockedBy && state.lockedBy !== userId && !isExpired(state.lockedAt)) {
    const err = new Error(`Bu maçı şu an ${state.lockedByName || "başka bir admin"} kontrol ediyor`);
    err.status = 409;
    err.holder = { userId: state.lockedBy, userName: state.lockedByName, lockedAt: state.lockedAt };
    throw err;
  }
}

// ── Faz C (yayın motoru v2 şartnamesi bölüm 37) — çoklu operatör kilidi ────────────
// Yukarıdaki PROGRAM_CONTROL mekanizması (BroadcastLiveMatchState üzerinden)
// BİLİNÇLİ OLARAK dokunulmadı. Bu bölüm, spec'in istediği 4 YENİ kilit tipini
// (SCORE_EDITING/FINALIZATION/LOBBY_MAPPING/THEME_PUBLISHING) ayrı bir tabloda
// (BroadcastOperatorLock) yönetir — aynı TTL/holder mantığı, farklı kaynak.
// Aynı Bulgu #16 düzeltmesi — acquireLock'taki atomik updateMany+create deseni.
// NOT: BroadcastOperatorLock.lockedBy şemada NON-nullable (String, ...LiveMatchState'in
// aksine) — bu yüzden "lockedBy: null" koşulu buraya EKLENMEDİ (hem hiçbir zaman
// eşleşmez hem de Prisma non-nullable alanda null filtresini reddeder); "boş" durum
// zaten satırın hiç var olmaması demek, o da aşağıdaki create() dalıyla ele alınıyor.
async function acquireResourceLock(scopeId, lockType, userId, userName) {
  const now = new Date();
  const expiredCutoff = new Date(now.getTime() - LOCK_TTL_MS);
  const freeOrOursCondition = {
    OR: [{ lockedBy: userId }, { lockedAt: { lt: expiredCutoff } }],
  };

  const claimed = await prisma.broadcastOperatorLock.updateMany({
    where: { scopeId, lockType, ...freeOrOursCondition },
    data: { lockedBy: userId, lockedByName: userName, lockedAt: now },
  });
  if (claimed.count > 0) return { ok: true };

  try {
    await prisma.broadcastOperatorLock.create({
      data: { scopeId, lockType, lockedBy: userId, lockedByName: userName, lockedAt: now },
    });
    return { ok: true };
  } catch (err) {
    if (err.code !== "P2002") throw err;
    const retried = await prisma.broadcastOperatorLock.updateMany({
      where: { scopeId, lockType, ...freeOrOursCondition },
      data: { lockedBy: userId, lockedByName: userName, lockedAt: now },
    });
    if (retried.count > 0) return { ok: true };
  }

  const existing = await prisma.broadcastOperatorLock.findUnique({ where: { scopeId_lockType: { scopeId, lockType } } });
  return { ok: false, holder: { userId: existing?.lockedBy, userName: existing?.lockedByName, lockedAt: existing?.lockedAt } };
}

async function releaseResourceLock(scopeId, lockType, userId) {
  await prisma.broadcastOperatorLock.deleteMany({ where: { scopeId, lockType, lockedBy: userId } });
}

// Yetkili kullanıcı zorla devralır — kimin tuttuğuna bakmadan kilidi siler,
// çağıran taraf hemen ardından acquireResourceLock ile kendi adına alabilir.
async function forceReleaseResourceLock(scopeId, lockType) {
  await prisma.broadcastOperatorLock.deleteMany({ where: { scopeId, lockType } });
}

async function assertResourceNotLockedByOther(scopeId, lockType, userId) {
  const existing = await prisma.broadcastOperatorLock.findUnique({ where: { scopeId_lockType: { scopeId, lockType } } });
  if (existing && existing.lockedBy !== userId && !isExpired(existing.lockedAt)) {
    const err = new Error(`Bu işlem için gereken kilit (${lockType}) şu an ${existing.lockedByName || "başka bir admin"} tarafından tutuluyor`);
    err.status = 409;
    err.holder = { userId: existing.lockedBy, userName: existing.lockedByName, lockedAt: existing.lockedAt };
    throw err;
  }
}

module.exports = {
  LOCK_TTL_MS, acquireLock, releaseLock, assertNotLockedByOther, isExpired,
  acquireResourceLock, releaseResourceLock, forceReleaseResourceLock, assertResourceNotLockedByOther,
};
