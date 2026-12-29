import { useEffect, useState } from 'react'
import { X, ChevronLeft, ChevronRight, Play } from 'lucide-react'
import Layout from '../components/Layout'
import { PageHead, Empty } from '../components/ui'
import { serverGet, contentFor } from '../lib/api'

export default function Gallery({ items, content }) {
  const [filter, setFilter] = useState('')
  const [open, setOpen] = useState(-1)
  const tours = [...new Map(items.filter((i) => i.tournament).map((i) => [i.tournament.id, i.tournament])).values()]
  const list = filter ? items.filter((i) => i.tournament?.id === filter) : items
  const cur = open >= 0 ? list[open] : null
  useEffect(() => {
    if (open < 0) return undefined
    const on = (e) => {
      if (e.key === 'Escape') setOpen(-1)
      if (e.key === 'ArrowRight') setOpen((n) => (n + 1) % list.length)
      if (e.key === 'ArrowLeft') setOpen((n) => (n - 1 + list.length) % list.length)
    }
    window.addEventListener('keydown', on)
    document.body.style.overflow = 'hidden'
    return () => { window.removeEventListener('keydown', on); document.body.style.overflow = '' }
  }, [open, list.length])

  return (
    <Layout pageKey="galeri" title="Galeri" description="4STAR turnuvalarından fotoğraflar ve kısa videolar." content={content}>
      <PageHead pageKey="galeri" content={content} kicker="Sahneden" title="Galeri" lead="Turnuvalardan, yayınlardan ve finallerden kareler." />
      <section className="section-tight">
        <div className="wrap">
          {tours.length > 1 ? (
            <div className="chips" style={{ marginBottom: 22 }}>
              <button type="button" className={`chip${!filter ? ' on' : ''}`} onClick={() => setFilter('')}>Tümü</button>
              {tours.map((t) => <button type="button" key={t.id} className={`chip${filter === t.id ? ' on' : ''}`} onClick={() => setFilter(t.id)}>{t.name}</button>)}
            </div>
          ) : null}
          {list.length ? (
            <div className="gallery-grid">
              {list.map((it, i) => (
                <button type="button" key={it.id} className="gallery-item reveal" onClick={() => setOpen(i)} aria-label={it.caption || 'Büyüt'}>
                  {it.kind === 'VIDEO' ? <><video src={`${it.url}#t=0.5`} muted preload="metadata" playsInline /><span className="gallery-play"><Play size={26} fill="currentColor" /></span></> : <img src={it.url} alt={it.caption || ''} loading="lazy" />}
                  {it.caption ? <span className="gallery-cap">{it.caption}</span> : null}
                </button>
              ))}
            </div>
          ) : <Empty>Galeri yakında dolacak.</Empty>}
        </div>
      </section>
      {cur ? (
        <div className="lightbox" role="dialog" aria-modal="true" onClick={() => setOpen(-1)}>
          <button type="button" className="lb-btn lb-close" onClick={() => setOpen(-1)} aria-label="Kapat"><X size={26} /></button>
          {list.length > 1 ? <button type="button" className="lb-btn lb-prev" onClick={(e) => { e.stopPropagation(); setOpen((n) => (n - 1 + list.length) % list.length) }} aria-label="Önceki"><ChevronLeft size={30} /></button> : null}
          <figure onClick={(e) => e.stopPropagation()}>
            {cur.kind === 'VIDEO' ? <video src={cur.url} controls autoPlay playsInline /> : <img src={cur.url} alt={cur.caption || ''} />}
            {cur.caption || cur.tournament ? <figcaption>{cur.caption}{cur.tournament ? <span className="dim"> · {cur.tournament.name}</span> : null}</figcaption> : null}
          </figure>
          {list.length > 1 ? <button type="button" className="lb-btn lb-next" onClick={(e) => { e.stopPropagation(); setOpen((n) => (n + 1) % list.length) }} aria-label="Sonraki"><ChevronRight size={30} /></button> : null}
        </div>
      ) : null}
    </Layout>
  )
}

export async function getServerSideProps({ res }) {
  const [g, c] = await Promise.all([serverGet('/gallery'), contentFor(res)])
  return { props: { items: g.data?.items || [], content: c.data?.content || null } }
}
