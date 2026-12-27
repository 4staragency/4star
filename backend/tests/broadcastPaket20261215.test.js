// 2026-12-15 kullanıcı seçimi paketi — 1. kısım: overlay linkleri (f1/o3), gözlemci
// ad→oyuncu + bayıltma istatistiği + onaya düşen vuruş (f2/f3/f8), görsel temizliği
// ve logo kütüphanesi (f4/e1), yayın seçenekleri (f5…), elle düşürme/alınan hasar (g12),
// geri al + operatör notları (o1/o2), takım rengi/ülke (e2/g10).
const fs = require("fs");
const path = require("path");
const prisma = require("../lib/prisma");
const tokens = require("../lib/overlayToken.service");
const vision = require("../lib/broadcastVision");
const roster = require("../lib/broadcastRoster");
const media = require("../lib/broadcastMedia");
const options = require("../lib/broadcastOptions");
const undo = require("../lib/broadcastUndo");

const uid = (p) => `${p}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
const user = { id: "paket-test-user", username: "paketci", role: "ADMIN" };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function tournament() {
  const gameId = uid("game");
  await prisma.game.create({ data: { id: gameId, name: gameId, slug: gameId } });
  const tId = uid("tournament");
  await prisma.tournament.create({ data: { id: tId, name: tId, slug: tId, gameId, startDate: new Date() } });
  return tId;
}
async function matchWithTeams({ status = "LIVE", tId } = {}) {
  const t = tId || (await tournament());
  const match = await prisma.broadcastMatch.create({ data: { id: uid("bm"), tournamentId: t, matchNo: 1, status } });
  const a = await roster.addGuestTeam(match.id, { name: "Anka", tag: "ANK", slotNo: 1, players: ["Ayaz", "Bora"] });
  const b = await roster.addGuestTeam(match.id, { name: "Kurt", tag: "KRT", slotNo: 2, players: ["Cem", "Deniz"] });
  const players = await prisma.broadcastMatchPlayer.findMany({ where: { broadcastMatchId: match.id } });
  const p = (n) => players.find((x) => x.nickname === n);
  return { tId: t, match, a: a.matchTeam, b: b.matchTeam, p };
}

afterAll(async () => { await prisma.$disconnect(); });

describe("overlay linkleri (f1/o3)", () => {
  test("aynı amaçlı link yeniden kullanılır, yeni link istenirse üretilir", async () => {
    const tId = await tournament();
    const t1 = await tokens.createOverlayToken(tId, user.id, "OBS", { purpose: "obs", expiresInHours: 24 });
    const t2 = await tokens.createOverlayToken(tId, user.id, "OBS", { purpose: "obs", expiresInHours: 24 });
    expect(t2.reused).toBe(true);
    expect(t2.token).toBe(t1.token);
    const t3 = await tokens.createOverlayToken(tId, user.id, "OBS", { purpose: "obs", reuse: false });
    expect(t3.reused).toBe(false);
    expect(t3.token).not.toBe(t1.token);
    // amaçsız link her seferinde yeni (eski davranış)
    const n1 = await tokens.createOverlayToken(tId, user.id, "x");
    const n2 = await tokens.createOverlayToken(tId, user.id, "x");
    expect(n1.token).not.toBe(n2.token);
    // ham değer listede asla dönmez
    const list = await tokens.listOverlayTokens(tId);
    expect(JSON.stringify(list)).not.toContain(t1.token);
    expect(list[0]).not.toHaveProperty("tokenEnc");
  });

  test("cihaz sınırı: sınır dolunca yeni cihaz reddedilir, sayılır; sıfırlanınca açılır", async () => {
    const tId = await tournament();
    const t = await tokens.createOverlayToken(tId, user.id, "OBS", { purpose: "obs", maxDevices: 1 });
    expect(await tokens.verifyOverlayToken(t.token, { ip: "::ffff:10.0.0.5", ua: "OBS" })).toBeTruthy();
    expect(await tokens.verifyOverlayToken(t.token, { ip: "10.0.0.5", ua: "OBS" })).toBeTruthy(); // aynı cihaz (ip normalize)
    expect(await tokens.verifyOverlayToken(t.token, { ip: "10.0.0.6", ua: "OBS" })).toBeNull();
    expect(await tokens.verifyOverlayToken(t.token)).toBeTruthy(); // iç çağrı sınırdan muaf
    await wait(80);
    let row = (await tokens.listOverlayTokens(tId)).find((x) => x.id === t.id);
    expect(row.devices).toHaveLength(1);
    expect(row.blockedCount).toBe(1);
    expect(await tokens.resetDevices(t.id, tId)).toBe(true);
    expect(await tokens.verifyOverlayToken(t.token, { ip: "10.0.0.6", ua: "OBS" })).toBeTruthy();
    row = (await tokens.listOverlayTokens(tId)).find((x) => x.id === t.id);
    expect(row.blockedCount).toBe(0);
  });

  test("kullanılmayanları iptal: 1 günden eski hiç kullanılmamış iptal, yeni ve kullanılan kalır", async () => {
    const tId = await tournament();
    const old = await tokens.createOverlayToken(tId, user.id, "eski");
    const fresh = await tokens.createOverlayToken(tId, user.id, "yeni");
    const used = await tokens.createOverlayToken(tId, user.id, "kullanılan");
    await prisma.broadcastOverlayToken.update({ where: { id: old.id }, data: { createdAt: new Date(Date.now() - 2 * 24 * 3600e3) } });
    await prisma.broadcastOverlayToken.update({ where: { id: used.id }, data: { createdAt: new Date(Date.now() - 2 * 24 * 3600e3), lastUsedAt: new Date() } });
    expect(await tokens.revokeUnused(tId)).toBe(1);
    expect(await tokens.verifyOverlayToken(old.token)).toBeNull();
    expect(await tokens.verifyOverlayToken(fresh.token)).toBeTruthy();
    expect(await tokens.verifyOverlayToken(used.token)).toBeTruthy();
  });
});

describe("gözlemci (f2/f3/f8)", () => {
  test("oyuncu kimliği gelmezse ad kadroda bulunur; kill oyuncuya da yazılır (etiketli ad da)", async () => {
    const { match, a, b, p } = await matchWithTeams();
    await vision.recordKill(match.id, { killerTeamId: a.id, victimTeamId: b.id, killerName: "ANKAyaz", victimName: "Cem", confidence: 0.9 }, { io: null, user });
    expect((await prisma.broadcastMatchPlayer.findUnique({ where: { id: p("Ayaz").id } })).kills).toBe(1);
    expect((await prisma.broadcastMatchPlayer.findUnique({ where: { id: p("Cem").id } })).aliveStatus).toBe("ELIMINATED");
    // kadroda olmayan ad: takım kill'i yazılır, oyuncu yok
    await vision.recordKill(match.id, { killerTeamId: a.id, victimTeamId: b.id, killerName: "Yabanci", victimName: "Deniz", confidence: 0.9 }, { io: null, user });
    expect((await prisma.broadcastMatchTeam.findUnique({ where: { id: a.id } })).kills).toBe(2);
  });

  test("bayıltma puana yazılmaz ama vuranın düşürme sayısı artar (bir kez)", async () => {
    const { match, a, b, p } = await matchWithTeams();
    const body = { killerTeamId: a.id, victimTeamId: b.id, killerName: "Bora", victimName: "Cem", kind: "KNOCK", confidence: 0.9 };
    await vision.recordKill(match.id, body, { io: null, user });
    await vision.recordKill(match.id, body, { io: null, user }); // 20 sn içinde aynı satır
    expect((await prisma.broadcastMatchPlayer.findUnique({ where: { id: p("Bora").id } })).knocks).toBe(1);
    expect((await prisma.broadcastMatchTeam.findUnique({ where: { id: a.id } })).kills).toBe(0);
  });

  test("emin olunmayan vuruş onaya düşer: puan yok; onaylanınca işlenir; reddedilirse hiçbir şey değişmez", async () => {
    const { match, a, b, p } = await matchWithTeams();
    const held = await vision.recordKill(match.id, { killerTeamId: a.id, killerPlayerId: p("Ayaz").id, victimTeamId: b.id, victimPlayerId: p("Cem").id, killerName: "Ayaz", victimName: "Cem", confidence: 0.5, hold: true }, { io: null, user });
    expect(held.held).toBe(true);
    expect((await prisma.broadcastMatchTeam.findUnique({ where: { id: a.id } })).kills).toBe(0);
    const again = await vision.recordKill(match.id, { killerTeamId: a.id, victimTeamId: b.id, victimPlayerId: p("Cem").id, killerName: "Ayaz", victimName: "Cem", confidence: 0.5, hold: true }, { io: null, user });
    expect(again.duplicate).toBe(true);
    const list = await vision.listKills(match.id);
    expect(list.find((k) => k.id === held.eventId).review).toBe("HELD");
    const r = await vision.approveKill(match.id, held.eventId, user, { io: null });
    expect(r.appliedEventId).toBeTruthy();
    expect((await prisma.broadcastMatchTeam.findUnique({ where: { id: a.id } })).kills).toBe(1);
    const after = await vision.listKills(match.id);
    expect(after.find((k) => k.id === held.eventId)).toBeUndefined(); // bekleyen kapandı
    expect(after.find((k) => k.id === r.appliedEventId).review).toBe("APPROVED");

    // ikinci bekleyen → reddet
    const h2 = await vision.recordKill(match.id, { killerTeamId: b.id, victimTeamId: a.id, victimPlayerId: p("Bora").id, killerName: "Deniz", victimName: "Bora", confidence: 0.4, hold: true }, { io: null, user });
    await vision.rejectKill(match.id, h2.eventId, user, "yanlış", { io: null });
    expect((await prisma.broadcastMatchTeam.findUnique({ where: { id: b.id } })).kills).toBe(0);
    expect((await prisma.broadcastMatchPlayer.findUnique({ where: { id: p("Bora").id } })).aliveStatus).toBe("ALIVE");
  });

  test("bekleyen vuruş sonra emin okunursa bekleyen kapanır, iki kez sayılmaz", async () => {
    const { match, a, b, p } = await matchWithTeams();
    const base = { killerTeamId: a.id, victimTeamId: b.id, victimPlayerId: p("Deniz").id, killerName: "Ayaz", victimName: "Deniz" };
    const h = await vision.recordKill(match.id, { ...base, confidence: 0.5, hold: true }, { io: null, user });
    await vision.recordKill(match.id, { ...base, confidence: 0.95 }, { io: null, user });
    expect((await prisma.broadcastMatchTeam.findUnique({ where: { id: a.id } })).kills).toBe(1);
    const ev = await prisma.broadcastMatchEvent.findUnique({ where: { id: h.eventId } });
    expect(ev.revertedAt).toBeTruthy();
    await expect(vision.approveKill(match.id, h.eventId, user, { io: null })).rejects.toMatchObject({ status: 409 });
  });
});

describe("görseller (f4/e1)", () => {
  const dir = media.UPLOAD_DIR;
  const mk = (name) => { fs.mkdirSync(dir, { recursive: true }); const f = path.join(dir, name); fs.writeFileSync(f, "x"); return `/uploads/images/${name}`; };

  test("değiştirilen oyuncu fotoğrafı kullanılmıyorsa silinir; kütüphanedeki takım logosu silinmez", async () => {
    const { match, a, p } = await matchWithTeams({ status: "PENDING" });
    const photo1 = mk(`${uid("ph")}.png`);
    const photo2 = mk(`${uid("ph")}.png`);
    const logo1 = mk(`${uid("lg")}.png`);
    const logo2 = mk(`${uid("lg")}.png`);
    await media.registerUpload({ url: photo1, name: "f1", kind: "PLAYER_PHOTO", createdBy: user.id });
    await media.registerUpload({ url: photo2, name: "f2", kind: "PLAYER_PHOTO", createdBy: user.id });
    await media.registerUpload({ url: logo1, name: "Logo 1", kind: "TEAM_LOGO", createdBy: user.id });
    await media.registerUpload({ url: logo2, name: "Logo 2", kind: "TEAM_LOGO", createdBy: user.id });
    await roster.updatePlayer(match.id, p("Ayaz").id, { photoUrl: photo1 });
    await roster.updatePlayer(match.id, p("Ayaz").id, { photoUrl: photo2 });
    await roster.updateTeam(match.id, a.id, { logoUrl: logo1 });
    await roster.updateTeam(match.id, a.id, { logoUrl: logo2 });
    await media.flushPending();
    expect(fs.existsSync(path.join(dir, path.basename(photo1)))).toBe(false);
    expect(await prisma.broadcastLogo.findUnique({ where: { url: photo1 } })).toBeNull();
    expect(fs.existsSync(path.join(dir, path.basename(photo2)))).toBe(true); // kullanımda
    expect(fs.existsSync(path.join(dir, path.basename(logo1)))).toBe(true); // kütüphanede
    // kütüphaneden kaldır: kullanılmıyorsa dosya da gider; kullanılan gizlenir
    const lib = await media.listLibrary({ organizationId: null, userId: user.id });
    const l1 = lib.find((x) => x.url === logo1);
    const l2 = lib.find((x) => x.url === logo2);
    expect((await media.removeFromLibrary(l1.id, { organizationId: null, userId: user.id })).deleted).toBe(true);
    expect((await media.removeFromLibrary(l2.id, { organizationId: null, userId: user.id })).deleted).toBe(false);
    expect(fs.existsSync(path.join(dir, path.basename(logo2)))).toBe(true);
    expect((await media.listLibrary({ organizationId: null, userId: user.id })).some((x) => x.url === logo2)).toBe(false);
    // başkasının kütüphanesi görünmez / değiştirilemez
    expect(await media.renameLogo(l2.id, "x", { organizationId: null, userId: "baskasi" })).toBeNull();
    fs.unlinkSync(path.join(dir, path.basename(photo2)));
    fs.unlinkSync(path.join(dir, path.basename(logo2)));
  });

  test("geri alınabilir değişiklikteki görsel silinmez", async () => {
    const { match, tId, p } = await matchWithTeams({ status: "PENDING" });
    const photo1 = mk(`${uid("ph")}.png`);
    await media.registerUpload({ url: photo1, name: "f1", kind: "PLAYER_PHOTO", createdBy: user.id });
    await roster.updatePlayer(match.id, p("Cem").id, { photoUrl: photo1 });
    const r = await roster.updatePlayer(match.id, p("Cem").id, { photoUrl: null });
    await undo.record({ matchId: match.id, tournamentId: tId, user, kind: "PLAYER_EDIT", target: `player:${p("Cem").id}`, payload: { playerId: p("Cem").id, before: r.before } });
    await media.flushPending();
    expect(fs.existsSync(path.join(dir, path.basename(photo1)))).toBe(true);
    const [act] = await undo.list(match.id, tId);
    await undo.undo(match.id, act.id, user);
    expect((await prisma.broadcastMatchPlayer.findUnique({ where: { id: p("Cem").id } })).photoUrl).toBe(photo1);
    fs.unlinkSync(path.join(dir, path.basename(photo1)));
  });
});

describe("yayın seçenekleri (f5/g8/b1/b4/c1/g2/c2)", () => {
  test("kaydedilir, doğrulanır, geri alınır", async () => {
    const tId = await tournament();
    expect(await options.get(tId)).toMatchObject({ overlayLang: "tr", scenePlaylist: [], publicResults: false });
    const r = await options.update(tId, { overlayLang: "en", scenePlaylist: [{ scene: "wwcd", seconds: 12 }, { scene: "match-ranking", seconds: 15 }], soundEnabled: true });
    expect(r.after).toMatchObject({ overlayLang: "en", soundEnabled: true });
    expect(r.after.scenePlaylist).toHaveLength(2);
    await expect(options.update(tId, { overlayLang: "de" })).rejects.toMatchObject({ status: 400 });
    await expect(options.update(tId, { scenePlaylist: [{ scene: "olmayan", seconds: 5 }] })).rejects.toMatchObject({ status: 400 });
    await expect(options.update(tId, { scenePlaylist: [{ scene: "wwcd", seconds: 1 }] })).rejects.toMatchObject({ status: 400 });
    await expect(options.update(tId, { keyArtUrl: "javascript:alert(1)" })).rejects.toMatchObject({ status: 400 });
    // geri al
    await undo.record({ matchId: null, tournamentId: tId, user, kind: "OPTIONS", target: "options", payload: { before: { overlayLang: "tr" } } });
    const acts = await undo.list("yok", tId);
    await undo.undo("yok", acts[0].id, user);
    expect((await options.get(tId)).overlayLang).toBe("tr");
  });
});

describe("turnuva araçları (d1–d4, a2)", () => {
  const tools = require("../lib/broadcastTournamentTools");
  const engine = require("../lib/broadcastScoreEngine");
  async function finalizedMatch(tId, matchNo, rows, extra = {}) {
    const m = await prisma.broadcastMatch.create({ data: { id: uid("bm"), tournamentId: tId, matchNo, status: "FINALIZED", ...extra } });
    for (const r of rows) {
      const mt = await prisma.broadcastMatchTeam.create({ data: { broadcastMatchId: m.id, teamId: r.teamId, guest: true, slotNo: r.slot, teamNameSnapshot: r.name, placement: r.placement, kills: r.kills || 0, totalPoints: r.points } });
      for (const p of r.players || []) await prisma.broadcastMatchPlayer.create({ data: { broadcastMatchId: m.id, broadcastMatchTeamId: mt.id, nickname: p.n, kills: p.k || 0, damage: p.d || 0, knocks: p.kn || 0 } });
    }
    return m;
  }

  test("şablon uygulanır; marka adı yok", async () => {
    const tId = await tournament();
    const r = await tools.applyTemplate(tId, "kill-agirlikli");
    expect(r.killPoint).toBe(2);
    expect(r.templateKey).toBe("kill-agirlikli");
    await expect(tools.applyTemplate(tId, "yok")).rejects.toMatchObject({ status: 400 });
    expect(JSON.stringify(tools.TEMPLATES)).not.toMatch(/PMGC|PMPL|PCOB|PUBG|Tencent|Krafton/i);
  });

  test("smash point: hedefe ulaştığı maçı kazanması sayılmaz, sonraki galibiyet şampiyon yapar", async () => {
    const tId = await tournament();
    await prisma.broadcastScoreRule.create({ data: { tournamentId: tId, smashPointTarget: 30 } });
    await finalizedMatch(tId, 1, [{ teamId: "A", name: "A", slot: 1, placement: 1, points: 32 }, { teamId: "B", name: "B", slot: 2, placement: 2, points: 10 }]);
    let s = await tools.smashPoint(tId);
    expect(s.onSmash.map((x) => x.teamId)).toEqual(["A"]);
    expect(s.champion).toBeNull();
    await finalizedMatch(tId, 2, [{ teamId: "A", name: "A", slot: 1, placement: 2, points: 6 }, { teamId: "B", name: "B", slot: 2, placement: 1, points: 25 }]);
    s = await tools.smashPoint(tId);
    expect(s.onSmash.map((x) => x.teamId).sort()).toEqual(["A", "B"]); // B 35'e ulaştı, ama kazandığı maç hedefe ulaştığı maç
    expect(s.champion).toBeNull();
    await finalizedMatch(tId, 3, [{ teamId: "A", name: "A", slot: 1, placement: 1, points: 20 }, { teamId: "B", name: "B", slot: 2, placement: 2, points: 6 }]);
    s = await tools.smashPoint(tId);
    expect(s.champion).toMatchObject({ teamId: "A", matchNo: 3 });
    // kapalıysa
    const t2 = await tournament();
    expect((await tools.smashPoint(t2)).enabled).toBe(false);
  });

  test("MVP: formül açık, aynı oyuncu maçlar arasında toplanır", async () => {
    const tId = await tournament();
    await finalizedMatch(tId, 1, [{ teamId: "A", name: "A", slot: 1, placement: 1, points: 10, players: [{ n: "Ayaz", k: 5, d: 800, kn: 2 }, { n: "Bora", k: 1, d: 100 }] }]);
    await finalizedMatch(tId, 2, [{ teamId: "A", name: "A", slot: 1, placement: 1, points: 10, players: [{ n: "ayaz", k: 2, d: 200 }] }]);
    const r = await tools.mvp(tId);
    expect(r.formula).toContain("kill");
    expect(r.players[0]).toMatchObject({ nickname: "ayaz", kills: 7, damage: 1000, knocks: 2, matches: 2 });
    expect(r.players[0].score).toBeCloseTo(7 + 5 + 0.6, 5);
  });

  test("aşama/grup sıralaması ayrı; ilk N takım sonraki maça kadrosuyla aktarılır", async () => {
    const tId = await tournament();
    await finalizedMatch(tId, 1, [{ teamId: "A", name: "A", slot: 1, placement: 1, points: 20, players: [{ n: "a1" }] }, { teamId: "B", name: "B", slot: 2, placement: 2, points: 10, players: [{ n: "b1" }] }], { stageName: "Grup", groupId: "G1" });
    await finalizedMatch(tId, 2, [{ teamId: "C", name: "C", slot: 1, placement: 1, points: 15, players: [{ n: "c1" }] }, { teamId: "D", name: "D", slot: 2, placement: 2, points: 3, players: [{ n: "d1" }] }], { stageName: "Grup", groupId: "G2" });
    const st = await tools.stages(tId);
    expect(st).toHaveLength(1);
    expect(st[0].groups.map((g) => g.ranking[0].teamId).sort()).toEqual(["A", "C"]);
    const fin = await prisma.broadcastMatch.create({ data: { id: uid("bm"), tournamentId: tId, matchNo: 3, stageName: "Final", status: "PENDING" } });
    const r = await tools.advance(tId, { stageName: "Grup", topN: 1, targetMatchId: fin.id });
    expect(r.added.map((x) => x.teamName).sort()).toEqual(["A", "C"]);
    const again = await tools.advance(tId, { stageName: "Grup", topN: 1, targetMatchId: fin.id });
    expect(again.added).toHaveLength(0);
    expect(await prisma.broadcastMatchPlayer.count({ where: { broadcastMatchId: fin.id } })).toBe(2);
    // aşama süzgeçli genel sıralama
    const rk = await engine.calculateOverallRanking(tId, null, { stageName: "Grup" });
    expect(rk).toHaveLength(4);
    await prisma.broadcastMatch.update({ where: { id: fin.id }, data: { status: "LIVE" } });
    await expect(tools.advance(tId, { stageName: "Grup", topN: 1, targetMatchId: fin.id })).rejects.toMatchObject({ status: 409 });
  });

  test("otomatik eleme sırası: ayar açıkken son oyuncu da ölünce en kötü boş sıra yazılır", async () => {
    const { match, tId, a, b, p } = await matchWithTeams();
    // kapalıyken yazılmaz
    await engine.applyKillEvent(match.id, { killerTeamId: a.id, victimTeamId: b.id, victimPlayerId: p("Cem").id });
    await engine.applyKillEvent(match.id, { killerTeamId: a.id, victimTeamId: b.id, victimPlayerId: p("Deniz").id });
    expect((await prisma.broadcastMatchTeam.findUnique({ where: { id: b.id } })).placement).toBeNull();
    // açıkken
    await prisma.broadcastScoreRule.upsert({ where: { tournamentId: tId }, update: { autoEliminationOrder: true }, create: { tournamentId: tId, autoEliminationOrder: true } });
    // 2026-12-25 — aynı ölüm ikinci kez sayılmaz (dayanıklılık provası bulgu 2)
    await expect(engine.applyKillEvent(match.id, { killerTeamId: a.id, victimTeamId: b.id, victimPlayerId: p("Deniz").id }))
      .rejects.toMatchObject({ status: 409, code: "KILL_VICTIM_ALREADY_DEAD" });
    // Deniz'in kill'i geri alınmış sayılır → yeniden girilen kill eleme sırasını tetikler
    await prisma.broadcastMatchEvent.updateMany({ where: { broadcastMatchId: match.id, eventType: "KILL", targetPlayerId: p("Deniz").id }, data: { revertedAt: new Date() } });
    await engine.applyKillEvent(match.id, { killerTeamId: a.id, victimTeamId: b.id, victimPlayerId: p("Deniz").id });
    expect((await prisma.broadcastMatchTeam.findUnique({ where: { id: b.id } })).placement).toBe(2);
    expect((await prisma.broadcastMatchTeam.findUnique({ where: { id: a.id } })).placement).toBe(1); // tek kalan kazanır
  });
});

describe("canlı ekler (g3/a3/b1/a4/a5/a1)", () => {
  const extras = require("../lib/broadcastLiveExtras");
  const engine = require("../lib/broadcastScoreEngine");
  const emitted = [];
  const io = { of: () => ({ to: () => ({ emit: (ev, data) => emitted.push([ev, data]) }) }) };

  test("geri çağırma: takım maçta olmalı, süre sınırlı, temizlenir; yayına gider", async () => {
    const { match, a, b, p } = await matchWithTeams();
    await expect(extras.setRecall(io, match.id, { teamId: "yok" })).rejects.toMatchObject({ status: 400 });
    await expect(extras.setRecall(io, match.id, { teamId: a.id, seconds: 999 })).rejects.toMatchObject({ status: 400 });
    await expect(extras.setRecall(io, match.id, { teamId: a.id, playerId: p("Cem").id })).rejects.toMatchObject({ status: 400 }); // başka takımın oyuncusu
    const r = await extras.setRecall(io, match.id, { teamId: a.id, playerId: p("Ayaz").id, seconds: 30 });
    expect(r).toMatchObject({ teamName: "Anka", playerName: "Ayaz", seconds: 30 });
    const payload = await require("../lib/broadcastRealtime").buildLiveStatePayload(match.id);
    expect(payload.recall.playerName).toBe("Ayaz");
    expect(emitted.some(([, d]) => d?.recall?.teamId === a.id)).toBe(true);
    await extras.clearRecall(io, match.id);
    expect((await require("../lib/broadcastRealtime").buildLiveStatePayload(match.id)).recall).toBeNull();
    void b;
  });

  test("bölge: aşama+süre bitiş anına çevrilir; gözlemci 2 sn içindeki tahmini yazmaz", async () => {
    const { match } = await matchWithTeams();
    const r = await extras.setZone(io, match.id, { stage: 3, seconds: 90 });
    expect(r.changed).toBe(true);
    const ls = await prisma.broadcastLiveMatchState.findUnique({ where: { broadcastMatchId: match.id } });
    expect(ls.circleStage).toBe(3);
    expect(Math.abs(ls.zoneEndsAt.getTime() - (Date.now() + 90000))).toBeLessThan(3000);
    expect((await extras.setZone(io, match.id, { stage: 3, seconds: 89, source: "vision" })).changed).toBe(false);
    expect((await extras.setZone(io, match.id, { stage: 4, seconds: 89, source: "vision" })).changed).toBe(true);
    await expect(extras.setZone(io, match.id, { stage: 99 })).rejects.toMatchObject({ status: 400 });
  });

  test("sahne akışı: adımlar sırayla yayına gider, bitince akış kapanır; elle seçimde durur", async () => {
    jest.useFakeTimers({ doNotFake: ["nextTick", "setImmediate"] });
    try {
      const { match } = await matchWithTeams();
      await expect(extras.startPlaylist(io, match.id, [])).rejects.toMatchObject({ code: "PLAYLIST_EMPTY" });
      await extras.startPlaylist(io, match.id, [{ scene: "wwcd", seconds: 5 }, { scene: "match-ranking", seconds: 5 }]);
      let ls = await prisma.broadcastLiveMatchState.findUnique({ where: { broadcastMatchId: match.id } });
      expect(ls.activeScene).toBe("wwcd");
      expect(JSON.parse(ls.playlistJson).index).toBe(0);
      jest.advanceTimersByTime(5000);
      jest.useRealTimers();
      for (let i = 0; i < 50 && (await prisma.broadcastLiveMatchState.findUnique({ where: { broadcastMatchId: match.id } })).activeScene !== "match-ranking"; i++) await wait(20);
      ls = await prisma.broadcastLiveMatchState.findUnique({ where: { broadcastMatchId: match.id } });
      expect(ls.activeScene).toBe("match-ranking");
      expect(extras._timers.has(match.id)).toBe(true);
      await extras.stopPlaylist(io, match.id);
      expect(extras._timers.has(match.id)).toBe(false);
      expect((await prisma.broadcastLiveMatchState.findUnique({ where: { broadcastMatchId: match.id } })).playlistJson).toBeNull();
    } finally { jest.useRealTimers(); }
  });

  test("otomatik replay işareti: takım bitirme + 15 sn'de 3 kill, tekrar etmez", async () => {
    const { match, a, b, p } = await matchWithTeams();
    await prisma.broadcastMatch.update({ where: { id: match.id }, data: { startedAt: new Date(Date.now() - 125000) } });
    const extraVictim = await prisma.broadcastMatchPlayer.create({ data: { broadcastMatchId: match.id, broadcastMatchTeamId: b.id, nickname: "Ece" } });
    await engine.applyKillEvent(match.id, { killerTeamId: a.id, killerPlayerId: p("Ayaz").id, victimTeamId: b.id, victimPlayerId: p("Cem").id });
    await engine.applyKillEvent(match.id, { killerTeamId: a.id, killerPlayerId: p("Ayaz").id, victimTeamId: b.id, victimPlayerId: p("Deniz").id });
    await engine.applyKillEvent(match.id, { killerTeamId: a.id, killerPlayerId: p("Ayaz").id, victimTeamId: b.id, victimPlayerId: extraVictim.id });
    await wait(150);
    const clips = await prisma.broadcastReplayClip.findMany({ where: { broadcastMatchId: match.id } });
    expect(clips.filter((c) => c.eventType === "WIPE")).toHaveLength(1);
    expect(clips.filter((c) => c.eventType === "CLUTCH")).toHaveLength(1);
    expect(clips[0].timecodeSeconds).toBeGreaterThanOrEqual(124);
    await extras.autoMarker(match.id, { killerTeamId: a.id, killerPlayerId: p("Ayaz").id, victimTeamId: b.id });
    expect(await prisma.broadcastReplayClip.count({ where: { broadcastMatchId: match.id } })).toBe(2);
  });

  test("gözlemci güven raporu: onay/red/bekleyen ve güven dağılımı", async () => {
    const { match, a, b, p } = await matchWithTeams();
    const k1 = await vision.recordKill(match.id, { killerTeamId: a.id, victimTeamId: b.id, victimPlayerId: p("Cem").id, killerName: "Ayaz", victimName: "Cem", confidence: 0.97 }, { io: null, user });
    const k2 = await vision.recordKill(match.id, { killerTeamId: b.id, victimTeamId: a.id, victimPlayerId: p("Bora").id, killerName: "Deniz", victimName: "Bora", confidence: 0.8 }, { io: null, user });
    await vision.recordKill(match.id, { killerTeamId: a.id, victimTeamId: b.id, victimPlayerId: p("Deniz").id, killerName: "Ayaz", victimName: "Deniz", confidence: 0.5, hold: true }, { io: null, user });
    await vision.approveKill(match.id, k1.eventId, user, { io: null });
    await vision.rejectKill(match.id, k2.eventId, user, "yanlış", { io: null });
    const r = await extras.visionReport(match.id);
    expect(r).toMatchObject({ total: 2, approved: 1, rejected: 1, heldOpen: 1, accuracy: 50 });
    expect(r.confidence.buckets[">=95"]).toBe(1);
  });

  test("okunan sonuç tablosu: yalnız öneri; uygulanınca boş sıralar yazılır, elle girilen korunur", async () => {
    const { match, a, b } = await matchWithTeams();
    await engine.applyPlacement(match.id, b.id, 2, "op");
    const s = await extras.submitResults(match.id, [{ slotNo: 1, placement: 1, kills: 4 }, { teamName: "kurt", placement: 1 }, { teamName: "Bilinmeyen", placement: 2 }], user);
    expect(s.resolved).toHaveLength(1);
    expect(s.unresolved).toHaveLength(2);
    expect((await prisma.broadcastMatchTeam.findUnique({ where: { id: a.id } })).placement).toBeNull(); // henüz yazılmadı
    const s2 = await extras.submitResults(match.id, [{ slotNo: 1, placement: 1 }, { slotNo: 2, placement: 2 }], user);
    const r = await extras.applyResults(match.id, s2.eventId, user);
    expect(r.applied.map((x) => x.teamId)).toEqual([a.id]);
    expect(r.skipped[0].why).toBe("Zaten aynı");
    expect((await prisma.broadcastMatchTeam.findUnique({ where: { id: a.id } })).placement).toBe(1);
    await expect(extras.applyResults(match.id, s2.eventId, user)).rejects.toMatchObject({ status: 409 });
  });
});

describe("izleyici + davet (c1/c2/e4)", () => {
  const pub = require("../lib/broadcastPublic");

  test("herkese açık sonuçlar yalnız açıkken; tahmin tek oy (değiştirilebilir)", async () => {
    const { match, tId, a, b } = await matchWithTeams();
    await expect(pub.publicResults(tId)).rejects.toMatchObject({ status: 404 });
    await expect(pub.predict(null, match.id, a.id, { ip: "1.1.1.1", ua: "x" })).rejects.toMatchObject({ code: "PREDICTION_OFF" });
    await prisma.broadcastTheme.create({ data: { tournamentId: tId, publicResults: true, predictionStrip: true } });
    const r = await pub.publicResults(tId);
    expect(r.live.teams).toHaveLength(2);
    expect(r.prediction.matchId).toBe(match.id);
    expect(JSON.stringify(r)).not.toMatch(/voterHash|email|userId/);
    await pub.predict(null, match.id, a.id, { ip: "1.1.1.1", ua: "x" });
    await pub.predict(null, match.id, b.id, { ip: "1.1.1.1", ua: "x" }); // aynı kişi fikrini değiştirdi
    const c = await pub.predict(null, match.id, b.id, { ip: "2.2.2.2", ua: "x" });
    expect(c.total).toBe(2);
    expect(c.rows.find((x) => x.teamId === b.id)).toMatchObject({ votes: 2, pct: 100 });
    await expect(pub.predict(null, match.id, "yok", { ip: "3.3.3.3", ua: "x" })).rejects.toMatchObject({ status: 400 });
    await prisma.broadcastMatch.update({ where: { id: match.id }, data: { status: "FINALIZED" } });
    await expect(pub.predict(null, match.id, a.id, { ip: "4.4.4.4", ua: "x" })).rejects.toMatchObject({ code: "PREDICTION_CLOSED" });
  });

  test("misafir takım daveti: yalnız takım lideri kabul eder; yayın satırları site takımına geçer", async () => {
    const { match, tId, a } = await matchWithTeams();
    const guest = await prisma.broadcastGuestTeam.findUnique({ where: { id: a.teamId } });
    const inv = await pub.createInvite(tId, guest.id);
    const token = inv.url.split("/").pop();
    expect((await pub.inviteInfo(token)).teamName).toBe("Anka");
    const u = await prisma.user.create({ data: { id: uid("u"), username: uid("u").slice(0, 20), email: `${uid("e")}@test.4wos.local`, password: "x" } });
    const team = await prisma.team.create({ data: { id: uid("t"), name: uid("team"), slug: uid("slug") } });
    await prisma.teamMember.create({ data: { teamId: team.id, userId: u.id, role: "MEMBER" } });
    await expect(pub.acceptInvite(token, u, team.id)).rejects.toMatchObject({ code: "NOT_TEAM_LEADER" });
    await prisma.teamMember.updateMany({ where: { teamId: team.id, userId: u.id }, data: { role: "OWNER" } });
    const r = await pub.acceptInvite(token, u, team.id);
    expect(r.matchRows).toBe(1);
    expect(await prisma.broadcastMatchTeam.findUnique({ where: { id: a.id } })).toMatchObject({ teamId: team.id, guest: false });
    await expect(pub.inviteInfo(token)).rejects.toMatchObject({ status: 404 }); // tek kullanımlık
    await expect(pub.createInvite(tId, guest.id)).rejects.toMatchObject({ code: "ALREADY_LINKED" });
    void match;
  });
});

describe("elle düşürme/alınan hasar (g12) + geri al (o1) + notlar (o2) + renk/ülke (e2/g10)", () => {
  test("gerekçeli kayıt; kesinleşmiş maçta da düzeltilir; geri alınır", async () => {
    const { match, tId, p } = await matchWithTeams();
    await expect(roster.setPlayerStats(match.id, p("Ayaz").id, { knocks: 3 })).rejects.toMatchObject({ status: 400 });
    await expect(roster.setPlayerStats(match.id, p("Ayaz").id, { knocks: -1, reason: "deneme" })).rejects.toMatchObject({ status: 400 });
    const r = await roster.setPlayerStats(match.id, p("Ayaz").id, { knocks: 3, damageTaken: 420, reason: "yayın tekrarından sayıldı" });
    expect(r.player).toMatchObject({ knocks: 3, damageTaken: 420 });
    await undo.record({ matchId: match.id, tournamentId: tId, user, kind: "PLAYER_STATS", target: `stats:${p("Ayaz").id}`, payload: { playerId: p("Ayaz").id, before: r.before } });
    const [act] = await undo.list(match.id, tId);
    expect(act.canUndo).toBe(true);
    await undo.undo(match.id, act.id, user);
    expect(await prisma.broadcastMatchPlayer.findUnique({ where: { id: p("Ayaz").id } })).toMatchObject({ knocks: 0, damageTaken: 0 });
    await expect(undo.undo(match.id, act.id, user)).rejects.toMatchObject({ status: 409 });
    await prisma.broadcastMatch.update({ where: { id: match.id }, data: { status: "FINALIZED" } });
    // 2026-12-16: skor/istatistik hiç kilitlenmez (kullanıcı) — kesinleşmiş maçta da düzeltilir
    await expect(roster.setPlayerStats(match.id, p("Ayaz").id, { knocks: 1, reason: "geç" })).resolves.toMatchObject({ after: { knocks: 1 } });
  });

  test("takım görünümü geri alınır; aradaki değişiklik varsa önce sonraki geri alınmalı", async () => {
    const { match, tId, a } = await matchWithTeams({ status: "PENDING" });
    const r1 = await roster.updateTeam(match.id, a.id, { name: "Anka 2", colorHex: "#00aa55", countryCode: "az" });
    const u1 = await undo.record({ matchId: match.id, tournamentId: tId, user, kind: "TEAM_LOOK", target: `team:${a.id}`, payload: { matchTeamId: a.id, before: r1.before, allMatches: r1.allMatches } });
    const mt = await prisma.broadcastMatchTeam.findUnique({ where: { id: a.id } });
    expect(mt).toMatchObject({ teamNameSnapshot: "Anka 2", colorHex: "#00AA55", countryCode: "AZ" });
    await expect(roster.updateTeam(match.id, a.id, { colorHex: "kirmizi" })).rejects.toMatchObject({ status: 400 });
    await wait(5);
    const r2 = await roster.updateTeam(match.id, a.id, { name: "Anka 3" });
    const u2 = await undo.record({ matchId: match.id, tournamentId: tId, user, kind: "TEAM_LOOK", target: `team:${a.id}`, payload: { matchTeamId: a.id, before: r2.before, allMatches: r2.allMatches } });
    await expect(undo.undo(match.id, u1.id, user)).rejects.toMatchObject({ code: "UNDO_NOT_LATEST" });
    const list = await undo.list(match.id, tId);
    expect(list.find((x) => x.id === u1.id).canUndo).toBe(false);
    await undo.undo(match.id, u2.id, user);
    await undo.undo(match.id, u1.id, user);
    expect(await prisma.broadcastMatchTeam.findUnique({ where: { id: a.id } })).toMatchObject({ teamNameSnapshot: "Anka", colorHex: null, countryCode: null });
  });

  test("operatör notları: eklenir, listelenir; başkasının notunu yalnız yönetici siler", async () => {
    const { match, tId } = await matchWithTeams();
    await expect(undo.addNote(match.id, tId, user, "  ")).rejects.toMatchObject({ status: 400 });
    const n = await undo.addNote(match.id, tId, { id: "op1", username: "op1" }, "Maç 2'de 7 numara geç girdi");
    expect((await undo.listNotes(match.id))[0].text).toContain("geç girdi");
    await expect(undo.deleteNote(match.id, n.id, { id: "op2", role: "BROADCAST_OPERATOR" })).rejects.toMatchObject({ status: 403 });
    await undo.deleteNote(match.id, n.id, user);
    expect(await undo.listNotes(match.id)).toHaveLength(0);
  });
});
