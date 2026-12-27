import { useCallback, useEffect, useRef, useState } from 'react'
import Head from 'next/head'
import { useRouter } from 'next/router'
import { SCENES, PHASES, sceneLabel, STATUS_LABELS } from '../../../components/broadcast-engine/sceneMeta'
import { LAYER_META } from '../../../components/broadcast-engine/LiveLayersCard'
import { API_URL } from '../../../components/broadcast-engine/styles'

// 2026-12-21 (B8) — telefon kumandası. Panel → Yayın masası → “Telefon kumandası” QR'ı ile açılır.
// Yetki adresteki kontrol anahtarındadır (giriş gerekmez; Stream Deck anahtarıyla aynı tür, ayrı üretilir).
// Yapabildikleri: sahne önizle/yayına al, Canlı maç katmanlarını aç-kapat, teknik ara başlat/bitir.
// Skor, maç durumu ve kadro bilerek YOK (yanlış dokunuşla geri dönüşü zor işler telefondan yapılmaz).
const INCIDENT_LABELS = {
  SERVER_RESTART: 'Sunucu yeniden başlıyor', PLAYER_DISCONNECT: 'Oyuncu bağlantısı koptu', OBS_FAILURE: 'Yayın sorunu',
  INTERNET_FAILURE: 'İnternet sorunu', API_FAILURE: 'Veri sorunu', GAME_CRASH: 'Oyun çöktü', ADMIN_REVIEW: 'Hakem incelemesi', OTHER: 'Diğer',
}
const C = { bg: '#0A0A0A', card: '#161616', line: '#2A2A2A', accent: 'var(--brand-2)', gold: 'var(--brand)', danger: '#FF3B6B', text: '#FFFFFF', dim: '#A3A3A3' }
const btn = (on, extra) => ({
  minHeight: 48, borderRadius: 10, border: `1px solid ${on ? C.gold : C.line}`, background: on ? C.accent : C.card,
  color: C.text, fontSize: 15, fontWeight: 700, padding: '10px 12px', textAlign: 'left', width: '100%', ...extra,
})

export default function RemoteControl() {
  const router = useRouter()
  const token = typeof router.query.token === 'string' ? router.query.token : ''
  const [state, setState] = useState(null)
  const [err, setErr] = useState('')
  const [matchId, setMatchId] = useState('')
  const [busy, setBusy] = useState('')
  const [note, setNote] = useState('')
  const [incType, setIncType] = useState('OTHER')
  const [incMin, setIncMin] = useState('')
  const pinned = useRef(false)

  const load = useCallback(async () => {
    if (!token) return
    try {
      const q = pinned.current && matchId ? `?matchId=${encodeURIComponent(matchId)}` : ''
      const r = await fetch(`${API_URL}/api/broadcast/control/${encodeURIComponent(token)}/state${q}`)
      const j = await r.json()
      if (!r.ok) { setErr(j.message || 'Bağlanılamadı'); return }
      setErr('')
      setState(j)
      if (!pinned.current) setMatchId(j.matchId || '')
    } catch { setErr('Sunucuya ulaşılamıyor. Telefon ile bilgisayar aynı ağda mı?') }
  }, [token, matchId])
  useEffect(() => {
    load()
    const t = setInterval(load, 3000)
    return () => clearInterval(t)
  }, [load])

  const act = async (path, label, body) => {
    if (!matchId || busy) return
    setBusy(label)
    try {
      const r = await fetch(`${API_URL}/api/broadcast/hotkey/${encodeURIComponent(token)}/${matchId}/${path}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}),
      })
      const j = await r.json().catch(() => ({}))
      setNote(r.ok ? `Tamam: ${label}` : (j.message || 'Yapılamadı'))
      if (r.ok && navigator.vibrate) navigator.vibrate(30)
      await load()
    } catch { setNote('Sunucuya ulaşılamıyor') }
    setBusy('')
  }

  const live = state?.live || {}
  const inIncident = live.activeScene === 'incident'
  return (
    <div style={{ minHeight: '100vh', background: C.bg, color: C.text, fontFamily: 'system-ui, sans-serif', padding: '14px 14px 40px', maxWidth: 560, margin: '0 auto' }}>
      <Head>
        <title>Yayın kumandası</title>
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
      </Head>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
        <span style={{ width: 10, height: 10, borderRadius: 5, background: err ? '#666' : C.gold }} />
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: 12, color: C.dim, letterSpacing: 1 }}>YAYIN KUMANDASI</div>
          <div style={{ fontSize: 17, fontWeight: 800 }}>{state?.tournament?.name || '…'}</div>
        </div>
      </div>
      {err && <div style={{ background: 'rgba(255,59,107,0.10)', border: `1px solid ${C.danger}`, borderRadius: 10, padding: 12, marginBottom: 12, fontSize: 14 }}>{err}</div>}

      {state && (
        <>
          <label style={{ fontSize: 12, color: C.dim }}>Maç</label>
          <select value={matchId} onChange={(e) => { pinned.current = true; setMatchId(e.target.value) }}
            style={{ width: '100%', minHeight: 46, background: C.card, color: C.text, border: `1px solid ${C.line}`, borderRadius: 10, fontSize: 16, padding: '0 10px', margin: '4px 0 12px' }}>
            {state.matches.map((m) => <option key={m.id} value={m.id}>Maç {m.matchNo}{m.mapName ? ` · ${m.mapName}` : ''} · {STATUS_LABELS[m.status] || m.status}</option>)}
          </select>

          <div style={{ background: C.card, border: `1px solid ${C.line}`, borderRadius: 12, padding: 12, marginBottom: 14 }}>
            <div style={{ fontSize: 12, color: C.dim }}>YAYINDA</div>
            <div style={{ fontSize: 20, fontWeight: 800, color: inIncident ? '#F6C400' : C.text }}>{sceneLabel(live.activeScene)}</div>
            <div style={{ fontSize: 13, color: C.dim, marginTop: 4 }}>Önizlemede: {live.previewScene ? sceneLabel(live.previewScene) : '—'}</div>
            {live.previewScene && (
              <button style={btn(true, { marginTop: 10, textAlign: 'center' })} disabled={!!busy} onClick={() => act('take', 'Yayına alındı')}>
                Önizlemedekini yayına al
              </button>
            )}
          </div>

          <h3 style={{ fontSize: 14, color: C.dim, margin: '0 0 8px' }}>Teknik ara</h3>
          <div style={{ background: C.card, border: `1px solid ${inIncident ? '#F6C400' : C.line}`, borderRadius: 12, padding: 12, marginBottom: 14 }}>
            {inIncident ? (
              <>
                <div style={{ fontSize: 14, marginBottom: 10 }}>Ara sürüyor: {live.incident?.reason || ''}</div>
                <button style={btn(true, { textAlign: 'center' })} disabled={!!busy} onClick={() => act('incident/end', 'Teknik ara bitti')}>Arayı bitir, önceki ekrana dön</button>
              </>
            ) : (
              <>
                <select value={incType} onChange={(e) => setIncType(e.target.value)}
                  style={{ width: '100%', minHeight: 46, background: C.bg, color: C.text, border: `1px solid ${C.line}`, borderRadius: 10, fontSize: 16, padding: '0 10px', marginBottom: 8 }}>
                  {(state.incidentTypes || Object.keys(INCIDENT_LABELS)).map((k) => <option key={k} value={k}>{INCIDENT_LABELS[k] || k}</option>)}
                </select>
                <input inputMode="numeric" placeholder="Süre (dk, boş = belirsiz)" value={incMin} onChange={(e) => setIncMin(e.target.value.replace(/\D/g, '').slice(0, 3))}
                  style={{ width: '100%', minHeight: 46, background: C.bg, color: C.text, border: `1px solid ${C.line}`, borderRadius: 10, fontSize: 16, padding: '0 10px', marginBottom: 8 }} />
                <button style={btn(false, { textAlign: 'center', borderColor: '#F6C400', color: '#F6C400' })} disabled={!!busy}
                  onClick={() => act('incident/start', 'Teknik ara başladı', { type: incType, minutes: incMin ? Number(incMin) : null })}>
                  Teknik arayı başlat
                </button>
              </>
            )}
          </div>

          {live.activeScene === 'live' && (
            <>
              <h3 style={{ fontSize: 14, color: C.dim, margin: '0 0 8px' }}>Canlı maç katmanları</h3>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 14 }}>
                {Object.keys(LAYER_META).map((k) => (
                  <button key={k} style={btn(!!live.layers?.[k])} disabled={!!busy} onClick={() => act(`layer/${k}`, `${LAYER_META[k][0]} ${live.layers?.[k] ? 'kapatıldı' : 'açıldı'}`)}>
                    {LAYER_META[k][0]}
                    <div style={{ fontSize: 12, fontWeight: 400, opacity: 0.8 }}>{live.layers?.[k] ? 'Açık' : 'Kapalı'}</div>
                  </button>
                ))}
              </div>
            </>
          )}

          {PHASES.map((ph) => (
            <div key={ph.key} style={{ marginBottom: 14 }}>
              <h3 style={{ fontSize: 14, color: C.dim, margin: '0 0 8px' }}>{ph.label}</h3>
              <div style={{ display: 'grid', gap: 8 }}>
                {Object.entries(SCENES).filter(([, s]) => s.phase === ph.key).map(([key, s]) => (
                  <div key={key} style={{ display: 'flex', gap: 8 }}>
                    <button style={btn(live.activeScene === key, { flex: 1 })} disabled={!!busy} onClick={() => act(`scene/${key}`, `${s.label} yayında`)}>
                      {s.label}{live.activeScene === key ? ' · YAYINDA' : ''}
                    </button>
                    <button style={btn(live.previewScene === key, { width: 96, textAlign: 'center', fontSize: 13 })} disabled={!!busy} onClick={() => act(`preview/${key}`, `${s.label} önizlemede`)}>
                      Önizle
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ))}
          <p style={{ fontSize: 12, color: C.dim, lineHeight: 1.5 }}>
            Sahne düğmesi doğrudan yayına alır; emin değilseniz “Önizle” ile seçip “Önizlemedekini yayına al”a basın. Skor ve maç durumu telefondan değiştirilmez, paneli kullanın.
          </p>
        </>
      )}
      {note && <div style={{ position: 'fixed', left: 14, right: 14, bottom: 14, background: '#1F1F1F', border: `1px solid ${C.line}`, borderRadius: 10, padding: 12, fontSize: 14, textAlign: 'center' }}>{busy ? `${busy}…` : note}</div>}
    </div>
  )
}
