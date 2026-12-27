import { useCallback, useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import api from '../../lib/api'
import { downloadBlob } from '../../lib/broadcastShareImage'
import { btnSm, label, section, h2 } from './styles'

// 2026-12-21 (B6) — sponsor görünürlük raporu: her sponsor yayın ekranında toplam ne kadar kaldı,
// kaç kez geldi, hangi ekranda / hangi maçta. Sunucu lib/broadcastSponsorReport.js. PDF indirilebilir.
const fmtDur = (sec) => {
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60
  return h ? `${h} sa ${m} dk` : m ? `${m} dk ${s} sn` : `${s} sn`
}

export default function SponsorReportCard({ tournamentId }) {
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [report, setReport] = useState(null)
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState(null)
  const qs = [from && `from=${from}`, to && `to=${to}`].filter(Boolean).join('&')

  const load = useCallback(async () => {
    setBusy(true)
    try {
      const r = await api.get(`/broadcast/tournaments/${tournamentId}/sponsor-report${qs ? `?${qs}` : ''}`)
      setReport(r.data.report)
    } catch (e) { toast.error(e.response?.data?.message || 'Rapor alınamadı') }
    setBusy(false)
  }, [tournamentId, qs])
  useEffect(() => { if (tournamentId) load() }, [tournamentId, load])

  const pdf = async () => {
    setBusy(true)
    try {
      const r = await api.get(`/broadcast/tournaments/${tournamentId}/sponsor-report.pdf${qs ? `?${qs}` : ''}`, { responseType: 'blob' })
      downloadBlob(r.data, 'sponsor-gorunurluk-raporu.pdf')
    } catch { toast.error('PDF indirilemedi') }
    setBusy(false)
  }

  const max = Math.max(1, ...(report?.sponsors || []).map((s) => s.seconds))
  return (
    <div className="card" style={section}>
      <p style={h2}>Sponsor görünürlük raporu</p>
      <p style={{ fontSize: 12, color: '#9999BB', marginTop: -6, marginBottom: 12, lineHeight: 1.5 }}>
        Her sponsorun yayın ekranında kaldığı toplam süre ve kaç kez ekrana geldiği. Panel önizlemeleri sayılmaz; OBS’te aynı anda birden çok ekran açıksa her biri ayrı sayılır.
        Bu özellikten önceki yayınlarda yalnız gösterim sayısı vardı, süre yoktu.
      </p>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 12 }}>
        <span style={label}>Tarih aralığı</span>
        <input className="input" type="date" value={from} onChange={(e) => setFrom(e.target.value)} style={{ width: 160 }} />
        <span style={{ color: '#8E8EA8' }}>–</span>
        <input className="input" type="date" value={to} onChange={(e) => setTo(e.target.value)} style={{ width: 160 }} />
        {(from || to) && <button className="btn-secondary" style={btnSm} onClick={() => { setFrom(''); setTo('') }}>Tümü</button>}
        <span style={{ flex: 1 }} />
        <button className="btn-secondary" style={btnSm} disabled={busy} onClick={load}>Yenile</button>
        <button className="btn-primary" style={btnSm} disabled={busy || !report} onClick={pdf}>PDF indir</button>
      </div>
      {!report ? <p style={{ color: '#8E8EA8', fontSize: 13 }}>Yükleniyor…</p>
        : !report.sponsors.length ? <p style={{ color: '#8E8EA8', fontSize: 13 }}>Organizasyonda sponsor yok.</p>
        : (
          <div style={{ display: 'grid', gap: 6 }}>
            {report.sponsors.map((s) => (
              <div key={s.id} style={{ background: '#0A0A12', border: '1px solid #242322', borderRadius: 8, padding: '8px 10px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer' }} onClick={() => setOpen(open === s.id ? null : s.id)}>
                  <span style={{ width: 180, fontSize: 13, fontWeight: 700, color: s.isActive ? '#E2E2F0' : '#8A8A94', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{s.name}{s.isActive ? '' : ' (pasif)'}</span>
                  <span style={{ flex: 1, height: 8, background: '#242322', borderRadius: 4, overflow: 'hidden' }}>
                    <span style={{ display: 'block', height: '100%', width: `${(s.seconds / max) * 100}%`, background: 'var(--brand)' }} />
                  </span>
                  <span style={{ width: 110, textAlign: 'right', fontSize: 13, color: '#E2E2F0' }}>{fmtDur(s.seconds)}</span>
                  <span style={{ width: 100, textAlign: 'right', fontSize: 12, color: '#8E8EA8' }}>{s.impressions} gösterim</span>
                </div>
                {open === s.id && (
                  <div style={{ fontSize: 12, color: '#C8C8DC', marginTop: 8, lineHeight: 1.6 }}>
                    {s.scenes.length ? <div><b>Ekrana göre:</b> {s.scenes.map((x) => `${x.name} ${fmtDur(x.seconds)}`).join(' · ')}</div> : <div style={{ color: '#8E8EA8' }}>Süre kaydı yok.</div>}
                    {s.matches.length ? <div><b>Maça göre:</b> {s.matches.map((x) => `Maç ${x.matchNo} ${fmtDur(x.seconds)}`).join(' · ')}</div> : null}
                  </div>
                )}
              </div>
            ))}
            <p style={{ fontSize: 12, color: '#8E8EA8', marginTop: 4 }}>Toplam sponsorlu süre: {fmtDur(report.totalSeconds)}</p>
          </div>
        )}
    </div>
  )
}
