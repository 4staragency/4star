import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Radio, Trophy, Shield, Users } from 'lucide-react'
import PanelLayout from '../../components/layout/PanelLayout'
import usePanelGuard from '../../hooks/usePanelGuard'
import api, { isManager, PANEL_ROLES } from '../../lib/api'
import { StatusBadge, fmtDate, Empty } from '../../components/panel/ui'
import { BRAND } from '../../lib/brand'

// Karşılama bandı: logonun dili (kırık zemin, kırmızı ışık), sağda büyük logo
function Hero({ user, ongoing }) {
  return (
    <div className="card wos-hero" style={{ marginBottom: 18 }}>
      <div style={{ position: 'relative', zIndex: 2, maxWidth: 'calc(100% - 170px)' }}>
        <p className="wos-hero-live">{ongoing > 0 ? <><i /> {ongoing} turnuva canlı</> : 'Yayın merkezi'}</p>
        <p className="wos-title" style={{ fontSize: 30, color: '#fff', letterSpacing: '0.02em', lineHeight: 1.1, marginTop: 6 }}>Hoş geldiniz, <span style={{ color: 'var(--brand-light)' }}>{user.username}</span></p>
        <p className="wos-muted" style={{ marginTop: 6 }}>Turnuvaları yönetin, yayın masasını açın, OBS ekranlarını canlıya alın.</p>
      </div>
      {BRAND.logo && <img className="wos-hero-logo" src="/brand/logo-512.png" alt="" />}
    </div>
  )
}

function Stat({ icon: Icon, label, value, href }) {
  const body = (
    <div className="card" style={{ padding: 18, display: 'flex', alignItems: 'center', gap: 14 }}>
      <span style={{ width: 42, height: 42, display: 'grid', placeItems: 'center', background: 'linear-gradient(135deg, color-mix(in srgb, var(--brand) 35%, transparent), color-mix(in srgb, var(--brand-dark) 20%, transparent))', border: '1px solid color-mix(in srgb, var(--brand) 45%, transparent)', color: '#fff', clipPath: 'polygon(8px 0,100% 0,100% calc(100% - 8px),calc(100% - 8px) 100%,0 100%,0 8px)' }}><Icon size={19} /></span>
      <div>
        <p className="wos-title" style={{ fontSize: 28, color: '#fff', lineHeight: 1 }}>{value ?? '—'}</p>
        <p className="wos-muted" style={{ fontSize: 12.5 }}>{label}</p>
      </div>
    </div>
  )
  return href ? <Link href={href} style={{ textDecoration: 'none' }}>{body}</Link> : body
}

export default function PanelHome() {
  const user = usePanelGuard()
  const [tournaments, setTournaments] = useState(null)
  const [teamCount, setTeamCount] = useState(null)
  const [userCount, setUserCount] = useState(null)

  useEffect(() => {
    if (!user) return
    api.get('/manage/tournaments').then((r) => setTournaments(r.data.tournaments || [])).catch(() => setTournaments([]))
    api.get('/manage/teams').then((r) => setTeamCount((r.data.teams || []).length)).catch(() => {})
    if (isManager(user)) api.get('/manage/users').then((r) => setUserCount((r.data.users || []).filter((u) => !u.isBanned).length)).catch(() => {})
  }, [user])

  if (!user) return null
  const active = (tournaments || []).filter((t) => t.status === 'ONGOING' || t.status === 'UPCOMING')
  const canOpenEngine = PANEL_ROLES.includes(user.role)

  return (
    <PanelLayout user={user}>
      <Hero user={user} ongoing={tournaments ? tournaments.filter((t) => t.status === 'ONGOING').length : 0} />
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12, marginBottom: 24 }}>
        <Stat icon={Radio} label="Devam eden turnuva" value={tournaments ? tournaments.filter((t) => t.status === 'ONGOING').length : null} href="/panel/turnuvalar" />
        <Stat icon={Trophy} label="Toplam turnuva" value={tournaments?.length} href="/panel/turnuvalar" />
        <Stat icon={Shield} label="Kayıtlı takım" value={teamCount} href="/panel/takimlar" />
        {isManager(user) && <Stat icon={Users} label="Aktif ekip hesabı" value={userCount} href="/panel/kullanicilar" />}
      </div>

      <h2 className="wos-section-title" style={{ marginBottom: 12 }}>Yayına hazır turnuvalar</h2>
      {tournaments === null ? <p className="wos-muted">Yükleniyor…</p> : active.length === 0 ? (
        <Empty>Devam eden ya da yaklaşan turnuva yok. <Link href="/panel/turnuvalar" style={{ color: '#F2F3F6' }}>Turnuva oluşturun</Link>.</Empty>
      ) : (
        <div style={{ display: 'grid', gap: 10 }}>
          {active.map((t) => (
            <div key={t.id} className="card" style={{ padding: 16, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
              <div style={{ minWidth: 0 }}>
                <p style={{ fontSize: 15, fontWeight: 700, color: '#F2F3F6' }}>{t.name}</p>
                <p className="wos-muted" style={{ fontSize: 12.5, marginTop: 3, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <StatusBadge status={t.status} /> {t.game?.name} · {fmtDate(t.startDate, true)} · {t._count?.broadcastMatches || 0} maç
                </p>
              </div>
              {canOpenEngine && <Link href={`/panel/yayin/${t.id}`} className="btn-primary" style={{ textDecoration: 'none' }}>Yayın panelini aç</Link>}
            </div>
          ))}
        </div>
      )}
    </PanelLayout>
  )
}
