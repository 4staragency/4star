// 4STAR site paneli — genel bakış, işlem kayıtları, her yerden arama, dışa aktarma (2026-12-27)
import { useCallback, useEffect, useRef, useState } from 'react'
import toast from 'react-hot-toast'
import { AlertTriangle, ArrowRight, CheckCircle2, Download, FileText, Handshake, Images, Mail, Newspaper, Power, Search, Shield, Star, Trophy, Users, UserPlus } from 'lucide-react'
import api from '../lib/api'
import { Empty, errMsg, fmtDate } from './ui'

const TEAM_STATUS = { PENDING: 'Bekliyor', APPROVED: 'Yayında', REJECTED: 'Reddedildi', HIDDEN: 'Gizli' }
const APP_STATUS = { NEW: 'Yeni', IN_REVIEW: 'İnceleniyor', ACCEPTED: 'Kabul edildi', REJECTED: 'Reddedildi' }
const STATUS_BADGE = { PENDING: 'badge-upcoming', NEW: 'badge-upcoming', IN_REVIEW: 'badge-ongoing', APPROVED: 'badge-open', ACCEPTED: 'badge-open', REJECTED: 'badge-rejected', HIDDEN: 'badge-closed' }
const statusLabel = (s) => TEAM_STATUS[s] || APP_STATUS[s] || s

// Kayıt adlarını okunur yap
const ACTION_LABELS = {
  SITE_TEAM_CREATE: 'Takım eklendi', SITE_TEAM_UPDATE: 'Takım güncellendi', SITE_TEAM_DELETE: 'Takım silindi', SITE_TEAM_BULK_STATUS: 'Toplu takım işlemi', SITE_TEAM_BULK_DELETE: 'Toplu takım silme',
  SITE_TEAM_NOTIFY: 'Takıma e-posta', SITE_TEAM_TRANSFER: 'Yayın motoruna aktarım', SITE_APPLICATION_UPDATE: 'Başvuru güncellendi', SITE_APPLICATION_DELETE: 'Başvuru silindi',
  SITE_APPLICATION_BULK_STATUS: 'Toplu başvuru işlemi', SITE_APPLICATION_BULK_DELETE: 'Toplu başvuru silme', SITE_MEMBER_SUSPEND: 'Üye askıya alındı', SITE_MEMBER_ACTIVATE: 'Üye yeniden açıldı',
  SITE_MEMBER_DELETE: 'Üye silindi', SITE_MEMBER_LOGOUT_ALL: 'Üye oturumları kapatıldı', SITE_CONTENT_UPDATE: 'Site içerikleri', SITE_EXPORT: 'Dışa aktarma',
  SITE_NEWS_CREATE: 'Haber eklendi', SITE_NEWS_UPDATE: 'Haber güncellendi', SITE_NEWS_DELETE: 'Haber silindi', SITE_GALLERY_CREATE: 'Galeriye eklendi', SITE_GALLERY_UPDATE: 'Galeri güncellendi', SITE_GALLERY_DELETE: 'Galeriden silindi',
  SITE_NEWSLETTER_SEND: 'Bülten gönderildi', SITE_SPONSOR_CREATE: 'Sponsor eklendi', SITE_SPONSOR_UPDATE: 'Sponsor güncellendi', SITE_SPONSOR_DELETE: 'Sponsor silindi',
  SITE_SERVER_RESTART: 'Program yeniden başlatıldı',
}
export const actionLabel = (a) => ACTION_LABELS[a] || a.replace(/^SITE_/, '').replace(/_/g, ' ').toLowerCase()

const ago = (d) => {
  const s = Math.max(0, (Date.now() - new Date(d).getTime()) / 1000)
  if (s < 60) return 'az önce'
  if (s < 3600) return `${Math.floor(s / 60)} dk önce`
  if (s < 86400) return `${Math.floor(s / 3600)} sa önce`
  if (s < 7 * 86400) return `${Math.floor(s / 86400)} gün önce`
  return fmtDate(d)
}

// CSV indirme: oturum çerezi aynı adreste olduğundan doğrudan bağlantı yeterli
export function ExportButton({ kind, label = 'Excel’e aktar' }) {
  return <a className="btn-secondary sp-btn" href={`/api/site-admin/export/${kind}`} download><Download size={15} /> {label}</a>
}

export function Checkbox({ checked, onChange, label }) {
  return <input type="checkbox" className="sp-check" checked={!!checked} onChange={(e) => onChange(e.target.checked)} aria-label={label || 'Seç'} />
}

// Seçim çubuğu: seçili kayıt varken alttan çıkar
export function BulkBar({ count, onClear, children }) {
  if (!count) return null
  return (
    <div className="sp-bulk" role="region" aria-label="Toplu işlem">
      <b>{count} kayıt seçili</b>
      <div className="sp-bulk-actions">{children}</div>
      <button className="btn-secondary" onClick={onClear}>Seçimi kaldır</button>
    </div>
  )
}

// ── Genel bakış ──────────────────────────────────────────────────────────
export function OverviewTab({ go, onChange }) {
  const [d, setD] = useState(null)
  const load = useCallback(() => { api.get('/site-admin/dashboard').then((r) => setD(r.data)).catch((e) => toast.error(errMsg(e))) }, [])
  useEffect(() => { load() }, [load])
  if (!d) return <div className="sp-skeleton-grid">{Array.from({ length: 8 }).map((_, i) => <div key={i} className="sp-skel" />)}</div>
  const c = d.counts
  const stats = [
    { tab: 'teams', icon: Shield, label: 'Bekleyen takım', value: c.pendingTeams, sub: `${c.approvedTeams} yayında · ${c.verifiedTeams || 0} resmi`, hot: c.pendingTeams > 0 },
    { tab: 'sponsorApps', icon: Handshake, label: 'Yeni sponsor başvurusu', value: c.newSponsor, sub: 'Yanıt bekliyor', hot: c.newSponsor > 0 },
    { tab: 'tournamentApps', icon: Trophy, label: 'Yeni turnuva başvurusu', value: c.newTournament, sub: 'Yanıt bekliyor', hot: c.newTournament > 0 },
    { tab: 'members', icon: Users, label: 'Üye', value: c.members, sub: `Son 7 gün +${c.members7}` },
    { tab: 'teams', icon: UserPlus, label: 'Oyuncu', value: c.players, sub: 'Yayındaki takımlarda' },
    { tab: 'newsletter', icon: Mail, label: 'Bülten abonesi', value: c.subsConfirmed, sub: c.subsPending ? `${c.subsPending} onay bekliyor` : 'Onaylı' },
    { tab: 'news', icon: Newspaper, label: 'Yayında haber', value: c.newsPublished, sub: c.newsDraft ? `${c.newsDraft} taslak` : 'Taslak yok' },
    { tab: 'sponsors', icon: Star, label: 'Aktif sponsor', value: c.sponsors, sub: `${c.gallery} galeri öğesi` },
  ]
  const toggleMaint = async () => {
    const on = !d.maintenance
    if (on && !window.confirm('Bakım modu açılsın mı? Site ziyaretçilere yalnız bakım bilgisini gösterir; yeni üyelik ve başvuru alınmaz.')) return
    try { await api.put('/site-admin/content', { maintenanceMode: on }); toast.success(on ? 'Bakım modu açıldı' : 'Site yeniden açıldı'); load(); onChange?.() } catch (e) { toast.error(errMsg(e)) }
  }
  const quick = [
    { icon: Newspaper, label: 'Haber yaz', run: () => go('news') },
    { icon: Images, label: 'Galeriye ekle', run: () => go('gallery') },
    { icon: Mail, label: 'Bülten gönder', run: () => go('newsletter') },
    { icon: FileText, label: 'Duyuru şeridi', run: () => go('content', 'general') },
  ]
  return (
    <div style={{ display: 'grid', gap: 18 }}>
      {d.maintenance ? (
        <div className="sp-alert danger"><AlertTriangle size={18} /> <span><b>Bakım modu açık.</b> Ziyaretçiler siteyi göremiyor.</span><button className="btn-primary" onClick={toggleMaint}>Siteyi aç</button></div>
      ) : null}
      <div className="sp-stats">
        {stats.map((s) => (
          <button key={s.label} className={`sp-stat${s.hot ? ' hot' : ''}`} onClick={() => go(s.tab)}>
            <span className="sp-stat-ic"><s.icon size={18} /></span>
            <span className="sp-stat-label">{s.label}</span>
            <b className="sp-stat-value">{(s.value || 0).toLocaleString('tr-TR')}</b>
            <span className="sp-stat-sub">{s.sub}</span>
          </button>
        ))}
      </div>

      <div className="sp-cols">
        <div className="card sp-card">
          <div className="sp-card-head"><h3>Yapılacaklar</h3></div>
          {d.todo.length ? (
            <ul className="sp-todo">
              {d.todo.map((t) => (
                <li key={t.key} className={t.danger ? 'danger' : ''}>
                  <AlertTriangle size={15} />
                  <span>{t.text}</span>
                  <button className="sp-link" onClick={() => go(t.tab, t.section)}>Düzelt <ArrowRight size={13} /></button>
                </li>
              ))}
            </ul>
          ) : <p className="sp-ok"><CheckCircle2 size={16} /> Eksik ayar yok. Site hazır.</p>}
        </div>
        <div className="card sp-card">
          <div className="sp-card-head"><h3>Hızlı işlemler</h3></div>
          <div className="sp-quick">
            {quick.map((q) => <button key={q.label} onClick={q.run}><q.icon size={18} />{q.label}</button>)}
            <button onClick={toggleMaint} className={d.maintenance ? 'on' : ''}><Power size={18} />{d.maintenance ? 'Bakımı kapat' : 'Bakım modu'}</button>
          </div>
        </div>
      </div>

      <div className="sp-cols three">
        <RecentCard title="Son takım başvuruları" empty="Başvuru yok." onAll={() => go('teams')}
          rows={d.recent.teams.map((t) => ({ id: t.id, img: t.logoUrl, title: `${t.name}${t.tag ? ` (${t.tag})` : ''}`, sub: t.source === 'SITE' ? 'Siteden' : 'Panelden', status: t.status, at: t.createdAt }))} />
        <RecentCard title="Son başvurular" empty="Başvuru yok." onAll={() => go('sponsorApps')}
          rows={d.recent.applications.map((a) => ({ id: a.id, title: a.title, sub: `${a.type === 'SPONSOR' ? 'Sponsor' : 'Turnuva'} · ${a.contactName}`, status: a.status, at: a.createdAt, go: a.type === 'SPONSOR' ? 'sponsorApps' : 'tournamentApps' }))} go={go} />
        <RecentCard title="Yeni üyeler" empty="Üye yok." onAll={() => go('members')}
          rows={d.recent.members.map((m) => ({ id: m.id, title: m.displayName, sub: m.email, at: m.createdAt }))} />
      </div>

      <div className="card sp-card">
        <div className="sp-card-head"><h3>Son işlemler</h3><button className="sp-link" onClick={() => go('logs')}>Tüm kayıtlar <ArrowRight size={13} /></button></div>
        {d.logs.length ? (
          <ul className="sp-feed">
            {d.logs.map((l) => <li key={l.id}><span className="dot" /><div><b>{actionLabel(l.action)}</b><span className="wos-muted"> · {l.detail}</span></div><span className="wos-muted when">{l.admin?.username} · {ago(l.createdAt)}</span></li>)}
          </ul>
        ) : <Empty>Henüz işlem yok.</Empty>}
      </div>
    </div>
  )
}

function RecentCard({ title, rows, empty, onAll, go }) {
  return (
    <div className="card sp-card">
      <div className="sp-card-head"><h3>{title}</h3><button className="sp-link" onClick={onAll}>Tümü <ArrowRight size={13} /></button></div>
      {rows.length ? (
        <ul className="sp-recent">
          {rows.map((r) => (
            <li key={r.id} onClick={r.go && go ? () => go(r.go) : undefined} style={r.go ? { cursor: 'pointer' } : undefined}>
              {r.img !== undefined ? (r.img ? <img src={r.img} alt="" /> : <span className="ph" />) : null}
              <div className="t"><b>{r.title}</b><span>{r.sub}</span></div>
              <div className="r">{r.status ? <span className={`badge ${STATUS_BADGE[r.status] || ''}`}>{statusLabel(r.status)}</span> : null}<span className="wos-muted">{ago(r.at)}</span></div>
            </li>
          ))}
        </ul>
      ) : <p className="wos-muted" style={{ margin: 0 }}>{empty}</p>}
    </div>
  )
}

// ── İşlem kayıtları ──────────────────────────────────────────────────────
export function LogsTab() {
  const [q, setQ] = useState('')
  const [page, setPage] = useState(1)
  const [d, setD] = useState(null)
  useEffect(() => {
    const id = setTimeout(() => { api.get('/site-admin/logs', { params: { q: q || undefined, page } }).then((r) => setD(r.data)).catch((e) => toast.error(errMsg(e))) }, 250)
    return () => clearTimeout(id)
  }, [q, page])
  return (
    <div className="card sp-card">
      <div className="sp-toolbar">
        <div className="sp-search-in"><Search size={15} /><input className="input" placeholder="Kayıtlarda ara (takım adı, e-posta, işlem)" value={q} onChange={(e) => { setQ(e.target.value); setPage(1) }} /></div>
        <span className="wos-muted">Sitede yapılan her değişiklik kimin yaptığıyla birlikte burada tutulur. Kayıtlar silinemez.</span>
      </div>
      {!d ? <p className="wos-muted">Yükleniyor…</p> : !d.logs.length ? <Empty>Kayıt yok.</Empty> : (
        <>
          <div style={{ overflowX: 'auto' }}>
            <table className="wos-table">
              <thead><tr><th>Tarih</th><th>Kişi</th><th>İşlem</th><th>Ayrıntı</th></tr></thead>
              <tbody>{d.logs.map((l) => <tr key={l.id}><td style={{ whiteSpace: 'nowrap' }}>{fmtDate(l.createdAt, true)}</td><td>{l.admin?.username || '-'}</td><td style={{ whiteSpace: 'nowrap' }}>{actionLabel(l.action)}</td><td>{l.detail}</td></tr>)}</tbody>
            </table>
          </div>
          <div className="sp-pager">
            <button className="btn-secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>Önceki</button>
            <span className="wos-muted">Sayfa {d.page} / {d.pages} · {d.total} kayıt</span>
            <button className="btn-secondary" disabled={page >= d.pages} onClick={() => setPage(page + 1)}>Sonraki</button>
          </div>
        </>
      )}
    </div>
  )
}

// ── Her yerden arama (üst çubuk, Ctrl+K) ────────────────────────────────
export function GlobalSearch({ go }) {
  const [q, setQ] = useState('')
  const [res, setRes] = useState(null)
  const [open, setOpen] = useState(false)
  const [idx, setIdx] = useState(0)
  const ref = useRef(null)
  useEffect(() => {
    const on = (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); ref.current?.focus() } }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [])
  useEffect(() => {
    if (q.trim().length < 2) { setRes(null); return undefined }
    const id = setTimeout(() => { api.get('/site-admin/search', { params: { q } }).then((r) => { setRes(r.data.results); setIdx(0) }).catch(() => setRes([])) }, 220)
    return () => clearTimeout(id)
  }, [q])
  const pick = (r) => { go(r.tab, null, r.kind === 'team' || r.kind === 'player' ? r.title.replace(/ \(.*\)$/, '') : r.kind === 'member' ? r.sub.replace(/^Üye · /, '') : null); setOpen(false); setQ(''); ref.current?.blur() }
  return (
    <div className="sp-gsearch">
      <Search size={16} />
      <input ref={ref} placeholder="Takım, oyuncu, üye, başvuru ara…" value={q} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)}
        onChange={(e) => { setQ(e.target.value); setOpen(true) }}
        onKeyDown={(e) => {
          if (!res?.length) return
          if (e.key === 'ArrowDown') { e.preventDefault(); setIdx((i) => Math.min(res.length - 1, i + 1)) }
          if (e.key === 'ArrowUp') { e.preventDefault(); setIdx((i) => Math.max(0, i - 1)) }
          if (e.key === 'Enter') pick(res[idx])
          if (e.key === 'Escape') { setOpen(false); ref.current?.blur() }
        }} />
      <kbd>Ctrl K</kbd>
      {open && res ? (
        <div className="sp-gsearch-drop">
          {res.length ? res.map((r, i) => (
            <button key={`${r.kind}-${r.id}-${i}`} className={i === idx ? 'on' : ''} onMouseEnter={() => setIdx(i)} onMouseDown={(e) => { e.preventDefault(); pick(r) }}>
              <b>{r.title}</b><span>{r.sub}</span>{r.status ? <span className={`badge ${STATUS_BADGE[r.status] || ''}`}>{statusLabel(r.status)}</span> : null}
            </button>
          )) : <p>Sonuç yok.</p>}
        </div>
      ) : null}
    </div>
  )
}
