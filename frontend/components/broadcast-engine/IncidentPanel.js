import { useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import api from '../../lib/api'
import { INCIDENT_TYPES, incidentType, parseIncident } from '../broadcast/incident'
import { sceneLabel } from './sceneMeta'
import { btnSm, section, h2, label } from './styles'

// Teknik ara: maç durumundan ayrı "acil durum" kartı. Başlatınca önizleme beklemeden yayına girer.
const MINUTES = [null, 2, 5, 10, 15, 30]
const chip = (on) => ({ padding: '9px 14px', borderRadius: 9, fontSize: 13, fontWeight: 600, cursor: 'pointer', border: `1px solid ${on ? 'var(--brand)' : '#3F3E3D'}`, background: on ? 'rgba(212,162,46,0.18)' : 'transparent', color: '#E2E2F0' })
const clock = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`

export default function IncidentPanel({ matchId, matchState, onChanged }) {
  const live = matchState?.liveState
  const active = live?.activeScene === 'incident'
  const info = active ? parseIncident(live) : {}
  const [type, setType] = useState('SERVER_RESTART')
  const [reason, setReason] = useState(INCIDENT_TYPES[0].reason)
  const [minutes, setMinutes] = useState(null)
  const [busy, setBusy] = useState(false)
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    if (!active) return undefined
    setNow(Date.now())
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [active])
  // süren aranın sebebi forma gelsin (sayfa yenilenince ya da başka operatör başlatınca)
  useEffect(() => {
    if (!active) return
    if (live.incidentReason) setReason(live.incidentReason)
    if (info.type) setType(info.type)
  }, [active, live?.incidentReason, info.type])

  const pick = (t) => {
    // kendi yazdığı sebep korunur, yalnız boş ya da hazır metin değişir
    if (!reason.trim() || INCIDENT_TYPES.some((x) => x.reason === reason)) setReason(t.reason)
    setType(t.key)
  }
  const send = async (path, body, ok) => {
    setBusy(true)
    try {
      await api.post(`/broadcast/matches/${matchId}/incident/${path}`, body)
      toast.success(ok)
      onChanged()
    } catch (e) { toast.error(e.response?.data?.message || 'Hata') }
    setBusy(false)
  }
  const save = (body, ok) => {
    if (!reason.trim()) return toast.error('Teknik ara sebebi zorunlu')
    return send('start', { type, reason, ...body }, ok)
  }
  const passed = info.startedAt ? Math.max(0, Math.floor((now - new Date(info.startedAt)) / 1000)) : null
  const left = info.endsAt ? Math.max(0, Math.ceil((new Date(info.endsAt) - now) / 1000)) : null
  const back = info.from && info.from !== 'live' ? info.from : null

  return (
    <div className="card" data-incident-panel style={{ ...section, border: active ? '1px solid #F6C400' : undefined }}>
      <p style={h2}>5 · Teknik ara (acil durum)</p>
      <p style={{ fontSize: 13, color: '#9999BB', marginBottom: 14 }}>
        Sunucu çöktü, oyun durdu gibi durumlarda yayını hemen “Teknik ara” ekranına alır. Sebep ve süre izleyiciye görünür.
      </p>

      {active && (
        <div data-inc-active style={{ padding: 14, borderRadius: 10, background: 'rgba(246,196,0,0.1)', marginBottom: 16 }}>
          <p style={{ fontSize: 14, fontWeight: 700, color: '#F6C400', marginBottom: 4 }}>Yayın teknik arada{incidentType(info.type) ? ` · ${incidentType(info.type).label}` : ''}</p>
          <p style={{ fontSize: 13, color: '#E2E2F0', marginBottom: 12, overflowWrap: 'anywhere' }}>
            {live.incidentReason}
            {passed != null && ` · ${clock(passed)} geçti`}
            {left != null && (left > 0 ? ` · ${clock(left)} kaldı` : ' · tahmini süre doldu, ekranda “Çok az kaldı” yazıyor')}
          </p>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {back && <button data-inc-back className="btn-primary" style={btnSm} disabled={busy} onClick={() => send('end', { resumeScene: back }, 'Teknik ara bitti')}>Arayı bitir, “{sceneLabel(back)}” ekranına dön</button>}
            <button data-inc-live className={back ? 'btn-secondary' : 'btn-primary'} style={btnSm} disabled={busy} onClick={() => send('end', { resumeScene: 'live' }, 'Teknik ara bitti')}>{back ? 'Canlı maça geç' : 'Arayı bitir, canlı maça dön'}</button>
          </div>
        </div>
      )}

      <p style={label}>Ne oldu?</p>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>
        {INCIDENT_TYPES.map((t) => <button key={t.key} type="button" data-inc-type={t.key} aria-pressed={type === t.key} style={chip(type === t.key)} onClick={() => pick(t)}>{t.label}</button>)}
      </div>
      <label style={label} htmlFor="inc-reason">Ekranda yazacak sebep ({reason.length}/120)</label>
      <input id="inc-reason" data-inc-reason className="input" maxLength={120} style={{ width: '100%', maxWidth: 640, marginBottom: 14 }} value={reason} onChange={(e) => setReason(e.target.value)} />
      <p style={label}>{active ? 'Kalan süreyi değiştir (şu andan itibaren)' : 'Tahmini süre'}</p>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: active ? 14 : 16 }}>
        {MINUTES.map((m) => {
          const on = active ? (m === null && !info.endsAt) : minutes === m
          return <button key={m ?? 0} type="button" data-inc-min={m ?? 0} aria-pressed={on} disabled={busy} style={chip(on)} onClick={() => (active ? save({ minutes: m }, 'Süre güncellendi') : setMinutes(m))}>{m ? `${m} dk` : 'Belirsiz'}</button>
        })}
      </div>
      {active
        ? <button data-inc-update className="btn-secondary" style={btnSm} disabled={busy} onClick={() => save({}, 'Ekran güncellendi')}>Sebebi güncelle</button>
        : <button data-inc-start className="btn-primary" style={btnSm} disabled={busy} onClick={() => save({ minutes }, 'Teknik ara yayında')}>Teknik arayı başlat</button>}
    </div>
  )
}
