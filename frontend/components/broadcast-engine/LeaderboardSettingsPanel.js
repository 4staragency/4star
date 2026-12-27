import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import toast from 'react-hot-toast'
import api from '../../lib/api'
import { btnSm, label, section, h2 } from './styles'
import { ScaledFrame } from './LivePreviewPanel'

// 2026-12-16 — "Görünüm → Puan tablosu" (kullanıcı: "puan tablosunu daha profesyonel, premium
// ve düzenlenebilir yap"). Taslak sağdaki gerçek OBS sayfasına (?lbdraft=1) anında postMessage ile
// gider; "Kaydet" ile yayın seçeneklerine yazılır (AdminLog + Geri al) ve açık OBS ekranları
// kendiliğinden yenilenir. Sunucu kuralları: backend/lib/broadcastOptions.cleanLeaderboard.
const DEFAULT = {
  title: '', layout: 'full', side: 'right', top: 200, size: 100, rows: 16,
  eliminated: 'dim', nameMode: 'name', highlightTop: 3,
  cols: { logo: true, alive: true, kills: true, place: false, flag: false },
  showSponsor: true, applyLive: true,
}
const norm = (o) => ({ ...DEFAULT, ...(o || {}), cols: { ...DEFAULT.cols, ...(o?.cols || {}) } })
const COLS = [['logo', 'Takım logosu'], ['alive', 'Ayakta (4 çubuk)'], ['kills', 'Eleme sayısı'], ['place', 'Maçtaki sıra'], ['flag', 'Ülke bayrağı']]
const ELIM = [['dim', 'Soluk kalsın', 'Yerinde durur, üstü çizili ve soluk'], ['bottom', 'Sona taşı', 'Ayaktakiler üstte, elenenler altta'], ['hide', 'Gizle', 'Elenen takım tablodan kalkar']]
const storeKey = (tid) => `wos-preview-token-${tid}`

function Box({ title, desc, children }) {
  return (
    <div style={{ background: '#0D0D14', border: '1px solid #242322', borderRadius: 10, padding: 14, marginBottom: 12 }}>
      <div style={{ fontSize: 13, fontWeight: 700, color: '#E2E2F0', marginBottom: desc ? 2 : 10 }}>{title}</div>
      {desc && <p style={{ fontSize: 11, color: '#8E8EA8', margin: '0 0 10px' }}>{desc}</p>}
      {children}
    </div>
  )
}

function Seg({ value, options, onChange, attr }) {
  return (
    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
      {options.map(([v, l, d]) => (
        <button key={v} type="button" title={d || ''} {...{ [attr]: v }} onClick={() => onChange(v)}
          style={{ ...btnSm, border: `1px solid ${value === v ? 'var(--brand)' : '#302F2E'}`, background: value === v ? 'color-mix(in srgb, var(--wos-brand, var(--brand)) 18%, transparent)' : '#181716', color: value === v ? '#fff' : '#B8B8CC', borderRadius: 8, cursor: 'pointer' }}>
          {l}
        </button>
      ))}
    </div>
  )
}

function Slider({ name, value, min, max, step = 1, unit = '', onChange, attr }) {
  return (
    <label style={{ display: 'block', marginBottom: 8 }}>
      <span style={{ ...label, display: 'flex' }}>{name}<b style={{ marginLeft: 'auto', color: '#E2E2F0' }}>{value}{unit}</b></span>
      <input type="range" {...{ [attr]: '1' }} min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} style={{ width: '100%', accentColor: 'var(--brand)' }} />
    </label>
  )
}

export default function LeaderboardSettingsPanel({ tournamentId, matchId }) {
  const [saved, setSaved] = useState(null)
  const [draft, setDraft] = useState(null)
  const [busy, setBusy] = useState(false)
  const [token, setToken] = useState(null)
  const [view, setView] = useState('leaderboard') // önizlenen ekran: leaderboard | live
  const frameRef = useRef(null)
  const origin = typeof window !== 'undefined' ? window.location.origin : ''

  const load = useCallback(async () => {
    try {
      const r = await api.get(`/broadcast/tournaments/${tournamentId}/broadcast-options`)
      const s = norm(r.data.options.leaderboard)
      setSaved(s); setDraft(s)
    } catch (e) { toast.error(e.response?.data?.message || 'Ayarlar yüklenemedi') }
  }, [tournamentId])
  useEffect(() => { if (tournamentId) load() }, [tournamentId, load])

  // önizleme token'ı: Canlı Önizleme kartıyla aynı (sekme boyunca saklı)
  useEffect(() => {
    if (!tournamentId) return undefined
    let alive = true
    ;(async () => {
      try {
        const s = JSON.parse(sessionStorage.getItem(storeKey(tournamentId)) || 'null')
        if (s?.token && (!s.expiresAt || new Date(s.expiresAt).getTime() > Date.now() + 600e3)) { if (alive) setToken(s.token); return }
      } catch { /* yenisi */ }
      try {
        const r = await api.post(`/broadcast/tournaments/${tournamentId}/overlay-token`, { label: 'Panel önizleme', expiresInHours: 12, purpose: 'preview' })
        sessionStorage.setItem(storeKey(tournamentId), JSON.stringify({ token: r.data.token, expiresAt: r.data.expiresAt }))
        if (alive) setToken(r.data.token)
      } catch { /* önizleme olmadan da düzenlenir */ }
    })()
    return () => { alive = false }
  }, [tournamentId])

  const send = useCallback(() => {
    const w = frameRef.current?.contentWindow
    if (w && draft) w.postMessage({ type: 'wos-lb-draft', config: draft }, origin)
  }, [draft, origin])
  useEffect(() => { const t = setTimeout(send, 100); return () => clearTimeout(t) }, [send])
  useEffect(() => {
    const onMsg = (e) => { if (e.origin === origin && e.data?.type === 'wos-lb-ready') send() }
    window.addEventListener('message', onMsg)
    return () => window.removeEventListener('message', onMsg)
  }, [send, origin])

  const dirty = useMemo(() => JSON.stringify(draft) !== JSON.stringify(saved), [draft, saved])
  const set = (patch) => setDraft((d) => ({ ...d, ...patch }))
  const setCol = (k, v) => setDraft((d) => ({ ...d, cols: { ...d.cols, [k]: v } }))

  const save = async () => {
    setBusy(true)
    try {
      const r = await api.patch(`/broadcast/tournaments/${tournamentId}/broadcast-options`, { leaderboard: draft })
      const s = norm(r.data.options.leaderboard)
      setSaved(s); setDraft(s)
      toast.success('Kaydedildi — OBS ekranı güncellendi')
    } catch (e) { toast.error(e.response?.data?.message || 'Kaydedilemedi') }
    setBusy(false)
  }

  if (!draft) return <div className="card" style={section}><p style={{ color: '#8E8EA8', fontSize: 13 }}>Yükleniyor…</p></div>

  const scene = view === 'live' ? 'live' : 'leaderboard'
  const previewSrc = token && matchId ? `${origin}/broadcast/${tournamentId}/${scene}?matchId=${matchId}&token=${token}&lbdraft=1` : null
  const sideMatters = draft.layout === 'side' || draft.applyLive

  return (
    <div className="card" style={section} data-lb-panel>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 6 }}>
        <p style={{ ...h2, marginBottom: 0 }}>Puan tablosu</p>
        <span data-lb-dirty={dirty ? '1' : '0'} style={{ fontSize: 11, padding: '2px 8px', borderRadius: 10, background: dirty ? 'rgba(212,162,46,0.15)' : 'rgba(0,199,118,0.12)', color: dirty ? 'var(--brand)' : '#00C776' }}>
          {dirty ? 'Kaydedilmemiş değişiklik var' : 'Yayındaki hâliyle aynı'}
        </span>
        <span style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
          <button type="button" className="btn-secondary" style={btnSm} onClick={() => setDraft(norm(null))}>Varsayılana dön</button>
          <button type="button" className="btn-secondary" style={btnSm} disabled={!dirty || busy} onClick={() => setDraft(saved)}>Vazgeç</button>
          <button type="button" className="btn-primary" data-lb-save style={btnSm} disabled={!dirty || busy} onClick={save}>{busy ? 'Kaydediliyor…' : 'Kaydet ve yayına gönder'}</button>
        </span>
      </div>
      <p style={{ fontSize: 12, color: '#8E8EA8', marginBottom: 14 }}>Değiştirdikleriniz sağdaki önizlemede hemen görünür; OBS&apos;teki ekran ancak &quot;Kaydet&quot;e basınca değişir. Puanlar ve sıralama her zaman skor motorundan gelir, burada yalnız görünüm değişir.</p>

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1.25fr)', gap: 16, alignItems: 'start' }}>
        <div>
          <Box title="Başlık">
            <label style={{ display: 'block' }}>
              <span style={{ ...label, display: 'flex' }}>Tablonun başlığı<span style={{ marginLeft: 'auto', fontSize: 10, color: '#55556A' }}>{draft.title.length}/32</span></span>
              <input className="input" data-lb-title maxLength={32} placeholder="CANLI SIRALAMA" value={draft.title} onChange={(e) => set({ title: e.target.value })} style={{ width: '100%' }} />
            </label>
            <p style={{ fontSize: 11, color: '#8E8EA8', margin: '6px 0 0' }}>Boş bırakırsanız &quot;CANLI SIRALAMA&quot; (İngilizce ekranda LIVE STANDINGS) yazar.</p>
          </Box>

          <Box title="Puan tablosu ekranı" desc="Sahnelerden &quot;Puan tablosu&quot; seçilince ne görünsün?">
            <Seg attr="data-lb-layout" value={draft.layout} onChange={(v) => set({ layout: v })} options={[['full', 'Tam ekran (2 sütun)'], ['side', 'Oyunun üstünde yan panel']]} />
          </Box>

          <Box title="Yan panel konumu ve boyutu" desc={sideMatters ? 'Yan panel ve canlı maç ekranındaki tablo için.' : 'Şu an kullanılmıyor (tam ekran seçili ve canlı maç ekranına uygulanmıyor).'}>
            <div style={{ opacity: sideMatters ? 1 : 0.5 }}>
              <div style={{ marginBottom: 10 }}><Seg attr="data-lb-side" value={draft.side} onChange={(v) => set({ side: v })} options={[['right', 'Sağda'], ['left', 'Solda']]} /></div>
              <Slider attr="data-lb-top" name="Üstten uzaklık" value={draft.top} min={40} max={700} step={10} unit=" px" onChange={(v) => set({ top: v })} />
              <Slider attr="data-lb-size" name="Boyut" value={draft.size} min={70} max={150} step={5} unit="%" onChange={(v) => set({ size: v })} />
              <Slider attr="data-lb-rows" name="En fazla kaç takım" value={draft.rows} min={4} max={25} onChange={(v) => set({ rows: v })} />
              {draft.side === 'left' && <p style={{ fontSize: 11, color: '#8E8EA8', margin: 0 }}>Tablo soldayken canlı maç ekranındaki kill akışı sağa geçer.</p>}
            </div>
          </Box>

          <Box title="Sütunlar" desc="Sıra, takım adı ve puan her zaman görünür.">
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
              {COLS.map(([k, l]) => (
                <label key={k} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: '#C8C8DA', cursor: 'pointer' }}>
                  <input type="checkbox" data-lb-col={k} checked={!!draft.cols[k]} onChange={(e) => setCol(k, e.target.checked)} /> {l}
                </label>
              ))}
            </div>
          </Box>

          <Box title="Takımlar">
            <span style={label}>Takım adı</span>
            <div style={{ marginBottom: 10 }}><Seg attr="data-lb-name" value={draft.nameMode} onChange={(v) => set({ nameMode: v })} options={[['name', 'Tam ad'], ['tag', 'Kısaltma (etiket)']]} /></div>
            <span style={label}>Elenen takımlar</span>
            <div style={{ marginBottom: 10 }}><Seg attr="data-lb-elim" value={draft.eliminated} onChange={(v) => set({ eliminated: v })} options={ELIM} /></div>
            <Slider attr="data-lb-hl" name="Vurgulu ilk sıralar (kırmızı kutu)" value={draft.highlightTop} min={0} max={5} onChange={(v) => set({ highlightTop: v })} />
          </Box>

          <Box title="Diğer">
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: '#C8C8DA', marginBottom: 8, cursor: 'pointer' }}>
              <input type="checkbox" data-lb-sponsor checked={draft.showSponsor} onChange={(e) => set({ showSponsor: e.target.checked })} />
              Tablonun altında sponsor (Sponsorlar sekmesinde “Puan tablosu” seçili olan)
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: '#C8C8DA', cursor: 'pointer' }}>
              <input type="checkbox" data-lb-applylive checked={draft.applyLive} onChange={(e) => set({ applyLive: e.target.checked })} />
              Canlı maç ekranının sağındaki tablo da bu ayarları kullansın
            </label>
          </Box>
        </div>

        <div style={{ position: 'sticky', top: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
            <span style={{ fontSize: 12, color: '#8E8EA8' }}>Önizleme:</span>
            <Seg attr="data-lb-view" value={view} onChange={setView} options={[['leaderboard', 'Puan tablosu ekranı'], ['live', 'Canlı maç ekranı']]} />
          </div>
          {previewSrc
            ? <ScaledFrame src={previewSrc} title="Puan tablosu önizleme" frameRef={frameRef} frameKey={previewSrc} onLoad={() => setTimeout(send, 300)} />
            : <div style={{ aspectRatio: '16 / 9', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#0D0D14', border: '1px dashed #302F2E', borderRadius: 8, color: '#8E8EA8', fontSize: 12, textAlign: 'center', padding: 16 }}>
                {matchId ? 'Önizleme hazırlanıyor…' : 'Önizleme için yukarıdan bir maç seçin.'}
              </div>}
          <p style={{ fontSize: 11, color: '#8E8EA8', marginTop: 8 }}>Önizleme seçili maçın gerçek puanlarıyla çizilir. Şeffaf ekranlarda arkadaki çizgili desen oyun görüntüsünün yeridir.</p>
        </div>
      </div>
    </div>
  )
}
