import { useCallback, useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import api from '../../lib/api'
import { btnSm, label, section, h2, resolveImg } from './styles'
import { SCENES } from './sceneMeta'

// 2026-12-15 (kullanıcı seçimi f5/g8/b4/b1/c1/g2/c2) — "Görünüm → Yayın seçenekleri".
// Sunucu: GET/PATCH /broadcast/tournaments/:tid/broadcast-options (AdminLog + geri al kaydı).
// Kaydedince açık OBS ekranları kendiliğinden yenilenir.
const PLAYLIST_KEYS = ['wwcd', 'match-ranking', 'overall-ranking', 'top-eliminator', 'team-spotlight', 'highlight', 'mvp', 'endgame', 'full-map', 'starting', 'live', 'leaderboard', 'sampiyon', 'ara', 'kapanis', 'gun-ozeti', 'karsilastir', 'asamalar', 'eleme-grafigi', 'lig']

export default function BroadcastOptionsPanel({ tournamentId, matchId }) {
  const [opts, setOpts] = useState(null)
  const [playlist, setPlaylist] = useState([])
  const [busy, setBusy] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [videoPct, setVideoPct] = useState(null) // null = yüklenmiyor
  const [videoLink, setVideoLink] = useState('')
  const [dimDraft, setDimDraft] = useState(null)

  const load = useCallback(async () => {
    try {
      const r = await api.get(`/broadcast/tournaments/${tournamentId}/broadcast-options`)
      setOpts(r.data.options)
      setPlaylist(r.data.options.scenePlaylist || [])
    } catch (e) { toast.error(e.response?.data?.message || 'Seçenekler yüklenemedi') }
  }, [tournamentId])
  useEffect(() => { if (tournamentId) load() }, [tournamentId, load])

  const save = async (patch, okMsg = 'Kaydedildi') => {
    setBusy(true)
    try {
      const r = await api.patch(`/broadcast/tournaments/${tournamentId}/broadcast-options`, patch)
      setOpts(r.data.options)
      if (patch.scenePlaylist) setPlaylist(r.data.options.scenePlaylist || [])
      toast.success(okMsg)
    } catch (e) { toast.error(e.response?.data?.message || 'Kaydedilemedi') }
    setBusy(false)
  }

  const uploadKeyArt = async (file) => {
    if (!file) return
    if (!matchId) return toast.error('Önce bir maç seçin')
    setUploading(true)
    try {
      const fd = new FormData()
      fd.append('kind', 'KEY_ART')
      fd.append('name', 'Ana görsel')
      fd.append('image', file)
      const r = await api.post(`/broadcast/matches/${matchId}/roster/image`, fd, { headers: { 'Content-Type': 'multipart/form-data' } })
      await save({ keyArtUrl: r.data.url }, 'Ana görsel kaydedildi')
    } catch (e) { toast.error(e.response?.data?.message || 'Yüklenemedi') }
    setUploading(false)
  }

  // karartma: kaydırma bittikten 700 ms sonra TEK kayıt (her adımda kaydedip kaydırıcıyı kilitlemez)
  useEffect(() => {
    if (dimDraft === null) return undefined
    const t = setTimeout(async () => {
      const v = dimDraft
      await save({ startingVideoDim: v }, `Karartma %${v} kaydedildi`)
      setDimDraft((d) => (d === v ? null : d)) // kayıt sürerken yeniden kaydırıldıysa yeni değer kalsın
    }, 700)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dimDraft])

  // 2026-12-16 — "Yayın başlıyor" arka plan videosu
  const uploadVideo = async (file) => {
    if (!file) return
    if (file.size > 300 * 1024 * 1024) return toast.error('Video en fazla 300 MB olabilir')
    setVideoPct(0)
    try {
      const fd = new FormData()
      fd.append('name', file.name)
      fd.append('video', file)
      const r = await api.post(`/broadcast/tournaments/${tournamentId}/starting-video`, fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
        onUploadProgress: (ev) => { if (ev.total) setVideoPct(Math.round((ev.loaded / ev.total) * 100)) },
      })
      await save({ startingVideoUrl: r.data.url }, 'Video kaydedildi, ekranda oynuyor')
    } catch (e) { toast.error(e.response?.data?.message || 'Video yüklenemedi') }
    setVideoPct(null)
  }

  if (!opts) return <div className="card" style={section}><p style={{ color: '#8E8EA8', fontSize: 13 }}>Yükleniyor…</p></div>

  const origin = typeof window !== 'undefined' ? window.location.origin : ''
  const publicUrl = `${origin}/canli-sonuc/${tournamentId}`
  const Toggle = ({ k, title, desc }) => (
    <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start', padding: '10px 12px', background: '#0D0D14', borderRadius: 8, cursor: 'pointer' }}>
      <input type="checkbox" data-opt={k} checked={!!opts[k]} disabled={busy} onChange={(e) => save({ [k]: e.target.checked })} style={{ marginTop: 3 }} />
      <span>
        <span style={{ fontSize: 13, color: '#E2E2F0', fontWeight: 700 }}>{title}</span>
        <span style={{ display: 'block', fontSize: 12, color: '#8E8EA8', marginTop: 2 }}>{desc}</span>
      </span>
    </label>
  )

  return (
    <div className="card" style={section}>
      <p style={h2}>Yayın seçenekleri</p>

      <div style={{ display: 'grid', gap: 8, marginBottom: 16 }}>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <span style={{ ...label, marginBottom: 0 }}>Ekran dili (sabit yazılar)</span>
          {[['tr', 'Türkçe'], ['en', 'English']].map(([v, l]) => (
            <button key={v} type="button" data-lang={v} className={opts.overlayLang === v ? 'btn-primary' : 'btn-secondary'} style={btnSm} disabled={busy} onClick={() => save({ overlayLang: v })}>{l}</button>
          ))}
          <span style={{ fontSize: 11, color: '#8E8EA8' }}>Takım/oyuncu adları çevrilmez. Tek bir link için ?lang=en eklenebilir.</span>
        </div>
        <Toggle k="soundEnabled" title="Sahne sesleri" desc="Kill, takım elendi ve kazanan anlarında kısa ses (dosya değil, tarayıcıda üretilir). Yalnız Otomatik ve Canlı maç linkinde çalar; OBS'te kaynağın sesi açık olmalı." />
        <Toggle k="showWinProbability" title="Kazanma olasılığı kartları (son 2-4 takım)" desc="TAHMİNDİR, gerçek veri değil: ayaktaki oyuncu × (1 + 0,1 × kill) ÷ toplam. Ekranda da formül yazar." />
        <Toggle k="predictionStrip" title="İzleyici tahmini" desc="Herkese açık sonuç sayfasında izleyiciler maçın kazananını tahmin eder; dağılım canlı ekranın altında görünür. Kişisel veri tutulmaz." />
        <Toggle k="publicResults" title="Herkese açık canlı sonuç sayfası" desc="Girişsiz izlenebilen sıralama sayfası (web + mobil uygulama)." />
        {opts.publicResults && (
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12, color: '#C8C8DC' }}>
            <code data-public-url style={{ background: '#0A0A12', padding: '4px 8px', borderRadius: 4 }}>{publicUrl}</code>
            <button type="button" className="btn-secondary" style={btnSm} onClick={() => navigator.clipboard?.writeText(publicUrl).then(() => toast.success('Kopyalandı'))}>Kopyala</button>
            <a href={publicUrl} target="_blank" rel="noreferrer" style={{ color: 'var(--brand)' }}>Aç</a>
          </div>
        )}
        {/* 2026-12-22 (D2) — gömülebilir kutu: Başlangıç paketi ve üstü + herkese açık sonuç açık olmalı */}
        {opts.publicResults && (() => {
          const embedCode = `<iframe src="${origin}/embed/${tournamentId}?satir=10" width="420" height="560" style="border:0;border-radius:8px" loading="lazy" title="Turnuva sonuçları"></iframe>`
          return (
            <div style={{ fontSize: 12, color: '#C8C8DC', marginTop: 6 }}>
              <div style={{ marginBottom: 4 }}>Sitene / bloguna gömme kodu (tema=acik, satir=3-25, renk=RRGGBB, canli=0 eklenebilir):</div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <code style={{ background: '#0A0A12', padding: '4px 8px', borderRadius: 4, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 520 }}>{embedCode}</code>
                <button type="button" className="btn-secondary" style={btnSm} onClick={() => navigator.clipboard?.writeText(embedCode).then(() => toast.success('Gömme kodu kopyalandı'))}>Kopyala</button>
                <a href={`${origin}/embed/${tournamentId}`} target="_blank" rel="noreferrer" style={{ color: 'var(--brand)' }}>Önizle</a>
              </div>
            </div>
          )
        })()}
      </div>

      <div style={{ marginBottom: 16 }}>
        <span style={label}>&quot;Yayın başlıyor&quot; ana görseli (key art)</span>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
          {opts.keyArtUrl
            ? <img src={resolveImg(opts.keyArtUrl)} alt="" data-keyart style={{ width: 240, height: 135, objectFit: 'cover', borderRadius: 6, border: '1px solid #2C2B2A' }} />
            : <div style={{ width: 240, height: 135, borderRadius: 6, border: '1px dashed #2C2B2A', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#55556A', fontSize: 12 }}>Görsel yok</div>}
          <label className="btn-secondary" style={{ ...btnSm, cursor: 'pointer' }}>
            {uploading ? 'Yükleniyor…' : 'Görsel yükle'}
            <input type="file" accept="image/png,image/jpeg,image/webp" data-keyart-input style={{ display: 'none' }} onChange={(e) => { uploadKeyArt(e.target.files?.[0]); e.target.value = '' }} />
          </label>
          {opts.keyArtUrl && <button type="button" className="btn-secondary" style={btnSm} disabled={busy} onClick={() => save({ keyArtUrl: null }, 'Ana görsel kaldırıldı')}>Kaldır</button>}
        </div>
        <p style={{ fontSize: 11, color: '#8E8EA8', marginTop: 4 }}>1920×1080 önerilir (PNG/JPG/WEBP, en fazla 3 MB). Kendi görselinizi kullanın; oyunun/etkinliğin görselleri kopyalanmaz.</p>
      </div>

      <div style={{ marginBottom: 16 }} data-video-section>
        <span style={label}>&quot;Yayın başlıyor&quot; arka plan videosu</span>
        <p style={{ fontSize: 12, color: '#8E8EA8', marginBottom: 8 }}>Yayın başlayana kadar ekranın arkasında döngüde oynar (sayaç, maç programı ve yazılar üstünde kalır). Önceki maçlardan özet, tanıtım ya da sponsor videosu koyabilirsiniz.</p>
        <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start', flexWrap: 'wrap' }}>
          {opts.startingVideoUrl
            ? <video src={resolveImg(opts.startingVideoUrl)} data-video-preview muted loop autoPlay playsInline style={{ width: 240, height: 135, objectFit: 'cover', borderRadius: 6, border: '1px solid #2C2B2A', background: '#000' }} />
            : <div style={{ width: 240, height: 135, borderRadius: 6, border: '1px dashed #2C2B2A', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#55556A', fontSize: 12 }}>Video yok</div>}
          <div style={{ display: 'grid', gap: 8, minWidth: 260, flex: 1 }}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <label className="btn-secondary" style={{ ...btnSm, cursor: videoPct !== null ? 'wait' : 'pointer' }}>
                {videoPct !== null ? `Yükleniyor… %${videoPct}` : (opts.startingVideoUrl ? 'Videoyu değiştir' : 'Video yükle')}
                <input type="file" accept="video/mp4,video/webm,.mp4,.webm,.m4v" data-video-input disabled={videoPct !== null} style={{ display: 'none' }} onChange={(e) => { uploadVideo(e.target.files?.[0]); e.target.value = '' }} />
              </label>
              {opts.startingVideoUrl && <button type="button" className="btn-secondary" data-video-remove style={btnSm} disabled={busy} onClick={() => save({ startingVideoUrl: null }, 'Video kaldırıldı')}>Kaldır</button>}
            </div>
            {videoPct !== null && (
              <div style={{ height: 6, background: '#201F1E', borderRadius: 3, overflow: 'hidden' }}>
                <div style={{ width: `${videoPct}%`, height: '100%', background: 'var(--brand)', transition: 'width .2s' }} />
              </div>
            )}
            <div style={{ display: 'flex', gap: 6 }}>
              <input className="input" data-video-link placeholder="ya da https://…/video.mp4 adresi" value={videoLink} onChange={(e) => setVideoLink(e.target.value)} style={{ flex: 1, fontSize: 12 }} />
              <button type="button" className="btn-secondary" style={btnSm} disabled={busy || !videoLink.trim()} onClick={async () => { await save({ startingVideoUrl: videoLink.trim() }, 'Video adresi kaydedildi'); setVideoLink('') }}>Kullan</button>
            </div>
            <label style={{ display: 'flex', gap: 10, alignItems: 'center', fontSize: 12, color: '#C8C8DC' }}>
              Karartma
              <input type="range" min={0} max={90} step={5} data-video-dim value={dimDraft ?? opts.startingVideoDim ?? 55}
                onChange={(e) => setDimDraft(Number(e.target.value))}
                style={{ flex: 1 }} />
              <span style={{ width: 36, textAlign: 'right' }}>%{dimDraft ?? opts.startingVideoDim ?? 55}</span>
            </label>
            <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12, color: '#C8C8DC', cursor: 'pointer' }}>
              <input type="checkbox" data-opt="startingVideoSound" checked={!!opts.startingVideoSound} disabled={busy} onChange={(e) => save({ startingVideoSound: e.target.checked }, e.target.checked ? 'Video sesi açıldı' : 'Video sesi kapatıldı')} />
              Videonun sesi açık
            </label>
          </div>
        </div>
        <p style={{ fontSize: 11, color: '#8E8EA8', marginTop: 6 }}>MP4 (H.264) ya da WEBM, en fazla 300 MB; 1920×1080 ve 1-3 dakikalık döngü önerilir. Karartma ne kadar yüksekse yazılar o kadar net okunur. Ses yalnız OBS&apos;te çalar: tarayıcı kaynağında &quot;Sesi OBS üzerinden kontrol et&quot; seçeneğini açın. Paneldeki önizleme hep sessizdir. Telif hakkı size ait olmayan video koymayın; yayın platformu yayını sessize alabilir ya da kaldırabilir.</p>
      </div>

      <div>
        <span style={label}>Maç sonu sahne akışı (en fazla 8 adım)</span>
        <p style={{ fontSize: 12, color: '#8E8EA8', marginBottom: 8 }}>Maç &quot;Bitir&quot;ildiğinde bu sahneler sırayla yayına gider (ör. Kazanan 15 sn → Maç sonucu 20 sn → Genel sıralama 20 sn). Herhangi bir sahneyi elle seçerseniz akış durur. Yayın masasından elle de başlatılabilir.</p>
        <div style={{ display: 'grid', gap: 6 }}>
          {playlist.map((s, i) => (
            <div key={i} data-playlist-step={i} style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <span style={{ width: 20, color: '#8E8EA8', fontSize: 12 }}>{i + 1}.</span>
              <select className="input" value={s.scene} style={{ flex: 1, maxWidth: 260 }} onChange={(e) => setPlaylist((p) => p.map((x, j) => (j === i ? { ...x, scene: e.target.value } : x)))}>
                {PLAYLIST_KEYS.map((k) => <option key={k} value={k}>{SCENES[k]?.label || k}</option>)}
              </select>
              <input className="input" type="number" min={3} max={600} value={s.seconds} style={{ width: 80 }} onChange={(e) => setPlaylist((p) => p.map((x, j) => (j === i ? { ...x, seconds: Number(e.target.value) } : x)))} />
              <span style={{ fontSize: 12, color: '#8E8EA8' }}>sn</span>
              <button type="button" className="btn-secondary" aria-label="Yukarı" style={{ ...btnSm, padding: '2px 8px' }} disabled={i === 0} onClick={() => setPlaylist((p) => { const n = [...p];[n[i - 1], n[i]] = [n[i], n[i - 1]]; return n })}>↑</button>
              <button type="button" className="btn-secondary" aria-label="Sil" style={{ ...btnSm, padding: '2px 8px' }} onClick={() => setPlaylist((p) => p.filter((_, j) => j !== i))}>✕</button>
            </div>
          ))}
        </div>
        <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
          <button type="button" className="btn-secondary" style={btnSm} disabled={playlist.length >= 8} onClick={() => setPlaylist((p) => [...p, { scene: p.length ? 'overall-ranking' : 'wwcd', seconds: 15 }])}>+ Adım ekle</button>
          <button type="button" className="btn-primary" data-save-playlist style={btnSm} disabled={busy} onClick={() => save({ scenePlaylist: playlist }, 'Sahne akışı kaydedildi')}>Akışı kaydet</button>
        </div>
      </div>
    </div>
  )
}
