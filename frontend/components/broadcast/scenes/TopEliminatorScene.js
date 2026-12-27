import BroadcastCanvas from '../BroadcastCanvas'
import TeamLogo from '../TeamLogo'
import NoData from '../NoData'
import { SceneHeader, PlayerPhoto } from '../kit'
import { tx, getOverlayLang } from '../i18n'

// MAÇIN EN İYİ OYUNCULARI — sahne anahtarı 'top-eliminator' (eski 'damage-dealers' linki de buraya düşer).
// 2026-12-19: "En çok kill" ve "En çok hasar" aynı oyuncuları gösterdiği için kullanıcı isteğiyle birleşti.
// Sıra: eleme, eşitlikte hasar. Elemesi 0 olan ilk 5'e girmez. Maçın en çok hasar vereni
// "EN ÇOK HASAR" etiketi alır; ilk 5'te değilse altta ayrı satırda çıkar.
// İlk 5'in hepsinde 0 olan istatistik girilmemiş sayılır, sütunu çizilmez.
const RED = 'var(--wos-brand, var(--brand))'
const H = 660
const isEn = () => getOverlayLang() === 'en'
const up = (s) => String(s || '').toLocaleUpperCase(isEn() ? 'en' : 'tr')
const num = (n) => Number(n || 0).toLocaleString(isEn() ? 'en-US' : 'tr-TR')
const ellipsis = { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }
// Uzun ad küçülerek sığar (en fazla yarıya kadar), sonra kesilir.
const fit = (s, size, chars) => Math.round(size * Math.max(0.5, Math.min(1, chars / Math.max(1, String(s || '').length))))
const MUTED = 'rgba(255,255,255,0.62)'

function topPlayers(players = [], metric, tie, n) {
  return [...players].filter((p) => (p[metric] || 0) > 0).sort((a, b) => b[metric] - a[metric] || (b[tie] || 0) - (a[tie] || 0)).slice(0, n)
}

// Hasar diğer istatistiklerden büyük yazılır; best = maçın en çok hasar vereni
function Stat({ k, value, label, size, best }) {
  const big = k === 'damage'
  return (
    <div style={{ flex: big ? 1.6 : 1, minWidth: 0, textAlign: 'center' }}>
      <div className="wos-display" style={{ fontSize: big ? Math.round(size * 1.35) : size, lineHeight: 1, color: '#fff' }}>{num(value)}</div>
      {big && best
        ? <div className="wos-display" data-wos-top-dmgtag style={{ display: 'inline-block', fontSize: 23, lineHeight: 1, whiteSpace: 'nowrap', color: RED, background: '#fff', padding: '5px 10px 2px', marginTop: 4 }}>{tx('HASAR BİRİNCİSİ')}</div>
        : <div className="wos-display" style={{ fontSize: 22, lineHeight: 1.1, color: MUTED, marginTop: 4 }}>{label}</div>}
    </div>
  )
}

function TeamLine({ team, size, fontSize, color = MUTED }) {
  if (!team) return null
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
      <TeamLogo logo={team.logo} name={team.teamName} size={size} />
      <span className="wos-display" style={{ fontSize, lineHeight: 1.15, paddingTop: 3, color, ...ellipsis }}>{up(team.teamName)}</span>
    </div>
  )
}

function Leader({ p, team, stats, best }) {
  return (
    <div data-wos-top-leader style={{ position: 'absolute', left: 80, top: 270, width: 680, height: H, overflow: 'hidden', background: 'linear-gradient(150deg, var(--wos-brand, #1745B8) 0%, var(--wos-brand-dark, var(--brand-dark)) 48%, #090D1C 100%)', boxShadow: '0 24px 70px rgba(0,0,0,0.6)' }}>
      <span className="wos-pop-shine" style={{ width: '60%', animationDelay: '1.1s' }} />
      <div style={{ position: 'absolute', left: 30, top: 30, width: 300, height: 345, background: '#0B0B0F', overflow: 'hidden', borderBottom: '6px solid #fff' }}>
        <PlayerPhoto src={p.photo} size={300} />
      </div>
      <div style={{ position: 'absolute', left: 350, right: 24, top: 30, height: 345, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
        <div className="wos-display" style={{ fontSize: 34, lineHeight: 1, color: RED, background: '#fff', padding: '8px 20px 4px' }}>{tx('SIRA')} 1</div>
        <div className="wos-display wos-pop-num" data-wos-top-kills style={{ fontSize: 230, lineHeight: 0.95, marginTop: 14, color: '#fff', textShadow: '0 10px 40px rgba(0,0,0,0.5)' }}>{num(p.kills)}</div>
        <div className="wos-display" style={{ fontSize: 40, lineHeight: 1, color: '#fff' }}>{tx('ELEME UZUN')}</div>
      </div>
      <div style={{ position: 'absolute', left: 30, right: 30, top: 392 }}>
        <div className="wos-display" data-wos-top-name style={{ fontSize: fit(p.nickname, 84, 16), lineHeight: 1.1, paddingTop: 8, color: '#fff', ...ellipsis }}>{up(p.nickname)}</div>
        <TeamLine team={team} size={40} fontSize={34} color="rgba(255,255,255,0.88)" />
      </div>
      {stats.length > 0 && (
        <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 112, display: 'flex', alignItems: 'center', background: 'rgba(0,0,0,0.45)' }}>
          {stats.map(([k, label]) => <Stat key={k} k={k} best={best} value={p[k]} label={label} size={48} />)}
        </div>
      )}
    </div>
  )
}

function Row({ p, rank, team, stats, best }) {
  const statsW = stats.reduce((w, [k]) => w + (k === 'damage' ? 168 : 104), 0)
  return (
    <div className="wos-lb-row" data-wos-top-row style={{ display: 'flex', alignItems: 'stretch', height: (H - 3 * 12) / 4, overflow: 'hidden', background: 'linear-gradient(90deg, #1C1C22 0%, #101014 100%)', boxShadow: '0 12px 34px rgba(0,0,0,0.45)' }}>
      <div className="wos-display" style={{ width: 84, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', paddingTop: 6, fontSize: 64, color: '#fff', background: 'rgba(255,255,255,0.06)', borderLeft: `6px solid ${RED}` }}>{rank}</div>
      <div style={{ width: 140, flexShrink: 0, overflow: 'hidden', background: '#0B0B0F' }}><PlayerPhoto src={p.photo} size={140} /></div>
      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 4, padding: '0 12px 0 22px' }}>
        <div className="wos-display" data-wos-top-name style={{ fontSize: fit(p.nickname, 52, 11), lineHeight: 1.12, paddingTop: 5, color: '#fff', ...ellipsis }}>{up(p.nickname)}</div>
        <TeamLine team={team} size={30} fontSize={27} />
      </div>
      {stats.length > 0 && (
        <div style={{ width: statsW, flexShrink: 0, display: 'flex', alignItems: 'center' }}>
          {stats.map(([k, label]) => <Stat key={k} k={k} best={best} value={p[k]} label={label} size={42} />)}
        </div>
      )}
      <div style={{ width: 140, flexShrink: 0, marginLeft: 10, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', background: 'linear-gradient(180deg, var(--wos-brand, var(--brand)), var(--wos-brand-dark, var(--brand-dark)))' }}>
        <div className="wos-display" data-wos-top-kills style={{ fontSize: 88, lineHeight: 1, paddingTop: 6, color: '#fff' }}>{num(p.kills)}</div>
        <div className="wos-display" style={{ fontSize: 24, lineHeight: 1, color: '#fff' }}>{tx('ELEME UZUN')}</div>
      </div>
    </div>
  )
}

// İlk 5'e giremeyen hasar birincisi
function DamageStrip({ p, team }) {
  const one = { paddingTop: 4, whiteSpace: 'nowrap', flexShrink: 0 }
  return (
    <div data-wos-top-strip style={{ position: 'absolute', left: 80, right: 80, top: 944, height: 76, display: 'flex', alignItems: 'center', gap: 22, paddingRight: 28, overflow: 'hidden', background: 'linear-gradient(90deg, #1C1C22 0%, #101014 100%)' }}>
      <div className="wos-display" style={{ alignSelf: 'stretch', display: 'flex', alignItems: 'center', flexShrink: 0, padding: '4px 26px 0', fontSize: 34, color: RED, background: '#fff', whiteSpace: 'nowrap' }}>{tx('HASAR BİRİNCİSİ')}</div>
      <div style={{ width: 66, height: 76, overflow: 'hidden', flexShrink: 0 }}><PlayerPhoto src={p.photo} size={66} /></div>
      <span className="wos-display" data-wos-top-name style={{ fontSize: fit(p.nickname, 46, 20), paddingTop: 5, color: '#fff', ...ellipsis }}>{up(p.nickname)}</span>
      <div style={{ flex: 1, minWidth: 0 }}><TeamLine team={team} size={32} fontSize={28} /></div>
      <span className="wos-display" style={{ ...one, fontSize: 28, color: MUTED }}>{num(p.kills)} {tx('ELEME UZUN')}</span>
      <span className="wos-display" data-wos-top-stripdmg style={{ ...one, fontSize: 56 }}>{num(p.damage)}</span>
      <span className="wos-display" style={{ ...one, fontSize: 28 }}>{tx('HASAR')}</span>
    </div>
  )
}

export default function TopEliminatorScene({ data }) {
  if (!data) return <BroadcastCanvas fullScene><NoData /></BroadcastCanvas>
  const list = topPlayers(data.players, 'kills', 'damage', 5)
  const [first, ...rest] = list
  const teamOf = (p) => (data.teams || []).find((t) => t.id === p.teamId)
  const stats = [['damage', tx('HASAR')], ['knocks', tx('DÜŞÜRME')], ['assists', tx('ASİST')]]
    .filter(([k]) => list.some((p) => (p[k] || 0) > 0))
  const topDmg = topPlayers(data.players, 'damage', 'kills', 1)[0]
  const isBest = (p) => !!topDmg && p.damage === topDmg.damage

  return (
    <BroadcastCanvas fullScene>
      <div className="wos-stage-bg" />
      <SceneHeader data={data} white="MAÇIN EN İYİ" red="OYUNCULARI" titleSize={120} />
      {!first ? <div className="wos-display" style={{ position: 'absolute', left: 80, right: 80, top: 540, textAlign: 'center', fontSize: 72, lineHeight: 1.1, color: MUTED }}>{up(tx('Henüz eleme yok'))}</div> : (
        <>
          <Leader p={first} team={teamOf(first)} stats={stats} best={isBest(first)} />
          <div style={{ position: 'absolute', left: 784, right: 80, top: 270, display: 'flex', flexDirection: 'column', gap: 12 }}>
            {rest.map((p, i) => <Row key={p.id} p={p} rank={i + 2} team={teamOf(p)} stats={stats} best={isBest(p)} />)}
          </div>
          <div className="wos-display" style={{ position: 'absolute', left: 80, right: 80, bottom: 26, fontSize: 24, lineHeight: 1, color: MUTED }}>{tx('ELEYEN_NOT')}</div>
        </>
      )}
      {topDmg && !list.some(isBest) && <DamageStrip p={topDmg} team={teamOf(topDmg)} />}
    </BroadcastCanvas>
  )
}
