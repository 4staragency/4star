const API_URL = (typeof window !== 'undefined' && window.__APP_API_URL) || process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5100'
const imgUrl = (src) => (src ? (src.startsWith('/') ? `${API_URL}${src}` : src) : '')

// Takım logosu yoksa initials + kalkan fallback (PDF Faz 10 kuralı: layout kırılmaz).
export default function TeamLogo({ logo, name, size = 28 }) {
  const initials = (name || '?').trim().slice(0, 2).toUpperCase()
  if (logo) {
    return (
      <img
        src={imgUrl(logo)}
        alt=""
        style={{ width: size, height: size, objectFit: 'cover', borderRadius: 3, flexShrink: 0 }}
        onError={(e) => { e.target.style.display = 'none'; if (e.target.nextSibling) e.target.nextSibling.style.display = 'flex' }}
      />
    )
  }
  return (
    <div
      style={{
        width: size, height: size, borderRadius: 3, flexShrink: 0, display: 'flex',
        alignItems: 'center', justifyContent: 'center', background: 'var(--wos-red-dark)',
        color: 'var(--wos-white)', fontSize: size * 0.4, fontWeight: 700, fontFamily: 'var(--wos-font-heading)',
      }}
    >
      {initials}
    </div>
  )
}
