// 2026-12-21 (B7) — YouTube bölüm listesi ("00:12:30 Maç 1 · Erangel").
// Kaynak: BroadcastSceneLog (lib/prisma.js ara katmanı yayındaki sahne her değiştiğinde yazar).
// YouTube kuralları: ilk bölüm 00:00, en az 3 bölüm, her bölüm en az 10 sn. Bu yüzden 10 sn'den
// kısa kalan sahneler bir sonrakine katılır, art arda aynı ad tek bölüm olur.
// Başlangıç: yayının başladığı an (panelde girilen saat). Girilmezse aralıktaki ilk sahne değişimi —
// bu durumda video başı ile ilk sahne arasındaki fark kadar kayma olabilir; panel bunu yazar.
const prisma = require("./prisma");

const MIN_CHAPTER_SEC = 10;
const SCENE_TITLES = {
  starting: "Yayın başlıyor", live: null, "match-ranking": "sonucu", "overall-ranking": "Genel sıralama",
  wwcd: "kazananı", "top-eliminator": "en iyi oyuncuları", highlight: "Öne çıkanlar", mvp: "Turnuva MVP",
  "team-spotlight": "Takım tanıtımı", incident: "Teknik ara", ara: "Maç arası", sampiyon: "Turnuva şampiyonu",
  kapanis: "Kapanış", "gun-ozeti": "Günün özeti", karsilastir: "Takım karşılaştırma", asamalar: "Aşamalar", "eleme-grafigi": "Eleme grafiği", lig: "Lig sıralaması", endgame: "Son çember", leaderboard: "Puan tablosu", "full-map": "Harita", replay: "Tekrar",
  "sponsor-lower-third": null, "damage-dealers": "en iyi oyuncuları",
};

function title(scene, match) {
  const m = match ? `Maç ${match.matchNo}` : "";
  const map = match?.mapName ? ` · ${match.mapName}` : "";
  if (scene === "live" || scene === "sponsor-lower-third" || !(scene in SCENE_TITLES)) return m ? `${m}${map}` : "Canlı";
  const t = SCENE_TITLES[scene];
  // maça bağlı olanlar "Maç 3 sonucu" gibi okunur; genel olanlar tek başına
  if (["sonucu", "kazananı", "en iyi oyuncuları"].includes(t)) return m ? `${m} ${t}` : t;
  return t;
}

const hms = (sec) => {
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = Math.floor(sec % 60);
  const p = (n) => String(n).padStart(2, "0");
  return h ? `${h}:${p(m)}:${p(s)}` : `${p(m)}:${p(s)}`;
};

/** Saf işlev (test edilir): logs = [{at: Date, scene, match}] zaman sırasında. */
function buildChapters(logs, { start, end = null } = {}) {
  const rows = logs.filter((l) => (!start || l.at >= start) && (!end || l.at <= end));
  // 1) başlık ver, art arda aynı başlığı birleştir
  const seq = [];
  for (const l of rows) {
    const t = title(l.scene, l.match);
    if (seq.length && seq[seq.length - 1].title === t) continue;
    seq.push({ at: l.at, title: t });
  }
  if (!seq.length) return { chapters: [], text: "", warnings: ["Bu aralıkta sahne değişimi yok."] };
  const t0 = start || seq[0].at;
  // 2) 10 sn'den kısa kalan bölüm bir sonrakine katılır (sonuncu hariç)
  const kept = [];
  for (let i = 0; i < seq.length; i++) {
    const next = seq[i + 1];
    if (next && (next.at - seq[i].at) / 1000 < MIN_CHAPTER_SEC) continue;
    if (kept.length && kept[kept.length - 1].title === seq[i].title) continue;
    kept.push(seq[i]);
  }
  // 3) ilk bölüm 00:00 — yayın başlangıcından sonra geldiyse başa "Açılış" eklenir
  let chapters = kept.map((c) => ({ sec: Math.max(0, Math.round((c.at - t0) / 1000)), title: c.title, at: c.at }));
  if (chapters[0].sec >= MIN_CHAPTER_SEC) chapters.unshift({ sec: 0, title: "Açılış", at: t0 });
  else chapters[0].sec = 0;
  for (let i = 1; i < chapters.length; i++) if (chapters[i].sec - chapters[i - 1].sec < MIN_CHAPTER_SEC) chapters[i].sec = chapters[i - 1].sec + MIN_CHAPTER_SEC;
  const warnings = [];
  if (chapters.length < 3) warnings.push("YouTube en az 3 bölüm ister; bu aralıkta daha az var.");
  const skipped = start ? logs.filter((l) => l.at < start).length : 0;
  if (skipped) warnings.push(`Başlangıç saatinden önceki ${skipped} sahne değişimi atlandı.`);
  if (!start) warnings.push("Yayının başladığı saat girilmedi: süreler ilk sahne değişiminden sayıldı. Video başı farklıysa saati girin.");
  const text = chapters.map((c) => `${hms(c.sec)} ${c.title}`).join("\n");
  return { chapters: chapters.map((c) => ({ ...c, time: hms(c.sec) })), text, warnings };
}

/** Turnuvanın bir günü (Europe/Istanbul) ya da verilen aralık. start = Date (yayının başladığı an). */
async function chaptersFor(tournamentId, { from, to, start } = {}) {
  const logs = await prisma.broadcastSceneLog.findMany({
    where: { tournamentId, at: { gte: from, lte: to } },
    orderBy: { at: "asc" },
    take: 2000,
  });
  const ids = [...new Set(logs.map((l) => l.broadcastMatchId))];
  const matches = ids.length ? await prisma.broadcastMatch.findMany({ where: { id: { in: ids } }, select: { id: true, matchNo: true, mapName: true } }) : [];
  const byId = Object.fromEntries(matches.map((m) => [m.id, m]));
  const r = buildChapters(logs.map((l) => ({ at: l.at, scene: l.scene, match: byId[l.broadcastMatchId] || null })), { start });
  return { ...r, from, to, start: start || null, count: logs.length };
}

module.exports = { buildChapters, chaptersFor, hms, MIN_CHAPTER_SEC };
