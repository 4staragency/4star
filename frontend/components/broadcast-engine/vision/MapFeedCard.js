import { useEffect, useRef, useState } from 'react'
import { MapFeedPublisher } from '../../../lib/mapFeed'

// Gözlemci ekranı → "Tam harita ekranına aktar" (2026-12-19). İki canlı görüntü gider: çizilen harita
// alanı ve maç görüntüsünün oyun alanı. Üstlerine bir şey eklenmez; okumadan (OCR) ve deneme modundan
// bağımsızdır.
const OK = '#00C776', WARN = '#F6C400', BAD = '#FF3B6B', DIM = '#8E8EA8'

function FeedRow({ ch, title, matchId, hasSource, getSource, box, missing, btn, children }) {
  const canvasRef = useRef(null)
  const pub = useRef(null)
  const live = useRef({})
  live.current = { getSource, box }
  const [on, setOn] = useState(false) // her açılışta kapalı başlar
  const [st, setSt] = useState({ live: false, viewers: 0, frames: false, error: null })
  const ready = hasSource && !!box && !!matchId

  useEffect(() => {
    const p = new MapFeedPublisher({ ch, canvas: canvasRef.current, getSource: () => live.current.getSource(), getBox: () => live.current.box, onState: (x) => setSt((s) => ({ ...s, ...x })) })
    pub.current = p
    return () => { p.destroy(); pub.current = null }
  }, [ch])

  useEffect(() => {
    if (!on || !ready) return undefined
    pub.current?.publish(matchId)
    return () => pub.current?.unpublish()
  }, [on, ready, matchId])

  const status = !ready ? [missing, WARN]
    : !on ? ['Kapalı. Yayına gitmiyor.', DIM]
      : st.error ? [st.error, BAD]
        : !st.live ? ['Bağlanıyor…', WARN]
          : st.viewers === 0 ? ['Hazır. Panelde “Tam harita” açılınca gitmeye başlar.', OK]
            : [`Canlı · ${st.viewers} ekran izliyor${st.frames ? ' · doğrudan bağlantı kurulamadı, kare kare gidiyor (daha az akıcı)' : ''}`, st.frames ? WARN : OK]

  return (
    <div data-feed-row={ch} style={{ flex: '1 1 260px', minWidth: 0, background: '#0D0D14', border: `1px solid ${on && st.live ? OK : '#2B2A29'}`, borderRadius: 10, padding: 12 }}>
      <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8 }}>{title}</div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
        {children}
        <button type="button" role="switch" aria-checked={on} aria-label={`${title}: yayına aktar`} data-map-publish={ch} style={{ ...btn(on ? BAD : OK, on ? '#fff' : '#04120B'), opacity: ready || on ? 1 : 0.45 }} onClick={() => setOn((v) => !v)} disabled={!ready && !on}>
          {on ? 'Aktarımı durdur' : 'Yayına aktar'}
        </button>
      </div>
      <p data-map-status={ch} style={{ fontSize: 12, fontWeight: 700, color: status[1], margin: '0 0 8px', lineHeight: 1.45 }}>{status[0]}</p>
      <canvas ref={canvasRef} width={2} height={2} style={{ display: ready ? 'block' : 'none', maxWidth: '100%', maxHeight: 200, background: '#000', borderRadius: 6 }} />
    </div>
  )
}

export default function MapFeedCard({ matchId, map, video, drawing, onDraw, onClear, cardStyle, titleStyle, btn }) {
  return (
    <div style={cardStyle} data-map-feed-card>
      <div style={titleStyle}>Tam harita ekranına aktar</div>
      <p style={{ fontSize: 12, color: DIM, lineHeight: 1.5, margin: '0 0 10px' }}>
        Yayındaki “Tam harita” ekranının sağında harita, solunda maç görüntüsü durur. İkisi de oyundaki hâliyle gider, üstüne logo ya da yazı eklenmez.
        Oyunda harita kapanırsa çizdiğiniz alanda ne varsa o görünür.
      </p>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'stretch' }}>
        <FeedRow ch="map" title={`Harita (${map.screen + 1}. ekrandan)`} matchId={matchId} hasSource={map.hasSource} getSource={map.getSource} box={map.box} btn={btn} missing={map.hasSource ? 'Önce haritanın üstünü çizin.' : `Önce ${map.screen + 1}. ekrana görüntü seçin.`}>
          <button type="button" data-map-draw style={btn(drawing ? '#38BDF8' : '#2B2A29', drawing ? '#131211' : '#E5E5F0')} onClick={onDraw} disabled={!map.hasSource}>
            {drawing ? 'Şimdi haritayı sürükleyerek çizin' : map.box ? 'Alanı yeniden çiz' : 'Harita alanını çiz'}
          </button>
          {map.box && <button type="button" style={btn()} onClick={onClear}>Alanı sil</button>}
        </FeedRow>
        <FeedRow ch="match" title={`Maç görüntüsü (${video.screen + 1}. ekrandan)`} matchId={matchId} hasSource={video.hasSource} getSource={video.getSource} box={video.box} btn={btn} missing={`Önce ${video.screen + 1}. ekrana görüntü seçin.`} />
      </div>
    </div>
  )
}
