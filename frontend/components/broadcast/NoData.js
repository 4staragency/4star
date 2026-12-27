// Veri henüz gelmediyse (bağlantı kuruluyor / hatalı token) overlay SİYAH
// EKRAN vermez — PDF Faz 20 kuralı. Şeffaf kalır, sade bir durum etiketi gösterir.
export default function NoData({ label = 'Bağlanıyor...' }) {
  return (
    <div style={{ position: 'absolute', bottom: 16, left: 16, fontSize: 12, color: 'rgba(255,255,255,0.35)', fontFamily: 'var(--wos-font-body)' }}>
      {label}
    </div>
  )
}
