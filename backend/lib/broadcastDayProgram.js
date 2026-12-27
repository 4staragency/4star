// 4WOS yayın motoru — günün maç programı (2026-12-16, kullanıcı: "her zaman 6 maç yapıyoruz;
// alttaki program yalnız o gün oynanacak 6 maç olsun, harita seçilsin, fotoğrafı yanında olsun,
// maçların yerleri ayarlardan değiştirilebilsin").
//
//  - "Gün" = aynı turnuva + aynı grup + aynı gün etiketi (dayLabel). Etiketsiz maçlar kendi
//    aralarında bir gün sayılır.
//  - Gün her zaman DAY_SIZE (6) kutudur; eksik maç "yok" kutusu olarak döner, panelden
//    tek tuşla oluşturulur (sıradaki maç numarasıyla, gün/aşama/grup kopyalanır).
//  - Yer değiştirme = maçların HARİTASI yer değiştirir. Maç numarası, saat, takımlar ve
//    puanlar maçta kalır (genel sıralama maç kimliğine bağlı, bozulmaz). Kilit YOK
//    (kullanıcı: "harita kilitli olmasın") — başlamış/bitmiş maçın haritası da değişir.
const prisma = require("./prisma");
const { BroadcastScoreEngineError: E } = require("./broadcastScoreEngine");
const options = require("./broadcastOptions");

const DAY_SIZE = 6;
// harita her durumdaki maçta değiştirilebilir (yalnız görünüm; puana dokunmaz)
const MOVABLE = ["PENDING", "LIVE", "PAUSED", "ENDED", "REVIEW", "FINALIZING", "FINALIZED", "FAILED", "ROLLED_BACK", "CANCELLED"];

const sameDay = (m) => ({ tournamentId: m.tournamentId, groupId: m.groupId || null, dayLabel: m.dayLabel || null });

async function dayMatches(match) {
  return prisma.broadcastMatch.findMany({
    where: sameDay(match),
    select: { id: true, matchNo: true, mapName: true, status: true, scheduledAt: true, dayLabel: true, stageName: true, groupId: true },
    orderBy: [{ matchNo: "asc" }, { createdAt: "asc" }],
  });
}

// Overlay için: günün maçları + harita fotoğrafları, her zaman DAY_SIZE kutu.
// Günde 6'dan fazla maç varsa şu anki maçın bulunduğu 6'lık blok (1-6, 7-12, …).
function buildSlots(list, currentId, mapImages) {
  let rows = list;
  if (rows.length > DAY_SIZE) {
    const idx = Math.max(0, rows.findIndex((m) => m.id === currentId));
    const start = Math.floor(idx / DAY_SIZE) * DAY_SIZE;
    rows = rows.slice(start, start + DAY_SIZE);
  }
  const slots = rows.map((m) => ({ ...m, mapImageUrl: options.mapImageFor(mapImages, m.mapName) }));
  let nextNo = (slots.length ? Math.max(...slots.map((m) => m.matchNo)) : 0) + 1;
  while (slots.length < DAY_SIZE) slots.push({ id: null, placeholder: true, matchNo: nextNo++, mapName: null, status: null, scheduledAt: null, mapImageUrl: null });
  return slots;
}

async function get(matchId) {
  const match = await prisma.broadcastMatch.findUnique({ where: { id: matchId } });
  if (!match) throw new E(404, "Maç bulunamadı");
  const theme = await prisma.broadcastTheme.findUnique({ where: { tournamentId: match.tournamentId } });
  const mapImages = options.parseMapImages(theme?.mapImagesJson);
  const list = await dayMatches(match);
  return { dayLabel: match.dayLabel || null, groupId: match.groupId || null, daySize: DAY_SIZE, total: list.length, matches: list, slots: buildSlots(list, match.id, mapImages), mapImages, movable: MOVABLE };
}

// body: { matches: [{ id, mapName?, scheduledAt? }] } — yalnız bu günün maçları.
// Harita ve saat her durumdaki maçta değiştirilebilir (kilit yok).
async function save(matchId, body) {
  const match = await prisma.broadcastMatch.findUnique({ where: { id: matchId } });
  if (!match) throw new E(404, "Maç bulunamadı");
  const list = await dayMatches(match);
  const byId = new Map(list.map((m) => [m.id, m]));
  const rows = Array.isArray(body?.matches) ? body.matches : null;
  if (!rows || !rows.length) throw new E(400, "Kaydedilecek maç yok");
  if (rows.length > 50) throw new E(400, "Çok fazla satır");
  const updates = [];
  for (const r of rows) {
    const cur = byId.get(r?.id);
    if (!cur) throw new E(400, "Listede bu güne ait olmayan bir maç var — sayfayı yenileyin");
    const data = {};
    if (r.mapName !== undefined) {
      const s = r.mapName === null ? "" : String(r.mapName).trim();
      if (s.length > 40) throw new E(400, "Harita adı en fazla 40 karakter");
      const v = s || null;
      if (v !== (cur.mapName || null)) data.mapName = v;
    }
    if (r.scheduledAt !== undefined) {
      let d = null;
      if (r.scheduledAt) {
        d = new Date(r.scheduledAt);
        if (Number.isNaN(d.getTime())) throw new E(400, `Maç ${cur.matchNo}: geçersiz saat`);
      }
      const before = cur.scheduledAt ? new Date(cur.scheduledAt).getTime() : null;
      if ((d ? d.getTime() : null) !== before) data.scheduledAt = d;
    }
    if (Object.keys(data).length) updates.push({ cur, data });
  }
  if (updates.length) {
    await prisma.$transaction(updates.map((u) => prisma.broadcastMatch.update({ where: { id: u.cur.id }, data: u.data })));
  }
  return {
    changed: updates.map((u) => ({ id: u.cur.id, matchNo: u.cur.matchNo, before: Object.fromEntries(Object.keys(u.data).map((k) => [k, u.cur[k]])), after: u.data })),
    program: await get(matchId),
  };
}

// Günü DAY_SIZE maça tamamlar. Yeni maç numarası = turnuvada (grup içinde) en büyük + 1.
async function fill(matchId) {
  const match = await prisma.broadcastMatch.findUnique({ where: { id: matchId } });
  if (!match) throw new E(404, "Maç bulunamadı");
  const list = await dayMatches(match);
  const missing = DAY_SIZE - list.length;
  if (missing <= 0) return { created: [], program: await get(matchId) };
  const last = await prisma.broadcastMatch.findFirst({
    where: { tournamentId: match.tournamentId, groupId: match.groupId || null },
    orderBy: { matchNo: "desc" },
    select: { matchNo: true },
  });
  let no = (last?.matchNo || 0) + 1;
  const created = [];
  for (let i = 0; i < missing; i++) {
    created.push(await prisma.broadcastMatch.create({
      data: {
        tournamentId: match.tournamentId,
        matchNo: no++,
        totalMatches: Math.max(match.totalMatches || 1, no - 1),
        stageName: match.stageName,
        groupId: match.groupId || null,
        dayLabel: match.dayLabel || null,
      },
      select: { id: true, matchNo: true },
    }));
  }
  return { created, program: await get(matchId) };
}

module.exports = { DAY_SIZE, MOVABLE, dayMatches, buildSlots, get, save, fill };
