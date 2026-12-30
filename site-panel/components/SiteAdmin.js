// 4STAR site yönetimi sekmeleri (2026-12-27) — ayrı site paneli. Sunucu: /api/site-admin (yalnız şirket sahibi ve yönetici).
import { useCallback, useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import api from '../lib/api'
import { ChevronDown, ChevronUp, Plus, Search, Star } from 'lucide-react'
import { Modal, Field, ImageUpload, Empty, errMsg, fmtDate } from './ui'
import { BulkBar, Checkbox, ExportButton } from './SitePro'

// Sitenin adresi (aynı makinede 3200; canlıda NEXT_PUBLIC_SITE_URL)
const siteBase = () => process.env.NEXT_PUBLIC_SITE_URL || (typeof window !== 'undefined' ? `${window.location.protocol}//${window.location.hostname}:3200` : '')

const TEAM_STATUS = { PENDING: 'Bekliyor', APPROVED: 'Yayında', REJECTED: 'Reddedildi', HIDDEN: 'Gizli' }
const TEAM_BADGE = { PENDING: 'badge-upcoming', APPROVED: 'badge-open', REJECTED: 'badge-rejected', HIDDEN: 'badge-closed' }
const APP_STATUS = { NEW: 'Yeni', IN_REVIEW: 'İnceleniyor', ACCEPTED: 'Kabul edildi', REJECTED: 'Reddedildi' }
const APP_BADGE = { NEW: 'badge-upcoming', IN_REVIEW: 'badge-ongoing', ACCEPTED: 'badge-open', REJECTED: 'badge-rejected' }
const TIERS = { MAIN: 'Ana sponsor', GOLD: 'Altın', SILVER: 'Gümüş', SUPPORTER: 'Destekçi' }
const ROLES = { IGL: 'Lider (IGL)', FRAGGER: 'Saldırı', SUPPORT: 'Destek', SNIPER: 'Keskin nişancı', SCOUT: 'Keşif', FLEX: 'Esnek' }
const BUDGETS = { '0-25K': '25.000 TL altı', '25K-50K': '25-50 bin TL', '50K-100K': '50-100 bin TL', '100K-250K': '100-250 bin TL', '250K+': '250 bin TL üstü', BELIRSIZ: 'Belli değil' }
const SOCIALS = { instagram: 'Instagram', youtube: 'YouTube', tiktok: 'TikTok', twitch: 'Twitch', kick: 'Kick', discord: 'Discord', x: 'X' }
export const TABS = [
  { key: 'overview', label: 'Genel bakış' },
  { key: 'teams', label: 'Takım başvuruları ve takımlar' },
  { key: 'sponsorApps', label: 'Sponsor başvuruları' },
  { key: 'tournamentApps', label: 'Turnuva başvuruları' },
  { key: 'contact', label: 'İletişim mesajları' },
  { key: 'members', label: 'Üyeler' },
  { key: 'sponsors', label: 'Sponsorlar' },
  { key: 'tournaments', label: 'Turnuvalar' },
  { key: 'news', label: 'Haberler' },
  { key: 'gallery', label: 'Galeri' },
  { key: 'newsletter', label: 'Bülten' },
  { key: 'content', label: 'Site içerikleri' },
  { key: 'security', label: 'Güvenlik' },
  { key: 'pcob', label: 'PCOB' },
  { key: 'mail', label: 'E-posta' },
  { key: 'logs', label: 'İşlem kayıtları' },
  { key: 'server', label: 'Sunucu durumu' },
]

// ── Takımlar ─────────────────────────────────────────────────────────────
export function Tick({ size = 16 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-label="Resmi takım" style={{ verticalAlign: '-0.15em', flexShrink: 0 }}>
      <path fill="#1D9BF0" d="M22.25 12c0-1.43-.88-2.67-2.19-3.34.46-1.39.2-2.9-.81-3.91s-2.52-1.27-3.91-.81c-.66-1.31-1.91-2.19-3.34-2.19s-2.67.88-3.33 2.19c-1.4-.46-2.91-.2-3.92.81s-1.26 2.52-.8 3.91C2.63 9.33 1.75 10.57 1.75 12s.88 2.67 2.2 3.34c-.46 1.39-.21 2.9.8 3.91s2.52 1.26 3.91.81c.67 1.31 1.91 2.19 3.34 2.19s2.68-.88 3.34-2.19c1.39.45 2.9.2 3.91-.81s1.27-2.52.81-3.91c1.31-.67 2.19-1.91 2.19-3.34z" />
      <path fill="#fff" d="M10.54 16.2 6.8 12.46l1.41-1.42 2.26 2.26 4.8-5.23 1.47 1.36z" />
    </svg>
  )
}

export function TeamsTab({ onChange, initialQ }) {
  const [status, setStatus] = useState(initialQ ? '' : 'PENDING')
  const [q, setQ] = useState(initialQ || '')
  const [list, setList] = useState(null)
  const [sel, setSel] = useState([])
  const [notify, setNotify] = useState(true)
  const [edit, setEdit] = useState(null)
  const [transfer, setTransfer] = useState(null)
  useEffect(() => { if (initialQ) { setQ(initialQ); setStatus('') } }, [initialQ])
  const load = useCallback(() => {
    api.get('/site-admin/teams', { params: { status: status || undefined, q: q || undefined } }).then((r) => { setList(r.data.teams); setSel((s) => s.filter((id) => r.data.teams.some((t) => t.id === id))) }).catch((e) => { toast.error(errMsg(e)); setList([]) })
  }, [status, q])
  useEffect(() => { const id = setTimeout(load, 220); return () => clearTimeout(id) }, [load])
  const setTeamStatus = async (t, s) => {
    try {
      const r = await api.patch(`/site-admin/teams/${t.id}`, { status: s, notify: notify && (s === 'APPROVED' || s === 'REJECTED') })
      toast.success(`${s === 'APPROVED' ? 'Takım yayına alındı' : 'Durum güncellendi'}${r.data.notified ? ' · e-posta gönderildi' : ''}`); load(); onChange()
    } catch (e) { toast.error(errMsg(e)) }
  }
  const setTick = async (t, on) => {
    try { await api.patch(`/site-admin/teams/${t.id}`, { verified: on }); toast.success(on ? `${t.name} artık resmi takım` : 'Mavi tik kaldırıldı'); load() } catch (e) { toast.error(errMsg(e)) }
  }
  const remove = async (t) => {
    if (!window.confirm(`${t.name} kalıcı olarak silinsin mi? Bu geri alınamaz.`)) return
    try { await api.delete(`/site-admin/teams/${t.id}`); toast.success('Silindi'); load(); onChange() } catch (e) { toast.error(errMsg(e)) }
  }
  const bulk = async (action) => {
    if (action === 'DELETE' && !window.confirm(`${sel.length} takım kalıcı olarak silinsin mi? Bu geri alınamaz.`)) return
    try { const r = await api.post('/site-admin/teams/bulk', { ids: sel, action, notify: notify && (action === 'APPROVED' || action === 'REJECTED') }); toast.success(action === 'VERIFY' ? `${r.data.count} takıma mavi tik verildi (yalnız yayındakilere)` : `${r.data.count} takım güncellendi`); setSel([]); load(); onChange() } catch (e) { toast.error(errMsg(e)) }
  }
  const allOn = list?.length > 0 && sel.length === list.length
  return (
    <div className="card sp-card">
      <div className="sp-pills">
        {[['PENDING', 'Bekleyen'], ['APPROVED', 'Yayında'], ['VERIFIED', 'Resmi (mavi tik)'], ['HIDDEN', 'Gizli'], ['REJECTED', 'Reddedilen'], ['', 'Tümü']].map(([k, l]) => (
          <button key={k || 'all'} className={status === k ? 'on' : ''} onClick={() => setStatus(k)}>{l}</button>
        ))}
      </div>
      <div className="sp-toolbar">
        <div className="sp-search-in"><Search size={15} /><input className="input" placeholder="Takım, kısaltma, kaptan, telefon ara" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <label className="sp-inline" title="Onay ya da ret sonrası takım sahibine e-posta gönderilir (e-posta servisi kuruluysa)"><Checkbox checked={notify} onChange={setNotify} label="Sonucu e-postayla bildir" /> Sonucu e-postayla bildir</label>
        <div className="sp-toolbar-right">
          <ExportButton kind="teams" />
          <button className="btn-primary sp-btn" onClick={() => setEdit({ isNew: true, name: '', tag: '', logoUrl: null, city: '', description: '', socials: {}, players: [] })}><Plus size={15} /> Takım ekle</button>
        </div>
      </div>
      {!list ? <p className="wos-muted">Yükleniyor…</p> : !list.length ? <Empty>{q ? 'Aramaya uyan takım yok.' : status === 'PENDING' ? 'Bekleyen takım başvurusu yok.' : 'Kayıt yok.'}</Empty> : (
        <>
          <label className="sp-inline sp-selectall"><Checkbox checked={allOn} onChange={(v) => setSel(v ? list.map((t) => t.id) : [])} label="Tümünü seç" /> Tümünü seç ({list.length})</label>
          <div style={{ display: 'grid', gap: 12 }}>
            {list.map((t) => (
              <div key={t.id} className={`sp-item${sel.includes(t.id) ? ' sel' : ''}${t.verified ? ' verified' : ''}`}>
                <div style={{ display: 'flex', gap: 14, alignItems: 'center', flexWrap: 'wrap' }}>
                  <Checkbox checked={sel.includes(t.id)} onChange={(v) => setSel((s) => (v ? [...s, t.id] : s.filter((x) => x !== t.id)))} label={`${t.name} seç`} />
                  {t.logoUrl ? <img src={t.logoUrl} alt="" className="sp-logo" /> : <div className="sp-logo ph" />}
                  <div style={{ flex: 1, minWidth: 200 }}>
                    <div style={{ fontWeight: 700, fontSize: 15 }}>{t.name} {t.tag ? <span className="wos-muted">({t.tag})</span> : null} {t.verified ? <Tick /> : null} {t.featured ? <span className="sp-star" title="Ana sayfada öne çıkan"><Star size={13} /></span> : null}</div>
                    <div className="wos-muted">{[t.city, `${t.players.length} oyuncu`, t.source === 'SITE' ? `Siteden · ${fmtDate(t.createdAt, true)}` : 'Panelden eklendi'].filter(Boolean).join(' · ')}</div>
                  </div>
                  <span className={`badge ${TEAM_BADGE[t.status]}`}>{TEAM_STATUS[t.status]}</span>
                </div>
                {(t.captainName || t.captainPhone || t.captainEmail) ? (
                  <div className="sp-contact">
                    {t.owner ? <span>Hesap: <b>{t.owner.displayName}</b> ({t.owner.email})</span> : null}
                    <span>Kaptan: <b>{t.captainName || '-'}</b></span>
                    {t.captainPhone ? <a href={`tel:${t.captainPhone.replace(/[^\d+]/g, '')}`}>{t.captainPhone}</a> : null}
                    {t.captainPhone ? <a href={`https://wa.me/${t.captainPhone.replace(/\D/g, '').replace(/^0/, '90')}`} target="_blank" rel="noreferrer">WhatsApp</a> : null}
                    {t.captainEmail ? <a href={`mailto:${t.captainEmail}`}>{t.captainEmail}</a> : null}
                    {t.captainDiscord ? <span>Discord: {t.captainDiscord}</span> : null}
                  </div>
                ) : null}
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', fontSize: 12.5 }}>
                  {t.players.map((p) => <span key={p.id} className="sp-chip">{p.nickname}{p.pubgId ? <span className="wos-muted"> · {p.pubgId}</span> : null}{p.role ? <span className="wos-muted"> · {ROLES[p.role]}</span> : null}{p.isSubstitute ? <span className="wos-muted"> · yedek</span> : null}</span>)}
                </div>
                {t.reviewNote ? <div className="wos-muted">Not: {t.reviewNote}</div> : null}
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {t.status !== 'APPROVED' ? <button className="btn-primary" onClick={() => setTeamStatus(t, 'APPROVED')}>Onayla ve yayına al</button> : null}
                  {t.status === 'PENDING' ? <button className="btn-danger" onClick={() => setTeamStatus(t, 'REJECTED')}>Reddet</button> : null}
                  {t.status === 'APPROVED' ? <button className={t.verified ? 'btn-secondary' : 'btn-secondary sp-tickbtn'} onClick={() => setTick(t, !t.verified)}><Tick size={15} /> {t.verified ? 'Mavi tiki kaldır' : 'Mavi tik ver'}</button> : null}
                  {t.status === 'APPROVED' ? <button className="btn-secondary" onClick={() => setTeamStatus(t, 'HIDDEN')}>Siteden gizle</button> : null}
                  {t.status === 'APPROVED' ? <button className="btn-secondary" onClick={() => setTransfer(t)}>Yayın motoruna aktar</button> : null}
                  {t.status === 'APPROVED' && siteBase() ? <a className="btn-secondary" href={`${siteBase()}/takimlar/${t.slug}`} target="_blank" rel="noreferrer">Sitede gör</a> : null}
                  <button className="btn-secondary" onClick={() => setEdit({ ...t })}>Düzenle</button>
                  <button className="btn-danger" style={{ marginLeft: 'auto' }} onClick={() => remove(t)}>Sil</button>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
      <BulkBar count={sel.length} onClear={() => setSel([])}>
        <button className="btn-primary" onClick={() => bulk('APPROVED')}>Onayla</button>
        <button className="btn-secondary" onClick={() => bulk('VERIFY')}><Tick size={14} /> Mavi tik ver</button>
        <button className="btn-secondary" onClick={() => bulk('UNVERIFY')}>Tiki kaldır</button>
        <button className="btn-secondary" onClick={() => bulk('HIDDEN')}>Gizle</button>
        <button className="btn-secondary" onClick={() => bulk('REJECTED')}>Reddet</button>
        <button className="btn-danger" onClick={() => bulk('DELETE')}>Sil</button>
      </BulkBar>
      {edit && <TeamModal team={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load(); onChange() }} />}
      {transfer && <TransferModal team={transfer} onClose={() => setTransfer(null)} />}
    </div>
  )
}

function TeamModal({ team, onClose, onSaved }) {
  const [f, setF] = useState({ ...team, socials: team.socials || {}, players: (team.players || []).map((p) => ({ ...p })) })
  const [saving, setSaving] = useState(false)
  const set = (k, v) => setF((s) => ({ ...s, [k]: v }))
  const setP = (i, k, v) => setF((s) => ({ ...s, players: s.players.map((p, j) => (j === i ? { ...p, [k]: v } : p)) }))
  const save = async () => {
    setSaving(true)
    const body = { name: f.name, tag: f.tag, logoUrl: f.logoUrl, city: f.city, description: f.description, socials: f.socials, featured: !!f.featured, verified: !!f.verified, sortOrder: f.sortOrder || 0, reviewNote: f.reviewNote || '',
      captainName: f.captainName || '', captainPhone: f.captainPhone || '', captainEmail: f.captainEmail || '', captainDiscord: f.captainDiscord || '',
      players: f.players.filter((p) => p.nickname?.trim()).map((p) => ({ nickname: p.nickname, pubgId: p.pubgId || '', role: p.role || null, photoUrl: p.photoUrl || null, isSubstitute: !!p.isSubstitute })) }
    try {
      if (team.isNew) await api.post('/site-admin/teams', body)
      else await api.patch(`/site-admin/teams/${team.id}`, body)
      toast.success('Kaydedildi'); onSaved()
    } catch (e) { toast.error(errMsg(e)) }
    setSaving(false)
  }
  return (
    <Modal title={team.isNew ? 'Takım ekle' : `Düzenle: ${team.name}`} onClose={onClose} width={760}
      footer={<><button className="btn-secondary" onClick={onClose}>Vazgeç</button><button className="btn-primary" disabled={saving} onClick={save}>{saving ? 'Kaydediliyor…' : 'Kaydet'}</button></>}>
      <div style={{ display: 'grid', gap: 12 }}>
        <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr', gap: 10 }}>
          <Field label="Takım adı"><input className="input" value={f.name} onChange={(e) => set('name', e.target.value)} maxLength={40} /></Field>
          <Field label="Kısaltma"><input className="input" value={f.tag || ''} onChange={(e) => set('tag', e.target.value.toUpperCase().slice(0, 6))} /></Field>
          <Field label="Şehir"><input className="input" value={f.city || ''} onChange={(e) => set('city', e.target.value)} /></Field>
        </div>
        <Field label="Logo"><ImageUpload square value={f.logoUrl} onChange={(v) => set('logoUrl', v)} /></Field>
        <Field label="Tanıtım"><textarea className="input" rows={3} value={f.description || ''} onChange={(e) => set('description', e.target.value)} maxLength={600} /></Field>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10 }}>
          {Object.entries(SOCIALS).map(([k, l]) => <Field key={k} label={l}><input className="input" value={f.socials[k] || ''} onChange={(e) => set('socials', { ...f.socials, [k]: e.target.value })} /></Field>)}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10 }}>
          <Field label="Kaptan"><input className="input" value={f.captainName || ''} onChange={(e) => set('captainName', e.target.value)} /></Field>
          <Field label="Telefon"><input className="input" value={f.captainPhone || ''} onChange={(e) => set('captainPhone', e.target.value)} /></Field>
          <Field label="E-posta"><input className="input" value={f.captainEmail || ''} onChange={(e) => set('captainEmail', e.target.value)} /></Field>
          <Field label="Discord"><input className="input" value={f.captainDiscord || ''} onChange={(e) => set('captainDiscord', e.target.value)} /></Field>
        </div>
        <div style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13.5 }}><input type="checkbox" checked={!!f.verified} onChange={(e) => set('verified', e.target.checked)} /> <Tick size={15} /> Resmi takım (mavi tik)</label>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13.5 }}><input type="checkbox" checked={!!f.featured} onChange={(e) => set('featured', e.target.checked)} /> Ana sayfada öne çıkar</label>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13.5 }}>Sıra <input className="input" style={{ width: 80 }} type="number" value={f.sortOrder || 0} onChange={(e) => set('sortOrder', e.target.value)} /></label>
        </div>
        <Field label="İç not (sitede görünmez)"><input className="input" value={f.reviewNote || ''} onChange={(e) => set('reviewNote', e.target.value)} maxLength={500} /></Field>
        <div>
          <div style={{ fontWeight: 600, fontSize: 13.5, marginBottom: 6 }}>Oyuncular (en fazla 6)</div>
          <div style={{ display: 'grid', gap: 8 }}>
            {f.players.map((p, i) => (
              <div key={i} style={{ display: 'grid', gridTemplateColumns: '1.3fr 1fr 1fr auto auto auto', gap: 8, alignItems: 'center' }}>
                <input className="input" placeholder="Oyun içi ad" value={p.nickname || ''} onChange={(e) => setP(i, 'nickname', e.target.value)} />
                <input className="input" placeholder="PUBG ID" value={p.pubgId || ''} onChange={(e) => setP(i, 'pubgId', e.target.value.replace(/\D/g, ''))} />
                <select className="input" value={p.role || ''} onChange={(e) => setP(i, 'role', e.target.value)}><option value="">Rol</option>{Object.entries(ROLES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
                <ImageUpload square value={p.photoUrl} onChange={(v) => setP(i, 'photoUrl', v)} label="Foto" />
                <label style={{ fontSize: 12.5, display: 'flex', gap: 4 }}><input type="checkbox" checked={!!p.isSubstitute} onChange={(e) => setP(i, 'isSubstitute', e.target.checked)} />Yedek</label>
                <button className="btn-danger" onClick={() => set('players', f.players.filter((_, j) => j !== i))}>Sil</button>
              </div>
            ))}
          </div>
          {f.players.length < 6 ? <button className="btn-secondary" style={{ marginTop: 8 }} onClick={() => set('players', [...f.players, { nickname: '', pubgId: '', role: '', photoUrl: null, isSubstitute: false }])}>+ Oyuncu</button> : null}
        </div>
      </div>
    </Modal>
  )
}

function TransferModal({ team, onClose }) {
  const [targets, setTargets] = useState(null)
  const [tid, setTid] = useState('')
  const [mid, setMid] = useState('')
  const [slot, setSlot] = useState('')
  const [busy, setBusy] = useState(false)
  const [connected, setConnected] = useState(true)
  useEffect(() => { api.get('/site-admin/broadcast-targets').then((r) => { setTargets(r.data.tournaments); setConnected(r.data.connected !== false) }).catch((e) => { toast.error(errMsg(e)); setTargets([]) }) }, [])
  const matches = (targets || []).find((t) => t.id === tid)?.matches || []
  const go = async () => {
    setBusy(true)
    try {
      const r = await api.post(`/site-admin/teams/${team.id}/transfer`, { matchId: mid, slotNo: slot ? Number(slot) : undefined })
      const n = Array.isArray(r.data.players) ? r.data.players.length : Number(r.data.players) || 0
      toast.success(`Aktarıldı${r.data.slotNo ? ` (takım no ${r.data.slotNo})` : ''}${n ? `: ${n} oyuncu` : ''}`)
      onClose()
    } catch (e) { toast.error(errMsg(e)) }
    setBusy(false)
  }
  return (
    <Modal title={`R7 yayın motoruna aktar: ${team.name}`} onClose={onClose}
      footer={<><button className="btn-secondary" onClick={onClose}>Vazgeç</button><button className="btn-primary" disabled={!mid || busy} onClick={go}>{busy ? 'Aktarılıyor…' : 'Aktar'}</button></>}>
      <p className="wos-muted" style={{ marginBottom: 12 }}>Takımın adı, kısaltması, logosu ve yedek olmayan oyuncuları R7 yayın motorunda seçilen maça misafir takım olarak eklenir (Partner API). Puanlara dokunulmaz. Aynı turnuvanın başka maçına aktarınca aynı takım kaydı kullanılır.</p>
      {!targets ? <p className="wos-muted">Yükleniyor…</p> : !connected ? <Empty>R7 yayın motoru bağlı değil. Sunucuda R7_API_URL ve R7_API_KEY ayarlanınca aktarım açılır.</Empty> : (
        <div style={{ display: 'grid', gap: 10 }}>
          <Field label="Turnuva"><select className="input" value={tid} onChange={(e) => { setTid(e.target.value); setMid('') }}><option value="">Seçin</option>{targets.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></Field>
          <Field label="Maç"><select className="input" value={mid} onChange={(e) => setMid(e.target.value)} disabled={!tid}><option value="">Seçin</option>{matches.map((m) => <option key={m.id} value={m.id}>Maç {m.matchNo}{m.mapName ? ` · ${m.mapName}` : ''}{m.teamCount != null ? ` · ${m.teamCount} takım` : ''} · {m.status}</option>)}</select></Field>
          <Field label="Takım numarası (slot)" hint="Oyundaki takım numarası. Boş bırakılırsa sonra R7 yayın motorunun Kadro bölümünden verilir."><input className="input" type="number" min={1} max={25} value={slot} onChange={(e) => setSlot(e.target.value)} style={{ maxWidth: 120 }} /></Field>
        </div>
      )}
    </Modal>
  )
}

// ── Başvurular ───────────────────────────────────────────────────────────
export function ApplicationsTab({ type, onChange }) {
  const [status, setStatus] = useState('')
  const [list, setList] = useState(null)
  const [sel, setSel] = useState([])
  const [notify, setNotify] = useState(true)
  const load = useCallback(() => {
    api.get('/site-admin/applications', { params: { type, status: status || undefined } }).then((r) => { setList(r.data.applications); setSel([]) }).catch((e) => { toast.error(errMsg(e)); setList([]) })
  }, [type, status])
  useEffect(() => { setList(null); load() }, [load])
  const update = async (a, body) => {
    try { const r = await api.patch(`/site-admin/applications/${a.id}`, body.status ? { ...body, notify } : body); toast.success(`Güncellendi${r.data.notified ? ' · başvurana e-posta gönderildi' : ''}`); load(); onChange() } catch (e) { toast.error(errMsg(e)) }
  }
  const remove = async (a) => {
    if (!window.confirm(`${a.title} başvurusu kalıcı olarak silinsin mi?`)) return
    try { await api.delete(`/site-admin/applications/${a.id}`); toast.success('Silindi'); load(); onChange() } catch (e) { toast.error(errMsg(e)) }
  }
  const bulk = async (action) => {
    if (action === 'DELETE' && !window.confirm(`${sel.length} başvuru kalıcı olarak silinsin mi?`)) return
    try { const r = await api.post('/site-admin/applications/bulk', { ids: sel, action, notify }); toast.success(`${r.data.count} başvuru güncellendi${r.data.notified ? ` · ${r.data.notified} e-posta gönderildi` : ''}`); load(); onChange() } catch (e) { toast.error(errMsg(e)) }
  }
  const allOn = list?.length > 0 && sel.length === list.length
  return (
    <div className="card sp-card">
      <div className="sp-pills">
        {[['', 'Tümü'], ...Object.entries(APP_STATUS)].map(([k, l]) => <button key={k || 'all'} className={status === k ? 'on' : ''} onClick={() => setStatus(k)}>{l}</button>)}
      </div>
      <div className="sp-toolbar">
        {list?.length ? <label className="sp-inline"><Checkbox checked={allOn} onChange={(v) => setSel(v ? list.map((a) => a.id) : [])} label="Tümünü seç" /> Tümünü seç ({list.length})</label> : null}
        <label className="sp-inline" title="Durum değişince başvurana e-posta gönderilir (inceleniyor, kabul, ret)"><Checkbox checked={notify} onChange={setNotify} label="Durumu e-postayla bildir" /> Durumu e-postayla bildir</label>
        <div className="sp-toolbar-right"><ExportButton kind={type === 'SPONSOR' ? 'sponsor-applications' : 'tournament-applications'} /></div>
      </div>
      {!list ? <p className="wos-muted">Yükleniyor…</p> : !list.length ? <Empty>Başvuru yok.</Empty> : (
        <div style={{ display: 'grid', gap: 12 }}>
          {list.map((a) => <ApplicationCard key={a.id} a={a} checked={sel.includes(a.id)} onCheck={(v) => setSel((s) => (v ? [...s, a.id] : s.filter((x) => x !== a.id)))} onUpdate={(b) => update(a, b)} onDelete={() => remove(a)} />)}
        </div>
      )}
      <BulkBar count={sel.length} onClear={() => setSel([])}>
        {Object.entries(APP_STATUS).map(([k, l]) => <button key={k} className={k === 'REJECTED' ? 'btn-danger' : 'btn-secondary'} onClick={() => bulk(k)}>{l}</button>)}
        <button className="btn-danger" onClick={() => bulk('DELETE')}>Sil</button>
      </BulkBar>
    </div>
  )
}

function ApplicationCard({ a, onUpdate, onDelete, checked, onCheck }) {
  const [note, setNote] = useState(a.note || '')
  const d = a.data || {}
  const rows = a.type === 'SPONSOR'
    ? [['Firma', d.company], ['Sektör', d.sector], ['Web', d.website], ['Paket', d.package || 'Belirtilmedi'], ['Bütçe', BUDGETS[d.budget]], ['Unvan', d.role]]
    : [['Kişi / kurum', d.organizer], ['Turnuva', d.tournamentName], ['Oyun', d.game], ['Format', d.format], ['Takım sayısı', d.teamCount], ['Tarih', d.startDate], ['Ödül', d.prizePool], ['İhtiyaçlar', (d.needs || []).join(', ')], ['Bütçe', BUDGETS[d.budget]]]
  return (
    <div className={`sp-item${checked ? ' sel' : ''}`}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        {onCheck ? <Checkbox checked={checked} onChange={onCheck} label={`${a.title} seç`} /> : null}
        <div style={{ fontWeight: 700, fontSize: 15, flex: 1 }}>{a.title}</div>
        <span className="wos-muted">{fmtDate(a.createdAt, true)}</span>
        <span className={`badge ${APP_BADGE[a.status]}`}>{APP_STATUS[a.status]}</span>
      </div>
      <div className="sp-contact">
        <b>{a.contactName}</b>
        {a.contactPhone ? <a href={`tel:${a.contactPhone.replace(/[^\d+]/g, '')}`}>{a.contactPhone}</a> : null}
        <a href={`mailto:${a.contactEmail}`}>{a.contactEmail}</a>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '6px 16px', fontSize: 13 }}>
        {rows.filter(([, v]) => v).map(([k, v]) => <div key={k}><span className="wos-muted">{k}: </span>{String(v)}</div>)}
      </div>
      {d.message ? <div style={{ fontSize: 13, whiteSpace: 'pre-line', borderLeft: '2px solid var(--brand)', paddingLeft: 10 }}>{d.message}</div> : null}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <input className="input" style={{ flex: 1, minWidth: 220 }} placeholder="İç not (ör. arandı, teklif gönderildi)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} />
        <button className="btn-secondary" onClick={() => onUpdate({ note })} disabled={note === (a.note || '')}>Notu kaydet</button>
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {Object.entries(APP_STATUS).filter(([k]) => k !== a.status).map(([k, l]) => <button key={k} className={k === 'REJECTED' ? 'btn-danger' : 'btn-secondary'} onClick={() => onUpdate({ status: k })}>{l}</button>)}
        <button className="btn-danger" style={{ marginLeft: 'auto' }} onClick={onDelete}>Sil</button>
      </div>
    </div>
  )
}

// ── Üyeler ───────────────────────────────────────────────────────────────
export function MembersTab({ initialQ }) {
  const [q, setQ] = useState(initialQ || '')
  const [status, setStatus] = useState('')
  const [list, setList] = useState(null)
  const [open, setOpen] = useState(null)
  useEffect(() => { if (initialQ) setQ(initialQ) }, [initialQ])
  const load = useCallback(() => {
    api.get('/site-admin/members', { params: { q: q || undefined } }).then((r) => setList(r.data.members)).catch((e) => { toast.error(errMsg(e)); setList([]) })
  }, [q])
  useEffect(() => { const id = setTimeout(load, 250); return () => clearTimeout(id) }, [load])
  const setMemberStatus = async (m, s) => {
    if (s === 'SUSPENDED' && !window.confirm(`${m.email} askıya alınsın mı? Tüm oturumları kapanır, giriş yapamaz.`)) return
    try { await api.patch(`/site-admin/members/${m.id}`, { status: s }); toast.success(s === 'SUSPENDED' ? 'Askıya alındı' : 'Hesap yeniden açıldı'); load() } catch (e) { toast.error(errMsg(e)) }
  }
  const shown = (list || []).filter((m) => !status || m.status === status)
  return (
    <div className="card sp-card">
      <div className="sp-pills">
        {[['', 'Tümü'], ['ACTIVE', 'Aktif'], ['SUSPENDED', 'Askıda']].map(([k, l]) => <button key={k || 'all'} className={status === k ? 'on' : ''} onClick={() => setStatus(k)}>{l}</button>)}
      </div>
      <div className="sp-toolbar">
        <div className="sp-search-in"><Search size={15} /><input className="input" placeholder="E-posta, ad ya da telefon ara" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <span className="wos-muted">Sitedeki üye hesapları. Panel hesaplarından ayrıdır; şifreler kimseye görünmez.</span>
        <div className="sp-toolbar-right"><ExportButton kind="members" /></div>
      </div>
      {!list ? <p className="wos-muted">Yükleniyor…</p> : !shown.length ? <Empty>Üye yok.</Empty> : (
        <div style={{ overflowX: 'auto' }}>
          <table className="wos-table sp-table-click">
            <thead><tr><th>Ad</th><th>E-posta</th><th>Telefon</th><th>PUBG ID</th><th>Takım</th><th>Kayıt</th><th>Son giriş</th><th>Durum</th><th /></tr></thead>
            <tbody>
              {shown.map((m) => (
                <tr key={m.id} onClick={() => setOpen(m.id)}>
                  <td><b>{m.displayName}</b></td><td>{m.email}</td><td>{m.phone || '-'}</td><td>{m.pubgId || '-'}</td><td>{m.teamCount}</td>
                  <td>{fmtDate(m.createdAt)}</td><td>{m.lastLoginAt ? fmtDate(m.lastLoginAt, true) : '-'}</td>
                  <td>{m.status === 'ACTIVE' ? <span className="badge badge-open">Aktif</span> : <span className="badge badge-rejected">Askıda</span>}</td>
                  <td style={{ textAlign: 'right' }} onClick={(e) => e.stopPropagation()}>{m.status === 'ACTIVE' ? <button className="btn-danger" onClick={() => setMemberStatus(m, 'SUSPENDED')}>Askıya al</button> : <button className="btn-secondary" onClick={() => setMemberStatus(m, 'ACTIVE')}>Yeniden aç</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {open && <MemberModal id={open} onClose={() => setOpen(null)} onChanged={() => { setOpen(null); load() }} />}
    </div>
  )
}

function MemberModal({ id, onClose, onChanged }) {
  const [m, setM] = useState(null)
  useEffect(() => { api.get(`/site-admin/members/${id}`).then((r) => setM(r.data.member)).catch((e) => { toast.error(errMsg(e)); onClose() })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])
  const logoutAll = async () => {
    try { const r = await api.post(`/site-admin/members/${id}/logout-all`); toast.success(`${r.data.count} oturum kapatıldı`); setM({ ...m, sessionCount: 0 }) } catch (e) { toast.error(errMsg(e)) }
  }
  const del = async () => {
    if (!window.confirm(`${m.email} hesabı kalıcı olarak silinsin mi? Bekleyen ve reddedilen takım başvuruları da silinir; yayındaki takımlar sitede kalır. Geri alınamaz.`)) return
    try { await api.delete(`/site-admin/members/${id}`); toast.success('Üye silindi'); onChanged() } catch (e) { toast.error(errMsg(e)) }
  }
  return (
    <Modal title={m ? m.displayName : 'Üye'} onClose={onClose} width={620}
      footer={m ? <><button className="btn-danger" onClick={del} style={{ marginRight: 'auto' }}>Hesabı sil</button><button className="btn-secondary" onClick={logoutAll} disabled={!m.sessionCount}>Tüm oturumları kapat ({m.sessionCount})</button><button className="btn-primary" onClick={onClose}>Kapat</button></> : null}>
      {!m ? <p className="wos-muted">Yükleniyor…</p> : (
        <div style={{ display: 'grid', gap: 14 }}>
          <div className="sp-kv">
            {[['E-posta', <a key="e" href={`mailto:${m.email}`}>{m.email}</a>], ['Telefon', m.phone || '-'], ['PUBG ID', m.pubgId || '-'], ['Discord', m.discord || '-'], ['Durum', m.status === 'ACTIVE' ? 'Aktif' : 'Askıda'],
              ['Kayıt', fmtDate(m.createdAt, true)], ['E-posta doğrulama', m.emailVerifiedAt ? `Doğrulandı · ${fmtDate(m.emailVerifiedAt, true)}` : 'Doğrulanmadı'], ['Son giriş', m.lastLoginAt ? fmtDate(m.lastLoginAt, true) : '-'], ['Onay metni', m.consentAt ? `${m.consentVersion || '-'} · ${fmtDate(m.consentAt, true)}` : '-']].map(([k, v]) => <div key={k}><span>{k}</span><b>{v}</b></div>)}
          </div>
          <div>
            <div style={{ fontWeight: 600, marginBottom: 6 }}>Takımları</div>
            {m.teams.length ? m.teams.map((t) => <div key={t.id} className="sp-row"><span>{t.name}{t.tag ? ` (${t.tag})` : ''}</span><span className={`badge ${TEAM_BADGE[t.status]}`}>{TEAM_STATUS[t.status]}</span></div>) : <span className="wos-muted">Takımı yok.</span>}
          </div>
        </div>
      )}
    </Modal>
  )
}

// ── Sponsorlar ───────────────────────────────────────────────────────────
export function SponsorsTab() {
  const [list, setList] = useState(null)
  const [edit, setEdit] = useState(null)
  const load = useCallback(() => { api.get('/site-admin/sponsors').then((r) => setList(r.data.sponsors)).catch((e) => { toast.error(errMsg(e)); setList([]) }) }, [])
  useEffect(() => { load() }, [load])
  const save = async () => {
    try {
      if (edit.id) await api.patch(`/site-admin/sponsors/${edit.id}`, edit)
      else await api.post('/site-admin/sponsors', edit)
      toast.success('Kaydedildi'); setEdit(null); load()
    } catch (e) { toast.error(errMsg(e)) }
  }
  const remove = async (s) => {
    if (!window.confirm(`${s.name} silinsin mi?`)) return
    try { await api.delete(`/site-admin/sponsors/${s.id}`); load() } catch (e) { toast.error(errMsg(e)) }
  }
  return (
    <div className="card" style={{ padding: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, gap: 10, flexWrap: 'wrap' }}>
        <p className="wos-muted" style={{ margin: 0 }}>Sitedeki sponsor vitrini. Yayın ekranlarındaki sponsorlar ayrıdır (R7 yayın motorunda yönetilir).</p>
        <button className="btn-primary" onClick={() => setEdit({ name: '', tier: 'GOLD', logoUrl: null, description: '', websiteUrl: '', isActive: true, sortOrder: 0 })}>+ Sponsor ekle</button>
      </div>
      {!list ? <p className="wos-muted">Yükleniyor…</p> : !list.length ? <Empty>Henüz sponsor yok.</Empty> : (
        <table className="wos-table">
          <thead><tr><th>Logo</th><th>Ad</th><th>Kademe</th><th>Sıra</th><th>Durum</th><th /></tr></thead>
          <tbody>
            {list.map((s) => (
              <tr key={s.id}>
                <td>{s.logoUrl ? <img src={s.logoUrl} alt="" style={{ height: 34, maxWidth: 90, objectFit: 'contain' }} /> : '-'}</td>
                <td>{s.name}</td><td>{TIERS[s.tier]}</td><td>{s.sortOrder}</td>
                <td>{s.isActive ? <span className="badge badge-open">Sitede</span> : <span className="badge badge-closed">Gizli</span>}</td>
                <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}><button className="btn-secondary" onClick={() => setEdit({ ...s })}>Düzenle</button> <button className="btn-danger" onClick={() => remove(s)}>Sil</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {edit && (
        <Modal title={edit.id ? `Düzenle: ${edit.name}` : 'Sponsor ekle'} onClose={() => setEdit(null)}
          footer={<><button className="btn-secondary" onClick={() => setEdit(null)}>Vazgeç</button><button className="btn-primary" onClick={save}>Kaydet</button></>}>
          <div style={{ display: 'grid', gap: 10 }}>
            <Field label="Ad"><input className="input" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} maxLength={60} /></Field>
            <Field label="Kademe"><select className="input" value={edit.tier} onChange={(e) => setEdit({ ...edit, tier: e.target.value })}>{Object.entries(TIERS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
            <Field label="Logo" hint="Şeffaf zeminli PNG önerilir"><ImageUpload square value={edit.logoUrl} onChange={(v) => setEdit({ ...edit, logoUrl: v })} /></Field>
            <Field label="Kısa tanıtım"><textarea className="input" rows={3} value={edit.description || ''} onChange={(e) => setEdit({ ...edit, description: e.target.value })} maxLength={600} /></Field>
            <Field label="Web sitesi"><input className="input" value={edit.websiteUrl || ''} onChange={(e) => setEdit({ ...edit, websiteUrl: e.target.value })} /></Field>
            <div style={{ display: 'flex', gap: 16, alignItems: 'center' }}>
              <label style={{ display: 'flex', gap: 8, fontSize: 13.5 }}><input type="checkbox" checked={!!edit.isActive} onChange={(e) => setEdit({ ...edit, isActive: e.target.checked })} /> Sitede göster</label>
              <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13.5 }}>Sıra <input className="input" style={{ width: 80 }} type="number" value={edit.sortOrder || 0} onChange={(e) => setEdit({ ...edit, sortOrder: e.target.value })} /></label>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}

// ── İçerik ───────────────────────────────────────────────────────────────
function SpCard({ title, desc, children }) {
  return <div className="card sp-card"><div className="sp-card-head"><h3>{title}</h3></div>{desc ? <p className="wos-muted sp-desc">{desc}</p> : null}<div style={{ display: 'grid', gap: 12 }}>{children}</div></div>
}
function SpSwitch({ on, onToggle, label, hint, danger }) {
  return (
    <div className="sp-switch-row">
      <button type="button" className={`sp-switch${on ? ' on' : ''}${danger ? ' danger' : ''}`} onClick={onToggle} role="switch" aria-checked={!!on} aria-label={label} />
      <span><b>{label}</b>{hint ? <small>{hint}</small> : null}</span>
    </div>
  )
}

// Site içerikleri: bölümlere ayrılmış ayarlar, kaydedilmemiş değişiklik uyarısı, yapışkan kaydet çubuğu
const CONTENT_SECTIONS = [
  ['general', 'Genel ve duyuru'], ['home', 'Ana sayfa'], ['streams', 'Turnuvalar ve yayın'], ['pages', 'Sayfa metinleri'], ['about', 'Hakkımızda'],
  ['company', 'Şirket ve iletişim'], ['sponsor', 'Sponsorluk'], ['community', 'Topluluk ve istatistik'], ['legal', 'Yasal metinler'], ['maintenance', 'Bakım modu'],
]
const PAGE_LABELS = { takimlar: 'Takımlar', oyuncular: 'Oyuncular', turnuvalar: 'Turnuvalar', takvim: 'Maç takvimi', haberler: 'Haberler', galeri: 'Galeri', sponsorlar: 'Sponsorlar', sponsorOl: 'Sponsor olun', turnuvaDuzenle: 'Turnuva düzenletin', hakkimizda: 'Hakkımızda', iletisim: 'İletişim', kayit: 'Takım kaydı' }
const HOME_LABELS = { tournaments: 'Turnuvalar', teams: 'Öne çıkan takımlar', sponsors: 'Sponsor şeridi', news: 'Son haberler', discord: 'Discord bandı', cta: 'Sponsorluk çağrısı (en alt)' }
const LEGAL_LABELS = { kvkk: 'KVKK aydınlatma metni', gizlilik: 'Gizlilik politikası', cerez: 'Çerez politikası' }

export function ContentTab({ section: initialSection }) {
  const [c, setC] = useState(null)
  const [saved, setSaved] = useState('')
  const [tournaments, setTournaments] = useState([])
  const [saving, setSaving] = useState(false)
  const [sec, setSec] = useState(initialSection && CONTENT_SECTIONS.some(([k]) => k === initialSection) ? initialSection : 'general')
  const [page, setPage] = useState('takimlar')
  const [legal, setLegal] = useState('kvkk')
  useEffect(() => { if (initialSection) setSec(initialSection) }, [initialSection])
  useEffect(() => {
    api.get('/site-admin/content').then((r) => { setC(r.data.content); setSaved(JSON.stringify(r.data.content)); setTournaments(r.data.tournaments || []) }).catch((e) => toast.error(errMsg(e)))
  }, [])
  const dirty = !!c && JSON.stringify(c) !== saved
  useEffect(() => {
    if (!dirty) return undefined
    const on = (e) => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', on)
    return () => window.removeEventListener('beforeunload', on)
  }, [dirty])
  if (!c) return <p className="wos-muted">Yükleniyor…</p>
  const set = (k, v) => setC((s) => ({ ...s, [k]: v }))
  const setPkg = (i, k, v) => set('sponsorPackages', c.sponsorPackages.map((p, j) => (j === i ? { ...p, [k]: v } : p)))
  const toggleT = (id) => set('tournamentIds', c.tournamentIds.includes(id) ? c.tournamentIds.filter((x) => x !== id) : [...c.tournamentIds, id])
  const moveT = (id, d) => { const a = [...c.tournamentIds]; const i = a.indexOf(id); const j = i + d; if (j < 0 || j >= a.length) return; [a[i], a[j]] = [a[j], a[i]]; set('tournamentIds', a) }
  const pt = c.pageTexts || {}
  const setPt = (k, v) => set('pageTexts', { ...pt, [page]: { ...(pt[page] || {}), [k]: v } })
  const save = async () => {
    setSaving(true)
    try { const r = await api.put('/site-admin/content', c); setC(r.data.content); setSaved(JSON.stringify(r.data.content)); toast.success('Site içerikleri kaydedildi') } catch (e) { toast.error(errMsg(e)) }
    setSaving(false)
  }
  const revert = () => { if (window.confirm('Kaydedilmemiş değişiklikler silinsin mi?')) setC(JSON.parse(saved)) }
  const T = (k, label, area, max, hint, ph) => <Field label={label} hint={hint}>{area ? <textarea className="input" rows={area} value={c[k] || ''} placeholder={ph} onChange={(e) => set(k, e.target.value)} maxLength={max} /> : <input className="input" value={c[k] || ''} placeholder={ph} onChange={(e) => set(k, e.target.value)} maxLength={max} />}</Field>
  const hs = { tournaments: true, teams: true, sponsors: true, news: true, discord: true, cta: true, ...(c.homeSections || {}) }
  const pageCur = pt[page] || {}

  return (
    <div className="sp-content">
      <nav className="sp-subnav" aria-label="İçerik bölümleri">
        {CONTENT_SECTIONS.map(([k, l]) => <button key={k} className={sec === k ? 'on' : ''} onClick={() => setSec(k)}>{l}{k === 'maintenance' && c.maintenanceMode ? <span className="sp-dot-red" /> : null}</button>)}
      </nav>
      <div style={{ display: 'grid', gap: 16, minWidth: 0 }}>
        {sec === 'general' && <>
          <SpCard title="Duyuru şeridi" desc="Sitenin en üstünde ince bir şerit olarak görünür. Boşsa ya da süresi geçtiyse gösterilmez.">
            {T('announcement', 'Duyuru metni', 0, 200, null, 'Ör. 4STAR Kış Kupası kayıtları açıldı!')}
            <div className="sp-grid2">
              <Field label="Tıklayınca gidilecek adres (isteğe bağlı)" hint="Site içi için /kayit gibi, dış bağlantı için https:// ile başlayın."><input className="input" value={c.announcementUrl || ''} onChange={(e) => set('announcementUrl', e.target.value)} placeholder="/kayit" maxLength={200} /></Field>
              <Field label="Bitiş zamanı (isteğe bağlı)" hint="Bu saatten sonra şerit kendiliğinden kalkar."><input className="input" type="datetime-local" value={toLocalInput(c.announcementUntil)} onChange={(e) => set('announcementUntil', e.target.value ? new Date(e.target.value).toISOString() : '')} /></Field>
            </div>
          </SpCard>
          <SpCard title="Takım kaydı">
            <SpSwitch on={c.registrationOpen !== false} onToggle={() => set('registrationOpen', c.registrationOpen === false)} label="Takım kaydı açık" hint="Kapalıyken kayıt sayfası “Kayıtlar şu an kapalı” der." />
          </SpCard>
          <SpCard title="Alt bilgi" desc="Sayfanın en altında logonun yanındaki kısa tanıtım.">
            {T('footerTagline', 'Alt bilgi yazısı', 2, 200, null, 'PUBG Mobile turnuvaları, profesyonel canlı yayın ve sponsorlu ödüller.')}
          </SpCard>
        </>}

        {sec === 'home' && <>
          <SpCard title="Giriş bölümü (hero)">
            {T('heroKicker', 'Üst küçük yazı', 0, 60)}
            {T('heroTitle', 'Büyük başlık', 0, 80)}
            {T('heroText', 'Açıklama', 3, 300)}
            {T('heroCtaLabel', 'Düğme yazısı', 0, 30, 'Düğme takım kaydı sayfasına gider.', 'Takımını kaydet')}
          </SpCard>
          <SpCard title="Tanıtım videosu" desc="MP4 ya da WEBM, en çok 60 MB. Sessiz ve döngüde oynar; 20-40 saniyelik, yatay (16:9) bir tanıtım önerilir. Yalnız hakları size ait görüntüler kullanın.">
            <VideoUpload value={c.heroVideoUrl} onChange={(v) => set('heroVideoUrl', v || '')} />
          </SpCard>
          <SpCard title="Ana sayfada gösterilecek bölümler" desc="Kapatılan bölüm ana sayfadan kalkar; içerik silinmez. Bölümler içerik yoksa zaten gizlenir.">
            <div className="sp-grid2">
              {Object.entries(HOME_LABELS).map(([k, l]) => (
                <SpSwitch key={k} on={hs[k]} onToggle={() => set('homeSections', { ...hs, [k]: !hs[k] })} label={l} />
              ))}
            </div>
          </SpCard>
          <SpCard title="Sponsorluk çağrısı (en alttaki bant)">
            {T('ctaTitle', 'Başlık', 0, 70, null, 'Markanız sahnede olsun')}
            {T('ctaText', 'Metin', 2, 200, null, 'Canlı yayın, turnuva ve sosyal medyada markanız 4STAR kitlesinin önünde.')}
            {T('ctaLabel', 'Düğme yazısı', 0, 30, null, 'Sponsor olun')}
          </SpCard>
        </>}

        {sec === 'streams' && <>
          <SpCard title="Sitede gösterilen turnuvalar" desc="Seçilen turnuvalar, sıralamaları ve canlı sonuçları sitede herkese açık görünür. Oklarla sırasını değiştirin.">
            {c.tournamentIds.length ? (
              <div className="sp-order">
                {c.tournamentIds.map((id, i) => { const t = tournaments.find((x) => x.id === id); return t ? (
                  <div key={id} className="sp-row"><b>{i + 1}.</b><span style={{ flex: 1 }}>{t.name}</span><button className="btn-secondary" disabled={i === 0} onClick={() => moveT(id, -1)} aria-label="Yukarı"><ChevronUp size={14} /></button><button className="btn-secondary" disabled={i === c.tournamentIds.length - 1} onClick={() => moveT(id, 1)} aria-label="Aşağı"><ChevronDown size={14} /></button><button className="btn-danger" onClick={() => toggleT(id)}>Kaldır</button></div>
                ) : null })}
              </div>
            ) : <p className="wos-muted" style={{ margin: 0 }}>Henüz turnuva seçilmedi.</p>}
            <div style={{ display: 'grid', gap: 6 }}>
              <div style={{ fontWeight: 600, fontSize: 13 }}>Eklenebilir turnuvalar</div>
              {tournaments.filter((t) => !c.tournamentIds.includes(t.id)).map((t) => (
                <label key={t.id} className="sp-inline"><Checkbox checked={false} onChange={() => toggleT(t.id)} /> {t.name} <span className="wos-muted">· {fmtDate(t.startDate)}</span></label>
              ))}
              {!tournaments.filter((t) => !c.tournamentIds.includes(t.id)).length ? <span className="wos-muted">Hepsi eklendi.</span> : null}
            </div>
          </SpCard>
          <SpCard title="Canlı yayın bağlantıları" desc="Turnuva sayfasında gömülü oynatıcı çıkar. YouTube, Twitch ya da Kick adresi yazın. Boşsa turnuvanın kendi yayın bağlantısı kullanılır.">
            {c.tournamentIds.length ? tournaments.filter((t) => c.tournamentIds.includes(t.id)).map((t) => (
              <Field key={t.id} label={`Yayın: ${t.name}`}><input className="input" placeholder="https://www.youtube.com/watch?v=… ya da https://kick.com/kanal" value={c.liveStreams?.[t.id] || ''} onChange={(e) => set('liveStreams', { ...(c.liveStreams || {}), [t.id]: e.target.value })} /></Field>
            )) : <span className="wos-muted">Önce yukarıdan turnuva seçin.</span>}
          </SpCard>
        </>}

        {sec === 'pages' && (
          <SpCard title="Sayfa başlıkları ve açıklamaları" desc="Her sayfanın üstündeki küçük yazı, başlık ve açıklamayı değiştirin. Boş bırakılan alan sitedeki varsayılan metni kullanır. Arama motoru açıklaması Google sonuçlarında görünen metindir.">
            <div className="sp-pills" style={{ marginBottom: 4 }}>
              {Object.entries(PAGE_LABELS).map(([k, l]) => <button key={k} className={page === k ? 'on' : ''} onClick={() => setPage(k)}>{l}{pt[k] ? ' •' : ''}</button>)}
            </div>
            <div className="sp-grid2">
              <Field label="Üst küçük yazı"><input className="input" value={pageCur.kicker || ''} maxLength={40} onChange={(e) => setPt('kicker', e.target.value)} placeholder="Varsayılan" /></Field>
              <Field label="Başlık"><input className="input" value={pageCur.title || ''} maxLength={80} onChange={(e) => setPt('title', e.target.value)} placeholder="Varsayılan" /></Field>
            </div>
            <Field label="Açıklama"><textarea className="input" rows={3} value={pageCur.lead || ''} maxLength={400} onChange={(e) => setPt('lead', e.target.value)} placeholder="Varsayılan" /></Field>
            <Field label="Arama motoru açıklaması" hint={`${(pageCur.seo || '').length}/160 karakter. 120-160 karakter idealdir.`}><textarea className="input" rows={2} value={pageCur.seo || ''} maxLength={170} onChange={(e) => setPt('seo', e.target.value)} placeholder="Varsayılan" /></Field>
            {pt[page] ? <div><button className="btn-secondary" onClick={() => { const n = { ...pt }; delete n[page]; set('pageTexts', n) }}>Bu sayfayı varsayılana döndür</button></div> : null}
          </SpCard>
        )}

        {sec === 'about' && <>
          <SpCard title="Hakkımızda">
            {T('aboutTitle', 'Başlık', 0, 60)}
            {T('aboutText', 'Metin', 8, 2000)}
          </SpCard>
          <SpCard title="Değerlerimiz kartları" desc="Hakkımızda sayfasının altındaki kartlar. Boşsa varsayılan dört kart görünür.">
            {(c.aboutValues || []).map((v, i) => (
              <div key={i} className="sp-grid-row">
                <input className="input" placeholder="Başlık" value={v.title} maxLength={50} onChange={(e) => set('aboutValues', c.aboutValues.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))} />
                <input className="input" placeholder="Kısa açıklama" value={v.text} maxLength={300} onChange={(e) => set('aboutValues', c.aboutValues.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))} />
                <button className="btn-danger" onClick={() => set('aboutValues', c.aboutValues.filter((_, j) => j !== i))}>Sil</button>
              </div>
            ))}
            {(c.aboutValues || []).length < 8 ? <div><button className="btn-secondary" onClick={() => set('aboutValues', [...(c.aboutValues || []), { title: '', text: '' }])}>+ Kart</button></div> : null}
          </SpCard>
        </>}

        {sec === 'company' && <>
          <SpCard title="Şirket bilgileri" desc="Yasal metinlerdeki yer tutucular bu bilgilerle dolar. Şirket unvanı girilene kadar yasal sayfalarda “taslak” uyarısı görünür.">
            {T('companyName', 'Şirket unvanı', 0, 120)}
            <div className="sp-grid3">
              {T('companyTaxOffice', 'Vergi dairesi', 0, 60)}
              {T('companyTaxNo', 'Vergi no (10) / TC kimlik no (11)', 0, 14)}
              {T('mersisNo', 'MERSİS no (16 hane)', 0, 20)}
            </div>
          </SpCard>
          <SpCard title="İletişim">
            <div className="sp-grid2">
              {T('contactEmail', 'E-posta', 0, 120)}
              {T('contactPhone', 'Telefon', 0, 30)}
            </div>
            {T('contactAddress', 'Adres', 2, 300)}
          </SpCard>
          <SpCard title="Sosyal medya" desc="Doldurulan hesaplar alt bilgide ve İletişim sayfasında simge olarak görünür.">
            <div className="sp-grid3">
              {Object.entries(SOCIALS).map(([k, l]) => <Field key={k} label={l}><input className="input" value={c.socials?.[k] || ''} placeholder="https://" onChange={(e) => set('socials', { ...c.socials, [k]: e.target.value })} /></Field>)}
            </div>
          </SpCard>
        </>}

        {sec === 'sponsor' && <>
          <SpCard title="Sponsorluk paketleri" desc="Fiyat yazılmaz; sitede “Teklif isteyin” düğmesi çıkar. Her satır bir madde.">
            {c.sponsorPackages.map((p, i) => (
              <div key={i} className="sp-pkg">
                <select className="input" value={p.key} onChange={(e) => setPkg(i, 'key', e.target.value)}>{Object.entries(TIERS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
                <input className="input" value={p.name} onChange={(e) => setPkg(i, 'name', e.target.value)} maxLength={40} />
                <textarea className="input" rows={4} value={p.perks.join('\n')} onChange={(e) => setPkg(i, 'perks', e.target.value.split('\n'))} />
                <button className="btn-danger" onClick={() => set('sponsorPackages', c.sponsorPackages.filter((_, j) => j !== i))}>Sil</button>
              </div>
            ))}
            {c.sponsorPackages.length < 6 ? <div><button className="btn-secondary" onClick={() => set('sponsorPackages', [...c.sponsorPackages, { key: 'SUPPORTER', name: 'Yeni paket', perks: [] }])}>+ Paket</button></div> : null}
          </SpCard>
          <SpCard title="Kitle rakamları" desc="Yalnız gerçek ve kanıtlanabilir rakamlar girin (ör. YouTube abone sayısı, son turnuvanın en yüksek eşzamanlı izleyicisi). Boşsa bölüm görünmez. Açıklamaya kaynak ve tarih yazmanız önerilir.">
            {(c.audienceStats || []).map((s, i) => (
              <div key={i} className="sp-grid-row four">
                <input className="input" placeholder="12.500" value={s.value} maxLength={20} onChange={(e) => set('audienceStats', c.audienceStats.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))} />
                <input className="input" placeholder="YouTube abonesi" value={s.label} maxLength={40} onChange={(e) => set('audienceStats', c.audienceStats.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
                <input className="input" placeholder="Kaynak ve tarih" value={s.note || ''} maxLength={80} onChange={(e) => set('audienceStats', c.audienceStats.map((x, j) => (j === i ? { ...x, note: e.target.value } : x)))} />
                <button className="btn-danger" onClick={() => set('audienceStats', c.audienceStats.filter((_, j) => j !== i))}>Sil</button>
              </div>
            ))}
            {(c.audienceStats || []).length < 6 ? <div><button className="btn-secondary" onClick={() => set('audienceStats', [...(c.audienceStats || []), { value: '', label: '', note: '' }])}>+ Rakam</button></div> : null}
          </SpCard>
        </>}

        {sec === 'community' && <>
          <SpCard title="Discord">
            {T('discordInvite', 'Davet bağlantısı', 0, 120, null, 'https://discord.gg/…')}
            <Field label="Sunucu kimliği (isteğe bağlı)" hint="Çevrimiçi kişi sayısı için. Discord → Sunucu ayarları → Sunucu bileşeni → Etkinleştir; oradaki Sunucu Kimliği."><input className="input" value={c.discordGuildId || ''} onChange={(e) => set('discordGuildId', e.target.value)} maxLength={24} /></Field>
          </SpCard>
          <SpCard title="Ziyaretçi istatistiği">
            <Field label="Google Analytics ölçüm kimliği (G-XXXXXXX)" hint="Girilirse sitede çerez onay bandı çıkar; analiz yalnız ziyaretçi kabul ederse yüklenir. Çerez politikası kendiliğinden güncellenir."><input className="input" value={c.gaMeasurementId || ''} onChange={(e) => set('gaMeasurementId', e.target.value)} maxLength={20} /></Field>
          </SpCard>
          <SpCard title="Bülten">
            <SpSwitch on={c.newsletterEnabled !== false} onToggle={() => set('newsletterEnabled', c.newsletterEnabled === false)} label="Bülten abonelik formu açık" hint="E-posta servisi kuruluysa sitenin alt kısmında görünür." />
          </SpCard>
          <SpCard title="Üye güvenliği" desc="Yeni hesaplar e-postaya giden 6 haneli kodla doğrulanır; doğrulanmayan yeni hesap 48 saatte silinir. Girişte e-posta kodu ne zaman istensin?">
            <SpSwitch on={c.loginCodeMode === 'ALWAYS'} onToggle={() => set('loginCodeMode', c.loginCodeMode === 'ALWAYS' ? 'NEW_DEVICE' : 'ALWAYS')} label="Her girişte e-posta kodu iste" hint={c.loginCodeMode === 'ALWAYS' ? 'Her girişte kod istenir (en güvenli, üyeler için daha zahmetli).' : 'Yalnız yeni ya da tanınmayan cihazdan girişte kod istenir (önerilen).'} />
          </SpCard>
          <SpCard title="Yönetim paneli güvenliği" desc="Panele tanınmayan bir cihazdan girişte, yöneticinin kayıtlı e-posta adresine 6 haneli kod gider. Kod girilmeden panel açılmaz.">
            <SpSwitch on={c.adminLoginCodeMode === 'ALWAYS'} onToggle={() => set('adminLoginCodeMode', c.adminLoginCodeMode === 'ALWAYS' ? 'NEW_DEVICE' : 'ALWAYS')} label="Panele her girişte e-posta kodu iste" hint={c.adminLoginCodeMode === 'ALWAYS' ? 'Her panel girişinde kod istenir.' : 'Yalnız yeni ya da tanınmayan cihazdan panel girişinde kod istenir (önerilen).'} />
          </SpCard>
          <SpCard title="Yönetici bildirimleri" desc="Yeni takım, sponsorluk ve turnuva başvuruları ile iletişim formu mesajları bu adrese e-postayla bildirilir. Boş bırakılırsa iletişim e-postası kullanılır.">
            <Field label="Bildirim e-postası"><input className="input" type="email" value={c.adminNotifyEmail || ''} placeholder={c.contactEmail || 'info@4staresports.com'} onChange={(e) => set('adminNotifyEmail', e.target.value)} maxLength={160} /></Field>
          </SpCard>
        </>}

        {sec === 'legal' && (<>
          <SpCard title="Yasal metinler" desc="Hukuk danışmanınızın onayladığı metni buraya yapıştırın; sitedeki taslak metnin yerine geçer ve taslak uyarısı kalkar. Boş bırakılırsa taslak metin görünür. ## ile başlayan satır başlık, - ile başlayan satır madde olur.">
            <div className="sp-pills" style={{ marginBottom: 4 }}>
              {Object.entries(LEGAL_LABELS).map(([k, l]) => <button key={k} className={legal === k ? 'on' : ''} onClick={() => setLegal(k)}>{l}{c.legalTexts?.[k] ? ' •' : ''}</button>)}
            </div>
            <textarea className="input sp-mono" rows={18} value={c.legalTexts?.[legal] || ''} maxLength={40000} placeholder="Boş: sitedeki taslak metin kullanılır." onChange={(e) => set('legalTexts', { ...(c.legalTexts || {}), [legal]: e.target.value })} />
            <span className="wos-muted">{(c.legalTexts?.[legal] || '').length.toLocaleString('tr-TR')} / 40.000 karakter</span>
          </SpCard>
          <SpCard title="KVKK metnindeki bilgiler" desc="Sitedeki taslak KVKK metninde köşeli parantezle görünen iki boşluk. Hukuk danışmanınızla belirleyip yazın; boşsa sitede [yer tutucu] görünür.">
            {T('hostingProvider', 'Barındırma sağlayıcısı ve ülkesi', false, 120, 'Sunucunun bulunduğu firma ve ülke', 'Örn. Firma adı, Türkiye')}
            {T('retentionPeriod', 'Başvuru verilerinin saklama süresi', false, 80, 'Başvuru sonuçlandıktan sonra ne kadar saklanır', 'Örn. 2 yıl')}
          </SpCard>
        </>)}

        {sec === 'maintenance' && (
          <SpCard title="Bakım modu" desc="Açıkken site ziyaretçilere yalnız bakım bilgisini gösterir; yeni üyelik, takım ve sponsor başvurusu alınmaz. Panel ve kayıtlı veriler etkilenmez. Kaydet’e basınca uygulanır.">
            <SpSwitch on={!!c.maintenanceMode} onToggle={() => set('maintenanceMode', !c.maintenanceMode)} label="Bakım modu" danger hint={c.maintenanceMode ? 'Kaydedince site kapanır.' : 'Site açık.'} />
            {T('maintenanceText', 'Ziyaretçiye gösterilecek mesaj', 3, 500, null, 'Sitemizi yeniliyoruz. Çok yakında yeniden buradayız.')}
          </SpCard>
        )}
      </div>

      <div className={`sp-savebar${dirty ? ' show' : ''}`}>
        <span>{dirty ? 'Kaydedilmemiş değişiklikler var' : 'Tüm değişiklikler kaydedildi'}</span>
        <button className="btn-secondary" onClick={revert} disabled={!dirty || saving}>Geri al</button>
        <button className="btn-primary" disabled={!dirty || saving} onClick={save}>{saving ? 'Kaydediliyor…' : 'Kaydet'}</button>
      </div>
    </div>
  )
}

// ── Video yükleme (tanıtım videosu, galeri) ─────────────────────────────
function VideoUpload({ value, onChange }) {
  const [busy, setBusy] = useState(false)
  const pick = async (file) => {
    if (!file) return
    if (file.size > 60 * 1024 * 1024) { toast.error('Video en çok 60 MB olabilir'); return }
    const fd = new FormData()
    fd.append('video', file)
    setBusy(true)
    try { const r = await api.post('/site-admin/upload-video', fd, { timeout: 10 * 60 * 1000 }); onChange(r.data.url); toast.success('Video yüklendi') } catch (e) { toast.error(errMsg(e, 'Video yüklenemedi')) }
    setBusy(false)
  }
  return (
    <div style={{ display: 'grid', gap: 8 }}>
      {value ? <video src={value} controls muted style={{ width: '100%', maxWidth: 420, borderRadius: 8, background: '#000' }} /> : null}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <label className="btn-secondary" style={{ cursor: busy ? 'wait' : 'pointer' }}>
          {busy ? 'Yükleniyor…' : value ? 'Videoyu değiştir' : 'Video yükle'}
          <input type="file" accept="video/mp4,video/webm" hidden disabled={busy} onChange={(e) => { pick(e.target.files?.[0]); e.target.value = '' }} />
        </label>
        {value ? <button type="button" className="btn-secondary" onClick={() => onChange(null)}>Kaldır</button> : null}
      </div>
    </div>
  )
}

// ── Haberler ─────────────────────────────────────────────────────────────
const toLocalInput = (d) => { if (!d) return ''; const x = new Date(d); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 16) }
export function NewsTab() {
  const [list, setList] = useState(null)
  const [edit, setEdit] = useState(null)
  const [saving, setSaving] = useState(false)
  const load = useCallback(() => { api.get('/site-admin/news').then((r) => setList(r.data.news)).catch((e) => { toast.error(errMsg(e)); setList([]) }) }, [])
  useEffect(() => { load() }, [load])
  const save = async () => {
    setSaving(true)
    const body = { title: edit.title, summary: edit.summary, body: edit.body, coverUrl: edit.coverUrl, status: edit.status, publishedAt: edit.publishedAt ? new Date(edit.publishedAt).toISOString() : null }
    try {
      if (edit.id) await api.patch(`/site-admin/news/${edit.id}`, body)
      else await api.post('/site-admin/news', body)
      toast.success(edit.status === 'PUBLISHED' ? 'Haber yayında' : 'Taslak kaydedildi'); setEdit(null); load()
    } catch (e) { toast.error(errMsg(e)) }
    setSaving(false)
  }
  const remove = async (n) => {
    if (!window.confirm(`"${n.title}" silinsin mi?`)) return
    try { await api.delete(`/site-admin/news/${n.id}`); toast.success('Silindi'); load() } catch (e) { toast.error(errMsg(e)) }
  }
  const future = (n) => n.status === 'PUBLISHED' && n.publishedAt && new Date(n.publishedAt) > new Date()
  return (
    <div className="card" style={{ padding: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, gap: 10, flexWrap: 'wrap' }}>
        <p className="wos-muted" style={{ margin: 0 }}>Sitedeki Haberler sayfası. Yayın tarihi ileri bir saat seçilirse haber o saatte kendiliğinden görünür.</p>
        <button className="btn-primary" onClick={() => setEdit({ title: '', summary: '', body: '', coverUrl: null, status: 'DRAFT', publishedAt: '' })}>+ Haber yaz</button>
      </div>
      {!list ? <p className="wos-muted">Yükleniyor…</p> : !list.length ? <Empty>Henüz haber yok.</Empty> : (
        <table className="wos-table">
          <thead><tr><th>Başlık</th><th>Durum</th><th>Yayın tarihi</th><th /></tr></thead>
          <tbody>
            {list.map((n) => (
              <tr key={n.id}>
                <td>{n.title}</td>
                <td>{n.status === 'PUBLISHED' ? (future(n) ? <span className="badge badge-upcoming">Zamanlandı</span> : <span className="badge badge-open">Yayında</span>) : <span className="badge badge-closed">Taslak</span>}</td>
                <td>{n.publishedAt ? fmtDate(n.publishedAt, true) : '—'}</td>
                <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}><button className="btn-secondary" onClick={() => setEdit({ ...n, publishedAt: toLocalInput(n.publishedAt) })}>Düzenle</button> <button className="btn-danger" onClick={() => remove(n)}>Sil</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {edit && (
        <Modal width={760} title={edit.id ? 'Haberi düzenle' : 'Haber yaz'} onClose={() => setEdit(null)}
          footer={<><button className="btn-secondary" onClick={() => setEdit(null)}>Vazgeç</button><button className="btn-primary" disabled={saving} onClick={save}>{saving ? 'Kaydediliyor…' : 'Kaydet'}</button></>}>
          <div style={{ display: 'grid', gap: 4 }}>
            <Field label="Başlık"><input className="input" value={edit.title} maxLength={140} onChange={(e) => setEdit({ ...edit, title: e.target.value })} /></Field>
            <Field label="Kısa özet" hint="Listede ve Google sonuçlarında görünür (en çok 300 karakter)"><textarea className="input" rows={2} value={edit.summary || ''} maxLength={300} onChange={(e) => setEdit({ ...edit, summary: e.target.value })} /></Field>
            <Field label="Kapak görseli" hint="Yatay (16:9) görsel önerilir"><ImageUpload value={edit.coverUrl} onChange={(v) => setEdit({ ...edit, coverUrl: v })} /></Field>
            <Field label="Metin" hint="Boş satır yeni paragraf. ## ile başlayan satır ara başlık, - ile başlayan satırlar madde olur."><textarea className="input" rows={12} value={edit.body} maxLength={20000} onChange={(e) => setEdit({ ...edit, body: e.target.value })} /></Field>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <Field label="Durum"><select className="input" value={edit.status} onChange={(e) => setEdit({ ...edit, status: e.target.value })}><option value="DRAFT">Taslak (sitede görünmez)</option><option value="PUBLISHED">Yayınla</option></select></Field>
              <Field label="Yayın tarihi" hint="Boşsa yayınlandığı an"><input className="input" type="datetime-local" value={edit.publishedAt || ''} onChange={(e) => setEdit({ ...edit, publishedAt: e.target.value })} /></Field>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}

// ── Galeri ───────────────────────────────────────────────────────────────
export function GalleryTab() {
  const [list, setList] = useState(null)
  const [tournaments, setTournaments] = useState([])
  const [add, setAdd] = useState(null)
  const load = useCallback(() => { api.get('/site-admin/gallery').then((r) => setList(r.data.items)).catch((e) => { toast.error(errMsg(e)); setList([]) }) }, [])
  useEffect(() => { load(); api.get('/site-admin/content').then((r) => setTournaments((r.data.tournaments || []).filter((t) => (r.data.content.tournamentIds || []).includes(t.id)))).catch(() => {}) }, [load])
  const save = async () => {
    try { await api.post('/site-admin/gallery', add); toast.success('Galeriye eklendi'); setAdd(null); load() } catch (e) { toast.error(errMsg(e)) }
  }
  const patch = async (it, body) => { try { await api.patch(`/site-admin/gallery/${it.id}`, body); load() } catch (e) { toast.error(errMsg(e)) } }
  const remove = async (it) => {
    if (!window.confirm('Bu öğe galeriden silinsin mi?')) return
    try { await api.delete(`/site-admin/gallery/${it.id}`); load() } catch (e) { toast.error(errMsg(e)) }
  }
  return (
    <div className="card" style={{ padding: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, gap: 10, flexWrap: 'wrap' }}>
        <p className="wos-muted" style={{ margin: 0 }}>Turnuva fotoğrafları ve kısa videolar. Yalnız hakları size ait ya da izinli görüntüler ekleyin.</p>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn-primary" onClick={() => setAdd({ kind: 'IMAGE', url: null, caption: '', tournamentId: '', sortOrder: 0 })}>+ Fotoğraf</button>
          <button className="btn-secondary" onClick={() => setAdd({ kind: 'VIDEO', url: null, caption: '', tournamentId: '', sortOrder: 0 })}>+ Video</button>
        </div>
      </div>
      {!list ? <p className="wos-muted">Yükleniyor…</p> : !list.length ? <Empty>Galeri boş.</Empty> : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 12 }}>
          {list.map((it) => (
            <div key={it.id} className="card" style={{ padding: 8, display: 'grid', gap: 6 }}>
              {it.kind === 'VIDEO' ? <video src={it.url} muted controls style={{ width: '100%', aspectRatio: '4/3', objectFit: 'cover', background: '#000' }} /> : <img src={it.url} alt="" style={{ width: '100%', aspectRatio: '4/3', objectFit: 'cover' }} />}
              <input className="input" defaultValue={it.caption || ''} placeholder="Açıklama" maxLength={160} onBlur={(e) => e.target.value !== (it.caption || '') && patch(it, { caption: e.target.value })} />
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <input className="input" type="number" style={{ width: 70 }} defaultValue={it.sortOrder} title="Sıra" onBlur={(e) => Number(e.target.value) !== it.sortOrder && patch(it, { sortOrder: Number(e.target.value) || 0 })} />
                <button className="btn-danger" style={{ marginLeft: 'auto' }} onClick={() => remove(it)}>Sil</button>
              </div>
            </div>
          ))}
        </div>
      )}
      {add && (
        <Modal title={add.kind === 'VIDEO' ? 'Galeriye video ekle' : 'Galeriye fotoğraf ekle'} onClose={() => setAdd(null)}
          footer={<><button className="btn-secondary" onClick={() => setAdd(null)}>Vazgeç</button><button className="btn-primary" disabled={!add.url} onClick={save}>Ekle</button></>}>
          <div style={{ display: 'grid', gap: 4 }}>
            <Field label={add.kind === 'VIDEO' ? 'Video (MP4/WEBM, en çok 60 MB)' : 'Fotoğraf'}>
              {add.kind === 'VIDEO' ? <VideoUpload value={add.url} onChange={(v) => setAdd({ ...add, url: v })} /> : <ImageUpload value={add.url} onChange={(v) => setAdd({ ...add, url: v })} />}
            </Field>
            <Field label="Açıklama"><input className="input" value={add.caption} maxLength={160} onChange={(e) => setAdd({ ...add, caption: e.target.value })} /></Field>
            <Field label="Turnuva (isteğe bağlı)"><select className="input" value={add.tournamentId} onChange={(e) => setAdd({ ...add, tournamentId: e.target.value })}><option value="">—</option>{tournaments.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></Field>
          </div>
        </Modal>
      )}
    </div>
  )
}

// ── Bülten ───────────────────────────────────────────────────────────────
export function NewsletterTab() {
  const [d, setD] = useState(null)
  const [mail, setMail] = useState(null)
  const [f, setF] = useState({ subject: '', body: '' })
  const [busy, setBusy] = useState(false)
  const load = useCallback(() => { api.get('/site-admin/subscribers').then((r) => setD(r.data)).catch((e) => toast.error(errMsg(e))) }, [])
  useEffect(() => { load() }, [load])
  const check = async () => { setMail('…'); try { const r = await api.get('/site-admin/mail-status'); setMail(r.data.mail) } catch (e) { setMail({ ok: false, error: errMsg(e) }) } }
  const send = async () => {
    const n = d?.counts?.CONFIRMED || 0
    if (!window.confirm(`Bülten ${n} onaylı aboneye gönderilsin mi? Gönderim geri alınamaz.`)) return
    setBusy(true)
    try { const r = await api.post('/site-admin/newsletter/send', f); toast.success(`Gönderim başladı (${r.data.total} alıcı)`); setF({ subject: '', body: '' }); setTimeout(load, 3000) } catch (e) { toast.error(errMsg(e)) }
    setBusy(false)
  }
  if (!d) return <p className="wos-muted">Yükleniyor…</p>
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div className="card" style={{ padding: 16, display: 'grid', gap: 10 }}>
        <h3 style={{ margin: 0 }}>E-posta servisi</h3>
        {d.mailConfigured ? <p style={{ margin: 0 }}>SMTP ayarları girilmiş. <button className="btn-secondary" onClick={check}>Bağlantıyı dene</button> {mail && mail !== '…' ? (mail.ok ? <span className="badge badge-open">Bağlantı başarılı</span> : <span className="badge badge-rejected">Bağlanamadı{mail.error ? `: ${mail.error}` : ''}</span>) : mail === '…' ? 'Deneniyor…' : null}</p> : (
          <p className="wos-muted" style={{ margin: 0 }}>E-posta servisi kurulu değil; şifre sıfırlama ve bülten kapalı. Sunucunun .env dosyasına SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS ve MAIL_FROM eklenip sunucu yeniden başlatılmalı (Brevo, Resend, Yandex ya da kurumsal e-posta sağlayıcınızın SMTP bilgileri).</p>
        )}
      </div>
      <div className="card" style={{ padding: 16, display: 'grid', gap: 10 }}>
        <div className="sp-card-head"><h3>Aboneler</h3>{d.counts.CONFIRMED ? <ExportButton kind="subscribers" /> : null}</div>
        <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap' }}>
          <span>Onaylı: <b>{d.counts.CONFIRMED || 0}</b></span>
          <span className="wos-muted">Onay bekleyen: {d.counts.PENDING || 0}</span>
          <span className="wos-muted">Ayrılan: {d.counts.UNSUBSCRIBED || 0}</span>
        </div>
        {d.subscribers.length ? (
          <details><summary style={{ cursor: 'pointer' }}>Onaylı aboneleri göster</summary>
            <table className="wos-table" style={{ marginTop: 8 }}><thead><tr><th>E-posta</th><th>Onay tarihi</th></tr></thead>
              <tbody>{d.subscribers.map((s) => <tr key={s.id}><td>{s.email}</td><td>{fmtDate(s.confirmedAt, true)}</td></tr>)}</tbody></table>
          </details>
        ) : null}
      </div>
      <div className="card" style={{ padding: 16, display: 'grid', gap: 4 }}>
        <h3 style={{ margin: '0 0 8px' }}>Bülten gönder</h3>
        <Field label="Konu"><input className="input" value={f.subject} maxLength={140} onChange={(e) => setF({ ...f, subject: e.target.value })} /></Field>
        <Field label="Metin" hint="Boş satır yeni paragraf. Her e-postanın altına abonelikten çıkma bağlantısı kendiliğinden eklenir."><textarea className="input" rows={10} value={f.body} maxLength={8000} onChange={(e) => setF({ ...f, body: e.target.value })} /></Field>
        <div><button className="btn-primary" disabled={busy || !d.mailConfigured || !f.subject.trim() || !f.body.trim() || !(d.counts.CONFIRMED > 0)} onClick={send}>{busy ? 'Gönderiliyor…' : 'Gönder'}</button></div>
      </div>
      {d.sent.length ? (
        <div className="card" style={{ padding: 16 }}>
          <h3 style={{ margin: '0 0 8px' }}>Gönderilenler</h3>
          <table className="wos-table"><thead><tr><th>Konu</th><th>Tarih</th><th>Başarılı</th><th>Başarısız</th></tr></thead>
            <tbody>{d.sent.map((s) => <tr key={s.id}><td>{s.subject}</td><td>{fmtDate(s.createdAt, true)}</td><td>{s.sentCount}</td><td>{s.failCount}</td></tr>)}</tbody></table>
        </div>
      ) : null}
    </div>
  )
}
