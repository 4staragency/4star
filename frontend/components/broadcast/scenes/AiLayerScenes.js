import { useEffect, useRef, useState } from 'react'
import BroadcastCanvas from '../BroadcastCanvas'
import TeamLogo from '../TeamLogo'

// 2026-12-15 — Yapay zekâ gözlemci katmanları. İkisi de ŞEFFAF ve tek parçadır;
// OBS'te oyun görüntüsünün üstüne konup oyunun kendi yazısının üstüne
// sürüklenerek yerleştirilir (oyunun yazısını kapatır, aynı bilgiyi logolu
// yeniden yazar).
//
// ai-killfeed : "[logo] VURAN  ✕  [logo] VURULAN" satırları, sol üstten aşağı.
//               Varsayılan yalnız yapay zekânın okuduğu vuruşlar (?all=1 → hepsi).
// ai-izlenen  : İzlenen oyuncunun takım logosu + adı (alt karttaki "TeamN"
//               etiketinin üstüne). liveState.selectedTeamId'den gelir.

// Satır: [logo] ETİKET Ad  [silah]  [logo] ETİKET Ad — yarı saydam koyu şerit,
// en yeni satır EN ALTTA (oyundaki sıra), eskiler yukarıda kalır ve süresi
// dolunca kaybolur. Ad, okunan yazı DEĞİL kadrodaki/öğrenilmiş ad (yazım hatası
// olmaz). Aynı vuruş ikinci kez gelirse (yeniden bağlanma vb.) tek satır kalır.
//   ?all=1  → yapay zekâ dışındaki vuruşlar da   ?s=1.2 → boyut   ?ms=6000 → süre
const SHOW_MS = 6000

// Genel tüfek simgesi (kendi çizimimiz; oyunun simgesi değil) — yalnız simgesi gelmeyen satırda.
function GunIcon({ h }) {
  return (
    <svg width={h * 2.6} height={h} viewBox="0 0 52 20" aria-hidden="true" style={{ display: 'block', flexShrink: 0 }}>
      <path fill="#fff" d="M2 7h30l2-3h6v3h10v3H40l-2 2h-6l-3 7h-6l2-7h-5l-2 3h-4l1-3H2z" />
    </svg>
  )
}

// Tür de anahtarda: önce bayıltma, sonra aynı ikilinin bitirme satırı ayrı satırdır.
const killKey = (k) => `${k.kind || 'KILL'}|${k.killerPlayerId || k.killerName || ''}|${k.victimPlayerId || k.victimName || ''}`

export function AiKillfeedScene({ data, killfeed }) {
  const [now, setNow] = useState(Date.now())
  const seen = useRef(new Map()) // killKey → ilk görülme
  const q = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null
  const all = q?.get('all') === '1'
  const S = Math.max(0.5, Math.min(3, Number(q?.get('s')) || 1))
  const showMs = Math.max(2000, Math.min(15000, Number(q?.get('ms')) || SHOW_MS))

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 200)
    return () => clearInterval(t)
  }, [])

  const teams = data?.teams || []
  const players = data?.players || []
  // ?demo=1 → OBS'te yerleştirirken örnek satırlar (MOCK: maçın gerçek takım/
  // oyuncularından üretilir, sunucuya hiçbir şey yazmaz, 6 sn'de bir yenilenir).
  const demo = q?.get('demo') === '1'
  let feed = killfeed || []
  if (demo && players.length >= 4) {
    const cyc = Math.floor(now / 6000)
    const pick = (i) => players[(cyc * 3 + i) % players.length]
    feed = [0, 1, 2].map((i) => {
      const a = pick(i * 2)
      const b = players.find((p, j) => p.teamId !== a.teamId && j >= (cyc * 5 + i * 7) % players.length) || players.find((p) => p.teamId !== a.teamId) || pick(i * 2 + 1)
      return { source: 'AI_VISION', killerTeamId: a.teamId, killerPlayerId: a.id, victimTeamId: b.teamId, victimPlayerId: b.id, killerName: a.nickname, victimName: b.nickname }
    })
  }
  const items = []
  const keys = new Set()
  for (const k of feed) {
    if (!all && k.source !== 'AI_VISION') continue
    const key = killKey(k)
    if (keys.has(key)) continue
    keys.add(key)
    if (!seen.current.has(key)) seen.current.set(key, Date.now())
    items.push({ ...k, _key: key })
  }
  const visible = items
    .filter((k) => now - seen.current.get(k._key) < showMs)
    .sort((a, b) => seen.current.get(a._key) - seen.current.get(b._key))
    .slice(-5)

  const H = Math.round(40 * S)
  const side = (teamId, playerId, name) => {
    const team = teams.find((t) => t.id === teamId)
    const player = players.find((p) => p.id === playerId)
    const nick = player?.nickname || name || '?'
    const tag = team?.tag || ''
    const label = tag && !nick.toLocaleUpperCase('tr').startsWith(tag.toLocaleUpperCase('tr')) ? `${tag} ${nick}` : nick
    return (
      <span style={{ display: 'flex', alignItems: 'center', gap: Math.round(10 * S), minWidth: 0 }}>
        <TeamLogo logo={team?.logo} name={team?.teamName} size={Math.round(30 * S)} />
        <span lang="en" className="wos-display wos-truncate" style={{ fontSize: Math.round(27 * S), color: '#fff', maxWidth: Math.round(300 * S), letterSpacing: 0.6, lineHeight: 1 }}>
          {label}
        </span>
      </span>
    )
  }

  return (
    <BroadcastCanvas>
      <div style={{ position: 'absolute', left: 0, top: 0, display: 'flex', flexDirection: 'column', gap: Math.round(6 * S) }}>
        {visible.map((k) => {
          const age = now - seen.current.get(k._key)
          const leaving = age > showMs - 500
          return (
            <div
              key={k._key}
              className="wos-trow"
              style={{
                display: 'flex', alignItems: 'center', gap: Math.round(18 * S), height: H,
                padding: `0 ${Math.round(18 * S)}px 0 ${Math.round(12 * S)}px`,
                // Neredeyse opak: altta kalan oyunun kendi vuruş yazısı arkadan görünmesin.
                background: 'linear-gradient(90deg, rgba(16,14,18,0.98), rgba(16,14,18,0.94))',
                opacity: leaving ? 0 : 1, transition: 'opacity 0.45s', width: 'fit-content',
              }}
            >
              {side(k.killerTeamId, k.killerPlayerId, k.killerName)}
              {/* Oyunun kendi simgesi (silah + bayıltma/nişangah/mezar işareti) okuyucudan gelir,
                  değiştirilmeden gösterilir. Yalnız örnek (demo) satırlarda kendi çizimimiz. */}
              {k.icon
                ? <img src={k.icon} alt="" style={{ height: Math.round(26 * S), width: 'auto', display: 'block', flexShrink: 0 }} />
                : <GunIcon h={Math.round(18 * S)} />}
              {side(k.victimTeamId, k.victimPlayerId, k.victimName)}
            </div>
          )
        })}
      </div>
    </BroadcastCanvas>
  )
}

// Oyundaki alt kartın ölçüleri (kullanıcının 4:3 tablet ekranından): numara kutusu
// kare (K×K), "TeamN" etiketi kutunun sağında, üstte, yüksekliği ~0.45K, eğik uçlu.
// Katman 1920 tuvalin sol üstünde K=117 ile çizilir; OBS'te sürükleyip ölçeklenerek
// oyundaki kutunun tam üstüne oturtulur.
//   ?always=1 → okuyucu bağlı olmasa da göster (OBS'te yerleştirirken)
//   ?k=<px>   → kutu boyu (varsayılan 117)   ?bw=1.35 → kutu eni / boyu oranı
const CARD_K = 117

// ?test=1 → ANİMASYON TESTİ (MOCK, yalnız bakmak için; OBS linkine koyma): kart büyük boyda,
// kullanıcının oyun kaydından alınmış bir karenin (public/broadcast-ornek/izlenen-kart.png,
// kutu orada 160,95 · 70×53) üstünde gösterilir; maçtaki takımlar 3,5 sn'de bir sırayla değişir,
// her değişimde açılış animasyonu yeniden oynar. Sunucuya hiçbir şey yazmaz.
const TEST_BG = { src: '/broadcast-ornek/izlenen-kart.png', w: 960, h: 260, boxX: 160, boxY: 95, boxH: 53 }
const TEST_K = 150, TEST_X = 220, TEST_Y = 380

export function AiSpectatedScene({ data }) {
  const q = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null
  const test = q?.get('test') === '1'
  const always = test || q?.get('always') === '1'
  const K = test ? TEST_K : Math.max(20, Math.min(400, Number(q?.get('k')) || CARD_K))
  // Kutu genişliği/yüksekliği (16:9 kayıtta kutu ~1.35 kat enli: 70×52 px).
  const BW = Math.round(K * Math.max(0.8, Math.min(2, Number(q?.get('bw')) || (test ? 1.33 : 1))))
  const live = data?.liveState || {}
  const teams = data?.teams || []
  const [testIdx, setTestIdx] = useState(0)
  useEffect(() => {
    if (!test || teams.length < 2) return undefined
    const id = setInterval(() => setTestIdx((i) => i + 1), 3500)
    return () => clearInterval(id)
  }, [test, teams.length])
  const team = test
    ? teams[testIdx % Math.max(1, teams.length)]
    : teams.find((t) => t.id === live.selectedTeamId) || (always ? teams[0] : null)
  // Kart oyunda görünmüyorsa (harita, serbest kamera, okuyucu kapalı) katman da gizli.
  const visible = Boolean(team) && (always || live.visionCardVisible === true)
  if (test) {
    const s = K / TEST_BG.boxH
    return (
      <BroadcastCanvas>
        <div style={{ position: 'absolute', inset: 0, background: '#0b0b0d', overflow: 'hidden' }}>
          <img alt="" src={TEST_BG.src} style={{ position: 'absolute', left: TEST_X - TEST_BG.boxX * s, top: TEST_Y - TEST_BG.boxY * s, width: TEST_BG.w * s, height: TEST_BG.h * s, maxWidth: 'none' }} />
          <div style={{ position: 'absolute', left: TEST_X, top: TEST_Y }}>
            <SpectatedCard team={team} K={K} BW={BW} visible={visible} />
          </div>
          <div className="wos-display" style={{ position: 'absolute', left: 40, top: 36, fontSize: 40, color: '#fff', letterSpacing: 2 }}>
            ANİMASYON TESTİ <span style={{ color: 'rgba(255,255,255,0.55)', fontSize: 28 }}>· örnek görüntü, yayına gitmez · takım 3,5 sn’de bir değişir</span>
          </div>
        </div>
      </BroadcastCanvas>
    )
  }
  return (
    <BroadcastCanvas>
      <div style={{ position: 'absolute', left: 0, top: 0 }}>
        <SpectatedCard team={team} K={K} BW={BW} visible={visible} />
      </div>
    </BroadcastCanvas>
  )
}

function SpectatedCard({ team, K, BW, visible }) {
  const tagH = Math.round(K * 0.45)
  const name = (team?.teamName || '').toLocaleUpperCase('tr')
  const tag = (team?.tag || '').toLocaleUpperCase('tr')
  const showTag = Boolean(tag) && tag !== name
  const glow = /^#[0-9a-f]{6}$/i.test(team?.color || '') ? team.color : 'var(--brand)'
  const cut = Math.round(tagH * 0.55) // ad şeridinin eğik ucu
  const line = Math.max(2, Math.round(K / 34)) // kutunun altındaki renk çizgisi

  return (
    <>
      {/* 2026-12-21 premium (kullanıcı: "çok sade ve yapay, profesyonel olsun"). Ölçüler aynı:
          kutu oyundaki numara kutusunu, şerit "TeamN" etiketini tamamen örter (en az 1.8K). */}
      <style dangerouslySetInnerHTML={{ __html: SPEC_CSS }} />
      <div style={{ position: 'absolute', left: 0, top: 0, opacity: visible ? 1 : 0, transition: 'opacity 0.25s' }}>
        {team && (
          <div key={team.id} style={{ position: 'relative', width: BW, height: K }}>
            {/* Numara kutusunun yerine: takım logosu — koyu cam, takım rengiyle ışıma */}
            <div
              className="wos-spec-box"
              style={{
                position: 'absolute', left: 0, top: 0, width: BW, height: K, overflow: 'hidden', boxSizing: 'border-box',
                background: 'linear-gradient(160deg, #24242A 0%, #111114 48%, #060607 100%)',
                border: '1px solid rgba(255,255,255,0.22)',
                boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.28), inset 0 -1px 0 rgba(0,0,0,0.6), 0 2px 10px rgba(0,0,0,0.55)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
              }}
            >
              <div style={{ position: 'absolute', left: '50%', top: '50%', width: K * 1.1, height: K * 1.1, transform: 'translate(-50%,-50%)', borderRadius: '50%', background: `radial-gradient(circle, ${glow}59 0%, ${glow}1F 45%, transparent 70%)` }} />
              <div style={{ position: 'absolute', left: 0, top: 0, right: 0, height: '46%', background: 'linear-gradient(180deg, rgba(255,255,255,0.10), rgba(255,255,255,0))' }} />
              <div className="wos-spec-logo" style={{ position: 'relative', filter: 'drop-shadow(0 2px 3px rgba(0,0,0,0.7))' }}>
                <TeamLogo logo={team.logo} name={team.teamName} size={Math.round(K * 0.72)} />
              </div>
              <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: line, background: `linear-gradient(90deg, ${glow}, var(--wos-brand, var(--brand)))` }} />
              <div className="wos-spec-shine" />
            </div>
            {/* "TeamN" etiketinin yerine: kısaltma + takım adı — parlak kırmızı şerit, eğik uç, ikinci ince çizgi */}
            <div style={{ position: 'absolute', left: BW, top: 0, height: tagH, overflow: 'hidden', paddingRight: cut + Math.round(tagH * 0.35) }}>
              <div className="wos-spec-tag" style={{ position: 'relative', height: tagH, display: 'flex' }}>
                <div
                  style={{
                    position: 'relative', height: tagH, minWidth: Math.round(K * 1.8), boxSizing: 'border-box', overflow: 'hidden',
                    display: 'flex', alignItems: 'center', gap: Math.round(tagH * 0.3),
                    padding: `0 ${cut + Math.round(tagH * 0.35)}px 0 ${Math.round(tagH * 0.3)}px`,
                    background: 'linear-gradient(180deg, var(--wos-brand-light, var(--brand-light)) 0%, var(--wos-brand, var(--brand)) 48%, var(--wos-brand-dark, var(--brand-dark)) 100%)',
                    clipPath: `polygon(0 0, 100% 0, calc(100% - ${cut}px) 100%, 0 100%)`, whiteSpace: 'nowrap',
                  }}
                >
                  <div style={{ position: 'absolute', left: 0, right: 0, top: 0, height: 1, background: 'rgba(255,255,255,0.55)' }} />
                  {showTag ? (
                    <span className="wos-display" style={{ fontSize: Math.round(tagH * 0.56), lineHeight: 1, padding: `${Math.round(tagH * 0.1)}px ${Math.round(tagH * 0.22)}px`, background: '#fff', color: 'var(--wos-brand-dark, var(--brand-dark))', letterSpacing: 0.6, borderRadius: 2 }}>
                      {tag}
                    </span>
                  ) : null}
                  <span className="wos-display" style={{ fontSize: Math.round(tagH * 0.8), color: '#fff', lineHeight: 1, letterSpacing: 1, textShadow: '0 1px 0 rgba(0,0,0,0.45)' }}>
                    {name}
                  </span>
                  <div className="wos-spec-shine" />
                </div>
                {/* eğik uçtan sonra ince ikinci çizgi */}
                <div style={{ width: Math.round(tagH * 0.28), marginLeft: -Math.round(cut * 0.55), height: tagH, background: 'linear-gradient(180deg, var(--wos-brand-light, var(--brand-light)), var(--wos-brand-dark, var(--brand-dark)))', clipPath: `polygon(${cut}px 0, 100% 0, calc(100% - ${cut}px) 100%, 0 100%)`, opacity: 0.85 }} />
              </div>
            </div>
          </div>
        )}
      </div>
    </>
  )
}

// Açılış: kutu büyüyerek gelir, şerit soldan kayar, ikisinin üstünden bir kez ışık geçer.
// Sürekli dönen/yanıp sönen efekt YOK. ?noanim=1 genel kuralı (wos-theme.css) bunları da kapatır.
const SPEC_CSS = `
@keyframes wos-spec-box { 0% { opacity: 0; transform: scale(0.82) } 70% { opacity: 1; transform: scale(1.04) } 100% { opacity: 1; transform: scale(1) } }
@keyframes wos-spec-logo { 0% { opacity: 0; transform: scale(0.6) rotate(-8deg) } 100% { opacity: 1; transform: none } }
@keyframes wos-spec-tag { 0% { transform: translateX(-104%) } 100% { transform: translateX(0) } }
@keyframes wos-spec-shine { 0% { transform: translateX(-140%) skewX(-20deg); opacity: 0 } 10% { opacity: 1 } 100% { transform: translateX(260%) skewX(-20deg); opacity: 0 } }
.wos-spec-box { animation: wos-spec-box 0.42s cubic-bezier(.2,.9,.25,1) backwards }
.wos-spec-logo { animation: wos-spec-logo 0.5s 0.08s cubic-bezier(.2,.9,.25,1) backwards }
.wos-spec-tag { animation: wos-spec-tag 0.45s 0.12s cubic-bezier(.2,.9,.25,1) backwards }
.wos-spec-shine { position: absolute; top: 0; bottom: 0; left: 0; width: 45%; pointer-events: none;
  background: linear-gradient(90deg, rgba(255,255,255,0), rgba(255,255,255,0.38), rgba(255,255,255,0));
  transform: translateX(-140%); animation: wos-spec-shine 0.9s 0.55s ease-in-out forwards }
`
