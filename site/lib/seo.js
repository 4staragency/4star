// Arama motoru ve paylaşım ayarları (2026-12-27). Sitenin kalıcı adresi NEXT_PUBLIC_SITE_URL ile verilir
// (ör. https://4star.com.tr). Boşsa paylaşım görselleri ve kanonik adresler isteğin adresinden kurulur.
export const SITE_NAME = '4STAR'
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || '').replace(/\/+$/, '')

export const abs = (path, base = SITE_URL) => {
  if (!path) return base || ''
  if (/^https?:\/\//i.test(path)) return path
  return `${base || ''}${path.startsWith('/') ? '' : '/'}${path}`
}

// Paylaşım kartı görseli (/api/og). kind: takim | turnuva | haber | sayfa
export function ogImage({ title, sub, kind = 'sayfa', logo }) {
  const q = new URLSearchParams()
  if (title) q.set('t', String(title).slice(0, 90))
  if (sub) q.set('s', String(sub).slice(0, 120))
  if (kind) q.set('k', kind)
  if (logo && /^\/uploads\/images\/[A-Za-z0-9_.-]+$/.test(logo)) q.set('l', logo)
  return `/api/og?${q.toString()}`
}

// Twitch gömme için "parent" sitenin alan adı olmalı; tarayıcıda hesaplanır.
export function embedUrl(url, host) {
  if (!url) return null
  let u
  try { u = new URL(url) } catch { return null }
  const h = u.hostname.replace(/^(www\.|m\.)/, '')
  if (h === 'youtu.be') return `https://www.youtube.com/embed/${u.pathname.slice(1)}?autoplay=1&mute=1`
  if (h === 'youtube.com') {
    const v = u.searchParams.get('v')
    if (v) return `https://www.youtube.com/embed/${v}?autoplay=1&mute=1`
    const live = u.pathname.match(/^\/live\/([\w-]+)/)
    if (live) return `https://www.youtube.com/embed/${live[1]}?autoplay=1&mute=1`
    const ch = u.pathname.match(/^\/channel\/(UC[\w-]+)/)
    if (ch) return `https://www.youtube.com/embed/live_stream?channel=${ch[1]}&autoplay=1&mute=1`
    const emb = u.pathname.match(/^\/embed\/([\w-]+)/)
    if (emb) return `https://www.youtube.com/embed/${emb[1]}?autoplay=1&mute=1`
    return null
  }
  if (h === 'twitch.tv') {
    const name = u.pathname.split('/').filter(Boolean)[0]
    return name && host ? `https://player.twitch.tv/?channel=${encodeURIComponent(name)}&parent=${encodeURIComponent(host)}&muted=true` : null
  }
  if (h === 'kick.com') {
    const name = u.pathname.split('/').filter(Boolean)[0]
    return name ? `https://player.kick.com/${encodeURIComponent(name)}?muted=true&autoplay=true` : null
  }
  return null
}
