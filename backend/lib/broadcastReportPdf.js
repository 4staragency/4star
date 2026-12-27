// 2026-12-15 (c4, kullanıcı seçimi) — turnuva sonu raporu (PDF). Yalnız KESİNLEŞMİŞ maçlar:
// genel sıralama (maç maç puanlar), maç sonuçları (kazanan, harita), MVP ilk 10 (formül yazar),
// smash point durumu, en çok kill/hasar. Kişisel veri yok (yalnız takım ve oyuncu adları).
// Yazı tipi: assets/fonts/exo-2.ttf (SIL OFL, Türkçe karakterli — fatura PDF'iyle aynı).
const path = require("path");
const PDFDocument = require("pdfkit");
const prisma = require("./prisma");

const FONT = path.join(__dirname, "..", "assets", "fonts", "exo-2.ttf");
const RED = "#C8001A";
const num = (n) => String(n).replace(".", ",");

async function collect(tournamentId) {
  const scoreEngine = require("./broadcastScoreEngine");
  const tools = require("./broadcastTournamentTools");
  const [tournament, detailed, matches, mvp, smash] = await Promise.all([
    prisma.tournament.findUnique({ where: { id: tournamentId }, select: { name: true } }),
    scoreEngine.calculateOverallRankingDetailed(tournamentId),
    prisma.broadcastMatch.findMany({ where: { tournamentId, status: "FINALIZED" }, orderBy: { matchNo: "asc" }, include: { teams: { include: { players: true } } } }),
    tools.mvp(tournamentId, {}, 10),
    tools.smashPoint(tournamentId),
  ]);
  const allPlayers = [];
  for (const m of matches) for (const t of m.teams) for (const p of t.players) allPlayers.push({ ...p, teamName: t.teamNameSnapshot, matchNo: m.matchNo });
  const topKill = [...allPlayers].sort((a, b) => b.kills - a.kills)[0] || null;
  const topDmg = [...allPlayers].sort((a, b) => b.damage - a.damage)[0] || null;
  return { tournament, detailed, matches, mvp, smash, topKill, topDmg };
}

function renderTournamentReport(tournamentId) {
  return collect(tournamentId).then((d) => new Promise((resolve, reject) => {
    try {
      const pdf = new PDFDocument({ size: "A4", margin: 40, info: { Title: `${d.tournament?.name || "Turnuva"} — Turnuva Raporu`, Author: require("./brand").BRAND_NAME } });
      const chunks = [];
      pdf.on("data", (c) => chunks.push(c));
      pdf.on("end", () => resolve(Buffer.concat(chunks)));
      pdf.on("error", reject);
      pdf.registerFont("R", FONT);
      pdf.font("R");
      const M = 40;
      const CW = pdf.page.width - M * 2;
      const ensure = (h) => { if (pdf.y + h > pdf.page.height - 50) pdf.addPage(); };
      const heading = (t) => { ensure(40); pdf.moveDown(0.6).fontSize(14).fillColor(RED).text(t, M).moveDown(0.3).fillColor("#000"); };

      // Başlık
      pdf.rect(0, 0, pdf.page.width, 80).fill("#0A0A0A");
      pdf.fillColor("#fff").fontSize(20).text(d.tournament?.name || "Turnuva", M, 22, { width: CW });
      pdf.fontSize(10).fillColor("#bbb").text(`Turnuva raporu · ${d.matches.length} kesinleşmiş maç · ${new Date().toLocaleString("tr-TR", { timeZone: "Europe/Istanbul" })}`, M, 50);
      pdf.fillColor("#000");
      pdf.y = 100;

      if (!d.matches.length) {
        pdf.fontSize(12).text("Henüz kesinleşmiş maç yok — rapor maçlar kesinleştikçe dolar.", M);
        pdf.end();
        return;
      }

      // Özet
      const champ = d.detailed.ranking[0];
      heading("Özet");
      pdf.fontSize(10);
      if (d.smash.enabled) {
        pdf.text(d.smash.champion
          ? `Smash point (${d.smash.target}) şampiyonu: ${d.smash.champion.teamName} — Maç ${d.smash.champion.matchNo}`
          : `Smash point hedefi ${d.smash.target}: henüz şampiyon yok${d.smash.onSmash.length ? ` (eşikte: ${d.smash.onSmash.map((s) => s.teamName).join(", ")})` : ""}`);
      }
      if (champ) pdf.text(`Genel sıralama lideri: ${champ.teamName} — ${champ.totalPoints} puan, ${champ.wins} galibiyet, ${champ.kills} kill`);
      if (d.mvp.players[0]) pdf.text(`MVP: ${d.mvp.players[0].nickname} (${d.mvp.players[0].teamName}) — ${num(d.mvp.players[0].score)}`);
      if (d.topKill) pdf.text(`Bir maçta en çok kill: ${d.topKill.nickname} (${d.topKill.teamName}) — ${d.topKill.kills}, Maç ${d.topKill.matchNo}`);
      if (d.topDmg) pdf.text(`Bir maçta en çok hasar: ${d.topDmg.nickname} (${d.topDmg.teamName}) — ${d.topDmg.damage}, Maç ${d.topDmg.matchNo}`);

      // Genel sıralama
      heading("Genel sıralama");
      const nos = d.detailed.matchNos;
      const fixed = [["#", 24], ["Takım", 150], ["Puan", 44], ["WWCD", 40], ["Kill", 36]];
      const per = Math.max(22, Math.min(36, (CW - fixed.reduce((s, c) => s + c[1], 0)) / Math.max(1, nos.length)));
      const cols = [...fixed, ...nos.map((n) => [`M${n}`, per])];
      const row = (vals, bold) => {
        ensure(16);
        let x = M;
        const y = pdf.y;
        pdf.fontSize(bold ? 9 : 9).fillColor(bold ? RED : "#000");
        vals.forEach((v, i) => { pdf.text(String(v ?? ""), x, y, { width: cols[i][1] - 4, lineBreak: false, ellipsis: true }); x += cols[i][1]; });
        pdf.y = y + 14;
      };
      row(cols.map((c) => c[0]), true);
      for (const r of d.detailed.ranking) row([r.rank, r.teamName, r.totalPoints, r.wins, r.kills, ...nos.map((n) => r.perMatch?.[n] ?? "-")]);
      pdf.fillColor("#000");

      // Maç sonuçları
      heading("Maç sonuçları");
      for (const m of d.matches) {
        const sorted = [...m.teams].sort((a, b) => (a.placement || 99) - (b.placement || 99));
        const w = sorted[0];
        const mostKills = [...m.teams].sort((a, b) => b.kills - a.kills)[0];
        ensure(16);
        pdf.fontSize(10).text(`Maç ${m.matchNo}${m.mapName ? ` · ${m.mapName}` : ""}${m.stageName ? ` · ${m.stageName}` : ""}${m.groupId ? ` · Grup ${m.groupId}` : ""} — Kazanan: ${w?.placement === 1 ? w.teamNameSnapshot : "—"} (${w?.kills ?? 0} kill)${mostKills ? ` · En çok kill: ${mostKills.teamNameSnapshot} (${mostKills.kills})` : ""}`, M, pdf.y, { width: CW });
      }

      // MVP
      heading("MVP — ilk 10");
      pdf.fontSize(8).fillColor("#555").text(`${d.mvp.formula}`, M).fillColor("#000").moveDown(0.3);
      for (const p of d.mvp.players) {
        ensure(14);
        pdf.fontSize(9).text(`${p.rank}. ${p.nickname} (${p.teamName}) — ${num(p.score)} · ${p.kills} kill · ${p.damage} hasar · ${p.knocks} düşürme · ${p.matches} maç`, M, pdf.y, { width: CW });
      }

      pdf.moveDown(1).fontSize(8).fillColor("#777").text(`Bu rapor ${require("./brand").BRAND_NAME} yayın motorunun kesinleşmiş maç kayıtlarından üretildi. Kesinleşmemiş (canlı/incelemede) maçlar dahil değildir.`, M, pdf.y, { width: CW });
      pdf.end();
    } catch (e) { reject(e); }
  }));
}

module.exports = { renderTournamentReport };
