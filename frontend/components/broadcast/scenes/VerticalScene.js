import BroadcastCanvas from '../BroadcastCanvas'
import TeamLogo from '../TeamLogo'
import KillFeed from '../KillFeed'
import NoData from '../NoData'
import { tx } from '../i18n'
import { BrandMark, MatchChip, teamShort } from '../kit'
import { RecallNotice, PredictionStrip, SmashBanner, WinProbabilityCards, aliveOf } from '../LiveExtras'

// 2026-12-15 (b5, kullanıcı seçimi) — dikey 9:16 yayın (TikTok / YouTube Shorts / Reels).
// 1080×1920 tuval. Üst bant: logo + turnuva + maç etiketi. Orta (y 300–1240) ŞEFFAF:
// OBS'te oyun görüntüsü buraya kırpılarak konur. Alt bölüm: ilk 10 sıralama (iki sütun),
// kill akışı, geri çağırma, izleyici tahmini. OBS dikey tuval: Ayarlar → Video → 1080×1920.
const GAME_TOP = 300
const GAME_BOTTOM = 1240

export default function VerticalScene({ data, killfeed }) {
  if (!data) return <BroadcastCanvas vertical><NoData /></BroadcastCanvas>
  const teams = [...(data.teams || [])].sort((a, b) => (a.rank || 999) - (b.rank || 999) || b.totalPoints - a.totalPoints).slice(0, 10)
  const players = data.players || []

  return (
    <BroadcastCanvas vertical>
      <div data-wos-vertical-top style={{ position: 'absolute', left: 0, right: 0, top: 0, height: GAME_TOP, background: 'linear-gradient(180deg, #0A0A0A 70%, rgba(10,10,10,0))', padding: '40px 50px', display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 20 }}>
          <BrandMark data={data} height={90} />
          <div className="wos-display" style={{ fontSize: 44, color: '#fff', lineHeight: 1 }}>{(data.tournamentName || '').toUpperCase()}</div>
        </div>
        <MatchChip data={data} size={34} />
      </div>

      <div style={{ position: 'absolute', left: 0, right: 0, top: GAME_TOP + 20, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
        <RecallNotice data={data} />
      </div>
      <div style={{ position: 'absolute', left: 30, top: GAME_TOP + 120, transform: 'scale(1.3)', transformOrigin: 'top left' }}>
        <KillFeed items={killfeed || []} teams={data.teams || []} players={players} />
      </div>
      <div style={{ position: 'absolute', left: 0, right: 0, top: GAME_BOTTOM - 140, display: 'flex', justifyContent: 'center', transform: 'scale(1.05)' }}>
        <WinProbabilityCards data={data} teams={data.teams || []} players={players} />
      </div>

      <div data-wos-vertical-board style={{ position: 'absolute', left: 0, right: 0, top: GAME_BOTTOM, bottom: 0, background: 'linear-gradient(0deg, #0A0A0A 85%, rgba(10,10,10,0))', padding: '40px 40px 30px', display: 'flex', flexDirection: 'column', gap: 14 }}>
        {data.smashPoint?.enabled && <SmashBanner data={data} width={1000} />}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          {teams.map((t, i) => {
            const alive = aliveOf(t, players)
            return (
              <div key={t.id} style={{ display: 'grid', gridTemplateColumns: '44px 46px 1fr 70px 60px', alignItems: 'center', gap: 8, background: t.isEliminated ? 'rgba(255,255,255,0.06)' : 'rgba(255,255,255,0.92)', opacity: t.isEliminated ? 0.55 : 1, padding: '6px 10px', borderLeft: `6px solid ${t.color || 'var(--wos-brand, var(--brand))'}` }}>
                <span className="wos-display" style={{ fontSize: 30, color: t.isEliminated ? '#bbb' : '#0A0A0A' }}>{t.rank || i + 1}</span>
                <TeamLogo logo={t.logo} name={t.teamName} size={42} />
                <span className="wos-display" style={{ fontSize: 30, color: t.isEliminated ? '#ddd' : '#0A0A0A', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{teamShort(t)}</span>
                <span style={{ display: 'flex', gap: 3 }}>{[0, 1, 2, 3].map((k) => <span key={k} style={{ width: 11, height: 24, background: k < alive ? 'var(--wos-brand, var(--brand))' : 'rgba(0,0,0,0.15)' }} />)}</span>
                <span className="wos-display" style={{ fontSize: 34, color: 'var(--wos-gold, var(--wos-brand, var(--brand)))', textAlign: 'right' }}>{t.totalPoints}</span>
              </div>
            )
          })}
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', color: '#999', fontSize: 18 }}>
          <span>{tx('TAKIM')} · {tx('AYAKTA')} · {tx('PUAN')}</span>
        </div>
        <div style={{ flex: 1 }} />
        <div style={{ display: 'flex', justifyContent: 'center', transform: 'scale(1.2)' }}><PredictionStrip data={data} max={4} /></div>
      </div>
    </BroadcastCanvas>
  )
}
