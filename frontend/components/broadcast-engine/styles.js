// Aşama 4 — admin/broadcast-engine/[tournamentId].js bölünürken çıkarılan
// paylaşılan stil sabitleri. Tüm broadcast-engine alt bileşenleri bunu kullanır.
export const btnSm = { fontSize: 12, padding: '6px 12px' }
export const label = { fontSize: 12, color: '#9999BB', display: 'block', marginBottom: 4 }
export const section = { padding: 20, marginBottom: 16 }
export const h2 = { fontSize: 15, fontWeight: 700, color: '#E2E2F0', marginBottom: 14 }

export const API_URL = (typeof window !== 'undefined' && window.__APP_API_URL) || process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5100'
export const resolveImg = (src) => (src ? (src.startsWith('http') ? src : `${API_URL}${src}`) : null)
