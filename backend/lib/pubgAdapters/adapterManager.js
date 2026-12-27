// 4WOS yayın motoru — Faz 1. PUBG Adapter orkestrasyon katmanı. Bir maça
// bağlı aktif adapter örneğini bellekte tutar (mock/replay'in setInterval/
// setTimeout'u sürdüğü, uzun ömürlü bir Node süreci olduğu için — server.js
// zaten böyle çalışıyor, broadcastLock.js'in DB-bazlı TTL kilidinden farklı
// olarak burada gerçek zamanlayıcı durumu bellekte). Normalize edilmiş her
// olay ÖNCE değiştirilemez BroadcastRawEvent'e yazılır (dedupe: aynı
// broadcastMatchId+sourceEventId ikinci kez işlenmez), SONRA ilgiliyse mevcut
// broadcastScoreEngine/prisma tablolarına yönlendirilir — skor mantığı burada
// TEKRAR YAZILMAZ, var olan applyKillEvent/applyPlacement çağrılır.
const prisma = require("../prisma");
const scoreEngine = require("../broadcastScoreEngine");
const realtime = require("../broadcastRealtime");
const { notifyTournamentStaff } = require("../broadcastNotify");
const { PubgAdapterError } = require("./types");
const MockAdapter = require("./mockAdapter");
const ManualAdapter = require("./manualAdapter");
const ReplayFileAdapter = require("./replayFileAdapter");
const OfficialPcobAdapter = require("./officialPcobAdapter");

// broadcastMatchId -> { adapter, adapterType, io, tournamentId }
const registry = new Map();

function buildAdapter(adapterType, opts) {
  switch (adapterType) {
    case "MOCK":
      return new MockAdapter(opts);
    case "MANUAL":
      return new ManualAdapter(opts);
    case "REPLAY_FILE":
      return new ReplayFileAdapter(opts);
    case "OFFICIAL_PCOB":
      return new OfficialPcobAdapter(opts);
    default:
      throw new PubgAdapterError(400, `Geçersiz adapterType: ${adapterType}`);
  }
}

// Skor/canlı-state etkisi olan normalize olayları var olan tablolara yönlendirir.
// Alan aralıkları (hp 0-100, posX/posY 0-1, aliveCount 0-4) routes/broadcast.js'teki
// aynı isimli endpoint'lerle (PATCH .../state, PUT .../circle) TUTARLI tutulur.
async function routeEvent(broadcastMatchId, eventType, payload, io, tournamentId) {
  // 2026-12-16 — skor elle her zaman düzeltilebilir, ama otomatik kaynak kesinleşmiş maça yazmaz
  if (eventType === "KILL" || eventType === "PLACEMENT") {
    const m = await prisma.broadcastMatch.findUnique({ where: { id: broadcastMatchId }, select: { status: true } });
    try {
      require("../broadcastMatchState").assertAutoSourceWritable(m?.status);
    } catch (e) {
      throw new PubgAdapterError(e.status || 409, e.message);
    }
  }
  switch (eventType) {
    case "KILL": {
      if (!payload.killerTeamId) throw new PubgAdapterError(400, "KILL olayı için killerTeamId zorunlu");
      let standings;
      try {
        standings = await scoreEngine.applyKillEvent(broadcastMatchId, {
          killerTeamId: payload.killerTeamId,
          killerPlayerId: payload.killerPlayerId,
          victimTeamId: payload.victimTeamId,
          victimPlayerId: payload.victimPlayerId,
          createdBy: "pubg-adapter",
          idempotencyKey: payload.__sourceEventId,
        });
      } catch (e) {
        // 2026-12-25 — bu ölüm zaten (elle ya da başka okumayla) sayılmış: otomatik kaynak için hata değil
        if (e.code === "KILL_VICTIM_ALREADY_DEAD") return;
        throw e;
      }
      // Yapay zekâ gözlemci vuruş satırını DB işinden ÖNCE yayınlar (gecikme
      // olmasın, bkz. broadcastVision.recordKill) → burada ikinci kez yayınlanmaz.
      if (!payload.__killfeedSent) realtime.emitKillfeedAdd(io, tournamentId, { matchId: broadcastMatchId, ...payload });
      realtime.emitLeaderboardUpdate(io, tournamentId, { matchId: broadcastMatchId, standings });
      return;
    }
    case "PLACEMENT": {
      const standings = await scoreEngine.applyPlacement(
        broadcastMatchId,
        payload.teamId,
        payload.placement,
        "pubg-adapter",
        payload.__sourceEventId
      );
      realtime.emitLeaderboardUpdate(io, tournamentId, { matchId: broadcastMatchId, standings });
      return;
    }
    case "TEAM_ELIMINATED": {
      const liveState = await prisma.broadcastLiveTeamState.upsert({
        where: { broadcastMatchTeamId: payload.teamId },
        update: { aliveCount: 0, lastEvent: "ELIMINATED" },
        create: { broadcastMatchTeamId: payload.teamId, aliveCount: 0, lastEvent: "ELIMINATED" },
      });
      realtime.emitTeamUpdate(io, tournamentId, { matchId: broadcastMatchId, teamId: payload.teamId, ...liveState });
      return;
    }
    case "PLAYER_KNOCKED":
    case "PLAYER_REVIVED": {
      if (!payload.playerId) throw new PubgAdapterError(400, `${eventType} için playerId zorunlu`);
      const aliveStatus = eventType === "PLAYER_KNOCKED" ? "KNOCKED" : "ALIVE";
      await prisma.broadcastMatchPlayer.update({ where: { id: payload.playerId }, data: { aliveStatus } });
      realtime.emitPlayerUpdate(io, tournamentId, { matchId: broadcastMatchId, playerId: payload.playerId, aliveStatus });
      return;
    }
    case "PLAYER_HEALTH_CHANGED":
    case "PLAYER_POSITION_CHANGED":
    case "PLAYER_DAMAGE_DEALT": {
      if (!payload.playerId) throw new PubgAdapterError(400, `${eventType} için playerId zorunlu`);
      const data = {};
      if (payload.hp !== undefined) data.hp = Math.max(0, Math.min(100, payload.hp));
      if (payload.posX !== undefined) data.posX = Math.max(0, Math.min(1, payload.posX));
      if (payload.posY !== undefined) data.posY = Math.max(0, Math.min(1, payload.posY));
      if (payload.ammo !== undefined) data.ammo = payload.ammo;
      const liveState = await prisma.broadcastLivePlayerState.upsert({
        where: { broadcastMatchPlayerId: payload.playerId },
        update: data,
        create: { broadcastMatchPlayerId: payload.playerId, ...data },
      });
      if (eventType === "PLAYER_DAMAGE_DEALT" && payload.damage) {
        await prisma.broadcastMatchPlayer.update({
          where: { id: payload.playerId },
          data: { damage: { increment: payload.damage } },
        }).catch(() => {}); // oyuncu bu maça ait değilse sessizce atla (dış kaynaklı ID uyuşmazlığı)
      }
      realtime.emitPlayerUpdate(io, tournamentId, { matchId: broadcastMatchId, playerId: payload.playerId, ...liveState });
      return;
    }
    case "CIRCLE_CHANGED":
    case "ZONE_CHANGED": {
      const stageNumber = payload.stageNumber || 1;
      if (payload.stageNumber) {
        await prisma.broadcastLiveMatchState.upsert({
          where: { broadcastMatchId },
          update: { circleStage: payload.stageNumber },
          create: { broadcastMatchId, circleStage: payload.stageNumber },
        });
      }
      if (payload.centerX !== undefined && payload.centerY !== undefined && payload.radius !== undefined) {
        await prisma.broadcastCircle.create({
          data: {
            broadcastMatchId,
            stageNumber,
            centerX: Math.max(0, Math.min(1, payload.centerX)),
            centerY: Math.max(0, Math.min(1, payload.centerY)),
            radius: Math.max(0, Math.min(1, payload.radius)),
            durationSeconds: payload.durationSeconds || 0,
            isBlueZone: payload.isBlueZone ?? true,
          },
        });
      }
      realtime.emitMatchState(io, tournamentId, { matchId: broadcastMatchId, circle: payload });
      return;
    }
    default:
      // MATCH_CREATED/MATCH_STARTED/MATCH_ENDED/PLAYER_JOINED/PLAYER_LEFT/
      // MATCH_RESULT_RECEIVED/AIRDROP_SPAWNED/OBSERVER_TARGET_CHANGED — spec'in
      // "veri kaynağında bulunmayan alanları uydurma" kuralı gereği bilgi
      // amaçlı: ham log'a zaten yazıldı, sadece realtime bildirim yeterli.
      realtime.emitMatchState(io, tournamentId, { matchId: broadcastMatchId, adapterEvent: eventType, payload });
  }
}

async function ingestNormalizedEvent(broadcastMatchId, adapterType, { eventType, payload, sourceEventId }, io, tournamentId) {
  let raw;
  try {
    raw = await prisma.broadcastRawEvent.create({
      data: {
        broadcastMatchId,
        sourceEventId,
        adapterType,
        eventType,
        payloadJson: JSON.stringify(payload || {}),
      },
    });
  } catch (e) {
    if (e.code === "P2002") return { duplicate: true }; // aynı olay daha önce alındı — sessizce no-op
    throw e;
  }

  await prisma.broadcastDataSource
    .updateMany({ where: { broadcastMatchId }, data: { packetCount: { increment: 1 }, lastEventAt: new Date() } })
    .catch(() => {});

  try {
    await routeEvent(broadcastMatchId, eventType, { ...payload, __sourceEventId: sourceEventId }, io, tournamentId);
    await prisma.broadcastRawEvent.update({ where: { id: raw.id }, data: { processed: true, processedAt: new Date() } });
  } catch (e) {
    await prisma.broadcastRawEvent.update({
      where: { id: raw.id },
      data: { processingError: String(e?.message || e).slice(0, 500) },
    });
    await prisma.broadcastDataSource
      .updateMany({ where: { broadcastMatchId }, data: { errorPacketCount: { increment: 1 } } })
      .catch(() => {});
  }
  return { duplicate: false };
}

function detachExisting(broadcastMatchId) {
  const entry = registry.get(broadcastMatchId);
  if (entry?.adapter) {
    entry.adapter.removeAllListeners();
    entry.adapter.disconnect().catch(() => {});
  }
  registry.delete(broadcastMatchId);
}

// connect: yeni bir adapter örneği kurar (varsa öncekini kapatır), bağlanır,
// DB satırını (BroadcastDataSource) günceller. io/tournamentId sadece realtime
// emit için taşınır — adapterManager'ın kendisi socket.io'ya bağımlı değildir.
async function connect(broadcastMatchId, { adapterType, config, io, tournamentId, teamCount, playerCount }) {
  detachExisting(broadcastMatchId);

  const adapter = buildAdapter(adapterType, { broadcastMatchId, config });
  adapter.on("event", (evt) => {
    ingestNormalizedEvent(broadcastMatchId, adapterType, evt, io, tournamentId).catch(async (e) => {
      await prisma.broadcastDataSource
        .updateMany({ where: { broadcastMatchId }, data: { errorPacketCount: { increment: 1 } } })
        .catch(() => {});
    });
  });
  adapter.on("error", async () => {
    await prisma.broadcastDataSource
      .updateMany({ where: { broadcastMatchId }, data: { connectionStatus: "DEGRADED", errorPacketCount: { increment: 1 } } })
      .catch(() => {});
    // yayın motoru şartnamesi madde 23 — "PCOB bağlantısı kesildi / API verisi gecikti".
    notifyTournamentStaff(io, tournamentId, {
      level: "WARNING", title: "PUBG veri kaynağı bozuldu", body: `Adapter: ${adapterType}`, type: "BROADCAST_DATA_SOURCE_DEGRADED",
    });
  });

  await prisma.broadcastDataSource.upsert({
    where: { broadcastMatchId },
    update: { adapterType, connectionStatus: "CONNECTING", configJson: config ? JSON.stringify(config) : null, isPaused: false },
    create: { broadcastMatchId, adapterType, connectionStatus: "CONNECTING", configJson: config ? JSON.stringify(config) : null },
  });

  try {
    await adapter.connect();
  } catch (e) {
    await prisma.broadcastDataSource.updateMany({
      where: { broadcastMatchId },
      data: { connectionStatus: adapter.status === "NOT_CONFIGURED" ? "NOT_CONFIGURED" : "FAILED" },
    });
    throw e;
  }

  registry.set(broadcastMatchId, { adapter, adapterType, io, tournamentId });
  await prisma.broadcastDataSource.updateMany({
    where: { broadcastMatchId },
    data: {
      connectionStatus: adapter.status,
      teamCount: teamCount ?? undefined,
      playerCount: playerCount ?? undefined,
    },
  });
  return { status: adapter.status };
}

async function disconnect(broadcastMatchId) {
  detachExisting(broadcastMatchId);
  await prisma.broadcastDataSource.updateMany({
    where: { broadcastMatchId },
    data: { connectionStatus: "DISCONNECTED" },
  });
}

async function reconnect(broadcastMatchId, { io, tournamentId }) {
  const row = await prisma.broadcastDataSource.findUnique({ where: { broadcastMatchId } });
  if (!row) throw new PubgAdapterError(404, "Bu maç için henüz bir veri kaynağı bağlanmadı");
  await prisma.broadcastDataSource.updateMany({
    where: { broadcastMatchId },
    data: { reconnectCount: { increment: 1 } },
  });
  let config = null;
  try {
    config = row.configJson ? JSON.parse(row.configJson) : null;
  } catch {
    config = null;
  }
  return connect(broadcastMatchId, { adapterType: row.adapterType, config, io, tournamentId });
}

async function pause(broadcastMatchId) {
  const entry = registry.get(broadcastMatchId);
  if (entry?.adapter) await entry.adapter.pause();
  await prisma.broadcastDataSource.updateMany({
    where: { broadcastMatchId },
    data: { isPaused: true, connectionStatus: entry?.adapter?.status || "DEGRADED" },
  });
}

async function resume(broadcastMatchId) {
  const entry = registry.get(broadcastMatchId);
  if (entry?.adapter) await entry.adapter.resume();
  await prisma.broadcastDataSource.updateMany({
    where: { broadcastMatchId },
    data: { isPaused: false, connectionStatus: entry?.adapter?.status || "CONNECTED" },
  });
}

async function getStatus(broadcastMatchId) {
  return prisma.broadcastDataSource.findUnique({ where: { broadcastMatchId } });
}

// ── Faz 2 — Data Collector ────────────────────────────────────────────
// Collector, backend Node sürecinden TAMAMEN ayrı (PCOB bilgisayarında
// çalışan) bir dış süreç olduğu için burada bir in-memory adapter örneği/
// zamanlayıcı YOK — collector kendi kuyruğunu/zamanlamasını kendi tutar,
// backend sadece gelen olayı ingestNormalizedEvent ile işler. adapterType
// "OFFICIAL_PCOB" olarak işaretlenir (collector'ın nihai amacı gerçek PCOB
// verisi taşımak — bugün mock/test verisi taşısa bile kaynağın "resmi harici
// toplayıcı" olduğu ayırt edilsin diye MOCK/MANUAL'dan bilinçli olarak ayrı).
async function ingestFromCollector(broadcastMatchId, tournamentId, events, io) {
  await prisma.broadcastDataSource.upsert({
    where: { broadcastMatchId },
    update: { adapterType: "OFFICIAL_PCOB", connectionStatus: "CONNECTED" },
    create: { broadcastMatchId, adapterType: "OFFICIAL_PCOB", connectionStatus: "CONNECTED" },
  });
  const results = [];
  for (const evt of events) {
    results.push(await ingestNormalizedEvent(broadcastMatchId, "OFFICIAL_PCOB", evt, io, tournamentId));
  }
  return results;
}

async function heartbeatFromCollector(broadcastMatchId, { pendingCount, collectorVersion } = {}) {
  const data = { lastEventAt: new Date() };
  if (pendingCount !== undefined) data.collectorPendingCount = pendingCount;
  if (collectorVersion !== undefined) data.collectorVersion = collectorVersion;
  await prisma.broadcastDataSource.upsert({
    where: { broadcastMatchId },
    update: data,
    create: { broadcastMatchId, adapterType: "OFFICIAL_PCOB", connectionStatus: "CONNECTED", ...data },
  });
}

module.exports = {
  connect,
  disconnect,
  reconnect,
  pause,
  resume,
  getStatus,
  ingestNormalizedEvent, // testlerde doğrudan çağrılır
  ingestFromCollector,
  heartbeatFromCollector,
  _registry: registry, // testlerde/temizlik için
};
