import { brandName, brandColor } from './brand'
// 2026-12-20 — slot listesini dışarı aktarma: hazır metin (WhatsApp / kopyala) ve PNG görsel.
// Görsel tarayıcıda çizilir, sunucuya yazılmaz. Yayın teması: kırmızı / siyah / beyaz.

export function slotListText(tournamentName, slots) {
  return [`*${tournamentName}*`, 'SLOT LİSTESİ', '', ...slots.map((s) => `${String(s.slotNo).padStart(2, '0')} - ${s.name}${s.tag ? ` [${s.tag}]` : ''}`)].join('\n')
}

// http LAN adresinde navigator.clipboard yok → gizli alan + execCommand yedeği
export async function copyText(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); return true }
  } catch { /* yedeğe düş */ }
  const el = document.createElement('textarea')
  el.value = text
  el.style.cssText = 'position:fixed;top:0;left:0;opacity:0'
  document.body.appendChild(el)
  el.select()
  let ok = false
  try { ok = document.execCommand('copy') } catch { ok = false }
  el.remove()
  return ok
}

function loadImg(src) {
  return new Promise((resolve) => {
    if (!src) return resolve(null)
    const img = new Image()
    img.crossOrigin = 'anonymous' // izin yoksa logo atlanır, tuval kirlenmez
    img.onload = () => resolve(img)
    img.onerror = () => resolve(null)
    setTimeout(() => resolve(null), 5000)
    img.src = src
  })
}

function fit(ctx, text, maxW) {
  let t = String(text || '')
  if (ctx.measureText(t).width <= maxW) return t
  while (t.length > 1 && ctx.measureText(`${t}…`).width > maxW) t = t.slice(0, -1)
  return `${t}…`
}

function contain(ctx, img, x, y, w, h) {
  const k = Math.min(w / img.width, h / img.height)
  ctx.drawImage(img, x + (w - img.width * k) / 2, y + (h - img.height * k) / 2, img.width * k, img.height * k)
}

// slots: [{ slotNo, name, tag, logoUrl }] (sıralı)
export async function renderSlotImage({ tournamentName, tournamentLogo, slots, resolveImg = (s) => s }) {
  const W = 1200
  const PAD = 56
  const HEAD = 250
  const ROW = 92
  const GAP = 12
  const cols = slots.length > 8 ? 2 : 1
  const perCol = Math.ceil(slots.length / cols)
  const H = HEAD + perCol * (ROW + GAP) + 84
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const ctx = c.getContext('2d')
  try { await document.fonts?.load?.('64px "Bebas Neue"', 'ĞÜŞİÖÇ') } catch { /* yedek yazı tipi */ }
  const F = (px) => `${px}px "Bebas Neue", Impact, "Arial Narrow", sans-serif`
  const [head, ...logos] = await Promise.all([loadImg(resolveImg(tournamentLogo)), ...slots.map((s) => loadImg(resolveImg(s.logoUrl)))])

  const g = ctx.createLinearGradient(0, 0, W, H)
  g.addColorStop(0, '#070A15')
  g.addColorStop(0.45, '#0A0A0C')
  g.addColorStop(1, '#050506')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, W, H)
  ctx.fillStyle = brandColor()
  ctx.fillRect(0, 0, W, 10)

  const textX = head ? PAD + 170 : PAD
  if (head) contain(ctx, head, PAD, 48, 146, 146)
  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = '#FFFFFF'
  ctx.font = F(104)
  ctx.fillText('SLOT LİSTESİ', textX, 140)
  ctx.fillStyle = '#C9C9D0'
  ctx.font = F(44)
  ctx.fillText(fit(ctx, String(tournamentName || '').toLocaleUpperCase('tr'), W - textX - PAD), textX, 194)

  const colW = (W - PAD * 2 - (cols - 1) * 24) / cols
  slots.forEach((s, i) => {
    const x = PAD + Math.floor(i / perCol) * (colW + 24)
    const y = HEAD + (i % perCol) * (ROW + GAP)
    ctx.fillStyle = '#17171C'
    ctx.fillRect(x, y, colW, ROW)
    ctx.fillStyle = brandColor()
    ctx.fillRect(x, y, ROW, ROW)
    ctx.fillStyle = '#FFFFFF'
    ctx.font = F(62)
    ctx.textAlign = 'center'
    ctx.fillText(String(s.slotNo), x + ROW / 2, y + ROW / 2 + 22)
    ctx.textAlign = 'left'
    let tx = x + ROW + 20
    if (logos[i]) { contain(ctx, logos[i], x + ROW + 14, y + 12, 68, 68); tx = x + ROW + 98 }
    ctx.font = F(44)
    ctx.fillText(fit(ctx, s.name, x + colW - tx - 18), tx, y + ROW / 2 + 16)
  })

  ctx.fillStyle = '#8A8A94'
  ctx.font = F(28)
  ctx.fillText(`${slots.length} TAKIM`, PAD, H - 34)
  ctx.textAlign = 'right'
  ctx.fillText(brandName(), W - PAD, H - 34)
  return new Promise((resolve) => c.toBlob(resolve, 'image/png'))
}
