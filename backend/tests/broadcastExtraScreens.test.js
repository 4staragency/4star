// 2026-12-21 (B2-B5) — şampiyon / maç arası / kapanış yazıları + yorumcu bandı kuralları
const { parseExtraScreens, cleanExtraScreens } = require("../lib/broadcastExtraScreens");
const { parseLayers, DEFAULT_LAYERS } = require("../lib/broadcastLayers");

test("boş kayıt varsayılanlara döner", () => {
  const v = parseExtraScreens(null);
  expect(v.champion).toEqual({ title: "", prizeText: "" });
  expect(v.casters).toEqual([]);
  expect(v.casterSide).toBe("left");
  expect(parseExtraScreens("bozuk{").closing.nextText).toBe("");
});

test("yazılar tek satıra indirilir, sınır aşılırsa 400", () => {
  const v = cleanExtraScreens({ champion: { title: "  4WOS\n KUPASI  ", prizeText: "50.000 TL" } });
  expect(v.champion.title).toBe("4WOS KUPASI");
  expect(() => cleanExtraScreens({ closing: { message: "x".repeat(91) } })).toThrow(/90/);
  try { cleanExtraScreens({ champion: { title: 5 } }); } catch (e) { expect(e.status).toBe(400); }
});

test("tam değiştirme: gönderilmeyen bölüm varsayılana döner", () => {
  const v = cleanExtraScreens({ intermission: { title: "ARA" } });
  expect(v.intermission.title).toBe("ARA");
  expect(v.champion.title).toBe("");
});

test("yorumcular: adı boş olan atlanır, en fazla 4, on varsayılan açık", () => {
  const v = cleanExtraScreens({ casters: [{ name: "Ali", role: "Yorumcu" }, { name: "  " }, { name: "Ayşe", on: false }] });
  expect(v.casters).toEqual([{ name: "Ali", role: "Yorumcu", handle: "", on: true }, { name: "Ayşe", role: "", handle: "", on: false }]);
  expect(() => cleanExtraScreens({ casters: new Array(5).fill({ name: "a" }) })).toThrow(/4/);
  expect(() => cleanExtraScreens({ casterSide: "top" })).toThrow();
});

test("canlı ekranda yorumcu bandı katmanı var ve varsayılan kapalı", () => {
  expect(DEFAULT_LAYERS.caster).toBe(false);
  expect(parseLayers(JSON.stringify({ caster: true })).caster).toBe(true);
});
