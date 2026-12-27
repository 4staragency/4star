// 2026-12-22 (A5) — OBS koleksiyonu üretici
const { buildCollection } = require("../lib/broadcastObsCollection");

describe("OBS koleksiyonu üretici", () => {
  test("linkler turnuvaya, adrese ve anahtara göre yazılır; şablon izi kalmaz", () => {
    const out = buildCollection({ origin: "https://yayin.ornek.com", tournamentId: "t-1", tournamentName: "Kış/Ligi", token: "abc123", lite: true });
    const j = JSON.parse(out.json);
    const urls = j.sources.filter((s) => s.id === "browser_source").map((s) => s.settings.url);
    expect(urls.length).toBe(3);
    for (const u of urls) {
      expect(u.startsWith("https://yayin.ornek.com/broadcast/t-1/")).toBe(true);
      expect(u).toContain("token=abc123");
      expect(u).toContain("&hafif=1");
      expect(u).not.toContain("matchId");
    }
    expect(out.json).not.toMatch(/\{\{|192\.168/);
    expect(j.name).toBe("4STAR Yayın · Kış Ligi");
    // sahne öğeleri yeni kaynak kimliklerini gösterir
    const ids = new Set(j.sources.map((s) => s.uuid));
    for (const sc of j.sources.filter((s) => s.id === "scene")) for (const it of sc.settings.items) expect(ids.has(it.source_uuid)).toBe(true);
  });

  test("geçersiz adres reddedilir", () => {
    expect(() => buildCollection({ origin: "javascript:alert(1)", tournamentId: "t", tournamentName: "x", token: "y" })).toThrow();
  });
});
