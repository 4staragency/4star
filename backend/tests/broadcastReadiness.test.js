// 2026-12-21 (B1) — "Yayına hazır mı?" kontrol listesi
jest.mock("../lib/prisma", () => ({
  broadcastMatch: { findUnique: jest.fn() },
  broadcastTheme: { findUnique: jest.fn() },
  broadcastScoreRule: { findUnique: jest.fn() },
  broadcastOverlaySession: { findMany: jest.fn() },
  broadcastOverlayToken: { findMany: jest.fn() },
  broadcastSponsor: { findMany: jest.fn() },
}));
const prisma = require("../lib/prisma");
const { buildReadiness } = require("../lib/broadcastReadiness");

const NOW = Date.parse("2026-12-21T18:00:00Z");
const okLobby = { teamsWithoutPlayers: [], teamsWithoutLogo: [], duplicateSlots: [], duplicateUserAssignment: [] };

function setup({ teams, mapName = "Erangel", theme = {}, rule = { id: "r", templateKey: "PMGC" }, sessions, tokens, sponsors = [{ id: "s" }] } = {}) {
  prisma.broadcastMatch.findUnique.mockResolvedValue({
    id: "m", tournamentId: "t", matchNo: 1, status: "PENDING", mapName,
    teams: teams || [{ id: "a", slotNo: 1, teamNameSnapshot: "A" }, { id: "b", slotNo: 2, teamNameSnapshot: "B" }],
    tournament: { organizationId: "o" },
  });
  prisma.broadcastTheme.findUnique.mockResolvedValue({ logoAssetId: "l", mapImagesJson: JSON.stringify({ ERANGEL: "/uploads/images/e.png" }), startingScreenJson: "{}", ...theme });
  prisma.broadcastScoreRule.findUnique.mockResolvedValue(rule);
  prisma.broadcastOverlaySession.findMany.mockResolvedValue(sessions || [{ scene: "master", lastHeartbeatAt: new Date(NOW - 10000), fps: 60 }]);
  prisma.broadcastOverlayToken.findMany.mockResolvedValue(tokens || [{ expiresAt: null }]);
  prisma.broadcastSponsor.findMany.mockResolvedValue(sponsors);
}
const byKey = (r) => Object.fromEntries(r.checks.map((c) => [c.key, c]));

beforeEach(() => jest.clearAllMocks());

test("her şey tamamsa hazır; harita fotoğrafı büyük/küçük harf farkıyla bulunur", async () => {
  setup();
  const r = await buildReadiness("m", { lobby: okLobby, vision: { active: true, username: "op" }, now: NOW });
  expect(r.ready).toBe(true);
  expect(r.summary.fail).toBe(0);
  expect(r.summary.warn).toBe(0);
  expect(byKey(r)["map-photo"].status).toBe("ok");
});

test("OBS'te bağlı ekran yoksa ya da kalp atışı eskiyse kırmızı", async () => {
  setup({ sessions: [{ scene: "master", lastHeartbeatAt: new Date(NOW - 5 * 60 * 1000), fps: 60 }] });
  const r = await buildReadiness("m", { lobby: okLobby, vision: { active: true }, now: NOW });
  expect(byKey(r)["obs-screens"].status).toBe("fail");
  expect(r.ready).toBe(false);
});

test("30 FPS ekran uyarı verir", async () => {
  setup({ sessions: [{ lastHeartbeatAt: new Date(NOW), fps: 30 }] });
  const r = await buildReadiness("m", { lobby: okLobby, vision: { active: true }, now: NOW });
  expect(byKey(r)["obs-fps"].status).toBe("warn");
});

test("takım/slot/logo eksikleri ve düzeltme sekmeleri", async () => {
  setup({ teams: [{ id: "a", slotNo: 0, teamNameSnapshot: "A" }, { id: "b", slotNo: 2, teamNameSnapshot: "B" }] });
  const lobby = { ...okLobby, teamsWithoutPlayers: [{ teamName: "B" }], teamsWithoutLogo: [{ teamName: "A" }] };
  const r = await buildReadiness("m", { lobby, vision: { active: false }, now: NOW });
  const k = byKey(r);
  expect(k.players.status).toBe("fail");
  expect(k.players.fixTab).toBe("roster");
  expect(k["slots-missing"].status).toBe("warn");
  expect(k["slots-missing"].fixTab).toBe("slots");
  expect(k.logos.status).toBe("warn");
  expect(k.vision.status).toBe("warn");
});

test("takım yoksa, kural ve harita yoksa, link yoksa", async () => {
  setup({ teams: [], mapName: null, rule: null, tokens: [{ expiresAt: new Date(NOW - 1000) }], sponsors: [] });
  const r = await buildReadiness("m", { lobby: { ...okLobby, noTeams: true }, vision: { active: false }, now: NOW });
  const k = byKey(r);
  expect(k.teams.status).toBe("fail");
  expect(k.map.status).toBe("warn");
  expect(k.rule.status).toBe("warn");
  expect(k["obs-link"].status).toBe("fail");
  expect(k.sponsor.status).toBe("info");
  expect(k["map-photo"]).toBeUndefined();
});

test("maç yoksa null; hiçbir şey yazılmaz", async () => {
  prisma.broadcastMatch.findUnique.mockResolvedValue(null);
  expect(await buildReadiness("x", {})).toBeNull();
});
