import { useCallback, useEffect, useRef, useState } from 'react'
import toast from 'react-hot-toast'
import api from '../../lib/api'
import { btnSm, label, section, h2, API_URL } from './styles'
import { SCENES, sceneLabel } from './sceneMeta'
import { LAYER_KEYS, LAYER_META } from './LiveLayersCard'

// 2026-12-15 (kullanıcı seçimi g3/a3/b1/b2/o1/o2) — Yayın masasının altındaki kartlar:
//   6 Geri çağırma (recall) · 7 Bölge aşaması/süresi · 8 Sahne akışı · 9 Klavye kısayolları
//   + Stream Deck linkleri · 10 Geri al geçmişi · 11 Operatör notları.
// Klavye kısayolları yalnız bu sayfa açıkken ve yazı alanında değilken çalışır.
const HOTKEY_SCENES = ['live', 'match-ranking', 'overall-ranking', 'wwcd', 'top-eliminator', 'highlight', 'starting']

const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

export default function LiveToolsPanel({ tournamentId, matchId, matchState, setPreview, takeScene, toggleLayer, disabled, reloadMatch }) {
  return (
    <>
      <RecallCard matchId={matchId} matchState={matchState} disabled={disabled} reloadMatch={reloadMatch} />
      <ZoneCard matchId={matchId} matchState={matchState} disabled={disabled} reloadMatch={reloadMatch} />
      <PlaylistCard matchId={matchId} matchState={matchState} disabled={disabled} reloadMatch={reloadMatch} />
      <HotkeysCard tournamentId={tournamentId} matchId={matchId} setPreview={setPreview} takeScene={takeScene} toggleLayer={toggleLayer} disabled={disabled} />
      <UndoCard matchId={matchId} reloadMatch={reloadMatch} />
      <NotesCard matchId={matchId} />
    </>
  )
}

function useTick(ms = 1000) {
  const [, set] = useState(0)
  useEffect(() => { const t = setInterval(() => set((x) => x + 1), ms); return () => clearInterval(t) }, [ms])
}

function Num({ n }) {
  return <span style={{ display: 'inline-flex', width: 22, height: 22, borderRadius: '50%', background: 'var(--brand)', color: '#0D0D14', fontSize: 12, fontWeight: 800, alignItems: 'center', justifyContent: 'center', marginRight: 8 }}>{n}</span>
}

function RecallCard({ matchId, matchState, disabled, reloadMatch }) {
  useTick()
  const [form, setForm] = useState({ teamId: '', playerId: '', seconds: 30 })
  const [busy, setBusy] = useState(false)
  const rc = matchState?.recall || null
  const left = rc?.endsAt ? Math.max(0, (new Date(rc.endsAt).getTime() - Date.now()) / 1000) : 0
  const teams = matchState?.teams || []
  const players = (matchState?.players || []).filter((p) => p.teamId === form.teamId)
  const send = async () => {
    if (!form.teamId) return toast.error('Takım seçin')
    setBusy(true)
    try {
      await api.post(`/broadcast/matches/${matchId}/recall`, { teamId: form.teamId, playerId: form.playerId || undefined, seconds: Number(form.seconds) })
      toast.success('Geri çağırma ekranda')
      reloadMatch?.()
    } catch (e) { toast.error(e.response?.data?.message || 'Hata') }
    setBusy(false)
  }
  const clear = async () => {
    try { await api.delete(`/broadcast/matches/${matchId}/recall`); toast.success('Kaldırıldı'); reloadMatch?.() } catch (e) { toast.error(e.response?.data?.message || 'Hata') }
  }
  return (
    <div className="card" style={section}>
      <p style={h2}><Num n={6} />Geri çağırma (recall)</p>
      <p style={{ fontSize: 12, color: '#8E8EA8', marginBottom: 8 }}>Oyunda bir oyuncu geri çağrıldığında canlı ekranın üstünde &quot;GERİ ÇAĞIRMA&quot; bildirimi ve oyuncu kamerasında geri sayım görünür. Oyundan otomatik gelmez.</p>
      {rc && left > 0 && (
        <div data-recall-active style={{ display: 'flex', gap: 10, alignItems: 'center', background: 'color-mix(in srgb, var(--wos-brand, var(--brand)) 12%, transparent)', border: '1px solid #E0102A', borderRadius: 8, padding: '8px 10px', marginBottom: 8, fontSize: 13, color: '#E2E2F0' }}>
          <b>{rc.teamName}{rc.playerName ? ` · ${rc.playerName}` : ''}</b><span>{fmt(left)}</span>
          <button type="button" className="btn-secondary" style={{ ...btnSm, marginLeft: 'auto' }} onClick={clear}>Kaldır</button>
        </div>
      )}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <select className="input" data-recall-team value={form.teamId} onChange={(e) => setForm((f) => ({ ...f, teamId: e.target.value, playerId: '' }))}>
          <option value="">Takım…</option>
          {teams.map((t) => <option key={t.id} value={t.id}>{t.slotNo ? `${t.slotNo}. ` : ''}{t.teamName}</option>)}
        </select>
        <select className="input" value={form.playerId} onChange={(e) => setForm((f) => ({ ...f, playerId: e.target.value }))} disabled={!form.teamId}>
          <option value="">Oyuncu (isteğe bağlı)</option>
          {players.map((p) => <option key={p.id} value={p.id}>{p.nickname}</option>)}
        </select>
        <input className="input" type="number" min={5} max={180} value={form.seconds} onChange={(e) => setForm((f) => ({ ...f, seconds: e.target.value }))} style={{ width: 80 }} />
        <span style={{ fontSize: 12, color: '#8E8EA8' }}>sn</span>
        <button type="button" className="btn-primary" style={btnSm} disabled={busy || disabled} onClick={send}>Ekrana getir</button>
      </div>
    </div>
  )
}

function ZoneCard({ matchId, matchState, disabled, reloadMatch }) {
  useTick()
  const ls = matchState?.liveState || {}
  const [stage, setStage] = useState(ls.circleStage || 1)
  const [mm, setMm] = useState(2)
  const [ss, setSs] = useState(0)
  useEffect(() => { if (ls.circleStage) setStage(ls.circleStage) }, [ls.circleStage])
  const left = ls.zoneEndsAt ? Math.max(0, (new Date(ls.zoneEndsAt).getTime() - Date.now()) / 1000) : null
  const send = async (secs) => {
    try {
      await api.post(`/broadcast/matches/${matchId}/zone`, { stage: Number(stage), seconds: secs })
      toast.success('Bölge güncellendi')
      reloadMatch?.()
    } catch (e) { toast.error(e.response?.data?.message || 'Hata') }
  }
  return (
    <div className="card" style={section}>
      <p style={h2}><Num n={7} />Bölge (çember) aşaması ve süresi</p>
      <p style={{ fontSize: 12, color: '#8E8EA8', marginBottom: 8 }}>Tam harita ve canlı ekrandaki AŞAMA / SÜRE. Yapay zekâ gözlemcide &quot;Bölge sayacı&quot; alanını çizdiyseniz kendiliğinden de güncellenir.</p>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <span style={{ fontSize: 12, color: '#C8C8DC' }}>Aşama</span>
        <input className="input" type="number" min={1} max={12} data-zone-stage value={stage} onChange={(e) => setStage(e.target.value)} style={{ width: 70 }} />
        <span style={{ fontSize: 12, color: '#C8C8DC' }}>Kalan</span>
        <input className="input" type="number" min={0} max={30} value={mm} onChange={(e) => setMm(e.target.value)} style={{ width: 64 }} />
        <span style={{ fontSize: 12, color: '#8E8EA8' }}>dk</span>
        <input className="input" type="number" min={0} max={59} value={ss} onChange={(e) => setSs(e.target.value)} style={{ width: 64 }} />
        <span style={{ fontSize: 12, color: '#8E8EA8' }}>sn</span>
        <button type="button" className="btn-primary" data-zone-save style={btnSm} disabled={disabled} onClick={() => send(Math.min(1800, (Number(mm) || 0) * 60 + (Number(ss) || 0)))}>Uygula</button>
        <button type="button" className="btn-secondary" style={btnSm} disabled={disabled} onClick={() => send(0)}>Süreyi sıfırla</button>
        <span style={{ fontSize: 13, color: '#E2E2F0', marginLeft: 8 }}>Şu an: Aşama {ls.circleStage || '—'}{left != null ? ` · ${fmt(left)}` : ''}</span>
      </div>
    </div>
  )
}

function PlaylistCard({ matchId, matchState, disabled, reloadMatch }) {
  useTick()
  const pl = matchState?.playlist || null
  // akış sunucuda ilerler; panel durumu canlı yayından gelmediği için akış sürerken yenile
  useEffect(() => {
    if (!pl) return undefined
    const t = setInterval(() => reloadMatch?.(), 4000)
    return () => clearInterval(t)
  }, [!!pl]) // eslint-disable-line react-hooks/exhaustive-deps
  const start = async () => {
    try { const r = await api.post(`/broadcast/matches/${matchId}/playlist/start`); toast.success(`Sahne akışı başladı (${r.data.steps} adım)`); reloadMatch?.() } catch (e) { toast.error(e.response?.data?.message || 'Hata') }
  }
  const stop = async () => {
    try { await api.post(`/broadcast/matches/${matchId}/playlist/stop`); toast.success('Sahne akışı durdu'); reloadMatch?.() } catch (e) { toast.error(e.response?.data?.message || 'Hata') }
  }
  const step = pl?.steps?.[pl.index]
  const left = pl?.stepEndsAt ? Math.max(0, (new Date(pl.stepEndsAt).getTime() - Date.now()) / 1000) : 0
  return (
    <div className="card" style={section}>
      <p style={h2}><Num n={8} />Sahne akışı</p>
      <p style={{ fontSize: 12, color: '#8E8EA8', marginBottom: 8 }}>Sahneleri sırayla, süreleriyle yayına alır (Görünüm → Yayın seçenekleri&apos;nde düzenlenir). Maç &quot;Bitir&quot;ilince kendiliğinden başlar; elle sahne seçerseniz durur.</p>
      {pl ? (
        <div data-playlist-running style={{ display: 'flex', gap: 10, alignItems: 'center', fontSize: 13, color: '#E2E2F0', flexWrap: 'wrap' }}>
          <span>Adım {pl.index + 1}/{pl.steps.length}: <b>{sceneLabel(step?.scene)}</b> · {fmt(left)}</span>
          <span style={{ color: '#8E8EA8' }}>{pl.steps.slice(pl.index + 1).map((s) => sceneLabel(s.scene)).join(' → ')}</span>
          <button type="button" className="btn-secondary" style={{ ...btnSm, marginLeft: 'auto' }} disabled={disabled} onClick={stop}>Durdur</button>
        </div>
      ) : (
        <button type="button" className="btn-primary" data-playlist-start style={btnSm} disabled={disabled} onClick={start}>Akışı şimdi başlat</button>
      )}
    </div>
  )
}

function HotkeysCard({ tournamentId, matchId, setPreview, takeScene, toggleLayer, disabled }) {
  const [on, setOn] = useState(false)
  const [ctl, setCtl] = useState(null)
  const [hours, setHours] = useState(24)
  const ref = useRef({})
  ref.current = { setPreview, takeScene, toggleLayer, disabled }

  useEffect(() => {
    if (!on) return undefined
    const h = (e) => {
      const tag = (e.target?.tagName || '').toLowerCase()
      if (['input', 'textarea', 'select'].includes(tag) || e.target?.isContentEditable || e.ctrlKey || e.metaKey || e.altKey) return
      if (ref.current.disabled) return
      // Shift + 1-9: canlı ekran katmanını aç/kapat (Shift rakamı değiştirir → tuş konumuna bakılır)
      const digit = /^Digit([1-9])$/.exec(e.code || '')
      if (e.shiftKey && digit) { e.preventDefault(); if (!e.repeat) ref.current.toggleLayer(digit[1] - 1); return }
      const n = Number(e.key)
      if (n >= 1 && n <= HOTKEY_SCENES.length) { e.preventDefault(); ref.current.setPreview(HOTKEY_SCENES[n - 1]) }
      else if (e.key === 't' || e.key === 'T' || e.key === 'Enter') { e.preventDefault(); ref.current.takeScene() }
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [on])

  const makeToken = async () => {
    try {
      const r = await api.post(`/broadcast/tournaments/${tournamentId}/control-token`, { label: 'Stream Deck', expiresInHours: Number(hours) })
      setCtl(r.data)
      toast.success('Kontrol anahtarı üretildi — linkler aşağıda (bir daha gösterilmez)')
    } catch (e) { toast.error(e.response?.data?.message || 'Hata') }
  }
  const base = ctl ? `${API_URL}/api/broadcast/hotkey/${ctl.token}/${matchId}` : ''
  const links = ctl ? [
    ...HOTKEY_SCENES.map((s) => [`Önizleme: ${sceneLabel(s)}`, `${base}/preview/${s}`]),
    ['Yayına al (TAKE)', `${base}/take`],
    ...LAYER_KEYS.map((k) => [`Aç/kapat: ${LAYER_META[k][0]}`, `${base}/layer/${k}`]),
    ...HOTKEY_SCENES.slice(0, 4).map((s) => [`Doğrudan yayına: ${sceneLabel(s)}`, `${base}/scene/${s}`]),
    ['Sahne akışını başlat', `${base}/playlist/start`],
    ['Sahne akışını durdur', `${base}/playlist/stop`],
    ['Geri çağırmayı kaldır', `${base}/recall/clear`],
  ] : []

  return (
    <div className="card" style={section}>
      <p style={h2}><Num n={9} />Kısayollar ve Stream Deck</p>
      <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13, color: '#E2E2F0', marginBottom: 6 }}>
        <input type="checkbox" data-hotkeys-on checked={on} onChange={(e) => setOn(e.target.checked)} /> Klavye kısayollarını aç (bu sayfada)
      </label>
      <p style={{ fontSize: 12, color: '#8E8EA8', marginBottom: 10 }}>
        {HOTKEY_SCENES.map((s, i) => `${i + 1} = ${sceneLabel(s)}`).join(' · ')} (önizlemeye alır) · T ya da Enter = yayına al. Yazı alanındayken çalışmaz.<br />
        Canlı ekranı aç/kapat: {LAYER_KEYS.map((k, i) => `Shift+${i + 1} = ${LAYER_META[k][0]}`).join(' · ')} (anında yayına yansır)
      </p>
      <span style={label}>Stream Deck / dış kısayol linkleri</span>
      <p style={{ fontSize: 12, color: '#8E8EA8', marginBottom: 8 }}>Stream Deck&apos;in &quot;Website&quot; (arka planda GET) eylemine yapıştırın. Anahtar yalnız sahne/akış yönetir (puan değiştiremez), en fazla 2 cihazda çalışır; &quot;OBS linkleri&quot; listesinden iptal edilebilir. Bu link bu maça bağlıdır.</p>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <input className="input" type="number" min={1} max={720} value={hours} onChange={(e) => setHours(e.target.value)} style={{ width: 80 }} />
        <span style={{ fontSize: 12, color: '#8E8EA8' }}>saat geçerli</span>
        <button type="button" className="btn-secondary" data-make-control style={btnSm} onClick={makeToken}>Kontrol anahtarı üret</button>
      </div>
      {ctl && (
        <div data-control-links style={{ display: 'grid', gap: 4, marginTop: 10 }}>
          {links.map(([l, u]) => (
            <div key={u} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12 }}>
              <span style={{ width: 210, color: '#C8C8DC' }}>{l}</span>
              <code style={{ flex: 1, background: '#0A0A12', padding: '3px 6px', borderRadius: 4, color: '#9999BB', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{u}</code>
              <button type="button" className="btn-secondary" style={{ ...btnSm, padding: '3px 8px' }} onClick={() => navigator.clipboard?.writeText(u).then(() => toast.success('Kopyalandı'))}>Kopyala</button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function UndoCard({ matchId, reloadMatch }) {
  const [list, setList] = useState(null)
  const load = useCallback(async () => {
    try { const r = await api.get(`/broadcast/matches/${matchId}/undo`); setList(r.data.actions || []) } catch { setList([]) }
  }, [matchId])
  useEffect(() => { load() }, [load])
  const undo = async (a) => {
    if (!window.confirm(`"${a.label}" geri alınsın mı?`)) return
    try { await api.post(`/broadcast/matches/${matchId}/undo/${a.id}`); toast.success('Geri alındı'); load(); reloadMatch?.() } catch (e) { toast.error(e.response?.data?.message || 'Geri alınamadı') }
  }
  return (
    <div className="card" style={section}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <p style={h2}><Num n={10} />Geri al</p>
        <button type="button" className="btn-secondary" style={btnSm} onClick={load}>Yenile</button>
      </div>
      <p style={{ fontSize: 12, color: '#8E8EA8', marginBottom: 8 }}>Kadro, takım görünümü, oyuncu istatistiği ve yayın seçeneklerindeki son değişiklikler. Her kaydın yalnız en son değişikliği geri alınabilir (araya başka değişiklik girdiyse önce onu geri alın). Puan olayları için &quot;Sonuçlar → Kontrol ve geçmiş&quot;.</p>
      {!list ? null : !list.length ? <p style={{ fontSize: 13, color: '#55556A' }}>Kayıt yok.</p> : (
        <div style={{ display: 'grid', gap: 4, maxHeight: 280, overflowY: 'auto' }}>
          {list.map((a) => (
            <div key={a.id} data-undo-row style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12, background: '#0D0D14', borderRadius: 6, padding: '6px 8px', opacity: a.undoneAt ? 0.5 : 1 }}>
              <span style={{ width: 110, color: '#8E8EA8' }}>{new Date(a.createdAt).toLocaleTimeString('tr-TR')}</span>
              <span style={{ flex: 1, color: '#E2E2F0' }}>{a.label}</span>
              <span style={{ color: '#8E8EA8' }}>{a.by}</span>
              {a.undoneAt ? <span style={{ color: '#8E8EA8' }}>geri alındı</span>
                : <button type="button" className="btn-secondary" style={{ ...btnSm, padding: '3px 8px' }} disabled={!a.canUndo} title={a.canUndo ? '' : 'Önce daha yeni değişikliği geri alın'} onClick={() => undo(a)}>Geri al</button>}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function NotesCard({ matchId }) {
  const [notes, setNotes] = useState([])
  const [text, setText] = useState('')
  const load = useCallback(async () => {
    try { const r = await api.get(`/broadcast/matches/${matchId}/notes`); setNotes(r.data.notes || []) } catch { setNotes([]) }
  }, [matchId])
  useEffect(() => { load(); const t = setInterval(load, 15000); return () => clearInterval(t) }, [load])
  const add = async () => {
    if (!text.trim()) return
    try { await api.post(`/broadcast/matches/${matchId}/notes`, { text }); setText(''); load() } catch (e) { toast.error(e.response?.data?.message || 'Hata') }
  }
  const del = async (id) => {
    try { await api.delete(`/broadcast/matches/${matchId}/notes/${id}`); load() } catch (e) { toast.error(e.response?.data?.message || 'Hata') }
  }
  return (
    <div className="card" style={section}>
      <p style={h2}><Num n={11} />Operatör notları</p>
      <p style={{ fontSize: 12, color: '#8E8EA8', marginBottom: 8 }}>Ekiple paylaşılan maç notları (yayında görünmez). 15 sn&apos;de bir yenilenir.</p>
      <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
        <input className="input" data-note-input value={text} maxLength={500} placeholder="Ör. 7 numaralı takımın kamerası gecikmeli" onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') add() }} style={{ flex: 1 }} />
        <button type="button" className="btn-primary" data-note-add style={btnSm} onClick={add}>Ekle</button>
      </div>
      <div style={{ display: 'grid', gap: 4, maxHeight: 240, overflowY: 'auto' }}>
        {notes.map((n) => (
          <div key={n.id} data-note-row style={{ display: 'flex', gap: 8, fontSize: 12, background: '#0D0D14', borderRadius: 6, padding: '6px 8px' }}>
            <span style={{ width: 70, color: '#8E8EA8' }}>{new Date(n.createdAt).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}</span>
            <b style={{ color: 'var(--brand)' }}>{n.username}</b>
            <span style={{ flex: 1, color: '#E2E2F0' }}>{n.text}</span>
            <button type="button" aria-label="Notu sil" className="btn-secondary" style={{ ...btnSm, padding: '1px 7px' }} onClick={() => del(n.id)}>✕</button>
          </div>
        ))}
      </div>
    </div>
  )
}

export { HOTKEY_SCENES, SCENES }
