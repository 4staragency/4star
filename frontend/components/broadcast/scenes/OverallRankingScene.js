import { useState, useEffect } from 'react'
import { useRouter } from 'next/router'
import BroadcastCanvas from '../BroadcastCanvas'
import TeamLogo from '../TeamLogo'
import CountryFlag from '../CountryFlag'
import NoData from '../NoData'
import broadcastApi from '../../../lib/broadcastApi'
import { SceneHeader, PlayerPhoto, Movement, teamShort, usePager } from '../kit'
import { tx } from '../i18n'

// TOPLAM PUAN SIRALAMASI — 2026-12-14 görsel yenileme (kullanıcının verdiği
// referans: büyük turnuva "toplam puan sıralaması" ekranı).
// Üstte lider takım şeridi (4 oyuncu fotoğrafı, bayrak, logo, kısaltma, toplam puan),
// altta maç maç sütunlu tablo: eski maçlar tek "1-N MAÇ" sütununda toplanır, son
// maç + sonraki maçlar ayrı sütun (oynanmamışsa "-"), PLACE (sıralama puanı),
// SKOR (eleme), TOPLAM PUAN. Satırlar 8'erli sayfa (10 sn'de bir döner; ?page=1
// ile sabitlenir). ▲▼ = son kesinleşen maçtan önceki sıraya göre değişim.
// ?group=... yalnız o grubun maçlarını toplar (Denetim madde-19).
const INDIVIDUAL_COLS = 6
const COLS = '150px 74px 64px 1fr REPEAT 104px 104px 136px'

export default function OverallRankingScene({ data, tournamentId, token }) {
  const router = useRouter()
  const groupId = typeof router.query.group === 'string' ? router.query.group : null
  const fixedPage = router.query.page != null ? Math.max(0, parseInt(router.query.page, 10) - 1) : null
  const [result, setResult] = useState(null)

  useEffect(() => {
    if (!tournamentId || !token) return
    let cancelled = false
    const qs = groupId ? `&groupId=${encodeURIComponent(groupId)}` : ''
    const load = () => broadcastApi.get(`/broadcast/tournaments/${tournamentId}/ranking?token=${token}${qs}`)
      .then((r) => { if (!cancelled) setResult(r.data) })
      .catch(() => {})
    load()
    const interval = setInterval(load, 15000)
    return () => { cancelled = true; clearInterval(interval) }
  }, [tournamentId, token, groupId])

  const ranking = result?.ranking || []
  const pager = usePager(ranking.length, 8, 10, fixedPage)

  if (!result) return <BroadcastCanvas fullScene><NoData /></BroadcastCanvas>
  if (!ranking.length) {
    return (
      <BroadcastCanvas fullScene>
        <div className="wos-stage-bg" />
        <SceneHeader data={data} white="TOPLAM PUAN" red="SIRALAMASI" />
        <NoData label={tx('Henüz kesinleşmiş maç yok')} />
      </BroadcastCanvas>
    )
  }

  // Sütun planı: son kesinleşen maç ≤ 6 ise 1..6 tek tek; değilse 1..(son-1) toplu + son..son+5.
  const total = data?.totalMatches || Math.max(...(result.matchNos || [1]))
  const last = result.lastMatchNo || 1
  const startIndividual = last <= INDIVIDUAL_COLS ? 1 : last
  const aggregateTo = startIndividual - 1
  const individual = []
  for (let n = startIndividual; n < startIndividual + INDIVIDUAL_COLS && n <= Math.max(total, startIndividual); n++) individual.push(n)
  const matchCols = [...(aggregateTo >= 1 ? [{ key: 'agg', label: aggregateTo === 1 ? `1. ${tx('MAÇ')}` : `1-${aggregateTo} ${tx('MAÇ')}`, value: (t) => sumTo(t.perMatch, aggregateTo) }] : []),
    ...individual.map((n) => ({ key: n, label: `${n}. ${tx('MAÇ')}`, value: (t) => (t.perMatch?.[n] ?? null) }))]
  const cols = COLS.replace('REPEAT', matchCols.map(() => '92px').join(' '))

  const leader = ranking[0]
  const rows = ranking.slice(pager.from, pager.to)

  return (
    <BroadcastCanvas fullScene>
      <div className="wos-stage-bg" />
      <SceneHeader data={data} white="TOPLAM PUAN" red="SIRALAMASI" />

      {/* Lider şeridi */}
      <div style={{ position: 'absolute', left: 140, right: 140, top: 232, height: 152, background: 'linear-gradient(90deg, var(--wos-brand-dark, var(--brand-dark)) 0%, var(--wos-brand, #1745B8) 45%, var(--wos-brand-dark, var(--brand-dark)) 100%)', overflow: 'hidden', boxShadow: '0 10px 40px rgba(0,0,0,0.5)' }}>
        <span className="wos-display" style={{ position: 'absolute', left: 34, top: 30, fontSize: 108, color: '#fff' }}>#1</span>
        <div style={{ position: 'absolute', left: 170, bottom: 0, display: 'flex', alignItems: 'flex-end' }}>
          {(result.leaderPlayers?.length ? result.leaderPlayers : [{}, {}, {}, {}]).slice(0, 4).map((p, i) => (
            <div key={p.id || i} style={{ marginLeft: i ? -18 : 0, filter: 'drop-shadow(0 0 10px rgba(0,0,0,0.5))' }}>
              <PlayerPhoto src={p.photo} size={118} />
            </div>
          ))}
        </div>
        <div style={{ position: 'absolute', left: 690, top: 0, bottom: 0, display: 'flex', alignItems: 'center', gap: 34 }}>
          <CountryFlag countryCode={leader.countryCode} size={44} showCode />
          <span style={{ width: 3, height: 86, background: 'rgba(255,255,255,0.85)' }} />
          <TeamLogo logo={leader.logo} name={leader.teamName} size={88} />
          <span className="wos-display" style={{ fontSize: 76, color: '#fff', whiteSpace: 'nowrap' }}>
            {teamShort(leader)} <span style={{ marginLeft: 20 }}>{tx('TOPLAM PUAN')}</span> {leader.totalPoints}
          </span>
        </div>
      </div>

      {/* Tablo */}
      <div style={{ position: 'absolute', left: 140, right: 140, top: 396 }}>
        <div className="wos-thead" style={{ display: 'grid', gridTemplateColumns: cols, alignItems: 'center', height: 40, padding: '0 18px' }}>
          <Th>{tx('SIRALAMA')}</Th><Th /><Th left>{tx('TAKIM')}</Th><Th />
          {matchCols.map((c) => <Th key={c.key}>{c.label}</Th>)}
          <Th>{tx('SIRA')}</Th><Th>{tx('SKOR')}</Th><Th>{tx('TOPLAM PUAN')}</Th>
        </div>
        {rows.map((t) => (
          <div key={t.teamId} className="wos-trow" style={{ display: 'grid', gridTemplateColumns: cols, alignItems: 'center', height: 56, padding: '0 18px' }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 14, paddingLeft: 10 }}>
              <Movement value={t.movement} size={18} />
              <span className="wos-display" style={{ fontSize: 40, color: '#fff' }}>#{t.rank}</span>
            </span>
            <span style={{ display: 'flex', justifyContent: 'center' }}><CountryFlag countryCode={t.countryCode} size={22} showCode /></span>
            <span style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
              <span style={{ width: 2, height: 38, background: 'rgba(255,255,255,0.7)' }} />
              <TeamLogo logo={t.logo} name={t.teamName} size={38} />
            </span>
            <span className="wos-display" style={{ fontSize: 40, color: '#fff', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{teamShort(t)}</span>
            {matchCols.map((c) => {
              const v = c.value(t)
              return <Num key={c.key}>{v == null ? '-' : v}</Num>
            })}
            <Num>{t.placementPoints}</Num>
            <Num>{t.kills}</Num>
            <Num>{t.totalPoints}</Num>
          </div>
        ))}
      </div>

      {pager.pages > 1 && (
        <div style={{ position: 'absolute', right: 140, bottom: 34, display: 'flex', gap: 8 }}>
          {Array.from({ length: pager.pages }).map((_, i) => (
            <span key={i} style={{ width: 34, height: 5, background: i === pager.page ? 'var(--wos-brand, var(--brand))' : 'rgba(255,255,255,0.25)' }} />
          ))}
        </div>
      )}
    </BroadcastCanvas>
  )
}

function sumTo(perMatch, to) {
  let s = 0; let any = false
  for (const [k, v] of Object.entries(perMatch || {})) if (Number(k) <= to) { s += v; any = true }
  return any ? s : null
}

function Th({ children, left }) {
  return <span className="wos-display" style={{ fontSize: 26, textAlign: left ? 'left' : 'center', whiteSpace: 'nowrap' }}>{children}</span>
}

function Num({ children }) {
  return <span className="wos-display" style={{ fontSize: 40, color: '#fff', textAlign: 'center' }}>{children}</span>
}
