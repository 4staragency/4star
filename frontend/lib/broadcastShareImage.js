import { brandName, brandColor } from './brand'
// 2026-12-15 (c3, kullanıcı seçimi) — maç sonu paylaşım görseli 1080×1920 (Instagram/TikTok
// hikâyesi). Tamamen tarayıcıda (canvas) üretilir, sunucuya yazılmaz. Logolar CORS izni
// vermezse logo atlanır (tuval kirlenip indirilemez hale gelmesin diye crossOrigin).
// Tema: kırmızı / siyah / beyaz (yayın ekranlarıyla aynı).

const W = 1080
const H = 1920

function loadImg(src) {
  return new Promise((resolve) => {
    if (!src) return resolve(null)
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => resolve(img)
    img.onerror = () => resolve(null)
    img.src = src
    setTimeout(() => resolve(null), 4000)
  })
}

function fit(ctx, text, maxW) {
  let t = String(text || '')
  if (ctx.measureText(t).width <= maxW) return t
  while (t.length > 1 && ctx.measureText(`${t}…`).width > maxW) t = t.slice(0, -1)
  return `${t}…`
}

// rows: [{ placement, teamName, tag, logo, kills, totalPoints }] (sıralı)
export async function renderMatchShareImage({ tournamentName, matchNo, mapName, stageName, rows, resolveImg = (s) => s, mvp = null }) {
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const ctx = c.getContext('2d')
  try { await document.fonts?.load?.('64px "Bebas Neue"') } catch { /* yazı tipi yoksa yedek kullanılır */ }
  const F = (px) => `${px}px "Bebas Neue", Impact, "Arial Narrow", sans-serif`
  const B = (px, w = 700) => `${w} ${px}px Arial, sans-serif`

  // zemin
  const g = ctx.createLinearGradient(0, 0, 0, H)
  g.addColorStop(0, '#0A0A0A')
  g.addColorStop(0.55, '#050711')
  g.addColorStop(1, '#0B1021')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, W, H)
  ctx.fillStyle = brandColor()
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(W, 0); ctx.lineTo(W, 120); ctx.lineTo(0, 220); ctx.closePath(); ctx.fill()

  ctx.fillStyle = '#fff'
  ctx.font = F(52)
  ctx.fillText(fit(ctx, (tournamentName || '').toUpperCase(), W - 120), 60, 92)
  ctx.font = F(120)
  ctx.fillText('MAÇ SONUCU', 60, 360)
  ctx.font = F(56)
  ctx.fillStyle = '#F6C400'
  ctx.fillText([`MAÇ ${matchNo ?? '—'}`, mapName && mapName.toUpperCase(), stageName && stageName.toUpperCase()].filter(Boolean).join(' · '), 60, 440)

  const logos = await Promise.all(rows.slice(0, 10).map((r) => loadImg(resolveImg(r.logo))))

  // kazanan kartı
  const w0 = rows[0]
  if (w0) {
    ctx.fillStyle = brandColor()
    ctx.fillRect(60, 500, W - 120, 260)
    ctx.fillStyle = '#fff'
    ctx.font = F(48)
    ctx.fillText('KAZANAN', 100, 570)
    if (logos[0]) ctx.drawImage(logos[0], W - 300, 520, 220, 220)
    ctx.font = F(104)
    ctx.fillText(fit(ctx, (w0.teamName || '').toUpperCase(), W - 460), 100, 680)
    ctx.font = F(44)
    ctx.fillText(`${w0.kills} KILL · ${w0.totalPoints} PUAN`, 100, 735)
  }

  // tablo
  ctx.font = B(26)
  ctx.fillStyle = '#bbb'
  ctx.fillText('#', 80, 840); ctx.fillText('TAKIM', 230, 840); ctx.fillText('KILL', 770, 840); ctx.fillText('PUAN', 900, 840)
  rows.slice(0, 10).forEach((r, i) => {
    const y = 870 + i * 82
    ctx.fillStyle = i === 0 ? '#ffffff' : 'rgba(255,255,255,0.9)'
    ctx.fillRect(60, y, W - 120, 70)
    ctx.fillStyle = brandColor()
    ctx.font = F(52)
    ctx.fillText(String(r.placement ?? i + 1), 80, y + 54)
    if (logos[i]) ctx.drawImage(logos[i], 150, y + 7, 56, 56)
    ctx.fillStyle = '#0A0A0A'
    ctx.font = F(46)
    ctx.fillText(fit(ctx, (r.tag ? `${r.tag} ` : '') + (r.teamName || ''), 520), 230, y + 52)
    ctx.fillText(String(r.kills ?? 0), 780, y + 52)
    ctx.fillStyle = brandColor()
    ctx.fillText(String(r.totalPoints ?? 0), 905, y + 52)
  })

  if (mvp) {
    const y = 1720
    ctx.fillStyle = '#0A0A0A'
    ctx.fillRect(60, y - 60, W - 120, 90)
    ctx.fillStyle = '#F6C400'
    ctx.font = F(44)
    ctx.fillText(fit(ctx, `MAÇIN OYUNCUSU · ${mvp.nickname} · ${mvp.kills} KILL · ${mvp.damage} HASAR`, W - 180), 90, y)
  }

  ctx.fillStyle = 'rgba(255,255,255,0.6)'
  ctx.font = B(24, 400)
  ctx.fillText(`${brandName()} · Yayın Motoru`, 60, H - 50)

  return new Promise((resolve) => c.toBlob((b) => resolve(b), 'image/png'))
}

export function downloadBlob(blob, name) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 4000)
}
