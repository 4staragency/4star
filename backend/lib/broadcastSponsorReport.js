// 2026-12-21 (B6) — sponsor görünürlük raporu.
// Kaynak: BroadcastSponsorImpression. Overlay (components/broadcast/Sponsor.js useSponsorRotation)
//   - sponsor ekrana gelince IMPRESSION (gösterim sayısı),
//   - ekrandan çıkınca / sayfa kapanınca VISIBLE + durationSec (ekranda kalınan saniye) yazar.
// Panel önizleme linkleri (purpose "preview…") SAYILMAZ (recordImpression). Aynı anda birden çok OBS
// ekranı açıksa her biri ayrı sayar — raporda yazar.
// Kapsam: yayın motorunun sponsor listesi (Görünüm → Sponsorlar). "Yayın başlıyor" ekranının kendi
// sponsor listesi ayrı bir liste olduğu için bu rapora girmez.
const path = require("path");
const prisma = require("./prisma");

const MAX_SECONDS = 600; // tek kayıtta en fazla 10 dk (sekme uykuya dalıp uyanırsa şişmesin)
const SCENE_RE = /^[a-z0-9-]{2,30}$/;

class E extends Error { constructor(status, message) { super(message); this.status = status; } }

/** Overlay'den gelen kayıt. tok = verifyOverlayToken sonucu. */
async function recordImpression({ tok, sponsorId, sceneKey, matchId, seconds }) {
  if (String(tok?.purpose || "").startsWith("preview")) return { ignored: "preview" };
  if (await require("./broadcastRehearsal").isRehearsal(tok?.tournamentId)) return { ignored: "rehearsal" }; // prova sayılmaz
  const sponsor = await prisma.broadcastSponsor.findUnique({ where: { id: sponsorId }, select: { organizationId: true } });
  if (!sponsor) throw new E(404, "Sponsor bulunamadı");
  const tournament = await prisma.tournament.findUnique({ where: { id: tok.tournamentId }, select: { organizationId: true } });
  if (!tournament || tournament.organizationId !== sponsor.organizationId) throw new E(403, "Bu token bu sponsor için geçerli değil");

  let broadcastMatchId = null;
  if (matchId && typeof matchId === "string") {
    const m = await prisma.broadcastMatch.findFirst({ where: { id: matchId, tournamentId: tok.tournamentId }, select: { id: true } });
    broadcastMatchId = m?.id || null;
  }
  const scene = typeof sceneKey === "string" && SCENE_RE.test(sceneKey) ? sceneKey : null;
  const sec = Math.round(Number(seconds));
  if (seconds !== undefined && seconds !== null) {
    if (!Number.isFinite(sec) || sec < 1) return { ignored: "short" };
    await prisma.broadcastSponsorImpression.create({
      data: { sponsorId, tournamentId: tok.tournamentId, broadcastMatchId, sceneKey: scene, eventType: "VISIBLE", durationSec: Math.min(MAX_SECONDS, sec) },
    });
    return { visible: Math.min(MAX_SECONDS, sec) };
  }
  await Promise.all([
    prisma.broadcastSponsor.update({ where: { id: sponsorId }, data: { impressionCount: { increment: 1 } } }),
    prisma.broadcastSponsorImpression.create({ data: { sponsorId, tournamentId: tok.tournamentId, broadcastMatchId, sceneKey: scene, eventType: "IMPRESSION" } }),
  ]);
  return { impression: true };
}

const SCENE_NAMES = {
  master: "Otomatik (yayındaki sahne)", live: "Canlı maç", starting: "Yayın başlıyor", incident: "Teknik ara", replay: "Tekrar",
  highlight: "Öne çıkanlar", "sponsor-lower-third": "Sponsor bandı", leaderboard: "Puan tablosu", ara: "Maç arası", kapanis: "Yayın kapanışı", "gun-ozeti": "Günün özeti", karsilastir: "Takım karşılaştırma", asamalar: "Aşamalar", "eleme-grafigi": "Eleme grafiği", lig: "Lig sıralaması",
  "overall-ranking": "Genel sıralama", "match-ranking": "Maç sonucu",
};

/** Turnuvanın sponsor raporu. from/to isteğe bağlı (Date). */
async function buildReport(tournamentId, { from, to } = {}) {
  const tournament = await prisma.tournament.findUnique({ where: { id: tournamentId }, select: { name: true, organizationId: true } });
  if (!tournament) return null;
  const shownAt = {};
  if (from) shownAt.gte = from;
  if (to) shownAt.lte = to;
  const [sponsors, rows, matches] = await Promise.all([
    prisma.broadcastSponsor.findMany({ where: { organizationId: tournament.organizationId }, select: { id: true, name: true, isActive: true, placementsJson: true }, orderBy: { rotationOrder: "asc" } }),
    prisma.broadcastSponsorImpression.findMany({
      where: { tournamentId, eventType: { in: ["IMPRESSION", "VISIBLE"] }, ...(from || to ? { shownAt } : {}) },
      select: { sponsorId: true, eventType: true, durationSec: true, sceneKey: true, broadcastMatchId: true, shownAt: true },
    }),
    prisma.broadcastMatch.findMany({ where: { tournamentId }, select: { id: true, matchNo: true, mapName: true } }),
  ]);
  const matchNo = Object.fromEntries(matches.map((m) => [m.id, m]));
  const by = Object.fromEntries(sponsors.map((s) => [s.id, { id: s.id, name: s.name, isActive: s.isActive, impressions: 0, seconds: 0, scenes: {}, matches: {}, firstAt: null, lastAt: null }]));
  for (const r of rows) {
    const s = by[r.sponsorId];
    if (!s) continue;
    if (r.eventType === "IMPRESSION") s.impressions += 1;
    else {
      s.seconds += r.durationSec || 0;
      const sk = r.sceneKey || "diğer";
      s.scenes[sk] = (s.scenes[sk] || 0) + (r.durationSec || 0);
      const mk = r.broadcastMatchId && matchNo[r.broadcastMatchId] ? matchNo[r.broadcastMatchId].matchNo : null;
      if (mk != null) s.matches[mk] = (s.matches[mk] || 0) + (r.durationSec || 0);
    }
    if (!s.firstAt || r.shownAt < s.firstAt) s.firstAt = r.shownAt;
    if (!s.lastAt || r.shownAt > s.lastAt) s.lastAt = r.shownAt;
  }
  const list = Object.values(by)
    .map((s) => ({
      ...s,
      scenes: Object.entries(s.scenes).map(([key, seconds]) => ({ key, name: SCENE_NAMES[key] || key, seconds })).sort((a, b) => b.seconds - a.seconds),
      matches: Object.entries(s.matches).map(([no, seconds]) => ({ matchNo: Number(no), seconds })).sort((a, b) => a.matchNo - b.matchNo),
    }))
    .sort((a, b) => b.seconds - a.seconds || b.impressions - a.impressions);
  const totalSeconds = list.reduce((t, s) => t + s.seconds, 0);
  return { tournament: { id: tournamentId, name: tournament.name }, from: from || null, to: to || null, totalSeconds, sponsors: list, generatedAt: new Date().toISOString() };
}

const fmtDur = (sec) => {
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return h ? `${h} sa ${m} dk` : m ? `${m} dk ${s} sn` : `${s} sn`;
};

function renderPdf(report) {
  const PDFDocument = require("pdfkit");
  const FONT = path.join(__dirname, "..", "assets", "fonts", "exo-2.ttf");
  const RED = "#C8001A";
  return new Promise((resolve, reject) => {
    try {
      const pdf = new PDFDocument({ size: "A4", margin: 40, info: { Title: `${report.tournament.name} — Sponsor görünürlük raporu`, Author: require("./brand").BRAND_NAME } });
      const chunks = [];
      pdf.on("data", (c) => chunks.push(c));
      pdf.on("end", () => resolve(Buffer.concat(chunks)));
      pdf.on("error", reject);
      pdf.registerFont("R", FONT);
      pdf.font("R");
      const M = 40, CW = pdf.page.width - M * 2;
      const ensure = (h) => { if (pdf.y + h > pdf.page.height - 50) pdf.addPage(); };

      pdf.rect(0, 0, pdf.page.width, 80).fill("#0A0A0A");
      pdf.fillColor("#fff").fontSize(20).text(report.tournament.name, M, 22, { width: CW });
      const range = report.from || report.to
        ? `${report.from ? new Date(report.from).toLocaleDateString("tr-TR") : "…"} – ${report.to ? new Date(report.to).toLocaleDateString("tr-TR") : "…"}`
        : "tüm yayınlar";
      pdf.fontSize(10).fillColor("#bbb").text(`Sponsor görünürlük raporu · ${range} · ${new Date().toLocaleString("tr-TR", { timeZone: "Europe/Istanbul" })}`, M, 50);
      pdf.fillColor("#000");
      pdf.y = 100;

      pdf.fontSize(11).fillColor("#333").text(
        "Süre: sponsorun yayın ekranında (OBS'e eklenen linkte) görünür kaldığı toplam süre. Gösterim: ekrana kaç kez geldiği. "
        + "Panel önizlemeleri sayılmaz. Aynı anda birden çok OBS ekranı açıksa her biri ayrı sayılır.", M, pdf.y, { width: CW });
      pdf.moveDown(0.8);

      if (!report.sponsors.some((s) => s.seconds || s.impressions)) {
        pdf.fontSize(12).fillColor("#000").text("Bu aralıkta kayıt yok. Kayıt, sponsorlar yayın ekranında görünmeye başladığında dolar.", M);
        pdf.end();
        return;
      }

      // Özet tablo
      const cols = [M, M + 220, M + 330, M + 420];
      const hy = pdf.y;
      pdf.fontSize(10).fillColor(RED);
      ["SPONSOR", "EKRANDA", "GÖSTERİM", "PAY"].forEach((t, i) => pdf.text(t, cols[i], hy, { lineBreak: false }));
      pdf.moveTo(M, hy + 15).lineTo(M + CW, hy + 15).strokeColor("#ccc").stroke();
      pdf.y = hy + 22;
      for (const s of report.sponsors) {
        ensure(18);
        const y = pdf.y;
        const pct = report.totalSeconds ? Math.round((s.seconds / report.totalSeconds) * 1000) / 10 : 0;
        pdf.fontSize(11).fillColor("#000").text(s.name + (s.isActive ? "" : " (pasif)"), cols[0], y, { width: 210 });
        pdf.text(fmtDur(s.seconds), cols[1], y).text(String(s.impressions), cols[2], y).text(`%${String(pct).replace(".", ",")}`, cols[3], y);
        pdf.y = Math.max(pdf.y, y + 16);
      }

      // Sponsor ayrıntıları
      for (const s of report.sponsors.filter((x) => x.seconds || x.impressions)) {
        ensure(70);
        pdf.moveDown(0.8).fontSize(13).fillColor(RED).text(s.name, M).fillColor("#000");
        pdf.fontSize(10).fillColor("#555").text(`Toplam ${fmtDur(s.seconds)} · ${s.impressions} gösterim${s.firstAt ? ` · ilk ${new Date(s.firstAt).toLocaleString("tr-TR", { timeZone: "Europe/Istanbul" })} · son ${new Date(s.lastAt).toLocaleString("tr-TR", { timeZone: "Europe/Istanbul" })}` : ""}`, M);
        pdf.fillColor("#000");
        if (s.scenes.length) {
          pdf.moveDown(0.3).fontSize(10).text("Ekrana göre: " + s.scenes.map((x) => `${x.name} ${fmtDur(x.seconds)}`).join(" · "), M, pdf.y, { width: CW });
        }
        if (s.matches.length) {
          pdf.moveDown(0.2).fontSize(10).text("Maça göre: " + s.matches.map((x) => `Maç ${x.matchNo} ${fmtDur(x.seconds)}`).join(" · "), M, pdf.y, { width: CW });
        }
      }
      pdf.end();
    } catch (e) { reject(e); }
  });
}

module.exports = { recordImpression, buildReport, renderPdf, fmtDur, MAX_SECONDS };
