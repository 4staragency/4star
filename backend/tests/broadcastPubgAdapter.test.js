// 4WOS yayın motoru — Faz 1 (PUBG Adapter mimarisi, yayın motoru şartnamesi).
// broadcastScoreEngine.test.js ile AYNI desen: doğrudan prisma + lib
// fonksiyonları, HTTP sunucusu gerektirmez.
const prisma = require("../lib/prisma");
const adapterManager = require("../lib/pubgAdapters/adapterManager");
const MockAdapter = require("../lib/pubgAdapters/mockAdapter");
const ReplayFileAdapter = require("../lib/pubgAdapters/replayFileAdapter");
const OfficialPcobAdapter = require("../lib/pubgAdapters/officialPcobAdapter");

const uid = (prefix) => `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2)}`;

async function makeTournament() {
  const gameId = uid("game");
  await prisma.game.create({ data: { id: gameId, name: gameId, slug: gameId } });
  const tId = uid("tournament");
  await prisma.tournament.create({ data: { id: tId, name: tId, slug: tId, gameId, startDate: new Date() } });
  return tId;
}

async function makeMatchWithTeams(tournamentId, teamsInput, { matchNo = 1, status = "PENDING" } = {}) {
  const match = await prisma.broadcastMatch.create({ data: { id: uid("bmatch"), tournamentId, matchNo, status } });
  const teams = [];
  for (const t of teamsInput) {
    const team = await prisma.team.create({ data: { id: uid("team"), name: t.name, slug: uid("slug") } });
    const matchTeam = await prisma.broadcastMatchTeam.create({
      data: { broadcastMatchId: match.id, teamId: team.id, teamNameSnapshot: t.name },
    });
    const players = [];
    for (let i = 0; i < (t.playerCount ?? 1); i++) {
      players.push(
        await prisma.broadcastMatchPlayer.create({
          data: { broadcastMatchId: match.id, broadcastMatchTeamId: matchTeam.id, nickname: uid("p") },
        })
      );
    }
    teams.push({ team, matchTeam, players });
  }
  return { match, teams };
}

afterAll(async () => {
  await prisma.$disconnect();
});

describe("pubgAdapters — ingestNormalizedEvent (idempotency + BroadcastRawEvent)", () => {
  test("KILL olayı skor motoruna yansır ve ham event log'a değiştirilemez şekilde yazılır", async () => {
    const tId = await makeTournament();
    const { match, teams } = await makeMatchWithTeams(tId, [{ name: uid("t") }, { name: uid("t") }]);
    const sourceEventId = uid("evt");

    await adapterManager.ingestNormalizedEvent(match.id, "MOCK", {
      eventType: "KILL",
      payload: { killerTeamId: teams[0].matchTeam.id, killerPlayerId: teams[0].players[0].id, victimTeamId: teams[1].matchTeam.id, victimPlayerId: teams[1].players[0].id },
      sourceEventId,
    });

    const updatedTeam = await prisma.broadcastMatchTeam.findUnique({ where: { id: teams[0].matchTeam.id } });
    expect(updatedTeam.kills).toBe(1);

    const rawEvents = await prisma.broadcastRawEvent.findMany({ where: { broadcastMatchId: match.id } });
    expect(rawEvents).toHaveLength(1);
    expect(rawEvents[0].processed).toBe(true);
    expect(rawEvents[0].eventType).toBe("KILL");
  });

  test("Aynı sourceEventId ikinci kez gelirse (duplicate paket) ikinci kez UYGULANMAZ", async () => {
    const tId = await makeTournament();
    const { match, teams } = await makeMatchWithTeams(tId, [{ name: uid("t") }, { name: uid("t") }]);
    const sourceEventId = uid("evt");
    const evt = {
      eventType: "KILL",
      payload: { killerTeamId: teams[0].matchTeam.id, killerPlayerId: teams[0].players[0].id, victimTeamId: teams[1].matchTeam.id, victimPlayerId: teams[1].players[0].id },
      sourceEventId,
    };

    const first = await adapterManager.ingestNormalizedEvent(match.id, "MOCK", evt);
    const second = await adapterManager.ingestNormalizedEvent(match.id, "MOCK", evt);

    expect(first.duplicate).toBe(false);
    expect(second.duplicate).toBe(true);

    const updatedTeam = await prisma.broadcastMatchTeam.findUnique({ where: { id: teams[0].matchTeam.id } });
    expect(updatedTeam.kills).toBe(1); // 2 değil — ikinci paket işlenmedi

    const rawEvents = await prisma.broadcastRawEvent.findMany({ where: { broadcastMatchId: match.id } });
    expect(rawEvents).toHaveLength(1); // ikinci satır oluşturulmadı
  });

  test("PLACEMENT olayı takımı yerleştirir ve totalPoints'i günceller", async () => {
    const tId = await makeTournament();
    const { match, teams } = await makeMatchWithTeams(tId, [{ name: uid("t") }]);

    await adapterManager.ingestNormalizedEvent(match.id, "MOCK", {
      eventType: "PLACEMENT",
      payload: { teamId: teams[0].matchTeam.id, placement: 1 },
      sourceEventId: uid("evt"),
    });

    const updatedTeam = await prisma.broadcastMatchTeam.findUnique({ where: { id: teams[0].matchTeam.id } });
    expect(updatedTeam.placement).toBe(1);
    expect(updatedTeam.totalPoints).toBe(10); // varsayılan 1. yer puanı
  });

  test("CIRCLE_CHANGED olayı BroadcastCircle satırı oluşturur ve alanları 0-1 aralığına kırpar", async () => {
    const tId = await makeTournament();
    const { match } = await makeMatchWithTeams(tId, [{ name: uid("t") }]);

    await adapterManager.ingestNormalizedEvent(match.id, "MOCK", {
      eventType: "CIRCLE_CHANGED",
      payload: { stageNumber: 2, centerX: 1.5, centerY: -0.2, radius: 0.4 },
      sourceEventId: uid("evt"),
    });

    const circle = await prisma.broadcastCircle.findFirst({ where: { broadcastMatchId: match.id } });
    expect(circle).toBeTruthy();
    expect(circle.centerX).toBe(1); // 1.5 -> 1'e kırpıldı
    expect(circle.centerY).toBe(0); // -0.2 -> 0'a kırpıldı
  });

  test("Bilinmeyen/bilgi amaçlı olay tipleri (MATCH_STARTED vb.) hata vermeden ham log'a işlenir", async () => {
    const tId = await makeTournament();
    const { match } = await makeMatchWithTeams(tId, [{ name: uid("t") }]);

    const result = await adapterManager.ingestNormalizedEvent(match.id, "MOCK", {
      eventType: "MATCH_STARTED",
      payload: {},
      sourceEventId: uid("evt"),
    });
    expect(result.duplicate).toBe(false);

    const raw = await prisma.broadcastRawEvent.findFirst({ where: { broadcastMatchId: match.id } });
    expect(raw.processed).toBe(true);
    expect(raw.processingError).toBeNull();
  });
});

describe("MockAdapter — tick() ile gerçek maç kadrosu üzerinde simülasyon", () => {
  test("2 takım 1'er oyuncuyla: tek tick sonunda kaybeden elenir ve PLACEMENT üretilir", async () => {
    const tId = await makeTournament();
    const { match, teams } = await makeMatchWithTeams(tId, [{ name: uid("t"), playerCount: 1 }, { name: uid("t"), playerCount: 1 }]);

    const adapter = new MockAdapter({ broadcastMatchId: match.id });
    const received = [];
    let pending = [];
    adapter.on("event", (evt) => {
      received.push(evt);
      // Prod kodunda (adapterManager.connect) bu dinleyici fire-and-forget'tir —
      // testte deterministik olmak için promise'i tutup her tick sonrası
      // Promise.all ile bekliyoruz (sabit setTimeout yerine, yük altında flaky
      // olmasın diye).
      pending.push(adapterManager.ingestNormalizedEvent(match.id, "MOCK", evt));
    });

    await adapter.tick(); // KILL üretir, bir takımı eler → PLACEMENT tetiklenir
    await Promise.all(pending);
    pending = [];
    await adapter.tick(); // tek takım kaldı → MATCH_RESULT_RECEIVED + kazananın PLACEMENT=1'i
    await Promise.all(pending);

    expect(received.map((e) => e.eventType)).toEqual(expect.arrayContaining(["KILL", "PLACEMENT", "MATCH_RESULT_RECEIVED"]));
    expect(adapter.resolved).toBe(true);
    expect(adapter.status).toBe("DISCONNECTED"); // tick kendi kendine disconnect eder

    const placedTeams = await prisma.broadcastMatchTeam.findMany({ where: { broadcastMatchId: match.id }, orderBy: { placement: "asc" } });
    expect(placedTeams.every((t) => t.placement !== null)).toBe(true);
    expect(placedTeams[0].placement).toBe(1);
  });
});

describe("ReplayFileAdapter — başka bir maçın ham event log'unu tekrar oynatır", () => {
  test("kaynak maçtaki raw event'ler hedef maça sourceEventId çakışması olmadan replay edilir", async () => {
    const tId = await makeTournament();
    const { match: sourceMatch } = await makeMatchWithTeams(tId, [{ name: uid("t") }]);
    const { match: targetMatch } = await makeMatchWithTeams(tId, [{ name: uid("t") }]);

    const recorded = await prisma.broadcastRawEvent.create({
      data: {
        broadcastMatchId: sourceMatch.id,
        sourceEventId: uid("evt"),
        adapterType: "MOCK",
        eventType: "MATCH_STARTED",
        payloadJson: "{}",
        processed: true,
      },
    });

    const adapter = new ReplayFileAdapter({ broadcastMatchId: targetMatch.id, config: { sourceMatchId: sourceMatch.id, speed: 100 } });
    const received = [];
    adapter.on("event", (evt) => received.push(evt));

    await adapter.connect();
    if (adapter.timer) clearTimeout(adapter.timer); // gerçek zamanlayıcıyı durdur, deterministik test için elle oynat
    await adapter._playNext();

    expect(received).toHaveLength(1);
    expect(received[0].eventType).toBe("MATCH_STARTED");
    expect(received[0].sourceEventId).toBe(`replay:${recorded.id}`);

    await adapter.disconnect();
  });

  test("sourceMatchId'de hiç ham event yoksa connect() hata fırlatır ve status FAILED olur", async () => {
    const tId = await makeTournament();
    const { match: emptySource } = await makeMatchWithTeams(tId, [{ name: uid("t") }]);
    const { match: target } = await makeMatchWithTeams(tId, [{ name: uid("t") }]);

    const adapter = new ReplayFileAdapter({ broadcastMatchId: target.id, config: { sourceMatchId: emptySource.id } });
    await expect(adapter.connect()).rejects.toThrow();
    expect(adapter.status).toBe("FAILED");
  });
});

describe("OfficialPcobAdapter — gerçek bağlantı bilgisi olmadığı için hep NOT_CONFIGURED", () => {
  test("connect() her zaman reddeder, gerçek bir sunucuya asla bağlanmaz", async () => {
    const adapter = new OfficialPcobAdapter({ broadcastMatchId: "x" });
    await expect(adapter.connect()).rejects.toThrow(/PCOB/);
    expect(adapter.status).toBe("NOT_CONFIGURED");
  });
});

describe("adapterManager — connect/disconnect yaşam döngüsü (MANUAL)", () => {
  test("MANUAL adapter bağlanınca BroadcastDataSource satırı MANUAL_MODE olur, kesilince DISCONNECTED", async () => {
    const tId = await makeTournament();
    const { match } = await makeMatchWithTeams(tId, [{ name: uid("t") }]);

    const result = await adapterManager.connect(match.id, { adapterType: "MANUAL", tournamentId: tId });
    expect(result.status).toBe("MANUAL_MODE");

    const row = await adapterManager.getStatus(match.id);
    expect(row.connectionStatus).toBe("MANUAL_MODE");
    expect(row.adapterType).toBe("MANUAL");

    await adapterManager.disconnect(match.id);
    const after = await adapterManager.getStatus(match.id);
    expect(after.connectionStatus).toBe("DISCONNECTED");
  });
});
