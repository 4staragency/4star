// 2026-12-18 (kullanıcı: "OBS'i yayına hazırla") — maç kimliği OLMAYAN yayın linkinin (OBS'e
// bir kez konan "master") hangi maçı izleyeceği. Önceden canlı maç yoksa EN SON OLUŞTURULAN maç
// dönüyordu: "Eksik maçları oluştur" sonrası bu, günün son maçıydı (ör. Maç 6) ve operatörün
// maç başlamadan önce sıradaki maçta seçtiği sahne (Yayın başlıyor, takım tanıtımı…) ya da maç
// bittikten sonra seçtiği sonuç ekranı OBS'e hiç yansımıyordu.
// Sıra: 1) canlı/duraklatılmış maç (en büyük numara)  2) operatörün en son sahne değiştirdiği
// maç (sceneChangedAt)  3) en son oluşturulan maç.
const prisma = require("./prisma");

async function resolveActiveMatch(tournamentId) {
  const live = await prisma.broadcastMatch.findFirst({
    where: { tournamentId, status: { in: ["LIVE", "PAUSED"] } },
    orderBy: { matchNo: "desc" },
  });
  if (live) return live;
  // updatedAt DEĞİL: panel kilidi ve sunucu açılış temizliği de onu değiştiriyor (2026-12-18'de
  // eski Maç 1'i seçtirdi). sceneChangedAt yalnız sahne değişince yazılır (lib/prisma.js).
  const touched = await prisma.broadcastLiveMatchState.findFirst({
    where: { sceneChangedAt: { not: null }, broadcastMatch: { tournamentId, status: { not: "CANCELLED" } } },
    orderBy: { sceneChangedAt: "desc" },
    select: { broadcastMatch: true },
  });
  if (touched?.broadcastMatch) return touched.broadcastMatch;
  return prisma.broadcastMatch.findFirst({ where: { tournamentId }, orderBy: { createdAt: "desc" } });
}

module.exports = { resolveActiveMatch };
