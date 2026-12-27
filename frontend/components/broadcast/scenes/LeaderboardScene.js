import { useRouter } from 'next/router'
import BroadcastCanvas from '../BroadcastCanvas'
import LeaderboardPanel, { lbConfig, arrangeTeams, sortTeams, useChangeFlashes, useFlip, teamLabel, aliveSummary, RankBox, useLbDraft } from '../LeaderboardPanel'
import TeamLogo from '../TeamLogo'
import CountryFlag from '../CountryFlag'
import AliveBars from '../AliveBars'
import NoData from '../NoData'
import { SceneHeader, sponsorFor, usePager } from '../kit'
import { SponsorPlate } from '../Sponsor'
import { tx } from '../i18n'

// "Puan tablosu" sahnesi — 2026-12-16 premium yenileme (kullanıcı: "puan tablosu yerini
// daha profesyonel, daha kaliteli, daha premium yap; düzenlenebilir olsun").
// Ayarlar panelden (Görünüm → Puan tablosu, `data.leaderboard`):
//   layout "full" → tam ekran, iki sütun × 8 takım (16'dan fazlaysa sayfalar döner)
//   layout "side" → oyun görüntüsünün üstünde yan panel (kenar/üstten uzaklık/boyut)
// Link `?layout=full|side` ile tek seferlik geçersiz kılınabilir.
// Yedek: LeaderboardScene.js.bak-20261216-puantablo
const PER_COL = 8

export default function LeaderboardScene({ data }) {
  const router = useRouter()
  const q = router?.query || {}
  const base = lbConfig(useLbDraft(data?.leaderboard))
  const cfg = { ...base, layout: q.layout === 'side' || q.layout === 'full' ? q.layout : base.layout }

  if (!data) return <BroadcastCanvas><NoData /></BroadcastCanvas>
  if (cfg.layout === 'side') {
    const scale = cfg.size / 100
    return (
      <BroadcastCanvas>
        <div data-wos-lb-side={cfg.side} style={{ position: 'absolute', top: cfg.top, [cfg.side]: 24, transform: `scale(${scale})`, transformOrigin: `top ${cfg.side}` }}>
          <LeaderboardPanel teams={data.teams || []} selectedTeamId={data.liveState?.selectedTeamId} width={330} smashPoint={data.smashPoint} config={cfg} data={data} />
        </div>
      </BroadcastCanvas>
    )
  }
  return <FullLeaderboard data={data} cfg={cfg} fixedPage={q.page != null ? Math.max(0, parseInt(q.page, 10) - 1) : null} />
}

// Canlı maç ekranındaki "tam ekran" katmanı: düzen ayarı ne olursa olsun tam ekran.
export const LeaderboardFull = ({ data }) => <FullLeaderboard data={data} cfg={lbConfig(useLbDraft(data?.leaderboard))} fixedPage={null} />

function FullLeaderboard({ data, cfg, fixedPage }) {
  const teams = data.teams || []
  const flash = useChangeFlashes(sortTeams(teams))
  const rowRefs = useFlip()
  const all = arrangeTeams(teams, cfg)
  const pager = usePager(all.length, PER_COL * 2, 12, fixedPage)
  const shown = all.slice(pager.from, pager.to)
  const columns = shown.length > PER_COL ? [shown.slice(0, PER_COL), shown.slice(PER_COL)] : [shown]
  const sum = aliveSummary(teams)
  const sponsor = cfg.showSponsor ? sponsorFor(data, 'leaderboard') : null
  const hasSponsor = sponsor && (sponsor.placementsJson || []).includes('leaderboard')
  const selectedId = data.liveState?.selectedTeamId
  const colW = columns.length > 1 ? 800 : 1100
  const grid = ['64px', ...(cfg.cols.flag ? ['34px'] : []), '1fr', ...(cfg.cols.alive ? ['78px'] : []), ...(cfg.cols.place ? ['70px'] : []), ...(cfg.cols.kills ? ['70px'] : []), '96px'].join(' ')
  const head = { fontSize: 17, fontFamily: 'var(--wos-font-heading)', fontWeight: 700, letterSpacing: '0.08em', color: 'rgba(255,255,255,0.55)', textAlign: 'center' }
  const [white, red] = cfg.title ? [cfg.title, ''] : ['CANLI', 'SIRALAMA']

  return (
    <BroadcastCanvas fullScene>
      <div className="wos-stage-bg" />
      <SceneHeader data={data} white={white} red={red} titleSize={104} showLiveStats={false} />

      {/* Tablo */}
      <div data-wos-leaderboard data-wos-lb-variant="full" style={{ position: 'absolute', top: 262, left: 0, right: 0, display: 'flex', justifyContent: 'center', gap: 40 }}>
        {columns.map((col, ci) => (
          <div key={ci} style={{ width: colW, background: 'rgba(8,8,12,0.82)', borderTop: '4px solid var(--wos-brand, var(--brand))', boxShadow: '0 24px 60px rgba(0,0,0,0.55)' }}>
            <div style={{ display: 'grid', gridTemplateColumns: grid, gap: 14, alignItems: 'center', height: 44, paddingRight: 16, background: 'linear-gradient(90deg, color-mix(in srgb, var(--wos-brand, var(--brand)) 28%, transparent), color-mix(in srgb, var(--wos-brand, var(--brand)) 0%, transparent) 75%)' }}>
              <span style={head}>#</span>
              {cfg.cols.flag && <span />}
              <span style={{ ...head, textAlign: 'left' }}>{tx('TAKIM')}</span>
              {cfg.cols.alive && <span style={head}>{tx('AYAKTA')}</span>}
              {cfg.cols.place && <span style={head}>{tx('SIRA')}</span>}
              {cfg.cols.kills && <span style={head}>{tx('ELEME')}</span>}
              <span style={{ ...head, color: '#fff' }}>{tx('PUAN')}</span>
            </div>
            {col.map((t, i) => {
              const f = flash[t.id] || {}
              const isElim = t.isEliminated
              const top = t._rank <= cfg.highlightTop
              const sel = t.id === selectedId
              const live = t.liveState || {}
              const cls = ['wos-lb-row', sel ? 'wos-lb-selected' : '', f.elim ? 'wos-row-elim' : '', f.up ? 'wos-rank-up' : '', f.down ? 'wos-rank-down' : ''].filter(Boolean).join(' ')
              return (
                <div
                  key={t.id}
                  ref={(el) => { rowRefs.current[t.id] = el }}
                  className={cls}
                  data-wos-lb-team={t.id}
                  data-eliminated={isElim ? '1' : '0'}
                  style={{
                    display: 'grid', gridTemplateColumns: grid, gap: 14, alignItems: 'center', height: 76, paddingRight: 16,
                    background: sel ? 'linear-gradient(90deg, color-mix(in srgb, var(--wos-brand, var(--brand)) 50%, transparent), color-mix(in srgb, var(--wos-brand, var(--brand)) 14%, transparent))'
                      : top ? 'linear-gradient(90deg, rgba(255,255,255,0.09), rgba(255,255,255,0.02))'
                        : i % 2 ? 'rgba(255,255,255,0.035)' : 'transparent',
                    borderBottom: '1px solid rgba(255,255,255,0.06)',
                    opacity: isElim && !f.elim ? 0.45 : 1,
                    ...(t.color ? { boxShadow: `inset 5px 0 0 ${t.color}` } : {}),
                    transition: 'opacity 0.6s ease',
                  }}
                >
                  <RankBox rank={t._rank} top={top} size={64} fontSize={40} />
                  {cfg.cols.flag && <CountryFlag countryCode={t.countryCode} size={26} />}
                  <span style={{ display: 'flex', alignItems: 'center', gap: 16, minWidth: 0 }}>
                    {cfg.cols.logo && <span style={{ flexShrink: 0, filter: isElim ? 'grayscale(1)' : 'none' }}><TeamLogo logo={t.logo} name={t.teamName} size={52} /></span>}
                    <span style={{ minWidth: 0, display: 'flex', flexDirection: 'column' }}>
                      <span className="wos-display" data-wos-lb-name style={{ fontSize: 34, lineHeight: 1.05, paddingTop: 4, color: '#fff', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', textDecoration: isElim ? 'line-through' : 'none', textDecorationColor: 'rgba(255,255,255,0.45)', textDecorationThickness: 3 }}>{teamLabel(t, cfg)}</span>
                      {isElim && <span className="wos-heading" style={{ fontSize: 13, fontWeight: 700, color: 'var(--wos-brand-light, var(--brand-light))', letterSpacing: '0.1em' }}>{tx('ELENDİ')}</span>}
                    </span>
                  </span>
                  {cfg.cols.alive && (
                    <span style={{ display: 'flex', justifyContent: 'center' }}>
                      <AliveBars aliveCount={isElim ? 0 : (t.aliveCount ?? live.aliveCount)} knockedCount={live.knockedCount ?? 0} eliminatedCount={live.eliminatedCount ?? 0} height={32} width={11} gap={4} />
                    </span>
                  )}
                  {cfg.cols.place && <span className="wos-display" style={{ fontSize: 30, color: 'rgba(255,255,255,0.8)', textAlign: 'center' }}>{t.placement ? `#${t.placement}` : '–'}</span>}
                  {cfg.cols.kills && <span className="wos-display" data-wos-lb-kills style={{ fontSize: 34, color: 'rgba(255,255,255,0.9)', textAlign: 'center' }}>{t.kills ?? 0}</span>}
                  <span className="wos-display" data-wos-lb-pts style={{ fontSize: 46, lineHeight: 1, paddingTop: 4, textAlign: 'center', color: top ? '#fff' : 'var(--wos-brand-light, var(--brand-light))' }}>
                    <span key={f.pts ? `b${f.at}` : 'n'} className={f.pts ? 'wos-pts-bump' : ''}>{t.totalPoints ?? 0}</span>
                  </span>
                </div>
              )
            })}
          </div>
        ))}
      </div>

      {/* Alt bant: ayakta sayısı, sayfa, sponsor */}
      <div style={{ position: 'absolute', left: 60, right: 60, bottom: 40, height: 64, display: 'flex', alignItems: 'center', gap: 28, padding: '0 0 0 28px', background: 'rgba(8,8,12,0.85)', borderLeft: '6px solid var(--wos-brand, var(--brand))' }}>
        <span className="wos-display" data-wos-lb-alive style={{ fontSize: 32, color: '#fff', whiteSpace: 'nowrap' }}>
          <span style={{ color: 'var(--wos-gold, var(--wos-brand, var(--brand)))' }}>{sum.tAlive}</span>/{sum.total} <span style={{ fontSize: 24, color: 'rgba(255,255,255,0.7)' }}>{tx('TAKIM AYAKTA')}</span>
        </span>
        <span style={{ width: 2, height: 30, background: 'rgba(255,255,255,0.2)' }} />
        <span className="wos-display" style={{ fontSize: 32, color: '#fff', whiteSpace: 'nowrap' }}>
          <span style={{ color: 'var(--wos-gold, var(--wos-brand, var(--brand)))' }}>{sum.pAlive}</span> <span style={{ fontSize: 24, color: 'rgba(255,255,255,0.7)' }}>{tx('OYUNCU AYAKTA')}</span>
        </span>
        {pager.pages > 1 && <span className="wos-display" style={{ fontSize: 24, color: 'rgba(255,255,255,0.6)' }}>{pager.page + 1} / {pager.pages}</span>}
        {hasSponsor && (
          <span data-wos-lb-sponsor style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 16 }}>
            <span className="wos-display" style={{ fontSize: 24, color: 'rgba(255,255,255,0.7)' }}>{tx('SPONSORU')}</span>
            <SponsorPlate s={sponsor} w={230} h={64} />
          </span>
        )}
      </div>
    </BroadcastCanvas>
  )
}
