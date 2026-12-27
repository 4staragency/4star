import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import toast from 'react-hot-toast'
import api from '../../lib/api'
import { btnSm, label, section, h2, resolveImg } from './styles'
import { ScaledFrame } from './LivePreviewPanel'

// 2026-12-16 — "Görünüm → Yayın başlıyor ekranı" (kullanıcı: "yazılar değişebilmeli; başka sponsor,
// başka yazı koyabileyim; daha işlevsel"). Taslak sağdaki gerçek OBS sayfasına (?draft=1) anında
// postMessage ile gider; "Kaydet" ile yayın seçeneklerine yazılır (AdminLog + Geri al) ve açık OBS
// ekranları kendiliğinden yenilenir. Sunucu kuralları: backend/lib/broadcastOptions.cleanStartingScreen.
const PLATFORMS = [['YOUTUBE', 'YouTube'], ['TWITCH', 'Twitch'], ['KICK', 'Kick'], ['TIKTOK', 'TikTok'], ['INSTAGRAM', 'Instagram'], ['X', 'X'], ['DISCORD', 'Discord'], ['FACEBOOK', 'Facebook'], ['WEB', 'Web sitesi']]
const SECTIONS = [
  ['countdown', 'Geri sayım / başlama saati'], ['nextLabel', 'Üst etiket (Sıradaki maç)'], ['subtitle', 'Alt başlık'],
  ['info', 'Bilgi kartları (harita, gün, takım)'], ['teams', 'Bugünkü takımlar'], ['program', 'Günün maçları (6 kutu)'],
  ['sponsors', 'Sponsor paneli'], ['ticker', 'Alt duyuru şeridi'], ['socials', 'Sosyal medya hesapları'],
  ['clock', 'Saat ve tarih'], ['marquee', 'Arka planda kayan dev yazı'],
]
const TEXTS = [
  ['title', 'Başlık', 'YAYIN BAŞLIYOR', 40],
  ['subtitle', 'Alt başlık', 'Canlı yayın birazdan başlıyor', 90],
  ['hashtag', 'Etiket (hashtag)', '#4STARFinal', 32],
  ['nextLabel', 'Üst etiket', 'SIRADAKİ MAÇ', 32],
  ['soonText', 'Sayaç yokken büyük yazı', 'BİRAZDAN', 24],
  ['marquee', 'Arka planda kayan yazı', 'Boşsa başlık kullanılır', 40],
]
const EMPTY = {
  title: '', subtitle: '', nextLabel: '', soonText: '', marquee: '', tickerLabel: '', sponsorLabel: '', hashtag: '',
  ticker: [], sponsors: [], socials: [], sponsorSeconds: 8,
  show: Object.fromEntries(SECTIONS.map(([k]) => [k, true])),
}
const QUICK = [5, 10, 15, 30]
const storeKey = (tid) => `wos-preview-token-${tid}`

const move = (arr, i, d) => { const n = [...arr]; const j = i + d; if (j < 0 || j >= n.length) return n; [n[i], n[j]] = [n[j], n[i]]; return n }

function Box({ title, desc, children, right }) {
  return (
    <div style={{ background: '#0D0D14', border: '1px solid #242322', borderRadius: 10, padding: 14, marginBottom: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: desc ? 2 : 10 }}>
        <span style={{ fontSize: 13, fontWeight: 700, color: '#E2E2F0' }}>{title}</span>
        <span style={{ marginLeft: 'auto' }}>{right}</span>
      </div>
      {desc && <p style={{ fontSize: 11, color: '#8E8EA8', margin: '0 0 10px' }}>{desc}</p>}
      {children}
    </div>
  )
}

export default function StartingScreenPanel({ tournamentId, matchId }) {
  const [saved, setSaved] = useState(null)
  const [draft, setDraft] = useState(null)
  const [busy, setBusy] = useState(false)
  const [token, setToken] = useState(null)
  const [uploadingIdx, setUploadingIdx] = useState(null)
  const [customMin, setCustomMin] = useState('')
  const frameRef = useRef(null)
  const origin = typeof window !== 'undefined' ? window.location.origin : ''

  const load = useCallback(async () => {
    try {
      const r = await api.get(`/broadcast/tournaments/${tournamentId}/broadcast-options`)
      const s = { ...EMPTY, ...(r.data.options.startingScreen || {}) }
      s.show = { ...EMPTY.show, ...(s.show || {}) }
      setSaved(s)
      setDraft(s)
    } catch (e) { toast.error(e.response?.data?.message || 'Ayarlar yüklenemedi') }
  }, [tournamentId])
  useEffect(() => { if (tournamentId) load() }, [tournamentId, load])

  // önizleme token'ı: Canlı Önizleme kartıyla aynı (sekme boyunca saklı)
  useEffect(() => {
    if (!tournamentId) return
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

  // taslağı önizlemeye gönder (yazarken anında)
  const send = useCallback(() => {
    const w = frameRef.current?.contentWindow
    if (w && draft) w.postMessage({ type: 'wos-starting-draft', screen: draft }, origin)
  }, [draft, origin])
  useEffect(() => { const t = setTimeout(send, 120); return () => clearTimeout(t) }, [send])
  useEffect(() => {
    const onMsg = (e) => { if (e.origin === origin && e.data?.type === 'wos-starting-ready') send() }
    window.addEventListener('message', onMsg)
    return () => window.removeEventListener('message', onMsg)
  }, [send, origin])

  const dirty = useMemo(() => JSON.stringify(draft) !== JSON.stringify(saved), [draft, saved])
  const set = (patch) => setDraft((d) => ({ ...d, ...patch }))
  const setShow = (k, v) => setDraft((d) => ({ ...d, show: { ...d.show, [k]: v } }))

  const save = async () => {
    setBusy(true)
    try {
      const r = await api.patch(`/broadcast/tournaments/${tournamentId}/broadcast-options`, { startingScreen: draft })
      const s = { ...EMPTY, ...(r.data.options.startingScreen || {}) }
      s.show = { ...EMPTY.show, ...(s.show || {}) }
      setSaved(s); setDraft(s)
      toast.success('Kaydedildi — OBS ekranı güncellendi')
    } catch (e) { toast.error(e.response?.data?.message || 'Kaydedilemedi') }
    setBusy(false)
  }

  const uploadLogo = async (idx, file) => {
    if (!file) return
    if (!matchId) return toast.error('Logo yüklemek için önce yukarıdan bir maç seçin')
    setUploadingIdx(idx)
    try {
      const fd = new FormData()
      fd.append('kind', 'SPONSOR_LOGO')
      fd.append('name', draft.sponsors[idx]?.name || 'Sponsor')
      fd.append('image', file)
      const r = await api.post(`/broadcast/matches/${matchId}/roster/image`, fd, { headers: { 'Content-Type': 'multipart/form-data' } })
      setDraft((d) => ({ ...d, sponsors: d.sponsors.map((s, j) => (j === idx ? { ...s, logoUrl: r.data.url } : s)) }))
      toast.success('Logo yüklendi — kaydetmeyi unutmayın')
    } catch (e) { toast.error(e.response?.data?.message || 'Logo yüklenemedi') }
    setUploadingIdx(null)
  }

  const countdown = async (seconds) => {
    if (!matchId) return toast.error('Önce yukarıdan bir maç seçin')
    try {
      if (seconds > 0) await api.post(`/broadcast/matches/${matchId}/countdown/start`, { seconds })
      else await api.post(`/broadcast/matches/${matchId}/countdown/stop`)
      toast.success(seconds > 0 ? `Geri sayım ${Math.round(seconds / 60)} dk başladı` : 'Geri sayım durduruldu')
    } catch (e) { toast.error(e.response?.data?.message || 'Geri sayım değiştirilemedi') }
  }

  if (!draft) return <div className="card" style={section}><p style={{ color: '#8E8EA8', fontSize: 13 }}>Yükleniyor…</p></div>

  const previewSrc = token && matchId ? `${origin}/broadcast/${tournamentId}/starting?matchId=${matchId}&token=${token}&draft=1` : null
  const Counter = ({ v, max }) => <span style={{ fontSize: 10, color: v.length > max * 0.9 ? 'var(--brand)' : '#55556A' }}>{v.length}/{max}</span>

  return (
    <div className="card" style={section} data-starting-panel>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 6 }}>
        <p style={{ ...h2, marginBottom: 0 }}>Yayın başlıyor ekranı</p>
        <span style={{ fontSize: 11, padding: '2px 8px', borderRadius: 10, background: dirty ? 'rgba(212,162,46,0.15)' : 'rgba(0,199,118,0.12)', color: dirty ? 'var(--brand)' : '#00C776' }} data-starting-dirty={dirty ? '1' : '0'}>
          {dirty ? 'Kaydedilmemiş değişiklik var' : 'Yayındaki hâliyle aynı'}
        </span>
        <span style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
          <button type="button" className="btn-secondary" style={btnSm} disabled={!dirty || busy} onClick={() => setDraft(saved)}>Vazgeç</button>
          <button type="button" className="btn-primary" data-starting-save style={btnSm} disabled={!dirty || busy} onClick={save}>{busy ? 'Kaydediliyor…' : 'Kaydet ve yayına gönder'}</button>
        </span>
      </div>
      <p style={{ fontSize: 12, color: '#8E8EA8', marginBottom: 14 }}>Yazdıklarınız sağdaki önizlemede hemen görünür; OBS&apos;teki ekran ancak &quot;Kaydet&quot;e basınca değişir. Boş bırakılan yazının yerine varsayılanı (gri yazan) çıkar. Arka plan videosu ve ana görsel: Görünüm → Yayın seçenekleri.</p>

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1.1fr)', gap: 16, alignItems: 'start' }}>
        {/* ── düzenleyici ── */}
        <div>
          <Box title="Geri sayım" desc="Ekrandaki büyük sayaç. Başlama saati (Maç bilgileri) girilmişse sayaç yokken o saat yazar.">
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
              {QUICK.map((m) => <button key={m} type="button" className="btn-secondary" data-countdown-min={m} style={btnSm} onClick={() => countdown(m * 60)}>{m} dk</button>)}
              <input className="input" type="number" min={1} max={1440} placeholder="dk" value={customMin} onChange={(e) => setCustomMin(e.target.value)} style={{ width: 70 }} />
              <button type="button" className="btn-secondary" style={btnSm} disabled={!(Number(customMin) > 0)} onClick={() => countdown(Math.round(Number(customMin) * 60))}>Başlat</button>
              <button type="button" className="btn-secondary" data-countdown-stop style={btnSm} onClick={() => countdown(0)}>Durdur</button>
            </div>
          </Box>

          <Box title="Yazılar">
            <div style={{ display: 'grid', gap: 8 }}>
              {TEXTS.map(([k, l, ph, max]) => (
                <label key={k} style={{ display: 'block' }}>
                  <span style={{ ...label, display: 'flex' }}>{l}<span style={{ marginLeft: 'auto' }}><Counter v={draft[k] || ''} max={max} /></span></span>
                  <input className="input" data-text={k} maxLength={max} placeholder={ph} value={draft[k] || ''} onChange={(e) => set({ [k]: e.target.value })} style={{ width: '100%' }} />
                </label>
              ))}
            </div>
          </Box>

          {/* 2026-12-16 (kullanıcı: "alt şerit çalışmıyor") — metin kısa "etiket" kutusuna yazılıyordu,
              satır yoktu → şerit gizli kalıyordu. Artık her zaman en az bir satır kutusu açık; etiket
              kutusu satırların altında ve ne olduğu yazıyor; etiket dolu + satır boşsa uyarı. */}
          {(() => {
            const lines = draft.ticker.length ? draft.ticker : ['']
            const filled = draft.ticker.filter((t) => t.trim()).length
            const setLine = (i, v) => set({ ticker: lines.map((x, j) => (j === i ? v : x)) })
            return (
              <Box title={`Duyuru şeridi — kayan yazı (${filled}/10)`} desc="Ekranın en altında soldan sağa kayan yazılar. Her satır ayrı bir duyuru: ödül havuzu, çekiliş, kurallar, bir sonraki etkinlik…"
                right={<button type="button" className="btn-secondary" data-ticker-add style={btnSm} disabled={lines.length >= 10} onClick={() => set({ ticker: [...lines, ''] })}>+ Satır</button>}>
                <div style={{ display: 'grid', gap: 6 }}>
                  {lines.map((t, i) => (
                    <div key={i} style={{ display: 'flex', gap: 6 }}>
                      <input className="input" data-ticker={i} maxLength={140} placeholder={i === 0 ? 'Kayan yazıyı buraya yazın — ör. Toplam ödül havuzu 50.000 TL' : 'Sonraki duyuru'} value={t} onChange={(e) => setLine(i, e.target.value)} style={{ flex: 1 }} />
                      {lines.length > 1 && <button type="button" className="btn-secondary" aria-label="Yukarı" style={{ ...btnSm, padding: '2px 8px' }} disabled={i === 0} onClick={() => set({ ticker: move(lines, i, -1) })}>↑</button>}
                      {(lines.length > 1 || t) && <button type="button" className="btn-secondary" aria-label="Sil" style={{ ...btnSm, padding: '2px 8px' }} onClick={() => set({ ticker: lines.filter((_, j) => j !== i) })}>✕</button>}
                    </div>
                  ))}
                </div>
                <label style={{ display: 'flex', gap: 10, alignItems: 'center', marginTop: 10, flexWrap: 'wrap' }}>
                  <span style={{ ...label, marginBottom: 0 }}>Soldaki kırmızı kutu</span>
                  <input className="input" data-text="tickerLabel" maxLength={18} placeholder="DUYURU" value={draft.tickerLabel || ''} onChange={(e) => set({ tickerLabel: e.target.value })} style={{ width: 160 }} />
                  <span style={{ fontSize: 11, color: '#8E8EA8' }}>Tek kısa kelime (en fazla 18 harf), ör. DUYURU, HABER, ÇEKİLİŞ.</span>
                </label>
                {!filled && draft.tickerLabel && (
                  <p data-ticker-warn style={{ fontSize: 12, color: 'var(--brand)', margin: '8px 0 0' }}>Kayan yazı satırı boş — şerit ekranda görünmez. Duyurunuzu yukarıdaki satıra yazın.</p>
                )}
                {filled > 0 && draft.show.ticker === false && (
                  <p style={{ fontSize: 12, color: 'var(--brand)', margin: '8px 0 0' }}>&quot;Alt duyuru şeridi&quot; bölümü aşağıda kapalı — açmadan ekranda görünmez.</p>
                )}
              </Box>
            )
          })()}

          <Box title={`Sponsorlar (${draft.sponsors.length}/8)`} desc="Birden fazlaysa sırayla döner. Liste boşsa organizasyonun Sponsorlar sekmesindeki sponsoru görünür."
            right={<button type="button" className="btn-secondary" data-sponsor-add style={btnSm} disabled={draft.sponsors.length >= 8} onClick={() => set({ sponsors: [...draft.sponsors, { name: '', logoUrl: null }] })}>+ Sponsor</button>}>
            <div style={{ display: 'flex', gap: 10, marginBottom: 8, flexWrap: 'wrap' }}>
              <label><span style={label}>Panel etiketi</span>
                <input className="input" data-text="sponsorLabel" maxLength={24} placeholder="ANA SPONSOR" value={draft.sponsorLabel || ''} onChange={(e) => set({ sponsorLabel: e.target.value })} style={{ width: 200 }} /></label>
              <label><span style={label}>Değişim süresi (sn)</span>
                <input className="input" type="number" min={3} max={60} value={draft.sponsorSeconds} onChange={(e) => set({ sponsorSeconds: Number(e.target.value) })} style={{ width: 90 }} /></label>
            </div>
            <div style={{ display: 'grid', gap: 8 }}>
              {draft.sponsors.map((s, i) => (
                <div key={i} data-sponsor-row={i} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <div style={{ width: 96, height: 48, borderRadius: 6, background: '#05050A', border: '1px solid #2C2B2A', display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
                    {s.logoUrl
                      // eslint-disable-next-line @next/next/no-img-element
                      ? <img src={resolveImg(s.logoUrl)} alt="" style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
                      : <span style={{ fontSize: 10, color: '#55556A' }}>logo yok</span>}
                  </div>
                  <input className="input" data-sponsor-name={i} maxLength={40} placeholder="Sponsor adı" value={s.name} onChange={(e) => set({ sponsors: draft.sponsors.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} style={{ flex: 1, minWidth: 0 }} />
                  <label className="btn-secondary" style={{ ...btnSm, cursor: 'pointer', whiteSpace: 'nowrap' }}>
                    {uploadingIdx === i ? '…' : (s.logoUrl ? 'Değiştir' : 'Logo')}
                    <input type="file" accept="image/png,image/jpeg,image/webp" data-sponsor-logo={i} style={{ display: 'none' }} onChange={(e) => { uploadLogo(i, e.target.files?.[0]); e.target.value = '' }} />
                  </label>
                  {s.logoUrl && <button type="button" className="btn-secondary" aria-label="Logoyu kaldır" style={{ ...btnSm, padding: '2px 8px' }} onClick={() => set({ sponsors: draft.sponsors.map((x, j) => (j === i ? { ...x, logoUrl: null } : x)) })}>Logo ✕</button>}
                  <button type="button" className="btn-secondary" aria-label="Yukarı" style={{ ...btnSm, padding: '2px 8px' }} disabled={i === 0} onClick={() => set({ sponsors: move(draft.sponsors, i, -1) })}>↑</button>
                  <button type="button" className="btn-secondary" aria-label="Sponsoru sil" style={{ ...btnSm, padding: '2px 8px' }} onClick={() => set({ sponsors: draft.sponsors.filter((_, j) => j !== i) })}>✕</button>
                </div>
              ))}
            </div>
            <p style={{ fontSize: 11, color: '#8E8EA8', margin: '8px 0 0' }}>Şeffaf PNG logo ya da 3:1 hazır afiş (ör. 1500 × 500) yükleyin, en fazla 3 MB. Afiş alanı kenardan kenara doldurur. Logonuz afişse adı boş bırakabilirsiniz. Yalnız sponsorunuzun size verdiği logoyu kullanın.</p>
          </Box>

          <Box title={`Sosyal medya (${draft.socials.length}/6)`} desc="Alt şeridin sağında yazı olarak görünür (platform logoları kopyalanmaz)."
            right={<button type="button" className="btn-secondary" data-social-add style={btnSm} disabled={draft.socials.length >= 6} onClick={() => set({ socials: [...draft.socials, { platform: 'YOUTUBE', handle: '' }] })}>+ Hesap</button>}>
            <div style={{ display: 'grid', gap: 6 }}>
              {draft.socials.map((s, i) => (
                <div key={i} style={{ display: 'flex', gap: 6 }}>
                  <select className="input" data-social-platform={i} value={s.platform} onChange={(e) => set({ socials: draft.socials.map((x, j) => (j === i ? { ...x, platform: e.target.value } : x)) })} style={{ width: 140 }}>
                    {PLATFORMS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                  <input className="input" data-social-handle={i} maxLength={40} placeholder="@4star" value={s.handle} onChange={(e) => set({ socials: draft.socials.map((x, j) => (j === i ? { ...x, handle: e.target.value } : x)) })} style={{ flex: 1 }} />
                  <button type="button" className="btn-secondary" aria-label="Sil" style={{ ...btnSm, padding: '2px 8px' }} onClick={() => set({ socials: draft.socials.filter((_, j) => j !== i) })}>✕</button>
                </div>
              ))}
            </div>
          </Box>

          <Box title="Ekranda görünecek bölümler" right={<button type="button" className="btn-secondary" style={btnSm} onClick={() => { if (window.confirm('Tüm yazılar, duyurular, sponsorlar ve sosyal hesaplar silinip ekran varsayılana dönsün mü? (Kaydedene kadar yayına gitmez.)')) setDraft(EMPTY) }}>Varsayılana dön</button>}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 6 }}>
              {SECTIONS.map(([k, l]) => (
                <label key={k} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12, color: '#C8C8DC', cursor: 'pointer' }}>
                  <input type="checkbox" data-show={k} checked={draft.show[k] !== false} onChange={(e) => setShow(k, e.target.checked)} />{l}
                </label>
              ))}
            </div>
          </Box>
        </div>

        {/* ── önizleme ── */}
        <div style={{ position: 'sticky', top: 12 }}>
          <span style={label}>Önizleme (taslak — gerçek OBS sayfası)</span>
          {previewSrc
            ? <ScaledFrame src={previewSrc} title="Yayın başlıyor önizleme" frameRef={frameRef} frameKey={previewSrc} onLoad={() => setTimeout(send, 300)} />
            : <div style={{ aspectRatio: '16 / 9', borderRadius: 8, border: '1px dashed #2C2B2A', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#8A8A94', fontSize: 12 }}>{matchId ? 'Önizleme hazırlanıyor…' : 'Önizleme için yukarıdan bir maç seçin'}</div>}
          {token && matchId && (
            <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
              <a href={`${origin}/broadcast/${tournamentId}/starting?matchId=${matchId}&token=${token}`} target="_blank" rel="noreferrer" style={{ fontSize: 12, color: 'var(--brand)' }}>Kayıtlı hâlini tam ekran aç</a>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
