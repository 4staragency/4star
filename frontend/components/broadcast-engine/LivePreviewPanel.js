import { useState, useEffect, useRef, useCallback } from 'react'
import api from '../../lib/api'
import toast from 'react-hot-toast'
import { btnSm, section, h2 } from './styles'
import { LINK_GROUPS, sceneLabel } from './sceneMeta'

// 2026-12-14 (kullanıcı: "maç başlattığımda ön izleme yapamıyorum; OBS'e
// yapıştıracağım link açılmıyor"). Önceden "Önizleme" düğmesi yalnız
// liveState.previewScene'i değiştiriyordu; panelde görüntü yoktu, OBS linki
// için ayrı sekmede token üretmek gerekiyordu.
//
// İki ekran: ÖNİZLEME (seçili previewScene) ve YAYINDA (master sahnesi =
// activeScene'i izler). Gerçek overlay sayfası iframe'de açılır, yani OBS'in
// göreceğiyle birebir aynıdır. Bunun için kısa ömürlü (12 sa) bir "Panel
// önizleme" overlay token'ı üretilir ve sekme boyunca saklanır. Token yalnız
// okuma yapar (overlay token tasarımı), OBS token'larından ayrı etiketlenir.
const PREVIEW_TTL_HOURS = 12
const API_URL = (typeof window !== 'undefined' && window.__APP_API_URL) || process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5100'
const storeKey = (tid) => `wos-preview-token-${tid}`

export function ScaledFrame({ src, title, frameRef, frameKey, onLoad }) {
  const boxRef = useRef(null)
  const [scale, setScale] = useState(0.3)
  useEffect(() => {
    const el = boxRef.current
    if (!el) return undefined
    const fit = () => setScale(el.clientWidth / 1920)
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return (
    <div ref={boxRef} style={{ position: 'relative', width: '100%', aspectRatio: '16 / 9', overflow: 'hidden', borderRadius: 8, background: '#05050A', border: '1px solid #242322' }}>
      {src ? (
        <iframe
          key={frameKey} ref={frameRef} onLoad={onLoad}
          title={title} src={src}
          style={{ width: 1920, height: 1080, border: 0, transform: `scale(${scale})`, transformOrigin: '0 0', position: 'absolute', top: 0, left: 0, pointerEvents: 'none' }}
        />
      ) : (
        <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#8A8A94', fontSize: 12 }}>Sahne seçilmedi</div>
      )}
    </div>
  )
}

export default function LivePreviewPanel({ tournamentId, matchId, matchState, disabled }) {
  const [token, setToken] = useState(null)
  const [error, setError] = useState(null)
  const [obsScene, setObsScene] = useState('master')
  const origin = typeof window !== 'undefined' ? window.location.origin : ''

  // 2026-12-14 — aynı anda iki çağrı (geliştirmede React efekti iki kez çalıştırır)
  // iki ayrı token üretiyordu; tek uçuşta tutulur.
  const inflight = useRef(null)
  const ensureToken = useCallback(() => {
    if (!inflight.current) inflight.current = ensureTokenOnce().finally(() => { inflight.current = null })
    return inflight.current
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tournamentId, matchId])

  const ensureTokenOnce = async () => {
    if (!tournamentId) return
    try {
      const saved = JSON.parse(sessionStorage.getItem(storeKey(tournamentId)) || 'null')
      if (saved?.token && (!saved.expiresAt || new Date(saved.expiresAt).getTime() > Date.now() + 10 * 60 * 1000)) {
        // 2026-12-14 — saklı token Overlay Token sekmesinden iptal edilmiş olabilir:
        // önce sunucuya sorulur, 401 ise atılıp yenisi üretilir (önceden önizlemeler
        // sessizce "bağlantı yok"ta kalıyordu).
        const ok = matchId
          ? await fetch(`${API_URL}/api/broadcast/matches/${matchId}/state?token=${encodeURIComponent(saved.token)}`).then((r) => r.status !== 401).catch(() => true)
          : true
        if (ok) { setToken(saved.token); return }
        sessionStorage.removeItem(storeKey(tournamentId))
      }
    } catch { /* bozuk kayıt — yenisi üretilir */ }
    try {
      const body = { label: 'Panel önizleme', expiresInHours: PREVIEW_TTL_HOURS, purpose: 'preview' }
      let r = await api.post(`/broadcast/tournaments/${tournamentId}/overlay-token`, body)
      // 2026-12-15 — kişinin önizleme linki yeniden kullanılır; bitmesine 1 saatten az kaldıysa yenisi
      if (r.data.reused && r.data.expiresAt && new Date(r.data.expiresAt).getTime() - Date.now() < 3600e3) {
        r = await api.post(`/broadcast/tournaments/${tournamentId}/overlay-token`, { ...body, reuse: false })
      }
      sessionStorage.setItem(storeKey(tournamentId), JSON.stringify({ token: r.data.token, expiresAt: r.data.expiresAt }))
      setToken(r.data.token)
      setError(null)
    } catch (e) {
      setError(e.response?.data?.message || 'Önizleme açılamadı')
    }
  }

  useEffect(() => { ensureToken() }, [ensureToken])

  const sceneUrl = (scene, tok = token) => (scene && tok
    ? `${origin}/broadcast/${tournamentId}/${scene}?matchId=${matchId || ''}&token=${tok}`
    : null)

  const previewScene = matchState?.liveState?.previewScene
  const activeScene = matchState?.liveState?.activeScene

  // 2026-12-15 (f1/o3) — OBS linki: turnuva başına TEK link ("obs" amacı) yeniden
  // kullanılır (önceden her basış yeni süresiz link biriktiriyordu). Varsayılan
  // 30 gün + en fazla 2 cihaz; süre 7 günden azsa ya da "Yeni link" denirse yenisi.
  const [obsTtl, setObsTtl] = useState('720')
  const [obsDevices, setObsDevices] = useState('2')
  const [obsInfo, setObsInfo] = useState(null)
  const copyObsLink = async (forceNew = false) => {
    try {
      const body = {
        label: 'OBS yayın linki', purpose: 'obs',
        expiresInHours: obsTtl ? Number(obsTtl) : undefined,
        maxDevices: obsDevices ? Number(obsDevices) : null,
      }
      let r = await api.post(`/broadcast/tournaments/${tournamentId}/overlay-token`, { ...body, reuse: !forceNew })
      const soon = r.data.expiresAt && new Date(r.data.expiresAt).getTime() - Date.now() < 7 * 24 * 3600e3
      if (r.data.reused && soon) r = await api.post(`/broadcast/tournaments/${tournamentId}/overlay-token`, { ...body, reuse: false })
      const url = sceneUrl(obsScene, r.data.token)
      setObsInfo({ expiresAt: r.data.expiresAt, maxDevices: r.data.maxDevices, reused: r.data.reused })
      try { await navigator.clipboard.writeText(url); toast.success('OBS linki kopyalandı — OBS > Kaynak ekle > Tarayıcı (1920×1080) alanına yapıştırın') }
      catch { window.prompt('Linki kopyalayın:', url) }
    } catch (e) { toast.error(e.response?.data?.message || 'Link üretilemedi') }
  }

  if (!matchId) return null

  return (
    <div className="card" style={section}>
      <p style={h2}>3 · Önizleme ve yayın ekranı</p>
      <p style={{ fontSize: 12, color: '#9999BB', marginBottom: 12 }}>
        Solda seçtiğiniz sahne (yalnız siz görürsünüz), sağda izleyicinin şu an gördüğü ekran. Bu görüntüler OBS&apos;tekiyle birebir aynıdır.
      </p>
      {error ? (
        <p style={{ fontSize: 12, color: '#FF3B6B' }}>{error}</p>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 360px), 1fr))', gap: 14 }}>
          <div>
            <p style={{ fontSize: 12, color: '#F6C400', marginBottom: 6 }}>ÖNİZLEME: <b>{sceneLabel(previewScene)}</b></p>
            {/* master + follow=preview: sayfa bir kez açılır, önizleme sahnesi
                değişince yeniden yüklenmez → geçiş perdesi burada da oynar. */}
            <ScaledFrame title="Önizleme" src={token ? `${sceneUrl('master')}&follow=preview` : null} />
          </div>
          <div>
            <p style={{ fontSize: 12, color: '#FF3B6B', marginBottom: 6 }}>YAYINDA: <b>{sceneLabel(activeScene)}</b></p>
            <ScaledFrame title="Yayında" src={sceneUrl('master')} />
          </div>
        </div>
      )}

      <div style={{ marginTop: 16, background: '#0A0A12', border: '1px solid #2C2B2A', borderRadius: 10, padding: 12 }}>
        <p style={{ fontSize: 13, fontWeight: 700, color: '#E2E2F0', marginBottom: 4 }}>OBS&apos;e eklenecek link</p>
        <p style={{ fontSize: 11, color: '#8E8EA8', marginBottom: 10, lineHeight: 1.5 }}>
          OBS → Kaynak ekle → Tarayıcı (1920×1080) alanına yapıştırın. Önerilen: <b>Otomatik</b> — tek link yeter, sahneyi buradan değiştirirsiniz ve geçiş animasyonu oynar.
        </p>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <select className="input" aria-label="OBS sahnesi" style={{ minWidth: 260 }} value={obsScene} onChange={e => setObsScene(e.target.value)}>
            {LINK_GROUPS.main.map(([k, s]) => <option key={k} value={k}>{s.label}</option>)}
            <optgroup label="İsteğe bağlı">
              {LINK_GROUPS.optional.map(([k, s]) => <option key={k} value={k}>{s.label}</option>)}
            </optgroup>
            <optgroup label="Eski tek başına linkler (Canlı maç içinde katman)">
              {LINK_GROUPS.legacy.map(([k, s]) => <option key={k} value={k}>{s.label}</option>)}
            </optgroup>
          </select>
          <select className="input" aria-label="Link süresi" value={obsTtl} onChange={e => setObsTtl(e.target.value)} style={{ width: 130 }}>
            <option value="168">7 gün</option>
            <option value="720">30 gün</option>
            <option value="2160">90 gün</option>
            <option value="">Süresiz</option>
          </select>
          <select className="input" aria-label="Cihaz sınırı" value={obsDevices} onChange={e => setObsDevices(e.target.value)} style={{ width: 150 }}>
            <option value="1">Yalnız 1 cihaz</option>
            <option value="2">En fazla 2 cihaz</option>
            <option value="5">En fazla 5 cihaz</option>
            <option value="">Cihaz sınırı yok</option>
          </select>
          <button className="btn-primary" style={btnSm} disabled={disabled} onClick={() => copyObsLink(false)}>Linki kopyala</button>
          <button className="btn-secondary" style={btnSm} disabled={disabled} onClick={() => copyObsLink(true)} title="Eskisi çalışmaya devam eder; iptal için OBS Linkleri">Yeni link üret</button>
        </div>
        {!obsTtl && <p style={{ fontSize: 11, color: '#F6C400', marginTop: 8 }}>Süresiz link sızarsa siz iptal edene kadar çalışır.</p>}
        <p style={{ fontSize: 11, color: '#8A8A94', marginTop: 8 }}>
          Aynı link tekrar verilir (her basışta yeni link üretilmez). {obsInfo && <>Bu link: {obsInfo.expiresAt ? `${new Date(obsInfo.expiresAt).toLocaleDateString('tr-TR')} tarihine kadar` : 'süresiz'} · {obsInfo.maxDevices ? `en fazla ${obsInfo.maxDevices} cihaz` : 'cihaz sınırı yok'}. </>}
          Linkleri &quot;OBS ve Ekranlar → OBS Linkleri&quot;nden iptal edebilirsiniz.
        </p>
      </div>

      <AnimationTester baseUrl={token ? `${origin}/broadcast/${tournamentId}/master?matchId=${matchId || ''}&token=${token}&animTest=manual` : null} />
    </div>
  )
}

// 2026-12-14 (kullanıcı: "bunların hepsini test edeceğim yer ekle") — yayın
// animasyonlarını canlı maç beklemeden denemek için ayrı bir önizleme.
// GÜVENLİ: düğmeler YALNIZ bu iframe'e window.postMessage gönderir; sunucuya,
// maça, OBS'e hiçbir şey gitmez. Overlay sayfası mesajı yalnız `animTest=manual`
// parametresiyle ve aynı kökenden kabul eder; ekranda "ANİMASYON TESTİ" yazar.
const TEST_SCENES = [
  ['live', 'Canlı maç'], ['overall-ranking', 'Toplam sıralama'], ['match-ranking', 'Maç sıralaması'],
  ['wwcd', 'WWCD'], ['starting', 'Yayın başlıyor'], ['leaderboard', 'Sıralama'], ['full-map', 'Tam harita'],
  ['top-eliminator', 'Maçın en iyi oyuncuları'], ['team-spotlight', 'Takım tanıtımı'],
  ['endgame', 'Son çember'], ['replay', 'Replay'],
]
const TEST_EVENTS = [
  ['elim', 'Takım elendi', 'Ortada elenme kartı + tabloda kırmızı yanıp sönme'],
  ['streak', 'Kill serisi', 'Sırayla 3 ON FIRE, 5 DOMINATING, 7 UNSTOPPABLE, 10 GODLIKE'],
  ['rank', 'Sıra değişimi', 'Bir takım puan alıp 2 sıra yükselir (kayma + yeşil/kırmızı çizgi)'],
  ['points', 'Puan artışı', 'Puan rakamı büyüyüp sarı parlar'],
  ['knock', 'Oyuncu yere düştü', 'Canlı çubuğu yanıp söner'],
]

function AnimationTester({ baseUrl }) {
  const frameRef = useRef(null)
  const [open, setOpen] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const [scene, setScene] = useState('live')
  const [last, setLast] = useState(null)

  const send = (msg) => {
    const win = frameRef.current?.contentWindow
    if (!win) return
    win.postMessage({ type: 'wos-anim-test', ...msg }, window.location.origin)
    setLast(msg.label || msg.action)
  }
  const goScene = (s, label) => {
    setScene(s)
    send({ action: 'scene', scene: s, label: `Geçiş → ${label}` })
  }
  const restart = () => { setReloadKey((k) => k + 1); setScene('live'); setLast('Açılış animasyonu (sayfa yeniden yüklendi)') }

  // Yeni yüklenen önizlemede başlangıç sahnesi her zaman "Canlı maç".
  // (sayfa React'i yükleyip dinlemeye başlayana kadar birkaç kez denenir; aynı
  // sahneyi tekrar istemek etkisizdir).
  const onLoad = () => [700, 1800, 3500].forEach((ms) => setTimeout(() => send({ action: 'scene', scene: 'live', label: 'Hazır' }), ms))

  return (
    <div style={{ marginTop: 18, borderTop: '1px solid #242322', paddingTop: 14 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <p style={{ ...h2, margin: 0 }}>Animasyon Testi</p>
        <span style={{ fontSize: 11, color: '#9999BB' }}>Yalnız bu önizlemede oynar — yayına, OBS’e ve maç verisine hiçbir şey gitmez.</span>
        <button className="btn-secondary" style={{ ...btnSm, marginLeft: 'auto' }} onClick={() => setOpen((o) => !o)}>{open ? 'Kapat' : 'Test ekranını aç'}</button>
      </div>

      {open && baseUrl && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16, marginTop: 12 }}>
          <div style={{ width: '100%', maxWidth: 1100 }}>
            <ScaledFrame title="Animasyon testi" src={baseUrl} frameRef={frameRef} frameKey={reloadKey} onLoad={onLoad} />
            <p style={{ fontSize: 11, color: '#8A8A94', marginTop: 6 }}>
              Ekrandaki sahne: <b style={{ color: '#E5E5F0' }}>{TEST_SCENES.find(([k]) => k === scene)?.[1]}</b>
              {last && <> · Son: <b style={{ color: '#F6C400' }}>{last}</b></>}
            </p>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 340px), 1fr))', gap: 18 }}>
            <div>
              <p style={{ fontSize: 12, color: '#F6C400', marginBottom: 6 }}>1 · Sahne geçişi (perde + logo)</p>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {TEST_SCENES.map(([k, label]) => (
                  <button key={k} className={k === scene ? 'btn-primary' : 'btn-secondary'} style={btnSm} onClick={() => goScene(k, label)}>{label}</button>
                ))}
              </div>
            </div>

            <div>
              <p style={{ fontSize: 12, color: '#F6C400', marginBottom: 6 }}>2 · Canlı maç olayları {scene !== 'live' && <span style={{ color: '#9999BB' }}>(önce “Canlı maç” sahnesine geçin)</span>}</p>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {TEST_EVENTS.map(([k, label, desc]) => (
                  <div key={k} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <button className="btn-primary" style={{ ...btnSm, minWidth: 150 }} disabled={scene !== 'live'} onClick={() => send({ action: k, label })}>{label}</button>
                    <span style={{ fontSize: 11, color: '#9999BB' }}>{desc}</span>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <p style={{ fontSize: 12, color: '#F6C400', marginBottom: 6 }}>3 · Diğer</p>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                <button className="btn-secondary" style={btnSm} onClick={restart}>Açılış animasyonunu tekrar oynat</button>
                <button className="btn-secondary" style={btnSm} disabled={scene !== 'live'} onClick={() => send({ action: 'reset', label: 'Test olayları sıfırlandı' })}>Olayları sıfırla</button>
              </div>
              <p style={{ fontSize: 11, color: '#8A8A94', marginTop: 6 }}>Tablo animasyonları, sahnelerin açılışında sırayla gelir: “Toplam sıralama” ya da “Maç sıralaması”na geçince görünür.</p>
            </div>
          </div>
        </div>
      )}
      {open && !baseUrl && <p style={{ fontSize: 12, color: '#FF3B6B', marginTop: 8 }}>Önizleme anahtarı hazırlanıyor…</p>}
    </div>
  )
}
