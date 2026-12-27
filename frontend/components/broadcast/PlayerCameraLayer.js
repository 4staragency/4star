// İkinci tur Faz E (yayın motoru v2 şartnamesi bölüm 25 — Player Camera PIP). Mevcut
// tekil `live.pipStreamUrl` (LiveMatchScene.js'te sabit konumlu) BİLİNÇLİ
// OLARAK dokunulmadı — bu AYRI bir katman, birden fazla konumlandırılabilir
// kamera render eder. cameraSources boşsa (varsayılan) HİÇBİR ŞEY render
// etmez, mevcut sahne görünümü DEĞİŞMEZ.
//
// DÜRÜSTLÜK NOTU: sadece BROWSER_URL/TWITCH_EMBED/YOUTUBE_EMBED gerçek bir
// iframe embed'i kurulabildiği için render edilir. SRT/RTMP/NDI/WHIP için
// tarayıcıda decode edecek bir medya sunucusu YOK — bu tipler "yapılandırılmadı"
// rozeti gösterir, sahte bir oynatıcı ICAT EDİLMEZ.
const CANVAS_W = 1920
const CANVAS_H = 1080

function extractYoutubeId(url) {
  if (!url) return null
  const m = url.match(/(?:youtube\.com\/(?:watch\?v=|embed\/)|youtu\.be\/)([\w-]{6,})/)
  return m ? m[1] : (/^[\w-]{6,}$/.test(url) ? url : null)
}

export function buildEmbedSrc(source) {
  if (source.sourceType === 'BROWSER_URL') return source.url || null
  if (source.sourceType === 'TWITCH_EMBED' && source.url) {
    const parent = typeof window !== 'undefined' ? window.location.hostname : 'localhost'
    return `https://player.twitch.tv/?channel=${encodeURIComponent(source.url)}&parent=${parent}&muted=${source.isMuted ? 'true' : 'false'}`
  }
  if (source.sourceType === 'YOUTUBE_EMBED') {
    const videoId = extractYoutubeId(source.url)
    if (!videoId) return null
    return `https://www.youtube.com/embed/${videoId}?autoplay=1&mute=${source.isMuted ? '1' : '0'}`
  }
  return null
}

export const REAL_TYPES = ['BROWSER_URL', 'TWITCH_EMBED', 'YOUTUBE_EMBED']

// excludeId: canlı sahnede sabit "oyuncu kamerası" yuvasına (PlayerCamSlot) alınan
// kaynak burada ikinci kez çizilmez.
export default function PlayerCameraLayer({ cameraSources, excludeId = null }) {
  const list = (cameraSources || []).filter((s) => s.id !== excludeId)
  if (!list.length) return null

  return (
    <>
      {list.map((source) => {
        const left = (source.posXPct ?? 0.75) * CANVAS_W
        const top = (source.posYPct ?? 0.70) * CANVAS_H
        const width = (source.scalePct ?? 0.18) * CANVAS_W
        const height = width * 9 / 16
        const isReal = REAL_TYPES.includes(source.sourceType)
        const src = isReal ? buildEmbedSrc(source) : null

        return (
          <div key={source.id} className="wos-card" style={{ position: 'absolute', left, top, width, height, overflow: 'hidden', padding: 0 }}>
            {src ? (
              <iframe
                src={src}
                title={source.label}
                style={{ width: '100%', height: '100%', border: 'none' }}
                allow={`autoplay; fullscreen${source.isMuted ? '' : '; microphone'}`}
              />
            ) : (
              <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 4 }}>
                <span className="wos-body" style={{ fontSize: 10, color: 'rgba(255,255,255,0.5)' }}>{source.label}</span>
                <span className="wos-body" style={{ fontSize: 9, color: 'rgba(255,255,255,0.3)' }}>{isReal ? 'URL girilmedi' : `${source.sourceType} yapılandırılmadı`}</span>
              </div>
            )}
          </div>
        )
      })}
    </>
  )
}
