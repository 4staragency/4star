// 4WOS yayın motoru — realtime yayın yardımcıları. Mevcut socket.io instance'ı
// (server.js'te oluşturulan `io`, route'lara `req.app.get("io")` ile ulaşılıyor —
// routes/rooms.js'teki `io.to(roomId).emit(...)` deseniyle aynı) üzerinde ayrı
// bir `/broadcast` namespace kullanılır (bkz. socket/broadcast.js) ki sohbet
// event'leriyle (socket/chat.js, default namespace) hiç karışmasın.
//
// Bir OBS overlay'i tek bir turnuvayı izler — socket odası tournamentId'dir.
// Event payloadları PDF Faz 4 kuralı gereği HER ZAMAN timestamp + matchId içerir.
const prisma = require("./prisma");

function emit(io, tournamentId, eventName, payload) {
  if (!io) return; // test ortamında io olmayabilir — sessizce no-op
  io.of("/broadcast")
    .to(tournamentId)
    .emit(eventName, { ...payload, timestamp: new Date().toISOString() });
}

const emitMatchState = (io, tournamentId, payload) => emit(io, tournamentId, "match:state", payload);
const emitTeamUpdate = (io, tournamentId, payload) => emit(io, tournamentId, "team:update", payload);
const emitPlayerUpdate = (io, tournamentId, payload) => emit(io, tournamentId, "player:update", payload);
const emitLeaderboardUpdate = (io, tournamentId, payload) => emit(io, tournamentId, "leaderboard:update", payload);
const emitKillfeedAdd = (io, tournamentId, payload) => emit(io, tournamentId, "killfeed:add", payload);
// 2026-12-15 — kadro (takım adı/etiket/logo, oyuncular) değişti → overlay durumu yeniden çeker.
// 2026-12-25 (dayanıklılık provası bulgu 4) — art arda değişiklikler birleştirilir: kadroya tek
// tek 64 oyuncu eklemek 64 "yenile" sinyali → her OBS ekranı 64 kez tam durum çekiyor, aynı
// bilgisayardaki ekranlar dakikada 120 okuma sınırına takılıp (429) logo/kadro/yeni maç
// güncellemesini kaçırıyordu. Sinyal ROSTER_DEBOUNCE_MS sessizlikten sonra (en geç
// ROSTER_MAX_WAIT_MS içinde) maç başına bir kez gider; turnuva geneli (allMatches) varsa tek sinyal.
const ROSTER_DEBOUNCE_MS = 400;
const ROSTER_MAX_WAIT_MS = 1500;
const rosterBuf = new Map(); // tournamentId -> { io, all, payloadAll, matches: Map, timer, firstAt }
function flushRoster(tournamentId) {
  const b = rosterBuf.get(tournamentId);
  if (!b) return;
  rosterBuf.delete(tournamentId);
  clearTimeout(b.timer);
  if (b.all) return emit(b.io, tournamentId, "roster:changed", { ...b.payloadAll, allMatches: true });
  for (const p of b.matches.values()) emit(b.io, tournamentId, "roster:changed", p);
}
function emitRosterChanged(io, tournamentId, payload = {}) {
  if (!io || !tournamentId) return;
  let b = rosterBuf.get(tournamentId);
  if (!b) { b = { io, all: false, payloadAll: null, matches: new Map(), timer: null, firstAt: Date.now() }; rosterBuf.set(tournamentId, b); }
  b.io = io;
  if (payload.allMatches) { b.all = true; b.payloadAll = payload; } else b.matches.set(payload.matchId || "_", payload);
  clearTimeout(b.timer);
  const wait = Math.max(0, Math.min(ROSTER_DEBOUNCE_MS, ROSTER_MAX_WAIT_MS - (Date.now() - b.firstAt)));
  b.timer = setTimeout(() => flushRoster(tournamentId), wait);
}
const emitSceneChange = (io, tournamentId, payload) => emit(io, tournamentId, "scene:change", payload);
const emitCountdownUpdate = (io, tournamentId, payload) => emit(io, tournamentId, "countdown:update", payload);
const emitRankingShow = (io, tournamentId, payload) => emit(io, tournamentId, "ranking:show", payload);
const emitReplayTrigger = (io, tournamentId, payload) => emit(io, tournamentId, "replay:trigger", payload);
const emitSponsorUpdate = (io, tournamentId, payload) => emit(io, tournamentId, "sponsor:update", payload);
// Faz E — kamera kaynakları maç sırasında nadiren değişir (admin bir kez
// kurar), bu yüzden liveState'in parçası yapılmadı — ayrı, hafif bir event.
const emitCameraSourcesUpdate = (io, tournamentId, payload) => emit(io, tournamentId, "camera:update", payload);

// Overlay sayfası ilk yüklendiğinde (veya yenilendiğinde) son canlı durumu
// tek çağrıda döner — GET /api/broadcast/tournaments/:id/state ve socket
// bağlantı anındaki ilk push AYNI bu fonksiyonu kullanır (PDF kuralı: "OBS
// overlayleri sayfa yenilense bile son live state'i REST endpointten çekip
// kaldığı yerden devam etmeli").
async function buildLiveStatePayload(broadcastMatchId) {
  const match = await prisma.broadcastMatch.findUnique({
    where: { id: broadcastMatchId },
    include: {
      liveState: true,
      teams: { include: { liveState: true }, orderBy: { totalPoints: "desc" } },
      players: { include: { liveState: true, user: { select: { avatar: true } } }, orderBy: { createdAt: "asc" } },
      mapConfig: true, // Faz 4 — atanmışsa overlay ekstra istek atmadan gerçek harita görselini/dönüşümünü kullanabilsin diye
      playerCameraSources: { where: { isActive: true } }, // Faz E — Player Camera PIP
    },
  });
  if (!match) return null;

  const tournament = await prisma.tournament.findUnique({
    where: { id: match.tournamentId },
    select: { organizationId: true, name: true, broadcastOnly: true, banner: true, prizePool: true },
  });
  let theme = await prisma.broadcastTheme.findUnique({ where: { tournamentId: match.tournamentId } });
  // Faz 1/3 (tema→overlay bağlama) — logoAssetId/backgroundAssetId sadece ID
  // saklıyor; overlay'in ekstra bir istek atmasına gerek kalmasın diye burada
  // gerçek url'e çözülüp theme.logoUrl/backgroundUrl olarak eklenir (additive,
  // şema değişmiyor).
  if (theme && (theme.logoAssetId || theme.backgroundAssetId)) {
    const assetIds = [theme.logoAssetId, theme.backgroundAssetId].filter(Boolean);
    const assets = await prisma.broadcastAsset.findMany({ where: { id: { in: assetIds } } });
    const urlOf = (id) => assets.find((a) => a.id === id)?.url || null;
    theme = { ...theme, logoUrl: urlOf(theme.logoAssetId), backgroundUrl: urlOf(theme.backgroundAssetId) };
  }
  // 2026-12-20 — gizli yayın turnuvasında oluştururken verilen logo (temada ayrıca logo seçilmediyse)
  if (tournament?.broadcastOnly && tournament.banner && !theme?.logoUrl) theme = { ...(theme || {}), logoUrl: tournament.banner };
  // Aşama 7 — harita editörü: mevcut stage'in zone çemberi (varsa) overlay'e
  // eklenir. BroadcastCircle stage başına birden fazla satır tutabilir (geçmiş
  // stage'ler), en güncel olan seçilir.
  const currentCircle = await prisma.broadcastCircle.findFirst({
    where: { broadcastMatchId, stageNumber: match.liveState?.circleStage || 1 },
    orderBy: { startedAt: "desc" },
  });
  const sponsors = tournament?.organizationId
    ? await prisma.broadcastSponsor.findMany({
        where: { organizationId: tournament.organizationId, isActive: true },
        orderBy: { rotationOrder: "asc" },
      })
    : [];

  // 2026-12-14 görsel yenileme — "Yayın Başlıyor" alt şeridindeki maç programı
  // (harita + maç no; sıradaki maç vurgulanır).
  const schedule = await prisma.broadcastMatch.findMany({
    where: { tournamentId: match.tournamentId, ...(match.groupId ? { groupId: match.groupId } : {}) },
    select: { id: true, matchNo: true, mapName: true, status: true, scheduledAt: true, dayLabel: true, stageName: true },
    orderBy: { matchNo: "asc" },
  });

  // 2026-12-16 — günün maç programı: yalnız bu maçla aynı gün etiketindeki maçlar, her zaman 6 kutu
  // (eksikler "placeholder"), harita fotoğraflarıyla (Görünüm/Günün maç programı'ndan yüklenir).
  const { parseMapImages } = require("./broadcastOptions");
  const mapImages = parseMapImages(theme?.mapImagesJson);
  const dayList = schedule.filter((m) => (m.dayLabel || null) === (match.dayLabel || null));
  const daySchedule = require("./broadcastDayProgram").buildSlots(dayList, match.id, mapImages);

  // 2026-12-15 (d2/g1) — smash point durumu (kısa önbellekli; kapalıysa enabled:false)
  const smashPoint = await require("./broadcastTournamentTools").smashPointCached(match.tournamentId).catch(() => null);
  const safeJson = (s) => { try { return s ? JSON.parse(s) : null; } catch { return null; } };
  // 2026-12-15 (c2) — izleyici tahmin şeridi açıksa oy dağılımı
  const predictions = theme?.predictionStrip ? await require("./broadcastPublic").predictionCounts(match.id).catch(() => null) : null;

  return {
    matchId: match.id,
    smashPoint,
    predictions,
    // 2026-12-15 (g3/b1) — geri çağırma bildirimi + maç sonu sahne akışı (liveState içinde ham JSON da var)
    recall: safeJson(match.liveState?.recallJson),
    playlist: safeJson(match.liveState?.playlistJson),
    scheduledAt: match.scheduledAt || null,
    flightPath: safeJson(match.flightPathJson), // 2026-12-15 (g7)
    tournamentId: match.tournamentId,
    tournamentName: tournament?.name || null,
    prizePool: tournament?.prizePool || null, // 2026-12-21 şampiyon ekranı (panelde yazı girilmediyse)
    rehearsal: tournament?.broadcastOnly ? await require("./broadcastRehearsal").isRehearsal(match.tournamentId) : false, // 2026-12-21 (B9) ekranda PROVA
    matchNo: match.matchNo,
    totalMatches: match.totalMatches,
    mapName: match.mapName || null,
    dayLabel: match.dayLabel || null,
    schedule,
    daySchedule,
    mapImages,
    mapImageUrl: require("./broadcastOptions").mapImageFor(mapImages, match.mapName),
    // 2026-12-16 — "Yayın başlıyor" ekranının düzenlenebilir yazıları/sponsorları/duyuruları
    startingScreen: require("./broadcastOptions").parseStartingScreen(theme?.startingScreenJson),
    // 2026-12-16 — puan tablosu ayarları (Puan tablosu sahnesi + canlı maç ekranının sağındaki tablo)
    leaderboard: require("./broadcastOptions").parseLeaderboard(theme?.leaderboardJson),
    extraScreens: require("./broadcastExtraScreens").parseExtraScreens(theme?.extraScreensJson), // 2026-12-21 şampiyon/ara/kapanış/yorumcu
    // 2026-12-16 — ekrandaki tekrar (en son yayına alınan işaret); sayfa yenilenince de görünür
    replay: await require("./broadcastReplay").currentReplay(match.id).catch(() => null),
    highlights: await require("./broadcastReplay").airedHighlights(match.id).catch(() => []),
    stageName: match.stageName,
    groupId: match.groupId,
    status: match.status,
    disputeWindowEndsAt: match.disputeWindowEndsAt,
    theme: theme || null,
    poll: await require("./broadcastPolls").current(match.tournamentId).catch(() => null), // 2026-12-22 (D4) ekrandaki anket
    // 2026-12-22 — paketli ek ayarlar (kurumsal renk, kayan şerit, kendi geçiş perdesi); paket yoksa null
    ...(await require("./broadcastAdvancedSettings").forOverlay(theme, tournament?.organizationId, { tournamentId: match.tournamentId, groupId: match.groupId }).catch(() => ({}))),
    // Faz 4 — atanmamışsa null (eski davranış: düz arka plan, identity transform).
    mapConfig: match.mapConfig
      ? { ...match.mapConfig, zoomLevels: match.mapConfig.zoomLevelsJson ? JSON.parse(match.mapConfig.zoomLevelsJson) : [] }
      : null,
    currentCircle: currentCircle || null,
    sponsors: sponsors.map((s) => ({ ...s, placementsJson: JSON.parse(s.placementsJson || "[]") })),
    liveState: match.liveState || null,
    teams: match.teams.map((t) => ({
      id: t.id,
      teamId: t.teamId,
      guest: !!t.guest, // 2026-12-15 — siteye kayıtsız yayın takımı
      color: t.colorHex || null, // 2026-12-15 (e2)
      teamName: t.teamNameSnapshot,
      tag: t.tagSnapshot || null,
      slotNo: t.slotNo, // 2026-12-14 — PCOB logo paketi slot numarasıyla eşler
      logo: t.logoUrlSnapshot,
      countryCode: t.countryCode,
      kills: t.kills,
      placement: t.placement,
      placePoints: t.placePoints,
      killPoints: t.killPoints,
      // 2026-12-14 — ScoreEditor bu alanları okuyordu ama payload'da yoktu (hiç görünmüyordu).
      assistPoints: t.assistPoints,
      damagePoints: t.damagePoints,
      bonusPoints: t.bonusPoints,
      manualKillDelta: t.manualKillDelta,
      penaltyPoints: t.penaltyPoints,
      totalPoints: t.totalPoints,
      aliveCount: t.aliveCount,
      isEliminated: t.isEliminated,
      eliminatedAt: t.eliminatedAt,
      liveState: t.liveState || null,
    })),
    players: match.players.map((p) => ({
      id: p.id,
      teamId: p.broadcastMatchTeamId,
      nickname: p.nickname,
      linked: !!p.userId, // 2026-12-15 — sitedeki hesaba bağlı mı
      photoUrl: p.photoUrl || null,
      kills: p.kills,
      damage: p.damage,
      assists: p.assists,
      knocks: p.knocks,
      damageTaken: p.damageTaken,
      photo: p.photoUrl || p.user?.avatar || null,
      hp: p.hp,
      aliveStatus: p.aliveStatus,
      liveState: p.liveState || null,
    })),
    cameraSources: match.playerCameraSources.map((c) => ({
      id: c.id, teamId: c.broadcastMatchTeamId, playerId: c.broadcastMatchPlayerId, label: c.label,
      sourceType: c.sourceType, url: c.url, isMuted: c.isMuted, delayMs: c.delayMs,
      posXPct: c.posXPct, posYPct: c.posYPct, scalePct: c.scalePct,
    })),
  };
}

module.exports = {
  emit, // 2026-12-22 genel olay (ör. obs:replay-save)
  emitMatchState,
  emitTeamUpdate,
  emitPlayerUpdate,
  emitLeaderboardUpdate,
  emitKillfeedAdd,
  emitRosterChanged,
  emitSceneChange,
  emitCountdownUpdate,
  emitRankingShow,
  emitReplayTrigger,
  emitSponsorUpdate,
  emitCameraSourcesUpdate,
  buildLiveStatePayload,
};
