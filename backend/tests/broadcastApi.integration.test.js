// 4WOS yayın motoru — uçtan uca HTTP entegrasyon testi. Gerçek sunucuya
// (tests/testServer.js) axios ile istek atar: maç oluştur → takım ekle →
// kill/placement event'i → finalize → Team.totalPoints artışını doğrula →
// overlay token ile (giriş YAPMADAN) canlı state okunabildiğini doğrula →
// yetkisiz kullanıcının reddedildiğini doğrula.
const axios = require("axios");
const prisma = require("../lib/prisma");
const { BASE, authHeader, makeUid, makeRecorder, assertAllPassed } = require("./integrationHelpers");

const uid = makeUid("bcast");

test("4WOS yayın — maç yaşam döngüsü: oluştur → takım/oyuncu → kill/placement → finalize → overlay token ile okuma", async () => {
  const { results, ok } = makeRecorder();

  const game = await prisma.game.create({ data: { id: uid(), name: uid(), slug: uid() } });
  const tournament = await prisma.tournament.create({
    data: { id: uid(), name: "Broadcast Test Turnuva", slug: uid(), gameId: game.id, startDate: new Date() },
  });
  const admin = await prisma.user.create({
    data: { id: uid(), username: uid(), email: `${uid()}@test.local`, password: "x", role: "SUPER_ADMIN" },
  });
  const normalUser = await prisma.user.create({
    data: { id: uid(), username: uid(), email: `${uid()}@test.local`, password: "x", role: "USER" },
  });
  const team1 = await prisma.team.create({ data: { id: uid(), name: uid(), slug: uid() } });
  const team2 = await prisma.team.create({ data: { id: uid(), name: uid(), slug: uid() } });

  const auth = authHeader(admin);

  // 1) Maç oluştur
  const createRes = await axios.post(`${BASE}/api/broadcast/tournaments/${tournament.id}/matches`, { matchNo: 1, totalMatches: 12 }, auth);
  ok("maç oluşturuldu (200)", createRes.status === 200 && createRes.data.success, JSON.stringify(createRes.data));
  const matchId = createRes.data.match?.id;

  // 2) Yetkisiz kullanıcı maç oluşturamaz
  try {
    await axios.post(`${BASE}/api/broadcast/tournaments/${tournament.id}/matches`, { matchNo: 2 }, authHeader(normalUser));
    ok("normal kullanıcı reddedildi", false, "istek başarılı oldu, reddedilmeliydi");
  } catch (e) {
    ok("normal kullanıcı reddedildi", e.response?.status === 403, `status=${e.response?.status}`);
  }

  // 3) Takımları ekle
  const t1Res = await axios.post(`${BASE}/api/broadcast/matches/${matchId}/teams`, { teamId: team1.id, slotNo: 1 }, auth);
  const t2Res = await axios.post(`${BASE}/api/broadcast/matches/${matchId}/teams`, { teamId: team2.id, slotNo: 2 }, auth);
  ok("takım 1 eklendi", t1Res.data.success, JSON.stringify(t1Res.data));
  ok("takım 2 eklendi", t2Res.data.success, JSON.stringify(t2Res.data));
  const matchTeam1Id = t1Res.data.matchTeam.id;
  const matchTeam2Id = t2Res.data.matchTeam.id;

  // 4) Oyuncu ekle
  const playerRes = await axios.post(`${BASE}/api/broadcast/matches/${matchId}/teams/${matchTeam1Id}/players`, { nickname: "WOS_Sniper" }, auth);
  ok("oyuncu eklendi", playerRes.data.success, JSON.stringify(playerRes.data));

  // 5) Maçı başlat
  const startRes = await axios.post(`${BASE}/api/broadcast/matches/${matchId}/start`, { force: true }, auth);
  ok("maç başlatıldı (LIVE)", startRes.data.match?.status === "LIVE", JSON.stringify(startRes.data));

  // 6) Kill event
  const killRes = await axios.post(`${BASE}/api/broadcast/matches/${matchId}/events`,
    { eventType: "KILL", killerTeamId: matchTeam1Id, victimTeamId: matchTeam2Id }, auth);
  ok("kill event işlendi", killRes.data.success, JSON.stringify(killRes.data));
  const t1AfterKill = killRes.data.standings.find((s) => s.id === matchTeam1Id);
  ok("kill sonrası kill sayısı 1", t1AfterKill?.kills === 1, JSON.stringify(t1AfterKill));

  // 7) Placement
  const placeRes = await axios.post(`${BASE}/api/broadcast/matches/${matchId}/events`,
    { eventType: "PLACEMENT", teamId: matchTeam1Id, placement: 1 }, auth);
  ok("placement işlendi", placeRes.data.success, JSON.stringify(placeRes.data));

  // 7a) Maçı bitir, ama team2 henüz yerleştirilmedi — finalize reddedilmeli
  // (Denetim: tüm takımlar elenmeden/yerleştirilmeden finalize edilemez guard'ı)
  const endRes = await axios.post(`${BASE}/api/broadcast/matches/${matchId}/end`, {}, auth);
  ok("maç bitirildi (ENDED)", endRes.data.match?.status === "ENDED", JSON.stringify(endRes.data));
  try {
    await axios.post(`${BASE}/api/broadcast/matches/${matchId}/finalize`, {}, auth);
    ok("team2 yerleştirilmeden finalize reddedildi", false, "istek başarılı oldu, reddedilmeliydi");
  } catch (e) {
    ok("team2 yerleştirilmeden finalize reddedildi", e.response?.status === 400 && /elenmemiş/.test(e.response?.data?.message || ""), `status=${e.response?.status} body=${JSON.stringify(e.response?.data)}`);
  }

  // team2'yi de yerleştir
  const place2Res = await axios.post(`${BASE}/api/broadcast/matches/${matchId}/events`,
    { eventType: "PLACEMENT", teamId: matchTeam2Id, placement: 2 }, auth);
  ok("team2 placement işlendi", place2Res.data.success, JSON.stringify(place2Res.data));

  // 8) Finalize
  const finalizeRes = await axios.post(`${BASE}/api/broadcast/matches/${matchId}/finalize`, {}, auth);
  ok("finalize başarılı", finalizeRes.data.success, JSON.stringify(finalizeRes.data));

  const teamAfter = await prisma.team.findUnique({ where: { id: team1.id } });
  ok("Team.totalPoints finalize sonrası arttı (yer 1: 10 + 1 kill = 11)", teamAfter.totalPoints === 11, `totalPoints=${teamAfter.totalPoints}`);
  ok("Team.totalWins finalize sonrası arttı", teamAfter.totalWins === 1, `totalWins=${teamAfter.totalWins}`);

  // 9) Overall ranking
  const rankingRes = await axios.get(`${BASE}/api/broadcast/tournaments/${tournament.id}/ranking`, auth);
  ok("overall ranking döndü", rankingRes.data.ranking?.[0]?.teamId === team1.id, JSON.stringify(rankingRes.data));

  // 10) Overlay token üret, GİRİŞ YAPMADAN canlı state'i oku
  const tokenRes = await axios.post(`${BASE}/api/broadcast/tournaments/${tournament.id}/overlay-token`, { label: "OBS Test" }, auth);
  ok("overlay token üretildi", !!tokenRes.data.token, JSON.stringify(tokenRes.data));
  const overlayToken = tokenRes.data.token;

  const stateRes = await axios.get(`${BASE}/api/broadcast/matches/${matchId}/state?token=${overlayToken}`);
  ok("overlay token ile (girişsiz) state okunabildi", stateRes.data.success && stateRes.data.match?.matchId === matchId, JSON.stringify(stateRes.data));

  // 11) Geçersiz overlay token reddedilir
  try {
    await axios.get(`${BASE}/api/broadcast/matches/${matchId}/state?token=gecersiz-token-xyz`);
    ok("geçersiz overlay token reddedildi", false, "istek başarılı oldu, reddedilmeliydi");
  } catch (e) {
    ok("geçersiz overlay token reddedildi", e.response?.status === 401, `status=${e.response?.status}`);
  }

  // 12) Token iptal edilince artık çalışmaz
  await axios.delete(`${BASE}/api/broadcast/tournaments/${tournament.id}/overlay-tokens/${tokenRes.data.id}`, auth);
  try {
    await axios.get(`${BASE}/api/broadcast/matches/${matchId}/state?token=${overlayToken}`);
    ok("iptal edilen token reddedildi", false, "istek başarılı oldu, reddedilmeliydi");
  } catch (e) {
    ok("iptal edilen token reddedildi", e.response?.status === 401, `status=${e.response?.status}`);
  }

  assertAllPassed(results);
}, 30000);

// Denetim maddeleri — HTTP seviyesinde: sponsor çakışması (madde 17), DQ/WO/
// Penalty (madde 15), groupId bazlı overall ranking (madde 19), admin lock
// (madde 8), IP kısıtlı overlay token (madde 9). Ayrı bir test() olarak (kendi
// org/tournament/admin'i ile) — ilk testle veri paylaşmaz.
test("Denetim — sponsor çakışma, DQ/WO/Penalty, groupId ranking, lock, IP-kısıtlı token", async () => {
  const { results, ok } = makeRecorder();

  const game = await prisma.game.create({ data: { id: uid(), name: uid(), slug: uid() } });
  const org = await prisma.organization.create({
    data: { id: uid(), name: uid(), slug: uid(), contactEmail: `${uid()}@test.local`, status: "ACTIVE" },
  });
  const tournament = await prisma.tournament.create({
    data: { id: uid(), name: "Denetim Test Turnuva", slug: uid(), gameId: game.id, organizationId: org.id, startDate: new Date() },
  });
  const admin = await prisma.user.create({
    data: { id: uid(), username: uid(), email: `${uid()}@test.local`, password: "x", role: "SUPER_ADMIN" },
  });
  const admin2 = await prisma.user.create({
    data: { id: uid(), username: uid(), email: `${uid()}@test.local`, password: "x", role: "SUPER_ADMIN" },
  });
  const team1 = await prisma.team.create({ data: { id: uid(), name: uid(), slug: uid() } });
  const team2 = await prisma.team.create({ data: { id: uid(), name: uid(), slug: uid() } });
  const auth = authHeader(admin);
  const auth2 = authHeader(admin2);

  // ── Sponsor çakışması (madde 17) ──
  const spA = await axios.post(`${BASE}/api/broadcast/organizations/${org.id}/sponsors`,
    { name: "Sponsor A", placementsJson: ["live-lower-third"], rotationOrder: 0 }, auth);
  ok("sponsor A eklendi", spA.data.success && Array.isArray(spA.data.sponsor.placementsJson), JSON.stringify(spA.data));
  try {
    await axios.post(`${BASE}/api/broadcast/organizations/${org.id}/sponsors`,
      { name: "Sponsor B (çakışmalı)", placementsJson: ["live-lower-third"], rotationOrder: 0 }, auth);
    ok("çakışan sponsor reddedildi", false, "istek başarılı oldu, reddedilmeliydi");
  } catch (e) {
    ok("çakışan sponsor reddedildi", e.response?.status === 400, `status=${e.response?.status} body=${JSON.stringify(e.response?.data)}`);
  }
  const spC = await axios.post(`${BASE}/api/broadcast/organizations/${org.id}/sponsors`,
    { name: "Sponsor C (farklı sahne)", placementsJson: ["replay"], rotationOrder: 0 }, auth);
  ok("farklı sahnedeki sponsor kabul edildi", spC.data.success, JSON.stringify(spC.data));

  // ── Maç + takımlar (DQ/WO/Penalty ve groupId testleri için) ──
  const matchA = (await axios.post(`${BASE}/api/broadcast/tournaments/${tournament.id}/matches`,
    { matchNo: 1, groupId: "A" }, auth)).data.match;
  const t1Res = await axios.post(`${BASE}/api/broadcast/matches/${matchA.id}/teams`, { teamId: team1.id }, auth);
  const t2Res = await axios.post(`${BASE}/api/broadcast/matches/${matchA.id}/teams`, { teamId: team2.id }, auth);
  const mt1 = t1Res.data.matchTeam.id;
  const mt2 = t2Res.data.matchTeam.id;

  // ── DQ / WO / Penalty (madde 15) ──
  const penaltyRes = await axios.post(`${BASE}/api/broadcast/matches/${matchA.id}/events`,
    { eventType: "PENALTY", teamId: mt1, penaltyPoints: 4, reason: "test ihlali" }, auth);
  ok("penalty uygulandı", penaltyRes.data.success, JSON.stringify(penaltyRes.data));
  const t1AfterPenalty = penaltyRes.data.standings.find((s) => s.id === mt1);
  ok("penalty totalPoints'i düşürdü", t1AfterPenalty.totalPoints === 0, `totalPoints=${t1AfterPenalty.totalPoints}`); // 0 yer puanı - 4 ceza -> 0'da taban

  const woRes = await axios.post(`${BASE}/api/broadcast/matches/${matchA.id}/events`,
    { eventType: "WALKOVER", teamId: mt2, reason: "maça çıkmadı" }, auth);
  ok("WO uygulandı", woRes.data.success, JSON.stringify(woRes.data));
  const t2AfterWo = woRes.data.standings.find((s) => s.id === mt2);
  ok("WO takımı eledi ve son sıraya sabitledi", t2AfterWo.isEliminated === true && t2AfterWo.placement === 2, JSON.stringify(t2AfterWo));

  try {
    await axios.post(`${BASE}/api/broadcast/matches/${matchA.id}/events`, { eventType: "PENALTY", teamId: mt1, reason: "" }, auth);
    ok("reason'sız DQ/WO/Penalty reddedildi", false, "istek başarılı oldu, reddedilmeliydi");
  } catch (e) {
    ok("reason'sız DQ/WO/Penalty reddedildi", e.response?.status === 400, `status=${e.response?.status}`);
  }

  // mt1 sadece PENALTY aldı, hiç yerleştirilmedi — finalize reddedilmeli
  // (Denetim: tüm takımlar elenmeden/yerleştirilmeden finalize edilemez guard'ı)
  await axios.post(`${BASE}/api/broadcast/matches/${matchA.id}/end`, {}, auth);
  try {
    await axios.post(`${BASE}/api/broadcast/matches/${matchA.id}/finalize`, {}, auth);
    ok("yerleştirilmemiş takımla finalize reddedildi", false, "istek başarılı oldu, reddedilmeliydi");
  } catch (e) {
    ok("yerleştirilmemiş takımla finalize reddedildi", e.response?.status === 400 && /elenmemiş/.test(e.response?.data?.message || ""), `status=${e.response?.status} body=${JSON.stringify(e.response?.data)}`);
  }
  await axios.post(`${BASE}/api/broadcast/matches/${matchA.id}/events`, { eventType: "PLACEMENT", teamId: mt1, placement: 1 }, auth);

  // ── groupId bazlı overall ranking (madde 19) ──
  await axios.post(`${BASE}/api/broadcast/matches/${matchA.id}/finalize`, {}, auth);
  const matchB = (await axios.post(`${BASE}/api/broadcast/tournaments/${tournament.id}/matches`,
    { matchNo: 2, groupId: "B" }, auth)).data.match;
  const matchBTeam = (await axios.post(`${BASE}/api/broadcast/matches/${matchB.id}/teams`, { teamId: team1.id }, auth)).data.matchTeam;
  await axios.post(`${BASE}/api/broadcast/matches/${matchB.id}/events`, { eventType: "PLACEMENT", teamId: matchBTeam.id, placement: 1 }, auth);
  await axios.post(`${BASE}/api/broadcast/matches/${matchB.id}/end`, {}, auth);
  await axios.post(`${BASE}/api/broadcast/matches/${matchB.id}/finalize`, {}, auth);

  // matchA (grup A) 2 takım içeriyordu (mt1+mt2), matchB (grup B) sadece team1 —
  // grup A filtresi bu yüzden 2 satır döner (ikisi de sadece 1'er maç oynamış),
  // team1'in grup B'deki 2. maçı bu listede GÖRÜNMEMELİ.
  const rankAOnly = await axios.get(`${BASE}/api/broadcast/tournaments/${tournament.id}/ranking?groupId=A`, auth);
  const team1InGroupA = rankAOnly.data.ranking.find((r) => r.teamId === team1.id);
  ok("groupId=A sadece A grubu maçlarını içeriyor", rankAOnly.data.ranking.length === 2 && team1InGroupA?.matchesPlayed === 1, JSON.stringify(rankAOnly.data));
  const rankAll = await axios.get(`${BASE}/api/broadcast/tournaments/${tournament.id}/ranking`, auth);
  const team1Overall = rankAll.data.ranking.find((r) => r.teamId === team1.id);
  ok("groupId verilmezse tüm gruplar toplanır", team1Overall.matchesPlayed === 2, JSON.stringify(team1Overall));

  // ── Admin soft-lock (madde 8) ──
  const matchC = (await axios.post(`${BASE}/api/broadcast/tournaments/${tournament.id}/matches`, { matchNo: 3 }, auth)).data.match;
  const lock1 = await axios.post(`${BASE}/api/broadcast/matches/${matchC.id}/lock`, {}, auth);
  ok("admin1 kilidi aldı", lock1.data.success, JSON.stringify(lock1.data));
  try {
    await axios.post(`${BASE}/api/broadcast/matches/${matchC.id}/lock`, {}, auth2);
    ok("admin2 kilidi alamadı (409)", false, "istek başarılı oldu, reddedilmeliydi");
  } catch (e) {
    ok("admin2 kilidi alamadı (409)", e.response?.status === 409 && !!e.response?.data?.holder, `status=${e.response?.status} body=${JSON.stringify(e.response?.data)}`);
  }
  try {
    await axios.patch(`${BASE}/api/broadcast/matches/${matchC.id}/live-state`, { activeScene: "live" }, auth2);
    ok("admin2 kilitliyken live-state değiştiremedi (409)", false, "istek başarılı oldu, reddedilmeliydi");
  } catch (e) {
    ok("admin2 kilitliyken live-state değiştiremedi (409)", e.response?.status === 409, `status=${e.response?.status}`);
  }
  await axios.delete(`${BASE}/api/broadcast/matches/${matchC.id}/lock`, auth);
  const lock2 = await axios.post(`${BASE}/api/broadcast/matches/${matchC.id}/lock`, {}, auth2);
  ok("bırakılan kilidi admin2 alabildi", lock2.data.success, JSON.stringify(lock2.data));

  // ── Program/Preview/TAKE (madde 11) ──
  await axios.patch(`${BASE}/api/broadcast/matches/${matchC.id}/live-state`, { previewScene: "leaderboard" }, auth2);
  const takeRes = await axios.post(`${BASE}/api/broadcast/matches/${matchC.id}/take`, {}, auth2);
  ok("TAKE sonrası activeScene güncellendi", takeRes.data.liveState.activeScene === "leaderboard" && takeRes.data.liveState.previewScene === null, JSON.stringify(takeRes.data));

  // ── Incident (madde 20) ──
  const incStart = await axios.post(`${BASE}/api/broadcast/matches/${matchC.id}/incident/start`, { reason: "test kesintisi" }, auth2);
  ok("incident başlatıldı", incStart.data.liveState.activeScene === "incident" && incStart.data.liveState.incidentReason === "test kesintisi", JSON.stringify(incStart.data));
  const incEnd = await axios.post(`${BASE}/api/broadcast/matches/${matchC.id}/incident/end`, { resumeScene: "live" }, auth2);
  ok("incident bitince resumeScene'e döndü", incEnd.data.liveState.activeScene === "live" && incEnd.data.liveState.incidentReason === null, JSON.stringify(incEnd.data));

  // ── IP kısıtlı overlay token (madde 9) ──
  const restrictedToken = await axios.post(`${BASE}/api/broadcast/tournaments/${tournament.id}/overlay-token`,
    { label: "IP-restricted", allowedIp: "10.0.0.99" }, auth);
  ok("IP kısıtlı token üretildi", !!restrictedToken.data.token, JSON.stringify(restrictedToken.data));
  try {
    await axios.get(`${BASE}/api/broadcast/matches/${matchC.id}/state?token=${restrictedToken.data.token}`);
    ok("yanlış IP'den istek reddedildi", false, "istek başarılı oldu, reddedilmeliydi (test istemcisinin IP'si 10.0.0.99 olamaz)");
  } catch (e) {
    ok("yanlış IP'den istek reddedildi", e.response?.status === 401, `status=${e.response?.status}`);
  }
  const openToken = await axios.post(`${BASE}/api/broadcast/tournaments/${tournament.id}/overlay-token`, { label: "open" }, auth);
  const openStateRes = await axios.get(`${BASE}/api/broadcast/matches/${matchC.id}/state?token=${openToken.data.token}`);
  ok("IP kısıtı olmayan token normal çalışıyor", openStateRes.data.success, JSON.stringify(openStateRes.data));

  assertAllPassed(results);
}, 30000);
