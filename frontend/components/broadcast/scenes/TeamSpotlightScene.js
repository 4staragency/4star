import BroadcastCanvas from '../BroadcastCanvas'
import TeamLogo from '../TeamLogo'
import NoData from '../NoData'
import { SceneHeader, PlayerPhoto } from '../kit'
import { getOverlayLang } from '../i18n'

// TAKIM TANITIMI — tam ekran, animasyonlu (2026-12-19, kullanıcı: "istatistikler olmasın,
// sadece takımı tanıtalım, animasyonlu olsun"). Ekranda BİLEREK hiçbir sayı/istatistik yok.
// Akış (~5 sn, wos-theme.css "Takım tanıtımı"): kart ortada açılır → logo, ad, kısaltma →
// kart sola kayar → oyuncular tek tek gelir → hafif sürekli hareket.
// Takım panelde "Öne çıkan takım" ile seçilir; takım değişince tanıtım baştan oynar (key).
const RED = 'var(--wos-brand, var(--brand))'
const TOP = 250
const H = 710
const PANEL_W = 520
const ROSTER_X = 624
const ROSTER_W = 1216
const GAP = 16
const up = (s) => String(s || '').toLocaleUpperCase(getOverlayLang() === 'en' ? 'en' : 'tr')

// Ad en fazla iki satır: en uzun kelime ve toplam uzunluk genişliğe sığacak şekilde küçülür.
function nameSize(name) {
  const longest = Math.max(1, ...name.split(/\s+/).map((w) => w.length))
  return Math.round(Math.max(38, Math.min(88, 460 / (0.46 * longest), 920 / (0.56 * Math.max(1, name.length)))))
}

function Identity({ team, centered }) {
  const name = up(team.teamName)
  const centerX = (1920 - PANEL_W) / 2
  return (
    <div data-wos-spot-team className="wos-spot-panel" style={{ '--spot-x': centered ? '0px' : `${centerX - 80}px`, position: 'absolute', zIndex: 2, left: centered ? centerX : 80, top: TOP, width: PANEL_W, height: H, overflow: 'hidden', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 30, padding: '0 28px', background: 'linear-gradient(160deg, var(--wos-brand, #1745B8) 0%, var(--wos-brand-dark, var(--brand-dark)) 48%, #090D1C 100%)', boxShadow: '0 24px 70px rgba(0,0,0,0.6)' }}>
      <div style={{ position: 'relative' }}>
        <span className="wos-spot-ring" />
        <span className="wos-spot-ring wos-spot-ring--2" />
        <div className="wos-spot-logo">
          <div className="wos-spot-float">
            <div style={{ filter: 'drop-shadow(0 18px 36px rgba(0,0,0,0.55))' }}><TeamLogo logo={team.logo} name={team.teamName} size={300} /></div>
          </div>
        </div>
      </div>
      <div style={{ maxWidth: '100%', overflow: 'hidden' }}>
        <div className="wos-display wos-spot-name" data-wos-spot-name style={{ fontSize: nameSize(name), lineHeight: 1.1, paddingTop: 8, textAlign: 'center', color: '#fff', overflow: 'hidden', display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: 2 }}>{name}</div>
      </div>
      {team.tag && up(team.tag) !== name && <div className="wos-display wos-spot-tag" style={{ fontSize: 38, lineHeight: 1, color: RED, background: '#fff', padding: '9px 24px 5px' }}>{up(team.tag)}</div>}
      <span className="wos-spot-shine" style={{ animationDelay: '1.9s' }} />
    </div>
  )
}

function PlayerCard({ p, i, width }) {
  const size = Math.round(Math.max(22, Math.min(46, (width - 24) / (0.46 * Math.max(1, p.nickname.length)))))
  return (
    <div data-wos-spot-player className="wos-spot-card" style={{ '--i': i, position: 'relative', width, height: '100%', flexShrink: 0, overflow: 'hidden', background: '#0B0B0F', boxShadow: '0 16px 44px rgba(0,0,0,0.5)' }}>
      <div className="wos-spot-photo" style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 74 }}>
        <PlayerPhoto src={p.photo} size={width} style={p.photo ? { width: '100%', height: '100%' } : { position: 'absolute', left: '-20%', bottom: 0, width: '140%', maxWidth: 'none', height: 'auto' }} />
      </div>
      <div style={{ position: 'absolute', left: 0, right: 0, bottom: 74, height: 180, background: 'linear-gradient(180deg, transparent, rgba(8,8,12,0.75))' }} />
      <div className="wos-spot-nick" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 74, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '6px 12px 0', background: `linear-gradient(90deg, ${RED}, var(--wos-brand-dark, var(--brand-dark)))` }}>
        <span className="wos-display" data-wos-spot-nick style={{ minWidth: 0, fontSize: size, lineHeight: 1.2, color: '#fff', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{up(p.nickname)}</span>
      </div>
      <span className="wos-spot-shine" style={{ animationDelay: `calc(3.6s + ${i} * 0.18s)` }} />
    </div>
  )
}

export default function TeamSpotlightScene({ data }) {
  const team = data?.teams?.find((t) => t.id === data?.liveState?.selectedTeamId) || data?.teams?.[0]
  if (!team) return <BroadcastCanvas fullScene><div className="wos-stage-bg" /><NoData /></BroadcastCanvas>

  const roster = (data.players || []).filter((p) => p.teamId === team.id).slice(0, 6)
  const cols = Math.max(4, roster.length)
  const cardW = Math.floor((ROSTER_W - (cols - 1) * GAP) / cols)

  return (
    <BroadcastCanvas fullScene>
      <div className="wos-stage-bg wos-no-enter" />
      <div key={team.id} className="wos-no-enter" style={{ position: 'absolute', inset: 0, overflow: 'hidden' }}>
        <span className="wos-spot-beam" style={{ left: 260 }} />
        <span className="wos-spot-beam wos-spot-beam--2" style={{ left: 1180 }} />
        <div className="wos-spot-head"><SceneHeader data={data} white="TAKIM" red="TANITIMI" titleSize={120} showLiveStats={false} /></div>
        {/* Kadro girilmemişse takım kartı ortada kalır */}
        <Identity team={team} centered={!roster.length} />
        <div style={{ position: 'absolute', left: ROSTER_X, top: TOP, width: ROSTER_W, height: H, display: 'flex', gap: GAP, justifyContent: 'center' }}>
          {roster.map((p, i) => <PlayerCard key={p.id} p={p} i={i} width={cardW} />)}
        </div>
      </div>
    </BroadcastCanvas>
  )
}
