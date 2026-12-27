import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import TeamLogo from './TeamLogo'
import CountryFlag from './CountryFlag'
import AliveBars from './AliveBars'
import { tx, getOverlayLang } from './i18n'
import { sponsorFor } from './kit'
import { SponsorPlate } from './Sponsor'

// Canlı sıralama tablosu — PDF Faz 9: score engine tek kaynak, frontend'de AYRICA
// sıralama yapılmaz; sunucunun rank/totalPoints sırası gösterilir (rank yoksa
// totalPoints'e göre bir kerelik fallback sort).
//
// 2026-12-14 animasyonlar: sıra değişince satırlar KAYAR (FLIP), yükselen yeşil /
// düşen kırmızı çizgi, puan artınca puan hücresi parlar, elenen satır yanıp söner.
//
// 2026-12-16 premium yenileme (kullanıcı: "puan tablosunu daha profesyonel, daha
// kaliteli, düzenlenebilir yap"): koyu cam kart, başlık + maç etiketi, ilk N sıra
// vurgulu, takım rengi şeridi, sütunlar/satır sayısı/elenen takım davranışı/ad kipi
// panelden (`data.leaderboard`, broadcastOptions.cleanLeaderboard). Alt satırda
// ayakta takım/oyuncu sayısı + "leaderboard" yerleşimli sponsor.
// Yedek: LeaderboardPanel.js.bak-20261216-puantablo
const FLASH_MS = 1800

export const DEFAULT_LB_CFG = {
  title: '', layout: 'full', side: 'right', top: 200, size: 100, rows: 16,
  eliminated: 'dim', nameMode: 'name', highlightTop: 3,
  cols: { logo: true, alive: true, kills: true, place: false, flag: false },
  showSponsor: true, applyLive: true,
}
export const lbConfig = (c) => ({ ...DEFAULT_LB_CFG, ...(c || {}), cols: { ...DEFAULT_LB_CFG.cols, ...(c?.cols || {}) } })

// Panel önizlemesi `?lbdraft=1`: kaydedilmemiş ayar aynı kökenden postMessage ile gelir
// (OBS linkinde bu parametre yoktur → yalnız kaydedilen ayar).
export function useLbDraft(saved) {
  const [draft, setDraft] = useState(null)
  useEffect(() => {
    if (typeof window === 'undefined') return undefined
    if (new URLSearchParams(window.location.search).get('lbdraft') !== '1') return undefined
    const onMsg = (e) => {
      if (e.origin !== window.location.origin) return
      if (e.data?.type === 'wos-lb-draft' && e.data.config && typeof e.data.config === 'object') setDraft(e.data.config)
    }
    window.addEventListener('message', onMsg)
    try { window.parent?.postMessage({ type: 'wos-lb-ready' }, window.location.origin) } catch { /* yok */ }
    return () => window.removeEventListener('message', onMsg)
  }, [])
  return draft || saved || null
}

const useIsoLayoutEffect =typeof window === 'undefined' ? useEffect : useLayoutEffect
const up = (s) => String(s || '').toLocaleUpperCase(getOverlayLang() === 'en' ? 'en' : 'tr')

// Satırın sırası: sunucunun rank'ı; yoksa tablodaki konum.
export const sortTeams = (teams) => [...teams].sort((a, b) => (a.rank || 999) - (b.rank || 999) || b.totalPoints - a.totalPoints)

// Gösterilecek satırlar: sıra numarası HER ZAMAN gerçek sıra (elenenler sona taşınsa da).
export function arrangeTeams(teams, cfg) {
  const ranked = sortTeams(teams).map((t, i) => ({ ...t, _rank: t.rank || i + 1 }))
  if (cfg.eliminated === 'hide') return ranked.filter((t) => !t.isEliminated)
  if (cfg.eliminated === 'bottom') return [...ranked.filter((t) => !t.isEliminated), ...ranked.filter((t) => t.isEliminated)]
  return ranked
}

export const teamLabel = (t, cfg) => up(cfg.nameMode === 'tag' ? (t.tag || t.teamName) : t.teamName)

export function aliveSummary(teams) {
  let tAlive = 0
  let pAlive = 0
  for (const t of teams) {
    if (t.isEliminated) continue
    tAlive += 1
    pAlive += t.aliveCount ?? t.liveState?.aliveCount ?? 0
  }
  return { tAlive, pAlive, total: teams.length }
}

export function useChangeFlashes(teams) {
  const prev = useRef(null)
  const timers = useRef([])
  const [flash, setFlash] = useState({}) // id -> { elim, pts, up, down, at }

  useEffect(() => {
    const now = {}
    teams.forEach((t, i) => { now[t.id] = { rank: t.rank || i + 1, pts: t.totalPoints, elim: !!t.isEliminated } })
    const before = prev.current
    prev.current = now
    if (!before) return undefined
    const changes = {}
    for (const t of teams) {
      const b = before[t.id]
      if (!b) continue
      const c = {}
      if (!b.elim && now[t.id].elim) c.elim = true
      if ((now[t.id].pts ?? 0) > (b.pts ?? 0)) c.pts = true
      if (now[t.id].rank < b.rank) c.up = true
      if (now[t.id].rank > b.rank) c.down = true
      if (Object.keys(c).length) changes[t.id] = { ...c, at: Date.now() }
    }
    if (!Object.keys(changes).length) return undefined
    setFlash((f) => ({ ...f, ...changes }))
    const ids = Object.keys(changes)
    // Sonraki veri güncellemesi bu zamanlayıcıyı İPTAL ETMEZ (yoksa vurgu kalırdı).
    timers.current.push(setTimeout(() => {
      setFlash((f) => {
        const n = { ...f }
        for (const id of ids) if (n[id] === changes[id]) delete n[id]
        return n
      })
    }, FLASH_MS))
    return undefined
  }, [teams])

  useEffect(() => () => timers.current.forEach(clearTimeout), [])
  return flash
}

// FLIP: önceki dikey konumdan yeni konuma kaydır.
export function useFlip() {
  const rowRefs = useRef({})
  const lastTops = useRef({})
  useIsoLayoutEffect(() => {
    const tops = {}
    for (const [id, el] of Object.entries(rowRefs.current)) if (el) tops[id] = el.offsetTop
    for (const [id, top] of Object.entries(tops)) {
      const old = lastTops.current[id]
      const el = rowRefs.current[id]
      if (old == null || old === top || !el) continue
      el.style.transition = 'none'
      el.style.transform = `translateY(${old - top}px)`
      el.style.position = 'relative'
      el.style.zIndex = old > top ? '2' : '1'
      void el.offsetHeight
      el.style.transition = 'transform 0.7s cubic-bezier(0.2, 0.8, 0.2, 1)'
      el.style.transform = ''
      setTimeout(() => { if (el) el.style.zIndex = '' }, 750)
    }
    lastTops.current = tops
  })
  return rowRefs
}

// Ekranda yazan sıra kutusu: ilk N kırmızı, 1. sıra beyaz üstüne kırmızı yazı.
export function RankBox({ rank, top, size = 30, fontSize = 16 }) {
  const lead = top && rank === 1
  return (
    <span className="wos-display" data-wos-lb-rank={rank} style={{
      width: size, alignSelf: 'stretch', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
      fontSize, lineHeight: 1, paddingTop: fontSize * 0.08,
      background: lead ? '#fff' : top ? 'linear-gradient(180deg, var(--wos-brand-light, var(--brand-light)), var(--wos-brand-dark, var(--brand-dark)))' : 'rgba(255,255,255,0.06)',
      color: lead ? 'var(--wos-brand, var(--brand))' : '#fff',
    }}>{rank}</span>
  )
}

export default function LeaderboardPanel({ teams = [], selectedTeamId = null, width = 280, smashPoint = null, config = null, data = null }) {
  const cfg = lbConfig(config)
  const onSmash = new Set(smashPoint?.enabled ? (smashPoint.onSmash || []).map((x) => x.teamId) : [])
  const sorted = sortTeams(teams)
  const flash = useChangeFlashes(sorted)
  const rowRefs = useFlip()
  const rows = arrangeTeams(teams, cfg).slice(0, cfg.rows)
  const sum = aliveSummary(teams)
  const sponsor = cfg.showSponsor && data ? sponsorFor(data, 'leaderboard') : null
  const hasLeaderboardSponsor = sponsor && (sponsor.placementsJson || []).includes('leaderboard')

  // Sütun planı (px): sıra | [bayrak] | takım | [ayakta] | [sıra p.] | [elm] | puan
  const cols = ['30px', ...(cfg.cols.flag ? ['20px'] : []), '1fr', ...(cfg.cols.alive ? ['34px'] : []), ...(cfg.cols.place ? ['30px'] : []), ...(cfg.cols.kills ? ['30px'] : []), '40px'].join(' ')
  const head = { fontSize: 10, fontFamily: 'var(--wos-font-heading)', fontWeight: 700, letterSpacing: '0.06em', color: 'rgba(255,255,255,0.55)', textAlign: 'center' }
  const matchBits = [data?.matchNo ? `${tx('MAÇ')} ${data.matchNo}${data.totalMatches ? `/${data.totalMatches}` : ''}` : null, data?.mapName ? up(data.mapName) : null].filter(Boolean).join(' · ')

  return (
    <div data-wos-leaderboard data-wos-lb-variant="side" style={{ width, overflow: 'hidden', background: 'rgba(8,8,12,0.9)', boxShadow: '0 14px 40px rgba(0,0,0,0.55)', borderTop: '3px solid var(--wos-brand, var(--brand))', backdropFilter: 'blur(6px)' }}>
      {/* Başlık */}
      <div style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: 8, padding: '7px 10px 6px', background: 'linear-gradient(90deg, color-mix(in srgb, var(--wos-brand, var(--brand)) 32%, transparent), color-mix(in srgb, var(--wos-brand, var(--brand)) 0%, transparent) 70%)' }}>
        <span className="wos-lb-livedot" style={{ width: 7, height: 7, borderRadius: '50%', background: 'var(--wos-brand, var(--brand))', boxShadow: '0 0 8px var(--wos-brand, var(--brand))', flexShrink: 0 }} />
        <span className="wos-display" data-wos-lb-title style={{ fontSize: 19, color: '#fff', lineHeight: 1, paddingTop: 2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{cfg.title || tx('CANLI SIRALAMA')}</span>
        {matchBits && <span className="wos-display" style={{ marginLeft: 'auto', fontSize: 13, color: 'rgba(255,255,255,0.7)', lineHeight: 1, paddingTop: 2, whiteSpace: 'nowrap' }}>{matchBits}</span>}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: cols, gap: 6, padding: '4px 8px 4px 0', borderBottom: '1px solid rgba(255,255,255,0.08)' }}>
        <span style={head}>#</span>
        {cfg.cols.flag && <span />}
        <span style={{ ...head, textAlign: 'left' }}>{tx('TAKIM')}</span>
        {cfg.cols.alive && <span style={head}>{tx('AYAKTA')}</span>}
        {cfg.cols.place && <span style={head}>{tx('SIRA')}</span>}
        {cfg.cols.kills && <span style={head}>{tx('ELEME')}</span>}
        <span style={{ ...head, color: '#fff' }}>{tx('PUAN')}</span>
      </div>
      <div>
        {rows.map((t, idx) => {
          const live = t.liveState || {}
          const isSelected = t.id === selectedTeamId
          const isElim = t.isEliminated
          const f = flash[t.id] || {}
          const top = t._rank <= cfg.highlightTop
          const cls = ['wos-lb-row', isSelected ? 'wos-lb-selected' : '', f.elim ? 'wos-row-elim' : '', f.up ? 'wos-rank-up' : '', f.down ? 'wos-rank-down' : ''].filter(Boolean).join(' ')
          return (
            <div
              key={t.id}
              ref={(el) => { rowRefs.current[t.id] = el }}
              className={cls}
              data-wos-lb-team={t.id}
              data-eliminated={isElim ? '1' : '0'}
              style={{
                display: 'grid', gridTemplateColumns: cols, gap: 6, alignItems: 'center', height: 30, paddingRight: 8,
                background: isSelected ? 'linear-gradient(90deg, color-mix(in srgb, var(--wos-brand, var(--brand)) 45%, transparent), color-mix(in srgb, var(--wos-brand, var(--brand)) 12%, transparent))' : idx % 2 ? 'rgba(255,255,255,0.035)' : 'transparent',
                borderBottom: '1px solid rgba(255,255,255,0.05)',
                opacity: isElim && !f.elim ? 0.42 : 1,
                ...(t.color ? { boxShadow: `inset 3px 0 0 ${t.color}` } : {}),
                transition: 'opacity 0.6s ease',
              }}
            >
              <RankBox rank={t._rank} top={top} />
              {cfg.cols.flag && <CountryFlag countryCode={t.countryCode} size={13} />}
              <span style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                {cfg.cols.logo && <span style={{ flexShrink: 0, filter: isElim ? 'grayscale(1)' : 'none' }}><TeamLogo logo={t.logo} name={t.teamName} size={20} /></span>}
                <span className="wos-heading" data-wos-lb-name style={{ fontSize: 14, fontWeight: 700, color: '#fff', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', textDecoration: isElim ? 'line-through' : 'none', textDecorationColor: 'rgba(255,255,255,0.5)' }}>{teamLabel(t, cfg)}</span>
                {onSmash.has(t.teamId) && <span data-wos-smash-badge style={{ fontSize: 9, background: 'var(--wos-brand, var(--brand))', color: '#fff', padding: '1px 4px', flexShrink: 0 }}>SP</span>}
              </span>
              {/* Denetim madde-2: BroadcastMatchTeam.aliveCount ÖNCELİKLİ — liveState yalnız
                  senkron hiç tetiklenmediyse devreye girer. */}
              {cfg.cols.alive && (
                <span style={{ display: 'flex', justifyContent: 'center' }}>
                  <AliveBars aliveCount={isElim ? 0 : (t.aliveCount ?? live.aliveCount)} knockedCount={live.knockedCount ?? 0} eliminatedCount={live.eliminatedCount ?? 0} height={13} />
                </span>
              )}
              {cfg.cols.place && <span className="wos-heading" style={{ fontSize: 13, color: 'rgba(255,255,255,0.8)', textAlign: 'center' }}>{t.placement ? `#${t.placement}` : '–'}</span>}
              {cfg.cols.kills && <span className="wos-heading" data-wos-lb-kills style={{ fontSize: 14, fontWeight: 700, color: 'rgba(255,255,255,0.85)', textAlign: 'center' }}>{t.kills ?? 0}</span>}
              <span className="wos-display" data-wos-lb-pts style={{ fontSize: 19, lineHeight: 1, paddingTop: 2, color: top ? '#fff' : 'var(--wos-brand-light, var(--brand-light))', textAlign: 'center' }}>
                <span key={f.pts ? `b${f.at}` : 'n'} className={f.pts ? 'wos-pts-bump' : ''}>{t.totalPoints ?? 0}</span>
              </span>
            </div>
          )
        })}
      </div>
      {/* Alt satır: ayakta sayısı + sponsor */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '5px 10px', background: 'rgba(0,0,0,0.55)', borderTop: '1px solid rgba(255,255,255,0.08)' }}>
        <span className="wos-heading" data-wos-lb-alive style={{ fontSize: 11, fontWeight: 700, color: 'rgba(255,255,255,0.75)', letterSpacing: '0.04em', whiteSpace: 'nowrap' }}>
          <b style={{ color: '#fff', fontSize: 13 }}>{sum.tAlive}</b>/{sum.total} {tx('TAKIM AYAKTA')} · <b style={{ color: '#fff', fontSize: 13 }}>{sum.pAlive}</b> {tx('OYUNCU')}
        </span>
      </div>
      {hasLeaderboardSponsor && (
        <div data-wos-lb-sponsor style={{ display: 'flex', alignItems: 'center', background: 'rgba(0,0,0,0.75)' }}>
          <span className="wos-display" style={{ flex: 1, textAlign: 'center', fontSize: 17, color: 'rgba(255,255,255,0.8)' }}>{tx('SPONSORU')}</span>
          <SponsorPlate s={sponsor} w={Math.round(width * 0.6)} h={Math.round(width * 0.2)} />
        </div>
      )}
    </div>
  )
}
