import { brandName } from '../../../lib/brand'
import BroadcastCanvas from '../BroadcastCanvas'
import TeamLogo from '../TeamLogo'
import CountryFlag from '../CountryFlag'
import NoData from '../NoData'
import { SceneHeader, PlayerPhoto, teamShort } from '../kit'
import { tx } from '../i18n'

// WWCD İSTATİSTİĞİ — 2026-12-14 görsel yenileme (referans: büyük turnuva
// "WWCD istatistiği" ekranı). Maçı kazanan takımın (placement === 1) kartı +
// 4 oyuncu kartı: SKOR (eleme), HASAR, DÜŞÜRME, ALINAN HASAR, fotoğraf, isim.
// Düşürme/alınan hasar veri toplayıcıdan ya da panelden gelir; girilmemişse 0.
//
// 2026-12-19 (kullanıcı: "test bir şey getir, nasıl görünüyor bakacağım") — kazanan henüz
// yokken YALNIZ panel önizlemesinde (follow=preview) ve Animasyon Testi'nde MOCK örnek
// gösterilir, ekranda "ÖRNEK" yazar. Yayındaki/OBS linkinde bu parametreler yoktur → örnek
// asla yayına çıkmaz; sunucuya hiçbir şey yazılmaz.
const MOCK_STATS = [
  { kills: 6, damage: 1284, knocks: 5, damageTaken: 412 },
  { kills: 4, damage: 967, knocks: 4, damageTaken: 538 },
  { kills: 3, damage: 721, knocks: 2, damageTaken: 305 },
  { kills: 1, damage: 356, knocks: 1, damageTaken: 644 },
]
function mockWinner(data) {
  const lead = [...(data.teams || [])].sort((a, b) => (a.rank || 999) - (b.rank || 999) || (b.totalPoints || 0) - (a.totalPoints || 0))[0]
  const winner = { ...(lead || { id: 'mock', teamName: 'ÖRNEK TAKIM', tag: 'ÖRNEK' }), placement: 1 }
  const own = (data.players || []).filter((p) => p.teamId === winner.id)
  const players = MOCK_STATS.map((s, i) => ({ id: `mock-${i}`, nickname: `Oyuncu ${i + 1}`, ...own[i], ...s, teamId: winner.id }))
  return { winner, data: { ...data, players } }
}

export default function WWCDScene({ data: real, follow, animTest }) {
  if (!real) return <BroadcastCanvas fullScene><NoData /></BroadcastCanvas>
  const realWinner = (real.teams || []).find((t) => t.placement === 1)
  const mock = !realWinner && (follow === 'preview' || animTest) ? mockWinner(real) : null
  const winner = realWinner || mock?.winner
  const data = mock?.data || real

  return (
    <BroadcastCanvas fullScene>
      <div className="wos-stage-bg--dark" />
      <SceneHeader data={data} white="WWCD" red="İSTATİSTİĞİ" titleSize={120} showLiveStats={false} />

      {!winner ? (
        <NoData label={tx('Henüz kazanan belirlenmedi')} />
      ) : (
        <WinnerBoard data={data} winner={winner} />
      )}
      {mock && (
        <div data-wos-wwcd-mock style={{ position: 'absolute', left: 0, right: 0, bottom: 106, display: 'flex', justifyContent: 'center' }}>
          <span className="wos-display" style={{ fontSize: 30, background: '#F6C400', color: '#0A0A0A', padding: '8px 22px 4px' }}>ÖRNEK · GERÇEK SONUÇ DEĞİL · YAYINDA GÖRÜNMEZ</span>
        </div>
      )}

      <div style={{ position: 'absolute', left: 80, right: 80, bottom: 46, display: 'flex', alignItems: 'center', gap: 30 }}>
        <span className="wos-display" style={{ fontSize: 30, color: '#fff' }}>{new Date().getFullYear()}</span>
        <span style={{ flex: 1 }} />
        <span className="wos-display" style={{ fontSize: 30, color: '#fff', letterSpacing: '0.12em' }} lang="en">{brandName()}</span>
        <span style={{ width: 520, height: 2, background: 'rgba(255,255,255,0.8)' }} />
      </div>
    </BroadcastCanvas>
  )
}

function WinnerBoard({ data, winner }) {
  const players = (data.players || []).filter((p) => p.teamId === winner.id).slice(0, 4)
  return (
    <div style={{ position: 'absolute', left: 80, right: 80, top: 300, height: 600, display: 'flex', gap: 12 }}>
      {/* Takım kartı */}
      <div style={{ width: 400, position: 'relative', background: 'linear-gradient(160deg, var(--wos-brand, #1745B8) 0%, var(--wos-brand-dark, var(--brand-dark)) 55%, var(--wos-brand-dark, var(--brand-dark)) 100%)' }}>
        <div style={{ position: 'absolute', left: 0, top: -14, width: 200, height: 14, background: 'var(--wos-brand, var(--brand))', clipPath: 'polygon(0 0, 92% 0, 100% 100%, 0 100%)' }} />
        <div style={{ position: 'absolute', right: 26, top: 120 }}><CountryFlag countryCode={winner.countryCode} size={44} showCode /></div>
        <div style={{ position: 'absolute', left: 0, right: 0, top: 170, display: 'flex', justifyContent: 'center' }}>
          <TeamLogo logo={winner.logo} name={winner.teamName} size={210} />
        </div>
        <div className="wos-display" style={{ position: 'absolute', left: 0, right: 0, bottom: 70, textAlign: 'center', fontSize: 96, color: '#fff' }}>{teamShort(winner)}</div>
      </div>

      {(players.length ? players : [{}, {}, {}, {}]).map((p, i) => (
        <div key={p.id || i} style={{ flex: 1, position: 'relative', background: 'linear-gradient(180deg, #17171C 0%, #0B0B0F 100%)', overflow: 'hidden' }}>
          <div style={{ position: 'absolute', right: -6, bottom: 66, opacity: 0.98 }}>
            <PlayerPhoto src={p.photo} size={176} />
          </div>
          <div style={{ position: 'absolute', left: 0, right: 0, bottom: 66, height: 160, background: 'linear-gradient(180deg, rgba(11,11,15,0) 0%, rgba(11,11,15,0.55) 100%)' }} />
          <div style={{ position: 'absolute', left: 18, top: 16, width: 150 }}>
            <Stat value={p.kills ?? '—'} label={tx('SKOR')} />
            <Stat value={fmt(p.damage)} label={tx('HASAR')} />
            <Stat value={p.knocks ?? 0} label={tx('DÜŞÜRME')} />
            <Stat value={fmt(p.damageTaken)} label={tx('ALINAN HASAR')} last />
          </div>
          <div className="wos-display" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 66, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'linear-gradient(90deg, var(--wos-brand-dark, var(--brand-dark)) 0%, var(--wos-brand-dark, var(--brand-dark)) 100%)', fontSize: 40, color: '#fff', whiteSpace: 'nowrap', overflow: 'hidden' }}>
            {p.nickname || '—'}
          </div>
        </div>
      ))}
    </div>
  )
}

function Stat({ value, label, last }) {
  return (
    <div style={{ padding: '8px 0', borderBottom: last ? 'none' : '1px solid rgba(255,255,255,0.22)', textShadow: '0 2px 8px rgba(0,0,0,0.8)' }}>
      <div className="wos-display" style={{ fontSize: 62, color: '#fff' }}>{value}</div>
      <div className="wos-display" style={{ fontSize: 26, color: 'var(--wos-gold, var(--wos-brand, var(--brand)))', marginTop: 2 }}>{label}</div>
    </div>
  )
}

const fmt = (n) => (n == null ? '0' : Number(n).toLocaleString('en-US'))
