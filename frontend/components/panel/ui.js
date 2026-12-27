import { useEffect, useRef, useState } from 'react'
import toast from 'react-hot-toast'
import api from '../../lib/api'

export const STATUS_LABELS = { UPCOMING: 'Yaklaşan', ONGOING: 'Devam ediyor', COMPLETED: 'Tamamlandı', CANCELLED: 'İptal edildi' }
const STATUS_CLASS = { UPCOMING: 'badge-upcoming', ONGOING: 'badge-ongoing', COMPLETED: 'badge-closed', CANCELLED: 'badge-rejected' }

export function StatusBadge({ status }) {
  return <span className={`badge ${STATUS_CLASS[status] || 'badge-closed'}`}>{STATUS_LABELS[status] || status}</span>
}

export const errMsg = (e, fallback = 'İşlem yapılamadı') => e?.response?.data?.message || fallback

export function Modal({ title, onClose, children, footer, width = 520 }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div role="dialog" aria-modal="true" aria-label={title} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}
      style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.6)', zIndex: 100, display: 'grid', placeItems: 'center', padding: 16 }}>
      <div className="card" style={{ width: '100%', maxWidth: width, maxHeight: '90vh', overflowY: 'auto', padding: 22 }}>
        <h2 style={{ fontSize: 17, fontWeight: 700, color: '#F2F3F6', marginBottom: 16 }}>{title}</h2>
        {children}
        {footer && <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 20 }}>{footer}</div>}
      </div>
    </div>
  )
}

export function Field({ label, hint, children, style }) {
  return (
    <div style={{ marginBottom: 14, ...style }}>
      <label className="wos-label">{label}</label>
      {children}
      {hint && <p style={{ fontSize: 11.5, color: '#7C8394', marginTop: 5 }}>{hint}</p>}
    </div>
  )
}

// Görsel yükleme (PNG/JPG/WEBP, 5 MB). Sunucu /uploads/images/... adresi döndürür.
export function ImageUpload({ value, onChange, label = 'Görsel', square = false }) {
  const ref = useRef(null)
  const [busy, setBusy] = useState(false)
  const pick = async (file) => {
    if (!file) return
    if (file.size > 5 * 1024 * 1024) return toast.error('Dosya 5 MB’tan büyük olamaz')
    const fd = new FormData()
    fd.append('image', file)
    setBusy(true)
    try {
      const r = await api.post('/manage/upload', fd)
      onChange(r.data.url)
    } catch (e) { toast.error(errMsg(e, 'Yüklenemedi')) }
    setBusy(false)
    if (ref.current) ref.current.value = ''
  }
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
      <div style={{ width: square ? 64 : 120, height: 64, borderRadius: 8, background: '#1E1D1C', border: '1px solid #333231', overflow: 'hidden', display: 'grid', placeItems: 'center', flexShrink: 0 }}>
        {value ? <img src={value} alt={label} style={{ width: '100%', height: '100%', objectFit: square ? 'contain' : 'cover' }} /> : <span style={{ fontSize: 11, color: '#6B7280' }}>Yok</span>}
      </div>
      <input ref={ref} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => pick(e.target.files?.[0])} />
      <button type="button" className="btn-secondary" disabled={busy} onClick={() => ref.current?.click()}>{busy ? 'Yükleniyor…' : value ? 'Değiştir' : 'Yükle'}</button>
      {value && <button type="button" className="btn-secondary" onClick={() => onChange(null)}>Kaldır</button>}
    </div>
  )
}

export function Empty({ children }) {
  return <div className="card" style={{ padding: 40, textAlign: 'center', color: '#8A91A0', fontSize: 14 }}>{children}</div>
}

export const fmtDate = (d, withTime = false) => {
  if (!d) return '—'
  const dt = new Date(d)
  return withTime ? dt.toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: 'short' }) : dt.toLocaleDateString('tr-TR', { dateStyle: 'medium' })
}

// <input type="datetime-local"> için yerel saat biçimi
export const toLocalInput = (d) => {
  if (!d) return ''
  const dt = new Date(d)
  const p = (n) => String(n).padStart(2, '0')
  return `${dt.getFullYear()}-${p(dt.getMonth() + 1)}-${p(dt.getDate())}T${p(dt.getHours())}:${p(dt.getMinutes())}`
}
