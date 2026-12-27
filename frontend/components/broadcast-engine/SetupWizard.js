import { useState, useEffect } from 'react'
import toast from 'react-hot-toast'
import api from '../../lib/api'
import { btnSm, section, h2 } from './styles'
import ObsCollectionCard from './ObsCollectionCard'

// 2026-12-22 (A4) — ilk kurulum sihirbazı: maç → takımlar → logolar → OBS dosyası → prova.
// Her adım mevcut uçları kullanır (yeni kural yok); durum gerçek veriden okunur,
// yalnız "OBS dosyası indirildi" bilgisi bu tarayıcıda tutulur.
const OBS_KEY = (tid) => `wos-wizard-obs:${tid}`

export default function SetupWizard({ tournamentId, matches, selectedMatchId, matchState, onMatchCreated, reloadMatch, goTab }) {
  const [bulk, setBulk] = useState('')
  const [busy, setBusy] = useState(false)
  const [obsDone, setObsDone] = useState(false)
  useEffect(() => { try { setObsDone(localStorage.getItem(OBS_KEY(tournamentId)) === '1') } catch { /* yok */ } }, [tournamentId])

  const teams = matchState?.teams || []
  const noLogo = teams.filter((t) => !t.logo).length
  const steps = [
    { key: 'match', title: 'Maçı oluşturun', done: matches.length > 0 && !!selectedMatchId },
    { key: 'teams', title: 'Takımları ekleyin', done: teams.length > 0 },
    { key: 'logos', title: 'Logoları yükleyin', done: teams.length > 0 && noLogo === 0 },
    { key: 'obs', title: 'OBS dosyasını indirin', done: obsDone },
    { key: 'test', title: 'Prova yapın', done: false },
  ]
  const current = steps.findIndex((s) => !s.done)

  const createFirst = async () => {
    setBusy(true)
    try {
      const next = matches.reduce((m, x) => Math.max(m, x.matchNo || 0), 0) + 1
      const r = await api.post(`/broadcast/tournaments/${tournamentId}/matches`, { matchNo: next, totalMatches: Math.max(6, next) })
      toast.success(`Maç ${next} oluşturuldu`)
      await onMatchCreated?.(r.data.match.id)
    } catch (e) { toast.error(e.response?.data?.message || 'Oluşturulamadı') }
    setBusy(false)
  }

  const addTeams = async () => {
    if (!bulk.trim()) return
    setBusy(true)
    try {
      const r = await api.post(`/broadcast/matches/${selectedMatchId}/guest-teams/bulk`, { text: bulk })
      toast.success(`${r.data.added?.length || 0} takım eklendi${r.data.skipped?.length ? `, ${r.data.skipped.length} satır atlandı` : ''}`)
      if (!r.data.skipped?.length) setBulk('')
      reloadMatch?.()
    } catch (e) { toast.error(e.response?.data?.message || 'Eklenemedi') }
    setBusy(false)
  }

  const box = (i) => ({
    border: `1px solid ${i === current ? 'var(--brand)' : 'rgba(255,255,255,.08)'}`,
    background: i === current ? 'rgba(23,69,184,.06)' : 'rgba(255,255,255,.02)',
    borderRadius: 10, padding: 14, marginBottom: 10,
  })
  const badge = (s, i) => (
    <span style={{ width: 24, height: 24, borderRadius: 12, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 800, flexShrink: 0,
      background: s.done ? '#16A34A' : i === current ? 'var(--brand)' : '#2F2E2D', color: '#fff' }}>{s.done ? '✓' : i + 1}</span>
  )
  const head = (s, i) => (
    <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: i === current || s.key === 'obs' || s.key === 'test' ? 10 : 0 }}>
      {badge(s, i)}
      <b style={{ color: '#E2E2F0', fontSize: 14 }}>{s.title}</b>
      {s.done && <span style={{ fontSize: 12, color: '#4ADE80' }}>tamam</span>}
    </div>
  )

  return (
    <div className="card" style={section}>
      <p style={h2}>Kurulum sihirbazı</p>
      <p style={{ fontSize: 12, color: '#9999BB', marginTop: -6, marginBottom: 12, lineHeight: 1.5 }}>
        İlk yayından önce bu beş adımı sırayla yapın. Adımlar gerçek veriden kontrol edilir; bitenler yeşil olur.
      </p>

      <div style={box(0)}>
        {head(steps[0], 0)}
        {!steps[0].done && (matches.length === 0
          ? <button className="btn-primary" style={btnSm} disabled={busy} onClick={createFirst}>Maç 1’i oluştur</button>
          : <p style={{ fontSize: 12, color: '#C8C8DC' }}>Yukarıdaki listeden bir maç seçin.</p>)}
      </div>

      <div style={box(1)}>
        {head(steps[1], 1)}
        {steps[0].done && !steps[1].done && (
          <>
            <p style={{ fontSize: 12, color: '#9999BB', marginBottom: 6 }}>
              Her satıra bir takım: <code>numara; Takım adı; ETİKET; oyuncu1, oyuncu2</code> (Excel’den kopyalarken sekme de olur). Siteye kayıtlı olmaları gerekmez.
            </p>
            <textarea className="input" rows={6} value={bulk} onChange={(e) => setBulk(e.target.value)} placeholder={'1; Kartal Espor; KRT; Ali, Veli, Can, Efe\n2; Gece Kurtları; GKR; Mert, Arda'} style={{ width: '100%', fontFamily: 'monospace', fontSize: 12 }} />
            <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
              <button className="btn-primary" style={btnSm} disabled={busy || !bulk.trim()} onClick={addTeams}>Takımları ekle</button>
              <button className="btn-secondary" style={btnSm} onClick={() => goTab('slots')}>Slot tablosundan getir</button>
            </div>
          </>
        )}
        {steps[1].done && <p style={{ fontSize: 12, color: '#C8C8DC', marginTop: 6 }}>{teams.length} takım hazır.</p>}
      </div>

      <div style={box(2)}>
        {head(steps[2], 2)}
        {steps[1].done && !steps[2].done && (
          <>
            <p style={{ fontSize: 12, color: '#C8C8DC', marginBottom: 8 }}>{noLogo} takımın logosu yok. Logosuz takımlar ekranda kısaltmasıyla görünür.</p>
            <button className="btn-secondary" style={btnSm} onClick={() => goTab('roster')}>Kadro ve lobi’de logoları yükle</button>
          </>
        )}
      </div>

      <div style={box(3)}>
        {head(steps[3], 3)}
        <ObsCollectionCard tournamentId={tournamentId} compact onDone={() => { setObsDone(true); try { localStorage.setItem(OBS_KEY(tournamentId), '1') } catch { /* yok */ } }} />
      </div>

      <div style={box(4)}>
        {head(steps[4], 4)}
        <p style={{ fontSize: 12, color: '#C8C8DC', marginBottom: 8 }}>
          Prova modu turnuvanın gizli bir kopyasını açar; ekranlarda PROVA yazar, gerçek puanlara dokunmaz. Sahneleri tek tek yayına alıp OBS’te kontrol edin.
        </p>
        <button className="btn-secondary" style={btnSm} onClick={() => goTab('testtools')}>Prova ve test’e git</button>
      </div>
    </div>
  )
}
