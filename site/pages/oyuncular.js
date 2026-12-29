import { useState } from 'react'
import Layout from '../components/Layout'
import { PageHead, PlayerCard, Empty } from '../components/ui'
import { serverGet, contentFor } from '../lib/api'
import { ROLE_LABELS } from '../lib/labels'

export default function Players({ players, content }) {
  const [q, setQ] = useState('')
  const [role, setRole] = useState('')
  const needle = q.trim().toLocaleLowerCase('tr')
  const shown = (players || []).filter((p) => (!role || p.role === role)
    && (!needle || p.nickname.toLocaleLowerCase('tr').includes(needle) || p.team.name.toLocaleLowerCase('tr').includes(needle)))
  return (
    <Layout pageKey="oyuncular" title="Oyuncular" description="4STAR takımlarının oyuncuları." content={content}>
      <PageHead pageKey="oyuncular" content={content} kicker="Yıldızlar" title="Oyuncular" lead="Onaylı takımların oyuncuları. Oyuncu adına ya da takımına göre arayabilirsin." />
      <section className="section-tight light">
        <div className="wrap">
          <div className="sec-row">
            <input className="input" style={{ maxWidth: 380 }} placeholder="Oyuncu ya da takım ara" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Oyuncu ara" />
            <div className="chips" role="group" aria-label="Role göre süz">
              <button type="button" className={`chip${!role ? ' on' : ''}`} onClick={() => setRole('')}>Tümü</button>
              {Object.entries(ROLE_LABELS).map(([k, v]) => <button type="button" key={k} className={`chip${role === k ? ' on' : ''}`} onClick={() => setRole(k)}>{v}</button>)}
            </div>
          </div>
          {shown.length
            ? <div className="grid grid-3">{shown.map((p) => <PlayerCard key={p.id} player={p} team={p.team} />)}</div>
            : <Empty>{needle || role ? 'Aramana uyan oyuncu bulunamadı.' : 'Henüz onaylı oyuncu yok.'}</Empty>}
        </div>
      </section>
    </Layout>
  )
}

export async function getServerSideProps({ res }) {
  const [p, c] = await Promise.all([serverGet('/players'), contentFor(res)])
  return { props: { players: p.data?.players || [], content: c.data?.content || null } }
}
