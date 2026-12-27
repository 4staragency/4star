import { useEffect, useRef, useState } from 'react'
import { JOBS, JOB_KEYS, REGION_DEFS, REGION_JOB, REGION_KEYS } from '../../../lib/vision/regions'
import { KIND_LABEL } from '../../../lib/vision/killIcons'
import { resolveImg } from '../styles'

// Gözlemci ekranındaki tek bir görüntü (2026-12-19, üç ekran). Görüntü öğesi hep aynı yerde kalır:
// ekran büyüyüp küçülürken okuma ve canlı aktarım kesilmez.
export const GAME_AREA = '__game'
export const MAP_AREA = '__map'
const C = { line: '#2B2A29', text: '#E5E5F0', dim: '#8E8EA8', accent: 'var(--brand)', ok: '#00C776', warn: '#F6C400', blue: '#38BDF8' }
const pct = (v) => `${(v * 100).toFixed(3)}%`
const clamp = (v) => Math.min(1, Math.max(0, v))

export function TeamMark({ team, size, ok }) {
  return team?.logo && ok
    ? <img src={resolveImg(team.logo)} alt="" style={{ width: size, height: size, objectFit: 'contain', display: 'block' }} />
    : <span style={{ width: size, height: size, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: size * 0.4, fontWeight: 800, color: '#fff' }}>{team ? (team.teamName || '?').slice(0, 2).toUpperCase() : '?'}</span>
}

export default function ScreenPane({ i, screen, setEl, active, onActivate, jobs, boxes, rect: g, mapBox, sel, view, onCommit, hud, recentKills, now, teams, logoState, devices, usedDevices, onScreen, onDevice, onFile, onClose, btn }) {
  const areaRef = useRef(null)
  const videoRef = useRef(null)
  const drag = useRef(null)
  const [draft, setDraft] = useState(null) // çizim bitene kadar okunan/yayınlanan alan değişmez
  const [pv, setPv] = useState({ w: 0, h: 0 })
  const { kind, url, stream } = screen

  useEffect(() => {
    const v = videoRef.current
    if (!v) return
    if (stream) { v.srcObject = stream; v.play().catch(() => {}) } else if (url) { v.srcObject = null; v.src = url }
  }, [stream, url, kind])
  useEffect(() => {
    const el = areaRef.current
    if (!el || typeof ResizeObserver === 'undefined') return undefined
    const ro = new ResizeObserver(() => setPv({ w: el.clientWidth, h: el.clientHeight }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const whole = sel === GAME_AREA || sel === MAP_AREA // bütün görüntüye göre çizilir
  const canDraw = active && !!kind && (sel === GAME_AREA || (sel === MAP_AREA ? jobs.map === i : view === 'ayar' && jobs[REGION_JOB[sel]] === i))
  const point = (ev) => {
    const r = areaRef.current.getBoundingClientRect()
    const x = clamp((ev.clientX - r.left) / r.width), y = clamp((ev.clientY - r.top) / r.height)
    return whole ? [x, y] : [clamp((x - g[0]) / (g[2] - g[0])), clamp((y - g[1]) / (g[3] - g[1]))]
  }
  const onDown = (ev) => {
    if (!active) return onActivate()
    if (!canDraw) return undefined
    drag.current = point(ev)
    ev.preventDefault()
    return undefined
  }
  const onMove = (ev) => {
    if (!drag.current) return
    const [x, y] = point(ev), [sx, sy] = drag.current
    const b = [Math.min(sx, x), Math.min(sy, y), Math.max(sx, x), Math.max(sy, y)].map((v) => Number(v.toFixed(4)))
    if (b[2] - b[0] > 0.005 && b[3] - b[1] > 0.005) setDraft(b)
  }
  const onUp = () => {
    if (!drag.current) return
    drag.current = null
    if (draft) onCommit(sel, draft)
    setDraft(null)
  }

  const toFull = (b) => [g[0] + b[0] * (g[2] - g[0]), g[1] + b[1] * (g[3] - g[1]), g[0] + b[2] * (g[2] - g[0]), g[1] + b[3] * (g[3] - g[1])]
  const at = (b) => ({ position: 'absolute', left: pct(b[0]), top: pct(b[1]), width: pct(b[2] - b[0]), height: pct(b[3] - b[1]), pointerEvents: 'none', boxSizing: 'border-box' })
  const px = (b) => { const f = toFull(b); return { left: f[0] * pv.w, top: f[1] * pv.h, w: (f[2] - f[0]) * pv.w, h: (f[3] - f[1]) * pv.h } }
  const mark = (id, size) => <TeamMark team={teams.find((t) => t.id === id)} size={size} ok={logoState[id] === 'ok'} />
  const myJobs = JOB_KEYS.filter((k) => jobs[k] === i)
  const shownMap = sel === MAP_AREA && draft ? draft : mapBox

  // Yayında görünecek hâl: alt kartta logo + takım adı, vuruşlarda iki tarafın logosu.
  const layers = () => {
    if (view !== 'yayin' || !kind || !pv.w) return null
    const out = []
    const team = teams.find((t) => t.id === hud.spectatedTeamId)
    if (jobs.player === i && team && hud.cardVisible !== false) {
      const sb = px(boxes.slot), tb = px(boxes.teamLabel)
      const size = Math.max(sb.w, sb.h) * 1.15
      out.push(
        <div key="logo" style={{ position: 'absolute', left: sb.left + sb.w / 2 - size / 2, top: sb.top + sb.h / 2 - size / 2, width: size, height: size, background: 'rgba(14,14,16,0.96)', border: `${Math.max(1, size / 40)}px solid rgba(255,255,255,0.55)`, boxSizing: 'border-box', display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none' }}>{mark(team.id, size * 0.8)}</div>,
        <div key="name" style={{ position: 'absolute', left: tb.left, top: tb.top, height: tb.h, minWidth: tb.w, padding: `0 ${tb.h * 0.7}px 0 ${tb.h * 0.2}px`, background: 'var(--brand)', display: 'flex', alignItems: 'center', boxSizing: 'border-box', whiteSpace: 'nowrap', clipPath: `polygon(0 0, 100% 0, calc(100% - ${tb.h * 0.55}px) 100%, 0 100%)`, pointerEvents: 'none' }}>
          <span style={{ color: '#fff', fontWeight: 800, fontSize: tb.h * 0.72, lineHeight: 1, letterSpacing: 0.3 }}>{team.teamName.toLocaleUpperCase('tr')}</span>
        </div>,
      )
    }
    const vis = jobs.kills === i ? recentKills.filter((k) => now - k.at < 6500).slice().reverse() : [] // oyundaki gibi en yeni altta
    if (vis.length) {
      const kb = px(boxes.killfeed)
      const h = Math.max(14, (g[3] - g[1]) * pv.h * 0.03)
      out.push(
        <div key="kf" style={{ position: 'absolute', left: kb.left, top: kb.top, display: 'flex', flexDirection: 'column', gap: h * 0.15, pointerEvents: 'none' }}>
          {vis.map((k) => (
            <div key={k.id} style={{ display: 'flex', alignItems: 'center', gap: h * 0.3, height: h, padding: `0 ${h * 0.4}px 0 ${h * 0.2}px`, background: 'rgba(10,10,10,0.9)', borderLeft: `${Math.max(2, h * 0.12)}px solid ${k.unknown ? C.warn : 'var(--brand)'}`, width: 'fit-content', opacity: now - k.at > 5900 ? 0 : 1, transition: 'opacity 0.5s' }}>
              {mark(k.killerTeamId, h * 0.8)}
              <span style={{ color: '#fff', fontWeight: 700, fontSize: h * 0.55, whiteSpace: 'nowrap' }}>{k.killerName}</span>
              {k.icon ? <img src={k.icon} alt="" style={{ height: h * 0.7, width: 'auto' }} /> : <span style={{ color: 'var(--brand)', fontWeight: 900, fontSize: h * 0.55 }}>✕</span>}
              {mark(k.victimTeamId, h * 0.8)}
              <span style={{ color: '#D8D8D8', fontWeight: 700, fontSize: h * 0.55, whiteSpace: 'nowrap' }}>{k.victimName}</span>
              {k.unknown && <span style={{ color: C.warn, fontWeight: 700, fontSize: h * 0.42, whiteSpace: 'nowrap' }}>takımı bilinmiyor</span>}
              {k.kind && k.kind !== 'KILL' && <span style={{ color: k.kind === 'KNOCK' ? C.blue : C.accent, fontWeight: 700, fontSize: h * 0.42, whiteSpace: 'nowrap' }}>{KIND_LABEL[k.kind]}</span>}
            </div>
          ))}
        </div>,
      )
    }
    return out
  }

  const small = { ...btn(), padding: '6px 10px', fontSize: 12 }
  return (
    <div data-screen={i + 1} data-active={active || undefined} style={{ gridColumn: active ? '1 / -1' : 'auto', order: active ? -1 : i, minWidth: 0, background: '#0D0D14', border: `2px solid ${active ? C.accent : C.line}`, borderRadius: 10, padding: 10 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
        <button type="button" onClick={onActivate} aria-pressed={active} style={{ background: 'none', border: 0, padding: 0, color: C.text, fontSize: 15, fontWeight: 800, cursor: 'pointer' }}>{i + 1}. ekran</button>
        <span style={{ width: 8, height: 8, borderRadius: '50%', background: kind ? C.ok : '#4A4A62' }} title={kind ? 'Görüntü açık' : 'Görüntü yok'} />
        <span data-screen-jobs style={{ fontSize: 12, color: myJobs.length ? C.accent : C.dim, fontWeight: 600 }}>{myJobs.map((k) => JOBS[k].label).join(' · ') || 'İş verilmedi'}</span>
      </div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
        <button type="button" style={{ ...small, ...(kind ? {} : { background: C.accent, color: '#fff' }) }} onClick={onScreen}>Ekran / pencere seç</button>
        <button type="button" style={{ ...small, ...(kind ? {} : { background: C.accent, color: '#fff' }) }} onClick={() => onDevice('')}>Yakalama kartı</button>
        {devices.length > 1 && screen.deviceId && (
          <select className="input" aria-label={`${i + 1}. ekranın yakalama kartı`} style={{ maxWidth: 190, fontSize: 12 }} value={screen.deviceId} onChange={(e) => onDevice(e.target.value)}>
            {devices.map((d, n) => <option key={d.deviceId} value={d.deviceId} disabled={usedDevices.includes(d.deviceId)}>{d.label || `Kamera ${n + 1}`}{usedDevices.includes(d.deviceId) ? ' (başka ekranda)' : ''}</option>)}
          </select>
        )}
        <label style={{ ...small, display: 'inline-block' }}>
          Dosya (deneme)
          <input type="file" accept="video/*,image/*" onChange={onFile} style={{ display: 'none' }} />
        </label>
        {kind && <button type="button" style={small} onClick={onClose}>Kapat</button>}
      </div>
      <div
        ref={areaRef} data-screen-area
        onMouseDown={onDown} onMouseMove={onMove} onMouseUp={onUp} onMouseLeave={onUp}
        style={{ position: 'relative', background: '#000', borderRadius: 8, overflow: 'hidden', cursor: canDraw ? 'crosshair' : active ? 'default' : 'pointer', minHeight: kind ? 0 : 90, userSelect: 'none' }}
      >
        {kind === 'image' && <img ref={(el) => setEl(i, el)} src={url} alt={`${i + 1}. ekran görüntüsü`} style={{ width: '100%', display: 'block' }} />}
        {(kind === 'screen' || kind === 'file') && <video ref={(el) => { videoRef.current = el; setEl(i, el) }} muted playsInline controls={kind === 'file' && active && !canDraw} style={{ width: '100%', display: 'block' }} />}
        {!kind && <div style={{ padding: '22px 16px', textAlign: 'center', fontSize: 12, color: C.dim, lineHeight: 1.5 }}>{active ? 'Bu cihazın görüntüsü bilgisayara yakalama kartıyla geliyorsa “Yakalama kartı”nı, bir pencerede ya da ikinci monitörde açıksa “Ekran / pencere seç”i kullanın.' : 'Görüntü seçilmedi.'}</div>}
        {kind && (
          <>
            <div style={{ ...at(sel === GAME_AREA && draft ? draft : g), outline: `1px dashed ${sel === GAME_AREA && draft ? C.blue : 'rgba(255,255,255,0.35)'}` }} />
            {view === 'ayar' && REGION_KEYS.filter((k) => jobs[REGION_JOB[k]] === i).map((k) => (
              <div key={k} data-region={k} style={{ ...at(toFull(k === sel && draft ? draft : boxes[k])), border: `2px solid ${REGION_DEFS[k].color}`, background: k === sel ? `${REGION_DEFS[k].color}33` : 'transparent' }} />
            ))}
            {jobs.map === i && shownMap && (
              <div data-map-box style={{ ...at(shownMap), border: `2px solid ${C.blue}`, background: sel === MAP_AREA && draft ? `${C.blue}33` : 'transparent' }}>
                <span style={{ position: 'absolute', left: 0, top: 0, background: C.blue, color: '#131211', fontSize: 11, fontWeight: 800, padding: '1px 6px' }}>Canlı harita</span>
              </div>
            )}
            {layers()}
          </>
        )}
      </div>
    </div>
  )
}
