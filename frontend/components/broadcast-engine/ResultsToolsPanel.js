import { useCallback, useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import api from '../../lib/api'
import { btnSm, label, section, h2, resolveImg } from './styles'
import { renderMatchShareImage, downloadBlob } from '../../lib/broadcastShareImage'

// 2026-12-15 (kullanıcı seçimi d2/d3/d4/c3/c4) — "Sonuçlar → Aşamalar, MVP ve rapor".
//   Smash point durumu (kural "Puan kuralı" sekmesinde), aşama/grup sıralamaları + üst tura
//   aktarma, turnuva MVP'si (formül görünür), turnuva sonu PDF raporu, maç sonu paylaşım görseli.
export default function ResultsToolsPanel({ tournamentId, matchState, matches, reloadMatches }) {
  const [stages, setStages] = useState(null)
  const [mvp, setMvp] = useState(null)
  const [smash, setSmash] = useState(null)
  const [adv, setAdv] = useState({ stageName: '', groupIds: [], topN: 8, targetMatchId: '' })
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    try {
      const [s, m, sp] = await Promise.all([
        api.get(`/broadcast/tournaments/${tournamentId}/stages`),
        api.get(`/broadcast/tournaments/${tournamentId}/mvp?limit=10`),
        api.get(`/broadcast/tournaments/${tournamentId}/smash-point`),
      ])
      setStages(s.data.stages || [])
      const firstStage = (s.data.stages || [])[0]
      if (firstStage) setAdv((a) => ((s.data.stages || []).some((x) => (x.stageName || '') === a.stageName) ? a : { ...a, stageName: firstStage.stageName || '', groupIds: [] }))
      setMvp(m.data)
      setSmash(sp.data)
    } catch (e) { toast.error(e.response?.data?.message || 'Sonuçlar yüklenemedi') }
  }, [tournamentId])
  useEffect(() => { if (tournamentId) load() }, [tournamentId, load])

  const targets = (matches || []).filter((m) => ['PENDING', 'ROLLED_BACK'].includes(m.status))
  const curStage = (stages || []).find((s) => (s.stageName || '') === adv.stageName)

  const advance = async () => {
    if (!adv.targetMatchId) return toast.error('Hedef maçı seçin')
    if (!window.confirm(`Seçili sıralamanın ilk ${adv.topN} takımı (oyuncularıyla) hedef maça eklenecek. Devam edilsin mi?`)) return
    setBusy(true)
    try {
      const r = await api.post(`/broadcast/tournaments/${tournamentId}/stages/advance`, { stageName: adv.stageName || null, groupIds: adv.groupIds, topN: Number(adv.topN), targetMatchId: adv.targetMatchId })
      toast.success(`${r.data.added?.length || 0} takım Maç ${r.data.targetMatchNo}'a aktarıldı`)
      reloadMatches?.()
    } catch (e) { toast.error(e.response?.data?.message || 'Aktarılamadı') }
    setBusy(false)
  }

  const downloadPdf = async () => {
    setBusy(true)
    try {
      const r = await api.get(`/broadcast/tournaments/${tournamentId}/report.pdf`, { responseType: 'blob' })
      downloadBlob(r.data, `turnuva-raporu.pdf`)
    } catch (e) { toast.error('Rapor indirilemedi') }
    setBusy(false)
  }

  const shareImage = async () => {
    if (!matchState) return
    setBusy(true)
    try {
      const rows = [...(matchState.teams || [])]
        .sort((a, b) => (a.placement || 99) - (b.placement || 99) || b.totalPoints - a.totalPoints)
        .map((t, i) => ({ placement: t.placement || i + 1, teamName: t.teamName, tag: t.tag, logo: t.logo, kills: t.kills, totalPoints: t.totalPoints }))
      const best = [...(matchState.players || [])].sort((a, b) => b.kills - a.kills || b.damage - a.damage)[0]
      const blob = await renderMatchShareImage({
        tournamentName: matchState.tournamentName, matchNo: matchState.matchNo, mapName: matchState.mapName, stageName: matchState.stageName,
        rows, resolveImg, mvp: best && best.kills > 0 ? best : null,
      })
      if (!blob) throw new Error('blob')
      downloadBlob(blob, `mac-${matchState.matchNo}-sonuc.png`)
    } catch { toast.error('Görsel oluşturulamadı') }
    setBusy(false)
  }

  return (
    <>
      <div className="card" style={section}>
        <p style={h2}>Dışa aktar</p>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="btn-primary" data-share-image style={btnSm} disabled={busy || !matchState} onClick={shareImage}>Maç sonu paylaşım görseli (1080×1920)</button>
          <button type="button" className="btn-secondary" data-report-pdf style={btnSm} disabled={busy} onClick={downloadPdf}>Turnuva raporu (PDF)</button>
        </div>
        <p style={{ fontSize: 11, color: '#8E8EA8', marginTop: 6 }}>Görsel seçili maçın o anki sonucundan tarayıcıda çizilir (hikâye boyutu). Rapor yalnız kesinleşmiş maçları içerir.</p>
      </div>

      <div className="card" style={section}>
        <p style={h2}>Smash point</p>
        {!smash ? <p style={{ color: '#8E8EA8', fontSize: 13 }}>Yükleniyor…</p> : !smash.enabled ? (
          <p style={{ color: '#8E8EA8', fontSize: 13 }}>Kapalı. Açmak için &quot;Puan kuralı&quot; sekmesinde hedef puan girin.</p>
        ) : (
          <div style={{ fontSize: 13, color: '#C8C8DC', display: 'grid', gap: 4 }}>
            <span>Hedef: <b>{smash.target}</b> puan. Hedefe ulaşan takım, sonraki maçlardan birini kazanınca şampiyon olur.</span>
            {smash.champion
              ? <span data-smash-champion style={{ color: '#00C776', fontWeight: 700 }}>Şampiyon: {smash.champion.teamName} (Maç {smash.champion.matchNo})</span>
              : <span>Henüz şampiyon yok.</span>}
            {smash.onSmash.length > 0 && <span>Eşikte: {smash.onSmash.map((s) => `${s.teamName} (${s.totalPoints})`).join(', ')}</span>}
          </div>
        )}
      </div>

      <div className="card" style={section}>
        <p style={h2}>Turnuva MVP</p>
        {mvp && <p style={{ fontSize: 12, color: '#8E8EA8', marginBottom: 8 }}>{mvp.formula} · {mvp.matchesCounted} kesinleşmiş maç. OBS&apos;te göstermek için &quot;Turnuva MVP&quot; sahnesi.</p>}
        {!mvp?.players?.length ? <p style={{ color: '#8E8EA8', fontSize: 13 }}>Henüz kesinleşmiş maç yok.</p> : (
          <table className="table" style={{ width: '100%', fontSize: 13 }}>
            <thead><tr><th>#</th><th>Oyuncu</th><th>Takım</th><th>Kill</th><th>Hasar</th><th>Düşürme</th><th>Asist</th><th>Maç</th><th>Puan</th></tr></thead>
            <tbody>
              {mvp.players.map((p) => (
                <tr key={p.key}><td>{p.rank}</td><td>{p.nickname}</td><td>{p.tag || p.teamName}</td><td>{p.kills}</td><td>{p.damage}</td><td>{p.knocks}</td><td>{p.assists}</td><td>{p.matches}</td><td><b>{String(p.score).replace('.', ',')}</b></td></tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="card" style={section}>
        <p style={h2}>Aşamalar ve gruplar</p>
        <p style={{ fontSize: 12, color: '#8E8EA8', marginBottom: 10 }}>Maçların aşama ve grubu &quot;Maç ve Takımlar → Maç bilgileri&quot;nden verilir. Her grup kendi kesinleşmiş maçlarıyla sıralanır.</p>
        {(stages || []).map((st) => (
          <div key={st.stageName || '-'} style={{ marginBottom: 14 }}>
            <p style={{ fontSize: 14, fontWeight: 700, color: '#E2E2F0', marginBottom: 6 }}>{st.stageName || 'Aşamasız'}</p>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 8 }}>
              {st.groups.map((g) => (
                <div key={g.groupId || '-'} data-stage-group style={{ background: '#0D0D14', borderRadius: 8, padding: 10 }}>
                  <p style={{ fontSize: 12, color: 'var(--brand)', fontWeight: 700 }}>{g.groupId ? `Grup ${g.groupId}` : 'Grupsuz'} · {g.finalized}/{g.matches.length} maç kesinleşti</p>
                  {g.ranking.slice(0, 16).map((r) => (
                    <div key={r.teamId} style={{ display: 'flex', gap: 8, fontSize: 12, color: '#C8C8DC', padding: '2px 0' }}>
                      <span style={{ width: 20 }}>{r.rank}</span>
                      {r.logo && <img src={resolveImg(r.logo)} alt="" style={{ width: 16, height: 16, objectFit: 'contain' }} />}
                      <span style={{ flex: 1 }}>{r.teamName}</span>
                      <b>{r.totalPoints}</b>
                    </div>
                  ))}
                  {!g.ranking.length && <p style={{ fontSize: 12, color: '#55556A' }}>Kesinleşmiş maç yok</p>}
                </div>
              ))}
            </div>
          </div>
        ))}

        <div style={{ borderTop: '1px solid #2C2B2A', paddingTop: 12, marginTop: 4 }}>
          <span style={label}>Üst tura aktar (ilk N takım, oyuncularıyla)</span>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <select className="input" data-adv-stage value={adv.stageName} onChange={(e) => setAdv((a) => ({ ...a, stageName: e.target.value, groupIds: [] }))}>
              {(stages || []).map((s) => <option key={s.stageName || '-'} value={s.stageName || ''}>{s.stageName || 'Aşamasız'}</option>)}
            </select>
            {curStage && curStage.groups.length > 1 && curStage.groups.map((g) => (
              <label key={g.groupId || '-'} style={{ fontSize: 12, color: '#C8C8DC', display: 'flex', gap: 4, alignItems: 'center' }}>
                <input type="checkbox" checked={adv.groupIds.includes(g.groupId)} onChange={(e) => setAdv((a) => ({ ...a, groupIds: e.target.checked ? [...a.groupIds, g.groupId] : a.groupIds.filter((x) => x !== g.groupId) }))} />
                {g.groupId ? `Grup ${g.groupId}` : 'Grupsuz'}
              </label>
            ))}
            <span style={{ fontSize: 12, color: '#8E8EA8' }}>ilk</span>
            <input className="input" type="number" min={1} max={64} data-adv-topn value={adv.topN} onChange={(e) => setAdv((a) => ({ ...a, topN: e.target.value }))} style={{ width: 70 }} />
            <span style={{ fontSize: 12, color: '#8E8EA8' }}>takım →</span>
            <select className="input" data-adv-target value={adv.targetMatchId} onChange={(e) => setAdv((a) => ({ ...a, targetMatchId: e.target.value }))}>
              <option value="">Hedef maç…</option>
              {targets.map((m) => <option key={m.id} value={m.id}>Maç {m.matchNo}{m.stageName ? ` · ${m.stageName}` : ''}</option>)}
            </select>
            <button type="button" className="btn-primary" style={btnSm} disabled={busy || !adv.targetMatchId} onClick={advance}>Aktar</button>
          </div>
          <p style={{ fontSize: 11, color: '#8E8EA8', marginTop: 4 }}>Birden çok grup seçilirse her gruptan ilk N alınır. Hedef maç başlamamış olmalı; maçta zaten olan takım atlanır.</p>
        </div>
      </div>
    </>
  )
}
