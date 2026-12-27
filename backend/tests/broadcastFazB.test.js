// 4WOS yayın motoru — Faz B (yayın motoru v2 şartnamesi bölüm 9, Lobby Mapping).
// copy-lobby-from + lobby-validation. broadcastFazA.test.js ile AYNI desen.
const axios = require("axios");
const prisma = require("../lib/prisma");
const { BASE, authHeader, makeUid, makeRecorder, assertAllPassed } = require("./integrationHelpers");

const uid = makeUid("bfazB");

test("4WOS yayın motoru Faz B — lobby mapping (kopyala + doğrulama)", async () => {
  const { results, ok } = makeRecorder();

  const gameId = uid("game");
  await prisma.game.create({ data: { id: gameId, name: gameId, slug: gameId } });
  const tId = uid("tournament");
  await prisma.tournament.create({ data: { id: tId, name: tId, slug: tId, gameId, startDate: new Date() } });
  const otherTId = uid("tournament2");
  await prisma.tournament.create({ data: { id: otherTId, name: otherTId, slug: otherTId, gameId, startDate: new Date() } });
  const actor = await prisma.user.create({ data: { id: uid(), username: uid(), email: `${uid()}@test.local`, password: "x", role: "SUPER_ADMIN" } });
  const actorAuth = authHeader(actor);

  const team1 = await prisma.team.create({ data: { id: uid("team"), name: uid("t1"), slug: uid("slug") } });
  const team2 = await prisma.team.create({ data: { id: uid("team"), name: uid("t2"), slug: uid("slug") } });

  // ── Kaynak maç: 2 takım, birinde 2 oyuncu, diğerinde 0 (doğrulama testi için) ──
  const sourceRes = await axios.post(`${BASE}/api/broadcast/tournaments/${tId}/matches`, { matchNo: 1 }, actorAuth);
  const sourceMatchId = sourceRes.data.match.id;
  const t1Res = await axios.post(`${BASE}/api/broadcast/matches/${sourceMatchId}/teams`, { teamId: team1.id, slotNo: 1 }, actorAuth);
  await axios.post(`${BASE}/api/broadcast/matches/${sourceMatchId}/teams`, { teamId: team2.id, slotNo: 2 }, actorAuth);
  await axios.post(`${BASE}/api/broadcast/matches/${sourceMatchId}/teams/${t1Res.data.matchTeam.id}/players`, { nickname: "P1" }, actorAuth);
  await axios.post(`${BASE}/api/broadcast/matches/${sourceMatchId}/teams/${t1Res.data.matchTeam.id}/players`, { nickname: "P2" }, actorAuth);

  // ── Kaynak maçın doğrulaması: team2'de oyuncu yok -> uyarı, ama isValid engellenmiyor sadece bilgi ──
  const sourceValidation = await axios.get(`${BASE}/api/broadcast/matches/${sourceMatchId}/lobby-validation`, actorAuth);
  ok("Kaynak maçta oyuncusuz takım tespit edildi", sourceValidation.data.validation.teamsWithoutPlayers.length === 1, JSON.stringify(sourceValidation.data.validation));
  ok("isValid=false (oyuncusuz takım var)", sourceValidation.data.validation.isValid === false, "");

  // ── Boş bir hedef maça kopyala ──
  const targetRes = await axios.post(`${BASE}/api/broadcast/tournaments/${tId}/matches`, { matchNo: 2 }, actorAuth);
  const targetMatchId = targetRes.data.match.id;
  const copyRes = await axios.post(`${BASE}/api/broadcast/matches/${targetMatchId}/copy-lobby-from/${sourceMatchId}`, {}, actorAuth);
  ok("Kopyalama 2 takımı taşıdı", copyRes.data.copiedTeams === 2, JSON.stringify(copyRes.data));

  const targetState = await axios.get(`${BASE}/api/broadcast/matches/${targetMatchId}`, actorAuth);
  ok("Hedef maçta takımlar+oyuncular doğru geldi", targetState.data.match.teams.length === 2 && targetState.data.match.players.length === 2, JSON.stringify(targetState.data.match.teams));

  // ── Dolu bir maça tekrar kopyalama reddedilir ──
  try {
    await axios.post(`${BASE}/api/broadcast/matches/${targetMatchId}/copy-lobby-from/${sourceMatchId}`, {}, actorAuth);
    ok("Dolu maça kopyalama reddedilir", false, "istek başarılı oldu");
  } catch (e) {
    ok("Dolu maça kopyalama reddedilir", e.response?.status === 409, `status=${e.response?.status}`);
  }

  // ── Başka turnuvadan kopyalama reddedilir ──
  const otherMatchRes = await axios.post(`${BASE}/api/broadcast/tournaments/${otherTId}/matches`, { matchNo: 1 }, actorAuth);
  const emptyTargetRes = await axios.post(`${BASE}/api/broadcast/tournaments/${tId}/matches`, { matchNo: 3 }, actorAuth);
  try {
    await axios.post(`${BASE}/api/broadcast/matches/${emptyTargetRes.data.match.id}/copy-lobby-from/${otherMatchRes.data.match.id}`, {}, actorAuth);
    ok("Başka turnuvadan kopyalama reddedilir", false, "istek başarılı oldu");
  } catch (e) {
    ok("Başka turnuvadan kopyalama reddedilir", e.response?.status === 400, `status=${e.response?.status}`);
  }

  // ── Slot çakışması + aynı kullanıcının iki takımda olması ──
  const conflictMatchRes = await axios.post(`${BASE}/api/broadcast/tournaments/${tId}/matches`, { matchNo: 4 }, actorAuth);
  const conflictMatchId = conflictMatchRes.data.match.id;
  const platformUser = await prisma.user.create({ data: { id: uid(), username: uid(), email: `${uid()}@test.local`, password: "x", role: "USER" } });
  const cTeam1 = await axios.post(`${BASE}/api/broadcast/matches/${conflictMatchId}/teams`, { teamId: team1.id, slotNo: 5 }, actorAuth);
  const cTeam2 = await axios.post(`${BASE}/api/broadcast/matches/${conflictMatchId}/teams`, { teamId: team2.id, slotNo: 5 }, actorAuth); // AYNI slot
  await axios.post(`${BASE}/api/broadcast/matches/${conflictMatchId}/teams/${cTeam1.data.matchTeam.id}/players`, { nickname: "Dup", userId: platformUser.id }, actorAuth);
  await axios.post(`${BASE}/api/broadcast/matches/${conflictMatchId}/teams/${cTeam2.data.matchTeam.id}/players`, { nickname: "Dup2", userId: platformUser.id }, actorAuth); // AYNI userId, farklı takım

  const conflictValidation = await axios.get(`${BASE}/api/broadcast/matches/${conflictMatchId}/lobby-validation`, actorAuth);
  ok("Slot çakışması tespit edildi", conflictValidation.data.validation.duplicateSlots.length === 1 && conflictValidation.data.validation.duplicateSlots[0].slotNo === 5, JSON.stringify(conflictValidation.data.validation.duplicateSlots));
  ok("Aynı kullanıcının iki takımda olması tespit edildi", conflictValidation.data.validation.duplicateUserAssignment.length === 1, JSON.stringify(conflictValidation.data.validation.duplicateUserAssignment));

  assertAllPassed(results);
}, 30000);
