import { useState, useEffect } from 'react'
import { btnSm, label, section, h2 } from './styles'
import { keepText } from '../../lib/autoTranslateDom' // 2026-11-29 — çevrilmeyecek değerler
import { SCENES, PHASES, sceneLabel } from './sceneMeta'

// 2026-12-14 (kullanıcı: "hangi tuş ne işe yarıyor belli değil") — sahneler
// Türkçe adla, maç öncesi / sırası / sonrası gruplarında; her düğmenin altında
// ne gösterdiği yazar. İşleyiş aynı: seçim yalnız ÖNİZLEME'ye gider, yayına
// "Yayına al" ile çıkar (Denetim madde-11).
const btn = (active) => ({
  textAlign: 'left', padding: '10px 12px', borderRadius: 8, cursor: 'pointer', minHeight: 58,
  border: `1px solid ${active ? '#F6C400' : '#2C2B2A'}`, background: active ? 'rgba(246,196,0,0.10)' : '#0D0D14',
  color: '#E2E2F0', display: 'flex', flexDirection: 'column', gap: 3,
})

export default function SceneSwitcher({ lockedByOther, matchState, setPreview, takeScene }) {
  const ls = matchState?.liveState || {}
  const same = ls.previewScene && ls.previewScene === ls.activeScene
  return (
    <div className="card" style={section}>
      <p style={h2}>2 · Ekrana ne gelecek? (Sahne)</p>
      <p style={{ fontSize: 12, color: '#9999BB', marginBottom: 12, lineHeight: 1.6 }}>
        Bir sahneye tıklayın — önce yalnız aşağıdaki <b style={{ color: '#F6C400' }}>ÖNİZLEME</b> ekranında görünür, izleyici görmez.
        Doğruysa <b style={{ color: '#FF3B6B' }}>Yayına al</b> düğmesine basın.
      </p>

      {PHASES.map((p) => (
        <div key={p.key} style={{ marginBottom: 12 }}>
          <p style={{ fontSize: 11, color: '#8A8A94', textTransform: 'uppercase', letterSpacing: 1, marginBottom: 6 }}>{p.label}</p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))', gap: 8 }}>
            {Object.entries(SCENES).filter(([, s]) => s.phase === p.key).map(([key, s]) => {
              const isPreview = ls.previewScene === key
              const isLive = ls.activeScene === key
              return (
                <button key={key} type="button" disabled={!!lockedByOther} style={btn(isPreview)} onClick={() => setPreview(key)}>
                  <span style={{ fontSize: 13, fontWeight: 700, display: 'flex', gap: 6, alignItems: 'center' }}>
                    {s.label}
                    {isLive && <span style={{ fontSize: 9, fontWeight: 800, background: 'var(--brand)', color: 'var(--brand-ink)', padding: '1px 5px', borderRadius: 4 }}>YAYINDA</span>}
                  </span>
                  <span style={{ fontSize: 11, color: '#8E8EA8', lineHeight: 1.4 }}>{s.desc}</span>
                </button>
              )
            })}
          </div>
        </div>
      ))}

      <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', background: '#0A0A12', border: '1px solid #2C2B2A', borderRadius: 10, padding: 12, marginTop: 4 }}>
        <div style={{ fontSize: 13, lineHeight: 1.7 }}>
          <div><span style={{ color: '#F6C400' }}>Önizlemede:</span> <b>{sceneLabel(ls.previewScene)}</b></div>
          <div><span style={{ color: '#FF3B6B' }}>Yayında:</span> <b>{sceneLabel(ls.activeScene)}</b></div>
        </div>
        <button className="btn-primary" style={{ marginLeft: 'auto', padding: '12px 26px', fontSize: 15, fontWeight: 800, background: 'var(--brand)' }}
          disabled={!!lockedByOther || !ls.previewScene || same} onClick={takeScene}>
          Yayına al
        </button>
        {same && <span style={{ fontSize: 11, color: '#8A8A94', width: '100%' }}>Önizlemedeki sahne zaten yayında. Başka bir sahne seçin.</span>}
      </div>
    </div>
  )
}

// Ekrandaki bilgiler — önceden sahne kartının altına sıkışmıştı.
export function LiveInfoPanel({
  lockedByOther, matchState, liveStateForm, setLiveStateForm, updateLiveState,
  countdownInput, setCountdownInput, startCountdown, stopCountdown,
}) {
  const countdownEndsAt = matchState?.liveState?.countdownEndsAt
  const countdownRunning = countdownEndsAt && new Date(countdownEndsAt).getTime() > Date.now()
  const [pipUrlInput, setPipUrlInput] = useState(matchState?.liveState?.pipStreamUrl || '')
  useEffect(() => { setPipUrlInput(matchState?.liveState?.pipStreamUrl || '') }, [matchState?.liveState?.pipStreamUrl])

  const row = { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }
  const block = { borderTop: '1px solid #242322', paddingTop: 14, marginTop: 14 }
  const hint = { fontSize: 11, color: '#8A8A94', marginTop: 4 }

  return (
    <div className="card" style={section}>
      <p style={h2}>4 · Ekrandaki bilgiler</p>
      <p style={{ fontSize: 12, color: '#9999BB' }}>Overlay&apos;de görünen sayaç ve bilgileri buradan değiştirirsiniz. Değişiklik anında ekrana gelir.</p>

      <div style={block}>
        <p style={{ fontSize: 13, fontWeight: 700, color: '#E2E2F0', marginBottom: 8 }}>Geri sayım</p>
        <div style={row}>
          <div><label style={label}>Süre (saniye)</label><input className="input" type="number" style={{ width: 110 }} value={countdownInput} onChange={e => setCountdownInput(e.target.value)} /></div>
          <button className="btn-primary" style={btnSm} disabled={!!lockedByOther} onClick={() => startCountdown(parseInt(countdownInput) || 0)}>Başlat</button>
          <button className="btn-secondary" style={btnSm} disabled={!!lockedByOther || !countdownRunning} onClick={stopCountdown}>Durdur</button>
          {countdownRunning && <span style={{ fontSize: 12, color: '#00C776' }}>Çalışıyor — ekranda kendiliğinden azalır.</span>}
        </div>
        <p style={hint}>&quot;Yayın başlıyor&quot; ekranındaki sayaç.</p>
      </div>

      <div style={block}>
        <p style={{ fontSize: 13, fontWeight: 700, color: '#E2E2F0', marginBottom: 8 }}>Kalan oyuncu / takım ve çember</p>
        <div style={row}>
          <div><label style={label}>Kalan oyuncu</label><input className="input" type="number" style={{ width: 100 }} value={liveStateForm.remainingPlayers} onChange={e => setLiveStateForm(f => ({ ...f, remainingPlayers: parseInt(e.target.value) || 0 }))} /></div>
          <div><label style={label}>Kalan takım</label><input className="input" type="number" style={{ width: 100 }} value={liveStateForm.remainingTeams} onChange={e => setLiveStateForm(f => ({ ...f, remainingTeams: parseInt(e.target.value) || 0 }))} /></div>
          <div><label style={label}>Çember (aşama)</label><input className="input" type="number" style={{ width: 100 }} value={liveStateForm.circleStage} onChange={e => setLiveStateForm(f => ({ ...f, circleStage: parseInt(e.target.value) || 1 }))} /></div>
          <button className="btn-primary" style={btnSm} disabled={!!lockedByOther} onClick={() => updateLiveState(liveStateForm)}>Kaydet</button>
        </div>
        <p style={hint}>PUBG verisi otomatik geliyorsa bunlar kendiliğinden güncellenir; elle yalnız veri yoksa girin.</p>
      </div>

      <div style={block}>
        <p style={{ fontSize: 13, fontWeight: 700, color: '#E2E2F0', marginBottom: 8 }}>Öne çıkan takım</p>
        <select className="input" style={{ minWidth: 240 }} disabled={!!lockedByOther} value={matchState?.liveState?.selectedTeamId || ''} onChange={e => updateLiveState({ selectedTeamId: e.target.value || null })}>
          <option value="">— seçilmedi —</option>
          {(matchState?.teams || []).map(t => <option key={t.id} value={t.id}>{keepText(t.teamName)}</option>)}
        </select>
        <p style={hint}>&quot;Takım tanıtımı&quot; sahnesi bu takımı gösterir.</p>
      </div>

      <div style={block}>
        <p style={{ fontSize: 13, fontWeight: 700, color: '#E2E2F0', marginBottom: 8 }}>Yedek kamera linki</p>
        <div style={row}>
          <input className="input" style={{ flex: 1, minWidth: 260 }} placeholder="https://player.twitch.tv/?channel=..." value={pipUrlInput} onChange={e => setPipUrlInput(e.target.value)} />
          <button className="btn-primary" style={btnSm} disabled={!!lockedByOther} onClick={() => updateLiveState({ pipStreamUrl: pipUrlInput.trim() || null })}>Kaydet</button>
        </div>
        <p style={hint}>Canlı maç ekranının sağ altındaki kamera. Oyuncuya özel kameralar &quot;OBS ve Ekranlar → Kameralar&quot;dadır; o yoksa bu link kullanılır. Boş bırakılırsa kutu görünmez.</p>
      </div>
    </div>
  )
}
