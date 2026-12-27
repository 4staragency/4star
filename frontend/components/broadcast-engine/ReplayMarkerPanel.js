import { useCallback, useEffect, useMemo, useState } from 'react'
import api from '../../lib/api'
import toast from 'react-hot-toast'
import { btnSm, label, section, h2, resolveImg } from './styles'
import { ScaledFrame } from './LivePreviewPanel'
import { sceneLabel } from './sceneMeta'
import { parseLayers } from '../broadcast/liveLayers'

// Tekrar (replay) paneli — 2026-12-16 yenileme (kullanıcı: "replay alanını daha profesyonel yap").
// İşaret = olay türü + takım/oyuncu + maç zamanı + kısa açıklama (+ ağır çekim). "Yayına al" işareti
// ekrandaki tekrar yapar (sayfa yenilense de kalır); istenirse yayını tekrar ekranına geçirir.
// Video OBS Replay Buffer'dan gelir ("OBS'ten yakala" bağlı OBS Bridge ister); bu ekran
// yalnız videonun ÜSTÜNDEKİ bilgi katmanıdır.
export const REPLAY_TYPES = [
  ['CLUTCH', 'Clutch'], ['WIPE', 'Takım bitirme'], ['GRENADE', 'Bomba'], ['KNOCK', 'Düşürme'],
  ['HEADSHOT', 'Kafadan vuruş'], ['LONGSHOT', 'Uzak mesafe'], ['VEHICLE', 'Araç hareketi'], ['OTHER', 'Öne çıkan an'],
]
const TYPE_LABEL = Object.fromEntries(REPLAY_TYPES)
const EMPTY = { eventType: 'CLUTCH', teamId: '', playerId: '', time: '', description: '', slowMo: false }
const storeKey = (tid) => `wos-preview-token-${tid}`

const fmt = (s) => `${String(Math.floor((s || 0) / 60)).padStart(2, '0')}:${String((s || 0) % 60).padStart(2, '0')}`
// "12:34", "1234" (saniye) ya da boş → saniye; geçersizse null
function parseTime(v) {
  const s = String(v || '').trim()
  if (!s) return 0
  const m = /^(\d{1,3}):([0-5]?\d)$/.exec(s)
  if (m) return Number(m[1]) * 60 + Number(m[2])
  return /^\d{1,5}$/.test(s) ? Number(s) : null
}

export default function ReplayMarkerPanel({ tournamentId, matchId, matchState, onChanged }) {
  const [list, setList] = useState([])
  const [form, setForm] = useState(EMPTY)
  const [editId, setEditId] = useState(null)
  const [goScene, setGoScene] = useState(true)
  const [busy, setBusy] = useState(false)
  const [token, setToken] = useState(null)
  const [onAirId, setOnAirId] = useState(null)

  const teams = useMemo(() => [...(matchState?.teams || [])].sort((a, b) => (a.slotNo || 99) - (b.slotNo || 99)), [matchState])
  const players = useMemo(() => (matchState?.players || []).filter((p) => !form.teamId || p.teamId === form.teamId), [matchState, form.teamId])
  const teamOf = (id) => teams.find((t) => t.id === id)
  const playerOf = (id) => (matchState?.players || []).find((p) => p.id === id)
  const activeScene = matchState?.liveState?.activeScene
  // 2026-12-19 — tekrar canlı maç ekranının katmanı; eski ayrı sahne yayındaysa o da tanınır
  const replayOn = activeScene === 'replay' || (activeScene === 'live' && parseLayers(matchState?.liveState).replay)

  const load = useCallback(async () => {
    if (!matchId) return
    try {
      const r = await api.get(`/broadcast/matches/${matchId}/replay-markers`)
      const clips = r.data.clips || []
      setList(clips)
      const cur = clips.filter((c) => c.triggeredAt).sort((a, b) => new Date(b.triggeredAt) - new Date(a.triggeredAt))[0]
      setOnAirId(cur?.id || null)
    } catch { /* liste boş kalır */ }
  }, [matchId])
  useEffect(() => { load(); setForm(EMPTY); setEditId(null) }, [load])

  // önizleme token'ı (Canlı Önizleme ile ortak, sekme boyunca saklı)
  useEffect(() => {
    if (!tournamentId) return
    let alive = true
    ;(async () => {
      try {
        const s = JSON.parse(sessionStorage.getItem(storeKey(tournamentId)) || 'null')
        if (s?.token && (!s.expiresAt || new Date(s.expiresAt).getTime() > Date.now() + 600e3)) { if (alive) setToken(s.token); return }
      } catch { /* yenisi */ }
      try {
        const r = await api.post(`/broadcast/tournaments/${tournamentId}/overlay-token`, { label: 'Panel önizleme', expiresInHours: 12, purpose: 'preview' })
        sessionStorage.setItem(storeKey(tournamentId), JSON.stringify({ token: r.data.token, expiresAt: r.data.expiresAt }))
        if (alive) setToken(r.data.token)
      } catch { /* önizlemesiz de çalışır */ }
    })()
    return () => { alive = false }
  }, [tournamentId])

  const err = (e, fallback) => toast.error(e.response?.data?.message || fallback)

  const showReplay = async (on) => {
    try { await api.patch(`/broadcast/matches/${matchId}/live-state`, { layers: { replay: on }, ...(activeScene === 'live' ? {} : { activeScene: 'live' }) }); onChanged?.() }
    catch (e) { err(e, 'Tekrar açılıp kapatılamadı') }
  }

  const trigger = async (id) => {
    setBusy(true)
    try {
      await api.post(`/broadcast/matches/${matchId}/replay-markers/${id}/trigger`)
      setOnAirId(id)
      if (goScene && !replayOn) await showReplay(true)
      toast.success(goScene ? 'Tekrar yayında' : 'Tekrar ekranı güncellendi')
      load()
    } catch (e) { err(e, 'Yayına alınamadı') }
    setBusy(false)
  }

  const save = async (andTrigger) => {
    const t = parseTime(form.time)
    if (t == null) return toast.error('Maç zamanı dd:ss (ör. 12:40) ya da saniye olmalı')
    const body = { eventType: form.eventType, teamId: form.teamId || null, playerId: form.playerId || null, timecodeSeconds: t, description: form.description, slowMo: form.slowMo }
    setBusy(true)
    try {
      const r = editId
        ? await api.patch(`/broadcast/matches/${matchId}/replay-markers/${editId}`, body)
        : await api.post(`/broadcast/matches/${matchId}/replay-markers`, body)
      toast.success(editId ? 'İşaret güncellendi' : 'İşaret eklendi')
      setForm(EMPTY); setEditId(null)
      await load()
      setBusy(false)
      if (andTrigger) await trigger(r.data.clip.id)
    } catch (e) { err(e, 'Kaydedilemedi'); setBusy(false) }
  }

  const edit = (c) => {
    setEditId(c.id)
    setForm({ eventType: c.eventType || 'OTHER', teamId: c.teamId || '', playerId: c.playerId || '', time: c.timecodeSeconds ? fmt(c.timecodeSeconds) : '', description: c.description || '', slowMo: !!c.slowMo })
  }

  const remove = async (c) => {
    if (!window.confirm('Bu tekrar işareti silinsin mi?')) return
    try { await api.delete(`/broadcast/matches/${matchId}/replay-markers/${c.id}`); if (editId === c.id) { setEditId(null); setForm(EMPTY) } load() }
    catch (e) { err(e, 'Silinemedi') }
  }

  const clear = async () => {
    try { await api.post(`/broadcast/matches/${matchId}/replay-markers/clear`); setOnAirId(null); toast.success('Tekrar bilgisi ekrandan kaldırıldı'); load() }
    catch (e) { err(e, 'Kaldırılamadı') }
  }

  const capture = async (c) => {
    try {
      const r = await api.post(`/broadcast/matches/${matchId}/replay-markers/${c.id}/capture`)
      toast.success(`Yakalandı: ${r.data.clip.videoPath || 'dosya yolu alınamadı'}`)
      load()
    } catch (e) { err(e, 'Yakalama başarısız') }
  }

  if (!matchId) return <div className="card" style={section}><p style={h2}>Tekrar (replay)</p><p style={{ fontSize: 13, color: '#8E8EA8' }}>Önce yukarıdan bir maç seçin.</p></div>

  const previewSrc = token ? `/broadcast/${tournamentId}/replay?matchId=${matchId}&token=${token}` : null
  const chip = (on) => ({ ...btnSm, padding: '5px 10px', borderRadius: 999, border: `1px solid ${on ? 'var(--brand)' : '#2C2B2A'}`, background: on ? 'color-mix(in srgb, var(--wos-brand, var(--brand)) 16%, transparent)' : '#181716', color: on ? '#fff' : '#B5B5CC' })

  return (
    <div className="card" style={section} data-replay-panel>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 4 }}>
        <p style={{ ...h2, margin: 0 }}>Tekrar (replay)</p>
        {replayOn
          ? <span data-replay-onair-scene style={{ fontSize: 11, fontWeight: 700, color: 'var(--brand-ink)', background: 'var(--brand)', borderRadius: 999, padding: '2px 8px' }}>TEKRAR EKRANI YAYINDA</span>
          : <span style={{ fontSize: 11, color: '#8E8EA8' }}>Yayındaki sahne: {sceneLabel(activeScene)}</span>}
        <span style={{ flex: 1 }} />
        {replayOn
          ? <button type="button" className="btn-primary" data-replay-back style={btnSm} onClick={() => showReplay(false)}>Canlı maça dön</button>
          : <button type="button" className="btn-secondary" style={btnSm} onClick={() => showReplay(true)}>Tekrar ekranına geç</button>}
        {onAirId && <button type="button" className="btn-secondary" data-replay-clear style={btnSm} onClick={clear}>Bilgiyi ekrandan kaldır</button>}
      </div>
      <p style={{ fontSize: 12, color: '#8E8EA8', margin: '0 0 12px', lineHeight: 1.5 }}>
        Tekrar videosu OBS&apos;te bu ekranın <b>altına</b> konur (Replay Buffer / medya kaynağı); bu ekran yalnız üstündeki bilgi katmanıdır — ortası şeffaftır.
        Önemli anı işaretleyin, &quot;Yayına al&quot; ile ekrana gönderin.
      </p>

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 14, alignItems: 'start' }} className="replay-grid">
        {/* form */}
        <div style={{ background: '#0D0D14', border: `1px solid ${editId ? 'var(--brand)' : '#242322'}`, borderRadius: 10, padding: 14 }}>
          <p style={{ fontSize: 13, fontWeight: 700, color: '#E2E2F0', margin: '0 0 10px' }}>{editId ? 'İşareti düzenle' : 'Yeni tekrar işareti'}</p>
          <span style={label}>Olay türü</span>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
            {REPLAY_TYPES.map(([k, l]) => (
              <button key={k} type="button" data-replay-type={k} style={chip(form.eventType === k)} onClick={() => setForm((f) => ({ ...f, eventType: k }))}>{l}</button>
            ))}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)', gap: 8, marginBottom: 8 }}>
            <label><span style={label}>Takım</span>
              <select className="input" data-replay-team value={form.teamId} onChange={(e) => setForm((f) => ({ ...f, teamId: e.target.value, playerId: '' }))}>
                <option value="">— seçilmedi —</option>
                {teams.map((t) => <option key={t.id} value={t.id}>{t.slotNo ? `#${t.slotNo} ` : ''}{t.teamName}</option>)}
              </select>
            </label>
            <label><span style={label}>Oyuncu</span>
              <select className="input" data-replay-player value={form.playerId} onChange={(e) => { const p = playerOf(e.target.value); setForm((f) => ({ ...f, playerId: e.target.value, teamId: p?.teamId || f.teamId })) }}>
                <option value="">— seçilmedi —</option>
                {players.map((p) => <option key={p.id} value={p.id}>{p.nickname}{!form.teamId && teamOf(p.teamId) ? ` (${teamOf(p.teamId).tag || teamOf(p.teamId).teamName})` : ''}</option>)}
              </select>
            </label>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '120px minmax(0,1fr)', gap: 8, marginBottom: 8 }}>
            <label><span style={label}>Maç zamanı</span>
              <input className="input" data-replay-time placeholder="12:40" value={form.time} onChange={(e) => setForm((f) => ({ ...f, time: e.target.value }))} />
            </label>
            <label><span style={{ ...label, display: 'flex', justifyContent: 'space-between' }}>Açıklama <span>{form.description.length}/120</span></span>
              <input className="input" data-replay-desc maxLength={120} placeholder="ör. Son çemberde 1'e 3 kazandı" value={form.description} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} />
            </label>
          </div>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: '#C8C8DC', marginBottom: 12 }}>
            <input type="checkbox" data-replay-slowmo checked={form.slowMo} onChange={(e) => setForm((f) => ({ ...f, slowMo: e.target.checked }))} /> Ağır çekim (ekranda &quot;AĞIR ÇEKİM&quot; yazar)
          </label>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="btn-primary" data-replay-save-go style={btnSm} disabled={busy} onClick={() => save(true)}>{editId ? 'Kaydet ve yayına al' : 'Ekle ve yayına al'}</button>
            <button type="button" className="btn-secondary" data-replay-save style={btnSm} disabled={busy} onClick={() => save(false)}>{editId ? 'Kaydet' : 'Yalnız ekle'}</button>
            {editId && <button type="button" className="btn-secondary" style={btnSm} onClick={() => { setEditId(null); setForm(EMPTY) }}>Vazgeç</button>}
          </div>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: '#8E8EA8', marginTop: 10 }}>
            <input type="checkbox" data-replay-goscene checked={goScene} onChange={(e) => setGoScene(e.target.checked)} /> Yayına alınca yayını tekrar ekranına geçir
          </label>
        </div>

        {/* önizleme */}
        <div>
          <div style={{ position: 'relative', borderRadius: 8, overflow: 'hidden', background: 'repeating-linear-gradient(135deg, #15151d 0 18px, #111118 18px 36px)' }}>
            <span style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, color: '#4a4a5e', pointerEvents: 'none' }}>tekrar videosu burada görünür</span>
            {previewSrc
              ? <ScaledFrame src={previewSrc} title="Tekrar ekranı önizleme" frameKey={previewSrc} />
              : <div style={{ aspectRatio: '16 / 9' }} />}
          </div>
          <p style={{ fontSize: 11, color: '#8A8A94', margin: '6px 0 0' }}>Önizleme ekrandaki son tekrarı gösterir (yayına alınca güncellenir).</p>
        </div>
      </div>

      {/* işaret listesi */}
      <p style={{ fontSize: 13, fontWeight: 700, color: '#E2E2F0', margin: '16px 0 8px' }}>İşaretler ({list.length})</p>
      {!list.length && <p style={{ fontSize: 12, color: '#8A8A94' }}>Henüz işaret yok. Önemli bir an olduğunda yukarıdan ekleyin.</p>}
      <div style={{ display: 'grid', gap: 6 }}>
        {list.map((c) => {
          const t = teamOf(c.teamId); const p = playerOf(c.playerId); const on = c.id === onAirId
          return (
            <div key={c.id} data-replay-row={c.id} data-onair={on ? '1' : '0'} style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', background: on ? 'color-mix(in srgb, var(--wos-brand, var(--brand)) 10%, transparent)' : '#0D0D14', border: `1px solid ${on ? 'var(--brand)' : '#242322'}`, padding: '8px 10px', borderRadius: 8 }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--brand-ink)', background: 'var(--brand)', borderRadius: 4, padding: '2px 7px' }}>{TYPE_LABEL[c.eventType] || (c.eventType === 'MULTI_KILL' ? 'Çoklu eleme' : 'Öne çıkan an')}</span>
              <span style={{ fontSize: 12, color: '#B5B5CC', fontVariantNumeric: 'tabular-nums' }}>{fmt(c.timecodeSeconds)}</span>
              {t?.logo && <img src={resolveImg(t.logo)} alt="" style={{ width: 20, height: 20, objectFit: 'contain' }} />}
              <span style={{ fontSize: 13, color: '#E2E2F0', fontWeight: 600 }}>{p?.nickname || t?.teamName || '—'}</span>
              {p && t && <span style={{ fontSize: 12, color: '#8E8EA8' }}>{t.teamName}</span>}
              {c.slowMo && <span style={{ fontSize: 10, color: '#FFB4BE', border: '1px solid #1D284C', borderRadius: 4, padding: '1px 5px' }}>AĞIR ÇEKİM</span>}
              {c.description && <span style={{ fontSize: 12, color: '#9999BB', flex: '1 1 160px', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.description}</span>}
              {c.videoPath && <span title={c.videoPath} style={{ fontSize: 11, color: '#7DD3A8' }}>video yakalandı</span>}
              {on && <span style={{ fontSize: 10, fontWeight: 800, color: 'var(--brand-ink)', background: 'var(--brand)', borderRadius: 999, padding: '2px 8px' }}>EKRANDA</span>}
              <span style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
                <button type="button" className="btn-primary" data-replay-trigger={c.id} style={{ ...btnSm, padding: '3px 10px' }} disabled={busy} onClick={() => trigger(c.id)}>Yayına al</button>
                <button type="button" className="btn-secondary" style={{ ...btnSm, padding: '3px 8px' }} onClick={() => edit(c)}>Düzenle</button>
                <button type="button" className="btn-secondary" title="Bağlı OBS köprüsünün Replay Buffer'ını kaydeder" style={{ ...btnSm, padding: '3px 8px' }} onClick={() => capture(c)}>OBS&apos;ten yakala</button>
                <button type="button" className="btn-secondary" data-replay-delete={c.id} aria-label="Sil" style={{ ...btnSm, padding: '3px 8px' }} onClick={() => remove(c)}>✕</button>
              </span>
            </div>
          )
        })}
      </div>
      <style>{`@media (max-width: 900px) { [data-replay-panel] .replay-grid { grid-template-columns: minmax(0,1fr) !important } }`}</style>
    </div>
  )
}
