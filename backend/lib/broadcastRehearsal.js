// 2026-12-21 (B9) — prova modu. Gerçek turnuvaya ve maçlarına HİÇ yazmadan yayını baştan sona
// denemek için ayrı, gizli bir "PROVA · <ad>" turnuvası açar (Tournament.broadcastOnly — sitede görünmez,
// site takım toplamlarına yazılmaz). Kopyalanan: tema (renk/logo/ekran ayarları), puan kuralı ve seçilen
// maçın kadrosu (misafir takım olarak, site hesabı bağı olmadan). Sponsorlar organizasyonundur, zaten görünür;
// prova sırasında gösterimleri sponsor raporuna SAYILMAZ (broadcastSponsorReport.recordImpression).
// Prova maçında sahte veri için "Test araçları" sekmesi (sahte maç oynatıcı) kullanılır — o veri MOCK'tur.
// Overlay'ler payload.rehearsal ile köşede "PROVA" yazar. Silme yalnız prova turnuvasını siler.
const prisma = require("./prisma");

class E extends Error { constructor(status, message, code) { super(message); this.status = status; this.code = code; } }

const MAX_PER_SOURCE = 3;
const SKIP = new Set(["id", "tournamentId", "createdAt", "updatedAt"]);
const scalars = (row) => Object.fromEntries(Object.entries(row || {}).filter(([k, v]) => !SKIP.has(k) && (v === null || typeof v !== "object" || v instanceof Date)));

async function isRehearsal(tournamentId) {
  if (!tournamentId) return false;
  return !!(await prisma.broadcastRehearsal.findUnique({ where: { tournamentId }, select: { tournamentId: true } }));
}

async function info(tournamentId) {
  const self = await prisma.broadcastRehearsal.findUnique({ where: { tournamentId } });
  const sourceId = self ? self.sourceTournamentId : tournamentId;
  const rows = await prisma.broadcastRehearsal.findMany({ where: { sourceTournamentId: sourceId }, orderBy: { createdAt: "desc" } });
  const ts = rows.length ? await prisma.tournament.findMany({ where: { id: { in: rows.map((r) => r.tournamentId) }, broadcastOnly: true }, select: { id: true, name: true } }) : [];
  const names = Object.fromEntries(ts.map((t) => [t.id, t.name]));
  const source = await prisma.tournament.findUnique({ where: { id: sourceId }, select: { id: true, name: true } });
  return {
    isRehearsal: !!self,
    source,
    rehearsals: rows.filter((r) => names[r.tournamentId]).map((r) => ({ tournamentId: r.tournamentId, name: names[r.tournamentId], createdAt: r.createdAt })),
    max: MAX_PER_SOURCE,
  };
}

async function create({ sourceTournamentId, sourceMatchId, userId }) {
  if (await isRehearsal(sourceTournamentId)) throw new E(409, "Provanın provası açılamaz. Gerçek turnuvaya dönüp oradan açın.", "ALREADY_REHEARSAL");
  const src = await prisma.tournament.findUnique({ where: { id: sourceTournamentId }, select: { id: true, name: true, banner: true, gameId: true, organizationId: true, prizePool: true } });
  if (!src) throw new E(404, "Turnuva bulunamadı");
  const count = await prisma.broadcastRehearsal.count({ where: { sourceTournamentId } });
  if (count >= MAX_PER_SOURCE) throw new E(409, `En fazla ${MAX_PER_SOURCE} prova açık olabilir. Eskisini silin.`, "TOO_MANY");

  let match = null;
  if (sourceMatchId) {
    match = await prisma.broadcastMatch.findFirst({
      where: { id: sourceMatchId, tournamentId: sourceTournamentId },
      include: { teams: { include: { players: true }, orderBy: { slotNo: "asc" } } },
    });
    if (!match) throw new E(404, "Maç bu turnuvada değil");
  }
  const [theme, rule] = await Promise.all([
    prisma.broadcastTheme.findUnique({ where: { tournamentId: sourceTournamentId } }),
    prisma.broadcastScoreRule.findUnique({ where: { tournamentId: sourceTournamentId } }),
  ]);

  const name = `PROVA · ${src.name}`.slice(0, 100);
  const t = await prisma.tournament.create({
    data: {
      name, slug: `prova-${require("crypto").randomUUID()}`, gameId: src.gameId, organizationId: src.organizationId,
      banner: src.banner, prizePool: src.prizePool, broadcastOnly: true, status: "ONGOING", startDate: new Date(),
    },
    select: { id: true, name: true },
  });
  try {
    await prisma.broadcastRehearsal.create({ data: { tournamentId: t.id, sourceTournamentId, sourceMatchId: match?.id || null, createdById: userId || null } });
    if (theme) await prisma.broadcastTheme.create({ data: { ...scalars(theme), tournamentId: t.id } });
    if (rule) await prisma.broadcastScoreRule.create({ data: { ...scalars(rule), tournamentId: t.id } });

    const m = await prisma.broadcastMatch.create({
      data: {
        tournamentId: t.id, matchNo: match?.matchNo || 1, totalMatches: match?.totalMatches || 1,
        stageName: match?.stageName || null, mapName: match?.mapName || null, dayLabel: match?.dayLabel || null, status: "PENDING",
      },
    });
    for (const mt of match?.teams || []) {
      const g = await prisma.broadcastGuestTeam.create({
        data: { tournamentId: t.id, name: mt.teamNameSnapshot, tag: mt.tagSnapshot, logoUrl: mt.logoUrlSnapshot, countryCode: mt.countryCode, colorHex: mt.colorHex, createdBy: userId || null },
      });
      const nt = await prisma.broadcastMatchTeam.create({
        data: {
          broadcastMatchId: m.id, teamId: g.id, guest: true, slotNo: mt.slotNo,
          teamNameSnapshot: mt.teamNameSnapshot, logoUrlSnapshot: mt.logoUrlSnapshot, tagSnapshot: mt.tagSnapshot, countryCode: mt.countryCode, colorHex: mt.colorHex,
        },
      });
      for (const p of mt.players) {
        await prisma.broadcastMatchPlayer.create({ data: { broadcastMatchId: m.id, broadcastMatchTeamId: nt.id, nickname: p.nickname, photoUrl: p.photoUrl || null } });
      }
    }
    return { tournament: t, matchId: m.id, teams: match?.teams.length || 0 };
  } catch (e) {
    await removeById(t.id).catch(() => {});
    throw e;
  }
}

async function removeById(tournamentId) {
  await prisma.$transaction([
    prisma.broadcastSceneLog.deleteMany({ where: { tournamentId } }),
    prisma.broadcastSponsorImpression.deleteMany({ where: { tournamentId } }),
    prisma.broadcastSlotBoard.deleteMany({ where: { tournamentId } }),
    prisma.broadcastGuestTeam.deleteMany({ where: { tournamentId } }),
    prisma.broadcastRehearsal.deleteMany({ where: { tournamentId } }),
    prisma.tournament.delete({ where: { id: tournamentId } }),
  ]);
}

async function remove(tournamentId) {
  const r = await prisma.broadcastRehearsal.findUnique({ where: { tournamentId } });
  if (!r) throw new E(409, "Bu bir prova turnuvası değil; prova silme yalnız provaları siler.", "NOT_REHEARSAL");
  const t = await prisma.tournament.findUnique({ where: { id: tournamentId }, select: { broadcastOnly: true } });
  if (!t?.broadcastOnly) throw new E(409, "Bu turnuva gizli değil, silinmedi.", "NOT_REHEARSAL");
  await removeById(tournamentId);
  return { sourceTournamentId: r.sourceTournamentId };
}

module.exports = { isRehearsal, info, create, remove, MAX_PER_SOURCE };
