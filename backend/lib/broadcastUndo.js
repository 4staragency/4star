// 4WOS yayın motoru — "Geri al" (2026-12-15, kullanıcı seçimi o1) + operatör notları (o2).
//
// Geri alınabilenler: takım görünümü (ad/etiket/logo/ülke/renk/numara), oyuncu
// düzenleme (ad/takım/fotoğraf), elle düşürme/alınan hasar, yayın seçenekleri.
// Puan olayları (kill, sıra, DQ, ceza) BURADA DEĞİL: onların kendi gerekçeli geri
// alma akışı var (Skor Geçmişi) — puan geçmişi silinmez.
//
// Kural: bir öğede birden fazla değişiklik varsa yalnız EN SONUNCUSU geri alınır
// (önce sonrakini geri alın) — aksi halde aradaki değişiklik sessizce ezilirdi.
const prisma = require("./prisma");
const { BroadcastScoreEngineError: E } = require("./broadcastScoreEngine");

const KINDS = {
  TEAM_LOOK: "Takım görünümü",
  PLAYER_EDIT: "Oyuncu düzenleme",
  PLAYER_STATS: "Düşürme / alınan hasar",
  OPTIONS: "Yayın seçenekleri",
};

async function record({ matchId, tournamentId, user, kind, label, target, payload }) {
  if (!KINDS[kind]) throw new Error(`bilinmeyen geri alma türü ${kind}`);
  return prisma.broadcastUndoAction.create({
    data: {
      matchId: matchId || "-", tournamentId, userId: user?.id || "system", kind,
      label: String(label || KINDS[kind]).slice(0, 160),
      payloadJson: JSON.stringify({ target, ...payload }),
    },
  });
}

async function list(matchId, tournamentId) {
  const rows = await prisma.broadcastUndoAction.findMany({
    where: { OR: [{ matchId }, { matchId: "-", tournamentId }] },
    orderBy: { createdAt: "desc" },
    take: 30,
  });
  const userIds = [...new Set(rows.map((r) => r.userId))];
  const users = await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, username: true } });
  const nameOf = Object.fromEntries(users.map((u) => [u.id, u.username]));
  // her hedefin en yeni (geri alınmamış) kaydı "geri alınabilir"
  const latest = new Set();
  const seen = new Set();
  for (const r of rows) {
    let t = "";
    try { t = JSON.parse(r.payloadJson).target || r.id; } catch { t = r.id; }
    if (seen.has(t)) continue;
    seen.add(t);
    if (!r.undoneAt) latest.add(r.id);
  }
  return rows.map((r) => ({
    id: r.id, kind: r.kind, kindLabel: KINDS[r.kind] || r.kind, label: r.label, createdAt: r.createdAt,
    by: nameOf[r.userId] || "?", undoneAt: r.undoneAt, undoneBy: r.undoneBy, canUndo: latest.has(r.id),
  }));
}

async function undo(matchId, actionId, user) {
  const a = await prisma.broadcastUndoAction.findUnique({ where: { id: actionId } });
  if (!a || (a.matchId !== matchId && a.matchId !== "-")) throw new E(404, "Geri alma kaydı bulunamadı");
  if (a.undoneAt) throw new E(409, "Bu değişiklik zaten geri alınmış");
  const p = JSON.parse(a.payloadJson || "{}");
  const newer = await prisma.broadcastUndoAction.findFirst({
    where: { id: { not: a.id }, tournamentId: a.tournamentId, undoneAt: null, createdAt: { gt: a.createdAt }, payloadJson: { contains: `"target":${JSON.stringify(p.target)}` } },
    select: { id: true },
  });
  if (newer) throw new E(409, "Bu öğe sonradan yine değişti; önce sonraki değişikliği geri alın.", "UNDO_NOT_LATEST");

  const roster = require("./broadcastRoster");
  const b = p.before || {};
  let result = null;
  if (a.kind === "TEAM_LOOK") {
    result = await roster.updateTeam(a.matchId, p.matchTeamId, {
      name: b.name, tag: b.tag ?? "", logoUrl: b.logo ?? null, countryCode: b.countryCode ?? "", colorHex: b.colorHex ?? null,
      ...(b.slotNo ? { slotNo: b.slotNo } : {}), allMatches: p.allMatches !== false,
    });
  } else if (a.kind === "PLAYER_EDIT") {
    result = await roster.updatePlayer(a.matchId, p.playerId, { nickname: b.nickname, matchTeamId: b.matchTeamId, photoUrl: b.photoUrl ?? null });
    // hesap bağı ad değişikliğiyle kalkmıştı → geri gelir
    if (b.userId !== undefined) await prisma.broadcastMatchPlayer.update({ where: { id: p.playerId }, data: { userId: b.userId } });
  } else if (a.kind === "PLAYER_STATS") {
    result = await roster.setPlayerStats(a.matchId, p.playerId, { ...b, reason: "Geri alındı" });
  } else if (a.kind === "OPTIONS") {
    result = await require("./broadcastOptions").update(a.tournamentId, b.mapImages !== undefined ? { ...b, replaceMapImages: true } : b);
  }
  await prisma.broadcastUndoAction.update({ where: { id: a.id }, data: { undoneAt: new Date(), undoneBy: user?.username || user?.id || "?" } });
  return { ok: true, kind: a.kind, tournamentId: a.tournamentId, matchId: a.matchId, result };
}

// ── Operatör notları (o2) ──────────────────────────────────────────────────
async function addNote(matchId, tournamentId, user, text) {
  const t = String(text || "").replace(/[\u0000-\u0008\u000b-\u001f]/g, "").trim().slice(0, 500);
  if (!t) throw new E(400, "Not boş olamaz");
  return prisma.broadcastOperatorNote.create({ data: { matchId, tournamentId, userId: user.id, username: user.username || "?", text: t } });
}
async function listNotes(matchId) {
  return prisma.broadcastOperatorNote.findMany({ where: { matchId }, orderBy: { createdAt: "desc" }, take: 100 });
}
async function deleteNote(matchId, noteId, user) {
  const n = await prisma.broadcastOperatorNote.findFirst({ where: { id: noteId, matchId } });
  if (!n) throw new E(404, "Not bulunamadı");
  if (n.userId !== user.id && !["SUPER_ADMIN", "ADMIN"].includes(user.role)) throw new E(403, "Yalnız kendi notunuzu silebilirsiniz");
  await prisma.broadcastOperatorNote.delete({ where: { id: n.id } });
  return { ok: true };
}

module.exports = { record, list, undo, addNote, listNotes, deleteNote, KINDS };
