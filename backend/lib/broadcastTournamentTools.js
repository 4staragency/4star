// 4WOS yayın motoru — turnuva/puanlama araçları (2026-12-15, kullanıcı seçimi d1–d4, a2).
//   d1 TEMPLATES          hazır puan şablonları (marka adı YOK — genel adlar)
//   d2 smashPoint()       hedef puana ulaşan takım sonraki bir maçı kazanırsa şampiyon
//   d3 stages()/advance() aşama + grup sıralamaları, üst N takımı sonraki maça aktarma
//   d4 mvp()              oyuncu değerlendirmesi (formül açık, ekranda da yazar)
//   a2 autoPlaceIfWiped() takım tamamen elenince en kötü boş sıra otomatik (ayar: autoEliminationOrder)
const prisma = require("./prisma");
const { BroadcastScoreEngineError: E } = require("./broadcastScoreEngine");

// ── d1 Şablonlar ────────────────────────────────────────────────────────────
const range = (from, to, pts) => Object.fromEntries(Array.from({ length: to - from + 1 }, (_, i) => [String(from + i), pts]));
const TEMPLATES = [
  {
    key: "standart",
    name: "Standart (16 takım)",
    desc: "1. 10 · 2. 6 · 3. 5 · 4. 4 · 5. 3 · 6. 2 · 7-8. 1 puan, kill başı 1.",
    killPoint: 1,
    placementPoints: { 1: 10, 2: 6, 3: 5, 4: 4, 5: 3, 6: 2, 7: 1, 8: 1 },
  },
  {
    key: "siralama-agirlikli",
    name: "Sıralama ağırlıklı",
    desc: "1. 15 · 2. 12 · 3. 10 · 4. 8 · 5. 6 · 6. 4 · 7. 2 · 8-12. 1 puan, kill başı 1. Hayatta kalmayı ödüllendirir.",
    killPoint: 1,
    placementPoints: { 1: 15, 2: 12, 3: 10, 4: 8, 5: 6, 6: 4, 7: 2, ...range(8, 12, 1) },
  },
  {
    key: "kill-agirlikli",
    name: "Kill ağırlıklı",
    desc: "1. 10 · 2. 6 · 3. 5 · 4. 4 · 5. 3 · 6. 2 · 7-8. 1 puan, kill başı 2. Agresif oyunu ödüllendirir.",
    killPoint: 2,
    placementPoints: { 1: 10, 2: 6, 3: 5, 4: 4, 5: 3, 6: 2, 7: 1, 8: 1 },
  },
  {
    key: "dengeli-20",
    name: "Dengeli (20 takım)",
    desc: "1. 12 · 2. 9 · 3. 8 · 4. 7 · 5. 6 · 6. 5 · 7. 4 · 8. 3 · 9. 2 · 10-12. 1 puan, kill başı 1.",
    killPoint: 1,
    placementPoints: { 1: 12, 2: 9, 3: 8, 4: 7, 5: 6, 6: 5, 7: 4, 8: 3, 9: 2, ...range(10, 12, 1) },
  },
  {
    key: "yalniz-kill",
    name: "Yalnız kill",
    desc: "Sıralama puanı yok, her kill 1 puan.",
    killPoint: 1,
    placementPoints: {},
  },
];

async function applyTemplate(tournamentId, key) {
  const t = TEMPLATES.find((x) => x.key === key);
  if (!t) throw new E(400, "Bilinmeyen şablon");
  const data = { killPoint: t.killPoint, placementPointsJson: JSON.stringify(t.placementPoints), templateKey: t.key };
  return prisma.broadcastScoreRule.upsert({ where: { tournamentId }, update: data, create: { tournamentId, ...data } });
}

// ── ortak: kesinleşmiş maçlar (aşama/grup süzgeçli) ─────────────────────────
async function finalizedMatches(tournamentId, { stageName = null, groupId = null } = {}) {
  return prisma.broadcastMatch.findMany({
    where: { tournamentId, status: "FINALIZED", ...(stageName ? { stageName } : {}), ...(groupId ? { groupId } : {}) },
    orderBy: { matchNo: "asc" },
    include: { teams: { include: { players: true } } },
  });
}

// ── d2 Smash point ──────────────────────────────────────────────────────────
// Kural: takım toplam puanı hedefe ulaştığı maçın SONUNDA "smash point"e girer.
// Sonraki maçlardan birini kazanırsa (1.) şampiyon olur; o ana kadar turnuva sürer.
// Hedefe ulaştığı maçı kazanması YETMEZ (o maç sayılmaz).
async function smashPoint(tournamentId, filter = {}) {
  const rule = await prisma.broadcastScoreRule.findUnique({ where: { tournamentId }, select: { smashPointTarget: true } });
  const target = rule?.smashPointTarget || null;
  if (!target) return { enabled: false, target: null, onSmash: [], champion: null };
  const matches = await finalizedMatches(tournamentId, filter);
  const total = {};
  const since = {}; // teamId → smash point'e girdiği maç no
  const names = {};
  let champion = null;
  for (const m of matches) {
    for (const t of m.teams) {
      names[t.teamId] = { teamName: t.teamNameSnapshot, tag: t.tagSnapshot, logo: t.logoUrlSnapshot };
      if (!champion && since[t.teamId] !== undefined && since[t.teamId] < m.matchNo && t.placement === 1) {
        champion = { teamId: t.teamId, matchNo: m.matchNo, ...names[t.teamId] };
      }
    }
    if (champion) break;
    for (const t of m.teams) {
      total[t.teamId] = (total[t.teamId] || 0) + (t.totalPoints || 0);
      if (since[t.teamId] === undefined && total[t.teamId] >= target) since[t.teamId] = m.matchNo;
    }
  }
  const onSmash = Object.keys(since)
    .filter((id) => !champion || champion.teamId !== id)
    .map((id) => ({ teamId: id, sinceMatchNo: since[id], totalPoints: total[id], ...names[id] }))
    .sort((a, b) => b.totalPoints - a.totalPoints);
  return { enabled: true, target, onSmash, champion };
}

// Canlı ekran için kısa önbellek (kesinleşen maçlar seyrek değişir)
const smashCache = new Map();
async function smashPointCached(tournamentId) {
  // kesinleşme/geri alma anında önbellek kendiliğinden geçersizleşsin diye anahtar
  // = kesinleşmiş maç sayısı + son güncelleme + kural güncellemesi
  const [agg, rule] = await Promise.all([
    prisma.broadcastMatch.aggregate({ where: { tournamentId, status: "FINALIZED" }, _count: true, _max: { updatedAt: true } }),
    prisma.broadcastScoreRule.findUnique({ where: { tournamentId }, select: { updatedAt: true } }),
  ]);
  const sig = `${agg._count}|${agg._max.updatedAt?.getTime() || 0}|${rule?.updatedAt?.getTime() || 0}`;
  const c = smashCache.get(tournamentId);
  if (c && c.sig === sig && Date.now() - c.at < 60000) return c.v;
  const v = await smashPoint(tournamentId);
  smashCache.set(tournamentId, { at: Date.now(), sig, v });
  if (smashCache.size > 200) smashCache.clear();
  return v;
}
function invalidateSmash(tournamentId) { smashCache.delete(tournamentId); }

// ── d4 MVP ──────────────────────────────────────────────────────────────────
const MVP_WEIGHTS = { kill: 1, damagePer100: 0.5, knock: 0.3, assist: 0.4 };
const MVP_FORMULA = "Puan = kill × 1 + (hasar ÷ 100) × 0,5 + düşürme × 0,3 + asist × 0,4";
const norm = (s) => String(s || "").toLowerCase().replace(/\s+/g, "");

async function mvp(tournamentId, filter = {}, limit = 10) {
  const matches = await finalizedMatches(tournamentId, filter);
  const players = {};
  for (const m of matches) {
    for (const t of m.teams) {
      for (const p of t.players) {
        const key = p.userId ? `u:${p.userId}` : `n:${t.teamId}:${norm(p.nickname)}`;
        const row = players[key] || (players[key] = { key, nickname: p.nickname, teamId: t.teamId, teamName: t.teamNameSnapshot, tag: t.tagSnapshot, logo: t.logoUrlSnapshot, photo: null, kills: 0, damage: 0, knocks: 0, assists: 0, matches: 0 });
        row.nickname = p.nickname; // en son kullanılan ad
        row.teamName = t.teamNameSnapshot;
        row.logo = t.logoUrlSnapshot;
        if (p.photoUrl) row.photo = p.photoUrl;
        row.kills += p.kills || 0;
        row.damage += p.damage || 0;
        row.knocks += p.knocks || 0;
        row.assists += p.assists || 0;
        row.matches += 1;
      }
    }
  }
  const list = Object.values(players).map((r) => ({
    ...r,
    score: Math.round((r.kills * MVP_WEIGHTS.kill + (r.damage / 100) * MVP_WEIGHTS.damagePer100 + r.knocks * MVP_WEIGHTS.knock + r.assists * MVP_WEIGHTS.assist) * 10) / 10,
  }));
  list.sort((a, b) => b.score - a.score || b.kills - a.kills || b.damage - a.damage);
  return { formula: MVP_FORMULA, weights: MVP_WEIGHTS, matchesCounted: matches.length, players: list.slice(0, limit).map((r, i) => ({ rank: i + 1, ...r })) };
}

// ── d3 Aşamalar / gruplar ──────────────────────────────────────────────────
async function stages(tournamentId) {
  const scoreEngine = require("./broadcastScoreEngine");
  const matches = await prisma.broadcastMatch.findMany({ where: { tournamentId }, select: { id: true, matchNo: true, stageName: true, groupId: true, status: true }, orderBy: { matchNo: "asc" } });
  const map = new Map();
  for (const m of matches) {
    const sk = m.stageName || "";
    if (!map.has(sk)) map.set(sk, { stageName: m.stageName || null, groups: new Map() });
    const st = map.get(sk);
    const gk = m.groupId || "";
    if (!st.groups.has(gk)) st.groups.set(gk, { groupId: m.groupId || null, matches: [] });
    st.groups.get(gk).matches.push({ id: m.id, matchNo: m.matchNo, status: m.status });
  }
  const out = [];
  for (const st of map.values()) {
    const groups = [];
    for (const g of st.groups.values()) {
      const ranking = await scoreEngine.calculateOverallRanking(tournamentId, g.groupId, { stageName: st.stageName });
      groups.push({ groupId: g.groupId, matches: g.matches, finalized: g.matches.filter((x) => x.status === "FINALIZED").length, ranking: ranking.map((r) => ({ rank: r.rank, teamId: r.teamId, teamName: r.teamName, tag: r.tag, logo: r.logo, totalPoints: r.totalPoints, kills: r.kills, wins: r.wins, matchesPlayed: r.matchesPlayed })) });
    }
    out.push({ stageName: st.stageName, groups });
  }
  return out;
}

// Aşamanın (her grubundan) ilk N takımını hedef maça ekler. Takımın son oynadığı
// maçtaki kadro (ad, hesap bağı, fotoğraf) kopyalanır. Zaten maçta olan atlanır.
async function advance(tournamentId, { stageName = null, groupIds = null, topN, targetMatchId }) {
  const n = Number(topN);
  if (!Number.isInteger(n) || n < 1 || n > 64) throw new E(400, "Kaç takım geçeceği 1-64 arası olmalı");
  const target = await prisma.broadcastMatch.findFirst({ where: { id: String(targetMatchId || ""), tournamentId } });
  if (!target) throw new E(404, "Hedef maç bu turnuvada yok");
  if (!["PENDING", "ROLLED_BACK"].includes(target.status)) throw new E(409, "Hedef maç başlamış; takımlar yalnız başlamamış maça aktarılır.", "TARGET_STARTED");
  const all = await stages(tournamentId);
  const st = all.find((s) => (s.stageName || null) === (stageName || null));
  if (!st) throw new E(404, "Aşama bulunamadı");
  const groups = st.groups.filter((g) => !groupIds || groupIds.includes(g.groupId));
  if (!groups.length) throw new E(400, "Grup seçilmedi");

  const existing = await prisma.broadcastMatchTeam.findMany({ where: { broadcastMatchId: target.id }, select: { teamId: true, slotNo: true } });
  const inTarget = new Set(existing.map((x) => x.teamId));
  const used = new Set(existing.map((x) => x.slotNo).filter(Boolean));
  let slot = 1;
  const nextSlot = () => { while (used.has(slot)) slot++; used.add(slot); return slot; };
  const added = [];
  const skipped = [];
  for (const g of groups) {
    for (const r of g.ranking.slice(0, n)) {
      if (inTarget.has(r.teamId)) { skipped.push(r.teamName); continue; }
      const last = await prisma.broadcastMatchTeam.findFirst({
        where: { teamId: r.teamId, broadcastMatch: { tournamentId, ...(stageName ? { stageName } : {}), ...(g.groupId ? { groupId: g.groupId } : {}) } },
        orderBy: { broadcastMatch: { matchNo: "desc" } },
        include: { players: true },
      });
      if (!last) { skipped.push(r.teamName); continue; }
      const mt = await prisma.broadcastMatchTeam.create({
        data: {
          broadcastMatchId: target.id, teamId: last.teamId, guest: last.guest, slotNo: nextSlot(),
          teamNameSnapshot: last.teamNameSnapshot, tagSnapshot: last.tagSnapshot, logoUrlSnapshot: last.logoUrlSnapshot,
          countryCode: last.countryCode, colorHex: last.colorHex,
        },
      });
      for (const p of last.players) {
        await prisma.broadcastMatchPlayer.create({ data: { broadcastMatchId: target.id, broadcastMatchTeamId: mt.id, nickname: p.nickname, userId: p.userId, photoUrl: p.photoUrl } });
      }
      inTarget.add(r.teamId);
      added.push({ teamName: r.teamName, slotNo: mt.slotNo, fromGroup: g.groupId, rank: r.rank });
    }
  }
  return { added, skipped, targetMatchNo: target.matchNo };
}

// ── a2 Otomatik eleme sırası ────────────────────────────────────────────────
async function autoPlaceIfWiped(broadcastMatchId, teamId) {
  if (!teamId) return null;
  const match = await prisma.broadcastMatch.findUnique({ where: { id: broadcastMatchId }, select: { tournamentId: true, status: true } });
  if (!match || !["LIVE", "PAUSED"].includes(match.status)) return null;
  const rule = await prisma.broadcastScoreRule.findUnique({ where: { tournamentId: match.tournamentId }, select: { autoEliminationOrder: true } });
  if (!rule?.autoEliminationOrder) return null;
  const teams = await prisma.broadcastMatchTeam.findMany({ where: { broadcastMatchId }, include: { players: { select: { aliveStatus: true } } } });
  const team = teams.find((t) => t.id === teamId);
  if (!team || team.placement != null || !team.players.length) return null;
  if (!team.players.every((p) => p.aliveStatus === "ELIMINATED")) return null;
  const taken = new Set(teams.map((t) => t.placement).filter((x) => x != null));
  let placement = teams.length;
  while (placement > 1 && taken.has(placement)) placement--;
  if (taken.has(placement)) return null;
  const scoreEngine = require("./broadcastScoreEngine");
  await scoreEngine.applyPlacement(broadcastMatchId, teamId, placement, "auto-elimination", `auto-elim-${broadcastMatchId}-${teamId}`);
  const result = { teamId, placement };
  // Tek takım kaldıysa o kazanır
  const left = teams.filter((t) => t.id !== teamId && t.placement == null);
  if (left.length === 1 && placement === 2) {
    await scoreEngine.applyPlacement(broadcastMatchId, left[0].id, 1, "auto-elimination", `auto-elim-${broadcastMatchId}-${left[0].id}`);
    result.winnerTeamId = left[0].id;
  }
  return result;
}

module.exports = { TEMPLATES, applyTemplate, smashPoint, smashPointCached, invalidateSmash, mvp, MVP_FORMULA, MVP_WEIGHTS, stages, advance, autoPlaceIfWiped };
