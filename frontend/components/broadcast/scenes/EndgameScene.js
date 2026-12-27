import BroadcastCanvas from '../BroadcastCanvas'
import TeamLogo from '../TeamLogo'
import AliveBars from '../AliveBars'
import NoData from '../NoData'
import LiveEventPopups from '../LiveEventPopups'
import useAnimTest from '../useAnimTest'
import { RankBox, aliveSummary, sortTeams, useChangeFlashes, useFlip } from '../LeaderboardPanel'
import { estimateWinProbability, fmtClock, useNow, WIN_PROB_FORMULA } from '../LiveExtras'
import { tx, getOverlayLang } from '../i18n'

// SON ÇEMBER — maçın son dakikalarında oyun görüntüsünün ÜSTÜNE binen şeffaf katman.
// (Maç bittikten sonraki sonuç tablosu bu değil: MatchRankingScene.)
//
// 2026-12-19 yenileme (kullanıcı: "çok karışık, neyin ne olduğu belli değil; daha premium"):
// eskiden takımlar hem üstte etiketsiz küçük kutularda hem sağda 16 takımlık tabloda
// yazıyordu, elenme bildirimi kutuların üstüne biniyordu. Artık her bölümün başlığı var:
//   üst orta : SON ÇEMBER · kalan takım · kalan oyuncu · (süre varsa) aşama + süre
//   5+ takım : yanda yalnız hayatta kalanların tablosu
//   2-4 takım: üstte büyük takım kartları (tahmin, panelde açıksa)
//   kazanan  : maçın kazananı kartı (sırası 1 girilen ya da tek kalan takım)
// (Alt köşedeki "son elenen takım" kutusu kullanıcı isteğiyle kaldırıldı, 2026-12-19.)
// Sıra 1 girilen takım sunucuda isEliminated=true olur → kazanan önce ayrılır.
const RED = 'var(--wos-brand, var(--brand))'
const BG = 'rgba(9,9,12,0.93)'
const SHADOW = '0 14px 40px rgba(0,0,0,0.55)'
const up = (s) => String(s || '').toLocaleUpperCase(getOverlayLang() === 'en' ? 'en' : 'tr')
const ellipsis = { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }
const LABEL = { fontFamily: 'var(--wos-font-heading)', fontWeight: 700, letterSpacing: '0.06em', color: 'rgba(255,255,255,0.65)' }

export function endgameView(teams = []) {
  const ranked = sortTeams(teams).map((t, i) => ({ ...t, _rank: t.rank || i + 1 }))
  const standing = ranked.filter((t) => !t.isEliminated)
  const winner = ranked.find((t) => t.placement === 1) || (teams.length > 1 && standing.length === 1 ? standing[0] : null)
  const alive = winner ? [] : standing
  return { winner, alive }
}

const barsOf = (t) => ({ aliveCount: t.aliveCount ?? t.liveState?.aliveCount ?? 0, knockedCount: t.liveState?.knockedCount ?? 0 })

function HeaderStat({ value, label, color = '#fff' }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '0 24px', borderLeft: '1px solid rgba(255,255,255,0.12)' }}>
      <span className="wos-display" style={{ fontSize: 46, lineHeight: 1, paddingTop: 4, color }}>{value}</span>
      <span style={{ ...LABEL, fontSize: 16, whiteSpace: 'nowrap' }}>{label}</span>
    </div>
  )
}

function Header({ data, sum }) {
  const now = useNow(500)
  const live = data.liveState || {}
  const left = live.zoneEndsAt ? Math.max(0, (new Date(live.zoneEndsAt).getTime() - now) / 1000) : (live.zoneTimerSeconds || 0)
  return (
    <div data-wos-endgame-header style={{ position: 'absolute', left: 0, right: 0, top: 24, display: 'flex', justifyContent: 'center' }}>
      <div style={{ display: 'flex', alignItems: 'stretch', height: 72, background: BG, boxShadow: SHADOW }}>
        <div className="wos-display" style={{ display: 'flex', alignItems: 'center', padding: '4px 28px 0', fontSize: 40, color: '#fff', background: `linear-gradient(90deg, var(--wos-brand-dark, var(--brand-dark)), ${RED})` }}>{tx('SON ÇEMBER')}</div>
        <HeaderStat value={sum.tAlive} label={tx('TAKIM KALDI')} />
        <HeaderStat value={sum.pAlive} label={tx('OYUNCU KALDI')} />
        {left > 0 && <HeaderStat value={live.circleStage || 1} label={tx('AŞAMA')} />}
        {left > 0 && <HeaderStat value={fmtClock(left)} label={tx('ALAN DARALIYOR')} color="#F6C400" />}
      </div>
    </div>
  )
}

// 5+ takım: yalnız hayatta kalanlar
const COLS = '44px 1fr 62px 62px 58px'
function SurvivorTable({ alive, side, flash }) {
  const rowRefs = useFlip()
  const rowH = alive.length > 12 ? 40 : 46
  const head = { ...LABEL, fontSize: 13, textAlign: 'center' }
  return (
    <div data-wos-endgame-table style={{ position: 'absolute', [side]: 24, top: 190, width: 510, background: BG, borderTop: `4px solid ${RED}`, boxShadow: SHADOW }}>
      <div className="wos-display" style={{ fontSize: 28, color: '#fff', padding: '12px 16px 8px', lineHeight: 1 }}>{tx('HAYATTA KALAN TAKIMLAR')}</div>
      <div style={{ display: 'grid', gridTemplateColumns: COLS, gap: 8, padding: '4px 12px 6px 0', borderBottom: '1px solid rgba(255,255,255,0.12)' }}>
        <span style={head}>{tx('SIRA')}</span>
        <span style={{ ...head, textAlign: 'left' }}>{tx('TAKIM')}</span>
        <span style={head}>{tx('OYUNCU')}</span>
        <span style={head}>{tx('ELEME UZUN')}</span>
        <span style={{ ...head, color: '#fff' }}>{tx('PUAN')}</span>
      </div>
      {alive.map((t, i) => {
        const f = flash[t.id] || {}
        return (
          <div key={t.id} ref={(el) => { rowRefs.current[t.id] = el }} data-wos-endgame-row
            className={['wos-lb-row', f.up ? 'wos-rank-up' : '', f.down ? 'wos-rank-down' : ''].filter(Boolean).join(' ')}
            style={{ display: 'grid', gridTemplateColumns: COLS, gap: 8, alignItems: 'center', height: rowH, paddingRight: 12, background: i % 2 ? 'rgba(255,255,255,0.04)' : 'transparent', borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
            <RankBox rank={t._rank} top={t._rank <= 3} size={44} fontSize={24} />
            <span style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
              <TeamLogo logo={t.logo} name={t.teamName} size={30} />
              <span className="wos-display" style={{ fontSize: 24, lineHeight: 1.15, paddingTop: 3, color: '#fff', ...ellipsis }}>{up(t.teamName)}</span>
            </span>
            <span style={{ display: 'flex', justifyContent: 'center' }}><AliveBars {...barsOf(t)} height={20} width={8} gap={3} /></span>
            <span className="wos-display" style={{ fontSize: 24, color: '#fff', textAlign: 'center', paddingTop: 3 }}>{t.kills ?? 0}</span>
            <span className="wos-display" style={{ fontSize: 28, color: '#F6C400', textAlign: 'center', paddingTop: 3 }}>
              <span key={f.pts ? `b${f.at}` : 'n'} className={f.pts ? 'wos-pts-bump' : ''}>{t.totalPoints ?? 0}</span>
            </span>
          </div>
        )
      })}
    </div>
  )
}

function Stat({ value, label, color = '#fff', size = 40 }) {
  return (
    <div style={{ flex: 1, textAlign: 'center' }}>
      <div className="wos-display" style={{ fontSize: size, lineHeight: 1, color }}>{value}</div>
      <div style={{ ...LABEL, fontSize: 14, marginTop: 2 }}>{label}</div>
    </div>
  )
}

// 2-4 takım: büyük kartlar
function FinalCards({ alive, prob }) {
  return (
    <div data-wos-endgame-cards style={{ position: 'absolute', left: 0, right: 0, top: 112, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
      <div style={{ display: 'flex', gap: 12 }}>
        {alive.map((t) => (
          <div key={t.id} data-wos-endgame-card style={{ width: 340, background: BG, borderTop: `5px solid ${t.color || RED}`, boxShadow: SHADOW }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '12px 16px 10px' }}>
              <TeamLogo logo={t.logo} name={t.teamName} size={60} />
              <div style={{ minWidth: 0 }}>
                <div className="wos-display" style={{ fontSize: 32, lineHeight: 1.15, paddingTop: 2, color: '#fff', ...ellipsis }}>{up(t.teamName)}</div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 4 }}>
                  <AliveBars {...barsOf(t)} height={18} width={22} gap={4} />
                  <span style={{ ...LABEL, fontSize: 14, whiteSpace: 'nowrap' }}>{barsOf(t).aliveCount} {tx('OYUNCU')}</span>
                </div>
              </div>
            </div>
            <div style={{ display: 'flex', padding: '8px 8px 10px', background: 'rgba(255,255,255,0.05)' }}>
              <Stat value={t.kills ?? 0} label={tx('ELEME UZUN')} />
              <Stat value={t.totalPoints ?? 0} label={tx('PUAN')} color="#F6C400" />
              {prob[t.id] != null && <Stat value={`%${prob[t.id]}`} label={tx('KAZANMA TAHMİNİ')} />}
            </div>
          </div>
        ))}
      </div>
      {Object.keys(prob).length > 0 && (
        <div style={{ fontSize: 13, color: '#fff', background: 'rgba(0,0,0,0.7)', padding: '3px 10px' }}>{tx('KAZANMA OLASILIĞI')} · {tx('TAHMİNDİR')} ({WIN_PROB_FORMULA})</div>
      )}
    </div>
  )
}

function WinnerCard({ team }) {
  return (
    <div data-wos-endgame-winner style={{ position: 'absolute', left: 0, right: 0, top: 48, display: 'flex', justifyContent: 'center' }}>
      <div style={{ display: 'flex', alignItems: 'stretch', height: 180, background: BG, boxShadow: SHADOW }}>
        <div style={{ width: 200, display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#16161B' }}><TeamLogo logo={team.logo} name={team.teamName} size={136} /></div>
        <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', padding: '0 44px', minWidth: 460, maxWidth: 820, background: `linear-gradient(90deg, var(--wos-brand-dark, var(--brand-dark)), ${RED})` }}>
          <div className="wos-display" style={{ fontSize: 34, lineHeight: 1, color: '#FFDADA' }}>{tx('MAÇIN KAZANANI')}</div>
          <div className="wos-display" style={{ fontSize: 84, lineHeight: 1.12, paddingTop: 6, color: '#fff', ...ellipsis }}>{up(team.teamName)}</div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', width: 300 }}>
          <Stat value={team.kills ?? 0} label={tx('ELEME UZUN')} size={72} />
          <Stat value={team.totalPoints ?? 0} label={tx('PUAN')} color="#F6C400" size={72} />
        </div>
      </div>
    </div>
  )
}

// Olay kartları hariç içerik — canlı maç ekranındaki "Son çember" katmanı da bunu çizer.
export function EndgameContent({ data, teams, players }) {
  const flash = useChangeFlashes(teams)
  const { winner, alive } = endgameView(teams)
  // Tablo, canlı maç ekranındaki puan tablosuyla aynı tarafta durur (panel ayarı).
  const side = data.leaderboard?.applyLive !== false && data.leaderboard?.side === 'left' ? 'left' : 'right'
  const cards = alive.length >= 2 && alive.length <= 4
  const prob = cards && data.theme?.showWinProbability
    ? Object.fromEntries(estimateWinProbability(alive, players).map((r) => [r.team.id, r.pct])) : {}

  return (
    <>
      {winner ? <WinnerCard team={winner} /> : <Header data={data} sum={aliveSummary(alive)} />}
      {cards && <FinalCards alive={alive} prob={prob} />}
      {alive.length > 4 && <SurvivorTable alive={alive} side={side} flash={flash} />}
    </>
  )
}

export default function EndgameScene({ data, killfeed, animTest }) {
  const sim = useAnimTest(data, killfeed || [], animTest || null)
  if (!data) return <BroadcastCanvas><NoData /></BroadcastCanvas>
  const { winner, alive } = endgameView(sim.teams)
  const cards = alive.length >= 2 && alive.length <= 4

  return (
    <BroadcastCanvas>
      <EndgameContent data={data} teams={sim.teams} players={sim.players} />
      {/* Elenme anındaki kart; kartlar varken onların altında açılır. */}
      {!winner && (
        <div className="wos-no-enter" style={{ position: 'absolute', left: 0, right: 0, top: cards ? 190 : 0, pointerEvents: 'none' }}>
          <LiveEventPopups teams={sim.teams} players={sim.players} killfeed={sim.killfeed} testLabel={animTest ? 'ANİMASYON TESTİ' : null} />
        </div>
      )}
    </BroadcastCanvas>
  )
}
