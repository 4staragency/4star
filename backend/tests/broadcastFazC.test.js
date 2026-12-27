// 4WOS yayın motoru — Faz C (yayın motoru v2 şartnamesi bölüm 37, çoklu operatör
// kilidi + Incident geçmişi + Snapshot/Conflict). broadcastFazB.test.js ile
// AYNI HTTP entegrasyon deseni.
const axios = require("axios");
const prisma = require("../lib/prisma");
const { BASE, authHeader, makeUid, makeRecorder, assertAllPassed } = require("./integrationHelpers");

const uid = makeUid("bfazC");

test("4WOS yayın motoru Faz C — kaynak kilitleri + incident + snapshot", async () => {
  const { results, ok } = makeRecorder();

  const gameId = uid("game");
  await prisma.game.create({ data: { id: gameId, name: gameId, slug: gameId } });
  const tId = uid("tournament");
  await prisma.tournament.create({ data: { id: tId, name: tId, slug: tId, gameId, startDate: new Date() } });
  const actor1 = await prisma.user.create({ data: { id: uid(), username: uid(), email: `${uid()}@test.local`, password: "x", role: "SUPER_ADMIN" } });
  const actor2 = await prisma.user.create({ data: { id: uid(), username: uid(), email: `${uid()}@test.local`, password: "x", role: "SUPER_ADMIN" } });
  const auth1 = authHeader(actor1);
  const auth2 = authHeader(actor2);

  const matchRes = await axios.post(`${BASE}/api/broadcast/tournaments/${tId}/matches`, { matchNo: 1 }, auth1);
  const matchId = matchRes.data.match.id;

  // ── Kaynak kilidi: actor1 SCORE_EDITING alır, actor2 aynısını alamaz ──
  const acq1 = await axios.post(`${BASE}/api/broadcast/locks/SCORE_EDITING/${matchId}`, {}, auth1);
  ok("actor1 SCORE_EDITING kilidini aldı", acq1.data.success === true, JSON.stringify(acq1.data));

  try {
    await axios.post(`${BASE}/api/broadcast/locks/SCORE_EDITING/${matchId}`, {}, auth2);
    ok("actor2 aynı kilidi alamaz (409 bekleniyor)", false, "istek başarılı oldu");
  } catch (e) {
    ok("actor2 aynı kilidi alamaz (409 bekleniyor)", e.response?.status === 409, `status=${e.response?.status}`);
  }

  // ── Kilit tutulurken skor düzenleme (events) actor2 için reddedilir ──
  const team1 = await prisma.team.create({ data: { id: uid("team"), name: uid("t1"), slug: uid("slug") } });
  const teamRes = await axios.post(`${BASE}/api/broadcast/matches/${matchId}/teams`, { teamId: team1.id, slotNo: 1 }, auth1);
  try {
    await axios.post(`${BASE}/api/broadcast/matches/${matchId}/events`, {
      eventType: "MANUAL_ADJUSTMENT", teamId: teamRes.data.matchTeam.id, killsDelta: 1, reason: "test",
    }, auth2);
    ok("Kilit tutulurken başkası skor düzenleyemez (409 bekleniyor)", false, "istek başarılı oldu");
  } catch (e) {
    ok("Kilit tutulurken başkası skor düzenleyemez (409 bekleniyor)", e.response?.status === 409, `status=${e.response?.status}`);
  }

  // ── actor1 bırakır, actor2 artık alabilir ──
  await axios.delete(`${BASE}/api/broadcast/locks/SCORE_EDITING/${matchId}`, auth1);
  const acq2 = await axios.post(`${BASE}/api/broadcast/locks/SCORE_EDITING/${matchId}`, {}, auth2);
  ok("actor1 bıraktıktan sonra actor2 alabildi", acq2.data.success === true, JSON.stringify(acq2.data));

  // ── Zorla devralma: actor1, actor2'nin kilidini zorla alır ──
  const force1 = await axios.post(`${BASE}/api/broadcast/locks/SCORE_EDITING/${matchId}/force`, {}, auth1);
  ok("actor1 zorla devraldı", force1.data.acquired === true, JSON.stringify(force1.data));

  // ── Turnuva bazlı kilit (THEME_PUBLISHING) — scopeId turnuva id'si ──
  const themeAcq = await axios.post(`${BASE}/api/broadcast/locks/THEME_PUBLISHING/${tId}`, {}, auth1);
  ok("THEME_PUBLISHING (turnuva bazlı) kilidi alınabildi", themeAcq.data.success === true, JSON.stringify(themeAcq.data));
  try {
    await axios.put(`${BASE}/api/broadcast/tournaments/${tId}/theme`, { primaryColor: "#ff0000" }, auth2);
    ok("Tema kilidi tutulurken başkası yayınlayamaz (409 bekleniyor)", false, "istek başarılı oldu");
  } catch (e) {
    ok("Tema kilidi tutulurken başkası yayınlayamaz (409 bekleniyor)", e.response?.status === 409, `status=${e.response?.status}`);
  }
  await axios.delete(`${BASE}/api/broadcast/locks/THEME_PUBLISHING/${tId}`, auth1);

  // ── Incident geçmişi: start + end sonrası kalıcı kayıt oluşur ──
  await axios.post(`${BASE}/api/broadcast/matches/${matchId}/incident/start`, { reason: "Yayın donması" }, auth1);
  const incidentsAfterStart = await axios.get(`${BASE}/api/broadcast/matches/${matchId}/incidents`, auth1);
  ok("Incident başlatıldıktan sonra listede görünüyor (açık)", incidentsAfterStart.data.incidents.length === 1 && !incidentsAfterStart.data.incidents[0].endedAt, JSON.stringify(incidentsAfterStart.data.incidents));

  // 2026-12-20 — güncelleme yeni kayıt açmaz; süre/tür taşınır; bitince aradan önceki sahneye dönülür
  const A = `${BASE}/api/broadcast/matches/${matchId}`;
  const upd = await axios.post(`${A}/incident/start`, { reason: " Sunucu   bekleniyor ", type: "SERVER_RESTART", minutes: 5 }, auth1);
  const info = JSON.parse(upd.data.liveState.incidentJson);
  ok("Güncelleme aynı kaydı değiştirir", upd.data.incident.id === incidentsAfterStart.data.incidents[0].id && upd.data.incident.incidentType === "SERVER_RESTART" && upd.data.liveState.incidentReason === "Sunucu bekleniyor", JSON.stringify(upd.data));
  const leftMs = new Date(info.endsAt) - Date.now();
  ok("Süre 5 dakika", leftMs > 270000 && leftMs <= 300000, info.endsAt);
  const keep = JSON.parse((await axios.post(`${A}/incident/start`, { reason: "Son kontroller" }, auth1)).data.liveState.incidentJson);
  ok("Sebep değişince süre ve başlangıç korunur", keep.endsAt === info.endsAt && keep.startedAt === info.startedAt && keep.type === "SERVER_RESTART", JSON.stringify(keep));
  for (const bad of [{ reason: "x", minutes: 0 }, { reason: "x", minutes: 2.5 }, { reason: "x", type: "YOK" }, { reason: "a".repeat(121) }, { reason: "  " }]) {
    const st = await axios.post(`${A}/incident/start`, bad, auth1).then((r) => r.status, (e) => e.response?.status);
    ok("Geçersiz ara isteği 400", st === 400, JSON.stringify([st, bad]).slice(0, 120));
  }
  const moved = await axios.patch(`${A}/live-state`, { activeScene: "starting" }, auth1);
  ok("Başka sahneye geçince ara ayrıntısı silinir", moved.data.liveState.incidentJson === null && moved.data.liveState.incidentReason === null, JSON.stringify(moved.data));
  await axios.post(`${A}/incident/end`, { resumeScene: "starting" }, auth1);
  await axios.post(`${A}/incident/start`, { reason: "Yayın donması" }, auth1);
  const ended = await axios.post(`${A}/incident/end`, {}, auth1);
  ok("Aradan önceki sahneye döner", ended.data.liveState.activeScene === "starting" && ended.data.liveState.incidentJson === null, JSON.stringify(ended.data));
  const incidentsAfterEnd = await axios.get(`${BASE}/api/broadcast/matches/${matchId}/incidents`, auth1);
  ok("Incident bitirildikten sonra kapalı görünüyor", incidentsAfterEnd.data.incidents.length === 2 && incidentsAfterEnd.data.incidents.every((i) => i.endedAt), JSON.stringify(incidentsAfterEnd.data.incidents));

  // ── Snapshot: maç başlatınca MATCH_START snapshot'ı oluşur, listelenir ve karşılaştırılabilir ──
  await axios.post(`${BASE}/api/broadcast/matches/${matchId}/start`, { force: true }, auth1);
  const snapshotsRes = await axios.get(`${BASE}/api/broadcast/matches/${matchId}/snapshots`, auth1);
  const startSnapshot = snapshotsRes.data.snapshots.find((s) => s.reason === "MATCH_START");
  ok("MATCH_START snapshot'ı oluştu", !!startSnapshot, JSON.stringify(snapshotsRes.data.snapshots));

  const compareRes = await axios.get(`${BASE}/api/broadcast/matches/${matchId}/snapshots/${startSnapshot.id}/compare`, auth1);
  ok("Snapshot karşılaştırması hem snapshot hem current döner", !!compareRes.data.snapshot?.state && !!compareRes.data.current, JSON.stringify(Object.keys(compareRes.data)));

  // ── PRE_MANUAL_EDIT snapshot: manuel skor düzeltmesi öncesi otomatik alınır ──
  await axios.delete(`${BASE}/api/broadcast/locks/SCORE_EDITING/${matchId}`, auth1);
  await axios.post(`${BASE}/api/broadcast/matches/${matchId}/events`, {
    eventType: "MANUAL_ADJUSTMENT", teamId: teamRes.data.matchTeam.id, killsDelta: 2, reason: "test düzeltme",
  }, auth1);
  const snapshotsAfterEdit = await axios.get(`${BASE}/api/broadcast/matches/${matchId}/snapshots`, auth1);
  ok("PRE_MANUAL_EDIT snapshot'ı oluştu", snapshotsAfterEdit.data.snapshots.some((s) => s.reason === "PRE_MANUAL_EDIT"), JSON.stringify(snapshotsAfterEdit.data.snapshots));

  assertAllPassed(results);
}, 30000);
