import Link from 'next/link'
import { CalendarPlus, MapPin, Radio } from 'lucide-react'
import Layout from '../components/Layout'
import { PageHead, Empty } from '../components/ui'
import { serverGet, contentFor } from '../lib/api'

const TZ = 'Europe/Istanbul'
const dayKey = (d) => new Date(d).toLocaleDateString('tr-TR', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' })
const hour = (d) => new Date(d).toLocaleTimeString('tr-TR', { timeZone: TZ, hour: '2-digit', minute: '2-digit' })
const gcal = (m) => {
  const f = (d) => new Date(d).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
  const s = new Date(m.scheduledAt)
  const q = new URLSearchParams({ action: 'TEMPLATE', text: `${m.tournament.name} · ${m.matchNo}. maç`, dates: `${f(s)}/${f(new Date(s.getTime() + 45 * 60e3))}`, details: '4STAR canlı sonuçlar ve yayın' })
  return `https://calendar.google.com/calendar/render?${q.toString()}`
}

export default function Calendar({ matches, content }) {
  const days = []
  for (const m of matches) {
    const k = dayKey(m.scheduledAt)
    if (!days.length || days[days.length - 1].k !== k) days.push({ k, list: [] })
    days[days.length - 1].list.push(m)
  }
  return (
    <Layout pageKey="takvim" title="Maç takvimi" description="4STAR yaklaşan maçlar ve canlı yayın saatleri. Maçları takviminize ekleyin." content={content}>
      <PageHead pageKey="takvim" content={content} kicker="Program" title="Maç takvimi" lead="Yaklaşan maçlar Türkiye saatiyle. Bir maçı takviminize ekleyin, başlamadan 15 dakika önce hatırlatılsın." />
      <section className="section-tight">
        <div className="wrap narrow">
          {days.length ? days.map((d) => (
            <div key={d.k} className="cal-day reveal">
              <h3 className="cal-day-title">{d.k}</h3>
              <div className="cal-list">
                {d.list.map((m) => (
                  <div key={m.id} className={`card cal-row${m.live ? ' live' : ''}`}>
                    <div className="cal-time">{m.live ? <span className="badge badge-live"><Radio size={13} /> Canlı</span> : hour(m.scheduledAt)}</div>
                    <div className="cal-main">
                      <Link href={`/turnuvalar/${m.tournament.id}`}><b>{m.tournament.name}</b></Link>
                      <span className="muted">{[m.stageName, m.dayLabel, `${m.matchNo}. maç`].filter(Boolean).join(' · ')}{m.mapName ? <> · <MapPin size={13} style={{ verticalAlign: '-2px' }} /> {m.mapName}</> : null}</span>
                    </div>
                    <div className="cal-actions">
                      {m.live ? <Link className="btn btn-gold btn-sm" href={`/turnuvalar/${m.tournament.id}`}>İzle</Link> : (
                        <>
                          <a className="btn btn-ghost btn-sm" href={`/api/site/calendar/${m.id}.ics`} title="Telefon ya da bilgisayar takvimine ekle"><CalendarPlus size={15} /> Takvime ekle</a>
                          <a className="btn btn-ghost btn-sm" href={gcal(m)} target="_blank" rel="noopener noreferrer">Google</a>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )) : <Empty>Şu an planlanmış maç yok. Yeni maçlar açıklanınca burada görünür.</Empty>}
        </div>
      </section>
    </Layout>
  )
}

export async function getServerSideProps({ res }) {
  const [m, c] = await Promise.all([serverGet('/calendar'), contentFor(res)])
  return { props: { matches: m.data?.matches || [], content: c.data?.content || null } }
}
