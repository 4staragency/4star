// 4WOS yayın motoru — slot tablosu (2026-12-20).
//
// Kullanıcı: "1'den 25'e kadar slotlar olacak, birinci slota Anka takımı girecek; slotları odaya
// paylaşma özelliği olsun. Gizli turnuvada odaya paylaşma olmasın, Discord ve WhatsApp'a aktarılsın."
//
//  - Tablo TURNUVAYA bağlıdır: bir kez doldurulur, sonradan açılan her maça aynı düzen gelir
//    (applyToMatch). Slot no = oyundaki takım numarası; gözlemci ekrandaki numarayı buradan eşler.
//  - Tabloda yalnız kimlik durur. Ad/logo okunurken çözülür: kayıtsız takımda BroadcastGuestTeam,
//    site takımında yayındaki son görünüm (operatör adını/logosunu yayın için değiştirmiş olabilir),
//    o da yoksa sitedeki Team.
//  - Odaya giden liste (sharedJson) anlık görüntüdür; tablo sonra değişirse panel uyarır.
//  - Discord webhook adresi bir gizli anahtardır: şifreli saklanır, hiçbir yanıtta dönmez.
const prisma = require("./prisma");
const { BroadcastScoreEngineError: E } = require("./broadcastScoreEngine");
const { encryptField, decryptField } = require("./crypto");

const SLOT_COUNT = 25;
const clean = (s, max) => (typeof s === "string" ? s.replace(/[\u0000-\u001f]/g, "").trim().slice(0, max) : "");
const parse = (j) => { try { const v = JSON.parse(j || "[]"); return Array.isArray(v) ? v : []; } catch { return []; } };

async function loadTournament(tournamentId) {
  const t = await prisma.tournament.findUnique({ where: { id: tournamentId }, select: { id: true, name: true, banner: true, broadcastOnly: true, organizationId: true } });
  if (!t) throw new E(404, "Turnuva bulunamadı");
  return t;
}

// entries [{slotNo, teamId, guest}] → [{slotNo, teamId, guest, name, tag, logoUrl, colorHex, countryCode}]
// Silinmiş takım listeden düşer.
async function resolveEntries(tournamentId, entries) {
  if (!entries.length) return [];
  const siteIds = entries.filter((e) => !e.guest).map((e) => e.teamId);
  const guestIds = entries.filter((e) => e.guest).map((e) => e.teamId);
  const [guests, teams, snaps] = await Promise.all([
    guestIds.length ? prisma.broadcastGuestTeam.findMany({ where: { id: { in: guestIds }, tournamentId } }) : [],
    siteIds.length ? prisma.team.findMany({ where: { id: { in: siteIds } }, select: { id: true, name: true, tag: true, logo: true } }) : [],
    siteIds.length
      ? prisma.broadcastMatchTeam.findMany({
          where: { teamId: { in: siteIds }, guest: false, broadcastMatch: { tournamentId } },
          orderBy: { createdAt: "asc" }, // en yenisi sona gelir, Map'te o kalır
          select: { teamId: true, teamNameSnapshot: true, tagSnapshot: true, logoUrlSnapshot: true, colorHex: true, countryCode: true },
        })
      : [],
  ]);
  const look = new Map();
  for (const g of guests) look.set(g.id, { name: g.name, tag: g.tag, logoUrl: g.logoUrl, colorHex: g.colorHex, countryCode: g.countryCode });
  const snapBy = new Map(snaps.map((s) => [s.teamId, s]));
  for (const t of teams) {
    const s = snapBy.get(t.id);
    look.set(t.id, s
      ? { name: s.teamNameSnapshot, tag: s.tagSnapshot, logoUrl: s.logoUrlSnapshot, colorHex: s.colorHex, countryCode: s.countryCode }
      : { name: t.name, tag: t.tag || null, logoUrl: t.logo || null, colorHex: null, countryCode: null });
  }
  return entries.filter((e) => look.has(e.teamId)).map((e) => ({ ...e, ...look.get(e.teamId) })).sort((a, b) => a.slotNo - b.slotNo);
}

const publicRow = (r) => ({ slotNo: r.slotNo, teamId: r.teamId, name: r.name, tag: r.tag || null, logoUrl: r.logoUrl || null });
const sig = (rows) => JSON.stringify(rows.map((r) => [r.slotNo, r.teamId, r.name, r.tag || null, r.logoUrl || null]));

const boardRow = (tournamentId) => prisma.broadcastSlotBoard.findUnique({ where: { tournamentId } });

async function get(tournamentId) {
  const t = await loadTournament(tournamentId);
  const b = await boardRow(tournamentId);
  const slots = await resolveEntries(tournamentId, parse(b?.slotsJson));
  return {
    slotCount: SLOT_COUNT,
    slots,
    revision: b?.revision || 0,
    broadcastOnly: t.broadcastOnly,
    tournamentName: t.name,
    canShareToRoom: false, // 4WOS'ta oda yok
    shared: b?.sharedJson ? { at: b.sharedAt, by: b.sharedBy, changed: sig(slots.map(publicRow)) !== sig(parse(b.sharedJson)) } : null,
    discord: { configured: !!b?.discordWebhookEnc, sentAt: b?.discordSentAt || null },
  };
}

// Gelen düzeni doğrular: slot 1-25 ve tekil, takım tekil, takım gerçekten var.
async function cleanEntries(tournamentId, list) {
  if (!Array.isArray(list)) throw new E(400, "Slot listesi geçersiz");
  if (list.length > SLOT_COUNT) throw new E(400, `En fazla ${SLOT_COUNT} slot olabilir`);
  const out = [];
  const bySlot = new Set();
  const byTeam = new Set();
  for (const r of list) {
    const slotNo = Number(r?.slotNo);
    if (!Number.isInteger(slotNo) || slotNo < 1 || slotNo > SLOT_COUNT) throw new E(400, `Slot numarası 1-${SLOT_COUNT} arası olmalı`);
    const teamId = clean(r.teamId, 80);
    if (!teamId) throw new E(400, `Slot ${slotNo}: takım seçilmedi`);
    if (bySlot.has(slotNo)) throw new E(409, `Slot ${slotNo} iki takıma birden verilemez`, "SLOT_TAKEN");
    if (byTeam.has(teamId)) throw new E(409, "Aynı takım iki slota konulamaz", "TEAM_TWICE");
    bySlot.add(slotNo);
    byTeam.add(teamId);
    out.push({ slotNo, teamId, guest: !!r.guest });
  }
  const resolved = await resolveEntries(tournamentId, out);
  if (resolved.length !== out.length) {
    const ok = new Set(resolved.map((r) => r.teamId));
    throw new E(404, `Slot ${out.find((e) => !ok.has(e.teamId)).slotNo}: takım bulunamadı`);
  }
  return out.sort((a, b) => a.slotNo - b.slotNo);
}

async function write(tournamentId, entries, revision) {
  await prisma.broadcastSlotBoard.upsert({ where: { tournamentId }, update: {}, create: { tournamentId } });
  const r = await prisma.broadcastSlotBoard.updateMany({
    where: { tournamentId, revision: Number(revision) || 0 },
    data: { slotsJson: JSON.stringify(entries), revision: { increment: 1 } },
  });
  if (r.count === 0) throw new E(409, "Slotlar bu sırada başka bir yerden değişti. Güncel tablo yüklendi, değişikliği tekrar yapın.", "SLOTS_STALE");
}

async function save(tournamentId, body) {
  await loadTournament(tournamentId);
  const before = parse((await boardRow(tournamentId))?.slotsJson);
  const entries = await cleanEntries(tournamentId, body?.slots);
  await write(tournamentId, entries, body?.revision);
  return { before, after: entries, board: await get(tournamentId) };
}

// Siteye kayıtlı olmayan takım oluşturur ve doğrudan slota koyar.
async function addOwnTeam(tournamentId, body, userId) {
  await loadTournament(tournamentId);
  const { cleanLogo } = require("./broadcastRoster");
  const slotNo = Number(body?.slotNo);
  if (!Number.isInteger(slotNo) || slotNo < 1 || slotNo > SLOT_COUNT) throw new E(400, `Slot numarası 1-${SLOT_COUNT} arası olmalı`);
  const name = clean(body?.name, 60);
  if (!name) throw new E(400, "Takım adı zorunlu");
  const logoUrl = cleanLogo(body?.logoUrl ?? null) || null;
  const row = await boardRow(tournamentId);
  const cur = parse(row?.slotsJson);
  if (cur.some((e) => e.slotNo === slotNo)) throw new E(409, `Slot ${slotNo} dolu`, "SLOT_TAKEN");
  if ((row?.revision || 0) !== (Number(body?.revision) || 0)) throw new E(409, "Slotlar bu sırada başka bir yerden değişti. Güncel tablo yüklendi, değişikliği tekrar yapın.", "SLOTS_STALE");
  const team = await prisma.broadcastGuestTeam.create({ data: { tournamentId, name, tag: clean(body?.tag, 12).replace(/\s+/g, "") || null, logoUrl, createdBy: userId || null } });
  try {
    await write(tournamentId, [...cur, { slotNo, teamId: team.id, guest: true }].sort((a, b) => a.slotNo - b.slotNo), row?.revision || 0);
  } catch (e) {
    await prisma.broadcastGuestTeam.delete({ where: { id: team.id } }).catch(() => {});
    throw e;
  }
  return { team, board: await get(tournamentId) };
}

// Takım seçme listesi: turnuvaya kayıtlılar + bu turnuvanın kendi takımları + sitede arama.
const norm = (s) => String(s || "").toLocaleLowerCase("tr").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ı/g, "i");
async function teamChoices(tournamentId, q) {
  const query = norm(clean(q, 40));
  const match = (t) => !query || norm(t.name).includes(query) || norm(t.tag).includes(query);
  const [regs, guests, all] = await Promise.all([
    Promise.resolve([]), // 4WOS'ta turnuva kaydı yok; takımlar şirketin takım listesinden seçilir
    prisma.broadcastGuestTeam.findMany({ where: { tournamentId }, orderBy: { name: "asc" }, select: { id: true, name: true, tag: true, logoUrl: true } }),
    prisma.team.findMany({ where: { isActive: true }, select: { id: true, name: true, tag: true, logo: true }, orderBy: { name: "asc" }, take: 5000 }),
  ]);
  const site = (t) => ({ teamId: t.id, guest: false, name: t.name, tag: t.tag || null, logoUrl: t.logo || null });
  const registered = [...new Map(regs.filter((r) => r.team).map((r) => [r.team.id, r.team])).values()];
  const regIds = new Set(registered.map((t) => t.id));
  return {
    registered: registered.filter(match).map(site),
    own: guests.filter(match).map((g) => ({ teamId: g.id, guest: true, name: g.name, tag: g.tag, logoUrl: g.logoUrl })),
    site: all.filter((t) => !regIds.has(t.id) && match(t)).slice(0, 40).map(site),
  };
}

// Seçili maçtaki numaralar → tablo (elle kurulmuş bir maçtan başlamak için).
async function importFromMatch(tournamentId, matchId, revision) {
  const m = await prisma.broadcastMatch.findFirst({ where: { id: matchId, tournamentId }, include: { teams: { select: { teamId: true, guest: true, slotNo: true } } } });
  if (!m) throw new E(404, "Maç bulunamadı");
  const list = m.teams.filter((t) => t.slotNo >= 1 && t.slotNo <= SLOT_COUNT).map((t) => ({ slotNo: t.slotNo, teamId: t.teamId, guest: t.guest }));
  if (!list.length) throw new E(400, "Bu maçta 1-25 arası numarası olan takım yok");
  return save(tournamentId, { slots: list, revision });
}

// Tabloyu maça uygular. Puana ve oyuncu istatistiğine dokunmaz; maçtan takım ÇIKARMAZ:
// tabloda olmayan takım maçta kalır, numarası tabloda başkasına verilmişse numarasız olur.
// Yeni eklenen takımın oyuncuları turnuvanın en son maçındaki kadrosundan gelir.
async function applyToMatch(matchId) {
  const match = await prisma.broadcastMatch.findUnique({ where: { id: matchId }, select: { id: true, matchNo: true, tournamentId: true, status: true } });
  if (!match) throw new E(404, "Maç bulunamadı");
  if (["FINALIZING", "FINALIZED", "CANCELLED"].includes(match.status)) throw new E(409, "Kesinleşmiş ya da iptal edilmiş maçın slotları değiştirilemez", "MATCH_ALREADY_FINALIZED");
  const rows = await resolveEntries(match.tournamentId, parse((await boardRow(match.tournamentId))?.slotsJson));
  const result = { tournamentId: match.tournamentId, matchNo: match.matchNo, added: 0, moved: 0, unnumbered: [], total: rows.length };
  if (!rows.length) return result;
  const prev = await prisma.broadcastMatchTeam.findMany({
    where: { teamId: { in: rows.map((r) => r.teamId) }, broadcastMatchId: { not: matchId }, broadcastMatch: { tournamentId: match.tournamentId } },
    orderBy: { createdAt: "asc" },
    include: { players: { select: { nickname: true, userId: true, photoUrl: true }, orderBy: { createdAt: "asc" } } },
  });
  const lastRoster = new Map();
  for (const p of prev) if (p.players.length) lastRoster.set(p.teamId, p.players);

  await prisma.$transaction(async (tx) => {
    const cur = await tx.broadcastMatchTeam.findMany({ where: { broadcastMatchId: matchId }, select: { id: true, teamId: true, slotNo: true, teamNameSnapshot: true } });
    const byTeam = new Map(cur.map((c) => [c.teamId, c]));
    const wantTeam = new Set(rows.map((r) => r.teamId));
    const wantSlot = new Set(rows.map((r) => r.slotNo));
    for (const c of cur) {
      if (wantTeam.has(c.teamId) || !wantSlot.has(c.slotNo)) continue;
      await tx.broadcastMatchTeam.update({ where: { id: c.id }, data: { slotNo: 0 } });
      result.unnumbered.push(c.teamNameSnapshot);
    }
    for (const r of rows) {
      const have = byTeam.get(r.teamId);
      if (have) {
        if (have.slotNo !== r.slotNo) { await tx.broadcastMatchTeam.update({ where: { id: have.id }, data: { slotNo: r.slotNo } }); result.moved++; }
        continue;
      }
      const mt = await tx.broadcastMatchTeam.create({
        data: { broadcastMatchId: matchId, teamId: r.teamId, guest: r.guest, slotNo: r.slotNo, teamNameSnapshot: r.name, tagSnapshot: r.tag, logoUrlSnapshot: r.logoUrl, colorHex: r.colorHex, countryCode: r.countryCode },
      });
      for (const p of lastRoster.get(r.teamId) || []) {
        await tx.broadcastMatchPlayer.create({ data: { broadcastMatchId: matchId, broadcastMatchTeamId: mt.id, nickname: p.nickname, userId: p.userId, photoUrl: p.photoUrl } });
      }
      result.added++;
    }
  }, { timeout: 20000 });
  return result;
}

// Yeni açılan maç: tablo boşsa hiçbir şey olmaz, hata maç oluşturmayı bozmaz.
async function applyToNewMatch(matchId) {
  try { return await applyToMatch(matchId); } catch (e) { require("./logger").error(`[slot] yeni maça uygulanamadı: ${e.message}`); return null; }
}

// ── Discord / WhatsApp ─────────────────────────────────────────────────────
// Yalnız Discord'un kendi webhook adresi kabul edilir (sunucu başka bir adrese istek atmasın).
const WEBHOOK_RE = /^https:\/\/(?:(?:ptb|canary)\.)?discord(?:app)?\.com\/api\/(?:v\d{1,2}\/)?webhooks\/\d{5,25}\/[A-Za-z0-9_-]{20,200}$/;

async function setDiscord(tournamentId, url) {
  await loadTournament(tournamentId);
  const s = clean(url, 400);
  if (s && !WEBHOOK_RE.test(s)) throw new E(400, "Bu bir Discord webhook adresi değil. Adres https://discord.com/api/webhooks/ ile başlamalı.", "WEBHOOK_INVALID");
  const data = { discordWebhookEnc: s ? encryptField(s) : null, ...(s ? {} : { discordSentAt: null }) };
  await prisma.broadcastSlotBoard.upsert({ where: { tournamentId }, update: data, create: { tournamentId, ...data } });
  return get(tournamentId);
}

const mdEscape = (s) => String(s).replace(/([\\*_~`|>[\]()#@<-])/g, "\\$1");

async function sendDiscord(tournamentId, fetchImpl = global.fetch) {
  const t = await loadTournament(tournamentId);
  const b = await boardRow(tournamentId);
  if (!b?.discordWebhookEnc) throw new E(400, "Önce Discord kanalının webhook adresini kaydedin", "WEBHOOK_MISSING");
  const rows = await resolveEntries(tournamentId, parse(b.slotsJson));
  if (!rows.length) throw new E(400, "Önce slotlara takım yerleştirin");
  const lines = rows.map((r) => `\`${String(r.slotNo).padStart(2, " ")}\`  **${mdEscape(r.name)}**${r.tag ? `  ${mdEscape(r.tag)}` : ""}`);
  let res;
  try {
    res = await fetchImpl(decryptField(b.discordWebhookEnc), {
      method: "POST",
      redirect: "error",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(10000),
      body: JSON.stringify({
        allowed_mentions: { parse: [] },
        embeds: [{ title: `${t.name} · Slot listesi`.slice(0, 250), description: lines.join("\n").slice(0, 4000), color: 0xd80016, footer: { text: `${rows.length} takım` }, timestamp: new Date().toISOString() }],
      }),
    });
  } catch { throw new E(502, "Discord'a ulaşılamadı. Biraz sonra tekrar deneyin.", "DISCORD_UNREACHABLE"); }
  if (res.status === 401 || res.status === 404) throw new E(400, "Bu webhook Discord'da silinmiş ya da geçersiz. Yeni bir webhook adresi kaydedin.", "WEBHOOK_INVALID");
  if (res.status === 429) throw new E(429, "Discord çok sık gönderim nedeniyle bekletiyor. Biraz sonra tekrar deneyin.", "DISCORD_RATE_LIMIT");
  if (!res.ok) throw new E(502, `Discord mesajı kabul etmedi (kod ${res.status})`, "DISCORD_ERROR");
  await prisma.broadcastSlotBoard.update({ where: { tournamentId }, data: { discordSentAt: new Date() } });
  return { sent: rows.length, board: await get(tournamentId) };
}

// ── Yalnız yayın turnuvası ─────────────────────────────────────────────────
async function createHidden({ name, logoUrl, organizationId }) {
  const { cleanLogo } = require("./broadcastRoster");
  const n = clean(name, 100);
  if (n.length < 3) throw new E(400, "Turnuva adı en az 3 harf olmalı");
  const game = (await prisma.game.findFirst({ where: { name: { contains: "PUBG Mobile" } }, select: { id: true } })) || (await prisma.game.findFirst({ select: { id: true } }));
  if (!game) throw new E(400, "Sitede tanımlı oyun yok");
  return prisma.tournament.create({
    data: {
      name: n,
      slug: `yayin-${require("crypto").randomUUID()}`,
      gameId: game.id,
      organizationId: organizationId || null,
      banner: cleanLogo(logoUrl ?? null) || null, // yayın ekranlarının turnuva logosu
      broadcastOnly: true,
      status: "ONGOING", // kayıt açık durumu değil → kimse kaydolamaz
      startDate: new Date(),
    },
    select: { id: true, name: true, banner: true, status: true, broadcastOnly: true, organizationId: true },
  });
}

async function hiddenOnly(tournamentId) {
  const t = await loadTournament(tournamentId);
  if (!t.broadcastOnly) throw new E(409, "Bu işlem yalnız yayın turnuvalarında yapılır", "NOT_BROADCAST_ONLY");
  return t;
}

async function updateHidden(tournamentId, body) {
  const { cleanLogo } = require("./broadcastRoster");
  const t = await hiddenOnly(tournamentId);
  const data = {};
  if (body.name !== undefined) {
    data.name = clean(body.name, 100);
    if (data.name.length < 3) throw new E(400, "Turnuva adı en az 3 harf olmalı");
  }
  if (body.logoUrl !== undefined) data.banner = cleanLogo(body.logoUrl);
  if (!Object.keys(data).length) throw new E(400, "Değişiklik yok");
  const r = await prisma.tournament.update({ where: { id: tournamentId }, data, select: { id: true, name: true, banner: true, broadcastOnly: true } });
  if (data.banner !== undefined && t.banner && t.banner !== data.banner) require("./broadcastMedia").releaseLater(t.banner);
  return r;
}

async function removeHidden(tournamentId, confirmName) {
  const t = await hiddenOnly(tournamentId);
  if (clean(confirmName, 100) !== t.name) throw new E(400, "Silmek için turnuva adını aynen yazın");
  const live = await prisma.broadcastMatch.count({ where: { tournamentId, status: { in: ["LIVE", "PAUSED", "FINALIZING"] } } });
  if (live) throw new E(409, "Bu turnuvada canlı maç var. Önce maçı bitirin.", "MATCH_LIVE");
  // gizli turnuvada site takım toplamlarına hiç yazılmaz (finalizeMatch) → geri alınacak bir şey yok
  await prisma.$transaction([
    prisma.broadcastSlotBoard.deleteMany({ where: { tournamentId } }),
    prisma.broadcastGuestTeam.deleteMany({ where: { tournamentId } }),
    prisma.tournament.delete({ where: { id: tournamentId } }),
  ]);
  if (t.banner) require("./broadcastMedia").releaseLater(t.banner);
  return t;
}

module.exports = { WEBHOOK_RE, SLOT_COUNT, get, save, addOwnTeam, teamChoices, importFromMatch, applyToMatch, applyToNewMatch, setDiscord, sendDiscord, createHidden, updateHidden, removeHidden };
