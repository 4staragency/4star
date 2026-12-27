import { useEffect, useRef, useState } from 'react'
import BroadcastCanvas from '../BroadcastCanvas'
import NoData from '../NoData'
import TeamLogo from '../TeamLogo'
import { tx, getOverlayLang } from '../i18n'
import { BrandMark, imgUrl, sponsorFor, stageLine } from '../kit'
import { PredictionStrip, useNow } from '../LiveExtras'
import { SponsorPlate, SponsorDots, useLogoInfos, useSponsorRotation } from '../Sponsor'

// Yayın Başlıyor — 2026-12-16 PREMIUM yenileme (kullanıcı: "daha profesyonel, daha premium, daha
// kaliteli, daha işlevsel; yazılar ve sponsorlar değişebilsin").
//
// Düzenlenebilir içerik `data.startingScreen` (panel: Görünüm → "Yayın başlıyor ekranı"):
//   başlık, alt başlık + hashtag, üst etiket, sayaç yoksa yazı, arka plan yazısı, duyuru şeridi
//   (etiket + en fazla 10 satır), sponsorlar (ad + logo, dönerek), sosyal hesaplar, bölüm aç/kapa.
//   Boş yazı = varsayılan (ekran diline göre). Kullanıcı yazısı ÇEVRİLMEZ.
// Panel önizlemesi `?draft=1` ile açılır: kaydedilmemiş taslak aynı kökenden postMessage ile gelir.
//
// Katmanlar: (video) → koyu zemin + ışıklar + doku → (ana görsel | takım duvarı) → üst bant →
//   sol blok (etiket, başlık, alt başlık, sayaç + ilerleme, bilgi kartları) → sponsor paneli →
//   günün 6 maçı → alt duyuru şeridi + sosyal hesaplar.
// Telif: oyunun/etkinliğin görselleri ve platform logoları kopyalanmaz (sosyal hesaplar yazıyla).
const RED = 'var(--wos-brand, var(--brand))'
const DONE = ['FINALIZED', 'ENDED', 'REVIEW']
const locale = () => (getOverlayLang() === 'en' ? 'en-GB' : 'tr-TR')
const fmtTime = (d) => { try { return new Date(d).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' }) } catch { return '' } }
const pad = (n) => String(n).padStart(2, '0')
const up = (s) => String(s || '').toLocaleUpperCase(getOverlayLang() === 'en' ? 'en' : 'tr')

export const SOCIAL_LABEL = { YOUTUBE: 'YouTube', TWITCH: 'Twitch', KICK: 'Kick', TIKTOK: 'TikTok', INSTAGRAM: 'Instagram', X: 'X', DISCORD: 'Discord', FACEBOOK: 'Facebook', WEB: 'Web' }
const DEFAULT_SHOW = { clock: true, nextLabel: true, subtitle: true, countdown: true, info: true, teams: true, program: true, ticker: true, sponsors: true, socials: true, marquee: true }

const GLASS = {
  background: 'linear-gradient(180deg, rgba(22,22,26,0.82) 0%, rgba(10,10,12,0.82) 100%)',
  border: '1px solid rgba(255,255,255,0.09)',
  boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.06), 0 18px 40px rgba(0,0,0,0.45)',
  backdropFilter: 'blur(6px)',
}

const CSS = `
@keyframes wosss-sweep { 0% { transform: translateX(-60%) skewX(-20deg); opacity: 0 } 15% { opacity: 1 } 60% { opacity: 1 } 100% { transform: translateX(260%) skewX(-20deg); opacity: 0 } }
@keyframes wosss-marquee { from { transform: translateX(0) } to { transform: translateX(-50%) } }
@keyframes wosss-pulse { 0%, 100% { box-shadow: 0 0 0 0 color-mix(in srgb, var(--wos-brand, var(--brand)) 70%, transparent) } 50% { box-shadow: 0 0 0 14px color-mix(in srgb, var(--wos-brand, var(--brand)) 0%, transparent) } }
@keyframes wosss-blink { 0%, 100% { opacity: 1 } 50% { opacity: 0.35 } }
@keyframes wosss-tick { from { transform: translateY(-10px); opacity: 0.2 } to { transform: none; opacity: 1 } }
@keyframes wosss-fade { from { opacity: 0; transform: translateY(8px) scale(0.98) } to { opacity: 1; transform: none } }
@keyframes wosss-glow { 0%, 100% { opacity: 0.55 } 50% { opacity: 0.95 } }
@keyframes wosss-bar { from { transform: scaleX(0) } to { transform: scaleX(1) } }
`

// ── taslak önizleme (panel) ───────────────────────────────────────────────
function useDraftScreen() {
  const [draft, setDraft] = useState(null)
  useEffect(() => {
    if (typeof window === 'undefined') return undefined
    if (new URLSearchParams(window.location.search).get('draft') !== '1') return undefined
    const onMsg = (e) => {
      if (e.origin !== window.location.origin) return
      if (e.data?.type === 'wos-starting-draft' && e.data.screen && typeof e.data.screen === 'object') setDraft(e.data.screen)
    }
    window.addEventListener('message', onMsg)
    try { window.parent?.postMessage({ type: 'wos-starting-ready' }, window.location.origin) } catch { /* yok */ }
    return () => window.removeEventListener('message', onMsg)
  }, [])
  return draft
}

// ── arka plan ─────────────────────────────────────────────────────────────
// 2026-12-16 — arka plan videosu: tüm ekran, döngü, üstünde karartma. Ses yalnız OBS'te; tarayıcı
// izin vermezse sessize düşüp oynar. Panel önizlemesinde (iframe) hep sessiz.
function BackgroundVideo({ src, dim, sound }) {
  const ref = useRef(null)
  const inFrame = typeof window !== 'undefined' && window.self !== window.top
  const wantSound = sound && !inFrame
  useEffect(() => {
    const v = ref.current
    if (!v) return
    v.muted = !wantSound
    const p = v.play()
    if (p && p.catch) p.catch(() => { v.muted = true; v.play().catch(() => {}) })
  }, [src, wantSound])
  return (
    <>
      <video ref={ref} key={src} data-wos-bgvideo src={src} autoPlay loop muted={!wantSound} playsInline preload="auto"
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} />
      <div data-wos-bgvideo-dim style={{ position: 'absolute', inset: 0, background: `rgba(10,10,10,${Math.min(90, Math.max(0, dim ?? 55)) / 100})` }} />
    </>
  )
}

const NOISE = "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='220' height='220'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 0.55 0'/></filter><rect width='100%' height='100%' filter='url(%23n)'/></svg>\")"

function Background({ text, video, showMarquee }) {
  const line = `${text} • `.repeat(6)
  return (
    <>
      {!video && <div style={{ position: 'absolute', inset: 0, background: 'radial-gradient(ellipse at 50% 120%, #120808 0%, #070606 55%)' }} />}
      {/* 4WOS: kenarlardan sızan kırmızı çatlaklar (logonun zemini); arka plan videosu varsa çizilmez */}
      {!video && <div style={{ position: 'absolute', inset: 0, background: "url('/brand/pattern-stage.svg') center / cover no-repeat", opacity: 0.42, WebkitMaskImage: 'radial-gradient(ellipse 62% 58% at 50% 50%, transparent 35%, #000 95%)', maskImage: 'radial-gradient(ellipse 62% 58% at 50% 50%, transparent 35%, #000 95%)' }} />}
      <div style={{ position: 'absolute', inset: 0, background: 'repeating-linear-gradient(115deg, rgba(255,255,255,0.02) 0 2px, transparent 2px 46px)' }} />
      <div style={{ position: 'absolute', inset: 0, background: 'radial-gradient(ellipse 60% 70% at 14% 38%, color-mix(in srgb, var(--wos-brand, var(--brand)) 32%, transparent) 0%, rgba(0,0,0,0) 60%)', animation: 'wosss-glow 7s ease-in-out infinite' }} />
      <div style={{ position: 'absolute', inset: 0, background: 'radial-gradient(ellipse 45% 50% at 92% 18%, rgba(255,255,255,0.06) 0%, rgba(0,0,0,0) 70%)' }} />
      <div style={{ position: 'absolute', top: 0, bottom: 0, left: 0, width: 420, background: 'linear-gradient(90deg, rgba(255,255,255,0) 0%, rgba(255,255,255,0.06) 50%, rgba(255,255,255,0) 100%)', animation: 'wosss-sweep 11s ease-in-out infinite' }} />
      {showMarquee && (
        <div style={{ position: 'absolute', left: 0, top: 560, whiteSpace: 'nowrap', animation: 'wosss-marquee 80s linear infinite', pointerEvents: 'none' }}>
          <span className="wos-display" style={{ fontSize: 230, color: 'transparent', WebkitTextStroke: '2px rgba(255,255,255,0.05)', letterSpacing: 6 }}>{line}{line}</span>
        </div>
      )}
      <div style={{ position: 'absolute', inset: 0, backgroundImage: NOISE, opacity: 0.05, mixBlendMode: 'overlay', pointerEvents: 'none' }} />
      <div style={{ position: 'absolute', inset: 0, background: 'radial-gradient(ellipse at center, rgba(0,0,0,0) 55%, rgba(0,0,0,0.55) 100%)' }} />
      <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 420, background: 'linear-gradient(180deg, rgba(0,0,0,0) 0%, rgba(0,0,0,0.72) 100%)' }} />
    </>
  )
}

// ── sayaç ─────────────────────────────────────────────────────────────────
function Countdown({ seconds, total }) {
  const hh = Math.floor(seconds / 3600)
  const mm = Math.floor((seconds % 3600) / 60)
  const ss = seconds % 60
  const urgent = seconds > 0 && seconds <= 10
  const parts = hh > 0 ? [[hh, tx('SAAT')], [mm, tx('DAKİKA')], [ss, tx('SANİYE')]] : [[mm, tx('DAKİKA')], [ss, tx('SANİYE')]]
  const w = hh > 0 ? 170 : 210
  const pct = total > 0 ? Math.max(0, Math.min(1, seconds / total)) : 0
  return (
    <div data-wos-countdown style={{ display: 'inline-block' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        {parts.map(([v, l], i) => (
          <div key={l} style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            {i > 0 && <div className="wos-display" style={{ fontSize: 96, color: RED, animation: 'wosss-blink 1s steps(1) infinite', marginTop: -26 }}>:</div>}
            <div style={{ ...GLASS, width: w, textAlign: 'center', padding: '4px 0 10px', position: 'relative', overflow: 'hidden' }}>
              <div style={{ position: 'absolute', left: 0, right: 0, top: 0, height: 4, background: `linear-gradient(90deg, ${RED}, var(--wos-brand-light, var(--brand-light)))` }} />
              <div style={{ position: 'absolute', left: 0, right: 0, top: '50%', height: 1, background: 'rgba(0,0,0,0.5)' }} />
              <div key={v} className="wos-display" style={{ fontSize: 132, lineHeight: 1.02, color: urgent ? RED : '#fff', animation: 'wosss-tick .35s ease-out', textShadow: '0 4px 18px rgba(0,0,0,0.5)' }}>{pad(v)}</div>
              <div className="wos-display" style={{ fontSize: 18, letterSpacing: 5, color: '#9a9aa2' }}>{l}</div>
            </div>
          </div>
        ))}
      </div>
      {total > 0 && (
        <div data-wos-progress style={{ marginTop: 12, height: 6, background: 'rgba(255,255,255,0.1)', position: 'relative', overflow: 'hidden' }}>
          <div style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: `${pct * 100}%`, background: `linear-gradient(90deg, ${RED}, var(--wos-brand-light, var(--brand-light)))`, transition: 'width 1s linear', boxShadow: `0 0 14px ${RED}` }} />
        </div>
      )}
    </div>
  )
}

function InfoCard({ label, value, img }) {
  if (!value && value !== 0) return null
  return (
    <div style={{ ...GLASS, position: 'relative', overflow: 'hidden', minWidth: 170, padding: '10px 20px 12px 22px' }}>
      {img && <div style={{ position: 'absolute', inset: 0, backgroundImage: `linear-gradient(90deg, rgba(10,10,12,0.92) 30%, rgba(10,10,12,0.45)), url(${img})`, backgroundSize: 'cover', backgroundPosition: 'center' }} />}
      <div style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 4, background: RED }} />
      <div style={{ position: 'relative' }}>
        <div className="wos-display" style={{ fontSize: 16, letterSpacing: 4, color: '#8c8c95' }}>{label}</div>
        <div className="wos-display" style={{ fontSize: 36, color: '#fff', lineHeight: 1.05, whiteSpace: 'nowrap' }}>{value}</div>
      </div>
    </div>
  )
}

// ── sağ: takım duvarı ──────────────────────────────────────────────────────
// Kartlar sağ sütundaki alanı doldurur: satır yüksekliği = (alan − boşluklar) ÷ satır sayısı
// (52-120 px). Kart yeterince yüksekse tam takım adı + etiket, değilse kısaltma.
function TeamWall({ teams, bottom }) {
  const list = [...teams].sort((a, b) => (a.slotNo || 99) - (b.slotNo || 99)).slice(0, 25)
  if (!list.length) return null
  const cols = list.length > 16 ? 5 : list.length > 12 ? 4 : list.length > 4 ? 3 : 2
  const rows = Math.ceil(list.length / cols)
  const avail = 1080 - 160 - bottom - 48
  const rowH = Math.max(52, Math.min(120, Math.floor((avail - (rows - 1) * 10) / rows)))
  const big = rowH >= 84 && cols <= 3
  const logo = Math.round(Math.min(rowH * 0.55, cols >= 3 ? 56 : 76))
  return (
    // üstte 8 px pay: başlıktaki Ü/İ noktaları kırpılmasın (kutu overflow:hidden)
    <div data-wos-teamwall style={{ position: 'absolute', left: 1130, right: 80, top: 152, paddingTop: 8, bottom, overflow: 'hidden' }}>
      <SectionTitle text={tx('BUGÜNKÜ TAKIMLAR')} extra={`${list.length}`} />
      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gridAutoRows: `${rowH}px`, gap: 10 }}>
        {list.map((t, i) => (
          <div key={t.id} className="wos-trow" style={{ ...GLASS, animationDelay: `${0.15 + i * 0.04}s`, display: 'flex', alignItems: 'center', gap: 12, borderLeft: `4px solid ${t.color || RED}`, padding: big ? '0 16px' : '0 10px', minWidth: 0, position: 'relative', overflow: 'hidden' }}>
            <span className="wos-display" style={{ position: 'absolute', right: 8, bottom: -6, fontSize: rowH * 0.7, color: 'rgba(255,255,255,0.04)', lineHeight: 1 }}>{t.slotNo || ''}</span>
            <TeamLogo logo={t.logo} name={t.tag || t.teamName} size={logo} />
            <div style={{ minWidth: 0, position: 'relative' }}>
              {/* büyük kartta tam ad 2 satıra kadar sarılır (kesilmesin) */}
              <div className="wos-display" style={big
                ? { fontSize: cols >= 3 ? 25 : 30, color: '#fff', lineHeight: 1.02, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', paddingTop: 3 }
                : { fontSize: cols >= 4 ? 20 : 24, color: '#fff', lineHeight: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', paddingTop: 3 }}>{up(big ? (t.teamName || t.tag) : (t.tag || t.teamName))}</div>
              <div className="wos-display" style={{ fontSize: big ? 17 : 14, color: '#8a8a93', letterSpacing: 2, marginTop: 3 }}>{t.slotNo ? `#${t.slotNo}` : ''}{big && t.tag ? `${t.slotNo ? ' · ' : ''}${up(t.tag)}` : ''}</div>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

function SectionTitle({ text, extra, color = '#fff' }) {
  return (
    <div className="wos-display" style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 24, color, letterSpacing: 4, marginBottom: 12 }}>
      <span style={{ width: 30, height: 4, background: RED }} />{text}
      {extra && <span style={{ color: RED, fontSize: 22 }}>· {extra}</span>}
    </div>
  )
}

// ── sponsorlar (dönerek) ──────────────────────────────────────────────────
// 2026-12-20: hazır afiş (ör. 3:1) alanı kenardan kenara doldurur; logo ise uygun zeminde büyük durur.
// Yükseklik listedeki en yüksek görsele göre bir kez belirlenir, sponsor değişince ekran zıplamaz.
const SPONSOR_W = 710
const SPONSOR_HEAD = 40
function sponsorHeight(list, infoOf) {
  return Math.max(124, ...list.map(infoOf).filter((i) => i?.kind === 'banner').map((i) => Math.min(237, Math.round(SPONSOR_W / i.aspect))))
}

function SponsorPanel({ list, label, seconds, height, bottom }) {
  const i = useSponsorRotation(list, seconds)
  const s = list[i]
  if (!s) return null
  return (
    <div data-wos-sponsors data-count={list.length} style={{ position: 'absolute', right: 80, bottom, width: SPONSOR_W }}>
      <div className="wos-display" style={{ height: SPONSOR_HEAD, display: 'flex', alignItems: 'center', gap: 12, fontSize: 24, letterSpacing: 4, color: '#fff' }}>
        <span style={{ width: 30, height: 4, background: RED }} /><span style={{ flex: 1 }}>{label}</span><SponsorDots count={list.length} index={i} />
      </div>
      <div style={{ position: 'relative', boxShadow: '0 18px 44px rgba(0,0,0,0.6)' }}>
        <div key={i} data-wos-sponsor-current className="wos-sp-in"><SponsorPlate s={s} w={SPONSOR_W} h={height} withName /></div>
        <div style={{ position: 'absolute', inset: 0, border: '1px solid rgba(255,255,255,0.22)', borderBottom: `4px solid ${RED}`, pointerEvents: 'none' }} />
      </div>
    </div>
  )
}

// ── günün 6 maçı ──────────────────────────────────────────────────────────
const Check = () => <svg width="16" height="16" viewBox="0 0 24 24"><path d="M4 12.5l5 5L20 6.5" fill="none" stroke="#fff" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" /></svg>

function DayProgram({ slots, nextId, currentId, dayLabel, bottom }) {
  if (!slots.length) return null
  const H = 150
  return (
    <div data-wos-schedule data-day-count={slots.filter((m) => !m.placeholder).length} style={{ position: 'absolute', left: 80, right: 80, bottom }}>
      <SectionTitle text={tx('BUGÜNÜN MAÇLARI')} extra={dayLabel ? up(dayLabel) : null} color="#ddd" />
      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${slots.length}, 1fr)`, gap: 12 }}>
        {slots.map((m, i) => {
          if (m.placeholder) {
            return (
              <div key={`ph-${m.matchNo}`} data-slot={i} data-placeholder="1" style={{ height: H, border: '1px dashed rgba(255,255,255,0.18)', background: 'rgba(10,10,12,0.5)', display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center' }}>
                <div className="wos-display" style={{ fontSize: 19, letterSpacing: 3, color: '#77777f' }}>{tx('MAÇ')} {m.matchNo}</div>
                <div className="wos-display" style={{ fontSize: 25, color: '#5f5f66' }}>{tx('BELİRLENECEK')}</div>
              </div>
            )
          }
          const done = DONE.includes(m.status)
          const live = m.status === 'LIVE' || m.status === 'PAUSED'
          const next = m.id === nextId && !live
          const status = done ? tx('BİTTİ') : live ? tx('CANLI') : next ? tx('SIRADAKİ') : (m.scheduledAt ? fmtTime(m.scheduledAt) : '')
          const img = m.mapImageUrl ? imgUrl(m.mapImageUrl) : null
          const hot = live || next
          return (
            <div key={m.id} data-slot={i} data-next={hot ? '1' : undefined} data-current={m.id === currentId ? '1' : undefined}
              style={{ position: 'relative', height: H, overflow: 'hidden', background: '#0B0B0D',
                border: `2px solid ${hot ? RED : 'rgba(255,255,255,0.1)'}`, boxShadow: hot ? '0 0 30px color-mix(in srgb, var(--wos-brand, var(--brand)) 50%, transparent), inset 0 0 0 1px rgba(255,255,255,0.08)' : '0 10px 26px rgba(0,0,0,0.45)',
                opacity: done ? 0.62 : 1, filter: done ? 'grayscale(0.85)' : undefined, transform: hot ? 'translateY(-6px)' : undefined }}>
              {img
                ? <div data-map-img style={{ position: 'absolute', inset: 0, backgroundImage: `url(${img})`, backgroundSize: 'cover', backgroundPosition: 'center' }} />
                : <div className="wos-display" style={{ position: 'absolute', right: -6, top: 34, fontSize: 90, lineHeight: 1, color: 'transparent', WebkitTextStroke: '2px rgba(255,255,255,0.08)', whiteSpace: 'nowrap' }}>{up(m.mapName)}</div>}
              <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(180deg, rgba(0,0,0,0.55) 0%, rgba(0,0,0,0.05) 38%, rgba(0,0,0,0.9) 100%)' }} />
              <div className="wos-display" style={{ position: 'absolute', left: 0, top: 0, padding: '3px 12px', fontSize: 19, letterSpacing: 2, color: '#fff', background: hot ? RED : 'rgba(0,0,0,0.72)' }}>{tx('MAÇ')} {m.matchNo}</div>
              {done && <div style={{ position: 'absolute', right: 10, top: 8, width: 28, height: 28, borderRadius: '50%', background: '#3a3a3a', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Check /></div>}
              {live && <div style={{ position: 'absolute', right: 12, top: 12, width: 14, height: 14, borderRadius: '50%', background: RED, animation: 'wosss-pulse 1.6s ease-out infinite' }} />}
              <div style={{ position: 'absolute', left: 14, right: 14, bottom: 10 }}>
                <div className="wos-display" style={{ fontSize: 38, lineHeight: 1, color: '#fff', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', textShadow: '0 2px 10px rgba(0,0,0,0.8)' }}>{up(m.mapName || tx('BELİRLENECEK'))}</div>
                <div className="wos-display" style={{ display: 'inline-block', marginTop: 4, fontSize: 17, letterSpacing: 2, padding: '1px 10px', visibility: status ? 'visible' : 'hidden',
                  background: live ? RED : next ? 'color-mix(in srgb, var(--wos-brand, var(--brand)) 85%, transparent)' : 'rgba(0,0,0,0.6)', color: done ? '#aaa' : live || next ? '#fff' : '#F6C400' }}>{status || '-'}</div>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ── alt şerit: duyurular + sosyal hesaplar ────────────────────────────────
function Ticker({ label, items, socials, showTicker, showSocials }) {
  const hasItems = showTicker && items.length > 0
  const hasSocials = showSocials && socials.length > 0
  if (!hasItems && !hasSocials) return null
  const text = items.join('   ◆   ')
  const dur = Math.max(22, Math.round(text.length * 0.28))
  return (
    <div data-wos-ticker style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 54, display: 'flex', alignItems: 'stretch', background: 'linear-gradient(180deg, rgba(8,8,10,0.92), rgba(4,4,6,0.98))', borderTop: '1px solid rgba(255,255,255,0.1)' }}>
      {hasItems && (
        <>
          <div className="wos-display" style={{ display: 'flex', alignItems: 'center', padding: '0 26px 0 80px', fontSize: 24, letterSpacing: 4, color: '#fff', background: RED, clipPath: 'polygon(0 0, 100% 0, calc(100% - 18px) 100%, 0 100%)', paddingRight: 40, whiteSpace: 'nowrap' }}>{label}</div>
          <div style={{ flex: 1, minWidth: 0, overflow: 'hidden', position: 'relative', display: 'flex', alignItems: 'center', WebkitMaskImage: 'linear-gradient(90deg, transparent 0, #000 40px, #000 calc(100% - 40px), transparent 100%)' }}>
            <div data-wos-ticker-text style={{ whiteSpace: 'nowrap', animation: `wosss-marquee ${dur}s linear infinite`, paddingLeft: 30 }}>
              <span style={{ fontSize: 24, color: '#e8e8ec', fontWeight: 600, letterSpacing: 0.5 }}>{text}<span style={{ color: RED, padding: '0 24px' }}>◆</span>{text}<span style={{ color: RED, padding: '0 24px' }}>◆</span></span>
            </div>
          </div>
        </>
      )}
      {!hasItems && <div style={{ flex: 1 }} />}
      {hasSocials && (
        <div data-wos-socials style={{ display: 'flex', alignItems: 'center', gap: 18, padding: '0 80px 0 26px', borderLeft: hasItems ? '1px solid rgba(255,255,255,0.12)' : 'none', background: 'rgba(0,0,0,0.35)' }}>
          {!hasItems && <span className="wos-display" style={{ fontSize: 20, letterSpacing: 4, color: '#9a9aa2' }}>{tx('BİZİ TAKİP EDİN')}</span>}
          {socials.map((s, i) => (
            <span key={i} style={{ display: 'inline-flex', alignItems: 'center', gap: 8, whiteSpace: 'nowrap' }}>
              {/* platform adı marka yazımıyla (Türkçe büyük harf "KİCK" yapmasın) */}
              <span style={{ fontSize: 15, fontWeight: 800, letterSpacing: 1, color: '#fff', background: 'color-mix(in srgb, var(--wos-brand, var(--brand)) 90%, transparent)', padding: '2px 8px', textTransform: 'none' }}>{SOCIAL_LABEL[s.platform] || s.platform}</span>
              <span style={{ fontSize: 22, color: '#fff', fontWeight: 600 }}>{s.handle}</span>
            </span>
          ))}
        </div>
      )}
    </div>
  )
}

function titleSize(s) {
  const n = s.length
  if (n <= 14) return 168
  if (n <= 18) return 140
  if (n <= 24) return 112
  if (n <= 32) return 88
  return 74
}

export default function StartingSoonScene({ data }) {
  const now = useNow(1000)
  const draft = useDraftScreen()
  // sponsorlar: ekrana özel liste, yoksa organizasyonun yayın sponsoru
  const own = (draft || data?.startingScreen)?.sponsors || []
  const orgSponsor = data ? sponsorFor(data, 'sponsored-by') : null
  const sponsors = own.length ? own : orgSponsor ? [{ name: orgSponsor.name, logoUrl: orgSponsor.logoUrl }] : []
  const infoOf = useLogoInfos(sponsors)
  if (!data) return <BroadcastCanvas fullScene><NoData /></BroadcastCanvas>
  const scr = draft || data.startingScreen || {}
  const show = { ...DEFAULT_SHOW, ...(scr.show || {}) }
  const ls = data.liveState || {}
  const remaining = ls.countdownEndsAt ? Math.max(0, Math.round((new Date(ls.countdownEndsAt).getTime() - now) / 1000)) : Math.max(0, ls.timerSeconds || 0)
  const hasCountdown = !!ls.countdownEndsAt || (ls.timerSeconds || 0) > 0
  const keyArt = data.theme?.keyArtUrl ? imgUrl(data.theme.keyArtUrl) : null
  const bgVideo = data.theme?.startingVideoUrl ? imgUrl(data.theme.startingVideoUrl) : null
  const slots = data.daySchedule || (data.schedule || []).filter((m) => (m.dayLabel || null) === (data.dayLabel || null)).slice(0, 6)
  const real = slots.filter((m) => !m.placeholder)
  const nextId = (real.find((m) => !DONE.includes(m.status)) || {}).id
  const nextMatch = real.find((m) => m.id === nextId)
  const startAt = data.scheduledAt && new Date(data.scheduledAt).getTime() > now ? data.scheduledAt : null
  const stage = stageLine(data)
  const teams = data.teams || []
  const d = new Date(now)

  const title = scr.title || tx('YAYIN BAŞLIYOR')
  const subtitle = scr.subtitle || tx('Canlı yayın birazdan başlıyor')
  const tickerItems = (scr.ticker || []).filter(Boolean)
  const socials = scr.socials || []
  const tickerOn = (show.ticker && tickerItems.length > 0) || (show.socials && socials.length > 0)
  const programBottom = tickerOn ? 76 : 40
  const showProgram = show.program && slots.length > 0
  const sponsorsOn = show.sponsors && sponsors.length > 0
  // sağ sütunun alt sınırı: program üstü (ya da şerit üstü)
  const rightBottom = showProgram ? programBottom + 196 : (tickerOn ? 80 : 50)
  const sponsorPlateH = sponsorHeight(sponsors, infoOf)
  const sponsorH = sponsorPlateH + SPONSOR_HEAD
  const mapName = data.mapName || nextMatch?.mapName || ''
  const mapImg = data.mapImageUrl ? imgUrl(data.mapImageUrl) : null

  return (
    <BroadcastCanvas fullScene>
      <style>{CSS}</style>
      {bgVideo && <BackgroundVideo src={bgVideo} dim={data.theme?.startingVideoDim} sound={!!data.theme?.startingVideoSound} />}
      <Background text={up(scr.marquee || title)} video={!!bgVideo} showMarquee={show.marquee} />

      {keyArt && (
        <div data-wos-keyart style={{ position: 'absolute', left: 1040, top: 120, right: 0, bottom: rightBottom + (sponsorsOn ? sponsorH + 16 : 0), clipPath: 'polygon(12% 0, 100% 0, 100% 100%, 0 100%)', backgroundImage: `linear-gradient(90deg, rgba(10,10,10,0.55) 0%, rgba(10,10,10,0) 35%), url(${keyArt})`, backgroundSize: 'cover', backgroundPosition: 'center' }}>
          <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(180deg, rgba(0,0,0,0) 55%, rgba(10,10,10,0.9) 100%)' }} />
        </div>
      )}
      {!keyArt && show.teams && <TeamWall teams={teams} bottom={rightBottom + (sponsorsOn ? sponsorH + 16 : 0)} />}

      {/* Üst bant */}
      <div style={{ position: 'absolute', left: 0, right: 0, top: 0, height: 104, display: 'flex', alignItems: 'center', padding: '0 80px', gap: 26, background: 'linear-gradient(180deg, rgba(0,0,0,0.8), rgba(0,0,0,0))' }}>
        <BrandMark data={data} height={62} />
        <span style={{ width: 2, height: 46, background: 'rgba(255,255,255,0.22)' }} />
        <div style={{ minWidth: 0 }}>
          <div className="wos-display" style={{ fontSize: 34, color: '#fff', letterSpacing: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: 1000, lineHeight: 1 }}>{up(data.tournamentName)}</div>
          {stage && <div className="wos-display" style={{ fontSize: 18, color: RED, letterSpacing: 4, marginTop: 4 }}>{stage}</div>}
        </div>
        {show.clock && (
          <div data-wos-clock style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 16 }}>
            <div style={{ textAlign: 'right' }}>
              <div className="wos-display" style={{ fontSize: 17, color: '#9a9aa2', letterSpacing: 3 }}>{up(d.toLocaleDateString(locale(), { weekday: 'long' }))}</div>
              <div className="wos-display" style={{ fontSize: 20, color: '#d6d6dc', letterSpacing: 2 }}>{up(d.toLocaleDateString(locale(), { day: 'numeric', month: 'long', year: 'numeric' }))}</div>
            </div>
            <div className="wos-display" style={{ ...GLASS, fontSize: 46, color: '#fff', lineHeight: 1, padding: '6px 14px' }}>{pad(d.getHours())}<span style={{ color: RED, animation: 'wosss-blink 1s steps(1) infinite' }}>:</span>{pad(d.getMinutes())}</div>
          </div>
        )}
      </div>
      <div style={{ position: 'absolute', left: 80, right: 80, top: 104, height: 1, background: 'linear-gradient(90deg, color-mix(in srgb, var(--wos-brand, var(--brand)) 95%, transparent), rgba(255,255,255,0.14) 40%, rgba(255,255,255,0))' }} />

      {/* Sol blok */}
      <div data-wos-main style={{ position: 'absolute', left: 80, top: 150, width: 1000 }}>
        {show.nextLabel && (
          <div data-wos-nextlabel className="wos-display" style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 26, letterSpacing: 5, color: RED }}>
            <span style={{ width: 12, height: 12, borderRadius: '50%', background: RED, animation: 'wosss-pulse 1.6s ease-out infinite' }} />
            {up(scr.nextLabel || tx('SIRADAKİ MAÇ'))}
            <span style={{ color: '#fff' }}>· {tx('MAÇ')} {nextMatch?.matchNo ?? data.matchNo ?? '—'}{data.totalMatches ? ` / ${data.totalMatches}` : ''}</span>
          </div>
        )}
        {/* renk geçişi yalnız kutunun içini boyar: Ü/İ noktaları satırın üstüne taştığı için iç boşluk
            verilir (yoksa noktalar kesik çizgi gibi görünür), negatif kenar boşluğu yerleşimi korur */}
        <h1 data-wos-title className="wos-display" style={{ fontSize: titleSize(title), margin: '-0.1em 0 -0.04em', padding: '0.16em 0 0.04em', lineHeight: 0.92, letterSpacing: 2, color: '#fff',
          background: 'linear-gradient(180deg, #ffffff 0%, #ffffff 55%, #c9c9cf 100%)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent', filter: 'drop-shadow(0 8px 28px rgba(0,0,0,0.55))' }}>{up(title)}</h1>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, margin: '16px 0 0' }}>
          <div style={{ width: 230, height: 6, background: RED, transformOrigin: 'left', animation: 'wosss-bar .9s cubic-bezier(.2,.8,.2,1) .2s backwards' }} />
          <div style={{ width: 40, height: 6, background: 'rgba(255,255,255,0.35)' }} />
          <div style={{ width: 12, height: 6, background: 'rgba(255,255,255,0.2)' }} />
        </div>
        {show.subtitle && (
          <div data-wos-subtitle style={{ marginTop: 18, fontSize: 30, color: '#d8d8de', fontWeight: 500, letterSpacing: 0.5, textShadow: '0 2px 12px rgba(0,0,0,0.6)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {subtitle}
            {scr.hashtag && <span data-wos-hashtag style={{ marginLeft: 16, color: RED, fontSize: 30, fontWeight: 800, letterSpacing: 0.5 }}>{scr.hashtag.startsWith('#') ? scr.hashtag : `#${scr.hashtag}`}</span>}
          </div>
        )}

        {show.countdown && (
          <div style={{ marginTop: 28 }}>
            {hasCountdown ? <Countdown seconds={remaining} total={ls.countdownEndsAt ? ls.timerSeconds || 0 : 0} /> : (
              <div data-wos-countdown className="wos-display" style={{ ...GLASS, display: 'inline-flex', alignItems: 'baseline', gap: 18, padding: '8px 30px 12px', position: 'relative', overflow: 'hidden' }}>
                <div style={{ position: 'absolute', left: 0, right: 0, top: 0, height: 4, background: `linear-gradient(90deg, ${RED}, var(--wos-brand-light, var(--brand-light)))` }} />
                {startAt ? (
                  <>
                    <span style={{ fontSize: 30, letterSpacing: 5, color: '#9a9aa2' }}>{tx('BAŞLAMA')}</span>
                    <span style={{ fontSize: 120, color: '#fff', lineHeight: 1 }}>{fmtTime(startAt)}</span>
                  </>
                ) : <span data-wos-soon style={{ fontSize: 112, color: '#fff', lineHeight: 1 }}>{up(scr.soonText || tx('YAKINDA'))}</span>}
              </div>
            )}
          </div>
        )}

        {show.info && (
          <div data-wos-info style={{ display: 'flex', gap: 12, marginTop: 28, flexWrap: 'wrap' }}>
            <InfoCard label={tx('HARİTA')} value={up(mapName)} img={mapImg} />
            <InfoCard label={tx('GÜN')} value={up(data.dayLabel)} />
            <InfoCard label={tx('TAKIM')} value={teams.length || null} />
          </div>
        )}
      </div>

      {sponsorsOn && (
        <SponsorPanel list={sponsors} label={up(scr.sponsorLabel || tx('ANA SPONSOR'))} seconds={scr.sponsorSeconds} height={sponsorPlateH} bottom={rightBottom} />
      )}

      {data.theme?.predictionStrip && (
        <div style={{ position: 'absolute', right: 80, bottom: rightBottom + (sponsorsOn ? sponsorH + 16 : 0) }}><PredictionStrip data={data} /></div>
      )}

      {showProgram && <DayProgram slots={slots} nextId={nextId} currentId={data.matchId} dayLabel={data.dayLabel} bottom={programBottom} />}

      <Ticker label={up(scr.tickerLabel || tx('DUYURU'))} items={tickerItems} socials={socials} showTicker={show.ticker} showSocials={show.socials} />
    </BroadcastCanvas>
  )
}
