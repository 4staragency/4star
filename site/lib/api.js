// Sunucu tarafı (getServerSideProps) 4WOS sunucusuna doğrudan, tarayıcı sitenin kendi /api yoluna gider.
const INTERNAL = process.env.WOS_API_URL || 'http://127.0.0.1:5100'

export async function serverGet(path) {
  try {
    const r = await fetch(`${INTERNAL}/api/site${path}`, { headers: { accept: 'application/json' } })
    const d = await r.json().catch(() => ({}))
    return { ok: r.ok, status: r.status, data: d }
  } catch {
    return { ok: false, status: 503, data: { message: 'Sunucuya ulaşılamadı' } }
  }
}

// 2026-12-29 — sayfa içeriği + bakım modunda arama motorlarına 503 "geçici olarak kapalı" (Retry-After)
export async function contentFor(res) {
  const r = await serverGet('/content')
  maintStatus(res, r.data?.content)
  return r
}
export function maintStatus(res, content) {
  if (res && content?.maintenanceMode) { res.statusCode = 503; res.setHeader('Retry-After', '3600') }
}

export async function clientGet(path) {
  const r = await fetch(`/api/site${path}`, { headers: { accept: 'application/json' } })
  const d = await r.json().catch(() => ({}))
  if (!r.ok) throw Object.assign(new Error(d.message || 'Bir sorun oluştu'), { data: d, status: r.status })
  return d
}

export const clientPost = (path, body) => clientSend('POST', path, body)
export const clientPatch = (path, body) => clientSend('PATCH', path, body)

export async function clientSend(method, path, body) {
  let r
  try {
    r = await fetch(`/api/site${path}`, { method, credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) })
  } catch {
    throw Object.assign(new Error('Bağlantı kurulamadı. İnternetinizi kontrol edip tekrar deneyin.'), { data: {} })
  }
  const d = await r.json().catch(() => ({}))
  if (!r.ok) throw Object.assign(new Error(d.message || 'Gönderilemedi, tekrar deneyin'), { data: d, status: r.status })
  return d
}

export async function uploadImage(file) {
  if (!file) throw new Error('Dosya seçilmedi')
  if (!/^image\/(png|jpe?g|webp)$/.test(file.type)) throw new Error('Yalnız PNG, JPG ya da WEBP yükleyin')
  if (file.size > 3 * 1024 * 1024) throw new Error('Görsel en fazla 3 MB olabilir')
  const fd = new FormData()
  fd.append('image', file)
  let r
  try { r = await fetch('/api/site/upload', { method: 'POST', body: fd }) } catch { throw new Error('Yüklenemedi, bağlantınızı kontrol edin') }
  const d = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(d.message || 'Yüklenemedi')
  return d.url
}
