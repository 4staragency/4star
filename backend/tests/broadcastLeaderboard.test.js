// 2026-12-16 — puan tablosu ayarları (broadcastOptions.cleanLeaderboard / parseLeaderboard)
const { cleanLeaderboard, parseLeaderboard, DEFAULT_LB } = require("../lib/broadcastOptions");

describe("puan tablosu ayarları", () => {
  test("boş nesne varsayılanı verir, bilinmeyen alan atılır", () => {
    const o = cleanLeaderboard({ hack: 1 });
    expect(o).toEqual(DEFAULT_LB);
    expect(o.hack).toBeUndefined();
  });

  test("geçerli değerler kaydedilir, başlık tek satıra iner", () => {
    const o = cleanLeaderboard({ title: "  Büyük\nFinal  ", layout: "side", side: "left", top: 300, size: 120, rows: 10, eliminated: "bottom", nameMode: "tag", highlightTop: 0, cols: { flag: true, kills: false, evil: true }, showSponsor: false, applyLive: false });
    expect(o).toMatchObject({ title: "Büyük Final", layout: "side", side: "left", top: 300, size: 120, rows: 10, eliminated: "bottom", nameMode: "tag", highlightTop: 0, showSponsor: false, applyLive: false });
    expect(o.cols).toEqual({ logo: true, alive: true, kills: false, place: false, flag: true });
  });

  test("geçersiz seçim ve aralık dışı değer reddedilir", () => {
    expect(() => cleanLeaderboard({ layout: "dev" })).toThrow();
    expect(() => cleanLeaderboard({ size: 500 })).toThrow(/Boyut/);
    expect(() => cleanLeaderboard({ rows: 2 })).toThrow(/Satır/);
    expect(() => cleanLeaderboard({ top: "x" })).toThrow();
    expect(() => cleanLeaderboard({ title: "x".repeat(33) })).toThrow(/32/);
    expect(() => cleanLeaderboard([])).toThrow();
    expect(() => cleanLeaderboard({ cols: [] })).toThrow();
  });

  test("okuma: bozuk JSON varsayılan, eksik sütun tamamlanır", () => {
    expect(parseLeaderboard("{bozuk")).toEqual(DEFAULT_LB);
    expect(parseLeaderboard(null)).toEqual(DEFAULT_LB);
    expect(parseLeaderboard(JSON.stringify({ size: 80, cols: { flag: true } }))).toMatchObject({ size: 80, cols: { logo: true, flag: true } });
  });
});
