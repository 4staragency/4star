import { brandName } from './brand'
// 2026-12-15 — PCOB (PUBG MOBILE gözlemci istemcisi) takım logo paketi.
//
// Kaynak: TeamLogoAndColor.ini biçimi RESMÎ belgeden değil, topluluk aracından
// (github.com/roest01/PUBG-Mobile-PCOB-Logo-and-INI-Generator) alındı. PCOB
// erişimi gelince kendi belgesiyle karşılaştırılmalı. Satır biçimi birebir
// korunur (",fin)" sonu dahil); yorum satırları bilerek yazılmaz.
//
// Tümü tarayıcıda çalışır: logolar fetch + canvas ile yeniden boyutlanır, zip
// sıkıştırmasız ("store") yazılır — yeni bağımlılık yok.

// Topluluk dosyasındaki ilk 16 slotun varsayılan takım renkleri (5. slotun moru
// proje kuralı gereği camgöbeğine çevrildi).
export const DEFAULT_COLORS = [
  '#0D47A1', '#B7060F', '#E16209', '#2096D1', '#00897B', '#9F2B14', '#486A00', '#C61A56',
  '#9C6622', '#820045', '#D5B115', '#4AB3AF', '#6B828D', '#F39700', '#474645', '#E0648E',
]

export const LOGO_SIZES = [256, 128, 64]

const TR_MAP = { ç: 'c', Ç: 'C', ğ: 'g', Ğ: 'G', ı: 'i', İ: 'I', ö: 'o', Ö: 'O', ş: 's', Ş: 'S', ü: 'u', Ü: 'U', â: 'a', Â: 'A', î: 'i', Î: 'I', û: 'u', Û: 'U' }

export const pad3 = (n) => String(n).padStart(3, '0')

// INI satırını bozacak karakterler: = ve , (aracın kendi notu) + parantez.
export function cleanTeamName(name, asciiOnly) {
  let s = String(name || '').replace(/[=,()]/g, ' ').replace(/\s+/g, ' ').trim()
  if (asciiOnly) s = s.replace(/[çÇğĞıİöÖşŞüÜâÂîÎûÛ]/g, (c) => TR_MAP[c])
  return s
}

const hexToRgb = (hex) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '')
  if (!m) return null
  const n = parseInt(m[1], 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

// rows: [{ slotNo, teamName, color, useColor }]
export function buildIni(rows, { logoDir = 'C:/LOGO', asciiOnly = true } = {}) {
  const dir = String(logoDir || 'C:/LOGO').replace(/\\/g, '/').replace(/\/+$/, '')
  const lines = ['[/Script/ShadowTrackerExtra.FCustomTeamLogoAndColor]', 'EnableTeamLogoAndColor=1']
  for (const r of [...rows].sort((a, b) => a.slotNo - b.slotNo)) {
    const rgb = (r.useColor && hexToRgb(r.color)) || [255, 0, 255]
    const alpha = r.useColor && hexToRgb(r.color) ? 255 : 0 // 0 = oyunun kendi rengi
    const logo = `${dir}/${pad3(r.slotNo)}.png`
    lines.push(`TeamLogoAndColor=(TeamNo=${r.slotNo},TeamName=${cleanTeamName(r.teamName, asciiOnly)},TeamLogoPath=${logo},KillInfoPath=${logo},`
      + `TeamColorR=${rgb[0]},TeamColorG=${rgb[1]},TeamColorB=${rgb[2]},TeamColorA=${alpha},`
      + 'PlayerColorR=0,PlayerColorG=0,PlayerColorB=0,PlayerColorA=0,CornerMarkPath=,fin)')
  }
  return lines.join('\r\n') + '\r\n'
}

// Logoyu kare, şeffaf zeminli, ortalanmış PNG'ye çevirir (en-boy oranı korunur).
export async function renderLogo(url, size) {
  const res = await fetch(url, { mode: 'cors', credentials: 'omit' })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const bmp = await createImageBitmap(await res.blob())
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  const scale = Math.min(size / bmp.width, size / bmp.height)
  const w = Math.round(bmp.width * scale)
  const h = Math.round(bmp.height * scale)
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bmp, Math.round((size - w) / 2), Math.round((size - h) / 2), w, h)
  bmp.close?.()
  const blob = await new Promise((ok, fail) => canvas.toBlob((b) => (b ? ok(b) : fail(new Error('PNG üretilemedi'))), 'image/png'))
  return new Uint8Array(await blob.arrayBuffer())
}

// ── Sıkıştırmasız zip (PKZIP "store", UTF-8 dosya adları) ──────────────────
let CRC_TABLE = null
function crc32(bytes) {
  if (!CRC_TABLE) {
    CRC_TABLE = new Uint32Array(256)
    for (let n = 0; n < 256; n++) {
      let c = n
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
      CRC_TABLE[n] = c >>> 0
    }
  }
  let crc = 0xffffffff
  for (let i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

// files: [{ name: 'LOGO/001.png', data: Uint8Array | string }]
export function buildZip(files, date = new Date()) {
  const enc = new TextEncoder()
  const dosTime = (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2)
  const dosDate = ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate()
  const parts = []
  const central = []
  let offset = 0
  for (const f of files) {
    const name = enc.encode(f.name)
    const data = typeof f.data === 'string' ? enc.encode(f.data) : f.data
    const crc = crc32(data)
    const local = new DataView(new ArrayBuffer(30))
    local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true); local.setUint16(6, 0x0800, true)
    local.setUint16(8, 0, true); local.setUint16(10, dosTime, true); local.setUint16(12, dosDate, true)
    local.setUint32(14, crc, true); local.setUint32(18, data.length, true); local.setUint32(22, data.length, true)
    local.setUint16(26, name.length, true); local.setUint16(28, 0, true)
    parts.push(new Uint8Array(local.buffer), name, data)
    const cd = new DataView(new ArrayBuffer(46))
    cd.setUint32(0, 0x02014b50, true); cd.setUint16(4, 20, true); cd.setUint16(6, 20, true); cd.setUint16(8, 0x0800, true)
    cd.setUint16(10, 0, true); cd.setUint16(12, dosTime, true); cd.setUint16(14, dosDate, true)
    cd.setUint32(16, crc, true); cd.setUint32(20, data.length, true); cd.setUint32(24, data.length, true)
    cd.setUint16(28, name.length, true); cd.setUint32(42, offset, true)
    central.push(new Uint8Array(cd.buffer), name)
    offset += 30 + name.length + data.length
  }
  const cdSize = central.reduce((s, p) => s + p.length, 0)
  const end = new DataView(new ArrayBuffer(22))
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true)
  end.setUint32(12, cdSize, true); end.setUint32(16, offset, true)
  return new Blob([...parts, ...central, new Uint8Array(end.buffer)], { type: 'application/zip' })
}

export const README_TXT = (logoDir, matchLabel) => [
  `${brandName()} - PCOB takim logo paketi (${matchLabel})`,
  '',
  '1) LOGO klasorundeki dosyalari gozlemci (PCOB) bilgisayarinda su klasore kopyalayin:',
  `   ${logoDir}`,
  '   Klasor farkliysa panelde "Logo klasoru" alanini degistirip paketi yeniden indirin;',
  '   INI icindeki yollar bu klasore gore yazilir.',
  '2) TeamLogoAndColor.ini dosyasini PCOB istemcisinin kendi kilavuzunda belirtilen yere koyun.',
  '   (Bu konum resmi belgede yazar; burada tahmin edilmez.)',
  '3) TeamNo = yayin motorundaki slot numarasi. Oda slotlariyla ayni olmalidir.',
  '4) Her logo 3 boyutta: 001.png (256 px), 001_128.png, 001_64.png. INI 256 px dosyayi gosterir.',
  '',
  'Not: Dosya bicimi bir topluluk aracindan alindi, resmi belge degildir.',
  'PCOB erisimi gelince resmi kilavuzla karsilastirin.',
].join('\r\n') + '\r\n'
