import Link from 'next/link'
import { fmtDate } from '../lib/labels'

export default function NewsCard({ n }) {
  return (
    <Link href={`/haberler/${n.slug}`} className="card card-hover news-card reveal">
      <div className="news-cover">{n.coverUrl ? <img src={n.coverUrl} alt="" loading="lazy" /> : <img className="ph" src="/brand/logo-192.png" alt="" />}</div>
      <div className="body">
        <span className="dim news-date">{fmtDate(n.publishedAt)}</span>
        <h3>{n.title}</h3>
        {n.summary ? <p className="muted">{n.summary}</p> : null}
      </div>
    </Link>
  )
}

// Panelde yazılan sade metin: boş satır paragraf, "## " ara başlık, "- " madde. HTML işlenmez.
export function NewsBody({ text }) {
  const blocks = String(text || '').split(/\n{2,}/).map((b) => b.trim()).filter(Boolean)
  return (
    <div className="prose news-body">
      {blocks.map((b, i) => {
        if (b.startsWith('## ')) return <h2 key={i}>{b.slice(3)}</h2>
        const lines = b.split('\n')
        if (lines.every((l) => /^[-•]\s/.test(l))) return <ul key={i}>{lines.map((l, j) => <li key={j}>{l.replace(/^[-•]\s/, '')}</li>)}</ul>
        return <p key={i} style={{ whiteSpace: 'pre-line' }}>{b}</p>
      })}
    </div>
  )
}
