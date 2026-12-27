import { ImageResponse } from 'next/og'

// Paylaşım kartı görseli (1200×630) — WhatsApp, X, Discord, Instagram bağlantı önizlemesi.
// ?t=başlık &s=alt satır &k=takim|turnuva|haber|sayfa &l=/uploads/images/... (takım logosu)
export const config = { runtime: 'edge' }

const KIND = { takim: 'TAKIM', turnuva: 'TURNUVA', haber: 'HABER', sayfa: 'PUBG MOBILE E-SPOR' }
const font = fetch(new URL('../../public/fonts/chakra-petch.ttf', import.meta.url)).then((r) => r.arrayBuffer())

async function dataUrl(url) {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(3000) })
    if (!r.ok) return null
    const type = r.headers.get('content-type') || ''
    if (!/^image\/(png|jpe?g|webp)/.test(type)) return null
    const buf = new Uint8Array(await r.arrayBuffer())
    if (buf.byteLength > 3 * 1024 * 1024) return null
    let s = ''
    for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000))
    return `data:${type.split(';')[0]};base64,${btoa(s)}`
  } catch { return null }
}

export default async function handler(req) {
  const { searchParams, origin } = new URL(req.url)
  const title = (searchParams.get('t') || 'Sahne senin. Yıldız sen ol.').slice(0, 90)
  const sub = (searchParams.get('s') || '').slice(0, 120)
  const kind = KIND[searchParams.get('k')] || KIND.sayfa
  const l = searchParams.get('l')
  const [fontData, brand, logo] = await Promise.all([
    font,
    dataUrl(`${origin}/brand/logo-512.png`),
    l && /^\/uploads\/images\/[A-Za-z0-9_.-]+$/.test(l) ? dataUrl(`${origin}${l}`) : null,
  ])
  const big = title.length > 42 ? 58 : 72

  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', position: 'relative', background: 'linear-gradient(135deg, #07080B 0%, #0A1B48 60%, #07080B 100%)', fontFamily: 'Chakra', color: '#F3F1EA' }}>
        <div style={{ position: 'absolute', left: 0, top: 0, width: '100%', height: 10, background: 'linear-gradient(90deg, #8A6414, #F2CD55, #D4A22E)' }} />
        {brand ? <img alt="" src={brand} width={560} height={560} style={{ position: 'absolute', right: -90, bottom: -110, opacity: 0.12 }} /> : null}
        <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', padding: '64px 72px', width: '100%' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 18 }}>
            {brand ? <img alt="" src={brand} width={78} height={78} /> : null}
            <div style={{ fontSize: 44, letterSpacing: 6, color: '#F2CD55' }}>4STAR</div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 44 }}>
            {logo ? <img alt="" src={logo} width={210} height={210} style={{ borderRadius: 24, objectFit: 'contain', background: 'rgba(255,255,255,0.04)' }} /> : null}
            <div style={{ display: 'flex', flexDirection: 'column', flex: 1 }}>
              <div style={{ fontSize: 26, letterSpacing: 8, color: '#D4A22E', marginBottom: 14 }}>{kind}</div>
              <div style={{ fontSize: big, lineHeight: 1.05, color: '#FFFFFF' }}>{title}</div>
              {sub ? <div style={{ fontSize: 30, color: '#AEB8D4', marginTop: 18 }}>{sub}</div> : null}
            </div>
          </div>
          <div style={{ display: 'flex', fontSize: 24, color: '#7C88AA', letterSpacing: 3 }}>TURNUVALAR · CANLI SONUÇLAR · TAKIMLAR</div>
        </div>
      </div>
    ),
    { width: 1200, height: 630, fonts: [{ name: 'Chakra', data: fontData, weight: 700, style: 'normal' }], headers: { 'Cache-Control': 'public, max-age=3600, s-maxage=86400' } },
  )
}
