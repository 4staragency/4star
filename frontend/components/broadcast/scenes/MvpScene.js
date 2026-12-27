import { useEffect, useState } from 'react'
import BroadcastCanvas from '../BroadcastCanvas'
import TeamLogo from '../TeamLogo'
import NoData from '../NoData'
import { tx } from '../i18n'
import { SceneHeader, PlayerPhoto } from '../kit'
import broadcastApi from '../../../lib/broadcastApi'

// 2026-12-15 (d4, kullanıcı seçimi) — turnuva MVP sahnesi. Kesinleşmiş maçlardan
// oyuncu değerlendirmesi (sunucu: lib/broadcastTournamentTools.mvp). Formül ekranın
// altında yazar — gizli bir puan değildir. ?stage= ile yalnız bir aşama.
export default function MvpScene({ data, tournamentId, token }) {
  const [mvp, setMvp] = useState(null)
  const stage = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('stage') : null
  const lastFinal = (data?.schedule || []).filter((m) => m.status === 'FINALIZED').length
  useEffect(() => {
    if (!tournamentId || !token) return
    broadcastApi.get(`/broadcast/tournaments/${tournamentId}/mvp?token=${token}&limit=5${stage ? `&stage=${encodeURIComponent(stage)}` : ''}`)
      .then((r) => setMvp(r.data))
      .catch(() => setMvp({ players: [] }))
  }, [tournamentId, token, stage, lastFinal])

  if (!data) return <BroadcastCanvas fullScene><NoData /></BroadcastCanvas>
  const list = mvp?.players || []
  const top = list[0]

  return (
    <BroadcastCanvas fullScene>
      <SceneHeader data={data} white={tx('MVP')} red="" showLiveStats={false} />
      {!list.length ? (
        <div style={{ position: 'absolute', top: 480, left: 0, right: 0, textAlign: 'center' }}><NoData label={tx('Henüz kesinleşmiş maç yok')} /></div>
      ) : (
        <>
          <div data-wos-mvp-top style={{ position: 'absolute', left: 120, top: 300, width: 620, height: 640, background: 'linear-gradient(180deg, var(--wos-brand, var(--brand)) 0%, var(--wos-brand-dark, var(--brand-dark)) 100%)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end', padding: 24, boxShadow: '0 20px 60px rgba(0,0,0,0.5)' }}>
            <PlayerPhoto src={top.photo} size={360} />
            <div className="wos-display" style={{ fontSize: 72, color: '#fff', marginTop: 10 }}>{top.nickname}</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <TeamLogo logo={top.logo} name={top.teamName} size={40} />
              <span className="wos-display" style={{ fontSize: 34, color: '#fff' }}>{top.tag || top.teamName}</span>
            </div>
          </div>
          <div style={{ position: 'absolute', left: 800, top: 300, right: 120 }}>
            {list.map((p) => (
              <div key={p.key} className="wos-trow" style={{ display: 'grid', gridTemplateColumns: '60px 56px 1fr 110px 110px 110px 130px', alignItems: 'center', gap: 10, background: p.rank === 1 ? '#fff' : 'rgba(255,255,255,0.9)', marginBottom: 10, padding: '12px 16px' }}>
                <span className="wos-display" style={{ fontSize: 40, color: 'var(--wos-gold, var(--wos-brand, var(--brand)))' }}>{p.rank}</span>
                <TeamLogo logo={p.logo} name={p.teamName} size={48} />
                <span className="wos-display" style={{ fontSize: 36, color: '#0A0A0A', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{p.nickname}</span>
                <Stat label={tx('SKOR')} value={p.kills} />
                <Stat label={tx('HASAR')} value={p.damage} />
                <Stat label={tx('DÜŞÜRME')} value={p.knocks} />
                <Stat label={tx('MVP')} value={p.score} red />
              </div>
            ))}
            <p style={{ color: '#ddd', fontSize: 16, marginTop: 14 }}>{mvp.formula} · {mvp.matchesCounted} {tx('MAÇ')}</p>
          </div>
        </>
      )}
    </BroadcastCanvas>
  )
}

function Stat({ label, value, red }) {
  return (
    <div style={{ textAlign: 'center' }}>
      <div style={{ fontSize: 13, color: '#666', fontWeight: 700 }}>{label}</div>
      <div className="wos-display" style={{ fontSize: 34, color: red ? 'var(--wos-brand, var(--brand))' : '#0A0A0A' }}>{value}</div>
    </div>
  )
}
