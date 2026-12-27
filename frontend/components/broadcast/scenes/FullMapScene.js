import BroadcastCanvas from '../BroadcastCanvas'
import NoData from '../NoData'
import { tx } from '../i18n'
import { BrandMark, imgUrl, stageLine } from '../kit'
import { useNow, fmtClock, aliveOf } from '../LiveExtras'
import { useMapFeed } from '../../../lib/mapFeed'

// Tam harita. 2026-12-19 ikinci tur (kullanıcı: "eski tasarım gelsin ama daha premium; iki bölüm olsun,
// bir tarafta maç ekranı bir tarafta harita; alttaki oyuncu performansı olmasın"):
//   sol = kırmızı başlık + CANLI MAÇ GÖRÜNTÜSÜ, sağ = CANLI HARİTA + bilgi şeridi.
// İki görüntü de gözlemci ekranından gelir (lib/mapFeed.js, kanallar 'match' ve 'map'). Üstlerine
// HİÇBİR ŞEY çizilmez (logo, nokta, yazı); şerit haritanın altında durur, haritayı örtmez.
// Maç görüntüsü yoksa başlık solu kaplar; harita yoksa harita fotoğrafı görünür.
const STRIP_H = 60
const MAP_H = 1080 - STRIP_H
const LINE = 'var(--wos-brand, var(--brand))'
const fill = { position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain' }

function Feed({ feed, name }) {
  return (
    <div data-map-feed={feed.mode || 'yok'} data-feed={name} style={{ position: 'absolute', inset: 0, background: '#000', opacity: feed.mode ? 1 : 0, transition: 'opacity 0.45s' }}>
      <video ref={feed.videoRef} muted autoPlay playsInline style={{ ...fill, visibility: feed.mode === 'video' ? 'visible' : 'hidden' }} />
      <canvas ref={feed.canvasRef} style={{ ...fill, visibility: feed.mode === 'frames' ? 'visible' : 'hidden' }} />
    </div>
  )
}

export default function FullMapScene({ data }) {
  const now = useNow(500)
  const map = useMapFeed(data?.matchId, 'map')
  const game = useMapFeed(data?.matchId, 'match')
  const live = data?.liveState || {}
  const teams = data?.teams || []
  const players = data?.players || []
  const teamsLeft = teams.filter((t) => aliveOf(t, players) > 0).length
  const aliveTotal = teams.reduce((s, t) => s + aliveOf(t, players), 0)
  const zoneLeft = live.zoneEndsAt ? Math.max(0, (new Date(live.zoneEndsAt).getTime() - now) / 1000) : (live.zoneTimerSeconds || 0)

  // Harita kare değilse sütunlar ona göre genişler; sol sütun 700 pikselin altına inmez.
  const mapW = Math.round(Math.min(1220, Math.max(900, MAP_H * (map.mode ? map.aspect : 1))))
  const leftW = 1920 - mapW
  const gameH = game.mode ? Math.round(Math.min(720, leftW / game.aspect)) : 0
  const headH = 1080 - gameH
  const stage = stageLine(data)
  const name = (data?.mapName || '').toLocaleUpperCase('en') // harita adları özel ad: MIRAMAR (MİRAMAR değil)
  const photo = data?.mapImageUrl ? imgUrl(data.mapImageUrl) : null
  const title = Math.min(170, (leftW - 110) / 5.6, headH * 0.3)
  const chip = Math.min(44, (leftW - 110) / 20)
  const stats = [[tx('TAKIMLAR'), teamsLeft], [tx('AYAKTA'), aliveTotal], [tx('AŞAMA'), live.circleStage || 1], [tx('SÜRE'), fmtClock(zoneLeft)]]

  return (
    <BroadcastCanvas fullScene>
      <div className="wos-no-enter" style={{ position: 'absolute', inset: 0, background: '#08080A' }} />

      {/* SOL: başlık + canlı maç */}
      <div className="wos-no-enter wos-fm-left" style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: leftW, overflow: 'hidden' }}>
        <div data-fm-head className="wos-fm-slide" style={{ position: 'absolute', left: 0, top: 0, right: 0, height: headH, overflow: 'hidden', background: 'linear-gradient(118deg, var(--wos-brand, var(--brand)) 0%, var(--wos-brand-dark, var(--brand-dark)) 20%, #0C1021 48%, #0B0B0E 82%)' }}>
          <div style={{ position: 'absolute', inset: 0, background: 'repeating-linear-gradient(118deg, rgba(255,255,255,0.05) 0 2px, transparent 2px 26px)' }} />
          <div className="wos-fm-sheen" style={{ position: 'absolute', top: 0, bottom: 0, left: 0, width: '22%', background: 'linear-gradient(90deg, transparent, rgba(255,255,255,0.1), transparent)' }} />
          <div style={{ position: 'absolute', left: 44, right: 44, top: 32, display: 'flex', alignItems: 'center', gap: 22 }}>
            <BrandMark data={data} height={Math.min(84, headH * 0.2)} />
            <p className="wos-display" style={{ margin: 0, fontSize: 30, lineHeight: 1.15, color: '#fff' }}>{(data?.tournamentName || '').toLocaleUpperCase('tr').replace(/MOBİLE/g, 'MOBILE')}</p>
          </div>
          <div style={{ position: 'absolute', left: 0, right: 0, top: Math.min(130, headH * 0.3), bottom: 24, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 16 }}>
            <h1 className="wos-display" style={{ margin: 0, fontSize: title, lineHeight: 1.08, paddingTop: 8, color: '#fff', whiteSpace: 'nowrap', textShadow: '0 8px 30px rgba(0,0,0,0.45)' }}>
              {tx('CANLI')} <span style={{ color: 'var(--wos-brand-light, var(--brand-light))' }}>{tx('HARİTA')}</span>
            </h1>
            <div style={{ display: 'flex', boxShadow: '0 10px 30px rgba(0,0,0,0.45)', whiteSpace: 'nowrap' }}>
              {stage && <span className="wos-display" style={{ fontSize: chip, lineHeight: 1.1, padding: '9px 18px', color: '#fff', background: LINE }}>{stage}</span>}
              <span data-map-name className="wos-display" style={{ fontSize: chip, lineHeight: 1.1, padding: '9px 18px', color: '#0B0B0E', background: '#fff' }}>{tx('MAÇ')} {data?.matchNo ?? '—'}/{data?.totalMatches ?? '—'} {name}</span>
            </div>
          </div>
        </div>
        <div className="wos-fm-slide" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: gameH, borderTop: gameH ? `5px solid ${LINE}` : 0, boxSizing: 'border-box', overflow: 'hidden' }}>
          <Feed feed={game} name="match" />
        </div>
      </div>

      {/* SAĞ: canlı harita + bilgi şeridi */}
      <div className="wos-no-enter wos-fm-right" style={{ position: 'absolute', right: 0, top: 0, bottom: 0, width: mapW, background: '#000', boxShadow: '-18px 0 50px rgba(0,0,0,0.6)' }}>
        <div style={{ position: 'absolute', left: 0, right: 0, top: 0, height: MAP_H, overflow: 'hidden', background: 'linear-gradient(140deg, #0A0E1D, #0B0B0E 60%)' }}>
          {photo && <img src={photo} alt="" className="wos-map-photo" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} />}
          <Feed feed={map} name="map" />
        </div>
        <div data-wos-statstrip style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: STRIP_H, display: 'flex', background: 'linear-gradient(90deg, var(--wos-brand, #C20C22), #141C36 45%, #0B0B0E)', borderTop: `3px solid ${LINE}`, boxSizing: 'border-box' }}>
          {stats.map(([l, v], i) => (
            <div key={l} style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 24px', borderLeft: i ? '2px solid rgba(255,255,255,0.18)' : 0 }}>
              <span className="wos-display" style={{ fontSize: 24, color: 'rgba(255,255,255,0.82)' }}>{l}</span>
              <span className="wos-display" style={{ fontSize: 38, color: '#fff', fontVariantNumeric: 'tabular-nums' }}>{v}</span>
            </div>
          ))}
        </div>
        <div style={{ position: 'absolute', left: -5, top: 0, bottom: 0, width: 5, background: LINE }} />
      </div>
      {!data && <NoData />}
    </BroadcastCanvas>
  )
}
