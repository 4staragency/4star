// Aşama 10 — 16 takım ölçeğinde performans/yük testi. PDF'in kendi
// checklist'i bunu eksik olarak işaretlemişti (docs/qa-checklist.md).
// Gerçek sunucuya karşı: 16 takım bir maça eklenir, ardından kısa sürede
// çok sayıda kill event'i art arda gönderilir (gerçek bir Grand Finals
// maçının son çemberindeki yoğun kill akışını simüle eder). Test, sistemin
// çökmediğini VE makul bir gecikme sınırının altında kaldığını doğrular —
// üretim SLA'sı değil, regresyon yakalayan cömert bir üst sınır.
const axios = require("axios");
const prisma = require("../lib/prisma");
const { BASE, authHeader, makeUid, makeRecorder, assertAllPassed } = require("./integrationHelpers");

const uid = makeUid("bperf");
const TEAM_COUNT = 16;
const KILL_EVENT_COUNT = 60;
// Cömert üst sınırlar — CI/geliştirme makinesi yavaş olabilir, amaç
// "sistem tıkanmadı mı" yakalamak, mikro-saniye optimizasyonu değil.
const MAX_AVG_LATENCY_MS = 800;
const MAX_TOTAL_MS = 30000;

test("4WOS yayın Performans — 16 takım, 60 art arda kill event'i makul sürede işlenir", async () => {
  const { results, ok } = makeRecorder();

  const game = await prisma.game.create({ data: { id: uid(), name: uid(), slug: uid() } });
  const tournament = await prisma.tournament.create({
    data: { id: uid(), name: "Perf Test Turnuva", slug: uid(), gameId: game.id, startDate: new Date() },
  });
  const admin = await prisma.user.create({
    data: { id: uid(), username: uid(), email: `${uid()}@test.local`, password: "x", role: "SUPER_ADMIN" },
  });
  const auth = authHeader(admin);

  const matchRes = await axios.post(`${BASE}/api/broadcast/tournaments/${tournament.id}/matches`, { matchNo: 1, totalMatches: 12 }, auth);
  const matchId = matchRes.data.match.id;

  const matchTeamIds = [];
  for (let i = 0; i < TEAM_COUNT; i++) {
    const team = await prisma.team.create({ data: { id: uid(), name: uid(), slug: uid() } });
    const r = await axios.post(`${BASE}/api/broadcast/matches/${matchId}/teams`, { teamId: team.id, slotNo: i + 1 }, auth);
    matchTeamIds.push(r.data.matchTeam.id);
  }
  ok(`${TEAM_COUNT} takım eklendi`, matchTeamIds.length === TEAM_COUNT, `${matchTeamIds.length}`);

  await axios.post(`${BASE}/api/broadcast/matches/${matchId}/start`, { force: true }, auth);

  const latencies = [];
  const overallStart = Date.now();
  for (let i = 0; i < KILL_EVENT_COUNT; i++) {
    const killerTeamId = matchTeamIds[i % TEAM_COUNT];
    const victimTeamId = matchTeamIds[(i + 1) % TEAM_COUNT];
    const t0 = Date.now();
    // eslint-disable-next-line no-await-in-loop
    const r = await axios.post(`${BASE}/api/broadcast/matches/${matchId}/events`,
      { eventType: "KILL", killerTeamId, victimTeamId }, auth);
    latencies.push(Date.now() - t0);
    if (!r.data.success) throw new Error(`kill event ${i} başarısız: ${JSON.stringify(r.data)}`);
  }
  const totalMs = Date.now() - overallStart;
  const avgLatency = latencies.reduce((s, n) => s + n, 0) / latencies.length;
  const maxLatency = Math.max(...latencies);

  ok(`${KILL_EVENT_COUNT} kill event'i işlendi`, latencies.length === KILL_EVENT_COUNT, `${latencies.length}`);
  ok(`ortalama gecikme < ${MAX_AVG_LATENCY_MS}ms (gerçek: ${avgLatency.toFixed(1)}ms)`, avgLatency < MAX_AVG_LATENCY_MS, `avg=${avgLatency.toFixed(1)}ms max=${maxLatency}ms`);
  ok(`toplam süre < ${MAX_TOTAL_MS}ms (gerçek: ${totalMs}ms)`, totalMs < MAX_TOTAL_MS, `${totalMs}ms`);

  // Son leaderboard'un tutarlı olduğunu doğrula — yoğun ardışık yazımda
  // race condition'la puan kaybı/çift sayım olmamalı.
  const leaderboardRes = await axios.get(`${BASE}/api/broadcast/matches/${matchId}/leaderboard`, auth);
  const totalKillsInBoard = leaderboardRes.data.standings.reduce((s, t) => s + t.kills, 0);
  ok("leaderboard toplam kill sayısı event sayısıyla eşleşiyor (kayıp/çift sayım yok)", totalKillsInBoard === KILL_EVENT_COUNT, `${totalKillsInBoard} !== ${KILL_EVENT_COUNT}`);

  assertAllPassed(results);
}, 60000);
