// 2026-12-16 — "Yayın başlıyor" arka plan videosu (kullanıcı: "yayın başlayana kadar bir şeyler oynasın").
const prisma = require("../lib/prisma");
const options = require("../lib/broadcastOptions");
const media = require("../lib/broadcastMedia");
const realtime = require("../lib/broadcastRealtime");

const uid = (p) => `${p}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
async function makeTournament() {
  const gameId = uid("game");
  await prisma.game.create({ data: { id: gameId, name: gameId, slug: gameId } });
  const id = uid("t");
  await prisma.tournament.create({ data: { id, name: id, slug: id, gameId, startDate: new Date() } });
  return id;
}
afterAll(async () => { await prisma.$disconnect(); });

test("video adresi, karartma ve ses kuralları", async () => {
  const tId = await makeTournament();
  expect((await options.get(tId))).toMatchObject({ startingVideoUrl: null, startingVideoDim: 55, startingVideoSound: false });
  const url = "/uploads/videos/vid_1_abc.mp4";
  const { after } = await options.update(tId, { startingVideoUrl: url, startingVideoDim: 30, startingVideoSound: true });
  expect(after).toMatchObject({ startingVideoUrl: url, startingVideoDim: 30, startingVideoSound: true });
  await expect(options.update(tId, { startingVideoUrl: "http://x.com/a.mp4" })).rejects.toMatchObject({ status: 400 });
  await expect(options.update(tId, { startingVideoUrl: "/uploads/images/a.png" })).rejects.toMatchObject({ status: 400 });
  await expect(options.update(tId, { startingVideoUrl: "/uploads/videos/../.env.mp4" })).rejects.toMatchObject({ status: 400 });
  await expect(options.update(tId, { startingVideoDim: 91 })).rejects.toMatchObject({ status: 400 });
  await expect(options.update(tId, { startingVideoDim: -1 })).rejects.toMatchObject({ status: 400 });
  expect((await options.update(tId, { startingVideoUrl: "https://cdn.ornek.com/tanitim.webm?v=2" })).after.startingVideoUrl).toBe("https://cdn.ornek.com/tanitim.webm?v=2");
  expect((await options.update(tId, { startingVideoUrl: null })).after.startingVideoUrl).toBeNull();
});

test("yayın başlıyor ekranı: yazılar, şerit, sponsorlar, sosyal hesaplar, bölümler", async () => {
  const tId = await makeTournament();
  const def = (await options.get(tId)).startingScreen;
  expect(def).toMatchObject({ title: "", ticker: [], sponsors: [], socials: [], sponsorSeconds: 8 });
  expect(Object.values(def.show).every(Boolean)).toBe(true);

  const logo = `/uploads/images/img_${Date.now()}_sp.png`;
  const { after } = await options.update(tId, { startingScreen: {
    title: "  FİNAL\n GÜNÜ ", subtitle: "Ödül havuzu 50.000 TL", hashtag: "#4WOSFinal",
    ticker: ["Çekiliş saat 21:00'de", "", "Kurallar sitede"],
    sponsors: [{ name: "Örnek Enerji", logoUrl: logo }, { name: "", logoUrl: null }],
    socials: [{ platform: "youtube", handle: "@4wos" }, { platform: "KICK", handle: "" }],
    sponsorSeconds: 5, show: { clock: false, marquee: false, bilinmeyen: false },
  } });
  const s = after.startingScreen;
  expect(s.title).toBe("FİNAL GÜNÜ"); // satır sonu/boşluk temizlenir
  expect(s.ticker).toEqual(["Çekiliş saat 21:00'de", "Kurallar sitede"]); // boş satır atılır
  expect(s.sponsors).toEqual([{ name: "Örnek Enerji", logoUrl: logo }]);
  expect(s.socials).toEqual([{ platform: "YOUTUBE", handle: "@4wos" }]);
  expect(s.show).toMatchObject({ clock: false, marquee: false, program: true });
  expect(s.show.bilinmeyen).toBeUndefined();
  expect(await media.isReferenced(logo)).toBe(true); // sponsor logosu kullanımda sayılır

  const bad = [
    { title: "x".repeat(41) }, { ticker: Array(11).fill("a") }, { ticker: ["a".repeat(141)] },
    { sponsors: Array(9).fill({ name: "a" }) }, { sponsors: [{ name: "a", logoUrl: "javascript:alert(1)" }] },
    { socials: [{ platform: "MYSPACE", handle: "a" }] }, { sponsorSeconds: 2 }, { title: 5 },
  ];
  for (const b of bad) await expect(options.update(tId, { startingScreen: b })).rejects.toMatchObject({ status: 400 });

  const m = await prisma.broadcastMatch.create({ data: { tournamentId: tId, matchNo: 1, status: "PENDING" } });
  const payload = await realtime.buildLiveStatePayload(m.id);
  expect(payload.startingScreen).toMatchObject({ title: "FİNAL GÜNÜ", hashtag: "#4WOSFinal" });
});

test("video kullanımda sayılır; OBS verisinde tema ile gider", async () => {
  const tId = await makeTournament();
  const url = `/uploads/videos/vid_${Date.now()}_t.webm`;
  expect(await media.isReferenced(url)).toBe(false);
  await options.update(tId, { startingVideoUrl: url });
  expect(await media.isReferenced(url)).toBe(true);
  const m = await prisma.broadcastMatch.create({ data: { tournamentId: tId, matchNo: 1, status: "PENDING" } });
  const payload = await realtime.buildLiveStatePayload(m.id);
  expect(payload.theme).toMatchObject({ startingVideoUrl: url, startingVideoDim: 55, startingVideoSound: false });
});
