// 4WOS yayın motoru — maç kadrosu düzenleme (2026-12-15).
//
// Kullanıcı: "takımların ismi, logosu değiştirilebilsin; oyuncuya başka oyuncu
// atanabilsin; siteye hiç kayıt olmamış takımlarla, yalnız yayın motorunu
// kullanarak sıfırdan kurabilelim."
//
//  - Misafir takım (BroadcastGuestTeam): siteye kayıtlı Team/kullanıcı gerekmez.
//    Maça BroadcastMatchTeam(teamId = misafir id, guest = true) olarak eklenir.
//  - Takım adı/etiketi/logosu: maçtaki anlık görüntü (snapshot) değişir; istenirse
//    turnuvanın TÜM maçlarında aynı takımın görüntüsü de (yalnız görünüm alanları —
//    puan/sıra hiç değişmez). Kesinleşmiş (FINALIZED) maçlar dahil görüntü
//    güncellenir: ad düzeltmesi skor değildir.
//  - Oyuncu: ad değişir (başka kişi atanır), başka takıma taşınır, silinir. Puanı
//    olan (kill/olay) oyuncu taşınamaz/silinemez — skor geçmişi bozulmasın.
//  - Takım silme ve "kadroyu temizle": yalnız o takım/maç için skor olayı yoksa.
//  - Sitedeki Team kaydına ASLA yazılmaz (yayın görüntüsü ayrı).
const prisma = require("./prisma");
const { BroadcastScoreEngineError: E } = require("./broadcastScoreEngine");
const media = require("./broadcastMedia"); // 2026-12-15 (f4) — kullanılmayan eski görseli sil

const clean = (s, max) => (typeof s === "string" ? s.replace(/[\u0000-\u001f]/g, "").trim().slice(0, max) : "");

// Logo yalnız kendi yüklememiz ya da https adresi olabilir (OBS <img src>).
function cleanLogo(v) {
  if (v === null || v === "") return null;
  if (typeof v !== "string") return undefined;
  const s = v.trim();
  if (/^\/uploads\/images\/[A-Za-z0-9._-]+$/.test(s)) return s;
  if (/^https:\/\/[^\s"'<>]{4,500}$/.test(s)) return s;
  throw new E(400, "Logo adresi geçersiz (yükleyin ya da https:// ile başlayan adres girin)");
}

// 2026-12-15 (e2) — takım rengi #RRGGBB
function cleanColor(v) {
  if (v === null || v === "") return null;
  if (typeof v !== "string" || !/^#[0-9a-fA-F]{6}$/.test(v.trim())) throw new E(400, "Renk #RRGGBB biçiminde olmalı");
  return v.trim().toUpperCase();
}

function cleanTag(v) {
  const t = clean(v, 12).replace(/\s+/g, "");
  return t || null;
}

function slotOf(v) {
  if (v === undefined || v === null || v === "") return undefined;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1 || n > 64) throw new E(400, "Takım numarası (slot) 1-64 arası olmalı");
  return n;
}

async function loadMatch(matchId) {
  const m = await prisma.broadcastMatch.findUnique({ where: { id: matchId }, select: { id: true, tournamentId: true, status: true } });
  if (!m) throw new E(404, "Maç bulunamadı");
  return m;
}

async function assertSlotFree(matchId, slotNo, exceptId) {
  if (!slotNo) return;
  const other = await prisma.broadcastMatchTeam.findFirst({ where: { broadcastMatchId: matchId, slotNo, ...(exceptId ? { id: { not: exceptId } } : {}) }, select: { teamNameSnapshot: true } });
  if (other) throw new E(409, `${slotNo} numarası bu maçta zaten "${other.teamNameSnapshot}" takımında`, "SLOT_TAKEN");
}

function cleanNicknames(list) {
  const out = [];
  for (const n of Array.isArray(list) ? list : []) {
    const s = clean(n, 40);
    if (s && !out.some((x) => x.toLowerCase() === s.toLowerCase())) out.push(s);
  }
  if (out.length > 8) throw new E(400, "Bir takımda en fazla 8 oyuncu girilebilir");
  return out;
}

// Yeni misafir takım (ya da turnuvadaki mevcut misafir takımın) maça eklenmesi.
async function addGuestTeam(matchId, body, userId) {
  const match = await loadMatch(matchId);
  const slotNo = slotOf(body.slotNo);
  await assertSlotFree(matchId, slotNo);
  let guest;
  if (body.guestTeamId) {
    guest = await prisma.broadcastGuestTeam.findFirst({ where: { id: String(body.guestTeamId), tournamentId: match.tournamentId } });
    if (!guest) throw new E(404, "Bu turnuvada böyle bir takım yok");
  } else {
    const name = clean(body.name, 60);
    if (!name) throw new E(400, "Takım adı zorunlu");
    const logoUrl = cleanLogo(body.logoUrl);
    guest = await prisma.broadcastGuestTeam.create({
      data: { tournamentId: match.tournamentId, name, tag: cleanTag(body.tag), logoUrl: logoUrl || null, countryCode: clean(body.countryCode, 3).toUpperCase() || null, colorHex: body.colorHex ? cleanColor(body.colorHex) : null, createdBy: userId || null },
    });
  }
  const exists = await prisma.broadcastMatchTeam.findFirst({ where: { broadcastMatchId: matchId, teamId: guest.id } });
  if (exists) throw new E(400, "Bu takım maça zaten eklenmiş");
  const nicks = cleanNicknames(body.players);
  return prisma.$transaction(async (tx) => {
    const mt = await tx.broadcastMatchTeam.create({
      data: { broadcastMatchId: matchId, teamId: guest.id, guest: true, slotNo: slotNo || 0, teamNameSnapshot: guest.name, tagSnapshot: guest.tag, logoUrlSnapshot: guest.logoUrl, countryCode: guest.countryCode, colorHex: guest.colorHex },
    });
    for (const nickname of nicks) await tx.broadcastMatchPlayer.create({ data: { broadcastMatchId: matchId, broadcastMatchTeamId: mt.id, nickname } });
    return { matchTeam: mt, guestTeam: guest, players: nicks.length };
  });
}

// Takımın görünümünü (ad/etiket/logo/ülke) ve bu maçtaki numarasını değiştirir.
async function updateTeam(matchId, matchTeamId, body) {
  const match = await loadMatch(matchId);
  const mt = await prisma.broadcastMatchTeam.findFirst({ where: { id: matchTeamId, broadcastMatchId: matchId } });
  if (!mt) throw new E(404, "Takım bu maçta bulunamadı");
  const look = {};
  if (body.name !== undefined) {
    const n = clean(body.name, 60);
    if (!n) throw new E(400, "Takım adı boş olamaz");
    look.teamNameSnapshot = n;
  }
  if (body.tag !== undefined) look.tagSnapshot = cleanTag(body.tag);
  if (body.logoUrl !== undefined) look.logoUrlSnapshot = cleanLogo(body.logoUrl);
  if (body.countryCode !== undefined) look.countryCode = clean(body.countryCode, 3).toUpperCase() || null;
  if (body.colorHex !== undefined) look.colorHex = cleanColor(body.colorHex);
  const slotNo = slotOf(body.slotNo);
  if (slotNo !== undefined) await assertSlotFree(matchId, slotNo, mt.id);
  const allMatches = body.allMatches !== false;

  const changedMatches = new Set([matchId]);
  await prisma.$transaction(async (tx) => {
    await tx.broadcastMatchTeam.update({ where: { id: mt.id }, data: { ...look, ...(slotNo !== undefined ? { slotNo } : {}) } });
    if (allMatches && Object.keys(look).length) {
      const others = await tx.broadcastMatchTeam.findMany({ where: { teamId: mt.teamId, id: { not: mt.id }, broadcastMatch: { tournamentId: match.tournamentId } }, select: { id: true, broadcastMatchId: true } });
      for (const o of others) {
        await tx.broadcastMatchTeam.update({ where: { id: o.id }, data: look });
        changedMatches.add(o.broadcastMatchId);
      }
    }
    if (mt.guest && Object.keys(look).length) {
      await tx.broadcastGuestTeam.updateMany({
        where: { id: mt.teamId },
        data: {
          ...(look.teamNameSnapshot !== undefined ? { name: look.teamNameSnapshot } : {}),
          ...(look.tagSnapshot !== undefined ? { tag: look.tagSnapshot } : {}),
          ...(look.logoUrlSnapshot !== undefined ? { logoUrl: look.logoUrlSnapshot } : {}),
          ...(look.countryCode !== undefined ? { countryCode: look.countryCode } : {}),
          ...(look.colorHex !== undefined ? { colorHex: look.colorHex } : {}),
        },
      });
    }
  });
  if (look.logoUrlSnapshot !== undefined && mt.logoUrlSnapshot && mt.logoUrlSnapshot !== look.logoUrlSnapshot) media.releaseLater(mt.logoUrlSnapshot);
  return { before: { name: mt.teamNameSnapshot, tag: mt.tagSnapshot, logo: mt.logoUrlSnapshot, slotNo: mt.slotNo, countryCode: mt.countryCode, colorHex: mt.colorHex }, allMatches, changedMatches: [...changedMatches], tournamentId: match.tournamentId };
}

async function teamHasScore(matchId, mt) {
  if (mt.kills || mt.placement || mt.totalPoints || mt.penaltyPoints || mt.bonusPoints) return true;
  const ev = await prisma.broadcastMatchEvent.count({ where: { broadcastMatchId: matchId, OR: [{ teamId: mt.id }, { targetTeamId: mt.id }] } });
  return ev > 0;
}

async function removeTeam(matchId, matchTeamId) {
  const match = await loadMatch(matchId);
  const mt = await prisma.broadcastMatchTeam.findFirst({ where: { id: matchTeamId, broadcastMatchId: matchId } });
  if (!mt) throw new E(404, "Takım bu maçta bulunamadı");
  if (["FINALIZING", "FINALIZED", "CANCELLED"].includes(match.status)) throw new E(409, "Kesinleşmiş maçtan takım çıkarılamaz", "MATCH_ALREADY_FINALIZED");
  if (await teamHasScore(matchId, mt)) throw new E(409, "Bu takımın bu maçta puanı/olayı var; silinemez. Adını/logosunu düzenleyebilir ya da DQ/düzeltme kullanabilirsiniz.", "TEAM_HAS_SCORE");
  const photos = (await prisma.broadcastMatchPlayer.findMany({ where: { broadcastMatchTeamId: mt.id }, select: { photoUrl: true } })).map((p) => p.photoUrl).filter(Boolean);
  await prisma.broadcastMatchTeam.delete({ where: { id: mt.id } }); // oyuncular cascade
  for (const u of [mt.logoUrlSnapshot, ...photos]) if (u) media.releaseLater(u);
  return { removed: mt.teamNameSnapshot, tournamentId: match.tournamentId };
}

async function playerOf(matchId, playerId) {
  const p = await prisma.broadcastMatchPlayer.findFirst({ where: { id: playerId, broadcastMatchId: matchId } });
  if (!p) throw new E(404, "Oyuncu bu maçta bulunamadı");
  return p;
}

async function playerHasScore(matchId, p) {
  if (p.kills || p.knocks || p.damage || p.assists) return true;
  const ev = await prisma.broadcastMatchEvent.count({ where: { broadcastMatchId: matchId, OR: [{ playerId: p.id }, { targetPlayerId: p.id }] } });
  return ev > 0;
}

// Oyuncunun adını değiştir (başka kişi ata) ve/veya başka takıma taşı.
async function updatePlayer(matchId, playerId, body) {
  const match = await loadMatch(matchId);
  const p = await playerOf(matchId, playerId);
  const data = {};
  if (body.nickname !== undefined) {
    const n = clean(body.nickname, 40);
    if (!n) throw new E(400, "Oyuncu adı boş olamaz");
    data.nickname = n;
    // Başka kişi atandı → sitedeki hesapla bağı kalkar (yayın adı serbest).
    if (n !== p.nickname) data.userId = null;
  }
  if (body.photoUrl !== undefined) data.photoUrl = cleanLogo(body.photoUrl);
  if (body.matchTeamId && body.matchTeamId !== p.broadcastMatchTeamId) {
    const to = await prisma.broadcastMatchTeam.findFirst({ where: { id: String(body.matchTeamId), broadcastMatchId: matchId }, select: { id: true } });
    if (!to) throw new E(404, "Hedef takım bu maçta yok");
    if (await playerHasScore(matchId, p)) throw new E(409, "Bu oyuncunun bu maçta vuruşu/olayı var; başka takıma taşınamaz.", "PLAYER_HAS_SCORE");
    data.broadcastMatchTeamId = to.id;
  }
  if (!Object.keys(data).length) return { player: p, tournamentId: match.tournamentId };
  const player = await prisma.broadcastMatchPlayer.update({ where: { id: p.id }, data });
  if (data.photoUrl !== undefined && p.photoUrl && p.photoUrl !== data.photoUrl) media.releaseLater(p.photoUrl);
  return { player, before: { nickname: p.nickname, matchTeamId: p.broadcastMatchTeamId, photoUrl: p.photoUrl, userId: p.userId }, tournamentId: match.tournamentId };
}

// 2026-12-15 (g12) — elle düşürme / alınan hasar. Kaynak (gözlemci, API) bu alanları
// yazmaz ya da eksik yazar; operatör gerekçeyle düzeltir. Kesinleşmiş maçta kilitli.
async function setPlayerStats(matchId, playerId, body) {
  const match = await loadMatch(matchId);
  require("./broadcastMatchState").assertScoreEditable(match.status);
  const p = await playerOf(matchId, playerId);
  const reason = clean(body.reason, 200);
  if (reason.length < 3) throw new E(400, "Gerekçe yazın (en az 3 harf)");
  const data = {};
  for (const k of ["knocks", "damageTaken"]) {
    if (body[k] === undefined) continue;
    const n = Number(body[k]);
    if (!Number.isInteger(n) || n < 0 || n > (k === "knocks" ? 99 : 99999)) throw new E(400, k === "knocks" ? "Düşürme 0-99 arası tam sayı olmalı" : "Alınan hasar 0-99999 arası olmalı");
    data[k] = n;
  }
  if (!Object.keys(data).length) throw new E(400, "Değişiklik yok");
  const player = await prisma.broadcastMatchPlayer.update({ where: { id: p.id }, data });
  return { player, before: { knocks: p.knocks, damageTaken: p.damageTaken }, after: data, reason, tournamentId: match.tournamentId };
}

async function removePlayer(matchId, playerId) {
  const match = await loadMatch(matchId);
  const p = await playerOf(matchId, playerId);
  if (await playerHasScore(matchId, p)) throw new E(409, "Bu oyuncunun bu maçta vuruşu/olayı var; silinemez. Adını değiştirebilirsiniz.", "PLAYER_HAS_SCORE");
  await prisma.broadcastMatchPlayer.delete({ where: { id: p.id } });
  if (p.photoUrl) media.releaseLater(p.photoUrl);
  return { removed: p.nickname, tournamentId: match.tournamentId };
}

// Maçın tüm takım ve oyuncularını siler — yalnız maçta hiç skor olayı yoksa.
async function clearRoster(matchId, confirm) {
  const match = await loadMatch(matchId);
  if (confirm !== "TEMIZLE") throw new E(400, 'Onay için "TEMIZLE" yazın');
  if (["LIVE", "PAUSED", "FINALIZING", "FINALIZED"].includes(match.status)) {
    throw new E(409, "Bu maç canlı ya da kesinleşmiş; kadrosu toptan silinemez. Takımları tek tek düzenleyin.", "MATCH_HAS_SCORE");
  }
  const ev = await prisma.broadcastMatchEvent.count({ where: { broadcastMatchId: matchId } });
  if (ev > 0) throw new E(409, "Bu maçta skor olayı var; kadro toptan silinemez.", "MATCH_HAS_SCORE");
  const urls = [
    ...(await prisma.broadcastMatchTeam.findMany({ where: { broadcastMatchId: matchId }, select: { logoUrlSnapshot: true } })).map((t) => t.logoUrlSnapshot),
    ...(await prisma.broadcastMatchPlayer.findMany({ where: { broadcastMatchId: matchId }, select: { photoUrl: true } })).map((p) => p.photoUrl),
  ].filter(Boolean);
  const r = await prisma.broadcastMatchTeam.deleteMany({ where: { broadcastMatchId: matchId } });
  for (const u of new Set(urls)) media.releaseLater(u);
  return { removedTeams: r.count, tournamentId: match.tournamentId };
}

// Toplu giriş: her satır "numara; Takım adı; ETİKET; oyuncu1, oyuncu2, ..."
// (ayraç ; ya da TAB; logo sonra yüklenir). Numarası dolu olan satır atlanır.
function parseBulk(text) {
  const rows = [];
  const errors = [];
  String(text || "").split(/\r?\n/).forEach((line, i) => {
    const raw = line.trim();
    if (!raw || raw.startsWith("#")) return;
    const parts = raw.split(/\t|;/).map((x) => x.trim());
    const slot = Number(parts[0]);
    if (!Number.isInteger(slot) || slot < 1 || slot > 64) { errors.push(`${i + 1}. satır: numara 1-64 olmalı`); return; }
    if (!parts[1]) { errors.push(`${i + 1}. satır: takım adı yok`); return; }
    rows.push({ line: i + 1, slotNo: slot, name: parts[1], tag: parts[2] || "", players: (parts[3] || "").split(",").map((x) => x.trim()).filter(Boolean) });
  });
  if (rows.length > 64) errors.push("En fazla 64 takım");
  return { rows, errors };
}

async function bulkAdd(matchId, text, userId) {
  const { rows, errors } = parseBulk(text);
  if (errors.length) throw new E(400, errors.slice(0, 5).join(" · "), "BULK_INVALID");
  if (!rows.length) throw new E(400, "Eklenecek satır yok");
  const seen = new Set();
  const added = [];
  const skipped = [];
  for (const r of rows) {
    if (seen.has(r.slotNo)) { skipped.push(`${r.line}. satır: ${r.slotNo} numarası listede iki kez`); continue; }
    seen.add(r.slotNo);
    try {
      const res = await addGuestTeam(matchId, { name: r.name, tag: r.tag, slotNo: r.slotNo, players: r.players }, userId);
      added.push({ slotNo: r.slotNo, name: res.guestTeam.name, players: res.players });
    } catch (e) {
      if (e.status && e.status < 500) skipped.push(`${r.line}. satır: ${e.message}`);
      else throw e;
    }
  }
  const match = await loadMatch(matchId);
  return { added, skipped, tournamentId: match.tournamentId };
}

async function listGuestTeams(tournamentId) {
  return prisma.broadcastGuestTeam.findMany({ where: { tournamentId }, orderBy: { name: "asc" } });
}

module.exports = { addGuestTeam, updateTeam, removeTeam, updatePlayer, setPlayerStats, removePlayer, clearRoster, bulkAdd, parseBulk, listGuestTeams, cleanLogo };
