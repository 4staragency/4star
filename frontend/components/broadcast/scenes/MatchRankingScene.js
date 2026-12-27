import { useRouter } from 'next/router'
import BroadcastCanvas from '../BroadcastCanvas'
import TeamLogo from '../TeamLogo'
import CountryFlag from '../CountryFlag'
import NoData from '../NoData'
import { BrandMark, LiveStatsWith, MatchChip, PlayerPhoto, teamShort, usePager } from '../kit'
import { tx } from '../i18n'

// MAÇ SIRALAMASI — 2026-12-14 görsel yenileme (referans: büyük turnuva "maç
// sıralaması" ekranı). Sol yarı: maçın 1.'si (oyuncu fotoğrafları, #1, bayrak,
// logo, kısaltma + SIRALAMA P. / SKOR / TOPLAM PUAN kutuları). Sağ: kırmızı
// degrade satırlı tablo, 8'erli sayfa (?page=2 ile sabitlenir). Kesinleşmemiş
// maçta küçük "GEÇİCİ" etiketi görünür (sonuç henüz resmî değil).
const COLS = '150px 90px 70px 1fr 170px 110px 150px'

export default function MatchRankingScene({ data }) {
  const router = useRouter()
  const fixedPage = router.query.page != null ? Math.max(0, parseInt(router.query.page, 10) - 1) : null
  const teams = data?.teams || []
  const pager = usePager(teams.length, 8, 10, fixedPage)
  if (!data) return <BroadcastCanvas fullScene><NoData /></BroadcastCanvas>

  const sorted = [...teams].sort((a, b) => b.totalPoints - a.totalPoints || (a.placement || 99) - (b.placement || 99) || b.kills - a.kills)
  const ranked = sorted.map((t, i) => ({ ...t, rank: i + 1 }))
  const top = ranked[0]
  const topPlayers = (data.players || []).filter((p) => p.teamId === top?.id).slice(0, 4)
  const rows = ranked.slice(pager.from, pager.to)
  const provisional = data.status !== 'FINALIZED'

  return (
    <BroadcastCanvas fullScene>
      <div className="wos-stage-bg--dark" />

      {/* Sol: maçın 1.'si */}
      <div style={{ position: 'absolute', left: 0, top: 0, width: 860, height: 1080, overflow: 'hidden', background: 'linear-gradient(160deg, #0F152B 0%, #161514 70%)' }}>
        <div style={{ position: 'absolute', left: 50, top: 32 }}><BrandMark data={data} height={86} /></div>
        <div style={{ position: 'absolute', left: 30, right: 30, top: 140, display: 'flex', justifyContent: 'center', alignItems: 'flex-end', gap: 0 }}>
          {(topPlayers.length ? topPlayers : [{}, {}, {}, {}]).map((p, i) => (
            <div key={p.id || i} style={{ marginLeft: i ? -40 : 0, transform: `translateY(${i % 2 ? 40 : 0}px)` }}>
              <PlayerPhoto src={p.photo} size={230} />
            </div>
          ))}
        </div>
        <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 420, background: 'linear-gradient(180deg, rgba(5,8,16,0) 0%, rgba(5,8,16,0.85) 45%, #0C0B0A 100%)' }} />
        {top && (
          <>
            <div style={{ position: 'absolute', left: 60, bottom: 230, display: 'flex', alignItems: 'center', gap: 40 }}>
              <span className="wos-display" style={{ fontSize: 150, color: '#fff' }}>#1</span>
              <CountryFlag countryCode={top.countryCode} size={52} showCode />
              <span style={{ width: 3, height: 110, background: 'rgba(255,255,255,0.9)' }} />
              <TeamLogo logo={top.logo} name={top.teamName} size={100} />
              <span className="wos-display" style={{ fontSize: 76, color: '#fff', maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{teamShort(top)}</span>
            </div>
            <div style={{ position: 'absolute', left: 60, right: 60, bottom: 60, display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 34 }}>
              <BigStat value={top.placePoints ?? 0} label={tx('SIRALAMA P.')} />
              <BigStat value={top.killPoints ?? top.kills} label={tx('SKOR')} />
              <BigStat value={top.totalPoints} label={tx('TOPLAM PUAN')} />
            </div>
          </>
        )}
      </div>
      {/* Kırmızı eğik ayraç */}
      <div style={{ position: 'absolute', left: 846, top: 0, width: 26, height: 1080, background: 'var(--wos-brand, var(--brand))', clipPath: 'polygon(0 0, 100% 0, 100% 62%, 30% 70%, 30% 100%, 0 100%)' }} />

      {/* Sağ: başlık + tablo */}
      <div style={{ position: 'absolute', left: 930, right: 60, top: 40 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <LiveStatsWith data={data} size={34} />
          <span className="wos-display" style={{ fontSize: 30, color: '#fff', textAlign: 'right' }}>{(data.tournamentName || '').toUpperCase()}</span>
        </div>
        <h1 className="wos-display" style={{ fontSize: 130, color: '#fff', textAlign: 'right', margin: '34px 0 0' }}>
          {tx('MAÇ')} <span style={{ color: 'var(--wos-gold, var(--wos-brand, var(--brand)))' }}>{tx('SIRALAMASI')}</span>
        </h1>
        <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 14, marginTop: 10 }}>
          {provisional && <span className="wos-display" style={{ fontSize: 22, color: '#0A0A0A', background: '#F6C400', padding: '4px 10px' }}>{tx('GEÇİCİ')}</span>}
          <MatchChip data={data} size={32} />
        </div>
      </div>

      <div style={{ position: 'absolute', left: 930, right: 60, top: 376 }}>
        <div className="wos-thead" style={{ display: 'grid', gridTemplateColumns: COLS, alignItems: 'center', height: 44, padding: '0 14px' }}>
          <Th>{tx('SIRALAMA')}</Th><Th /><Th /><Th left>{tx('TAKIM')}</Th><Th>{tx('SIRALAMA PUANI')}</Th><Th>{tx('SKOR')}</Th><Th>{tx('TOPLAM PUAN')}</Th>
        </div>
        {rows.map((t) => (
          <div key={t.id} className="wos-trow-red" style={{ display: 'grid', gridTemplateColumns: COLS, alignItems: 'center', height: 70, padding: '0 14px', marginTop: 10, opacity: t.isEliminated && !t.placement ? 0.8 : 1 }}>
            <span className="wos-display" style={{ fontSize: 50, color: '#fff', textAlign: 'center' }}>#{t.rank}</span>
            <span style={{ display: 'flex', justifyContent: 'center' }}><CountryFlag countryCode={t.countryCode} size={26} showCode /></span>
            <span style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <span style={{ width: 2, height: 46, background: 'rgba(255,255,255,0.8)' }} />
              <TeamLogo logo={t.logo} name={t.teamName} size={44} />
            </span>
            <span className="wos-display" style={{ fontSize: 46, color: '#fff', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', paddingLeft: 10 }}>{teamShort(t)}</span>
            <Num>{t.placePoints ?? 0}</Num>
            <Num>{t.killPoints ?? t.kills}</Num>
            <Num>{t.totalPoints}</Num>
          </div>
        ))}
      </div>
    </BroadcastCanvas>
  )
}

function BigStat({ value, label }) {
  return (
    <div style={{ textAlign: 'center' }}>
      <div className="wos-display" style={{ fontSize: 110, color: '#fff' }}>{value}</div>
      <div className="wos-display wos-chip-red" style={{ fontSize: 34, padding: '8px 0', marginTop: 8 }}>{label}</div>
    </div>
  )
}

function Th({ children, left }) {
  return <span className="wos-display" style={{ fontSize: 28, textAlign: left ? 'left' : 'center', whiteSpace: 'nowrap', paddingLeft: left ? 10 : 0 }}>{children}</span>
}

function Num({ children }) {
  return <span className="wos-display" style={{ fontSize: 48, color: '#fff', textAlign: 'center' }}>{children}</span>
}
