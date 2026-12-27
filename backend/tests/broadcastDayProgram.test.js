// 2026-12-16 — günün maç programı (6 maç) + harita fotoğrafları
// (kullanıcı: "yayın başlıyor ekranındaki alttaki programda her zaman 6 maç; yalnız o gün;
// harita seçilsin, fotoğrafı yanında; maç yerleri ayarlardan değiştirilsin").
const prisma = require("../lib/prisma");
const dayProgram = require("../lib/broadcastDayProgram");
const options = require("../lib/broadcastOptions");
const media = require("../lib/broadcastMedia");
const realtime = require("../lib/broadcastRealtime");
const undo = require("../lib/broadcastUndo");

const uid = (p) => `${p}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
const user = { id: "gun-test-user", username: "gunci", role: "ADMIN" };

async function tournament() {
  const gameId = uid("game");
  await prisma.game.create({ data: { id: gameId, name: gameId, slug: gameId } });
  const tId = uid("tournament");
  await prisma.tournament.create({ data: { id: tId, name: tId, slug: tId, gameId, startDate: new Date() } });
  return tId;
}
const mk = (tId, matchNo, extra = {}) => prisma.broadcastMatch.create({ data: { tournamentId: tId, matchNo, dayLabel: "1. GÜN", ...extra } });

afterAll(async () => { await prisma.$disconnect(); });

describe("günün maç programı", () => {
  test("yalnız aynı gün etiketli maçlar, her zaman 6 kutu, eksikler placeholder", async () => {
    const tId = await tournament();
    const m1 = await mk(tId, 1, { mapName: "Erangel", status: "FINALIZED" });
    await mk(tId, 2, { mapName: "Miramar" });
    await mk(tId, 3, { mapName: "Sanhok" });
    await mk(tId, 7, { dayLabel: "2. GÜN", mapName: "Livik" }); // başka gün
    const p = await dayProgram.get(m1.id);
    expect(p.total).toBe(3);
    expect(p.slots).toHaveLength(6);
    expect(p.slots.map((s) => s.matchNo)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(p.slots.slice(3).every((s) => s.placeholder)).toBe(true);
    expect(p.slots.some((s) => s.mapName === "Livik")).toBe(false);
  });

  test("eksik maçları oluşturur (gün 6 olur), numara turnuvadaki en büyükten devam eder, ikinci kez boşa çalışır", async () => {
    const tId = await tournament();
    const m1 = await mk(tId, 1, { stageName: "Final", totalMatches: 6 });
    await mk(tId, 2);
    await mk(tId, 9, { dayLabel: "2. GÜN" });
    const r = await dayProgram.fill(m1.id);
    expect(r.created.map((c) => c.matchNo)).toEqual([10, 11, 12, 13]);
    expect(r.program.total).toBe(6);
    expect(r.program.slots.every((s) => !s.placeholder)).toBe(true);
    const created = await prisma.broadcastMatch.findUnique({ where: { id: r.created[0].id } });
    expect(created.dayLabel).toBe("1. GÜN");
    expect(created.stageName).toBe("Final");
    expect(created.status).toBe("PENDING");
    const again = await dayProgram.fill(m1.id);
    expect(again.created).toHaveLength(0);
  });

  test("haritalar yer değiştirir; başlamış maçın haritası da değişir (kilit yok); başka günün maçı reddedilir", async () => {
    const tId = await tournament();
    const a = await mk(tId, 1, { mapName: "Erangel", status: "LIVE" });
    const b = await mk(tId, 2, { mapName: "Miramar" });
    const c = await mk(tId, 3, { mapName: "Sanhok" });
    const other = await mk(tId, 4, { dayLabel: "2. GÜN" });
    const r = await dayProgram.save(b.id, { matches: [{ id: b.id, mapName: "Sanhok" }, { id: c.id, mapName: "Miramar", scheduledAt: "2026-12-20T18:30:00.000Z" }] });
    expect(r.changed).toHaveLength(2);
    expect((await prisma.broadcastMatch.findUnique({ where: { id: b.id } })).mapName).toBe("Sanhok");
    const cc = await prisma.broadcastMatch.findUnique({ where: { id: c.id } });
    expect(cc.mapName).toBe("Miramar");
    expect(cc.scheduledAt.toISOString()).toBe("2026-12-20T18:30:00.000Z");
    // kullanıcı: "harita kilitli olmasın" — canlı maçın haritası da değişir
    await dayProgram.save(b.id, { matches: [{ id: a.id, mapName: "Nusa" }] });
    expect((await prisma.broadcastMatch.findUnique({ where: { id: a.id } })).mapName).toBe("Nusa");
    // saat başlamış maçta da düzeltilebilir
    await expect(dayProgram.save(b.id, { matches: [{ id: a.id, scheduledAt: "2026-12-20T17:00:00.000Z" }] })).resolves.toBeTruthy();
    await expect(dayProgram.save(b.id, { matches: [{ id: other.id, mapName: "Nusa" }] })).rejects.toMatchObject({ status: 400 });
    await expect(dayProgram.save(b.id, { matches: [{ id: b.id, mapName: "x".repeat(41) }] })).rejects.toMatchObject({ status: 400 });
  });

  test("günde 6'dan fazla maç varsa şu anki maçın 6'lı bloğu", async () => {
    const tId = await tournament();
    const ms = [];
    for (let i = 1; i <= 8; i++) ms.push(await mk(tId, i));
    expect((await dayProgram.get(ms[0].id)).slots.map((s) => s.matchNo)).toEqual([1, 2, 3, 4, 5, 6]);
    const late = await dayProgram.get(ms[7].id);
    expect(late.slots.map((s) => s.matchNo)).toEqual([7, 8, 9, 10, 11, 12]);
    expect(late.slots.filter((s) => s.placeholder)).toHaveLength(4);
  });
});

describe("harita fotoğrafları", () => {
  test("yükle, harf duyarsız eşle, kaldır; geçersiz adres reddedilir; geri al listeyi aynen döndürür", async () => {
    const tId = await tournament();
    const m = await mk(tId, 1, { mapName: "miramar" });
    const url = `/uploads/images/test-map-${Date.now()}.png`;
    let r = await options.update(tId, { mapImages: { Miramar: url } });
    expect(r.after.mapImages).toEqual({ Miramar: url });
    r = await options.update(tId, { mapImages: { "Livik Gece": null } });
    expect(r.after.mapImages).toEqual({ Miramar: url, "Livik Gece": null });
    expect(options.mapImageFor(r.after.mapImages, "MIRAMAR")).toBe(url);
    expect(await media.isReferenced(url)).toBe(true);

    // overlay verisi: günün kutularında ve maçın kendisinde fotoğraf
    const payload = await realtime.buildLiveStatePayload(m.id);
    expect(payload.mapImageUrl).toBe(url);
    expect(payload.daySchedule).toHaveLength(6);
    expect(payload.daySchedule[0].mapImageUrl).toBe(url);

    await expect(options.update(tId, { mapImages: { Erangel: "javascript:alert(1)" } })).rejects.toMatchObject({ status: 400 });
    await expect(options.update(tId, { mapImages: { "": url } })).rejects.toMatchObject({ status: 400 });
    await expect(options.update(tId, { mapImages: { a: url, A: url } })).rejects.toMatchObject({ status: 400 });

    // listeden silme + geri al (replace)
    const before = (await options.get(tId)).mapImages;
    r = await options.update(tId, { mapImages: {}, removeMapNames: ["Livik Gece"] });
    expect(r.after.mapImages).toEqual({ Miramar: url });
    await undo.record({ matchId: null, tournamentId: tId, user, kind: "OPTIONS", label: "test", target: "options", payload: { before: { mapImages: before } } });
    const list = await prisma.broadcastUndoAction.findMany({ where: { tournamentId: tId }, orderBy: { createdAt: "desc" } });
    await undo.undo(m.id, list[0].id, user);
    expect((await options.get(tId)).mapImages).toEqual(before);

    r = await options.update(tId, { mapImages: { Miramar: null } });
    expect(r.after.mapImages.Miramar).toBeNull();
    expect(await media.isReferenced(url)).toBe(false);
  });
});
