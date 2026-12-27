// 4WOS — tek PrismaClient. önceki sürümdeki çeviri ısıtma ve "gizli yayın turnuvası" süzgeci alınmadı:
// 4WOS'ta bütün turnuvalar yayın turnuvasıdır, listelerden gizlenecek bir şey yok.
const { PrismaClient } = require("@prisma/client");

const prisma = new PrismaClient();

// SQLite WAL: okuma/yazma birbirini bloklamaz (skor yazımları ayrıca lib/broadcastWriteQueue ile sıralı).
prisma.$queryRawUnsafe("PRAGMA journal_mode=WAL;")
  .then(() => prisma.$executeRawUnsafe("PRAGMA synchronous=NORMAL;"))
  .catch((err) => console.error("[Prisma] WAL modu ayarlanamadı:", err.message));

// Yayın sahnesi değiştiğinde zaman damgası (lib/broadcastActiveMatch: maç kimliksiz OBS linki
// operatörün en son sahne seçtiği maçı izler). activeScene yazan HER yol buradan geçer.
// Teknik ara ayrıntısı (incidentJson) yalnız o ara boyunca geçerli: sahneyi değiştiren her yol siler.
// Sahne geçmişi (YouTube bölüm listesi) BroadcastSceneLog'a yazılır; asıl yazımı asla bozmaz.
prisma.$use(async (params, next) => {
  let sceneWritten = false;
  if (params.model === "BroadcastLiveMatchState") {
    const stamp = (d) => {
      if (!d || d.activeScene === undefined) return;
      sceneWritten = true;
      if (d.sceneChangedAt === undefined) d.sceneChangedAt = new Date();
      if (d.incidentJson === undefined) d.incidentJson = null;
    };
    if (["create", "update", "updateMany"].includes(params.action)) stamp(params.args?.data);
    if (params.action === "upsert") { stamp(params.args?.create); stamp(params.args?.update); }
  }
  const result = await next(params);
  if (sceneWritten && params.action !== "updateMany" && result?.broadcastMatchId && result.activeScene) {
    const { broadcastMatchId, activeScene } = result;
    prisma.broadcastMatch.findUnique({ where: { id: broadcastMatchId }, select: { tournamentId: true } })
      .then((m) => prisma.broadcastSceneLog.create({ data: { broadcastMatchId, tournamentId: m?.tournamentId || null, scene: String(activeScene).slice(0, 40) } }))
      .catch(() => {});
  }
  return result;
});

module.exports = prisma;
