import { useState, useEffect, useRef, useCallback } from 'react'
import api from '../../lib/api'
import toast from 'react-hot-toast'
import { btnSm, label, section, h2, resolveImg } from './styles'
import { slotListText, copyText, renderSlotImage } from '../../lib/slotListExport'
import { downloadBlob } from '../../lib/broadcastShareImage'
import { keepText } from '../../lib/autoTranslateDom'

// 2026-12-20 — slot tablosu (1-25). Turnuvaya bağlıdır: bir kez doldurulur, yeni açılan her maça
// kendiliğinden gelir. Odaya / Discord'a / WhatsApp'a buradan gider; yayın ekranına ÇIKMAZ.
// Kurallar backend/lib/broadcastSlots.js.

const errMsg = (e) => e.response?.data?.message || 'İşlem yapılamadı'
const wide = { width: '100%', justifyContent: 'center', textAlign: 'center' }
const hint = { fontSize: 12.5, color: '#9999BB', lineHeight: 1.6 }
const DONE = ['FINALIZING', 'FINALIZED', 'CANCELLED']

export async function uploadSlotImage(tournamentId, file, kind) {
  const fd = new FormData()
  fd.append('kind', kind)
  fd.append('name', file.name || '')
  fd.append('image', file)
  return (await api.post(`/broadcast/tournaments/${tournamentId}/slots/image`, fd)).data.url
}

function Logo({ url, name, size = 34 }) {
  const [bad, setBad] = useState(false)
  useEffect(() => setBad(false), [url])
  if (url && !bad) return <img src={resolveImg(url)} alt="" draggable={false} onError={() => setBad(true)} style={{ width: size, height: size, objectFit: 'contain', flexShrink: 0 }} />
  return <span aria-hidden="true" style={{ width: size, height: size, borderRadius: 8, background: '#272625', color: '#C8C8DC', display: 'grid', placeItems: 'center', fontSize: size * 0.4, fontWeight: 800, flexShrink: 0 }}>{keepText((name || '?').slice(0, 1).toLocaleUpperCase('tr'))}</span>
}

function Dialog({ title, onClose, children }) {
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])
  return (
    <div role="dialog" aria-modal="true" aria-label={title} onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.65)', zIndex: 1000, display: 'grid', placeItems: 'center', padding: 16 }}>
      <div className="card" onClick={(e) => e.stopPropagation()} style={{ width: 'min(560px, 100%)', maxHeight: '86vh', overflow: 'auto', padding: 18 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14 }}>
          <b style={{ flex: 1, fontSize: 16, color: '#F5F5F7' }}>{title}</b>
          <button className="btn-secondary" style={btnSm} onClick={onClose}>Kapat</button>
        </div>
        {children}
      </div>
    </div>
  )
}

// Boş slota tıklayınca: kayıtlı takım / sitedeki takım / kendi takımı
function TeamDialog({ tournamentId, slotNo, usedBy, onPick, onOwn, onClose }) {
  const [mode, setMode] = useState('pick')
  const [q, setQ] = useState('')
  const [data, setData] = useState(null)
  const [form, setForm] = useState({ name: '', tag: '', logoUrl: '' })
  const [busy, setBusy] = useState(false)
  const [library, setLibrary] = useState(null)
  const fileRef = useRef(null)

  useEffect(() => {
    let alive = true
    const t = setTimeout(() => {
      api.get(`/broadcast/tournaments/${tournamentId}/slots/team-choices`, { params: { q: q || undefined } })
        .then((r) => { if (alive) setData(r.data) })
        .catch((e) => { if (alive) { setData({ registered: [], own: [], site: [] }); toast.error(errMsg(e)) } })
    }, q ? 250 : 0)
    return () => { alive = false; clearTimeout(t) }
  }, [tournamentId, q])

  const upload = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setBusy(true)
    try { const url = await uploadSlotImage(tournamentId, file, 'TEAM_LOGO'); setForm((f) => ({ ...f, logoUrl: url })) } catch (err) { toast.error(errMsg(err)) }
    setBusy(false)
  }
  const openLibrary = async () => {
    if (library) return setLibrary(null)
    try { setLibrary((await api.get(`/broadcast/tournaments/${tournamentId}/slots/logo-library`)).data.logos || []) } catch (e) { toast.error(errMsg(e)) }
  }
  const addOwn = async () => {
    if (!form.name.trim()) return toast.error('Takım adını yazın')
    setBusy(true)
    const ok = await onOwn(form)
    setBusy(false)
    if (ok) onClose()
  }

  const groups = data ? [['Turnuvaya kayıtlı takımlar', data.registered], ['Kendi eklediğiniz takımlar', data.own], ['Sitedeki takımlar', data.site]].filter(([, l]) => l?.length) : []
  return (
    <Dialog title={`Slot ${slotNo}: takım seçin`} onClose={onClose}>
      <div style={{ display: 'flex', gap: 6, marginBottom: 14 }}>
        {[['pick', 'Takım seç'], ['own', 'Kendi takımını yaz']].map(([k, t]) => (
          <button key={k} className={mode === k ? 'btn-primary' : 'btn-secondary'} style={{ ...btnSm, flex: 1 }} onClick={() => setMode(k)}>{t}</button>
        ))}
      </div>
      {mode === 'pick' ? (
        <>
          <input className="input" autoFocus placeholder="Takım adı ya da etiketi ara" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: '100%', marginBottom: 12 }} />
          {!data && <p style={hint}>Yükleniyor…</p>}
          {data && !groups.length && <p style={hint}>Takım bulunamadı. Sitede kayıtlı değilse “Kendi takımını yaz” ile ekleyin.</p>}
          {groups.map(([title, list]) => (
            <div key={title} style={{ marginBottom: 14 }}>
              <p style={{ ...label, fontWeight: 700 }}>{title}</p>
              <div style={{ display: 'grid', gap: 6 }}>
                {list.map((t) => {
                  const used = usedBy.get(t.teamId)
                  return (
                    <button key={t.teamId} data-team={t.teamId} onClick={() => { onPick(t); onClose() }} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 10px', borderRadius: 10, border: '1px solid #2C2B2A', background: '#0D0D14', color: '#E2E2F0', cursor: 'pointer', textAlign: 'left' }}>
                      <Logo url={t.logoUrl} name={t.name} size={28} />
                      <span style={{ flex: 1, minWidth: 0, fontSize: 14, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{keepText(t.name)}</span>
                      {used ? <span style={{ fontSize: 11.5, color: 'var(--brand-light)' }}>Slot {used} · buraya taşınır</span> : t.tag && <span style={{ fontSize: 12, color: '#8E8EA8' }}>{keepText(t.tag)}</span>}
                    </button>
                  )
                })}
              </div>
            </div>
          ))}
        </>
      ) : (
        <div style={{ display: 'grid', gap: 12 }}>
          <p style={hint}>Siteye kayıtlı olmayan takımlar için. Yalnız bu turnuvanın yayınında kullanılır, sitede takım açılmaz.</p>
          <div><label style={label} htmlFor="slot-own-name">Takım adı</label><input id="slot-own-name" className="input" autoFocus maxLength={60} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} style={{ width: '100%' }} /></div>
          <div><label style={label} htmlFor="slot-own-tag">Kısaltma (isteğe bağlı)</label><input id="slot-own-tag" className="input" maxLength={12} value={form.tag} onChange={(e) => setForm({ ...form, tag: e.target.value })} style={{ width: '100%' }} /></div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <Logo url={form.logoUrl} name={form.name} size={56} />
            <button className="btn-secondary" style={btnSm} disabled={busy} onClick={() => fileRef.current?.click()}>{busy ? 'Yükleniyor…' : form.logoUrl ? 'Logoyu değiştir' : 'Logo yükle'}</button>
            <button className="btn-secondary" style={btnSm} onClick={openLibrary}>Önceki logolar</button>
            <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" style={{ display: 'none' }} onChange={upload} />
          </div>
          {library && (library.length ? (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(72px, 1fr))', gap: 8, maxHeight: 190, overflow: 'auto' }}>
              {library.map((l) => <button key={l.id} title={l.name} onClick={() => { setForm((f) => ({ ...f, logoUrl: l.url })); setLibrary(null) }} style={{ padding: 8, borderRadius: 8, border: '1px solid #2C2B2A', background: '#0D0D14', cursor: 'pointer', display: 'grid', placeItems: 'center' }}><Logo url={l.url} name={l.name} size={48} /></button>)}
            </div>
          ) : <p style={hint}>Henüz yüklenmiş logo yok.</p>)}
          <button className="btn-primary" style={wide} disabled={busy} onClick={addOwn}>Slot {slotNo}’e ekle</button>
        </div>
      )}
    </Dialog>
  )
}

function FilledDialog({ slot, slotCount, taken, onMove, onChange, onRemove, onClose }) {
  return (
    <Dialog title={`Slot ${slot.slotNo}`} onClose={onClose}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}>
        <Logo url={slot.logoUrl} name={slot.name} size={48} />
        <div><p style={{ fontSize: 17, fontWeight: 700, color: '#F5F5F7' }}>{keepText(slot.name)}</p><p style={hint}>{slot.guest ? 'Kendi eklediğiniz takım' : 'Sitedeki takım'}</p></div>
      </div>
      <p style={{ ...label, fontWeight: 700 }}>Başka slota taşı (doluysa iki takım yer değiştirir)</p>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(48px, 1fr))', gap: 6, marginBottom: 16 }}>
        {Array.from({ length: slotCount }, (_, i) => i + 1).map((n) => (
          <button key={n} disabled={n === slot.slotNo} title={taken.get(n) || 'Boş'} onClick={() => { onMove(slot.slotNo, n); onClose() }} style={{ height: 42, borderRadius: 8, cursor: n === slot.slotNo ? 'default' : 'pointer', fontWeight: 800, fontSize: 15, border: `1px solid ${taken.has(n) ? '#222E58' : '#2C2B2A'}`, background: n === slot.slotNo ? 'var(--brand)' : taken.has(n) ? '#1F1712' : '#0D0D14', color: n === slot.slotNo ? '#0D0D14' : '#E2E2F0' }}>{n}</button>
        ))}
      </div>
      <div style={{ display: 'flex', gap: 8 }}>
        <button className="btn-secondary" style={{ ...btnSm, flex: 1 }} onClick={onChange}>Takımı değiştir</button>
        <button className="btn-secondary" style={{ ...btnSm, flex: 1, color: '#FF6B8B' }} onClick={() => { onRemove(slot.slotNo); onClose() }}>Slotu boşalt</button>
      </div>
    </Dialog>
  )
}

function DiscordBox({ tournamentId, board, setBoard, empty }) {
  const [url, setUrl] = useState('')
  const [edit, setEdit] = useState(false)
  const [busy, setBusy] = useState(false)
  const base = `/broadcast/tournaments/${tournamentId}/slots/discord`
  const run = async (fn) => { setBusy(true); try { await fn() } catch (e) { toast.error(errMsg(e)) } setBusy(false) }
  const saveUrl = (value) => run(async () => {
    const r = await api.put(base, { webhookUrl: value })
    setBoard(r.data.board); setUrl(''); setEdit(false)
    toast.success(value ? 'Discord kanalı bağlandı' : 'Discord bağlantısı silindi')
  })
  const send = () => run(async () => { const r = await api.post(`${base}/send`); setBoard(r.data.board); toast.success('Slot listesi Discord’a gönderildi') })

  if (board.discord.configured && !edit) {
    return (
      <div style={{ display: 'grid', gap: 8 }}>
        <button className="btn-primary" disabled={busy || empty} onClick={send} style={{ ...wide, background: '#5865F2', color: '#fff' }}>{busy ? 'Gönderiliyor…' : 'Discord’a gönder'}</button>
        <p style={hint}>{board.discord.sentAt ? `Son gönderim: ${new Date(board.discord.sentAt).toLocaleString('tr-TR')}` : 'Kanal bağlı.'}</p>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn-secondary" style={btnSm} onClick={() => setEdit(true)}>Kanalı değiştir</button>
          <button className="btn-secondary" style={{ ...btnSm, color: '#FF6B8B' }} disabled={busy} onClick={() => saveUrl('')}>Bağlantıyı sil</button>
        </div>
      </div>
    )
  }
  return (
    <div style={{ display: 'grid', gap: 8 }}>
      <label style={{ ...label, marginBottom: 0 }} htmlFor="slot-discord">Discord kanalının webhook adresi</label>
      <input id="slot-discord" className="input" type="password" autoComplete="off" placeholder="https://discord.com/api/webhooks/…" value={url} onChange={(e) => setUrl(e.target.value)} />
      <div style={{ display: 'flex', gap: 8 }}>
        <button className="btn-primary" style={btnSm} disabled={busy || !url.trim()} onClick={() => saveUrl(url.trim())}>Kanalı bağla</button>
        {edit && <button className="btn-secondary" style={btnSm} onClick={() => setEdit(false)}>Vazgeç</button>}
      </div>
      <p style={hint}>Discord’da kanal ayarları → Entegrasyonlar → Webhook’lar → Yeni webhook → “Webhook URL’sini kopyala”. Bir kez yapılır; adres gizli saklanır.</p>
    </div>
  )
}

export default function SlotBoardPanel({ tournamentId, tournament, matches, matchState, onMatchChanged }) {
  const [board, setBoard] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const [dialog, setDialog] = useState(null) // { slotNo, kind: 'pick' | 'filled' }
  const [drag, setDrag] = useState(null)
  const [over, setOver] = useState(null)
  const saving = useRef(false)
  const base = `/broadcast/tournaments/${tournamentId}/slots`

  const load = useCallback(() => api.get(base).then((r) => { setBoard(r.data.board); setError('') }).catch((e) => setError(errMsg(e))), [base])
  useEffect(() => { load() }, [load])

  const save = async (slots) => {
    if (saving.current) return
    saving.current = true
    const before = board
    setBoard({ ...board, slots: [...slots].sort((a, b) => a.slotNo - b.slotNo) }) // hemen görünsün
    try {
      const r = await api.put(base, { revision: before.revision, slots: slots.map(({ slotNo, teamId, guest }) => ({ slotNo, teamId, guest })) })
      setBoard(r.data.board)
    } catch (e) {
      toast.error(errMsg(e))
      setBoard(before)
      if (e.response?.data?.code === 'SLOTS_STALE') await load()
    }
    saving.current = false
  }
  const move = (from, to) => {
    if (from === to) return
    save(board.slots.map((s) => (s.slotNo === from ? { ...s, slotNo: to } : s.slotNo === to ? { ...s, slotNo: from } : s)))
  }
  const place = (slotNo, team) => save([...board.slots.filter((s) => s.slotNo !== slotNo && s.teamId !== team.teamId), { ...team, slotNo }])
  const removeSlot = (n) => save(board.slots.filter((s) => s.slotNo !== n))
  const addOwn = async (slotNo, form) => {
    try {
      let revision = board.revision
      if (board.slots.some((s) => s.slotNo === slotNo)) { // dolu slotta takım değiştirme: önce boşalt
        const r = await api.put(base, { revision, slots: board.slots.filter((s) => s.slotNo !== slotNo).map(({ slotNo: n, teamId, guest }) => ({ slotNo: n, teamId, guest })) })
        setBoard(r.data.board)
        revision = r.data.board.revision
      }
      const r = await api.post(`${base}/own-team`, { ...form, logoUrl: form.logoUrl || null, slotNo, revision })
      setBoard(r.data.board)
      return true
    } catch (e) { toast.error(errMsg(e)); if (e.response?.data?.code === 'SLOTS_STALE') await load(); return false }
  }
  const run = async (key, fn) => { setBusy(key); try { await fn() } catch (e) { toast.error(errMsg(e)) } setBusy('') }

  if (error) return <div className="card" style={section}><p style={{ color: '#FF6B8B', marginBottom: 10 }}>{error}</p><button className="btn-secondary" style={btnSm} onClick={load}>Tekrar dene</button></div>
  if (!board) return <div className="card" style={section}><p style={hint}>Slotlar yükleniyor…</p></div>

  const bySlot = new Map(board.slots.map((s) => [s.slotNo, s]))
  const usedBy = new Map(board.slots.map((s) => [s.teamId, s.slotNo]))
  const taken = new Map(board.slots.map((s) => [s.slotNo, s.name]))
  const empty = !board.slots.length
  const name = tournament?.name || board.tournamentName
  const matchTeams = matchState?.teams || []
  const inMatch = new Map(matchTeams.map((t) => [t.teamId, t.slotNo]))
  const same = board.slots.every((s) => inMatch.get(s.teamId) === s.slotNo)
  const canApply = matchState && !DONE.includes(matchState.status)
  const pending = (matches || []).filter((m) => m.status === 'PENDING')

  const applyTo = (list, key) => run(key, async () => {
    if (list.some((m) => ['LIVE', 'PAUSED'].includes(m.status)) && !window.confirm('Maç şu an canlı. Takım numaraları hemen değişir; puanlar değişmez. Devam edilsin mi?')) return
    const loose = new Set()
    for (const m of list) (await api.post(`${base}/apply`, { matchId: m.id })).data.result.unnumbered.forEach((n) => loose.add(n))
    toast.success(list.length === 1 ? `Maç ${list[0].matchNo} slotlara göre düzenlendi` : `${list.length} maç slotlara göre düzenlendi`)
    if (loose.size) toast(`Slotu olmayan takımlar numarasız kaldı: ${[...loose].join(', ')}`, { duration: 7000 })
    onMatchChanged?.()
  })
  const importMatch = () => {
    if (!empty && !window.confirm('Tablodaki düzenin yerine seçili maçtaki numaralar gelsin mi?')) return
    run('import', async () => { const r = await api.post(`${base}/import`, { matchId: matchState.id, revision: board.revision }); setBoard(r.data.board); toast.success('Slotlar maçtan alındı') })
  }
  const share = () => run('share', async () => { const r = await api.post(`${base}/share`); setBoard(r.data.board); toast.success('Slotlar turnuva odasına paylaşıldı') })
  const unshare = () => {
    if (!window.confirm('Slot listesi odadan kaldırılsın mı?')) return
    run('share', async () => { const r = await api.delete(`${base}/share`); setBoard(r.data.board); toast.success('Slot listesi odadan kaldırıldı') })
  }
  const text = () => slotListText(name, board.slots)
  const whatsapp = () => window.open(`https://wa.me/?text=${encodeURIComponent(text())}`, '_blank', 'noopener')
  const copy = async () => ((await copyText(text())) ? toast.success('Liste kopyalandı') : toast.error('Kopyalanamadı'))
  const download = () => run('img', async () => {
    const blob = await renderSlotImage({ tournamentName: name, tournamentLogo: tournament?.broadcastOnly ? tournament.banner : tournament?.organization?.logo, slots: board.slots, resolveImg })
    if (!blob) throw new Error('görsel')
    downloadBlob(blob, `slot-listesi-${name.toLocaleLowerCase('tr').replace(/[^\p{L}\p{N}]+/gu, '-').slice(0, 40)}.png`)
  })

  return (
    <>
      <div className="card" style={section}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap', marginBottom: 6 }}>
          <h2 style={{ ...h2, marginBottom: 0, flex: 1 }}>Slotlar</h2>
          <span data-testid="slot-count" style={{ fontSize: 13, fontWeight: 700, color: 'var(--brand-light)' }}>{board.slots.length}/{board.slotCount} dolu</span>
        </div>
        <p style={{ ...hint, marginBottom: 14 }}>Slot numarası oyundaki takım numarasıdır. Boş slota tıklayıp takım seçin, yerini değiştirmek için sürükleyin. Yeni açtığınız her maç bu düzenle gelir. Bu tablo yayında görünmez.</p>
        <div data-testid="slot-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))', gap: 8 }}>
          {Array.from({ length: board.slotCount }, (_, i) => i + 1).map((n) => {
            const s = bySlot.get(n)
            const target = over === n && drag && drag !== n
            return (
              <button
                key={n} data-slot={n} draggable={!!s}
                aria-label={s ? `Slot ${n}: ${s.name}` : `Slot ${n} boş, takım ekle`}
                onClick={() => setDialog({ slotNo: n, kind: s ? 'filled' : 'pick' })}
                onDragStart={(e) => { e.dataTransfer.setData('text/plain', String(n)); e.dataTransfer.effectAllowed = 'move'; setDrag(n) }}
                onDragEnd={() => { setDrag(null); setOver(null) }}
                onDragOver={(e) => { if (drag) { e.preventDefault(); if (over !== n) setOver(n) } }}
                onDrop={(e) => { e.preventDefault(); if (drag) move(drag, n); setDrag(null); setOver(null) }}
                style={{
                  display: 'flex', alignItems: 'center', gap: 10, height: 58, padding: 0, paddingRight: 10, borderRadius: 12, overflow: 'hidden', textAlign: 'left',
                  cursor: s ? 'grab' : 'pointer', opacity: drag === n ? 0.4 : 1, transition: 'border-color .15s, background .15s',
                  border: target ? '1px solid var(--brand)' : s ? '1px solid #3A3938' : '1px dashed #343332', background: target ? '#24170C' : s ? '#1A1918' : 'transparent',
                }}
              >
                <span style={{ width: 50, height: '100%', flexShrink: 0, display: 'grid', placeItems: 'center', fontSize: 24, fontWeight: 900, fontVariantNumeric: 'tabular-nums', background: s ? 'var(--brand)' : '#12121B', color: s ? '#0D0D14' : '#75758F' }}>{n}</span>
                {s ? (
                  <>
                    <Logo url={s.logoUrl} name={s.name} />
                    <span style={{ minWidth: 0, flex: 1, fontSize: 14, fontWeight: 700, color: '#F5F5F7', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{keepText(s.name)}</span>
                  </>
                ) : <span style={{ fontSize: 13, color: '#8E8EA8' }}>Takım ekle</span>}
              </button>
            )
          })}
        </div>
      </div>

      <div className="card" style={section}>
        <h2 style={h2}>Maçlara uygula</h2>
        <p style={{ ...hint, marginBottom: 12 }}>
          {!matchState ? 'Seçili maç yok. Yeni açtığınız maç slotlarla birlikte gelir.'
            : empty ? `Maç ${matchState.matchNo} seçili. İsterseniz bu maçtaki takım numaralarını tabloya alın.`
            : same ? `Maç ${matchState.matchNo} bu tabloyla aynı.`
            : `Maç ${matchState.matchNo} bu tablodan farklı. Uygulayınca numaralar tabloya göre değişir, eksik takımlar eklenir; puanlar ve oyuncular olduğu gibi kalır.`}
        </p>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {canApply && !empty && !same && <button className="btn-primary" style={btnSm} disabled={!!busy} onClick={() => applyTo([matchState], 'apply')}>{busy === 'apply' ? 'Uygulanıyor…' : `Maç ${matchState.matchNo} için uygula`}</button>}
          {!empty && pending.length > 1 && <button className="btn-secondary" style={btnSm} disabled={!!busy} onClick={() => applyTo(pending, 'all')}>{busy === 'all' ? 'Uygulanıyor…' : `Başlamamış ${pending.length} maça uygula`}</button>}
          {matchTeams.some((t) => t.slotNo > 0) && !(same && !empty) && <button className="btn-secondary" style={btnSm} disabled={!!busy} onClick={importMatch}>Maç {matchState.matchNo} numaralarını tabloya al</button>}
        </div>
      </div>

      <div className="card" style={section}>
        <h2 style={h2}>Slotları gönder</h2>
        {empty && <p style={{ ...hint, marginBottom: 12 }}>Göndermek için önce en az bir slota takım yerleştirin.</p>}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 260px), 1fr))', gap: 12 }}>
          {board.canShareToRoom && (
            <div data-testid="slot-room" style={box}>
              <p style={boxTitle}>Turnuva odası</p>
              {board.shared?.changed && <p role="status" style={{ ...hint, color: '#FBBF24', marginBottom: 8 }}>Slotlar paylaştıktan sonra değişti. Oda hâlâ eski listeyi görüyor.</p>}
              <button className="btn-primary" disabled={!!busy || empty || (board.shared && !board.shared.changed)} onClick={share} style={wide}>
                {busy === 'share' ? 'Paylaşılıyor…' : board.shared ? (board.shared.changed ? 'Odadaki listeyi güncelle' : 'Odaya paylaşıldı') : 'Slotları odaya paylaş'}
              </button>
              <p style={{ ...hint, marginTop: 8 }}>{board.shared ? `Son paylaşım: ${new Date(board.shared.at).toLocaleString('tr-TR')}` : 'Uygulama ve sitedeki odada kart olarak açılır. Her oyuncu kendi slotunu görür.'}</p>
              {board.shared && <button className="btn-secondary" style={{ ...btnSm, marginTop: 8, color: '#FF6B8B' }} disabled={!!busy} onClick={unshare}>Odadan kaldır</button>}
            </div>
          )}
          <div style={box}><p style={boxTitle}>Discord</p><DiscordBox tournamentId={tournamentId} board={board} setBoard={setBoard} empty={empty} /></div>
          <div style={box}>
            <p style={boxTitle}>WhatsApp</p>
            <button className="btn-primary" disabled={empty} onClick={whatsapp} style={{ ...wide, background: '#1FA855', color: '#fff' }}>WhatsApp’a aktar</button>
            <p style={{ ...hint, margin: '8px 0' }}>WhatsApp, liste yazılmış olarak açılır. Grubu ya da kişiyi seçip gönderirsiniz.</p>
            <button className="btn-secondary" style={btnSm} disabled={empty} onClick={copy}>Listeyi kopyala</button>
          </div>
          <div style={box}>
            <p style={boxTitle}>Resim</p>
            <button className="btn-secondary" disabled={empty || !!busy} onClick={download} style={wide}>{busy === 'img' ? 'Hazırlanıyor…' : 'Resim olarak indir'}</button>
            <p style={{ ...hint, marginTop: 8 }}>Logolu PNG. Başka herhangi bir yerde paylaşmak için.</p>
          </div>
        </div>
      </div>

      {dialog?.kind === 'pick' && <TeamDialog tournamentId={tournamentId} slotNo={dialog.slotNo} usedBy={usedBy} onPick={(t) => place(dialog.slotNo, t)} onOwn={(f) => addOwn(dialog.slotNo, f)} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'filled' && bySlot.get(dialog.slotNo) && <FilledDialog slot={bySlot.get(dialog.slotNo)} slotCount={board.slotCount} taken={taken} onMove={move} onRemove={removeSlot} onChange={() => setDialog({ slotNo: dialog.slotNo, kind: 'pick' })} onClose={() => setDialog(null)} />}
    </>
  )
}

const box = { border: '1px solid #2C2B2A', borderRadius: 12, padding: 14, background: '#0D0D14' }
const boxTitle = { fontSize: 14, fontWeight: 700, color: '#F5F5F7', marginBottom: 10 }
