import { useEffect, useState } from 'react'
import { Link2, Check, Share2 } from 'lucide-react'

// Paylaşım: telefonda sistemin paylaş penceresi, yanında WhatsApp, X ve bağlantıyı kopyala
export default function ShareBar({ title, text }) {
  const [url, setUrl] = useState('')
  const [copied, setCopied] = useState(false)
  const [canNative, setCanNative] = useState(false)
  useEffect(() => { setUrl(window.location.href.split('#')[0]); setCanNative(!!navigator.share) }, [])
  if (!url) return null
  const msg = `${title}${text ? ` · ${text}` : ''}`
  const copy = async () => { try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 1800) } catch { /* izin yok */ } }
  return (
    <div className="share-bar">
      <span className="dim">Paylaş</span>
      {canNative ? <button type="button" className="btn btn-ghost btn-sm" onClick={() => navigator.share({ title, text: msg, url }).catch(() => {})}><Share2 size={15} /> Paylaş</button> : null}
      <a className="btn btn-ghost btn-sm" href={`https://wa.me/?text=${encodeURIComponent(`${msg} ${url}`)}`} target="_blank" rel="noopener noreferrer">WhatsApp</a>
      <a className="btn btn-ghost btn-sm" href={`https://x.com/intent/post?text=${encodeURIComponent(msg)}&url=${encodeURIComponent(url)}`} target="_blank" rel="noopener noreferrer">X</a>
      <button type="button" className="btn btn-ghost btn-sm" onClick={copy}>{copied ? <><Check size={15} /> Kopyalandı</> : <><Link2 size={15} /> Bağlantıyı kopyala</>}</button>
    </div>
  )
}
