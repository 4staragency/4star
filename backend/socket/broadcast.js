// 4WOS yayın motoru — canlı yayın socket namespace'i. socket/chat.js'in
// default namespace'inden BİLİNÇLİ OLARAK ayrı: sohbet event'leriyle hiç
// karışmaz, OBS overlay'leri (salt-okunur token) ile admin kontrol paneli
// (cookie login) FARKLI doğrulama yollarından aynı namespace'e bağlanır.
//
// Oda modeli basit tutuldu: bir turnuvanın TÜM broadcast event'leri
// tournamentId odasına yayınlanır (bkz. lib/broadcastRealtime.js), payload
// içindeki matchId ile istemci hangi maça ait olduğunu ayırt eder. Overlay
// token zaten tek bir turnuvaya bağlı olduğundan başka turnuvanın verisini
// asla dinleyemez.
const jwt = require("jsonwebtoken");
const prisma = require("../lib/prisma");
const { verifyOverlayToken } = require("../lib/overlayToken.service");
const { verifyBridgeToken } = require("../lib/obsBridgeToken.service");
const { verifyDeviceSecret } = require("../lib/deviceAuth.service");
const { isOrgMemberOf } = require("../middleware/org");
const { ADMIN_PANEL_ROLES } = require("../lib/permissions");
const { notifyTournamentStaff } = require("../lib/broadcastNotify");
const mapFeed = require("../lib/broadcastMapFeed");

// Aşama 9 — socket/chat.js'teki msgRateMap deseniyle AYNI (Map-bazlı, per-user
// pencere sayacı + disconnect'te temizlik). Overlay bağlantıları zaten sadece
// join yapıp event dinliyor (client→server mutasyon yok, bkz. dosya başı
// yorumu) — rate limit SADECE staff'ın client-tetiklemeli "broadcast:join"
// event'ine uygulanır.
const joinRateMap = new Map();
const JOIN_RATE_MAX = 20;
const JOIN_RATE_WINDOW = 10 * 1000;

// 2026-12-15 — yerel HTTPS köprüsü (tools/yerel-https) arkasında gerçek istemci adresi:
// bağlantı yalnız makinenin kendisinden (köprü) geliyorsa X-Forwarded-For okunur.
function clientIp(socket) {
  const a = socket.handshake.address || "";
  const xff = socket.handshake.headers?.["x-forwarded-for"];
  if (xff && ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(a)) return String(xff).split(",")[0].trim();
  return a;
}

module.exports = (io) => {
  const ns = io.of("/broadcast");

  ns.use(async (socket, next) => {
    try {
      // Faz 3 — OBS Bridge (tools/wos-obs-bridge/). Overlay tokendan farklı:
      // handshake `auth` alanında gelir (socket.io-client sunucu tarafında
      // çalıştığı için URL query yerine bunu kullanmak daha doğal), ve bu
      // bağlantı SALT-OKUNUR değil — backend'in bridge:command ile komut
      // gönderebildiği kalıcı bir kanal.
      const bridgeToken = socket.handshake.auth?.bridgeToken;
      if (bridgeToken) {
        const result = await verifyBridgeToken(bridgeToken);
        if (!result) return next(new Error("Geçersiz veya iptal edilmiş bridge token"));
        socket.isBridge = true;
        socket.bridgeId = result.bridgeId;
        socket.tournamentId = result.tournamentId;
        return next();
      }

      // Masaüstü uygulaması Faz M-A — birleşik cihaz secret'ı. bridgeToken dalıyla AYNI
      // desen (handshake `auth`, kalıcı/yazılabilir kanal) — farkı, bu TEK
      // bağlantı hem OBS komut relay'ini (bridge:<deviceId> odası, mevcut
      // bridge:command protokolüyle AYNI) hem cihazın kendi collector veri
      // akışını (device:heartbeat) yetkilendirir.
      const deviceSecret = socket.handshake.auth?.deviceSecret;
      if (deviceSecret) {
        const result = await verifyDeviceSecret(deviceSecret);
        if (!result) return next(new Error("Geçersiz veya iptal edilmiş cihaz secret'ı"));
        socket.isDevice = true;
        socket.deviceId = result.deviceId;
        socket.tournamentId = result.tournamentId;
        return next();
      }

      // 2026-12-19 — gözlemci ekranının canlı harita yayını (kısa ömürlü anahtar)
      const mapFeedKey = socket.handshake.auth?.mapFeedKey;
      if (mapFeedKey) {
        const d = mapFeed.verifyKey(mapFeedKey);
        if (!d) return next(new Error("Geçersiz harita yayın anahtarı"));
        socket.mapFeed = { matchId: d.matchId, tournamentId: d.tournamentId, ch: mapFeed.cleanChannel(d.ch) };
        return next();
      }

      const overlayToken = socket.handshake.query?.token;
      if (overlayToken) {
        const result = await verifyOverlayToken(overlayToken, { ip: clientIp(socket), ua: socket.handshake.headers?.["user-agent"] });
        if (!result) return next(new Error("Geçersiz veya iptal edilmiş overlay token"));
        socket.isOverlay = true;
        socket.tournamentId = result.tournamentId;
        socket.overlayTokenId = result.tokenId;
        return next();
      }

      // Overlay token yoksa admin/staff girişini dene (chat.js ile AYNI cookie
      // doğrulama deseni) — kontrol panelinin canlı önizleme yapabilmesi için.
      const cookies = socket.handshake.headers.cookie || "";
      const cookieMatch = cookies.match(/(?:^|;\s*)accessToken=([^;]+)/);
      const cookieToken = cookieMatch ? decodeURIComponent(cookieMatch[1]) : null;
      if (!cookieToken) return next(new Error("Token gerekli"));

      const decoded = jwt.verify(cookieToken, process.env.JWT_SECRET);
      const user = await prisma.user.findUnique({
        where: { id: decoded.id },
        select: { id: true, role: true, isBanned: true, tokenVersion: true },
      });
      if (!user || user.isBanned) return next(new Error("Yetkisiz erişim"));
      if (decoded.version === undefined || decoded.version !== user.tokenVersion) return next(new Error("Token geçersiz"));
      if (!ADMIN_PANEL_ROLES.includes(user.role)) return next(new Error("Yayın kanalına erişim yetkiniz yok"));
      socket.user = user;
      next();
    } catch {
      next(new Error("Geçersiz token"));
    }
  });

  ns.on("connection", (socket) => {
    if (socket.mapFeed) return mapFeed.attachPublisher(ns, socket);

    if (socket.isOverlay) {
      socket.join(socket.tournamentId);
      mapFeed.attachViewer(socket);

      // İkinci tur Faz D (yayın motoru v2 şartnamesi bölüm 24 — Overlay Sağlık Merkezi).
      // Bağlantı ömrü = bir BroadcastOverlaySession satırı. scene/matchId
      // handshake query'sinden gelir (opsiyonel — sayfa `useBroadcastSocket`
      // hook'unda bunları geçirir, eski/güncellenmemiş bir istemci geçirmezse
      // sadece o alanlar null kalır, bağlantı yine de çalışır).
      const scene = typeof socket.handshake.query?.scene === "string" ? socket.handshake.query.scene : null;
      const matchId = typeof socket.handshake.query?.matchId === "string" ? socket.handshake.query.matchId : null;
      prisma.broadcastOverlaySession
        .create({
          data: {
            tournamentId: socket.tournamentId,
            tokenId: socket.overlayTokenId || null,
            socketId: socket.id,
            scene, matchId,
            ip: clientIp(socket) || null,
            userAgent: socket.handshake.headers["user-agent"] || null,
          },
        })
        .catch(() => {});
      socket.join(`overlay-session:${socket.id}`);

      socket.on("overlay:heartbeat", async (payload = {}) => {
        try {
          await prisma.broadcastOverlaySession.update({
            where: { socketId: socket.id },
            data: {
              fps: Number.isFinite(payload.fps) ? Math.max(0, Math.round(payload.fps)) : undefined,
              resolutionW: Number.isFinite(payload.resolutionW) ? Math.round(payload.resolutionW) : undefined,
              resolutionH: Number.isFinite(payload.resolutionH) ? Math.round(payload.resolutionH) : undefined,
              lastHeartbeatAt: new Date(),
            },
          });
        } catch {
          // sessizce yoksay — bir heartbeat kaybı overlay'i etkilememeli (bridge:heartbeat ile AYNI desen)
        }
      });

      socket.on("disconnect", () => {
        prisma.broadcastOverlaySession
          .update({ where: { socketId: socket.id }, data: { disconnectedAt: new Date() } })
          .catch(() => {});
      });
      return;
    }

    if (socket.isBridge) {
      socket.join(`bridge:${socket.bridgeId}`);
      prisma.broadcastObsBridge
        .update({
          where: { id: socket.bridgeId },
          data: { connectionStatus: "CONNECTED", ip: clientIp(socket) || null, lastHeartbeatAt: new Date() },
        })
        .catch(() => {});

      // yayın motoru şartnamesi madde 3 — "OBS istatistiklerini gönderme / FPS, CPU,
      // dropped frames ve bitrate bilgilerini gönderme". Bridge periyodik
      // olarak sahne/kaynak listesini + OBS durumunu bildirir; backend bunu
      // önbelleğe alır (BroadcastObsBridge) — panel her seferinde bridge'e
      // canlı sormak yerine bu önbellekten okur (sahne/kaynak select
      // kutusunu doldurmak için).
      socket.on("bridge:heartbeat", async (payload = {}) => {
        try {
          await prisma.broadcastObsBridge.update({
            where: { id: socket.bridgeId },
            data: {
              connectionStatus: payload.obsConnected === false ? "OBS_DISCONNECTED" : "CONNECTED",
              obsVersion: payload.obsVersion ?? undefined,
              bridgeVersion: payload.bridgeVersion ?? undefined,
              deviceTag: payload.deviceTag ?? undefined,
              studioName: payload.studioName ?? undefined,
              scenesJson: payload.scenes ? JSON.stringify(payload.scenes) : undefined,
              sourcesJson: payload.sources ? JSON.stringify(payload.sources) : undefined,
              lastHeartbeatAt: new Date(),
            },
          });
        } catch {
          // sessizce yoksay — bir heartbeat kaybı akışı bozmamalı, bir sonraki gelir
        }
      });

      socket.on("disconnect", async () => {
        const result = await prisma.broadcastObsBridge
          .updateMany({ where: { id: socket.bridgeId, revokedAt: null }, data: { connectionStatus: "DISCONNECTED" } })
          .catch(() => null);
        // yayın motoru şartnamesi madde 23 — "OBS bağlantısı kesildi". revokedAt dolu
        // (bilinçli iptal) satırlarda updateMany 0 satır etkiler — o durumda
        // bildirim ATILMAZ (zaten admin kendi iptal etti, sürpriz değil).
        if (result?.count) {
          notifyTournamentStaff(io, socket.tournamentId, {
            level: "WARNING", title: "OBS Bridge bağlantısı kesildi", type: "BROADCAST_OBS_BRIDGE_DISCONNECTED",
          });
        }
      });
      return;
    }

    // Masaüstü uygulaması Faz M-A — `bridge:${deviceId}` odası (mevcut bridge komut
    // relay protokolüyle AYNI, panelin `bridge:command` gönderdiği yer
    // `obsBridgeTokenService`/`deviceAuthService` farkı gözetmeden AYNI oda
    // adlandırma konvansiyonunu kullanır). `device:heartbeat` payload'ı hem
    // OBS hem collector durumunu TEK bir olayda taşır.
    if (socket.isDevice) {
      socket.join(`bridge:${socket.deviceId}`);
      prisma.broadcastDevice
        .update({
          where: { id: socket.deviceId },
          data: { obsConnected: true, hostname: socket.handshake.auth?.hostname || undefined, lastHeartbeatAt: new Date() },
        })
        .catch(() => {});

      socket.on("device:heartbeat", async (payload = {}) => {
        try {
          await prisma.broadcastDevice.update({
            where: { id: socket.deviceId },
            data: {
              obsConnected: payload.obsConnected !== false,
              collectorConnected: payload.collectorConnected !== false,
              deviceVersion: payload.deviceVersion ?? undefined,
              hostname: payload.hostname ?? undefined,
              lastHeartbeatAt: new Date(),
            },
          });
        } catch {
          // sessizce yoksay — bridge:heartbeat ile AYNI desen, bir kayıp akışı bozmamalı
        }
      });

      socket.on("disconnect", async () => {
        const result = await prisma.broadcastDevice
          .updateMany({ where: { id: socket.deviceId, revokedAt: null }, data: { obsConnected: false, collectorConnected: false } })
          .catch(() => null);
        if (result?.count) {
          notifyTournamentStaff(io, socket.tournamentId, {
            level: "WARNING", title: "Masaüstü uygulaması bağlantısı kesildi", type: "BROADCAST_DEVICE_DISCONNECTED",
          });
        }
      });
      return;
    }

    // Admin/staff istemci — izlemek istediği turnuvayı bildirir, org-scope
    // kontrolünden geçer (middleware/org.js isOrgMemberOf ile aynı desen).
    socket.on("broadcast:join", async (tournamentId) => {
      try {
        if (!tournamentId) return;

        const now = Date.now();
        const rate = joinRateMap.get(socket.user.id) || { count: 0, windowStart: now };
        if (now - rate.windowStart >= JOIN_RATE_WINDOW) { rate.count = 0; rate.windowStart = now; }
        rate.count++;
        joinRateMap.set(socket.user.id, rate);
        if (rate.count > JOIN_RATE_MAX) {
          return socket.emit("error", { message: `Çok hızlı istek gönderiyorsunuz. ${JOIN_RATE_WINDOW / 1000} saniyede en fazla ${JOIN_RATE_MAX} kanal değişimi yapılabilir.` });
        }

        if (socket.user.role !== "SUPER_ADMIN") {
          const tournament = await prisma.tournament.findUnique({
            where: { id: tournamentId },
            select: { organizationId: true },
          });
          if (!tournament) return;
          const allowed = await isOrgMemberOf(socket.user.id, tournament.organizationId);
          if (!allowed) return;
        }
        socket.join(tournamentId);
      } catch {
        // sessizce yoksay — canlı önizleme kanalı kritik değil, hata overlay'i düşürmemeli
      }
    });

    socket.on("disconnect", () => {
      if (socket.user?.id) joinRateMap.delete(socket.user.id);
    });
  });
};
