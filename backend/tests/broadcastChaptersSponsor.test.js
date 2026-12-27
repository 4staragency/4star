// 2026-12-21 (B6/B7) — YouTube bölüm listesi + sponsor görünürlük raporu
jest.mock("../lib/prisma", () => ({
  broadcastSponsor: { findUnique: jest.fn(), findMany: jest.fn(), update: jest.fn() },
  broadcastSponsorImpression: { create: jest.fn(), findMany: jest.fn() },
  tournament: { findUnique: jest.fn() },
  broadcastMatch: { findFirst: jest.fn(), findMany: jest.fn() },
  broadcastRehearsal: { findUnique: jest.fn() },
}));
const prisma = require("../lib/prisma");
const { buildChapters, hms } = require("../lib/broadcastChapters");
const sr = require("../lib/broadcastSponsorReport");

beforeEach(() => jest.clearAllMocks());

const T0 = new Date("2026-12-21T17:00:00Z").getTime();
const at = (sec) => new Date(T0 + sec * 1000);
const m1 = { matchNo: 1, mapName: "Erangel" }, m2 = { matchNo: 2, mapName: "Miramar" };

describe("bölüm listesi", () => {
  test("ilk bölüm 00:00, maç adları ve sonuç ekranları okunur", () => {
    const r = buildChapters([
      { at: at(0), scene: "starting", match: m1 },
      { at: at(600), scene: "live", match: m1 },
      { at: at(2400), scene: "match-ranking", match: m1 },
      { at: at(2520), scene: "overall-ranking", match: m1 },
      { at: at(2700), scene: "live", match: m2 },
    ]);
    expect(r.text.split("\n")).toEqual(["00:00 Yayın başlıyor", "10:00 Maç 1 · Erangel", "40:00 Maç 1 sonucu", "42:00 Genel sıralama", "45:00 Maç 2 · Miramar"]);
  });

  test("10 sn'den kısa sahne atlanır, art arda aynı başlık birleşir", () => {
    const r = buildChapters([
      { at: at(0), scene: "starting", match: m1 },
      { at: at(100), scene: "wwcd", match: m1 },
      { at: at(104), scene: "live", match: m1 },
      { at: at(200), scene: "sponsor-lower-third", match: m1 },
      { at: at(300), scene: "incident", match: m1 },
    ]);
    expect(r.chapters.map((c) => c.title)).toEqual(["Yayın başlıyor", "Maç 1 · Erangel", "Teknik ara"]);
  });

  test("başlangıç saati verilirse ondan önceki atlanır, geç başlayan ilk sahneye Açılış eklenir", () => {
    const r = buildChapters([
      { at: at(-50), scene: "starting", match: m1 },
      { at: at(120), scene: "live", match: m1 },
      { at: at(1800), scene: "match-ranking", match: m1 },
    ], { start: at(0) });
    expect(r.text.split("\n")).toEqual(["00:00 Açılış", "02:00 Maç 1 · Erangel", "30:00 Maç 1 sonucu"]);
    expect(r.warnings.join(" ")).toMatch(/1 sahne değişimi atlandı/);
  });

  test("boş ve saat biçimi", () => {
    expect(buildChapters([]).chapters).toEqual([]);
    expect(hms(3725)).toBe("1:02:05");
  });
});

describe("sponsor raporu", () => {
  const tok = { tournamentId: "t", purpose: "obs" };
  beforeEach(() => {
    prisma.broadcastSponsor.findUnique.mockResolvedValue({ organizationId: "o" });
    prisma.tournament.findUnique.mockResolvedValue({ organizationId: "o", name: "Kupa" });
    prisma.broadcastMatch.findFirst.mockResolvedValue({ id: "m1" });
  });

  test("prova turnuvası sayılmaz", async () => {
    prisma.broadcastRehearsal.findUnique.mockResolvedValueOnce({ tournamentId: "t" });
    expect(await sr.recordImpression({ tok, sponsorId: "s" })).toEqual({ ignored: "rehearsal" });
    expect(prisma.broadcastSponsor.update).not.toHaveBeenCalled();
  });

  test("panel önizlemesi sayılmaz", async () => {
    expect(await sr.recordImpression({ tok: { tournamentId: "t", purpose: "preview" }, sponsorId: "s" })).toEqual({ ignored: "preview" });
    expect(prisma.broadcastSponsorImpression.create).not.toHaveBeenCalled();
  });

  test("gösterim sayacı artar; süre VISIBLE olarak 600 sn ile sınırlı yazılır", async () => {
    await sr.recordImpression({ tok, sponsorId: "s", sceneKey: "live", matchId: "m1" });
    expect(prisma.broadcastSponsor.update).toHaveBeenCalled();
    expect(prisma.broadcastSponsorImpression.create.mock.calls[0][0].data).toMatchObject({ eventType: "IMPRESSION", sceneKey: "live", broadcastMatchId: "m1" });
    await sr.recordImpression({ tok, sponsorId: "s", sceneKey: "BAD KEY!", seconds: 5000 });
    expect(prisma.broadcastSponsorImpression.create.mock.calls[1][0].data).toMatchObject({ eventType: "VISIBLE", durationSec: 600, sceneKey: null });
    expect(prisma.broadcastSponsor.update).toHaveBeenCalledTimes(1);
  });

  test("başka organizasyonun sponsoru reddedilir", async () => {
    prisma.broadcastSponsor.findUnique.mockResolvedValue({ organizationId: "baska" });
    await expect(sr.recordImpression({ tok, sponsorId: "s" })).rejects.toMatchObject({ status: 403 });
  });

  test("rapor: süre, gösterim, ekran ve maç dağılımı; PDF üretilir", async () => {
    prisma.broadcastSponsor.findMany.mockResolvedValue([{ id: "a", name: "Alfa", isActive: true }, { id: "b", name: "Beta", isActive: false }]);
    prisma.broadcastMatch.findMany.mockResolvedValue([{ id: "m1", matchNo: 1 }]);
    const now = new Date();
    prisma.broadcastSponsorImpression.findMany.mockResolvedValue([
      { sponsorId: "a", eventType: "IMPRESSION", durationSec: 0, sceneKey: "live", broadcastMatchId: "m1", shownAt: now },
      { sponsorId: "a", eventType: "VISIBLE", durationSec: 90, sceneKey: "live", broadcastMatchId: "m1", shownAt: now },
      { sponsorId: "a", eventType: "VISIBLE", durationSec: 30, sceneKey: "starting", broadcastMatchId: null, shownAt: now },
      { sponsorId: "b", eventType: "VISIBLE", durationSec: 40, sceneKey: "live", broadcastMatchId: "m1", shownAt: now },
    ]);
    const r = await sr.buildReport("t");
    expect(r.totalSeconds).toBe(160);
    expect(r.sponsors[0]).toMatchObject({ name: "Alfa", seconds: 120, impressions: 1 });
    expect(r.sponsors[0].scenes[0]).toMatchObject({ key: "live", name: "Canlı maç", seconds: 90 });
    expect(r.sponsors[0].matches).toEqual([{ matchNo: 1, seconds: 90 }]);
    const pdf = await sr.renderPdf(r);
    expect(pdf.slice(0, 4).toString()).toBe("%PDF");
    expect(sr.fmtDur(3725)).toBe("1 sa 2 dk");
  });
});
