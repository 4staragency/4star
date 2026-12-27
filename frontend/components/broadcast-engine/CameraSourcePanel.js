import { useState, useEffect, useCallback } from 'react'
import api from '../../lib/api'
import toast from 'react-hot-toast'
import { btnSm, label, section, h2 } from './styles'
import { keepText } from '../../lib/autoTranslateDom' // 2026-11-29 — çevrilmeyecek değerler

// İkinci tur Faz E (yayın motoru v2 şartnamesi bölüm 25 — Player Camera PIP). Mevcut
// tekil pipStreamUrl (SceneSwitcher.js) BİLİNÇLİ OLARAK dokunulmadı — bu AYRI
// bir panel, birden fazla konumlandırılabilir kamera yönetir.
const SOURCE_TYPES = [
  { value: 'BROWSER_URL', label: 'Browser URL (embed)', real: true },
  { value: 'TWITCH_EMBED', label: 'Twitch Embed (kanal adı)', real: true },
  { value: 'YOUTUBE_EMBED', label: 'YouTube Embed (video ID/URL)', real: true },
  { value: 'SRT', label: 'SRT (yapılandırılmadı — sadece kayıt)', real: false },
  { value: 'RTMP', label: 'RTMP (yapılandırılmadı — sadece kayıt)', real: false },
  { value: 'NDI', label: 'NDI (yapılandırılmadı — sadece kayıt)', real: false },
  { value: 'WHIP', label: 'WHIP (yapılandırılmadı — sadece kayıt)', real: false },
]

const emptyForm = { label: '', sourceType: 'BROWSER_URL', url: '', teamId: '', playerId: '', isMuted: true, delayMs: 0, posXPct: 0.75, posYPct: 0.70, scalePct: 0.18 }

export default function CameraSourcePanel({ matchId, teams, players }) {
  const [sources, setSources] = useState([])
  const [form, setForm] = useState(emptyForm)
  const [busy, setBusy] = useState(false)

  const fetchSources = useCallback(async () => {
    if (!matchId) return
    try {
      const r = await api.get(`/broadcast/matches/${matchId}/camera-sources`)
      setSources(r.data.cameraSources)
    } catch (e) {}
  }, [matchId])

  useEffect(() => { fetchSources() }, [fetchSources])

  const addSource = async () => {
    if (!form.label.trim()) return toast.error('Etiket zorunlu')
    setBusy(true)
    try {
      await api.post(`/broadcast/matches/${matchId}/camera-sources`, {
        ...form, teamId: form.teamId || undefined, playerId: form.playerId || undefined,
        delayMs: parseInt(form.delayMs) || 0, posXPct: parseFloat(form.posXPct), posYPct: parseFloat(form.posYPct), scalePct: parseFloat(form.scalePct),
      })
      toast.success('Kamera kaynağı eklendi')
      setForm(emptyForm)
      fetchSources()
    } catch (e) { toast.error(e.response?.data?.message || 'Hata') }
    setBusy(false)
  }

  const patchSource = async (id, patch) => {
    try {
      await api.patch(`/broadcast/matches/${matchId}/camera-sources/${id}`, patch)
      fetchSources()
    } catch (e) { toast.error(e.response?.data?.message || 'Hata') }
  }

  const removeSource = async (id) => {
    try {
      await api.delete(`/broadcast/matches/${matchId}/camera-sources/${id}`)
      toast.success('Kaldırıldı')
      fetchSources()
    } catch (e) { toast.error(e.response?.data?.message || 'Hata') }
  }

  if (!matchId) return null
  const selectedType = SOURCE_TYPES.find((t) => t.value === form.sourceType)

  return (
    <div className="card" style={section}>
      <p style={h2}>Oyuncu kameraları</p>
      <p style={{ fontSize: 11, color: '#5C5C66', marginBottom: 12 }}>
        Sadece Browser URL/Twitch/YouTube embed GERÇEKTEN yayınlanır — SRT/RTMP/NDI/WHIP için gerçek bir medya sunucusu yok, sadece kayıt olarak tutulur ve overlay&apos;de &quot;yapılandırılmadı&quot; gösterilir.
      </p>

      {sources.length > 0 && (
        <div style={{ display: 'grid', gap: 6, marginBottom: 14 }}>
          {sources.map((s) => (
            <div key={s.id} style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 12, background: '#0D0D14', padding: '8px 10px', borderRadius: 6 }}>
              <span style={{ width: 8, height: 8, borderRadius: '50%', background: s.isActive ? '#00C776' : '#8A8A94', flexShrink: 0 }} />
              <span style={{ color: '#E2E2F0', width: 140 }}>{s.label}</span>
              <span style={{ color: '#9999BB' }}>{s.sourceType}</span>
              <span style={{ color: '#8A8A94' }}>{s.isMuted ? 'sessiz' : 'sesli'} · {s.delayMs}ms gecikme</span>
              <button className="btn-secondary" style={btnSm} onClick={() => patchSource(s.id, { isActive: !s.isActive })}>{s.isActive ? 'Devre Dışı Bırak' : 'Etkinleştir'}</button>
              <button className="btn-secondary" style={{ ...btnSm, color: '#FF3B6B' }} onClick={() => removeSource(s.id)}>Sil</button>
            </div>
          ))}
        </div>
      )}

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <div>
          <label style={label}>Etiket</label>
          <input className="input" style={{ width: 140 }} value={form.label} onChange={(e) => setForm((f) => ({ ...f, label: e.target.value }))} placeholder="Oyuncu adı" />
        </div>
        <div>
          <label style={label}>Kaynak Türü</label>
          <select className="input" style={{ width: 220 }} value={form.sourceType} onChange={(e) => setForm((f) => ({ ...f, sourceType: e.target.value }))}>
            {SOURCE_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
          </select>
        </div>
        {selectedType?.real && (
          <div>
            <label style={label}>{form.sourceType === 'TWITCH_EMBED' ? 'Kanal Adı' : form.sourceType === 'YOUTUBE_EMBED' ? 'Video ID/URL' : 'Embed URL'}</label>
            <input className="input" style={{ width: 220 }} value={form.url} onChange={(e) => setForm((f) => ({ ...f, url: e.target.value }))} />
          </div>
        )}
        {teams?.length > 0 && (
          <div>
            <label style={label}>Takım (opsiyonel)</label>
            <select className="input" style={{ width: 140 }} value={form.teamId} onChange={(e) => setForm((f) => ({ ...f, teamId: e.target.value, playerId: '' }))}>
              <option value="">—</option>
              {teams.map((t) => <option key={t.id} value={t.id}>{keepText(t.teamName)}</option>)}
            </select>
          </div>
        )}
        {form.teamId && players?.length > 0 && (
          <div>
            <label style={label}>Oyuncu (opsiyonel)</label>
            <select className="input" style={{ width: 140 }} value={form.playerId} onChange={(e) => setForm((f) => ({ ...f, playerId: e.target.value }))}>
              <option value="">—</option>
              {players.filter((p) => p.teamId === form.teamId).map((p) => <option key={p.id} value={p.id}>{p.nickname}</option>)}
            </select>
          </div>
        )}
        <div>
          <label style={label}>Gecikme (ms)</label>
          <input className="input" style={{ width: 80 }} type="number" value={form.delayMs} onChange={(e) => setForm((f) => ({ ...f, delayMs: e.target.value }))} />
        </div>
        <div>
          <label style={label}>Konum X/Y (0-1)</label>
          <div style={{ display: 'flex', gap: 4 }}>
            <input className="input" style={{ width: 60 }} type="number" step="0.01" min="0" max="1" value={form.posXPct} onChange={(e) => setForm((f) => ({ ...f, posXPct: e.target.value }))} />
            <input className="input" style={{ width: 60 }} type="number" step="0.01" min="0" max="1" value={form.posYPct} onChange={(e) => setForm((f) => ({ ...f, posYPct: e.target.value }))} />
          </div>
        </div>
        <div>
          <label style={label}>Boyut (0-1)</label>
          <input className="input" style={{ width: 70 }} type="number" step="0.01" min="0.02" max="1" value={form.scalePct} onChange={(e) => setForm((f) => ({ ...f, scalePct: e.target.value }))} />
        </div>
        <label style={{ ...label, display: 'flex', alignItems: 'center', gap: 4 }}>
          <input type="checkbox" checked={form.isMuted} onChange={(e) => setForm((f) => ({ ...f, isMuted: e.target.checked }))} /> Sessiz
        </label>
        <button className="btn-primary" style={btnSm} disabled={busy} onClick={addSource}>Ekle</button>
      </div>
    </div>
  )
}
