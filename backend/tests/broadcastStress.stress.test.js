// 2026-12-25 — Yayın motoru dayanıklılık provası (ölçüm; hiçbir şeyi düzeltmez).
// YALNIZ WOS_STRESS=1 iken çalışır (normal `npm test` bunu atlar):
//   $env:WOS_STRESS=1; $env:WOS_STRESS_OUT="<rapor.json>"; npx jest tests/broadcastStress --runInBand
// Ayrı test veritabanı (prisma/test.db) ve ayrı test sunucusu (5057) kullanır; geliştirme
// veritabanına, gerçek kullanıcılara ve çalışan sunuculara dokunmaz.
//
// Senaryolar:
//   S1 Yayın günü — 16 takım × 4 oyuncu, 3 operatör, 10 OBS ekranı, 6 maç (kill dalgaları,
//      sahne değişimi, kadro değişimi, sıra, bitir, kesinleştir). Gecikme, kayıp/tekrar olay,
//      ekranların son durumu ile veritabanının tutarlılığı, istek sınırı (429).
//   S2 Eşzamanlılık — paralel kill, aynı kurbana çift tık, aynı idempotencyKey, aynı sıraya iki
//      takım, çift kesinleştirme, kesinleşmiş maçta paralel düzeltme.
//   S3 Kesinti — ekranın bağlantısı kopup gelirken sahne değişirse; sunucu maç ortasında yeniden başlarsa.
//   S4 Uzun süre — WOS_STRESS_SOAK_MIN dakika (varsayılan 6) sürekli olay, sunucu belleği örneklenir.
const fs = require("fs");
const path = require("path");
const { execSync } = require("child_process");
const axios = require("axios");
const { io: ioClient } = require("socket.io-client");
const prisma = require("../lib/prisma");
const { BASE, authHeader, makeUid } = require("./integrationHelpers");
const { startTestServer, PID_FILE } = require("./testServer");

const RUN = process.env.WOS_STRESS === "1";
const t = RUN ? test : test.skip;
const SOAK_MIN = Number(process.env.WOS_STRESS_SOAK_MIN || 6);
const OUT = process.env.WOS_STRESS_OUT || path.join(__dirname, ".stress-report.json");
const OVERLAYS = 10;
const TEAMS = 16;
const PER_TEAM = 4;

const uid = makeUid("stress");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const report = { startedAt: new Date().toISOString(), scenarios: {} };
const save = () => fs.writeFileSync(OUT, JSON.stringify(report, null, 2));

function stats(arr) {
  if (!arr.length) return { n: 0 };
  const s = [...arr].sort((a, b) => a - b);
  const q = (p) => s[Math.min(s.length - 1, Math.floor(p * s.length))];
  return { n: s.length, avg: Math.round(s.reduce((a, b) => a + b, 0) / s.length), p50: q(0.5), p95: q(0.95), p99: q(0.99), max: s[s.length - 1] };
}

function serverMemMb() {
  try {
    const pid = parseInt(fs.readFileSync(PID_FILE, "utf8"), 10);
    const out = execSync(`powershell -NoProfile -Command "(Get-Process -Id ${pid}).WorkingSet64"`, { encoding: "utf8" });
    return Math.round(Number(out.trim()) / 1024 / 1024);
  } catch { return null; }
}

// HTTP çağrısı: hata fırlatmaz, durum + süre döner
const http = { calls: [], errors: new Map() };
async function call(method, url, body, auth, tag) {
  const t0 = Date.now();
  try {
    const r = await axios({ method, url: `${BASE}/api/broadcast${url}`, data: body, ...auth, validateStatus: () => true, timeout: 30000 });
    const ms = Date.now() - t0;
    http.calls.push({ tag, status: r.status, ms });
    if (r.status >= 500) { const k = `${tag}:${r.status}:${String(r.data?.message || "").slice(0, 160)}`; http.errors.set(k, (http.errors.get(k) || 0) + 1); }
    return { status: r.status, data: r.data, ms };
  } catch (e) {
    const ms = Date.now() - t0;
    http.calls.push({ tag, status: 0, ms, err: e.code || e.message });
    return { status: 0, data: null, ms, err: e.code || e.message };
  }
}
function httpSummary(calls) {
  const by = {};
  for (const c of calls) {
    const b = (by[c.tag] ||= { lat: [], codes: {} });
    b.lat.push(c.ms);
    b.codes[c.status] = (b.codes[c.status] || 0) + 1;
  }
  return Object.fromEntries(Object.entries(by).map(([k, v]) => [k, { ...stats(v.lat), codes: v.codes }]));
}

// OBS ekranını taklit eder: useBroadcastSocket ile aynı davranış (açılışta /state, 10 sn'de bir
// active-match, roster:changed'de /state; yeniden bağlanınca HİÇBİR ŞEY yapmaz — kanca da yapmıyor).
function makeOverlay(i, tournamentId, token) {
  const o = { i, events: [], killSeen: new Map(), lastStandings: new Map(), scene: new Map(), reads: { ok: 0, limited: 0, other: 0 }, connects: 0, disconnects: 0 };
  const read = async (url) => {
    try {
      const r = await axios.get(`${BASE}/api/broadcast${url}`, { validateStatus: () => true, timeout: 15000 });
      if (r.status === 200) o.reads.ok++; else if (r.status === 429) o.reads.limited++; else o.reads.other++;
      return r;
    } catch { o.reads.other++; return null; }
  };
  o.socket = ioClient(`${BASE}/broadcast`, { query: { token, scene: i === 0 ? "master" : `s${i}` }, transports: ["websocket"], reconnectionDelay: 500, reconnectionDelayMax: 3000 });
  // 2026-12-25 — useBroadcastSocket ile aynı: yeniden bağlanınca tam durum çekilir (ilk bağlantıda değil)
  const applyState = (r) => { const m = r?.data?.match; if (m?.liveState?.activeScene) o.scene.set(m.id || o.matchId, { scene: m.liveState.activeScene, at: Date.now(), from: "state" }); };
  o.socket.on("connect", () => {
    o.connects++; o.lastConnectAt = Date.now();
    if (o.connects > 1 && o.matchId) setTimeout(async () => applyState(await read(`/matches/${o.matchId}/state?token=${token}`)), Math.random() * 800);
  });
  o.socket.on("disconnect", () => { o.disconnects++; o.lastDisconnectAt = Date.now(); });
  o.socket.on("killfeed:add", (p) => {
    const key = `${p.matchId}:${p.victimPlayerId}`;
    o.killSeen.set(key, (o.killSeen.get(key) || 0) + 1);
    o.events.push({ type: "kill", key, at: Date.now() });
  });
  o.socket.on("leaderboard:update", (p) => { if (p.standings) o.lastStandings.set(p.matchId, { at: Date.now(), standings: p.standings }); });
  o.socket.on("scene:change", (p) => o.scene.set(p.matchId, { scene: p.activeScene, at: Date.now() }));
  o.socket.on("match:state", (p) => { if (p.activeScene) o.scene.set(p.matchId, { scene: p.activeScene, at: Date.now() }); });
  o.rosterEvents = 0;
  let rosterTimer = null; // kancayla aynı birleştirme (500-900 ms)
  o.socket.on("roster:changed", () => { o.rosterEvents++; if (!o.matchId) return; clearTimeout(rosterTimer); rosterTimer = setTimeout(() => read(`/matches/${o.matchId}/state?token=${token}`), 500 + Math.random() * 400); });
  o.poll = setInterval(async () => {
    const r = await read(`/tournaments/${tournamentId}/active-match?token=${token}`);
    const mid = r?.data?.matchId;
    if (mid && mid !== o.matchId) { o.matchId = mid; read(`/matches/${mid}/state?token=${token}`); }
  }, 10000);
  o.close = () => { clearInterval(o.poll); o.socket.disconnect(); };
  return o;
}

async function setupTournament(name, operators) {
  const game = await prisma.game.create({ data: { id: uid(), name: uid(), slug: uid() } });
  const tournament = await prisma.tournament.create({ data: { id: uid(), name, slug: uid(), gameId: game.id, startDate: new Date() } });
  const teams = [];
  for (let i = 0; i < TEAMS; i++) teams.push(await prisma.team.create({ data: { id: uid(), name: `Takım ${i + 1} ${uid()}`, slug: uid() } }));
  return { tournament, teams, ops: operators.map((u) => authHeader(u)) };
}

async function buildMatch(env, matchNo) {
  const { tournament, teams, ops } = env;
  const m = await call("post", `/tournaments/${tournament.id}/matches`, { matchNo, totalMatches: 6 }, ops[0], "match_create");
  const matchId = m.data.match.id;
  const mteams = [];
  for (let i = 0; i < teams.length; i++) {
    const r = await call("post", `/matches/${matchId}/teams`, { teamId: teams[i].id, slotNo: i + 1 }, ops[0], "team_add");
    const mt = { id: r.data.matchTeam.id, players: [] };
    for (let k = 0; k < PER_TEAM; k++) {
      const p = await call("post", `/matches/${matchId}/teams/${mt.id}/players`, { nickname: `T${i + 1}_O${k + 1}` }, ops[0], "player_add");
      mt.players.push(p.data.player.id);
    }
    mteams.push(mt);
  }
  return { matchId, mteams };
}

// Bir maçı oynat: kill dalgaları (operatörler paralel), sahne/kadro değişimi, sıra, bitir, kesinleştir.
async function playMatch(env, built, killT0, opts = {}) {
  const { ops } = env;
  const { matchId, mteams } = built;
  const res = { matchId, kills: { sent: 0, ok: 0, fail: {} }, placements: { fail: {} } };
  await call("post", `/matches/${matchId}/start`, { force: true }, ops[0], "start");
  await call("patch", `/matches/${matchId}/live-state`, { activeScene: "live" }, ops[0], "scene");

  const winner = Math.floor(Math.random() * mteams.length);
  const alive = new Map(); // playerId -> teamIdx
  mteams.forEach((mt, ti) => mt.players.forEach((p) => alive.set(p, ti)));
  const victims = [];
  mteams.forEach((mt, ti) => { if (ti !== winner) victims.push(...mt.players.map((p) => ({ p, ti }))); });
  victims.sort(() => Math.random() - 0.5);
  const elimOrder = [];
  const deadCount = new Array(mteams.length).fill(0);
  let wave = 0;
  while (victims.length) {
    const size = Math.min(victims.length, 1 + Math.floor(Math.random() * (opts.maxWave || 4)));
    const batch = victims.splice(0, size);
    await Promise.all(batch.map(async (v, bi) => {
      const killers = [...alive.entries()].filter(([pid, ti]) => ti !== v.ti && pid !== v.p);
      const [kp, kti] = killers[Math.floor(Math.random() * killers.length)];
      alive.delete(v.p);
      res.kills.sent++;
      killT0.set(`${matchId}:${v.p}`, Date.now());
      const r = await call("post", `/matches/${matchId}/events`, { eventType: "KILL", killerTeamId: mteams[kti].id, killerPlayerId: kp, victimTeamId: mteams[v.ti].id, victimPlayerId: v.p }, ops[bi % ops.length], "kill");
      if (r.status === 200) res.kills.ok++; else res.kills.fail[r.status] = (res.kills.fail[r.status] || 0) + 1;
      deadCount[v.ti]++;
      if (deadCount[v.ti] === PER_TEAM) elimOrder.push(v.ti);
    }));
    wave++;
    if (wave % 6 === 0) await call("patch", `/matches/${matchId}/live-state`, { activeScene: wave % 12 === 0 ? "live" : "leaderboard" }, ops[2 % ops.length], "scene");
    if (wave === 5) await call("patch", `/matches/${matchId}/teams/${mteams[0].id}`, { name: `Takım 1 (${Date.now() % 1000})` }, ops[1 % ops.length], "roster_edit");
    await sleep(opts.waveGapMs ?? 400);
  }
  await call("patch", `/matches/${matchId}/live-state`, { activeScene: "live" }, ops[0], "scene");
  // sıra: son elenen 2., ..., ilk elenen 16.; kazanan 1.
  const order = [winner, ...elimOrder.slice().reverse()];
  for (let i = 0; i < order.length; i++) {
    const r = await call("post", `/matches/${matchId}/events`, { eventType: "PLACEMENT", teamId: mteams[order[i]].id, placement: i + 1 }, ops[0], "placement");
    if (r.status !== 200) res.placements.fail[`${r.status}:${r.data?.code || r.data?.message || ""}`.slice(0, 120)] = 1;
  }
  await sleep(300);
  const end = await call("post", `/matches/${matchId}/end`, {}, ops[0], "end");
  res.endStatus = end.status;
  await sleep(500); // son yayınların ulaşması için
  res.dbTeams = await prisma.broadcastMatchTeam.findMany({ where: { broadcastMatchId: matchId }, select: { id: true, kills: true, totalPoints: true, placement: true } });
  res.dbKillSum = res.dbTeams.reduce((s, x) => s + x.kills, 0);
  if (!opts.skipFinalize) {
    const f = await call("post", `/matches/${matchId}/finalize`, { autoDirector: false }, ops[0], "finalize");
    res.finalize = { status: f.status, code: f.data?.code || null, msg: f.status === 200 ? null : f.data?.message };
  }
  return res;
}

function checkOverlays(overlays, matchRes, killT0) {
  const out = { killLatency: [], missingKills: 0, duplicateKills: 0, staleStandings: 0, staleDetail: [] };
  for (const o of overlays) {
    for (const [key, t0] of killT0) {
      if (!key.startsWith(matchRes.matchId)) continue;
      const n = o.killSeen.get(key) || 0;
      if (n === 0) out.missingKills++;
      if (n > 1) out.duplicateKills += n - 1;
      const ev = o.events.find((e) => e.type === "kill" && e.key === key);
      if (ev) out.killLatency.push(ev.at - t0);
    }
    const last = o.lastStandings.get(matchRes.matchId);
    const db = new Map(matchRes.dbTeams.map((x) => [x.id, x]));
    const bad = last ? last.standings.filter((s) => { const d = db.get(s.id); return !d || d.kills !== s.kills || d.totalPoints !== s.totalPoints; }) : ["yok"];
    if (bad.length) { out.staleStandings++; if (out.staleDetail.length < 3) out.staleDetail.push({ overlay: o.i, wrongTeams: bad.length }); }
  }
  out.killLatency = stats(out.killLatency);
  return out;
}

t("Yayın motoru dayanıklılık provası", async () => {
  const operators = [];
  for (let i = 0; i < 3; i++) operators.push(await prisma.user.create({ data: { id: uid(), username: `stressop${i}_${Date.now() % 100000}`, email: `${uid()}@stress.test.local`, password: "x", role: "SUPER_ADMIN" } }));

  // ── S1 Yayın günü ─────────────────────────────────────────────────────
  {
    http.calls = [];
    const env = await setupTournament("PROVA Yayın Günü", operators);
    const tok = await call("post", `/tournaments/${env.tournament.id}/overlay-token`, { label: "stress", maxDevices: 2 }, env.ops[0], "token");
    const overlays = Array.from({ length: OVERLAYS }, (_, i) => makeOverlay(i, env.tournament.id, tok.data.token));
    await sleep(1500);
    const connectedAtStart = overlays.filter((o) => o.socket.connected).length;
    const killT0 = new Map();
    const memBefore = serverMemMb();
    const t0 = Date.now();
    const matches = [];
    for (let n = 1; n <= 6; n++) {
      const built = await buildMatch(env, n);
      overlays.forEach((o) => { o.matchId = built.matchId; });
      const r = await playMatch(env, built, killT0);
      r.overlays = checkOverlays(overlays, r, killT0);
      delete r.dbTeams;
      matches.push(r);
    }
    // genel sıralama tutarlılığı: site takım toplamı = kesinleşmiş maçların toplamı
    const ranking = await call("get", `/tournaments/${env.tournament.id}/ranking?token=${tok.data.token}`, null, {}, "ranking");
    const siteTeams = await prisma.team.findMany({ where: { id: { in: env.teams.map((x) => x.id) } }, select: { id: true, totalPoints: true, totalKills: true } });
    const finals = await prisma.broadcastMatchTeam.findMany({ where: { broadcastMatch: { tournamentId: env.tournament.id, status: "FINALIZED" } }, select: { teamId: true, totalPoints: true, kills: true } });
    const sum = new Map();
    for (const f of finals) { const s = sum.get(f.teamId) || { p: 0, k: 0 }; s.p += f.totalPoints; s.k += f.kills; sum.set(f.teamId, s); }
    const totalsMismatch = siteTeams.filter((x) => { const s = sum.get(x.id) || { p: 0, k: 0 }; return s.p !== x.totalPoints || s.k !== x.totalKills; }).length;
    report.scenarios.S1 = {
      durationSec: Math.round((Date.now() - t0) / 1000),
      overlaysConnectedAtStart: `${connectedAtStart}/${OVERLAYS}`,
      memMb: { before: memBefore, after: serverMemMb() },
      matches,
      rankingStatus: ranking.status,
      siteTotalsMismatchTeams: totalsMismatch,
      overlayReads: overlays.reduce((a, o) => ({ ok: a.ok + o.reads.ok, limited: a.limited + o.reads.limited, other: a.other + o.reads.other }), { ok: 0, limited: 0, other: 0 }),
      overlayDisconnects: overlays.reduce((a, o) => a + o.disconnects, 0),
      rosterChangedEventsPerOverlay: overlays[0].rosterEvents,
      http: httpSummary(http.calls),
      serverErrors: Object.fromEntries(http.errors),
    };
    overlays.forEach((o) => o.close());
    save();
  }

  // ── S2 Eşzamanlılık ───────────────────────────────────────────────────
  {
    http.calls = [];
    const env = await setupTournament("PROVA Eşzamanlılık", operators);
    const { ops } = env;
    const S2 = {};
    const built = await buildMatch(env, 1);
    const { matchId, mteams } = built;
    await call("post", `/matches/${matchId}/start`, { force: true }, ops[0], "start");

    // a) 30 farklı kill tamamen paralel
    const victims = mteams.slice(1, 9).flatMap((mt) => mt.players).slice(0, 30);
    const before = (await prisma.broadcastMatchTeam.findUnique({ where: { id: mteams[0].id } })).kills;
    const ra = await Promise.all(victims.map((v, i) => call("post", `/matches/${matchId}/events`, { eventType: "KILL", killerTeamId: mteams[0].id, killerPlayerId: mteams[0].players[i % 4], victimPlayerId: v }, ops[i % 3], "kill_parallel")));
    const after = (await prisma.broadcastMatchTeam.findUnique({ where: { id: mteams[0].id } })).kills;
    S2.parallel30 = { ok: ra.filter((r) => r.status === 200).length, codes: [...new Set(ra.map((r) => r.status))], killsAdded: after - before, expected: 30, maxMs: Math.max(...ra.map((r) => r.ms)) };

    // a2) eşik: aynı anda N kill (ayrı maç, her adımda farklı kurbanlar)
    {
      const sw = await buildMatch(env, 2);
      await call("post", `/matches/${sw.matchId}/start`, { force: true }, ops[0], "start");
      const pool = sw.mteams.slice(1).flatMap((mt) => mt.players);
      S2.concurrencySweep = [];
      for (const N of [2, 3, 5, 8, 12, 20]) {
        const vs = pool.splice(0, N);
        const b = (await prisma.broadcastMatchTeam.findUnique({ where: { id: sw.mteams[0].id } })).kills;
        const rr = await Promise.all(vs.map((v, i) => call("post", `/matches/${sw.matchId}/events`, { eventType: "KILL", killerTeamId: sw.mteams[0].id, victimPlayerId: v }, ops[i % 3], `kill_N${N}`)));
        const a = (await prisma.broadcastMatchTeam.findUnique({ where: { id: sw.mteams[0].id } })).kills;
        S2.concurrencySweep.push({ N, ok: rr.filter((r) => r.status === 200).length, counted: a - b, maxMs: Math.max(...rr.map((r) => r.ms)) });
        await sleep(2000);
      }
    }

    // b) aynı kurbana çift tık (anahtarsız) — iki operatör aynı anda aynı ölümü girer
    const victim = mteams[10].players[0];
    const k0 = (await prisma.broadcastMatchTeam.findUnique({ where: { id: mteams[1].id } })).kills;
    const rb = await Promise.all([0, 1].map((i) => call("post", `/matches/${matchId}/events`, { eventType: "KILL", killerTeamId: mteams[1].id, killerPlayerId: mteams[1].players[0], victimTeamId: mteams[10].id, victimPlayerId: victim }, ops[i], "kill_double")));
    const k1 = (await prisma.broadcastMatchTeam.findUnique({ where: { id: mteams[1].id } })).kills;
    S2.sameVictimTwice = { codes: rb.map((r) => r.status), killsAdded: k1 - k0, expected: 1 };
    // b2) zaten ölü oyuncuya sonradan tekrar kill
    const rb2 = await call("post", `/matches/${matchId}/events`, { eventType: "KILL", killerTeamId: mteams[1].id, victimTeamId: mteams[10].id, victimPlayerId: victim }, ops[2], "kill_dead");
    const k2 = (await prisma.broadcastMatchTeam.findUnique({ where: { id: mteams[1].id } })).kills;
    S2.killAlreadyDead = { status: rb2.status, killsAdded: k2 - k1, expected: 0 };

    // c) aynı idempotencyKey ile iki paralel istek
    const key = uid();
    const k3 = (await prisma.broadcastMatchTeam.findUnique({ where: { id: mteams[2].id } })).kills;
    const rc = await Promise.all([0, 1].map((i) => call("post", `/matches/${matchId}/events`, { eventType: "KILL", killerTeamId: mteams[2].id, victimTeamId: mteams[11].id, victimPlayerId: mteams[11].players[0], idempotencyKey: key }, ops[i], "kill_idem")));
    const k4 = (await prisma.broadcastMatchTeam.findUnique({ where: { id: mteams[2].id } })).kills;
    S2.sameIdempotencyKey = { codes: rc.map((r) => r.status), killsAdded: k4 - k3, expected: 1 };

    // d) iki operatör iki farklı takıma aynı anda aynı sırayı verir
    const rd = await Promise.all([3, 4].map((ti, i) => call("post", `/matches/${matchId}/events`, { eventType: "PLACEMENT", teamId: mteams[ti].id, placement: 5 }, ops[i], "placement_same")));
    const placed5 = await prisma.broadcastMatchTeam.count({ where: { broadcastMatchId: matchId, placement: 5 } });
    S2.samePlacementTwoTeams = { codes: rd.map((r) => r.status), teamsWithPlacement5: placed5, note: "2 ise ikisi de kabul edildi (kesinleştirmede yakalanır)" };

    // e) çift kesinleştirme: tüm sıraları düzgün ver, bitir, iki finalize paralel
    for (let i = 0; i < mteams.length; i++) await call("post", `/matches/${matchId}/events`, { eventType: "PLACEMENT", teamId: mteams[i].id, placement: i + 1 }, ops[0], "placement");
    await call("post", `/matches/${matchId}/end`, {}, ops[0], "end");
    const site0 = await prisma.team.findMany({ where: { id: { in: env.teams.map((x) => x.id) } }, select: { id: true, totalPoints: true, totalKills: true } });
    const re = await Promise.all([0, 1].map((i) => call("post", `/matches/${matchId}/finalize`, { force: true, autoDirector: false }, ops[i], "finalize_double")));
    const site1 = await prisma.team.findMany({ where: { id: { in: env.teams.map((x) => x.id) } }, select: { id: true, totalPoints: true, totalKills: true } });
    const mt = await prisma.broadcastMatchTeam.findMany({ where: { broadcastMatchId: matchId }, select: { teamId: true, totalPoints: true, kills: true } });
    const exp = new Map(mt.map((x) => [x.teamId, x]));
    const wrong = site1.filter((s) => { const b = site0.find((x) => x.id === s.id); const e = exp.get(s.id); return (s.totalPoints - b.totalPoints) !== e.totalPoints || (s.totalKills - b.totalKills) !== e.kills; }).length;
    S2.doubleFinalize = { codes: re.map((r) => r.status), siteTeamsWrong: wrong };

    // f) kesinleşmiş maçta iki operatör aynı anda +1 kill düzeltmesi
    const s0 = (await prisma.team.findUnique({ where: { id: env.teams[5].id } })).totalKills;
    const rf = await Promise.all([0, 1].map((i) => call("post", `/matches/${matchId}/events`, { eventType: "MANUAL_ADJUSTMENT", teamId: mteams[5].id, killsDelta: 1, reason: `stres düzeltme ${i}` }, ops[i], "adjust_finalized")));
    const s1 = (await prisma.team.findUnique({ where: { id: env.teams[5].id } })).totalKills;
    const m1 = (await prisma.broadcastMatchTeam.findUnique({ where: { id: mteams[5].id } })).kills;
    S2.parallelAdjustFinalized = { codes: rf.map((r) => r.status), siteKillsAdded: s1 - s0, expected: 2, matchTeamKillsNow: m1 };
    S2.http = httpSummary(http.calls);
    S2.serverErrors = Object.fromEntries(http.errors);
    http.errors = new Map();
    report.scenarios.S2 = S2;
    save();
  }

  // ── S3 Kesinti ────────────────────────────────────────────────────────
  {
    http.calls = [];
    const env = await setupTournament("PROVA Kesinti", operators);
    const { ops } = env;
    const S3 = {};
    const tok = await call("post", `/tournaments/${env.tournament.id}/overlay-token`, { label: "stress-kesinti" }, ops[0], "token");
    const built = await buildMatch(env, 1);
    const { matchId, mteams } = built;
    await call("post", `/matches/${matchId}/start`, { force: true }, ops[0], "start");
    await call("patch", `/matches/${matchId}/live-state`, { activeScene: "live" }, ops[0], "scene");
    const ovs = [0, 1, 2].map((i) => makeOverlay(i, env.tournament.id, tok.data.token));
    ovs.forEach((o) => { o.matchId = matchId; });
    await sleep(1500);

    // a) ekranın bağlantısı 3 sn kopar; o sırada sahne değişir
    ovs[0].socket.disconnect();
    await call("patch", `/matches/${matchId}/live-state`, { activeScene: "leaderboard" }, ops[0], "scene");
    await sleep(3000);
    ovs[0].socket.connect();
    await sleep(3000);
    S3.clientDrop = {
      droppedOverlaySees: ovs[0].scene.get(matchId)?.scene || "live (değişmedi)",
      otherOverlaySees: ovs[1].scene.get(matchId)?.scene || null,
      expected: "leaderboard",
    };

    // b) sunucu maç ortasında yeniden başlar
    await call("post", `/matches/${matchId}/events`, { eventType: "KILL", killerTeamId: mteams[0].id, victimTeamId: mteams[1].id, victimPlayerId: mteams[1].players[0] }, ops[0], "kill");
    const pid = parseInt(fs.readFileSync(PID_FILE, "utf8"), 10);
    try { fs.copyFileSync(path.join(__dirname, ".test-server.log"), OUT.replace(/\.json$/, "") + "-sunucu-log-1.txt"); } catch { /* yoksa önemsiz */ }
    const downAt = Date.now();
    execSync(`taskkill /pid ${pid} /t /f`, { stdio: "ignore" });
    await sleep(1000);
    await startTestServer();
    const upAt = Date.now();
    let allBack = null;
    for (let i = 0; i < 40; i++) { if (ovs.every((o) => o.socket.connected && o.lastConnectAt > downAt)) { allBack = Date.now(); break; } await sleep(250); }
    const matchAfter = await prisma.broadcastMatch.findUnique({ where: { id: matchId }, select: { status: true } });
    const live = await prisma.broadcastLiveMatchState.findUnique({ where: { broadcastMatchId: matchId } }).catch(() => null);
    const kAfter = await call("post", `/matches/${matchId}/events`, { eventType: "KILL", killerTeamId: mteams[0].id, victimTeamId: mteams[1].id, victimPlayerId: mteams[1].players[1] }, ops[0], "kill_after_restart");
    await sleep(800);
    const sawAfter = ovs.filter((o) => (o.killSeen.get(`${matchId}:${mteams[1].players[1]}`) || 0) > 0).length;
    const st = await axios.get(`${BASE}/api/broadcast/matches/${matchId}/state?token=${tok.data.token}`, { validateStatus: () => true });
    S3.serverRestart = {
      serverBootSec: +((upAt - downAt) / 1000).toFixed(1),
      overlaysReconnectedSecAfterBoot: allBack ? +((allBack - upAt) / 1000).toFixed(1) : "yeniden bağlanmadı (10 sn)",
      matchStatusAfter: matchAfter?.status,
      activeSceneAfter: live?.activeScene ?? null,
      killAfterRestartStatus: kAfter.status,
      overlaysReceivedKillAfterRestart: `${sawAfter}/${ovs.length}`,
      stateEndpointAfterRestart: st.status,
    };
    ovs.forEach((o) => o.close());
    S3.http = httpSummary(http.calls);
    report.scenarios.S3 = S3;
    save();
  }

  // ── S4 Uzun süre (bellek) ─────────────────────────────────────────────
  {
    http.calls = [];
    const env = await setupTournament("PROVA Uzun Süre", operators);
    const tok = await call("post", `/tournaments/${env.tournament.id}/overlay-token`, { label: "stress-soak" }, env.ops[0], "token");
    const overlays = Array.from({ length: OVERLAYS }, (_, i) => makeOverlay(i, env.tournament.id, tok.data.token));
    const samples = [{ sec: 0, mb: serverMemMb() }];
    const t0 = Date.now();
    const sampler = setInterval(() => samples.push({ sec: Math.round((Date.now() - t0) / 1000), mb: serverMemMb() }), 20000);
    let n = 0;
    const killT0 = new Map();
    const results = [];
    while (Date.now() - t0 < SOAK_MIN * 60000) {
      n++;
      const built = await buildMatch(env, n);
      overlays.forEach((o) => { o.matchId = built.matchId; });
      const r = await playMatch(env, built, killT0, { waveGapMs: 250 });
      const chk = checkOverlays(overlays, r, killT0);
      results.push({ n, killsOk: r.kills.ok, dbKillSum: r.dbKillSum, finalize: r.finalize?.status, missing: chk.missingKills, dup: chk.duplicateKills, stale: chk.staleStandings, p95: chk.killLatency.p95 });
    }
    clearInterval(sampler);
    samples.push({ sec: Math.round((Date.now() - t0) / 1000), mb: serverMemMb() });
    overlays.forEach((o) => o.close());
    const valid = samples.filter((s) => s.mb);
    const slope = valid.length > 2 ? +(((valid[valid.length - 1].mb - valid[1].mb) / ((valid[valid.length - 1].sec - valid[1].sec) / 60)) || 0).toFixed(2) : null;
    report.scenarios.S4 = { minutes: SOAK_MIN, matchesPlayed: n, memSamples: samples, memSlopeMbPerMin: slope, perMatch: results, http: httpSummary(http.calls), serverErrors: Object.fromEntries(http.errors) };
    save();
  }

  report.finishedAt = new Date().toISOString();
  save();
}, (SOAK_MIN + 15) * 60 * 1000);
