import { useState, useEffect } from 'react'
import { btnSm, label, section, h2 } from './styles'
import { getObsConfig } from '../../hooks/useObsWebSocket'
import { keepText } from '../../lib/autoTranslateDom' // 2026-11-29 — çevrilmeyecek değerler

// Sahneler — admin bunları KENDİ OBS'indeki gerçek sahne adlarına eşler.
const SCENE_KEYS = [
  'master', 'starting', 'live', 'leaderboard',
  'full-map', 'match-ranking', 'overall-ranking', 'wwcd',
  'highlight', 'replay', 'top-eliminator', 'team-spotlight',
  'endgame', 'sponsor-lower-third', 'incident',
]

// Aşama 11 — OBS WebSocket ayar paneli. Bağlantı ve sahne eşlemesi SADECE bu
// tarayıcıda (localStorage) saklanır — backend'e hiç gönderilmez, çünkü bu
// tamamen adminin kendi makinesine özel bir ayardır (bkz. useObsWebSocket.js
// yorumu). DOĞRULANMADI: gerçek bir OBS örneği bu ortamda mevcut değil.
export default function ObsWebSocketPanel({ obs }) {
  const [form, setForm] = useState({ host: 'localhost', port: 4455, password: '' })
  const [sceneMap, setSceneMap] = useState({})
  const [autoTrigger, setAutoTrigger] = useState(false)

  useEffect(() => {
    const saved = getObsConfig()
    if (saved) {
      setForm({ host: saved.host || 'localhost', port: saved.port || 4455, password: saved.password || '' })
      setSceneMap(saved.sceneMap || {})
      setAutoTrigger(!!saved.autoTrigger)
    }
  }, [])

  const handleConnect = () => obs.connect({ ...form, sceneMap, autoTrigger })
  const saveMapping = (key, value) => setSceneMap(next => ({ ...next, [key]: value }))
  const persistMapping = () => {
    const saved = getObsConfig() || {}
    localStorage.setItem('wos_obs_ws_config', JSON.stringify({ ...saved, ...form, sceneMap, autoTrigger }))
  }

  return (
    <div className="card" style={section}>
      <p style={h2}>OBS doğrudan bağlantı (deneysel, bu tarayıcıdan)</p>
      <p style={{ fontSize: 12, color: '#9999BB', marginBottom: 10 }}>
        Bu ayar SADECE bu tarayıcıda saklanır — sunucuya gönderilmez (adminin kendi bilgisayarındaki OBS&apos;e, genelde <code>localhost:4455</code>&apos;e bağlanır). OBS 28+&apos;te Araçlar → WebSocket Sunucu Ayarları&apos;ndan etkinleştirilir.
        Faz 3 — güvenlik açısından önerilen yol aşağıdaki <strong style={{ color: 'var(--brand)' }}>OBS köprüsü</strong> bölümüdür (OBS şifresi tarayıcıya hiç girmez, uzaktan kontrol mümkün olur); bu panel geriye dönük uyumluluk için korunuyor.
      </p>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end', marginBottom: 10 }}>
        <div><label style={label}>Host</label><input className="input" style={{ width: 140 }} value={form.host} onChange={e => setForm(f => ({ ...f, host: e.target.value }))} /></div>
        <div><label style={label}>Port</label><input className="input" type="number" style={{ width: 90 }} value={form.port} onChange={e => setForm(f => ({ ...f, port: parseInt(e.target.value) || 4455 }))} /></div>
        <div><label style={label}>Şifre (opsiyonel)</label><input className="input" type="password" style={{ width: 160 }} value={keepText(form.password)} onChange={e => setForm(f => ({ ...f, password: e.target.value }))} /></div>
        {!obs.connected ? (
          <button className="btn-primary" style={btnSm} onClick={handleConnect}>Bağlan</button>
        ) : (
          <button className="btn-secondary" style={btnSm} onClick={obs.disconnect}>Bağlantıyı Kes</button>
        )}
        <span style={{ fontSize: 12, color: obs.connected ? '#00C776' : '#8A8A94' }}>{obs.connected ? '● Bağlı' : '○ Bağlı değil'}</span>
      </div>
      {obs.error && <p style={{ fontSize: 12, color: '#FF3B6B', marginBottom: 10 }}>{obs.error}</p>}

      <label style={{ ...label, display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
        <input type="checkbox" checked={autoTrigger} onChange={e => { setAutoTrigger(e.target.checked); persistMapping() }} />
        TAKE yapıldığında OBS sahnesini otomatik değiştir
      </label>

      <p style={{ ...label, marginTop: 12 }}>Sahne eşlemesi (yayın sahnesi → OBS&apos;teki gerçek sahne adı)</p>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(220px,1fr))', gap: 6, marginBottom: 10 }}>
        {SCENE_KEYS.map(key => (
          <div key={key} style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <span style={{ fontSize: 11, color: '#8A8A94', width: 100, flexShrink: 0 }}>{key}</span>
            <input className="input" style={{ flex: 1 }} placeholder="OBS sahne adı" value={sceneMap[key] || ''} onChange={e => saveMapping(key, e.target.value)} onBlur={persistMapping} />
          </div>
        ))}
      </div>
      <button className="btn-secondary" style={btnSm} onClick={persistMapping}>Eşlemeyi Kaydet</button>
    </div>
  )
}
