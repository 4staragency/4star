import { useCallback, useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import api from '../../lib/api'
import { btnSm, label, section, h2 } from './styles'
import { ScaledFrame } from './LivePreviewPanel'

// 2026-12-21 (B2-B5) — "Görünüm → Yeni ekranlar": Turnuva şampiyonu, Maç arası, Yayın kapanışı
// ekranlarının yazıları + yorumcu isim bandı. Yayın seçenekleri ucuyla kaydedilir
// (`extraScreens`, tam değiştirme → AdminLog + Geri al). Boş alan = ekranın varsayılan yazısı.
// Önizleme kayıtlı hâli gösterir (Kaydet'ten sonra yenilenir).
const storeKey = (tid) => `wos-preview-token-${tid}`
const SCREENS = [
  { key: 'sampiyon', label: 'Turnuva şampiyonu' },
  { key: 'ara', label: 'Maç arası' },
  { key: 'kapanis', label: 'Yayın kapanışı' },
  { key: 'live', label: 'Canlı maç (yorumcu bandı)' },
]
const EMPTY = {
  champion: { title: '', prizeText: '' },
  intermission: { title: '', message: '' },
  closing: { title: '', message: '', nextText: '' },
  casters: [],
  casterSide: 'left',
}

export default function ExtraScreensPanel({ tournamentId, matchId, setPreview }) {
  const [draft, setDraft] = useState(null)
  const [saved, setSaved] = useState(null)
  const [busy, setBusy] = useState(false)
  const [token, setToken] = useState(null)
  const [screen, setScreen] = useState('sampiyon')
  const [reloadKey, setReloadKey] = useState(0)
  const origin = typeof window !== 'undefined' ? window.location.origin : ''

  const load = useCallback(async () => {
    try {
      const r = await api.get(`/broadcast/tournaments/${tournamentId}/broadcast-options`)
      const v = { ...EMPTY, ...(r.data.options?.extraScreens || {}) }
      setDraft(v); setSaved(v)
    } catch (e) { toast.error(e.response?.data?.message || 'Ayarlar yüklenemedi') }
  }, [tournamentId])
  useEffect(() => { if (tournamentId) load() }, [tournamentId, load])

  // önizleme anahtarı: Canlı Önizleme kartıyla aynı (sekme boyunca saklı)
  useEffect(() => {
    if (!tournamentId) return undefined
    let alive = true
    ;(async () => {
      try {
        const s = JSON.parse(sessionStorage.getItem(storeKey(tournamentId)) || 'null')
        if (s?.token && (!s.expiresAt || new Date(s.expiresAt).getTime() > Date.now() + 600e3)) { if (alive) setToken(s.token); return }
      } catch { /* yenisi alınır */ }
      try {
        const r = await api.post(`/broadcast/tournaments/${tournamentId}/overlay-token`, { label: 'Panel önizleme', expiresInHours: 12, purpose: 'preview' })
        sessionStorage.setItem(storeKey(tournamentId), JSON.stringify({ token: r.data.token, expiresAt: r.data.expiresAt }))
        if (alive) setToken(r.data.token)
      } catch { /* önizleme olmadan da düzenlenir */ }
    })()
    return () => { alive = false }
  }, [tournamentId])

  const dirty = draft && saved && JSON.stringify(draft) !== JSON.stringify(saved)
  const set = (sec, k, v) => setDraft((d) => ({ ...d, [sec]: { ...d[sec], [k]: v } }))
  const setCaster = (i, patch) => setDraft((d) => ({ ...d, casters: d.casters.map((c, j) => (j === i ? { ...c, ...patch } : c)) }))

  const save = async () => {
    setBusy(true)
    try {
      const r = await api.patch(`/broadcast/tournaments/${tournamentId}/broadcast-options`, { extraScreens: draft })
      const v = { ...EMPTY, ...(r.data.options?.extraScreens || draft) }
      setDraft(v); setSaved(v); setReloadKey((k) => k + 1)
      toast.success('Kaydedildi — yayındaki ekran da güncellendi')
    } catch (e) { toast.error(e.response?.data?.message || 'Kaydedilemedi') }
    setBusy(false)
  }

  if (!draft) return <div className="card" style={section}><p style={{ color: '#8E8EA8' }}>Yükleniyor…</p></div>

  const src = token && matchId ? `${origin}/broadcast/${tournamentId}/${screen}?matchId=${matchId}&token=${token}&follow=preview` : null
  const field = (sec, k, title, max, ph) => (
    <label style={{ display: 'block', marginBottom: 8 }}>
      <span style={label}>{title} <span style={{ color: '#8A8A94' }}>({(draft[sec][k] || '').length}/{max})</span></span>
      <input className="input" maxLength={max} value={draft[sec][k] || ''} placeholder={ph} onChange={(e) => set(sec, k, e.target.value)} style={{ width: '100%' }} />
    </label>
  )

  return (
    <div className="card" style={section}>
      <p style={h2}>Yeni ekranlar</p>
      <p style={{ fontSize: 12, color: '#9999BB', marginTop: -6, marginBottom: 14, lineHeight: 1.5 }}>
        Boş bıraktığınız alanda ekranın kendi yazısı çıkar. Ekranları Yayın masası → Sahne’den seçip yayına alırsınız: Maç arası “Maç öncesi”, şampiyon ve kapanış “Maç sonrası” altında. Yorumcu bandı Canlı maç ekranının aç/kapa listesinde.
      </p>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 16 }}>
        <div>
          <Box title="Turnuva şampiyonu">
            {field('champion', 'title', 'Başlık', 40, 'TURNUVA ŞAMPİYONU')}
            {field('champion', 'prizeText', 'Ödül yazısı', 60, 'Boşsa turnuvanın ödül havuzu yazar')}
          </Box>
          <Box title="Maç arası">
            {field('intermission', 'title', 'Başlık', 40, 'MAÇ ARASI')}
            {field('intermission', 'message', 'Mesaj', 90, 'Kısa bir aradayız, sıradaki maç birazdan başlıyor')}
            <p style={{ fontSize: 11, color: '#8E8EA8' }}>Geri sayım, Yayın masası → Ekrandaki bilgiler’deki sayaçtır.</p>
          </Box>
          <Box title="Yayın kapanışı">
            {field('closing', 'title', 'Başlık', 40, 'İZLEDİĞİNİZ İÇİN TEŞEKKÜRLER')}
            {field('closing', 'message', 'Mesaj', 90, 'Bir sonraki yayında görüşmek üzere')}
            {field('closing', 'nextText', 'Sonraki yayın', 60, 'ör. YARIN 20:00')}
            <p style={{ fontSize: 11, color: '#8E8EA8' }}>Sosyal hesaplar “Yayın başlıyor ekranı”ndakilerdir.</p>
          </Box>
          <Box title={`Yorumcular (en fazla 4, ekranda aynı anda 2)`}>
            {draft.casters.map((c, i) => (
              <div key={i} style={{ display: 'grid', gridTemplateColumns: '1fr 110px 120px auto auto', gap: 6, marginBottom: 6, alignItems: 'center' }}>
                <input className="input" maxLength={32} placeholder="Ad Soyad" value={c.name} onChange={(e) => setCaster(i, { name: e.target.value })} />
                <input className="input" maxLength={24} placeholder="Yorumcu" value={c.role} onChange={(e) => setCaster(i, { role: e.target.value })} />
                <input className="input" maxLength={32} placeholder="@hesap" value={c.handle} onChange={(e) => setCaster(i, { handle: e.target.value })} />
                <label style={{ fontSize: 12, color: '#C8C8DC', display: 'flex', gap: 4, alignItems: 'center' }} title="Ekranda göster">
                  <input type="checkbox" checked={c.on !== false} onChange={(e) => setCaster(i, { on: e.target.checked })} /> Ekranda
                </label>
                <button className="btn-secondary" style={{ ...btnSm, padding: '4px 8px', color: '#FF6B8B' }} onClick={() => setDraft((d) => ({ ...d, casters: d.casters.filter((_, j) => j !== i) }))}>Sil</button>
              </div>
            ))}
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              {draft.casters.length < 4 && <button className="btn-secondary" style={btnSm} onClick={() => setDraft((d) => ({ ...d, casters: [...d.casters, { name: '', role: '', handle: '', on: true }] }))}>+ Yorumcu ekle</button>}
              <span style={{ fontSize: 12, color: '#8E8EA8' }}>Konum:</span>
              {['left', 'right'].map((s) => (
                <button key={s} className={draft.casterSide === s ? 'btn-primary' : 'btn-secondary'} style={btnSm} onClick={() => setDraft((d) => ({ ...d, casterSide: s }))}>{s === 'left' ? 'Sol alt' : 'Sağ alt'}</button>
              ))}
            </div>
          </Box>
          <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
            <button className="btn-primary" style={btnSm} disabled={busy || !dirty} onClick={save}>{busy ? 'Kaydediliyor…' : 'Kaydet'}</button>
            {dirty && <button className="btn-secondary" style={btnSm} onClick={() => setDraft(saved)}>Vazgeç</button>}
          </div>
        </div>

        <div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
            {SCREENS.map((s) => (
              <button key={s.key} className={screen === s.key ? 'btn-primary' : 'btn-secondary'} style={btnSm} onClick={() => setScreen(s.key)}>{s.label}</button>
            ))}
          </div>
          {src ? <ScaledFrame src={src} title="Yeni ekran önizlemesi" frameKey={`${src}-${reloadKey}`} /> : <p style={{ fontSize: 12, color: '#8E8EA8' }}>Önizleme için yukarıdan bir maç seçin.</p>}
          <p style={{ fontSize: 11, color: '#8A8A94', marginTop: 6 }}>Kayıtlı hâl gösterilir. Yorumcu bandını Canlı maç’ta görmek için Yayın masası’nda “Yorumcu isim bandı”nı açın.</p>
          {setPreview && screen !== 'live' && (
            <button className="btn-secondary" style={{ ...btnSm, marginTop: 6 }} onClick={() => setPreview(screen)}>Yayın masasında önizlemeye al</button>
          )}
        </div>
      </div>
    </div>
  )
}

function Box({ title, children }) {
  return (
    <div style={{ background: '#0A0A12', border: '1px solid #242322', borderRadius: 10, padding: 12, marginBottom: 12 }}>
      <p style={{ fontSize: 13, fontWeight: 700, color: '#E2E2F0', marginBottom: 8 }}>{title}</p>
      {children}
    </div>
  )
}
