// 2026-12-27 — Site yönetimi yayın panelinden ayrıldı: ayrı uygulama Desktop/4WOS/site-panel (port 3300).
// Eski yer imleri boşa düşmesin diye bu adres yeni panele yönlendirir. Eski sayfa: site.js.bak-20261227-ayri
import { useEffect, useState } from 'react'
import PanelLayout from '../../components/layout/PanelLayout'
import usePanelGuard from '../../hooks/usePanelGuard'

export default function SiteMoved() {
  const user = usePanelGuard()
  const [href, setHref] = useState('')
  useEffect(() => { setHref(`${window.location.protocol}//${window.location.hostname}:3300`) }, [])
  if (!user) return null
  return (
    <PanelLayout user={user} title="Site paneli taşındı">
      <div className="card" style={{ padding: 24, display: 'grid', gap: 12, maxWidth: 620 }}>
        <p style={{ margin: 0 }}>Site başvuruları, takımlar, sponsorlar, haberler, galeri, bülten ve site içerikleri artık ayrı bir panelde yönetiliyor.</p>
        {href ? <a className="btn-primary" href={href} style={{ justifySelf: 'start' }}>Site panelini aç</a> : null}
        <p className="wos-muted" style={{ margin: 0 }}>Adres: {href || '…'}</p>
      </div>
    </PanelLayout>
  )
}
