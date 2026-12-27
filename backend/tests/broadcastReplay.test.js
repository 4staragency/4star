// 2026-12-16 — Tekrar (replay) ekranı yenileme: işaret kuralları + ekrandaki tekrarın payload'a girmesi.
const prisma = require("../lib/prisma");
const replay = require("../lib/broadcastReplay");
const realtime = require("../lib/broadcastRealtime");

const uid = (p) => `${p}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
async function makeMatch() {
  const gameId = uid("game");
  await prisma.game.create({ data: { id: gameId, name: gameId, slug: gameId } });
  const tId = uid("t");
  await prisma.tournament.create({ data: { id: tId, name: tId, slug: tId, gameId, startDate: new Date() } });
  const m = await prisma.broadcastMatch.create({ data: { tournamentId: tId, matchNo: 1, status: "LIVE" } });
  const team = await prisma.broadcastMatchTeam.create({ data: { broadcastMatchId: m.id, teamId: uid("g"), guest: true, teamNameSnapshot: "Gece Kurtları", slotNo: 1 } });
  const player = await prisma.broadcastMatchPlayer.create({ data: { broadcastMatchId: m.id, broadcastMatchTeamId: team.id, nickname: "Kurt01" } });
  return { m, team, player };
}
afterAll(async () => { await prisma.$disconnect(); });

test("işaret kuralları: tür, zaman, açıklama, takım/oyuncu bu maçtan", async () => {
  const { m, team, player } = await makeMatch();
  const other = await makeMatch();

  const ok = await replay.cleanMarker(m.id, { eventType: "wipe", timecodeSeconds: 760, description: "  Son çemberde\n1'e 3  ", slowMo: true, playerId: player.id });
  expect(ok).toMatchObject({ eventType: "WIPE", timecodeSeconds: 760, description: "Son çemberde 1'e 3", slowMo: true, teamId: team.id, playerId: player.id });
  expect((await replay.cleanMarker(m.id, {})).eventType).toBe("OTHER");

  const bads = [
    { eventType: "NUKE" },
    { timecodeSeconds: -1 }, { timecodeSeconds: 1.5 }, { timecodeSeconds: 90000 },
    { description: "x".repeat(121) },
    { teamId: other.team.id },
    { playerId: other.player.id },
  ];
  for (const b of bads) await expect(replay.cleanMarker(m.id, b)).rejects.toMatchObject({ status: 400 });
  // oyuncu başka takımla birlikte gönderilirse reddedilir (tutarsız ikili kaydedilmez)
  const t2 = await prisma.broadcastMatchTeam.create({ data: { broadcastMatchId: m.id, teamId: uid("g"), guest: true, teamNameSnapshot: "Mavi", slotNo: 2 } });
  await expect(replay.cleanMarker(m.id, { teamId: t2.id, playerId: player.id })).rejects.toMatchObject({ code: "REPLAY_PLAYER_TEAM_MISMATCH" });
  // kısmi düzenleme yalnız gönderileni döndürür
  expect(await replay.cleanMarker(m.id, { description: "yeni" }, { partial: true })).toEqual({ description: "yeni" });
});

test("ekrandaki tekrar: en son yayına alınan, payload'da `replay`", async () => {
  const { m, team } = await makeMatch();
  expect((await realtime.buildLiveStatePayload(m.id)).replay).toBeNull();
  const a = await prisma.broadcastReplayClip.create({ data: { broadcastMatchId: m.id, timecodeSeconds: 10, eventType: "CLUTCH", teamId: team.id, createdBy: "test", triggeredAt: new Date(Date.now() - 5000) } });
  const b = await prisma.broadcastReplayClip.create({ data: { broadcastMatchId: m.id, timecodeSeconds: 20, eventType: "WIPE", createdBy: "test", triggeredAt: new Date(), slowMo: true } });
  await prisma.broadcastReplayClip.create({ data: { broadcastMatchId: m.id, timecodeSeconds: 30, createdBy: "test" } }); // hiç yayına alınmamış
  const p = await realtime.buildLiveStatePayload(m.id);
  expect(p.replay).toMatchObject({ id: b.id, eventType: "WIPE", slowMo: true });
  await prisma.broadcastReplayClip.update({ where: { id: a.id }, data: { triggeredAt: new Date(Date.now() + 1000) } });
  expect((await replay.currentReplay(m.id)).id).toBe(a.id);
  // öne çıkanlar listesi: yalnız yayına alınanlar, maç zamanına göre, en fazla 5; iç alanlar gitmez
  await prisma.broadcastReplayClip.create({ data: { broadcastMatchId: m.id, timecodeSeconds: 5, eventType: "KNOCK", createdBy: "test" } });
  const hl = (await realtime.buildLiveStatePayload(m.id)).highlights;
  expect(hl.map((c) => c.id)).toEqual([a.id, b.id]);
  expect(Object.keys(hl[0]).sort()).toEqual(["eventType", "id", "playerId", "teamId", "timecodeSeconds"]);
  for (let i = 0; i < 5; i++) await prisma.broadcastReplayClip.create({ data: { broadcastMatchId: m.id, timecodeSeconds: i ? 100 - i : 0, eventType: "OTHER", createdBy: "test", triggeredAt: new Date(Date.now() + 5000 + i) } });
  expect((await replay.airedHighlights(m.id)).map((c) => c.timecodeSeconds)).toEqual([96, 97, 98, 99, 0]);
  await prisma.broadcastReplayClip.updateMany({ where: { broadcastMatchId: m.id }, data: { triggeredAt: null } });
  expect(await replay.currentReplay(m.id)).toBeNull();
  expect(await replay.airedHighlights(m.id)).toEqual([]);
});
