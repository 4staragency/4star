import { useEffect, useState } from 'react'
import api from '../../lib/api'
import { btnSm, section, h2 } from './styles'
import { sceneLabel } from './sceneMeta'
import { parseLayers, COVERS, SPONSOR_PLACEMENTS } from '../broadcast/liveLayers'

// 2026-12-19 (kullanıcı: "hepsini tek bir ekrana bağla, açılıp kapanır bir sistem yap") —
// "Canlı maç" ekranının üstündeki parçalar. Anahtar anında yayına uygulanır, sahne değişmez.
export const LAYER_META = {
  leaderboard: ['Puan tablosu (yan)', 'Yanda canlı sıralama.'],
  killfeed: ['Kill akışı', 'Vuruşlar geldikçe listelenir.'],
  events: ['Takım elendi ve seri kartları', 'Ortada çıkan kısa bildirimler.'],
  camera: ['Oyuncu kamerası', 'Sağ alttaki kamera kutusu.'],
  sponsor: ['Sponsor', 'Sol altta dönen sponsor logosu.'],
  endgame: ['Son çember', 'Hayatta kalan takımlar. Açıkken yan puan tablosunun yerine geçer.'],
  board: ['Puan tablosu (tam ekran)', 'Sıralamayı bütün ekrana açar.'],
  map: ['Tam harita', 'Oyundaki haritanın canlı görüntüsü.'],
  replay: ['Tekrar (replay)', 'Tekrar yazısı ve bilgi bandı.'],
  caster: ['Yorumcu isim bandı', 'Sol ya da sağ altta yorumcunun adı. Adları Görünüm → Yeni ekranlar’dan girin.'],
  ticker: ['Kayan şerit', 'Altta (ya da üstte) kayan bilgi şeridi. Yazıları Görünüm → Kayan şerit’ten girin.'],
  playercard: ['Oyuncu kartı', 'Seçili oyuncunun bu maçtaki kill, hasar, düşürme ve asisti. Oyuncuyu Yayın masası → Ekrandaki bilgiler’den seçin.'],
  poll: ['Anket kutusu', 'Ekrana alınmış anketin canlı sonuçları. Anketi Canlı Yayın → İzleyici anketi’nden açın.'],
}
export const LAYER_KEYS = Object.keys(LAYER_META)

// Açık olduğu hâlde ekranda bir şey çıkmayacaksa nedenini söyle.
function emptyReason(key, m, mapLive) {
  if (key === 'sponsor' && !(m?.sponsors || []).some((s) => SPONSOR_PLACEMENTS.some((p) => (s.placementsJson || []).includes(p)))) return 'Canlı yayına atanmış sponsor yok (Görünüm → Sponsorlar).'
  if (key === 'camera' && !m?.liveState?.pipStreamUrl && !(m?.cameraSources || []).length) return 'Kamera eklenmemiş (OBS ve Ekranlar → Kameralar).'
  if (key === 'map' && mapLive === false) return 'Canlı harita gelmiyor; yalnız harita fotoğrafı görünür. Yapay zekâ gözlemci ekranında “Harita”nın yanındaki “Yayına aktar”ı açın.'
  if (key === 'caster' && !(m?.extraScreens?.casters || []).some((c) => c.on !== false)) return 'Yorumcu eklenmemiş (Görünüm → Yeni ekranlar).'
  if (key === 'replay' && !m?.replay) return 'Seçili tekrar yok; yalnız “TEKRAR” yazısı çıkar.'
  if (key === 'ticker' && !m?.ticker) return 'Şerit kapalı ya da paketinizde yok (Görünüm → Kayan şerit).'
  if (key === 'playercard' && !m?.liveState?.selectedPlayerId) return 'Oyuncu seçilmemiş (Yayın masası → Ekrandaki bilgiler).'
  if (key === 'poll' && !m?.poll) return 'Ekranda anket yok (Canlı Yayın → İzleyici anketi → Ekrana al).'
  return null
}

function Switch({ on, title, disabled, onClick }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={title} disabled={disabled} onClick={onClick}
      style={{ flexShrink: 0, width: 92, height: 34, borderRadius: 17, border: 0, cursor: disabled ? 'not-allowed' : 'pointer', position: 'relative', background: on ? '#00A862' : '#3A3938', color: '#fff', fontSize: 12, fontWeight: 800, transition: 'background .2s', opacity: disabled ? 0.5 : 1 }}>
      <span style={{ position: 'absolute', top: 4, left: on ? 62 : 4, width: 26, height: 26, borderRadius: 13, background: '#fff', transition: 'left .2s' }} />
      <span style={{ position: 'absolute', top: 0, lineHeight: '34px', left: on ? 14 : 36 }}>{on ? 'Açık' : 'Kapalı'}</span>
    </button>
  )
}

export default function LiveLayersCard({ matchState, disabled, updateLiveState }) {
  const [pending, setPending] = useState({})
  const [mapLive, setMapLive] = useState(null) // null = henüz bilinmiyor
  const matchId = matchState?.matchId
  useEffect(() => {
    if (!matchId) return undefined
    let dead = false
    const ask = () => api.get(`/broadcast/matches/${matchId}/map-feed/status`).then((r) => { if (!dead) setMapLive(!!r.data.live) }).catch(() => {})
    ask()
    const t = setInterval(ask, 5000)
    return () => { dead = true; clearInterval(t) }
  }, [matchId])
  const layers = { ...parseLayers(matchState?.liveState), ...pending }
  const activeScene = matchState?.liveState?.activeScene
  const onAir = activeScene === 'live'
  const cover = COVERS.find((k) => layers[k])

  const set = async (key) => {
    const value = !layers[key]
    // tam ekranlardan biri açılınca sunucu diğerlerini kapatır; düğmeler de hemen öyle görünsün
    const patch = value && COVERS.includes(key) ? Object.fromEntries(COVERS.map((k) => [k, k === key])) : { [key]: value }
    setPending((p) => ({ ...p, ...patch }))
    await updateLiveState({ layers: patch })
    setPending((p) => Object.fromEntries(Object.entries(p).filter(([k]) => !(k in patch))))
  }

  const group = (title, hint, keys) => (
    <div style={{ marginTop: 14 }}>
      <p style={{ fontSize: 13, fontWeight: 700, color: '#E2E2F0', marginBottom: 2 }}>{title}</p>
      <p style={{ fontSize: 12, color: '#8E8EA8', marginBottom: 8 }}>{hint}</p>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 320px), 1fr))', gap: 8 }}>
        {keys.map((k) => {
          const on = layers[k]
          const why = on ? emptyReason(k, matchState, mapLive) : null
          const covered = on && cover && k !== cover
          return (
            <div key={k} data-layer-row={k} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 12px', borderRadius: 8, background: '#0D0D14', border: `1px solid ${on ? '#00704A' : '#2C2B2A'}` }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: '#E2E2F0' }}>{LAYER_META[k][0]}</div>
                <div style={{ fontSize: 11, color: why ? '#F6C400' : '#8E8EA8', lineHeight: 1.4 }}>{why || (covered ? `${LAYER_META[cover][0]} kapanınca geri gelir.` : LAYER_META[k][1])}</div>
              </div>
              <Switch on={on} title={LAYER_META[k][0]} disabled={disabled} onClick={() => set(k)} />
            </div>
          )
        })}
      </div>
    </div>
  )

  return (
    <div className="card" style={section} data-live-layers>
      <p style={h2}>Canlı maç ekranı: aç / kapat</p>
      <p style={{ fontSize: 12, color: '#9999BB', lineHeight: 1.6 }}>Hepsi aynı ekranda, oyun görüntüsünün üstünde durur. Açıp kapattığınız an yayına yansır; “Yayına al” gerekmez.</p>
      {!onAir && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginTop: 10, padding: '10px 12px', borderRadius: 8, background: 'rgba(246,196,0,0.10)', border: '1px solid #F6C400' }}>
          <span style={{ flex: 1, minWidth: 220, fontSize: 12, color: '#E2E2F0' }}>Şu an yayında <b>{sceneLabel(activeScene)}</b> var. Bu ayarlar “Canlı maç” yayındayken görünür.</span>
          <button type="button" className="btn-primary" style={btnSm} disabled={disabled} onClick={() => updateLiveState({ activeScene: 'live' })}>Canlı maçı yayına al</button>
        </div>
      )}
      {group('Oyunun üstünde', 'Birlikte açık kalabilirler.', LAYER_KEYS.filter((k) => !COVERS.includes(k)))}
      {group('Bütün ekranı kullananlar', 'Aynı anda biri açılır; kapatınca canlı maç eski hâline döner.', COVERS)}
    </div>
  )
}
