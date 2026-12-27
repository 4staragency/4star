import { useEffect, useState } from 'react'
import BroadcastCanvas from '../BroadcastCanvas'
import TeamLogo from '../TeamLogo'
import NoData from '../NoData'
import broadcastApi from '../../../lib/broadcastApi'
import { SceneHeader, PlayerPhoto, imgUrl } from '../kit'
import { tx } from '../i18n'

// 2026-12-22 — yeni ekranlar:
//   gun-ozeti      B5  Günün özeti: günün maçlarından toplanan puan sıralaması, maç maç kazananlar, günün en çok kill alan takımı.
//   karsilastir    B1  İki takım yan yana: toplam puan, kill, galibiyet, ortalama/en iyi sıra, maç maç puan.
//                      Takımlar: ?a=&b= (takım kimliği) → yoksa panelde seçili takım + sıralamada hemen önündeki/arkasındaki.
//   asamalar       B4  Aşama ve grup tablosu (battle royale'de eleme ağacı yerine): her grubun sıralaması, ?gecer=N ile geçiş çizgisi.
//   eleme-grafigi  B7  Maç boyunca ayakta kalan takım sayısı (basamak grafiği) + takımların eleme anları.
//   PlayerCard     B2  Canlı maç katmanı "playercard": panelde seçili oyuncunun bu maçtaki istatistikleri.
// Hiçbiri veri uydurmaz: veri yoksa "henüz yok" yazar.
const RED = 'var(--wos-brand, var(--brand))'
const RED_DARK = 'var(--wos-brand-dark, var(--brand-dark))'

function useApi(path, deps, every = 20000) {
  const [d, setD] = useState(null)
  useEffect(() => {
    if (!path) return undefined
    let off = false
    const load = () => broadcastApi.get(path).then((x) => { if (!off) setD(x.data) }).catch(() => {})
    load()
    const t = setInterval(load, every)
    return () => { off = true; clearInterval(t) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  return d
}
const useRankingDetailed = (tid, token) => useApi(tid && token ? `/broadcast/tournaments/${tid}/ranking?token=${token}` : null, [tid, token])
const qp = (k) => (typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get(k))

const Bg = () => <div className="wos-stage-bg--dark" />

// ─────────────────────────────── GÜNÜN ÖZETİ ───────────────────────────────
export function DaySummaryScene({ data, tournamentId, token }) {
  const rank = useRankingDetailed(tournamentId, token)
  if (!data) return <BroadcastCanvas fullScene><NoData /></BroadcastCanvas>
  const daySlots = Array.isArray(data.daySchedule) ? data.daySchedule : (data.daySchedule?.slots || [])
  const dayNos = daySlots.filter((s) => s.id && !s.placeholder).map((s) => s.matchNo)
  const rows = (rank?.ranking || []).map((r) => {
    const det = dayNos.map((n) => r.matchDetail?.[n]).filter(Boolean)
    return { ...r, dayPoints: det.reduce((a, x) => a + (x.totalPoints || 0), 0), dayKills: det.reduce((a, x) => a + (x.kills || 0), 0), dayWins: det.filter((x) => x.placement === 1).length, dayPlayed: det.length }
  }).filter((r) => r.dayPlayed > 0).sort((a, b) => b.dayPoints - a.dayPoints || b.dayWins - a.dayWins || b.dayKills - a.dayKills)
  const winners = dayNos.map((n) => ({ n, t: (rank?.ranking || []).find((r) => r.matchDetail?.[n]?.placement === 1) })).filter((x) => x.t)
  const killKing = [...rows].sort((a, b) => b.dayKills - a.dayKills)[0]
  const top = rows.slice(0, 10)
  return (
    <BroadcastCanvas fullScene>
      <Bg />
      <SceneHeader data={data} white={data.dayLabel ? data.dayLabel.toLocaleUpperCase('tr') : tx('GÜNÜN')} red={tx('ÖZETİ')} showLiveStats={false} />
      <div style={{ position: 'absolute', left: 100, top: 250, width: 1060 }}>
        <div className="wos-thead wos-display" style={{ height: 50, display: 'grid', gridTemplateColumns: '80px 64px 1fr 110px 110px 130px', alignItems: 'center', padding: '0 16px', gap: 10, fontSize: 24 }}>
          <span>#</span><span /><span>{tx('TAKIM')}</span><span style={{ textAlign: 'center' }}>WWCD</span><span style={{ textAlign: 'center' }}>{tx('KILL')}</span><span style={{ textAlign: 'right' }}>{tx('PUAN')}</span>
        </div>
        {top.length ? top.map((t, i) => (
          <div key={t.teamId} className="wos-trow" style={{ height: 64, display: 'grid', gridTemplateColumns: '80px 64px 1fr 110px 110px 130px', alignItems: 'center', padding: '0 16px', gap: 10, background: i === 0 ? `linear-gradient(90deg, ${RED}, ${RED_DARK})` : undefined, '--wos-d': `${0.05 * i}s` }}>
            <span className="wos-display" style={{ fontSize: 38, color: '#fff' }}>{i + 1}</span>
            <TeamLogo logo={t.logo} name={t.teamName} size={46} />
            <span className="wos-display" style={{ fontSize: 36, color: '#fff', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{t.teamName}</span>
            <span className="wos-display" style={{ fontSize: 34, color: '#fff', textAlign: 'center' }}>{t.dayWins}</span>
            <span className="wos-display" style={{ fontSize: 34, color: '#fff', textAlign: 'center' }}>{t.dayKills}</span>
            <span className="wos-display" style={{ fontSize: 40, color: '#fff', textAlign: 'right' }}>{t.dayPoints}</span>
          </div>
        )) : <div style={{ padding: 24, color: '#bbb', fontSize: 26 }}>{tx('Bugün henüz kesinleşmiş maç yok')}</div>}
      </div>
      <div style={{ position: 'absolute', left: 1220, right: 100, top: 250, display: 'grid', gap: 14 }}>
        <div className="wos-display" style={{ background: RED, color: '#fff', fontSize: 28, padding: '8px 16px', justifySelf: 'start' }}>{tx('MAÇ KAZANANLARI')}</div>
        {winners.length ? winners.map(({ n, t }) => (
          <div key={n} style={{ display: 'grid', gridTemplateColumns: '120px 54px 1fr', alignItems: 'center', gap: 12, background: 'rgba(255,255,255,0.07)', borderLeft: `4px solid ${RED}`, padding: '8px 14px' }}>
            <span className="wos-display" style={{ fontSize: 30, color: '#fff' }}>{tx('MAÇ')} {n}</span>
            <TeamLogo logo={t.logo} name={t.teamName} size={44} />
            <span className="wos-display" style={{ fontSize: 30, color: '#fff', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{t.teamName}</span>
          </div>
        )) : <div style={{ color: '#bbb', fontSize: 22 }}>—</div>}
        {killKing && killKing.dayKills > 0 && (
          <div style={{ marginTop: 18, padding: '18px 20px', background: 'rgba(0,0,0,0.55)', border: `2px solid ${RED}` }}>
            <div className="wos-display" style={{ fontSize: 24, color: RED }}>{tx('GÜNÜN EN ÇOK KILL ALAN TAKIMI')}</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginTop: 8 }}>
              <TeamLogo logo={killKing.logo} name={killKing.teamName} size={72} />
              <span className="wos-display" style={{ fontSize: 44, color: '#fff', flex: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{killKing.teamName}</span>
              <span className="wos-display" style={{ fontSize: 64, color: '#fff' }}>{killKing.dayKills}</span>
            </div>
          </div>
        )}
      </div>
    </BroadcastCanvas>
  )
}

// ─────────────────────────────── TAKIM KARŞILAŞTIRMA ───────────────────────────────
function pickPair(ranking, data) {
  const a = qp('a'), b = qp('b')
  const find = (id) => ranking.find((r) => r.teamId === id)
  if (a && b && find(a) && find(b)) return [find(a), find(b)]
  const selTeam = (data.teams || []).find((t) => t.id === data.liveState?.selectedTeamId)
  const A = (selTeam && find(selTeam.teamId)) || ranking[0]
  if (!A) return []
  const i = ranking.indexOf(A)
  const B = ranking[i === 0 ? 1 : i - 1]
  return B ? [A, B] : []
}
export function CompareScene({ data, tournamentId, token }) {
  const rank = useRankingDetailed(tournamentId, token)
  if (!data) return <BroadcastCanvas fullScene><NoData /></BroadcastCanvas>
  const ranking = rank?.ranking || []
  const pair = pickPair(ranking, data)
  const nos = rank?.matchNos || []
  const stats = [
    ['SIRA', (t) => `#${t.rank}`, (t) => -t.rank],
    ['TOPLAM PUAN', (t) => t.totalPoints, (t) => t.totalPoints],
    ['SIRALAMA PUANI', (t) => t.placementPoints, (t) => t.placementPoints],
    ['KILL', (t) => t.kills, (t) => t.kills],
    ['WWCD', (t) => t.wins, (t) => t.wins],
    ['ORT. SIRA', (t) => (t.avgPlacement ? t.avgPlacement.toFixed(1) : '—'), (t) => -(t.avgPlacement || 99)],
    ['EN İYİ SIRA', (t) => (t.bestPlacement ? `#${t.bestPlacement}` : '—'), (t) => -(t.bestPlacement || 99)],
  ]
  const maxPts = Math.max(1, ...pair.flatMap((t) => nos.map((n) => t.matchDetail?.[n]?.totalPoints || 0)))
  return (
    <BroadcastCanvas fullScene>
      <Bg />
      <SceneHeader data={data} white={tx('TAKIM')} red={tx('KARŞILAŞTIRMA')} showLiveStats={false} />
      {pair.length < 2 ? <div style={{ position: 'absolute', top: 480, left: 0, right: 0, textAlign: 'center', color: '#bbb', fontSize: 32 }}>{tx('Karşılaştırmak için en az iki takımın kesinleşmiş maçı olmalı')}</div> : (
        <>
          {pair.map((t, side) => (
            <div key={t.teamId} style={{ position: 'absolute', top: 250, [side ? 'right' : 'left']: 100, width: 520, textAlign: 'center' }}>
              <div style={{ display: 'flex', justifyContent: 'center' }}><TeamLogo logo={t.logo} name={t.teamName} size={200} /></div>
              <div className="wos-display" style={{ fontSize: 64, color: '#fff', marginTop: 12, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{t.teamName}</div>
              {t.tag && <div className="wos-display" style={{ fontSize: 30, color: RED }}>{t.tag}</div>}
            </div>
          ))}
          <div style={{ position: 'absolute', top: 250, left: 660, right: 660, display: 'grid', gap: 8 }}>
            {stats.map(([label, show, val]) => {
              const va = val(pair[0]), vb = val(pair[1])
              return (
                <div key={label} style={{ display: 'grid', gridTemplateColumns: '1fr 200px 1fr', alignItems: 'center', height: 58, background: 'rgba(255,255,255,0.06)' }}>
                  <span className="wos-display" style={{ fontSize: 40, textAlign: 'center', color: va > vb ? '#fff' : '#9a9a9a', background: va > vb ? RED : 'transparent', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{show(pair[0])}</span>
                  <span className="wos-display" style={{ fontSize: 22, textAlign: 'center', color: '#ddd' }}>{tx(label)}</span>
                  <span className="wos-display" style={{ fontSize: 40, textAlign: 'center', color: vb > va ? '#fff' : '#9a9a9a', background: vb > va ? RED : 'transparent', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{show(pair[1])}</span>
                </div>
              )
            })}
          </div>
          {nos.length > 0 && (
            <div style={{ position: 'absolute', left: 100, right: 100, bottom: 70, height: 200, display: 'flex', alignItems: 'flex-end', justifyContent: 'center', gap: 14 }}>
              {nos.map((n) => (
                <div key={n} style={{ flex: '0 1 130px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
                  <div style={{ display: 'flex', alignItems: 'flex-end', gap: 4, height: 150 }}>
                    {pair.map((t, i) => {
                      const v = t.matchDetail?.[n]?.totalPoints || 0
                      return <div key={t.teamId} title={`${v}`} style={{ width: 26, height: `${Math.max(3, (v / maxPts) * 150)}px`, background: i === 0 ? RED : '#fff', position: 'relative' }}><span style={{ position: 'absolute', top: -22, left: '50%', transform: 'translateX(-50%)', fontSize: 15, color: '#ddd' }}>{v}</span></div>
                    })}
                  </div>
                  <span className="wos-display" style={{ fontSize: 20, color: '#bbb' }}>{tx('MAÇ')} {n}</span>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </BroadcastCanvas>
  )
}

// ─────────────────────────────── AŞAMALAR / GRUPLAR ───────────────────────────────
export function StagesScene({ data, tournamentId, token }) {
  const r = useApi(tournamentId && token ? `/broadcast/tournaments/${tournamentId}/stages-view?token=${token}` : null, [tournamentId, token], 30000)
  if (!data) return <BroadcastCanvas fullScene><NoData /></BroadcastCanvas>
  const stages = r?.stages || []
  const want = qp('asama')
  const st = stages.find((s) => (s.stageName || '') === (want ?? data.stageName ?? '')) || stages[stages.length - 1]
  const cut = Math.max(0, Number(qp('gecer')) || 0)
  const groups = (st?.groups || []).slice(0, 4)
  const per = groups.length > 2 ? 8 : 12
  return (
    <BroadcastCanvas fullScene>
      <Bg />
      <SceneHeader data={data} white={(st?.stageName || tx('AŞAMA')).toLocaleUpperCase('tr')} red={groups.length > 1 ? tx('GRUPLAR') : tx('SIRALAMA')} showLiveStats={false} />
      {!groups.length ? <div style={{ position: 'absolute', top: 480, left: 0, right: 0, textAlign: 'center', color: '#bbb', fontSize: 32 }}>{tx('Henüz maç yok')}</div> : (
        <div style={{ position: 'absolute', left: 80, right: 80, top: 240, display: 'grid', gridTemplateColumns: `repeat(${Math.min(groups.length, 2)}, 1fr)`, gap: 30 }}>
          {groups.map((g) => (
            <div key={g.groupId || 'tek'}>
              <div className="wos-thead wos-display" style={{ height: 46, display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 16px', fontSize: 26 }}>
                <span>{g.groupId ? `${tx('GRUP')} ${g.groupId}`.toLocaleUpperCase('tr') : tx('SIRALAMA')}</span>
                <span style={{ fontSize: 20, opacity: 0.85 }}>{g.finalized}/{g.matches.length} {tx('MAÇ')}</span>
              </div>
              {!g.finalized && <div style={{ padding: 18, color: '#bbb', fontSize: 24, background: 'rgba(255,255,255,0.04)' }}>{tx('Bu grupta henüz kesinleşmiş maç yok')}</div>}
              {!!g.finalized && g.ranking.slice(0, per).map((t, i) => (
                <div key={t.teamId} className="wos-trow" style={{ height: groups.length > 2 ? 40 : 52, display: 'grid', gridTemplateColumns: '56px 50px 1fr 90px 110px', alignItems: 'center', gap: 10, padding: '0 16px', borderBottom: cut && i + 1 === cut ? `3px solid ${RED}` : undefined, opacity: cut && i + 1 > cut ? 0.55 : 1 }}>
                  <span className="wos-display" style={{ fontSize: 28, color: '#fff' }}>{t.rank}</span>
                  <TeamLogo logo={t.logo} name={t.teamName} size={groups.length > 2 ? 30 : 38} />
                  <span className="wos-display" style={{ fontSize: groups.length > 2 ? 26 : 30, color: '#fff', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{t.teamName}</span>
                  <span className="wos-display" style={{ fontSize: 24, color: '#ccc', textAlign: 'center' }}>{t.kills} K</span>
                  <span className="wos-display" style={{ fontSize: 30, color: '#fff', textAlign: 'right' }}>{t.totalPoints}</span>
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
      {cut > 0 && groups.length > 0 && <div className="wos-display" style={{ position: 'absolute', bottom: 50, left: 0, right: 0, textAlign: 'center', fontSize: 26, color: '#ddd' }}>{tx('Kırmızı çizginin üstündekiler üst tura geçer')} · {tx('İLK')} {cut}</div>}
    </BroadcastCanvas>
  )
}

// ─────────────────────────────── LİG SIRALAMASI (F1) ───────────────────────────────
// Turnuvanın bağlı olduğu ligdeki tüm turnuvaların toplamı. ?kip=sira → sıra puanı (1. 100 … 8. 5). 16'dan fazla takımda iki sütun.
export function LeagueScene({ data, tournamentId, token }) {
  const kip = qp('kip') === 'sira' ? 'rank' : 'points'
  const r = useApi(tournamentId && token ? `/broadcast/tournaments/${tournamentId}/league-view?token=${token}&mode=${kip}` : null, [tournamentId, token, kip], 30000)
  if (!data) return <BroadcastCanvas fullScene><NoData /></BroadcastCanvas>
  const tb = r?.table
  const rows = (tb?.ranking || []).slice(0, 24)
  const cols = rows.length > 12 ? 2 : 1
  const half = Math.ceil(rows.length / cols)
  const tours = tb?.tournaments || []
  return (
    <BroadcastCanvas fullScene>
      <Bg />
      <SceneHeader data={data} white={(tb?.circuit?.name || tx('LİG')).toLocaleUpperCase('tr')} red={tx('SIRALAMA')} showLiveStats={false} />
      {!tb ? <div style={{ position: 'absolute', top: 480, left: 0, right: 0, textAlign: 'center', color: '#bbb', fontSize: 32 }}>{tx('Bu turnuva bir lige bağlı değil')}</div>
        : !rows.length ? <div style={{ position: 'absolute', top: 480, left: 0, right: 0, textAlign: 'center', color: '#bbb', fontSize: 32 }}>{tx('Henüz kesinleşmiş maç yok')}</div> : (
          <div style={{ position: 'absolute', left: 80, right: 80, top: 240, display: 'grid', gridTemplateColumns: `repeat(${cols}, 1fr)`, gap: 30 }}>
            {Array.from({ length: cols }).map((_, c) => (
              <div key={c}>
                <div className="wos-thead wos-display" style={{ height: 46, display: 'grid', gridTemplateColumns: '56px 50px 1fr 80px 80px 110px', alignItems: 'center', gap: 10, padding: '0 16px', fontSize: 22 }}>
                  <span>#</span><span /><span>{tx('TAKIM')}</span><span style={{ textAlign: 'center' }}>{tx('TURNUVA')}</span><span style={{ textAlign: 'center' }}>{tx('KILL')}</span><span style={{ textAlign: 'right' }}>{tx('PUAN')}</span>
                </div>
                {rows.slice(c * half, (c + 1) * half).map((t) => (
                  <div key={t.rank} className="wos-trow" style={{ height: 52, display: 'grid', gridTemplateColumns: '56px 50px 1fr 80px 80px 110px', alignItems: 'center', gap: 10, padding: '0 16px' }}>
                    <span className="wos-display" style={{ fontSize: 28, color: t.rank <= 3 ? RED : '#fff' }}>{t.rank}</span>
                    <TeamLogo logo={t.logo} name={t.teamName} size={38} />
                    <span className="wos-display" style={{ fontSize: 30, color: '#fff', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{t.teamName}</span>
                    <span className="wos-display" style={{ fontSize: 24, color: '#ccc', textAlign: 'center' }}>{t.tournaments}/{tours.length}</span>
                    <span className="wos-display" style={{ fontSize: 24, color: '#ccc', textAlign: 'center' }}>{t.kills}</span>
                    <span className="wos-display" style={{ fontSize: 30, color: '#fff', textAlign: 'right' }}>{t.points}</span>
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}
      {tb && <div className="wos-display" style={{ position: 'absolute', bottom: 50, left: 0, right: 0, textAlign: 'center', fontSize: 24, color: '#ddd' }}>{tours.length} {tx('TURNUVA')} · {kip === 'rank' ? tx('SIRA PUANI') : tx('PUAN TOPLAMI')}</div>}
    </BroadcastCanvas>
  )
}

// ─────────────────────────────── ELEME GRAFİĞİ ───────────────────────────────
const mmss =(s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
export function EliminationGraphScene({ data, token }) {
  const r = useApi(data?.matchId && token ? `/broadcast/matches/${data.matchId}/timeline?token=${token}` : null, [data?.matchId, token], 8000)
  if (!data) return <BroadcastCanvas fullScene><NoData /></BroadcastCanvas>
  const tl = r?.timeline
  const W = 1500, H = 520, X0 = 210, Y0 = 300
  const total = tl?.teams.length || 0
  const dur = tl?.durationSec || 1
  const x = (s) => X0 + (s / dur) * W
  const y = (n) => Y0 + H - (total ? (n / total) * H : 0)
  let path = ''
  if (tl?.steps?.length) {
    path = `M ${x(0)} ${y(tl.steps[0].alive)}`
    for (let i = 1; i < tl.steps.length; i++) path += ` H ${x(tl.steps[i].sec)} V ${y(tl.steps[i].alive)}`
    path += ` H ${x(dur)}`
  }
  const elim = (tl?.teams || []).filter((t) => t.eliminatedSec != null).sort((a, b) => a.eliminatedSec - b.eliminatedSec)
  return (
    <BroadcastCanvas fullScene>
      <Bg />
      <SceneHeader data={data} white={tx('G:ELEME')} red={tx('GRAFİĞİ')} showLiveStats={false} />
      {!tl?.started ? <div style={{ position: 'absolute', top: 480, left: 0, right: 0, textAlign: 'center', color: '#bbb', fontSize: 32 }}>{tx('Maç henüz başlamadı')}</div> : (
        <svg width="1920" height="1080" style={{ position: 'absolute', inset: 0 }}>
          {[0, 0.25, 0.5, 0.75, 1].map((f) => (
            <g key={f}>
              <line x1={X0} x2={X0 + W} y1={Y0 + H * (1 - f)} y2={Y0 + H * (1 - f)} stroke="rgba(255,255,255,0.12)" />
              <text x={X0 - 20} y={Y0 + H * (1 - f) + 8} fill="#bbb" fontSize="24" textAnchor="end" fontFamily="var(--wos-font-display)">{Math.round(total * f)}</text>
            </g>
          ))}
          {[0, 0.25, 0.5, 0.75, 1].map((f) => <text key={f} x={X0 + W * f} y={Y0 + H + 40} fill="#bbb" fontSize="24" textAnchor="middle" fontFamily="var(--wos-font-display)">{mmss(Math.round(dur * f))}</text>)}
          <text x={X0 - 20} y={Y0 - 24} fill="#fff" fontSize="22" textAnchor="end" fontFamily="var(--wos-font-display)">{tx('AYAKTA TAKIM')}</text>
          <path d={`${path} V ${Y0 + H} H ${x(0)} Z`} fill="color-mix(in srgb, var(--wos-brand, var(--brand)) 18%, transparent)" style={{ fill: 'color-mix(in srgb, var(--wos-brand, var(--brand)) 18%, transparent)' }} />
          <path d={path} fill="none" stroke="var(--wos-brand, var(--brand))" strokeWidth="6" strokeLinejoin="round" />
          {(() => { let lastX = -999; return elim.map((t, i) => {
            const step = tl.steps.find((s) => s.teamId === t.id)
            const cx = x(t.eliminatedSec), cy = y(step ? step.alive : 0)
            const up = i % 2 === 0
            const showLabel = elim.length <= 14 && cx - lastX > 56
            if (showLabel) lastX = cx
            return (
              <g key={t.id}>
                <circle cx={cx} cy={cy} r="9" fill="#fff" stroke="var(--wos-brand, var(--brand))" strokeWidth="4" />
                {showLabel && <text x={cx} y={up ? cy - 22 : cy + 38} fill="#fff" fontSize="20" textAnchor="middle" fontFamily="var(--wos-font-display)">{t.tag || t.name.slice(0, 10)}</text>}
              </g>
            )
          }) })()}
        </svg>
      )}
      {tl?.started && (
        <div className="wos-display" style={{ position: 'absolute', left: X0, right: 1920 - X0 - W, bottom: 50, display: 'flex', justifyContent: 'space-between', fontSize: 28, color: '#ddd' }}>
          <span>{tx('MAÇ')} {tl.matchNo}{tl.mapName ? ` · ${tl.mapName.toLocaleUpperCase('tr')}` : ''}</span>
          <span>{tx('AYAKTA')}: {total - elim.length} / {total} · {tx('KILL')}: {tl.kills.length}</span>
        </div>
      )}
    </BroadcastCanvas>
  )
}

// ─────────────────────────────── OYUNCU KARTI (canlı maç katmanı) ───────────────────────────────
export function PlayerCard({ data, avoidRight = false }) {
  const live = data?.liveState || {}
  const p = (data?.players || []).find((x) => x.id === live.selectedPlayerId)
  if (!p) return null
  const team = (data.teams || []).find((t) => t.id === p.teamId)
  const photo = p.photo || null
  const status = p.aliveStatus === 'ELIMINATED' ? tx('ELENDİ') : p.aliveStatus === 'KNOCKED' ? tx('YERDE') : tx('HAYATTA')
  return (
    <div data-wos-playercard style={{ position: 'absolute', left: avoidRight ? 40 : undefined, right: avoidRight ? undefined : 40, top: 600, width: 460, display: 'flex', background: 'rgba(8,8,12,0.93)', borderTop: `4px solid ${RED}`, boxShadow: '0 10px 30px rgba(0,0,0,0.5)' }}>
      <div style={{ width: 150, display: 'flex', alignItems: 'flex-end', justifyContent: 'center', background: `linear-gradient(180deg, ${RED_DARK}, transparent)` }}>
        {photo ? <PlayerPhoto src={imgUrl(photo)} size={150} /> : <TeamLogo logo={team?.logo} name={team?.teamName} size={110} />}
      </div>
      <div style={{ flex: 1, padding: '12px 16px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <TeamLogo logo={team?.logo} name={team?.teamName} size={28} />
          <span className="wos-display" style={{ fontSize: 20, color: '#ccc', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{team?.tag || team?.teamName || ''}</span>
          <span className="wos-display" style={{ marginLeft: 'auto', fontSize: 16, padding: '2px 8px', background: p.aliveStatus === 'ELIMINATED' ? '#444' : RED, color: '#fff' }}>{status}</span>
        </div>
        <div className="wos-display" style={{ fontSize: 46, color: '#fff', lineHeight: 1.05, marginTop: 4, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{p.nickname}</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6, marginTop: 8 }}>
          {[[tx('KILL'), p.kills], [tx('HASAR'), p.damage], [tx('DÜŞÜRME'), p.knocks ?? 0], [tx('ASİST'), p.assists ?? 0]].map(([k, v]) => (
            <div key={k} style={{ textAlign: 'center', background: 'rgba(255,255,255,0.06)', padding: '4px 0' }}>
              <div className="wos-display" style={{ fontSize: 32, color: '#fff' }}>{v ?? 0}</div>
              <div style={{ fontSize: 12, color: '#aaa', fontWeight: 700 }}>{k}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
