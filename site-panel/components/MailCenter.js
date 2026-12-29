// 2026-12-29 — İletişim mesajları ve e-posta kayıtları (site paneli).
import { useCallback, useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import api from '../lib/api'
import { Empty, errMsg, fmtDate } from './ui'

// ── İletişim mesajları ───────────────────────────────────────────────────
export function ContactTab({ onChange }) {
  const [status, setStatus] = useState('')
  const [list, setList] = useState(null)
  const [open, setOpen] = useState(null)
  const load = useCallback(() => {
    api.get('/site-admin/contact', { params: { status: status || undefined } }).then((r) => setList(r.data.messages)).catch((e) => { toast.error(errMsg(e)); setList([]) })
  }, [status])
  useEffect(() => { setList(null); load() }, [load])
  const mark = async (m, s) => {
    try { await api.patch(`/site-admin/contact/${m.id}`, { status: s }); setList((l) => l.map((x) => (x.id === m.id ? { ...x, status: s } : x))); onChange?.() } catch (e) { toast.error(errMsg(e)) }
  }
  const toggle = (m) => {
    setOpen(open === m.id ? null : m.id)
    if (m.status === 'NEW') mark(m, 'READ')
  }
  const remove = async (m) => {
    if (!window.confirm(`${m.name} adlı kişinin mesajı kalıcı olarak silinsin mi?`)) return
    try { await api.delete(`/site-admin/contact/${m.id}`); toast.success('Silindi'); load(); onChange?.() } catch (e) { toast.error(errMsg(e)) }
  }
  const reply = (m) => `mailto:${m.email}?subject=${encodeURIComponent(`Ynt: ${m.subject}`)}`
  return (
    <div className="card sp-card">
      <div className="sp-pills">
        {[['', 'Tümü'], ['NEW', 'Okunmamış'], ['READ', 'Okunmuş']].map(([k, l]) => <button key={k || 'all'} className={status === k ? 'on' : ''} onClick={() => setStatus(k)}>{l}</button>)}
      </div>
      {!list ? <p className="wos-muted">Yükleniyor…</p> : !list.length ? <Empty>Mesaj yok.</Empty> : (
        <div style={{ display: 'grid', gap: 10 }}>
          {list.map((m) => (
            <div key={m.id} className="sp-item" style={m.status === 'NEW' ? { borderColor: 'var(--brand)' } : undefined}>
              <button type="button" onClick={() => toggle(m)} style={{ all: 'unset', cursor: 'pointer', display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', width: '100%' }}>
                {m.status === 'NEW' ? <span className="badge badge-upcoming">Yeni</span> : null}
                <span style={{ fontWeight: 700, flex: 1, minWidth: 160, overflowWrap: 'anywhere' }}>{m.subject}</span>
                <span className="wos-muted" style={{ overflowWrap: 'anywhere' }}>{m.name}</span>
                <span className="wos-muted">{fmtDate(m.createdAt, true)}</span>
              </button>
              {open === m.id ? (
                <>
                  <div className="sp-contact"><b>{m.name}</b><a href={`mailto:${m.email}`}>{m.email}</a></div>
                  <div style={{ fontSize: 14, whiteSpace: 'pre-line', overflowWrap: 'anywhere', borderLeft: '2px solid var(--brand)', paddingLeft: 10 }}>{m.message}</div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <a className="btn-primary" href={reply(m)}>Yanıtla</a>
                    <button className="btn-secondary" onClick={() => mark(m, m.status === 'NEW' ? 'READ' : 'NEW')}>{m.status === 'NEW' ? 'Okundu yap' : 'Okunmadı yap'}</button>
                    <button className="btn-danger" style={{ marginLeft: 'auto' }} onClick={() => remove(m)}>Sil</button>
                  </div>
                </>
              ) : null}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// ── E-posta kayıtları ve deneme ──────────────────────────────────────────
export function MailTab() {
  const [status, setStatus] = useState('')
  const [kind, setKind] = useState('')
  const [data, setData] = useState(null)
  const [to, setTo] = useState('')
  const [busy, setBusy] = useState(false)
  const load = useCallback(() => {
    api.get('/site-admin/mail-log', { params: { status: status || undefined, kind: kind || undefined } }).then((r) => setData(r.data)).catch((e) => { toast.error(errMsg(e)); setData({ logs: [], stats: {}, kinds: {} }) })
  }, [status, kind])
  useEffect(() => { load() }, [load])
  const test = async (e) => {
    e.preventDefault()
    setBusy(true)
    try { const r = await api.post('/site-admin/mail-test', { to: to.trim() || undefined }); toast.success(`Deneme e-postası gönderildi: ${r.data.to}`); load() } catch (err) { toast.error(errMsg(err)); load() }
    setBusy(false)
  }
  const s = data?.stats || {}
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div className="card sp-card">
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12 }}>
          <Stat label="Servis" value={data ? (data.configured ? 'Çalışıyor' : 'Kurulu değil') : '…'} tone={data && !data.configured ? 'bad' : 'good'} />
          <Stat label="Son 24 saat" value={s.day ?? '…'} />
          <Stat label="Başarısız (24 saat)" value={s.dayFailed ?? '…'} tone={s.dayFailed ? 'bad' : undefined} />
          <Stat label="Son 7 gün" value={s.week ?? '…'} />
        </div>
        {s.limit && s.day >= s.limit * 0.8 ? <p role="alert" style={{ color: '#F87171', fontSize: 13, marginTop: 12 }}>Günlük gönderim sınırına yaklaşıldı ({s.day}/{s.limit}).</p> : null}
      </div>

      <form className="card sp-card" onSubmit={test}>
        <h3 style={{ fontSize: 15, marginBottom: 4 }}>Deneme e-postası</h3>
        <p className="wos-muted" style={{ fontSize: 13, marginBottom: 12 }}>E-posta sisteminin çalıştığını kontrol eder. Adres boş bırakılırsa kendi hesabınızın e-postasına gider.</p>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <input className="input" type="email" style={{ flex: 1, minWidth: 220 }} placeholder="ornek@alanadi.com" value={to} onChange={(e) => setTo(e.target.value)} maxLength={160} />
          <button className="btn-primary" type="submit" disabled={busy}>{busy ? 'Gönderiliyor…' : 'Deneme gönder'}</button>
        </div>
      </form>

      <div className="card sp-card">
        <div className="sp-pills">
          {[['', 'Tümü'], ['SENT', 'Gönderildi'], ['FAILED', 'Başarısız']].map(([k, l]) => <button key={k || 'all'} className={status === k ? 'on' : ''} onClick={() => setStatus(k)}>{l}</button>)}
        </div>
        <div style={{ marginBottom: 12 }}>
          <select className="input" value={kind} onChange={(e) => setKind(e.target.value)} style={{ maxWidth: 320 }} aria-label="E-posta türü">
            <option value="">Bütün türler</option>
            {Object.entries(data?.kinds || {}).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </div>
        {!data ? <p className="wos-muted">Yükleniyor…</p> : !data.logs.length ? <Empty>Kayıt yok.</Empty> : (
          <div style={{ display: 'grid', gap: 8 }}>
            {data.logs.map((l) => (
              <div key={l.id} className="sp-item" style={{ gap: 4 }}>
                <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                  <span className={`badge ${l.status === 'SENT' ? 'badge-open' : 'badge-rejected'}`}>{l.status === 'SENT' ? 'Gönderildi' : 'Başarısız'}</span>
                  <span style={{ fontWeight: 700, flex: 1, minWidth: 140 }}>{l.kindLabel}</span>
                  <span className="wos-muted">{fmtDate(l.createdAt, true)}</span>
                </div>
                <div className="wos-muted" style={{ fontSize: 13, overflowWrap: 'anywhere' }}>{l.to} · {l.subject}</div>
                {l.error ? <div style={{ fontSize: 12, color: '#F87171', overflowWrap: 'anywhere' }}>{l.error}</div> : null}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

function Stat({ label, value, tone }) {
  return (
    <div style={{ border: '1px solid var(--line, rgba(255,255,255,.08))', borderRadius: 12, padding: '12px 14px' }}>
      <div className="wos-muted" style={{ fontSize: 12, marginBottom: 4 }}>{label}</div>
      <div style={{ fontSize: 20, fontWeight: 800, color: tone === 'bad' ? '#F87171' : tone === 'good' ? '#4ADE80' : undefined }}>{value}</div>
    </div>
  )
}
