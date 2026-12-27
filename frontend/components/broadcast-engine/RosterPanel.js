import { brandColor } from '../../lib/brand'
import { useState, useEffect, useMemo, useRef } from 'react'
import api from '../../lib/api'
import toast from 'react-hot-toast'
import { btnSm, label, section, h2, resolveImg } from './styles'
import CountryFlag, { COUNTRIES } from '../broadcast/CountryFlag'
import { buildXlsx, downloadBlob } from '../../lib/xlsxExport'

// 2026-12-15 — Kadro düzenleme (kullanıcı: "takımların ismi, logosu değiştirilebilsin;
// oyuncuya başka oyuncu atanabilsin; siteye hiç kayıt olmamışlarla, sıfırdan,
// yalnız yayın motorunu kullanabilelim"). Sunucu kuralları lib/broadcastRoster.js:
// puanı olan oyuncu/takım silinemez, kesinleşmiş maçtan takım çıkarılamaz.
// Site takım kaydına hiç yazılmaz — burada değişen yalnız yayındaki görünüm.

const errMsg = (e) => e.response?.data?.message || 'İşlem yapılamadı'
const mini = { ...btnSm, padding: '4px 9px', fontSize: 11 }
const chip = (bg, fg) => ({ fontSize: 10, fontWeight: 700, padding: '2px 7px', borderRadius: 999, background: bg, color: fg, whiteSpace: 'nowrap' })

async function uploadImage(matchId, file, kind = 'TEAM_LOGO') {
  const fd = new FormData()
  fd.append('kind', kind) // 2026-12-15 — TEAM_LOGO kütüphaneye girer
  fd.append('name', file.name || '')
  fd.append('image', file)
  const r = await api.post(`/broadcast/matches/${matchId}/roster/image`, fd)
  return r.data.url
}

// 2026-12-15 (e1) — logo kütüphanesi: daha önce yüklenen takım logoları tekrar seçilir
function LogoLibrary({ matchId, onPick, onClose }) {
  const [logos, setLogos] = useState(null)
  const [q, setQ] = useState('')
  const load = async (query = q) => {
    try { const r = await api.get(`/broadcast/matches/${matchId}/logo-library`, { params: { q: query || undefined } }); setLogos(r.data.logos || []) } catch (e) { setLogos([]); toast.error(errMsg(e)) }
  }
  useEffect(() => { load('') }, [matchId]) // eslint-disable-line react-hooks/exhaustive-deps
  const remove = async (l) => {
    if (!window.confirm(`"${l.name}" kütüphaneden kaldırılsın mı? (Kullanan takım varsa logosu yerinde kalır.)`)) return
    try { await api.delete(`/broadcast/matches/${matchId}/logo-library/${l.id}`); load() } catch (e) { toast.error(errMsg(e)) }
  }
  const rename = async (l) => {
    const name = window.prompt('Logo adı', l.name)
    if (!name || name === l.name) return
    try { await api.patch(`/broadcast/matches/${matchId}/logo-library/${l.id}`, { name }); load() } catch (e) { toast.error(errMsg(e)) }
  }
  return (
    <div role="dialog" aria-label="Logo kütüphanesi" style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', zIndex: 1000, display: 'grid', placeItems: 'center', padding: 16 }} onClick={onClose}>
      <div className="card" style={{ width: 'min(720px, 100%)', maxHeight: '80vh', overflow: 'auto', padding: 16 }} onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 10 }}>
          <b style={{ flex: 1 }}>Logo kütüphanesi</b>
          <input className="input" placeholder="Ara" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') load() }} style={{ width: 180, padding: '5px 8px', fontSize: 12 }} />
          <button className="btn-secondary" style={mini} onClick={onClose}>Kapat</button>
        </div>
        {logos === null && <p style={{ fontSize: 12, color: '#8E8EA8' }}>Yükleniyor…</p>}
        {logos?.length === 0 && <p style={{ fontSize: 12, color: '#8E8EA8' }}>Henüz yüklenmiş logo yok. Takım kartındaki logo kutusundan yükledikleriniz burada birikir.</p>}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(110px, 1fr))', gap: 10 }}>
          {(logos || []).map((l) => (
            <div key={l.id} data-logo-id={l.id} style={{ border: '1px solid #2C2B2A', borderRadius: 8, padding: 8, background: '#0D0D14', display: 'grid', gap: 6 }}>
              <button type="button" onClick={() => onPick(l.url)} title="Bu logoyu kullan" style={{ height: 80, background: 'transparent', border: 'none', cursor: 'pointer', padding: 0 }}>
                <img src={resolveImg(l.url)} alt="" style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
              </button>
              <span style={{ fontSize: 11, color: '#C9C9DA', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={l.name}>{l.name}</span>
              <div style={{ display: 'flex', gap: 4 }}>
                <button type="button" className="btn-secondary" style={{ ...mini, flex: 1 }} onClick={() => rename(l)}>Ad</button>
                <button type="button" className="btn-secondary" style={{ ...mini, flex: 1, color: '#FF6B8B' }} onClick={() => remove(l)}>Kaldır</button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

function LogoPicker({ matchId, value, onChange, size = 44 }) {
  const ref = useRef(null)
  const [busy, setBusy] = useState(false)
  const [lib, setLib] = useState(false)
  const pick = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setBusy(true)
    try { onChange(await uploadImage(matchId, file)) } catch (err) { toast.error(errMsg(err)) }
    setBusy(false)
  }
  const src = resolveImg(value)
  return (
    <div style={{ display: 'grid', gap: 3, justifyItems: 'center', flexShrink: 0 }}>
      <button type="button" title="Logo yükle" onClick={() => ref.current?.click()} disabled={busy}
        style={{ width: size, height: size, borderRadius: 8, border: '1px dashed #3A3A42', background: '#0D0D14', display: 'grid', placeItems: 'center', cursor: 'pointer', padding: 0, overflow: 'hidden' }}>
        {src ? <img src={src} alt="" style={{ width: '100%', height: '100%', objectFit: 'contain' }} /> : <span style={{ fontSize: 10, color: '#8E8EA8' }}>{busy ? '...' : 'Logo'}</span>}
        <input ref={ref} type="file" accept="image/png,image/jpeg,image/webp" style={{ display: 'none' }} onChange={pick} />
      </button>
      <button type="button" onClick={() => setLib(true)} style={{ background: 'none', border: 'none', color: '#38BDF8', fontSize: 10, cursor: 'pointer', padding: 0 }}>kütüphane</button>
      {lib && <LogoLibrary matchId={matchId} onClose={() => setLib(false)} onPick={(url) => { onChange(url); setLib(false) }} />}
    </div>
  )
}

// 2026-12-15 (g9) — oyuncu fotoğrafı (WWCD / MVP / en çok eleyen ekranlarında)
function PhotoPicker({ matchId, player, onDone }) {
  const ref = useRef(null)
  const [busy, setBusy] = useState(false)
  const pick = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setBusy(true)
    try {
      const url = await uploadImage(matchId, file, 'PLAYER_PHOTO')
      await api.patch(`/broadcast/matches/${matchId}/players/${player.id}`, { photoUrl: url })
      toast.success(`${player.nickname}: fotoğraf eklendi`); onDone()
    } catch (err) { toast.error(errMsg(err)) }
    setBusy(false)
  }
  const clear = async () => {
    try { await api.patch(`/broadcast/matches/${matchId}/players/${player.id}`, { photoUrl: null }); onDone() } catch (err) { toast.error(errMsg(err)) }
  }
  const own = player.photoUrl
  const src = resolveImg(own)
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}>
      <button type="button" title={own ? 'Fotoğrafı değiştir' : 'Oyuncu fotoğrafı yükle'} onClick={() => ref.current?.click()} disabled={busy}
        style={{ width: 28, height: 32, borderRadius: 5, border: '1px dashed #3A3A42', background: '#0D0D14', padding: 0, overflow: 'hidden', cursor: 'pointer', display: 'grid', placeItems: 'center' }}>
        {src ? <img src={src} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: 'top' }} /> : <span style={{ fontSize: 9, color: '#8E8EA8' }}>{busy ? '…' : 'Foto'}</span>}
        <input ref={ref} type="file" accept="image/png,image/jpeg,image/webp" style={{ display: 'none' }} onChange={pick} />
      </button>
      {own && <button type="button" title="Fotoğrafı kaldır" onClick={clear} style={{ background: 'none', border: 'none', color: '#8E8EA8', fontSize: 11, cursor: 'pointer', padding: '0 2px' }}>×</button>}
    </span>
  )
}

function TeamCard({ matchId, tournamentId, team, players, allTeams, onDone, locked }) {
  // 2026-12-15 (e4) — kayıtsız takımı siteye davet: 7 gün geçerli link; takımın sahibi/kaptanı
  // kabul edince bu yayın takımı kendi site takımına bağlanır (puanlar korunur).
  const [invite, setInvite] = useState(null)
  const makeInvite = async () => {
    try {
      const r = await api.post(`/broadcast/tournaments/${tournamentId}/guest-teams/${team.teamId}/invite`)
      setInvite(r.data)
      navigator.clipboard?.writeText(r.data.url).catch(() => {})
      toast.success('Davet linki kopyalandı (7 gün geçerli)')
    } catch (e) { toast.error(errMsg(e)) }
  }
  const [f, setF] = useState(null)
  const [allMatches, setAllMatches] = useState(true)
  const [newNick, setNewNick] = useState('')
  const [editNick, setEditNick] = useState({})
  const form = f || { name: team.teamName || '', tag: team.tag || '', logoUrl: team.logo || '', slotNo: team.slotNo || '', countryCode: team.countryCode || '', colorHex: team.color || '' }
  const dirty = !!f
  const set = (k, v) => setF({ ...form, [k]: v })

  const save = async () => {
    try {
      const r = await api.patch(`/broadcast/matches/${matchId}/teams/${team.id}`, {
        name: form.name, tag: form.tag, logoUrl: form.logoUrl || null, slotNo: form.slotNo === '' ? undefined : Number(form.slotNo), allMatches,
        countryCode: form.countryCode || '', colorHex: form.colorHex || null,
      })
      toast.success(r.data.changedMatches > 1 ? `Kaydedildi (${r.data.changedMatches} maçta)` : 'Kaydedildi')
      setF(null); onDone()
    } catch (e) { toast.error(errMsg(e)) }
  }
  const remove = async () => {
    if (!window.confirm(`"${team.teamName}" bu maçtan çıkarılsın mı? (Oyuncuları da silinir.)`)) return
    try { await api.delete(`/broadcast/matches/${matchId}/teams/${team.id}`); toast.success('Takım çıkarıldı'); onDone() } catch (e) { toast.error(errMsg(e)) }
  }
  const addPlayer = async () => {
    if (!newNick.trim()) return
    try { await api.post(`/broadcast/matches/${matchId}/teams/${team.id}/players`, { nickname: newNick.trim() }); setNewNick(''); onDone() } catch (e) { toast.error(errMsg(e)) }
  }
  const renamePlayer = async (p) => {
    const nickname = (editNick[p.id] ?? '').trim()
    if (!nickname || nickname === p.nickname) return setEditNick((s) => { const n = { ...s }; delete n[p.id]; return n })
    try {
      await api.patch(`/broadcast/matches/${matchId}/players/${p.id}`, { nickname })
      toast.success(`${p.nickname} → ${nickname}`)
      setEditNick((s) => { const n = { ...s }; delete n[p.id]; return n }); onDone()
    } catch (e) { toast.error(errMsg(e)) }
  }
  const movePlayer = async (p, matchTeamId) => {
    if (!matchTeamId) return
    try { await api.patch(`/broadcast/matches/${matchId}/players/${p.id}`, { matchTeamId }); toast.success('Oyuncu taşındı'); onDone() } catch (e) { toast.error(errMsg(e)) }
  }
  const removePlayer = async (p) => {
    if (!window.confirm(`${p.nickname} silinsin mi?`)) return
    try { await api.delete(`/broadcast/matches/${matchId}/players/${p.id}`); onDone() } catch (e) { toast.error(errMsg(e)) }
  }

  return (
    <div data-roster-slot={team.slotNo} style={{ border: '1px solid #2C2B2A', borderRadius: 10, padding: 12, background: '#101019' }}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <LogoPicker matchId={matchId} value={form.logoUrl} onChange={(url) => set('logoUrl', url)} />
        <div style={{ width: 58 }}>
          <label style={{ ...label, fontSize: 10 }}>No</label>
          <input className="input" type="number" min={1} max={64} value={form.slotNo} onChange={(e) => set('slotNo', e.target.value)} style={{ width: '100%', padding: '6px 8px' }} />
        </div>
        <div style={{ flex: '1 1 180px', minWidth: 0 }}>
          <label style={{ ...label, fontSize: 10 }}>Takım adı</label>
          <input className="input" value={form.name} onChange={(e) => set('name', e.target.value)} style={{ width: '100%', padding: '6px 8px' }} />
        </div>
        <div style={{ width: 90 }}>
          <label style={{ ...label, fontSize: 10 }}>Etiket</label>
          <input className="input" value={form.tag} maxLength={12} onChange={(e) => set('tag', e.target.value)} style={{ width: '100%', padding: '6px 8px' }} />
        </div>
        <span style={team.guest ? chip('rgba(255,255,255,0.08)', '#C9C9DA') : chip('rgba(0,199,118,0.12)', '#00C776')}>{team.guest ? 'Kayıtsız takım' : 'Site takımı'}</span>
        {team.guest && tournamentId && <button type="button" className="btn-secondary" data-invite-guest style={{ fontSize: 11, padding: '4px 10px' }} onClick={makeInvite}>Siteye davet et</button>}
      </div>
      {invite && (
        <div data-invite-url style={{ marginTop: 6, fontSize: 11, color: '#C8C8DC', display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
          <span>Davet linki (takım sahibine/kaptanına gönderin, {new Date(invite.expiresAt).toLocaleDateString('tr-TR')} tarihine kadar):</span>
          <code style={{ background: '#0A0A12', padding: '2px 6px', borderRadius: 4, wordBreak: 'break-all' }}>{invite.url}</code>
        </div>
      )}
      {/* 2026-12-15 — ülke bayrağı (g10) + takım rengi (e2: yayın + PCOB paketi) */}
      <div style={{ display: 'flex', gap: 10, alignItems: 'flex-end', marginTop: 8, flexWrap: 'wrap' }}>
        <div style={{ flex: '1 1 170px' }}>
          <label style={{ ...label, fontSize: 10 }}>Ülke</label>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <CountryFlag code={form.countryCode} height={16} />
            <select className="input" value={form.countryCode} onChange={(e) => set('countryCode', e.target.value)} style={{ flex: 1, padding: '5px 6px', fontSize: 12 }}>
              <option value="">Bayrak yok</option>
              {COUNTRIES.map(([c, n]) => <option key={c} value={c}>{n}</option>)}
            </select>
          </div>
        </div>
        <div>
          <label style={{ ...label, fontSize: 10 }}>Takım rengi</label>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <input type="color" value={form.colorHex || brandColor()} onChange={(e) => set('colorHex', e.target.value.toUpperCase())} style={{ width: 38, height: 30, padding: 0, border: '1px solid #3A3A42', background: 'transparent', cursor: 'pointer' }} />
            {form.colorHex ? <button type="button" className="btn-secondary" style={mini} onClick={() => set('colorHex', '')}>Renksiz</button> : <span style={{ fontSize: 11, color: '#8E8EA8' }}>seçilmedi</span>}
          </div>
        </div>
      </div>
      {dirty && (
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginTop: 8, flexWrap: 'wrap' }}>
          <label style={{ fontSize: 11, color: '#C9C9DA', display: 'flex', gap: 6, alignItems: 'center' }}>
            <input type="checkbox" checked={allMatches} onChange={(e) => setAllMatches(e.target.checked)} />
            Ad/etiket/logo turnuvanın bütün maçlarında değişsin
          </label>
          <button className="btn-primary" style={mini} onClick={save}>Kaydet</button>
          <button className="btn-secondary" style={mini} onClick={() => setF(null)}>Vazgeç</button>
        </div>
      )}

      <div style={{ marginTop: 10, display: 'grid', gap: 6 }}>
        {players.map((p) => (
          <div key={p.id} style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
            <PhotoPicker matchId={matchId} player={p} onDone={onDone} />
            <input className="input" lang="en" value={editNick[p.id] ?? p.nickname}
              onChange={(e) => setEditNick((s) => ({ ...s, [p.id]: e.target.value }))}
              onKeyDown={(e) => { if (e.key === 'Enter') renamePlayer(p) }}
              style={{ flex: '1 1 140px', minWidth: 0, padding: '5px 8px', fontSize: 12 }} />
            {editNick[p.id] !== undefined && editNick[p.id] !== p.nickname && <button className="btn-primary" style={mini} onClick={() => renamePlayer(p)}>Ata</button>}
            {p.kills > 0 && <span style={chip('rgba(255,59,107,0.12)', '#FF6B8B')}>{p.kills} kill</span>}
            {p.linked && <span style={chip('rgba(0,199,118,0.10)', '#00C776')} title="Sitedeki bir hesaba bağlı; adı değişirse bağ kalkar">hesaplı</span>}
            <select className="input" value="" disabled={locked} onChange={(e) => movePlayer(p, e.target.value)} style={{ width: 120, padding: '5px 6px', fontSize: 11 }} title="Başka takıma taşı">
              <option value="">Taşı…</option>
              {allTeams.filter((t) => t.id !== team.id).map((t) => <option key={t.id} value={t.id}>{t.slotNo ? `${t.slotNo}. ` : ''}{t.teamName}</option>)}
            </select>
            <button className="btn-secondary" style={{ ...mini, color: '#FF6B8B' }} onClick={() => removePlayer(p)} title="Oyuncuyu sil">Sil</button>
          </div>
        ))}
        <div style={{ display: 'flex', gap: 6 }}>
          <input className="input" placeholder="Yeni oyuncu adı (oyundaki gibi)" value={newNick} onChange={(e) => setNewNick(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') addPlayer() }} style={{ flex: 1, padding: '5px 8px', fontSize: 12 }} />
          <button className="btn-secondary" style={mini} onClick={addPlayer}>Oyuncu ekle</button>
        </div>
      </div>
      <div style={{ marginTop: 10, textAlign: 'right' }}>
        <button className="btn-secondary" style={{ ...mini, color: '#FF6B8B' }} disabled={locked} onClick={remove}>Takımı maçtan çıkar</button>
      </div>
    </div>
  )
}

export default function RosterPanel({ matchId, matchState, reloadMatch, siteTeams = [] }) {
  const [siteTeamId, setSiteTeamId] = useState('')
  const [siteSlot, setSiteSlot] = useState('')
  const [guestTeams, setGuestTeams] = useState([])
  const [form, setForm] = useState({ name: '', tag: '', slotNo: '', logoUrl: '', players: '' })
  const [reuseId, setReuseId] = useState('')
  const [reuseSlot, setReuseSlot] = useState('')
  const [bulk, setBulk] = useState('')
  const [busy, setBusy] = useState(false)

  const teams = useMemo(() => [...(matchState?.teams || [])].sort((a, b) => (a.slotNo || 99) - (b.slotNo || 99) || String(a.teamName).localeCompare(String(b.teamName))), [matchState])
  const playersOf = (id) => (matchState?.players || []).filter((p) => p.teamId === id)
  const locked = ['FINALIZING', 'FINALIZED', 'CANCELLED'].includes(matchState?.status)
  const nextSlot = useMemo(() => { const used = new Set(teams.map((t) => t.slotNo)); let n = 1; while (used.has(n)) n++; return n }, [teams])

  const loadGuests = async () => {
    if (!matchId) return
    try { const r = await api.get(`/broadcast/matches/${matchId}/guest-teams`); setGuestTeams(r.data.guestTeams || []) } catch (e) {}
  }
  useEffect(() => { loadGuests() }, [matchId]) // eslint-disable-line react-hooks/exhaustive-deps
  const done = () => { reloadMatch?.(); loadGuests() }

  const addGuest = async () => {
    if (!form.name.trim()) return toast.error('Takım adı girin')
    setBusy(true)
    try {
      await api.post(`/broadcast/matches/${matchId}/guest-teams`, {
        name: form.name, tag: form.tag, logoUrl: form.logoUrl || null, slotNo: form.slotNo || nextSlot,
        players: form.players.split(',').map((x) => x.trim()).filter(Boolean),
      })
      toast.success('Takım eklendi')
      setForm({ name: '', tag: '', slotNo: '', logoUrl: '', players: '' }); done()
    } catch (e) { toast.error(errMsg(e)) }
    setBusy(false)
  }
  const reuse = async () => {
    if (!reuseId) return
    try { await api.post(`/broadcast/matches/${matchId}/guest-teams`, { guestTeamId: reuseId, slotNo: reuseSlot || nextSlot }); setReuseId(''); setReuseSlot(''); toast.success('Takım eklendi'); done() } catch (e) { toast.error(errMsg(e)) }
  }
  const bulkAdd = async () => {
    if (!bulk.trim()) return
    setBusy(true)
    try {
      const r = await api.post(`/broadcast/matches/${matchId}/guest-teams/bulk`, { text: bulk })
      toast.success(`${r.data.added.length} takım eklendi`)
      if (r.data.skipped.length) toast.error(r.data.skipped.slice(0, 3).join('\n'), { duration: 8000 })
      setBulk(''); done()
    } catch (e) { toast.error(errMsg(e)) }
    setBusy(false)
  }
  const clearAll = async () => {
    const typed = window.prompt('Bu maçtaki BÜTÜN takımlar ve oyuncular silinecek (yalnız maçta hiç puan yoksa). Onay için TEMIZLE yazın:')
    if (typed === null) return
    try { const r = await api.post(`/broadcast/matches/${matchId}/roster/clear`, { confirm: typed.trim() }); toast.success(`${r.data.removedTeams} takım silindi`); done() } catch (e) { toast.error(errMsg(e)) }
  }

  // 2026-12-15 (f6) — siteye kayıtlı takım da buradan eklenir (eski ayrı ekleme yerleri kaldırıldı)
  const addSiteTeam = async () => {
    if (!siteTeamId) return toast.error('Takım seçin')
    try {
      await api.post(`/broadcast/matches/${matchId}/teams`, { teamId: siteTeamId, slotNo: siteSlot ? Number(siteSlot) : nextSlot })
      toast.success('Takım eklendi'); setSiteTeamId(''); setSiteSlot(''); done()
    } catch (e) { toast.error(errMsg(e)) }
  }

  // 2026-12-15 (e3) — Excel'e aktar: takımlar + oyuncular (iki sayfa)
  const exportExcel = () => {
    const cname = Object.fromEntries(COUNTRIES)
    const teamRows = [['No', 'Takım', 'Etiket', 'Ülke', 'Renk', 'Tür', 'Kill', 'Sıra', 'Puan', 'Oyuncu sayısı']]
    for (const t of teams) {
      teamRows.push([t.slotNo ?? '', t.teamName || '', t.tag || '', t.countryCode ? (cname[t.countryCode] || t.countryCode) : '', t.color || '', t.guest ? 'Kayıtsız' : 'Site takımı', t.kills ?? 0, t.placement ?? '', t.totalPoints ?? 0, playersOf(t.id).length])
    }
    const playerRows = [['Takım No', 'Takım', 'Oyuncu', 'Kill', 'Düşürme', 'Hasar', 'Alınan hasar', 'Asist', 'Durum', 'Site hesabı']]
    for (const t of teams) {
      for (const p of playersOf(t.id)) playerRows.push([t.slotNo ?? '', t.teamName || '', p.nickname, p.kills ?? 0, p.knocks ?? 0, p.damage ?? 0, p.damageTaken ?? 0, p.assists ?? 0, p.aliveStatus || '', p.linked ? 'Evet' : 'Hayır'])
    }
    const no = matchState?.matchNo ? `mac-${matchState.matchNo}` : 'mac'
    downloadBlob(buildXlsx([{ name: 'Takımlar', rows: teamRows }, { name: 'Oyuncular', rows: playerRows }]), `kadro-${no}.xlsx`)
  }

  if (!matchId) return null
  const inMatch = new Set(teams.map((t) => t.teamId))
  const addableSite = (siteTeams || []).filter((t) => !inMatch.has(t.id))
  const reusable = guestTeams.filter((g) => !inMatch.has(g.id))

  return (
    <>
      <div className="card" style={section}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <p style={{ ...h2, flex: 1 }}>Takımlar ve oyuncular</p>
          <button className="btn-secondary" style={mini} disabled={!teams.length} onClick={exportExcel}>Excel&apos;e aktar</button>
        </div>
        <p style={{ fontSize: 12, color: '#9999BB', marginTop: -6, marginBottom: 12, lineHeight: 1.5 }}>
          Logoya tıklayıp yükleyin; ad, etiket ve numarayı değiştirince Kaydet çıkar. &quot;No&quot; oyundaki takım numarasıdır (gözlemci ve PCOB logo paketi bununla eşler).
          Oyuncunun adını değiştirip Ata dersiniz, yerine başka kişi geçer. Siteye kayıtlı olmak gerekmez. Puanı olan oyuncu ya da takım silinemez, yalnız adı düzeltilir.
        </p>
        {locked && <p style={{ fontSize: 12, color: '#F6C400', marginBottom: 10 }}>Bu maç kesinleşmiş: ad ve logo düzeltilebilir, takım çıkarılamaz.</p>}
        {teams.length === 0 && <p style={{ fontSize: 12, color: '#8E8EA8' }}>Bu maçta henüz takım yok. Aşağıdan ekleyin.</p>}
        <div style={{ display: 'grid', gap: 10, gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 420px), 1fr))' }}>
          {teams.map((t) => <TeamCard key={`${t.id}-${t.teamName}-${t.logo}-${t.slotNo}-${t.tag}-${t.countryCode}-${t.color}`} matchId={matchId} tournamentId={matchState?.tournamentId} team={t} players={playersOf(t.id)} allTeams={teams} onDone={done} locked={locked} />)}
        </div>
      </div>

      {addableSite.length > 0 && (
        <div className="card" style={section}>
          <p style={h2}>Siteye kayıtlı takım ekle</p>
          <p style={{ fontSize: 12, color: '#9999BB', marginTop: -6, marginBottom: 12 }}>Turnuvaya kayıtlı takımlar. Eklenince oyuncularını yukarıdaki karttan girersiniz.</p>
          <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end', flexWrap: 'wrap' }}>
            <div><label style={label}>Takım</label>
              <select className="input" value={siteTeamId} onChange={(e) => setSiteTeamId(e.target.value)} style={{ width: 260 }}>
                <option value="">— takım seç —</option>
                {addableSite.map((t) => <option key={t.id} value={t.id}>{t.tag ? `${t.tag} · ` : ''}{t.name}</option>)}
              </select>
            </div>
            <div style={{ width: 70 }}><label style={label}>No</label><input className="input" type="number" placeholder={String(nextSlot)} value={siteSlot} onChange={(e) => setSiteSlot(e.target.value)} style={{ width: '100%' }} /></div>
            <button className="btn-primary" style={btnSm} onClick={addSiteTeam}>Maça ekle</button>
          </div>
        </div>
      )}

      <div className="card" style={section}>
        <p style={h2}>Kayıtsız takım ekle</p>
        <p style={{ fontSize: 12, color: '#9999BB', marginTop: -6, marginBottom: 12 }}>Siteye kayıtlı olmayan takımlar için. Takım yalnız bu turnuvanın yayınında kullanılır.</p>
        <div style={{ display: 'flex', gap: 10, alignItems: 'flex-end', flexWrap: 'wrap' }}>
          <LogoPicker matchId={matchId} value={form.logoUrl} onChange={(url) => setForm({ ...form, logoUrl: url })} size={52} />
          <div style={{ width: 70 }}><label style={label}>No</label><input className="input" type="number" min={1} max={64} placeholder={String(nextSlot)} value={form.slotNo} onChange={(e) => setForm({ ...form, slotNo: e.target.value })} style={{ width: '100%' }} /></div>
          <div style={{ flex: '1 1 200px' }}><label style={label}>Takım adı</label><input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} style={{ width: '100%' }} /></div>
          <div style={{ width: 100 }}><label style={label}>Etiket</label><input className="input" maxLength={12} value={form.tag} onChange={(e) => setForm({ ...form, tag: e.target.value })} style={{ width: '100%' }} /></div>
          <div style={{ flex: '2 1 260px' }}><label style={label}>Oyuncular (virgülle)</label><input className="input" placeholder="Oyuncu1, Oyuncu2, Oyuncu3, Oyuncu4" value={form.players} onChange={(e) => setForm({ ...form, players: e.target.value })} style={{ width: '100%' }} /></div>
          <button className="btn-primary" style={btnSm} disabled={busy} onClick={addGuest}>Ekle</button>
        </div>

        {reusable.length > 0 && (
          <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end', flexWrap: 'wrap', marginTop: 14 }}>
            <div><label style={label}>Bu turnuvanın kayıtsız takımlarından</label>
              <select className="input" value={reuseId} onChange={(e) => setReuseId(e.target.value)} style={{ width: 240 }}>
                <option value="">— takım seç —</option>
                {reusable.map((g) => <option key={g.id} value={g.id}>{g.tag ? `${g.tag} · ` : ''}{g.name}</option>)}
              </select>
            </div>
            <div style={{ width: 70 }}><label style={label}>No</label><input className="input" type="number" placeholder={String(nextSlot)} value={reuseSlot} onChange={(e) => setReuseSlot(e.target.value)} style={{ width: '100%' }} /></div>
            <button className="btn-secondary" style={btnSm} onClick={reuse}>Maça ekle</button>
          </div>
        )}
      </div>

      <div className="card" style={section}>
        <p style={h2}>Toplu giriş</p>
        <p style={{ fontSize: 12, color: '#9999BB', marginTop: -6, marginBottom: 8 }}>
          Her satır bir takım: <code>numara; Takım adı; ETİKET; oyuncu1, oyuncu2, oyuncu3, oyuncu4</code> (Excel&apos;den kopyalarsanız sütunlar sekmeyle de ayrılabilir). Logoları sonra kartlardan yüklersiniz.
        </p>
        <textarea className="input" value={bulk} onChange={(e) => setBulk(e.target.value)} style={{ width: '100%', minHeight: 110, fontFamily: 'monospace', fontSize: 12 }}
          placeholder={'1; Anka Esports; ANK; AnkaKaptan, Phoenix, Kor, Alev\n2; Kuzey Kurtları; KZK; Buz, Kar, Ayaz, Tipi'} />
        <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap', justifyContent: 'space-between' }}>
          <button className="btn-primary" style={btnSm} disabled={busy} onClick={bulkAdd}>Toplu ekle</button>
          <button className="btn-secondary" style={{ ...btnSm, color: '#FF6B8B' }} disabled={locked} onClick={clearAll}>Sıfırdan başla: bu maçın kadrosunu sil</button>
        </div>
      </div>
    </>
  )
}

