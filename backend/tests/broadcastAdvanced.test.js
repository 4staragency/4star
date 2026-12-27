// 2026-12-22 — anket/tahmin, sohbet oyu ayrıştırma, gelişmiş ayar temizleyicileri, Discord gönderimi (sahte fetch).
const { EventEmitter } = require("events");
const prisma = require("../lib/prisma");
const polls = require("../lib/broadcastPolls");
const chat = require("../lib/broadcastChat");
const settings = require("../lib/broadcastAdvancedSettings");

const uid = `advt-${Date.now()}`;
let tournament; let user;

beforeAll(async () => {
  user = await prisma.user.create({ data: { username: `${uid}-u`, email: `${uid}@test.4wos.local`, password: "x" } });
  const game = (await prisma.game.findFirst()) || (await prisma.game.create({ data: { name: `G ${uid}`, slug: `g-${uid}` } }));
  tournament = await prisma.tournament.create({ data: { name: `gelişmiş ayar testi ${uid}`, slug: uid, gameId: game.id, startDate: new Date() } });
});
afterAll(async () => {
  chat.stopAll();
  polls.flushPending();
  await prisma.broadcastPoll.deleteMany({ where: { tournamentId: tournament.id } });
  await prisma.tournament.delete({ where: { id: tournament.id } }).catch(() => {});
  await prisma.user.delete({ where: { id: user.id } }).catch(() => {});
});

test("sohbet komutu ayrıştırma", () => {
  expect(chat.parseVote("!oy 2", "!oy")).toBe("2");
  expect(chat.parseVote("!OY 03 harika", "!oy")).toBe("3");
  expect(chat.parseVote("!oyun 2", "!oy")).toBe(null);
  expect(chat.parseVote("selam !oy 2", "!oy")).toBe(null);
  expect(chat.parseVote("!oy", "!oy")).toBe(null);
});

test("anket: oluştur, oy (kişi başı bir, değiştirilebilir), ekrana al, kapat", async () => {
  await expect(polls.create(tournament.id, { question: "Kim?", options: ["A"] }, user.id)).rejects.toThrow(/En az 2/);
  const p = await polls.create(tournament.id, { question: "En iyi takım?", options: ["Alfa", "Beta", ""], onScreen: true }, user.id);
  expect(p.options.map((o) => o.key)).toEqual(["1", "2"]);
  expect(p.onScreen).toBe(true);
  expect(await polls.vote(p.id, "tw:ali", "1", "TWITCH")).toBe(true);
  expect(await polls.vote(p.id, "tw:ali", "2", "TWITCH")).toBe(true); // değiştirdi
  expect(await polls.vote(p.id, "u:1", "2", "WEB")).toBe(true);
  expect(await polls.vote(p.id, "u:2", "9", "WEB")).toBe(false); // seçenek yok
  const cur = await polls.current(tournament.id);
  expect(cur.total).toBe(2);
  expect(cur.options.find((o) => o.key === "2").votes).toBe(2);
  expect(cur.options.find((o) => o.key === "2").percent).toBe(100);
  const p2 = await polls.create(tournament.id, { question: "İkinci?", options: ["E", "H"], onScreen: true }, user.id);
  expect((await polls.current(tournament.id)).id).toBe(p2.id); // ekranda yalnız bir anket
  const closed = await polls.close(p.id);
  expect(closed.status).toBe("CLOSED");
  expect(await polls.vote(p.id, "tw:veli", "1", "TWITCH")).toBe(false);
});

test("Twitch anonim IRC: oy mesajlarını okur, PING'e cevap verir", () => {
  const sock = new EventEmitter();
  sock.written = [];
  sock.setEncoding = () => {};
  sock.write = (s) => sock.written.push(s);
  sock.end = () => {}; sock.destroy = () => {};
  const got = [];
  const r = chat.startTwitch("kanal", (who, msg) => got.push([who, msg]), { connect: () => sock });
  sock.emit("secureConnect");
  expect(sock.written[0]).toMatch(/NICK justinfan\d+\r\nJOIN #kanal/);
  sock.emit("data", "PING :tmi.twitch.tv\r\n:Ali!ali@ali.tmi.twitch.tv PRIVMSG #kanal :!oy 2\r\n:ve");
  sock.emit("data", "li!v@v PRIVMSG #kanal :merhaba\r\n");
  expect(sock.written).toContain("PONG :tmi.twitch.tv\r\n");
  expect(got).toEqual([["ali", "!oy 2"], ["veli", "merhaba"]]);
  r.stop();
});

test("YouTube: anahtar yoksa dürüstçe çalışmaz", () => {
  const r = chat.startYouTube("abc", () => {}, { key: "" });
  expect(r.unavailable).toMatch(/YOUTUBE_API_KEY/);
});

test("gelişmiş ayar temizleyicileri sınırları uygular", () => {
  const b = settings.KINDS.brand.clean({ primary: "#00ff00", dark: "kırmızı", font: "Comic Sans" });
  expect(b.primary.toLowerCase()).toBe("#00ff00");
  expect(b.dark).not.toBe("kırmızı");
  const s = settings.KINDS.stinger.clean({ durationMs: 99999, style: "x", logoUrl: "javascript:alert(1)" });
  expect(s.durationMs).toBeLessThanOrEqual(1500);
  expect(["slash", "wipe", "zoom"]).toContain(s.style);
  expect(s.logoUrl || null).toBe(null);
  const t = settings.KINDS.ticker.clean({ items: Array(40).fill("a".repeat(300)), speed: 5 });
  expect(t.items.length).toBeLessThanOrEqual(20);
  expect(t.items[0].length).toBeLessThanOrEqual(140);
  expect(t.speed).toBeGreaterThanOrEqual(30);
});
