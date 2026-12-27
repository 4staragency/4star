import Link from 'next/link'
import { Radio } from 'lucide-react'
import { TOURNAMENT_STATUS, fmtDate } from '../lib/labels'

export default function TournamentCard({ t }) {
  return (
    <Link href={`/turnuvalar/${t.id}`} className="card card-hover tour-card reveal">
      <div className="banner">
        {t.banner ? <img src={t.banner} alt="" loading="lazy" /> : <div className="ph"><img src="/brand/logo-192.png" alt="" /></div>}
      </div>
      <div className="body">
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {t.status === 'ONGOING'
            ? <span className="badge badge-live">Devam ediyor</span>
            : <span className={`badge${t.status === 'UPCOMING' ? ' badge-navy' : ''}`}>{TOURNAMENT_STATUS[t.status] || t.status}</span>}
          {t.mode ? <span className="badge badge-navy">{t.mode}</span> : null}
        </div>
        <h3>{t.name}</h3>
        <div className="row"><span>{fmtDate(t.startDate)}</span>{t.prizePool ? <span className="gold-text" style={{ fontWeight: 700 }}>{t.prizePool}</span> : null}</div>
        {t.status === 'ONGOING' ? <div className="row"><span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}><Radio size={14} /> Sonuçlar canlı güncelleniyor</span></div> : null}
      </div>
    </Link>
  )
}
