// 4WOS yayın motoru — Score Engine. Mevcut lib/scoreEngine.js (RoomScore
// finalize/rollback) ile AYNI 3 fazlı desen kullanılır: claim (atomik status
// geçişi) → uygula (tek transaction) → commit. İki admin aynı anda finalize
// etmeye çalışırsa sadece biri kazanır; uygulama fazında hata olursa FAILED
// durumu DB'de sorgulanabilir kalır (tüm işlem sessizce kaybolmaz).
//
// finalizeMatch/rollbackFinalizeMatch, Team.totalPoints/totalKills/totalWins'e
// (platform geneli, tüm turnuvalar/odalar dahil site leaderboard.js'i besleyen
// tek sayaç) RoomScore ile AYNI şekilde dokunur — paralel/tutarsız ikinci bir
// leaderboard kaynağı yaratılmaz. Buna karşılık calculateOverallRanking sadece
// bu turnuvanın BroadcastMatchTeam satırlarını toplar (turnuva-özel "Overall
// Ranking" ekranı için) — Team.totalPoints ile KARIŞTIRILMAMALI, o platform
// genelidir.
//
// Denetim (broadcast engine PDF denetim raporu) sonrası eklenenler:
//  - idempotencyKey: aynı canlı olay iki kez POST edilirse (ağ retry, çift
//    tıklama) ikinci kez UYGULANMAZ — walletEngine.js creditWallet/debitWallet
//    ile AYNI desen (transaction İÇİNDE önce var mı diye bakılır).
//  - penaltyPoints: DQ/WO/ceza puanı desteği (applyDisqualification).
//  - syncLiveTeamState: BroadcastMatchTeam (skor kaynağı) ile
//    BroadcastLiveTeamState (overlay canlı görünüm kaynağı) iki ayrı sütun
//    kümesiydi — bir takım placement/DQ ile elenince artık İKİSİ DE aynı anda
//    güncellenir, overlay'de "elenmiş ama alive görünüyor" riski kapanır.
//  - calculateOverallRanking artık opsiyonel groupId ile filtrelenebilir.
//
// 2026-12-14 (engine.txt bölüm 14/16/17/18/42):
//  - Kesinleşmiş (FINALIZED) maça skor yazılamaz (matchState.assertScoreEditable).
//  - Placement 1..takım sayısı, aynı sıra iki takıma verilemez; DQ/WO en kötü BOŞ
//    sıraya yerleşir (önceden iki DQ aynı sırayı alıyordu).
//  - Manuel kill düzeltmesi ayrı izlenir (manualKillDelta); kaynaktan sonradan
//    kill gelirse çakışma listesi (listScoreConflicts / resolveScoreConflict).
//  - DQ/WO/ceza ve kill/bonus düzeltmesi geri alınabilir (revertScoreEvent).
//  - Tie-break 10 kurala çıktı, ayrılan takımlara hangi kuralla ayrıldığı yazılır.
const prisma = require("./prisma");
const matchState = require("./broadcastMatchState");

const DEFAULT_PLACEMENT_POINTS = { 1: 10, 2: 6, 3: 5, 4: 4, 5: 3, 6: 2, 7: 1, 8: 1 };

// Solo lobide 100 oyuncu olabilir; takım sayısı bundan büyük olamaz.
const MAX_PLACEMENT = 100;

class BroadcastScoreEngineError extends Error {
  constructor(status, message, code, details) {
    super(message);
    this.status = status;
    if (code) this.code = code;
    if (details) this.details = details;
  }
}

const DEFAULT_TIE_BREAKERS = ["totalPoints", "totalWins", "totalKills", "bestPlacement"];

// Turnuva ayarında seçilebilen kurallar (sıra kullanıcıya bağlı). Battle
// royale'de ikili karşılaşma olmadığı için "head-to-head" bilerek yok.
const TIE_BREAK_LABELS = {
  totalPoints: "Toplam puan",
  totalWins: "WWCD sayısı",
  placementPoints: "Sıralama puanı",
  totalKills: "Toplam kill",
  lastMatchPlacement: "Son maç sırası",
  lastMatchKills: "Son maç kill",
  bestMatchPoints: "En iyi maç puanı",
  totalDamage: "Toplam hasar",
  avgPlacement: "Ortalama sıra",
  bestPlacement: "En iyi sıra",
};

// Maçın durumunu ve takım sayısını okur; skor yazılamayacak durumdaysa hata atar.
async function loadEditableMatch(broadcastMatchId) {
  const match = await prisma.broadcastMatch.findUnique({
    where: { id: broadcastMatchId },
    select: { id: true, status: true, tournamentId: true, _count: { select: { teams: true } } },
  });
  if (!match) throw new BroadcastScoreEngineError(404, "Maç bulunamadı", "MATCH_NOT_FOUND");
  try {
    matchState.assertScoreEditable(match.status);
  } catch (e) {
    throw new BroadcastScoreEngineError(e.status, e.message, e.code, e.details);
  }
  return { ...match, teamCount: match._count.teams };
}

function assertPlacementRange(placement, teamCount) {
  const max = Math.min(Math.max(teamCount, 1), MAX_PLACEMENT);
  if (!Number.isInteger(placement) || placement < 1 || placement > max) {
    throw new BroadcastScoreEngineError(
      400,
      `Geçersiz sıra: 1 ile ${max} arasında olmalı (maçta ${teamCount} takım var).`,
      "INVALID_PLACEMENT",
      { placement, max }
    );
  }
}

// Aynı maçta bu sırayı başka bir takım almış mı? tx içinde taze okunur.
async function assertPlacementFree(tx, broadcastMatchId, teamId, placement) {
  const taken = await tx.broadcastMatchTeam.findFirst({
    where: { broadcastMatchId, placement, NOT: { id: teamId } },
    select: { teamNameSnapshot: true },
  });
  if (taken) {
    throw new BroadcastScoreEngineError(
      409,
      `${placement}. sıra zaten ${taken.teamNameSnapshot} takımına verilmiş. Önce onun sırasını düzeltin.`,
      "DUPLICATE_PLACEMENT",
      { placement, takenBy: taken.teamNameSnapshot }
    );
  }
}

async function getScoreRule(tournamentId) {
  const rule = await prisma.broadcastScoreRule.findUnique({ where: { tournamentId } });
  if (!rule) return { killPoint: 1, placementPoints: DEFAULT_PLACEMENT_POINTS, assistPoint: 0, damagePointsPerHundred: 0, tieBreakers: DEFAULT_TIE_BREAKERS };
  let placementPoints;
  try {
    placementPoints = JSON.parse(rule.placementPointsJson || "{}");
  } catch {
    placementPoints = DEFAULT_PLACEMENT_POINTS;
  }
  let tieBreakers;
  try {
    tieBreakers = JSON.parse(rule.tieBreakersJson || "[]");
    if (!Array.isArray(tieBreakers) || !tieBreakers.length) tieBreakers = DEFAULT_TIE_BREAKERS;
  } catch {
    tieBreakers = DEFAULT_TIE_BREAKERS;
  }
  return {
    killPoint: rule.killPoint,
    placementPoints,
    assistPoint: rule.assistPoint || 0,
    damagePointsPerHundred: rule.damagePointsPerHundred || 0,
    tieBreakers,
  };
}

// Bir maçın tüm takımlarının place/kill puanlarını yeniden hesaplar ve satırları
// günceller. Canlı oyun sırasında applyKillEvent/applyPlacement sonrası çağrılır.
// Leaderboard overlay'i HER ZAMAN buradan yazılan totalPoints'i okur — frontend'de
// ayrıca sıralama YAPILMAZ (PDF Faz 9 kuralı: score engine tek kaynak).
// totalPoints negatif olamaz (penaltyPoints puanı yer/kill toplamını aşsa bile
// 0'da durur) — ranking ekranlarında kafa karıştırıcı eksi puan gösterilmez.
async function calculateMatchPoints(broadcastMatchId) {
  const match = await prisma.broadcastMatch.findUnique({
    where: { id: broadcastMatchId },
    include: { teams: { include: { players: true } } },
  });
  if (!match) throw new BroadcastScoreEngineError(404, "Maç bulunamadı");

  const { killPoint, placementPoints, assistPoint, damagePointsPerHundred } = await getScoreRule(match.tournamentId);

  await prisma.$transaction(
    match.teams.map((t) => {
      const placePoints = t.placement ? (placementPoints[String(t.placement)] ?? 0) : 0;
      const killPoints = (t.kills || 0) * killPoint;
      // Faz A — BroadcastMatchPlayer.damage/assists zaten toplanıyordu (mock
      // adapter/manuel HUD güncellemesi), sadece takım puanına hiç yansımıyordu.
      // Varsayılan oranlar (assistPoint=0, damagePointsPerHundred=0) ile bu
      // satırlar her zaman 0 kalır — mevcut turnuvaların puanı DEĞİŞMEZ.
      const totalAssists = t.players.reduce((s, p) => s + (p.assists || 0), 0);
      const totalDamage = t.players.reduce((s, p) => s + (p.damage || 0), 0);
      const assistPoints = totalAssists * assistPoint;
      const damagePoints = Math.floor(totalDamage / 100) * damagePointsPerHundred;
      const totalPoints = Math.max(0, placePoints + killPoints + assistPoints + damagePoints + (t.bonusPoints || 0) - (t.penaltyPoints || 0));
      return prisma.broadcastMatchTeam.update({
        where: { id: t.id },
        data: { placePoints, killPoints, assistPoints, damagePoints, totalPoints },
      });
    })
  );

  return calculateStandings(broadcastMatchId);
}

async function calculateStandings(broadcastMatchId) {
  const teams = await prisma.broadcastMatchTeam.findMany({
    where: { broadcastMatchId },
    orderBy: [{ totalPoints: "desc" }, { kills: "desc" }],
  });
  return teams.map((t, i) => ({ ...t, rank: i + 1 }));
}

// BroadcastMatchTeam (skor kaynağı) elendiğinde BroadcastLiveTeamState'i
// (overlay'in canlı okuduğu ayrı sütun kümesi) de aynı transaction'da senkron
// eder — Denetim madde-2. Önceki alive/knocked toplamını "eliminated"
// kovasına taşır (kaç kişi kaldığı bilgisini kaybetmeden alive=0 garantisi).
async function syncLiveTeamState(tx, matchTeamId, { aliveCount = 0 } = {}) {
  const existing = await tx.broadcastLiveTeamState.findUnique({ where: { broadcastMatchTeamId: matchTeamId } });
  const total = existing ? existing.aliveCount + existing.knockedCount + existing.eliminatedCount : 4;
  await tx.broadcastLiveTeamState.upsert({
    where: { broadcastMatchTeamId: matchTeamId },
    update: { aliveCount, knockedCount: aliveCount > 0 ? existing?.knockedCount ?? 0 : 0, eliminatedCount: aliveCount > 0 ? existing?.eliminatedCount ?? 0 : total, lastEvent: aliveCount === 0 ? "ELIMINATED" : existing?.lastEvent ?? null },
    create: { broadcastMatchTeamId: matchTeamId, aliveCount, knockedCount: 0, eliminatedCount: aliveCount === 0 ? total : 0, lastEvent: aliveCount === 0 ? "ELIMINATED" : null },
  });
}

async function applyKillEvent(broadcastMatchId, { killerTeamId, killerPlayerId, victimTeamId, victimPlayerId, createdBy, idempotencyKey }) {
  if (!killerTeamId) throw new BroadcastScoreEngineError(400, "killerTeamId zorunlu");

  await loadEditableMatch(broadcastMatchId);
  const killerTeam = await prisma.broadcastMatchTeam.findFirst({ where: { id: killerTeamId, broadcastMatchId } });
  if (!killerTeam) throw new BroadcastScoreEngineError(400, "Takım bu maça ait değil");

  await prisma.$transaction(async (tx) => {
    if (idempotencyKey) {
      const existing = await tx.broadcastMatchEvent.findUnique({ where: { idempotencyKey } });
      if (existing) return; // zaten uygulanmış — sessizce no-op (idempotent replay)
    }

    // 2026-12-25 (dayanıklılık provası bulgu 2) — aynı ölüm iki kez sayılmaz: çift tık ya da
    // iki operatörün aynı ölümü girmesi öldürene 2 kill yazıyordu. Ölçüt "bu oyuncunun geri
    // alınmamış bir KILL olayı var mı" (oyuncunun elle "elendi" işaretlenmesi engel DEĞİL —
    // operatör önce durumu işaretleyip sonra kill'i girebilir). Yazımlar tek sıradan geçtiği
    // için (broadcastWriteQueue) eşzamanlı iki istekte de ikincisi bunu görür.
    if (victimPlayerId) {
      const dup = await tx.broadcastMatchEvent.findFirst({
        where: { broadcastMatchId, eventType: "KILL", targetPlayerId: victimPlayerId, revertedAt: null },
        select: { id: true },
      });
      if (dup) throw new BroadcastScoreEngineError(409, "Bu oyuncunun ölümü zaten girildi — aynı kill iki kez sayılmaz. Yanlış girildiyse önce o olayı geri al.", "KILL_VICTIM_ALREADY_DEAD");
    }

    // sourceKillAt: manuel düzeltmeden SONRA kaynaktan kill gelirse çakışma sayılır.
    await tx.broadcastMatchTeam.update({ where: { id: killerTeamId }, data: { kills: { increment: 1 }, sourceKillAt: new Date() } });
    if (killerPlayerId) {
      await tx.broadcastMatchPlayer.update({ where: { id: killerPlayerId }, data: { kills: { increment: 1 } } });
    }
    if (victimPlayerId) {
      await tx.broadcastMatchPlayer.update({
        where: { id: victimPlayerId },
        data: { aliveStatus: "ELIMINATED", hp: 0 },
      });
    }
    await tx.broadcastMatchEvent.create({
      data: {
        broadcastMatchId,
        eventType: "KILL",
        teamId: killerTeamId,
        playerId: killerPlayerId || null,
        targetTeamId: victimTeamId || null,
        targetPlayerId: victimPlayerId || null,
        idempotencyKey: idempotencyKey || null,
        createdBy: createdBy || "system",
      },
    });
  });

  const standings = await calculateMatchPoints(broadcastMatchId);
  // 2026-12-15 (a4) — takım bitirme / 15 sn'de 3+ kill → otomatik replay işareti (yayını bekletmez)
  require("./broadcastLiveExtras").autoMarker(broadcastMatchId, { killerTeamId, killerPlayerId, victimTeamId }).catch(() => {});
  // 2026-12-22 (C2) — seri öldürmede OBS tekrar kaydı isteği (otomatik yönetmen ayarı açıksa)
  require("./broadcastAutoDirector").onKill(require("./ioRegistry").getIo(), broadcastMatchId, { killerPlayerId, killerTeamId }).catch(() => {});
  // 2026-12-15 (a2) — ayar açıksa: takımın son oyuncusu da elendiyse en kötü boş sıra otomatik
  if (victimTeamId) {
    const placed = await require("./broadcastTournamentTools").autoPlaceIfWiped(broadcastMatchId, victimTeamId).catch(() => null);
    if (placed) return calculateStandings(broadcastMatchId);
  }
  return standings;
}

async function applyPlacement(broadcastMatchId, teamId, placement, createdBy, idempotencyKey) {
  const match = await loadEditableMatch(broadcastMatchId);
  assertPlacementRange(placement, match.teamCount);
  const team = await prisma.broadcastMatchTeam.findFirst({ where: { id: teamId, broadcastMatchId } });
  if (!team) throw new BroadcastScoreEngineError(400, "Takım bu maça ait değil");

  await prisma.$transaction(async (tx) => {
    if (idempotencyKey) {
      const existing = await tx.broadcastMatchEvent.findUnique({ where: { idempotencyKey } });
      if (existing) return;
    }
    await assertPlacementFree(tx, broadcastMatchId, teamId, placement);

    await tx.broadcastMatchTeam.update({
      where: { id: teamId },
      data: { placement, isEliminated: true, eliminatedAt: new Date(), aliveCount: 0 },
    });
    await syncLiveTeamState(tx, teamId, { aliveCount: 0 });
    await tx.broadcastMatchEvent.create({
      data: {
        broadcastMatchId,
        eventType: "PLACEMENT",
        teamId,
        payloadJson: JSON.stringify({ placement }),
        idempotencyKey: idempotencyKey || null,
        createdBy: createdBy || "system",
      },
    });
  });

  return calculateMatchPoints(broadcastMatchId);
}

// Manuel düzeltme — reason zorunlu (PDF Faz 3 kuralı) ve audit log route
// katmanında (middleware/adminLog.js deseniyle) ayrıca tutulur. placement
// buradan set edilirse applyPlacement ile AYNI şekilde takım elenmiş sayılır
// (Denetim madde-2 — iki farklı yoldan placement girilse de tutarlı davranış).
async function applyManualAdjustment(broadcastMatchId, teamId, { killsDelta = 0, bonusPointsDelta = 0, placement, reason, createdBy, idempotencyKey }) {
  if (!reason || !reason.trim()) throw new BroadcastScoreEngineError(400, "Manuel düzeltme için sebep zorunludur");
  const match = await loadEditableMatch(broadcastMatchId);
  if (placement !== undefined && placement !== null) assertPlacementRange(placement, match.teamCount);
  const team = await prisma.broadcastMatchTeam.findFirst({ where: { id: teamId, broadcastMatchId } });
  if (!team) throw new BroadcastScoreEngineError(400, "Takım bu maça ait değil");
  if (killsDelta && team.kills + killsDelta < 0) {
    throw new BroadcastScoreEngineError(400, `Kill sayısı eksiye düşemez (şu an ${team.kills}).`, "INVALID_KILLS");
  }

  await prisma.$transaction(async (tx) => {
    if (idempotencyKey) {
      const existing = await tx.broadcastMatchEvent.findUnique({ where: { idempotencyKey } });
      if (existing) return;
    }
    if (placement !== undefined && placement !== null) {
      await assertPlacementFree(tx, broadcastMatchId, teamId, placement);
    }

    const data = {};
    if (killsDelta) {
      // Kesin kill (kills) değişir, manuel payı ayrıca tutulur: kaynak kill =
      // kills - manualKillDelta. Kaynak (API) değeri hiçbir zaman ezilmez.
      data.kills = { increment: killsDelta };
      data.manualKillDelta = { increment: killsDelta };
      data.manualAdjustedAt = new Date();
    }
    // Faz A (spec bölüm 17 "Bonus ekle/geri al") — mevcut applyManualAdjustment
    // deseninin bir uzantısı, ayrı bir "bonus motoru" icat edilmedi.
    if (bonusPointsDelta) data.bonusPoints = { increment: bonusPointsDelta };
    if (placement !== undefined && placement !== null) {
      data.placement = placement;
      data.isEliminated = true;
      data.eliminatedAt = new Date();
      data.aliveCount = 0;
    }
    if (Object.keys(data).length) {
      await tx.broadcastMatchTeam.update({ where: { id: teamId }, data });
    }
    if (data.isEliminated) {
      await syncLiveTeamState(tx, teamId, { aliveCount: 0 });
    }
    await tx.broadcastMatchEvent.create({
      data: {
        broadcastMatchId,
        eventType: "MANUAL_ADJUSTMENT",
        teamId,
        reason: reason.trim(),
        payloadJson: JSON.stringify({ killsDelta, bonusPointsDelta, placement }),
        idempotencyKey: idempotencyKey || null,
        createdBy: createdBy || "system",
      },
    });
  });

  return calculateMatchPoints(broadcastMatchId);
}

const DQ_EVENT_TYPES = ["DISQUALIFICATION", "WALKOVER", "PENALTY"];

// Denetim madde-15: DQ / WO / ceza puanı. reason HER ZAMAN zorunlu (aynı
// desen: applyManualAdjustment/rollbackFinalizeMatch). DISQUALIFICATION ve
// WALKOVER takımı doğrudan eler (yer verilmemişse maçtaki takım sayısını
// "en kötü yer" olarak atar, sıralamayı bozmadan sona sabitler). PENALTY
// takımı elemez, sadece penaltyPoints'i artırır (calculateMatchPoints bunu
// totalPoints'ten düşer).
async function applyDisqualification(broadcastMatchId, teamId, { type, penaltyPoints = 0, reason, createdBy, idempotencyKey }) {
  if (!DQ_EVENT_TYPES.includes(type)) {
    throw new BroadcastScoreEngineError(400, "Geçersiz tip (DISQUALIFICATION | WALKOVER | PENALTY olmalı)");
  }
  if (!reason || !reason.trim()) throw new BroadcastScoreEngineError(400, "Bu işlem için sebep zorunludur");
  if (type === "PENALTY" && (!Number.isFinite(penaltyPoints) || penaltyPoints <= 0)) {
    throw new BroadcastScoreEngineError(400, "PENALTY için pozitif bir penaltyPoints zorunludur");
  }

  await loadEditableMatch(broadcastMatchId);
  const match = await prisma.broadcastMatch.findUnique({ where: { id: broadcastMatchId }, include: { teams: true } });
  if (!match) throw new BroadcastScoreEngineError(404, "Maç bulunamadı");
  const team = match.teams.find((t) => t.id === teamId);
  if (!team) throw new BroadcastScoreEngineError(400, "Takım bu maça ait değil");

  await prisma.$transaction(async (tx) => {
    if (idempotencyKey) {
      const existing = await tx.broadcastMatchEvent.findUnique({ where: { idempotencyKey } });
      if (existing) return;
    }

    // Denetim: zaten yerleştirilmiş (placement dolu) bir takıma tekrar
    // DQ/WO/Penalty uygulanamaz — sessizce üzerine yazmak yerine net bir hata
    // verilir. tx İÇİNDE taze okunuyor (fonksiyon başındaki `team` snapshot'ı
    // eşzamanlı başka bir işlemle bayatlamış olabilir); idempotency kontrolü
    // bundan ÖNCE çalıştığı için aynı isteğin tekrarı (retry) bu guard'a asla
    // takılmaz — sadece GERÇEKTEN farklı/çakışan bir ikinci işlem engellenir.
    const freshTeam = await tx.broadcastMatchTeam.findUnique({ where: { id: teamId } });
    if (freshTeam.placement !== null && freshTeam.placement !== undefined) {
      throw new BroadcastScoreEngineError(
        400,
        `Bu takım zaten ${freshTeam.placement}. sıraya yerleştirilmiş — tekrar DQ/WO/Penalty uygulanamaz.`
      );
    }

    const data = {};
    if (type === "PENALTY") {
      data.penaltyPoints = { increment: penaltyPoints };
    } else {
      data.isEliminated = true;
      data.eliminatedAt = new Date();
      data.aliveCount = 0;
      // En kötü BOŞ sıra (önceden hep takım sayısıydı → iki DQ aynı sırayı alıyordu).
      const used = new Set(
        (await tx.broadcastMatchTeam.findMany({ where: { broadcastMatchId, NOT: { placement: null } }, select: { placement: true } }))
          .map((t) => t.placement)
      );
      let worst = match.teams.length;
      while (worst > 1 && used.has(worst)) worst -= 1;
      data.placement = worst;
    }
    await tx.broadcastMatchTeam.update({ where: { id: teamId }, data });
    if (data.isEliminated) {
      await syncLiveTeamState(tx, teamId, { aliveCount: 0 });
    }
    await tx.broadcastMatchEvent.create({
      data: {
        broadcastMatchId,
        eventType: type,
        teamId,
        reason: reason.trim(),
        pointsDelta: type === "PENALTY" ? -penaltyPoints : 0,
        payloadJson: JSON.stringify({
          penaltyPoints: type === "PENALTY" ? penaltyPoints : undefined,
          placement: data.placement,
          prevAliveCount: team.aliveCount,
        }),
        idempotencyKey: idempotencyKey || null,
        createdBy: createdBy || "system",
      },
    });
  });

  return calculateMatchPoints(broadcastMatchId);
}

async function previewFinalizeMatch(broadcastMatchId) {
  return calculateMatchPoints(broadcastMatchId);
}

// Placement tutarlılık raporu: aynı sırayı alan takımlar ve takım sayısını aşan sıralar.
function validatePlacements(teams) {
  const byPlacement = {};
  const outOfRange = [];
  for (const t of teams) {
    if (t.placement === null || t.placement === undefined) continue;
    (byPlacement[t.placement] ||= []).push(t.teamNameSnapshot);
    if (t.placement > teams.length) outOfRange.push({ team: t.teamNameSnapshot, placement: t.placement });
  }
  const duplicates = Object.entries(byPlacement)
    .filter(([, names]) => names.length > 1)
    .map(([placement, names]) => ({ placement: Number(placement), teams: names }));
  return { duplicates, outOfRange };
}

// İnceleme ekranı için: kesinleştirmeden önce her şey hazır mı?
async function reviewMatch(broadcastMatchId) {
  const match = await prisma.broadcastMatch.findUnique({ where: { id: broadcastMatchId }, include: { teams: true } });
  if (!match) throw new BroadcastScoreEngineError(404, "Maç bulunamadı", "MATCH_NOT_FOUND");
  const unresolvedTeams = match.teams.filter((t) => t.placement === null || t.placement === undefined).map((t) => t.teamNameSnapshot);
  const { duplicates, outOfRange } = validatePlacements(match.teams);
  const conflicts = await listScoreConflicts(broadcastMatchId);
  const standings = await calculateStandings(broadcastMatchId);
  const canFinalize =
    matchState.FINALIZABLE_STATUSES.includes(match.status) && match.teams.length > 0 &&
    !unresolvedTeams.length && !duplicates.length && !outOfRange.length;
  return {
    status: match.status,
    canFinalize,
    checks: { unresolvedTeams, duplicates, outOfRange, openConflicts: conflicts.filter((c) => c.isConflict).length },
    conflicts,
    standings,
  };
}

// ── Kaynak / manuel çakışmaları (engine.txt bölüm 42) ─────────────────────
// Kaynak kill = kills - manualKillDelta. Manuel düzeltmeden SONRA kaynaktan kill
// geldiyse operatör iki değerden birini seçmeli (kaynak sonradan tamamlanmış olabilir
// ve manuel düzeltme artık çift sayım yaratıyor olabilir).
async function listScoreConflicts(broadcastMatchId) {
  const teams = await prisma.broadcastMatchTeam.findMany({
    where: { broadcastMatchId, NOT: { manualKillDelta: 0 } },
    orderBy: { slotNo: "asc" },
  });
  return teams.map((t) => ({
    matchTeamId: t.id,
    teamName: t.teamNameSnapshot,
    sourceKills: t.kills - t.manualKillDelta,
    manualKillDelta: t.manualKillDelta,
    finalKills: t.kills,
    manualAdjustedAt: t.manualAdjustedAt,
    sourceKillAt: t.sourceKillAt,
    isConflict: !!(t.sourceKillAt && t.manualAdjustedAt && t.sourceKillAt > t.manualAdjustedAt),
  }));
}

// choice: SOURCE → manuel düzeltme kaldırılır (kesin = kaynak); MANUAL → düzeltme
// korunur ve çakışma kapanır. Karar olay kaydına ve (route'ta) audit log'a yazılır.
async function resolveScoreConflict(broadcastMatchId, matchTeamId, { choice, reason, createdBy }) {
  if (!["SOURCE", "MANUAL"].includes(choice)) throw new BroadcastScoreEngineError(400, "Seçim SOURCE ya da MANUAL olmalı");
  if (!reason || !reason.trim()) throw new BroadcastScoreEngineError(400, "Karar için sebep zorunludur");
  await loadEditableMatch(broadcastMatchId);
  const team = await prisma.broadcastMatchTeam.findFirst({ where: { id: matchTeamId, broadcastMatchId } });
  if (!team) throw new BroadcastScoreEngineError(400, "Takım bu maça ait değil");
  if (!team.manualKillDelta) throw new BroadcastScoreEngineError(409, "Bu takımda manuel düzeltme yok", "SCORE_CONFLICT");

  const before = { sourceKills: team.kills - team.manualKillDelta, manualKillDelta: team.manualKillDelta, finalKills: team.kills };
  await prisma.$transaction(async (tx) => {
    const data = choice === "SOURCE"
      ? { kills: { increment: -team.manualKillDelta }, manualKillDelta: 0, manualAdjustedAt: new Date() }
      : { manualAdjustedAt: new Date() };
    await tx.broadcastMatchTeam.update({ where: { id: matchTeamId }, data });
    await tx.broadcastMatchEvent.create({
      data: {
        broadcastMatchId,
        eventType: "CONFLICT_RESOLVED",
        teamId: matchTeamId,
        reason: reason.trim(),
        payloadJson: JSON.stringify({ choice, before }),
        createdBy: createdBy || "system",
      },
    });
  });
  const standings = await calculateMatchPoints(broadcastMatchId);
  return { standings, before, after: standings.find((s) => s.id === matchTeamId) };
}

// ── Geri alma (engine.txt bölüm 17: "Ceza/DQ/WO geri al", "İşlemi geri al") ──
const REVERTIBLE_EVENT_TYPES = ["DISQUALIFICATION", "WALKOVER", "PENALTY", "MANUAL_ADJUSTMENT"];

async function revertScoreEvent(broadcastMatchId, eventId, { reason, revertedBy }) {
  if (!reason || !reason.trim()) throw new BroadcastScoreEngineError(400, "Geri alma için sebep zorunludur");
  await loadEditableMatch(broadcastMatchId);
  const ev = await prisma.broadcastMatchEvent.findFirst({ where: { id: eventId, broadcastMatchId } });
  if (!ev) throw new BroadcastScoreEngineError(404, "Olay bulunamadı");
  if (!REVERTIBLE_EVENT_TYPES.includes(ev.eventType)) {
    throw new BroadcastScoreEngineError(400, "Bu olay türü geri alınamaz (yalnız DQ, WO, ceza ve manuel düzeltme)");
  }
  if (ev.revertedAt) throw new BroadcastScoreEngineError(409, "Bu işlem zaten geri alınmış");
  let payload = {};
  try { payload = JSON.parse(ev.payloadJson || "{}"); } catch { payload = {}; }

  const team = await prisma.broadcastMatchTeam.findUnique({ where: { id: ev.teamId }, include: { players: { select: { id: true } } } });
  if (!team) throw new BroadcastScoreEngineError(404, "Takım bulunamadı");

  await prisma.$transaction(async (tx) => {
    const claim = await tx.broadcastMatchEvent.updateMany({
      where: { id: eventId, revertedAt: null },
      data: { revertedAt: new Date(), revertedBy: revertedBy || "system", revertReason: reason.trim() },
    });
    if (claim.count === 0) throw new BroadcastScoreEngineError(409, "Bu işlem zaten geri alınmış");

    if (ev.eventType === "PENALTY") {
      const pts = Number(payload.penaltyPoints) || -ev.pointsDelta || 0;
      await tx.broadcastMatchTeam.update({ where: { id: team.id }, data: { penaltyPoints: Math.max(0, team.penaltyPoints - pts) } });
    } else if (ev.eventType === "MANUAL_ADJUSTMENT") {
      if (payload.placement !== undefined && payload.placement !== null) {
        throw new BroadcastScoreEngineError(400, "Sıra içeren manuel düzeltme geri alınamaz; sırayı yeniden girin.");
      }
      const k = Number(payload.killsDelta) || 0;
      const b = Number(payload.bonusPointsDelta) || 0;
      if (k && team.kills - k < 0) throw new BroadcastScoreEngineError(400, "Geri alma kill sayısını eksiye düşürür");
      await tx.broadcastMatchTeam.update({
        where: { id: team.id },
        data: {
          ...(k ? { kills: { increment: -k }, manualKillDelta: { increment: -k }, manualAdjustedAt: new Date() } : {}),
          ...(b ? { bonusPoints: { increment: -b } } : {}),
        },
      });
    } else {
      // DQ / WO: takımı yeniden "sonuçlanmamış" yap. Takım bu arada başka bir
      // sıraya alındıysa (DQ'nun verdiği sıra değişmişse) geri alma güvenli değil.
      if (payload.placement !== undefined && team.placement !== payload.placement) {
        throw new BroadcastScoreEngineError(409, "Takımın sırası DQ/WO'dan sonra değişmiş; geri alma yerine sırayı elle düzeltin.");
      }
      const alive = Number.isInteger(payload.prevAliveCount) ? payload.prevAliveCount : (team.players.length || 4);
      await tx.broadcastMatchTeam.update({
        where: { id: team.id },
        data: { placement: null, isEliminated: false, eliminatedAt: null, aliveCount: alive },
      });
      await tx.broadcastLiveTeamState.upsert({
        where: { broadcastMatchTeamId: team.id },
        update: { aliveCount: alive, knockedCount: 0, eliminatedCount: 0, lastEvent: null },
        create: { broadcastMatchTeamId: team.id, aliveCount: alive },
      });
    }
  });

  const standings = await calculateMatchPoints(broadcastMatchId);
  return { standings, event: { id: ev.id, eventType: ev.eventType, teamId: ev.teamId } };
}

async function finalizeMatch(broadcastMatchId, adminUserId) {
  const match = await prisma.broadcastMatch.findUnique({
    where: { id: broadcastMatchId },
    include: { teams: true, tournament: { select: { broadcastOnly: true } } },
  });
  if (!match) throw new BroadcastScoreEngineError(404, "Maç bulunamadı");
  if (match.status === "FINALIZED") throw new BroadcastScoreEngineError(400, "Bu maç zaten finalize edildi", "MATCH_ALREADY_FINALIZED");
  if (match.status === "FINALIZING") throw new BroadcastScoreEngineError(409, "Finalize işlemi zaten sürüyor, birkaç saniye sonra tekrar deneyin");
  // Denetim Kritik-1: PDF'in kendi tasarımında "önce admin preview görmeli"
  // tavsiye niteliğindeydi, teknik bir kilit YOKTU — devam eden bir maç
  // yanlışlıkla finalize edilip Team.totalPoints'e erken/yanlış puan
  // yazılabiliyordu. Artık sadece maç PENDING/LIVE olmayan (yani admin'in
  // bilinçli olarak /end ile bitirdiği) durumlarda finalize edilebilir.
  if (["PENDING", "LIVE", "PAUSED"].includes(match.status)) {
    throw new BroadcastScoreEngineError(400, "Maç önce bitirilmeli (⏹ Bitir) — devam eden/duraklatılmış bir maç finalize edilemez");
  }
  if (!match.teams.length) throw new BroadcastScoreEngineError(400, "Maçta takım yok");
  // Denetim — canlı testte bulunan gerçek bug: bir takım hiç placement/DQ/WO
  // almadan (yani gerçek maçta hâlâ "alive" sayılabilecekken) maç finalize
  // edilebiliyordu. placement, applyPlacement/applyManualAdjustment/
  // applyDisqualification'ın HEPSİNİN birlikte set ettiği tek ortak alan —
  // bir takımın "sonuçlandırıldığını" gösteren doğruluk kaynağı budur.
  const unresolved = match.teams.filter((t) => t.placement === null || t.placement === undefined);
  if (unresolved.length) {
    const names = unresolved.map((t) => t.teamNameSnapshot).join(", ");
    throw new BroadcastScoreEngineError(
      400,
      `Finalize edilemedi — şu takımlar henüz elenmemiş/yerleştirilmemiş: ${names}. Her takıma Yerleştir, WO veya Diskalifiye uygulanmalı.`,
      "FINALIZATION_VALIDATION_FAILED",
      { unresolvedTeams: unresolved.map((t) => t.teamNameSnapshot) }
    );
  }
  // 2026-12-14 — aynı sıra iki takımda ya da sıra > takım sayısı ise kesinleştirilmez
  // (eski kayıtlarda/eski DQ mantığında oluşmuş olabilir).
  const report = validatePlacements(match.teams);
  if (report.duplicates.length || report.outOfRange.length) {
    const parts = [];
    if (report.duplicates.length) parts.push("aynı sırayı alan takımlar: " + report.duplicates.map((d) => `${d.placement}. sıra → ${d.teams.join(", ")}`).join("; "));
    if (report.outOfRange.length) parts.push(`takım sayısından (${match.teams.length}) büyük sıra: ` + report.outOfRange.map((t) => `${t.team} (${t.placement})`).join(", "));
    throw new BroadcastScoreEngineError(400, "Finalize edilemedi — " + parts.join(" · "), "FINALIZATION_VALIDATION_FAILED", report);
  }

  const claim = await prisma.broadcastMatch.updateMany({
    where: { id: broadcastMatchId, status: { in: matchState.FINALIZABLE_STATUSES } },
    data: { status: "FINALIZING" },
  });
  if (claim.count === 0) {
    throw new BroadcastScoreEngineError(400, "Bu maç zaten finalize edildi veya finalize sürüyor");
  }

  const standings = await calculateMatchPoints(broadcastMatchId);
  const appliedDeltas = [];
  try {
    await prisma.$transaction(async (tx) => {
      for (const s of standings) {
        const team = await tx.team.findUnique({ where: { id: s.teamId } });
        // takım silinmişse ya da siteye kayıtsız (misafir, 2026-12-15) yayın takımıysa
        // site takımının toplamlarına yazılacak bir şey yok — sessizce atla.
        // 2026-12-20 — gizli yayın turnuvası site takımının herkese açık toplamlarını değiştirmez.
        if (!team || match.tournament.broadcastOnly) continue;
        const isWin = s.placement === 1;
        await tx.team.update({
          where: { id: s.teamId },
          data: {
            totalPoints: { increment: s.totalPoints },
            totalKills: { increment: s.kills || 0 },
            totalWins: { increment: isWin ? 1 : 0 },
          },
        });
        appliedDeltas.push({ teamId: s.teamId, pointsDelta: s.totalPoints, killsDelta: s.kills || 0, winsDelta: isWin ? 1 : 0 });
      }
    });
  } catch (err) {
    await prisma.broadcastMatch.updateMany({
      where: { id: broadcastMatchId, status: "FINALIZING" },
      data: { status: "FAILED", failureReason: err.message?.slice(0, 500) || "Bilinmeyen hata" },
    });
    throw new BroadcastScoreEngineError(500, "Finalize işlemi başarısız oldu, tekrar denenebilir: " + err.message);
  }

  // Denetim madde-10: finalize anından itibaren N dakikalık itiraz penceresi
  // — ödül/wallet akışları (varsa) bu pencere kapanmadan bu maçın sonucunu
  // kesin kabul etmemeli. Süre env ile ayarlanabilir, varsayılan 30 dakika.
  const windowMinutes = Number(process.env.BROADCAST_DISPUTE_WINDOW_MINUTES) || 30;
  const disputeWindowEndsAt = new Date(Date.now() + windowMinutes * 60 * 1000);

  await prisma.broadcastMatch.updateMany({
    where: { id: broadcastMatchId, status: "FINALIZING" },
    data: {
      status: "FINALIZED",
      finalizedAt: new Date(),
      finalizedBy: adminUserId,
      appliedDeltas: JSON.stringify(appliedDeltas),
      failureReason: null,
      disputeWindowEndsAt,
    },
  });

  return { standings, appliedDeltas, disputeWindowEndsAt };
}

// 2026-12-16 (kullanıcı: "skorlar hiçbir zaman kilitlenmesin, yanlış bir şey düzeltme amacıyla")
// Kesinleşmiş maçta skor düzeltilince site takım toplamlarına (Team.totalPoints/Kills/Wins)
// YALNIZ FARK yazılır: yeni puan − daha önce yazılan (appliedDeltas). appliedDeltas yeni
// değerlerle güncellenir → sonradan "kesinleştirmeyi geri al" yine tam doğru tutarı düşer.
// Maç kesinleşmemişse hiçbir şey yapmaz. Eşzamanlı iki düzeltmede appliedDeltas karşılaştırmalı
// yazılır (değiştiyse yeniden denenir) → fark iki kez yazılmaz.
async function resyncFinalizedTotals(broadcastMatchId) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const match = await prisma.broadcastMatch.findUnique({ where: { id: broadcastMatchId }, select: { status: true, appliedDeltas: true, tournament: { select: { broadcastOnly: true } } } });
    if (!match || match.status !== "FINALIZED") return { synced: false };
    const standings = await calculateMatchPoints(broadcastMatchId);
    let old = [];
    try { old = JSON.parse(match.appliedDeltas || "[]"); } catch { old = []; }
    const oldBy = new Map(old.map((d) => [d.teamId, d]));
    const next = [];
    const changes = [];
    try {
      await prisma.$transaction(async (tx) => {
        const seen = new Set();
        for (const s of standings) {
          const team = await tx.team.findUnique({ where: { id: s.teamId }, select: { id: true } });
          if (!team || match.tournament.broadcastOnly) continue; // misafir / silinmiş takım / gizli turnuva: site toplamı yok
          seen.add(s.teamId);
          const want = { teamId: s.teamId, pointsDelta: s.totalPoints, killsDelta: s.kills || 0, winsDelta: s.placement === 1 ? 1 : 0 };
          next.push(want);
          const was = oldBy.get(s.teamId) || { pointsDelta: 0, killsDelta: 0, winsDelta: 0 };
          const d = { p: want.pointsDelta - (was.pointsDelta || 0), k: want.killsDelta - (was.killsDelta || 0), w: want.winsDelta - (was.winsDelta || 0) };
          if (d.p || d.k || d.w) {
            await tx.team.update({ where: { id: s.teamId }, data: { totalPoints: { increment: d.p }, totalKills: { increment: d.k }, totalWins: { increment: d.w } } });
            changes.push({ teamId: s.teamId, ...d });
          }
        }
        // önceden yazılıp artık maçta olmayan takım (ör. çıkarılmış) → yazılanı geri al
        for (const o of old) {
          if (seen.has(o.teamId)) continue;
          const team = await tx.team.findUnique({ where: { id: o.teamId }, select: { id: true } });
          if (!team) continue;
          await tx.team.update({ where: { id: o.teamId }, data: { totalPoints: { increment: -(o.pointsDelta || 0) }, totalKills: { increment: -(o.killsDelta || 0) }, totalWins: { increment: -(o.winsDelta || 0) } } });
          changes.push({ teamId: o.teamId, p: -(o.pointsDelta || 0), k: -(o.killsDelta || 0), w: -(o.winsDelta || 0) });
        }
        const claim = await tx.broadcastMatch.updateMany({
          where: { id: broadcastMatchId, status: "FINALIZED", appliedDeltas: match.appliedDeltas },
          data: { appliedDeltas: JSON.stringify(next) },
        });
        if (claim.count === 0) throw Object.assign(new Error("RESYNC_RACE"), { race: true });
      });
      return { synced: true, changes };
    } catch (e) {
      if (!e.race) throw e;
    }
  }
  throw new BroadcastScoreEngineError(409, "Aynı anda başka bir düzeltme yapıldı; sayfayı yenileyip tekrar deneyin.", "RESYNC_CONFLICT");
}

async function rollbackFinalizeMatch(broadcastMatchId, adminUserId, reason) {
  if (!reason || !reason.trim()) throw new BroadcastScoreEngineError(400, "Rollback için sebep zorunludur");

  const match = await prisma.broadcastMatch.findUnique({ where: { id: broadcastMatchId } });
  if (!match) throw new BroadcastScoreEngineError(404, "Maç bulunamadı");
  if (match.status !== "FINALIZED") {
    throw new BroadcastScoreEngineError(400, "Sadece finalize edilmiş bir maç geri alınabilir (mevcut durum: " + match.status + ")");
  }

  let deltas;
  try {
    deltas = JSON.parse(match.appliedDeltas || "[]");
  } catch {
    deltas = [];
  }
  if (!deltas.length) {
    throw new BroadcastScoreEngineError(409, "Bu maç için uygulanan tutarların kaydı yok, otomatik rollback yapılamaz — elle düzeltme gerekir");
  }

  await prisma.$transaction(async (tx) => {
    const claim = await tx.broadcastMatch.updateMany({
      where: { id: broadcastMatchId, status: "FINALIZED" },
      data: {
        status: "ROLLED_BACK",
        rolledBackAt: new Date(),
        rolledBackBy: adminUserId,
        rollbackReason: reason.trim().slice(0, 500),
        disputeWindowEndsAt: null,
      },
    });
    if (claim.count === 0) throw new BroadcastScoreEngineError(400, "Bu maç zaten geri alınmış veya finalize durumunda değil");

    for (const d of deltas) {
      const team = await tx.team.findUnique({ where: { id: d.teamId } });
      if (!team) continue;
      await tx.team.update({
        where: { id: d.teamId },
        data: {
          totalPoints: { increment: -d.pointsDelta },
          totalKills: { increment: -(d.killsDelta || 0) },
          totalWins: { increment: -(d.winsDelta || 0) },
        },
      });
    }
  });

  return { reversedDeltas: deltas };
}

// Turnuva-özel Overall Ranking — yalnız FINALIZED maçların BroadcastMatchTeam
// satırlarını toplar. Team.totalPoints (platform geneli) ile KARIŞTIRILMAZ.
// Denetim madde-19: groupId verilirse SADECE o gruba ait maçlar toplanır
// (grup aşaması yayınlarında tek karışık liste yerine doğru sıralama).
async function calculateOverallRanking(tournamentId, groupId = null, { excludeMatchNo = null, stageName = null } = {}) {
  const matchTeams = await prisma.broadcastMatchTeam.findMany({
    where: {
      broadcastMatch: {
        tournamentId,
        status: "FINALIZED",
        ...(groupId ? { groupId } : {}),
        ...(excludeMatchNo != null ? { matchNo: { not: excludeMatchNo } } : {}),
        // 2026-12-15 (d3) — aşama süzgeci (?stage=)
        ...(stageName ? { stageName } : {}),
      },
    },
    include: {
      broadcastMatch: { select: { matchNo: true } },
      players: { select: { damage: true } },
    },
  });

  const totals = {};
  for (const mt of matchTeams) {
    if (!totals[mt.teamId]) {
      totals[mt.teamId] = {
        teamId: mt.teamId,
        teamName: mt.teamNameSnapshot,
        tag: mt.tagSnapshot || null,
        logo: mt.logoUrlSnapshot,
        countryCode: mt.countryCode,
        perMatch: {}, // matchNo → o maçın toplam puanı (yayındaki maç maç sütunları)
        totalPoints: 0,
        wins: 0,
        kills: 0,
        matchesPlayed: 0,
        bestPlacement: null,
        placementPoints: 0,
        killPoints: 0, // 2026-12-16 — herkese açık sonuçlar: puan dökümü (sıralamayı etkilemez)
        matchDetail: {}, // matchNo → { placement, kills, placePoints, killPoints, totalPoints }
        penaltyPoints: 0,
        totalDamage: 0,
        bestMatchPoints: 0,
        placementSum: 0,
        placementCount: 0,
        lastMatchNo: -1,
        lastMatchPlacement: null,
        lastMatchKills: 0,
      };
    }
    const t = totals[mt.teamId];
    t.totalPoints += mt.totalPoints;
    t.kills += mt.kills;
    t.matchesPlayed += 1;
    t.placementPoints += mt.placePoints || 0;
    t.penaltyPoints += mt.penaltyPoints || 0;
    t.totalDamage += mt.players.reduce((s, p) => s + (p.damage || 0), 0);
    if (mt.totalPoints > t.bestMatchPoints) t.bestMatchPoints = mt.totalPoints;
    if (mt.placement === 1) t.wins += 1;
    if (mt.placement) {
      t.placementSum += mt.placement;
      t.placementCount += 1;
      if (t.bestPlacement === null || mt.placement < t.bestPlacement) t.bestPlacement = mt.placement;
    }
    const no = mt.broadcastMatch?.matchNo ?? 0;
    t.perMatch[no] = (t.perMatch[no] || 0) + mt.totalPoints;
    t.killPoints += mt.killPoints || 0;
    t.matchDetail[no] = { placement: mt.placement ?? null, kills: mt.kills || 0, placePoints: mt.placePoints || 0, killPoints: mt.killPoints || 0, totalPoints: mt.totalPoints || 0 };
    if (!t.tag && mt.tagSnapshot) t.tag = mt.tagSnapshot;
    if (no > t.lastMatchNo) {
      t.lastMatchNo = no;
      t.lastMatchPlacement = mt.placement ?? null;
      t.lastMatchKills = mt.kills || 0;
    }
  }

  // Faz A (yayın motoru v2 şartnamesi bölüm 18) — BroadcastScoreRule.tieBreakersJson okunur.
  // Varsayılan sıra eski sabit sırayla aynı → mevcut turnuvaların sıralaması değişmez.
  // 2026-12-14: kural sayısı 10'a çıktı ve eşit puanlı takımlara hangi kuralla
  // ayrıldıkları yazılır (tieBreak alanı).
  const { tieBreakers } = await getScoreRule(tournamentId);
  const avg = (t) => (t.placementCount ? t.placementSum / t.placementCount : 99);
  const TIE_BREAK_COMPARATORS = {
    totalPoints: (a, b) => b.totalPoints - a.totalPoints,
    totalWins: (a, b) => b.wins - a.wins,
    placementPoints: (a, b) => b.placementPoints - a.placementPoints,
    totalKills: (a, b) => b.kills - a.kills,
    lastMatchPlacement: (a, b) => (a.lastMatchPlacement ?? 99) - (b.lastMatchPlacement ?? 99),
    lastMatchKills: (a, b) => b.lastMatchKills - a.lastMatchKills,
    bestMatchPoints: (a, b) => b.bestMatchPoints - a.bestMatchPoints,
    totalDamage: (a, b) => b.totalDamage - a.totalDamage,
    avgPlacement: (a, b) => avg(a) - avg(b),
    bestPlacement: (a, b) => (a.bestPlacement ?? 99) - (b.bestPlacement ?? 99),
  };
  // Hangi kuralla ayrıldıklarını bulur (null = hiçbir kural ayıramadı, gerçek beraberlik).
  const decidingCriterion = (a, b) => {
    for (const criterion of tieBreakers) {
      const cmp = TIE_BREAK_COMPARATORS[criterion];
      if (!cmp) continue; // bilinmeyen/desteklenmeyen kriter sessizce atlanır
      if (cmp(a, b) !== 0) return criterion;
    }
    return null;
  };

  const sorted = Object.values(totals).sort((a, b) => {
    const c = decidingCriterion(a, b);
    return c ? TIE_BREAK_COMPARATORS[c](a, b) : 0;
  });

  return sorted.map((t, i) => {
    const { placementSum, placementCount, lastMatchNo, ...rest } = t;
    const out = { ...rest, avgPlacement: placementCount ? Math.round((placementSum / placementCount) * 100) / 100 : null, rank: i + 1 };
    // Eşit toplam puanlı komşuyla nasıl ayrıldı? (üstündeki önce, yoksa altındaki)
    const prev = sorted[i - 1];
    const next = sorted[i + 1];
    const tiedWith = prev && prev.totalPoints === t.totalPoints ? prev : next && next.totalPoints === t.totalPoints ? next : null;
    if (tiedWith) {
      const c = decidingCriterion(t, tiedWith);
      out.tieBreak = {
        withTeamId: tiedWith.teamId,
        withTeamName: tiedWith.teamName,
        criterion: c,
        label: c ? TIE_BREAK_LABELS[c] || c : "Gerçek beraberlik",
        ahead: tiedWith === next,
      };
    }
    return out;
  });
}

// 2026-12-14 görsel yenileme — "Toplam Puan Sıralaması" sahnesi için genel
// sıralama + sıra değişimi (son kesinleşen maçtan ÖNCEKİ sıraya göre ▲▼) +
// maç numaraları + lider takımın son maçtaki oyuncuları (fotoğraflı).
async function calculateOverallRankingDetailed(tournamentId, groupId = null, stageName = null) {
  const ranking = await calculateOverallRanking(tournamentId, groupId, { stageName });
  const finalized = await prisma.broadcastMatch.findMany({
    where: { tournamentId, status: "FINALIZED", ...(groupId ? { groupId } : {}), ...(stageName ? { stageName } : {}) },
    select: { id: true, matchNo: true, mapName: true },
    orderBy: { matchNo: "asc" },
  });
  const matchNos = finalized.map((m) => m.matchNo);
  const lastNo = matchNos.length ? matchNos[matchNos.length - 1] : null;

  if (lastNo != null && matchNos.length > 1) {
    const previous = await calculateOverallRanking(tournamentId, groupId, { excludeMatchNo: lastNo, stageName });
    const prevRank = Object.fromEntries(previous.map((t) => [t.teamId, t.rank]));
    for (const t of ranking) {
      t.previousRank = prevRank[t.teamId] ?? null;
      t.movement = t.previousRank == null ? 0 : t.previousRank - t.rank; // + = yükseldi
    }
  } else {
    for (const t of ranking) { t.previousRank = null; t.movement = 0; }
  }

  let leaderPlayers = [];
  if (ranking[0] && lastNo != null) {
    const lastMatch = finalized[finalized.length - 1];
    const mt = await prisma.broadcastMatchTeam.findFirst({
      where: { broadcastMatchId: lastMatch.id, teamId: ranking[0].teamId },
      include: { players: { include: { user: { select: { avatar: true } } }, orderBy: { createdAt: "asc" } } },
    });
    leaderPlayers = (mt?.players || []).slice(0, 4).map((p) => ({ id: p.id, nickname: p.nickname, photo: p.photoUrl || p.user?.avatar || null }));
  }
  return { ranking, matchNos, lastMatchNo: lastNo, leaderPlayers };
}

// Aşama 8 — Team Spotlight sahnesi: seçili bir takımın turnuvadaki
// (FINALIZED) maç maç performansı. calculateOverallRanking'in aksine
// AGREGE değil, her maç ayrı bir satır olarak döner (matchNo sıralı).
async function calculateTeamSpotlight(tournamentId, teamId, groupId = null) {
  const matchTeams = await prisma.broadcastMatchTeam.findMany({
    where: {
      teamId,
      broadcastMatch: {
        tournamentId,
        status: "FINALIZED",
        ...(groupId ? { groupId } : {}),
      },
    },
    include: { broadcastMatch: { select: { matchNo: true, mapName: true, stageName: true } } },
    orderBy: { broadcastMatch: { matchNo: "asc" } },
  });

  const matches = matchTeams.map((mt) => ({
    matchNo: mt.broadcastMatch.matchNo,
    mapName: mt.broadcastMatch.mapName,
    stageName: mt.broadcastMatch.stageName,
    placement: mt.placement,
    kills: mt.kills,
    placePoints: mt.placePoints,
    killPoints: mt.killPoints,
    penaltyPoints: mt.penaltyPoints,
    totalPoints: mt.totalPoints,
  }));

  // Henüz finalize edilmiş maç yoksa (matchTeams boş) takım adı/logosu için
  // snapshot yerine gerçek Team tablosuna düşülür — overlay'de "null" isim
  // görünmesin diye.
  let teamName = matchTeams[0]?.teamNameSnapshot || null;
  let logo = matchTeams[0]?.logoUrlSnapshot || null;
  if (!teamName) {
    const team = await prisma.team.findUnique({ where: { id: teamId }, select: { name: true, logo: true } })
      // 2026-12-15 — siteye kayıtsız (misafir) yayın takımı
      || await prisma.broadcastGuestTeam.findUnique({ where: { id: teamId }, select: { name: true, logoUrl: true } }).then((g) => g && { name: g.name, logo: g.logoUrl });
    teamName = team?.name || null;
    logo = team?.logo || null;
  }

  return {
    teamId,
    teamName,
    logo,
    countryCode: matchTeams[0]?.countryCode || null,
    matches,
    totals: {
      totalPoints: matches.reduce((s, m) => s + m.totalPoints, 0),
      kills: matches.reduce((s, m) => s + m.kills, 0),
      wins: matches.filter((m) => m.placement === 1).length,
      matchesPlayed: matches.length,
    },
  };
}

// score_rules sonradan değiştiyse tüm maçları yeniden puanlar. Team tablosundaki
// toplamlara DOKUNMAZ — sadece overlay'lerin okuduğu match-level totalPoints'i
// tazeler (zaten finalize edilmiş maçların platform bakiyesi rollback olmadan
// değişmez, PDF Faz 3 kuralı: finalize sonrası değişiklik ancak rollback+tekrar
// finalize ile mümkündür).
async function recalculateTournament(tournamentId) {
  const matches = await prisma.broadcastMatch.findMany({ where: { tournamentId } });
  for (const m of matches) {
    await calculateMatchPoints(m.id);
  }
  return calculateOverallRanking(tournamentId);
}

// 2026-12-16 — skor değiştiren her dış çağrı, bittikten sonra kesinleşmiş maçta site
// toplamlarını eşitler (kesinleşmemiş maçta resync hiçbir şey yapmaz). İlk parametre maç id.
// 2026-12-25 — skor YAZAN her dış çağrı tek sıradan geçer (lib/broadcastWriteQueue.js):
// SQLite eşzamanlı yazmada kilitleniyor, kill'ler 500 ile kayboluyordu. Okuyanlar sıraya girmez.
const { queued } = require("./broadcastWriteQueue");
const withResync = (fn) => queued(async (broadcastMatchId, ...args) => {
  const r = await fn(broadcastMatchId, ...args);
  const sync = await resyncFinalizedTotals(broadcastMatchId);
  if (sync.synced && r && typeof r === "object" && !Array.isArray(r)) r.finalizedResync = sync;
  return r;
});

module.exports = {
  BroadcastScoreEngineError,
  DQ_EVENT_TYPES,
  TIE_BREAK_LABELS,
  REVERTIBLE_EVENT_TYPES,
  validatePlacements,
  reviewMatch,
  listScoreConflicts,
  resolveScoreConflict: withResync(resolveScoreConflict),
  revertScoreEvent: withResync(revertScoreEvent),
  resyncFinalizedTotals: queued(resyncFinalizedTotals),
  calculateMatchPoints: queued(calculateMatchPoints),
  calculateStandings,
  applyKillEvent: withResync(applyKillEvent),
  applyPlacement: withResync(applyPlacement),
  applyManualAdjustment: withResync(applyManualAdjustment),
  applyDisqualification: withResync(applyDisqualification),
  previewFinalizeMatch: queued(previewFinalizeMatch),
  finalizeMatch: queued(finalizeMatch),
  rollbackFinalizeMatch: queued(rollbackFinalizeMatch),
  calculateOverallRanking,
  calculateOverallRankingDetailed,
  calculateTeamSpotlight,
  recalculateTournament: queued(recalculateTournament),
};
