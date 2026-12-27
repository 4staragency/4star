// 2026-12-15 (c1/c2, kullanıcı seçimi) — herkese açık canlı sonuç sayfası. Girişsiz.
// Yalnız organizatör "Yayın seçenekleri → Herkese açık canlı sonuç sayfası"nı açtıysa görünür.
// Sunucu: GET /broadcast/public/tournaments/:id/results (5 sn önbellek), 10 sn'de bir yenilenir.
// İzleyici tahmini: POST /broadcast/public/matches/:id/predict — kişisel veri tutulmaz
// (IP + tarayıcı, tuzlu özetle tek oy; oy değiştirilebilir).
import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/router'
import SEOMeta from '../../components/SEOMeta'
import api from '../../lib/api'
import { resolveImg } from '../../components/broadcast-engine/styles'

const ACC = 'var(--brand)'
const STATUS = { PENDING: 'Başlamadı', LIVE: 'Canlı', PAUSED: 'Duraklatıldı', ENDED: 'Bitti', REVIEW: 'Kontrol ediliyor', FINALIZING: 'Kesinleşiyor', FINALIZED: 'Kesinleşti', FAILED: 'Kontrol ediliyor', ROLLED_BACK: 'Düzeltiliyor', CANCELLED: 'İptal' }

function Logo({ src, size = 28 }) {
  const [bad, setBad] = useState(false)
  if (!src || bad) return <span style={{ width: size, height: size, borderRadius: 6, background: '#242322', display: 'inline-block', flexShrink: 0 }} />
  return <img src={resolveImg(src)} alt="" onError={() => setBad(true)} style={{ width: size, height: size, objectFit: 'contain', flexShrink: 0 }} />
}

export default function PublicResultsPage() {
  const router = useRouter()
  const { tournamentId } = router.query
  const [data, setData] = useState(null)
  const [err, setErr] = useState(null)
  const [voted, setVoted] = useState(null)
  const [voting, setVoting] = useState(false)

  const load = useCallback(async () => {
    if (!tournamentId) return
    try {
      const r = await api.get(`/broadcast/public/tournaments/${tournamentId}/results`)
      setData(r.data)
      setErr(null)
    } catch (e) {
      setErr(e?.response?.status === 404 ? 'Bu turnuvanın canlı sonuçları şu an yayında değil.' : 'Sonuçlar yüklenemedi. Biraz sonra tekrar dene.')
    }
  }, [tournamentId])

  useEffect(() => {
    load()
    const t = setInterval(load, 10000)
    return () => clearInterval(t)
  }, [load])

  useEffect(() => {
    const mid = data?.prediction?.matchId
    if (!mid) return
    try { setVoted(localStorage.getItem(`wos-predict-${mid}`)) } catch { setVoted(null) }
  }, [data?.prediction?.matchId])

  const vote = async (teamId) => {
    const mid = data?.prediction?.matchId
    if (!mid || voting) return
    setVoting(true)
    try {
      const r = await api.post(`/broadcast/public/matches/${mid}/predict`, { teamId })
      setData((d) => ({ ...d, prediction: { ...d.prediction, ...r.data } }))
      setVoted(teamId)
      try { localStorage.setItem(`wos-predict-${mid}`, teamId) } catch { /* depolama kapalı */ }
    } catch (e) {
      setErr(e?.response?.data?.message || 'Tahmin kaydedilemedi')
      setTimeout(() => setErr(null), 4000)
    }
    setVoting(false)
  }

  const title = data?.tournament?.name ? `${data.tournament.name} · Canlı sonuçlar` : 'Canlı sonuçlar'

  return (
    <>
      <SEOMeta title={title} description="Turnuvanın canlı sıralaması, maç sonuçları ve izleyici tahmini." />
      <main style={{ maxWidth: 1100, margin: '0 auto', padding: '24px 16px 60px', minHeight: '70vh' }}>
        {!data && !err && <p style={{ color: '#8E8EA8' }}>Yükleniyor…</p>}
        {err && !data && <div className="card" style={{ padding: 24, textAlign: 'center', color: '#C8C8DC' }}>{err}</div>}
        {data && (
          <>
            <p style={{ fontSize: 12, color: '#8E8EA8', letterSpacing: 1, textTransform: 'uppercase' }}>Canlı sonuçlar</p>
            <h1 style={{ fontSize: 26, fontWeight: 800, color: '#fff', margin: '4px 0 16px' }}>{data.tournament.name}</h1>
            {err && <div style={{ background: 'rgba(248,113,113,0.12)', color: '#F87171', padding: '8px 12px', borderRadius: 8, marginBottom: 12, fontSize: 13 }}>{err}</div>}

            {data.smashPoint && (
              <div className="card" data-public-smash style={{ padding: 14, marginBottom: 14, borderLeft: `4px solid ${ACC}` }}>
                <b style={{ color: '#fff' }}>Smash point: {data.smashPoint.target} puan</b>
                <p style={{ color: '#C8C8DC', fontSize: 13, marginTop: 4 }}>
                  {data.smashPoint.champion
                    ? `Şampiyon: ${data.smashPoint.champion.teamName} (Maç ${data.smashPoint.champion.matchNo})`
                    : data.smashPoint.onSmash.length ? `Eşikte: ${data.smashPoint.onSmash.map((s) => s.teamName).join(', ')} — sonraki galibiyet şampiyon yapar` : 'Henüz eşiğe ulaşan takım yok.'}
                </p>
              </div>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 340px), 1fr))', gap: 14 }}>
              {data.live && (
                <section className="card" data-public-live style={{ padding: 16 }}>
                  <h2 style={{ fontSize: 16, fontWeight: 800, color: '#fff', marginBottom: 10 }}>
                    <span style={{ background: 'var(--brand)', color: 'var(--brand-ink)', fontSize: 11, padding: '2px 8px', borderRadius: 4, marginRight: 8 }}>CANLI</span>
                    Maç {data.live.matchNo}{data.live.mapName ? ` · ${data.live.mapName}` : ''}
                  </h2>
                  {data.live.teams.map((t) => (
                    <div key={t.teamId} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '7px 0', borderTop: '1px solid rgba(255,255,255,0.06)', opacity: t.eliminated ? 0.45 : 1 }}>
                      <span style={{ width: 22, color: '#8E8EA8', fontSize: 13 }}>{t.rank}</span>
                      <Logo src={t.logo} size={24} />
                      <span style={{ flex: 1, color: '#fff', fontSize: 14, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.teamName}</span>
                      <span style={{ display: 'flex', gap: 2 }} aria-label={`${t.alive} oyuncu ayakta`}>{[0, 1, 2, 3].map((k) => <span key={k} style={{ width: 5, height: 14, background: k < t.alive ? ACC : '#302F2E' }} />)}</span>
                      <span style={{ width: 52, textAlign: 'right', color: '#C8C8DC', fontSize: 13 }}>{t.kills} kill</span>
                      <b style={{ width: 36, textAlign: 'right', color: ACC }}>{t.points}</b>
                    </div>
                  ))}
                </section>
              )}

              {data.prediction && (
                <section className="card" data-public-predict style={{ padding: 16 }}>
                  <h2 style={{ fontSize: 16, fontWeight: 800, color: '#fff', marginBottom: 4 }}>Maç {data.prediction.matchNo} — kim kazanır?</h2>
                  <p style={{ color: '#8E8EA8', fontSize: 12, marginBottom: 10 }}>{data.prediction.total} tahmin · Oyunu değiştirebilirsin. Hesap gerekmez, kişisel bilgi tutulmaz.</p>
                  {data.prediction.rows.map((r) => {
                    const mine = voted === r.teamId
                    return (
                      <button key={r.teamId} type="button" data-vote={r.teamId} disabled={voting} onClick={() => vote(r.teamId)} style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: 10, width: '100%', padding: '8px 10px', marginBottom: 6, borderRadius: 8, border: `1px solid ${mine ? ACC : '#2C2B2A'}`, background: '#0D0D14', color: '#fff', cursor: 'pointer', overflow: 'hidden', textAlign: 'left' }}>
                        <span style={{ position: 'absolute', inset: 0, width: `${r.pct}%`, background: mine ? 'rgba(212,162,46,0.22)' : 'rgba(255,255,255,0.06)' }} />
                        <span style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: 10, width: '100%' }}>
                          <Logo src={r.logo} size={22} />
                          <span style={{ flex: 1, fontSize: 14 }}>{r.teamName}</span>
                          <span style={{ fontSize: 13, color: mine ? ACC : '#C8C8DC' }}>%{String(r.pct).replace('.', ',')}</span>
                        </span>
                      </button>
                    )
                  })}
                </section>
              )}
            </div>

            <section className="card" data-public-ranking style={{ padding: 16, marginTop: 14, overflowX: 'auto' }}>
              <h2 style={{ fontSize: 16, fontWeight: 800, color: '#fff', marginBottom: 10 }}>Genel sıralama</h2>
              {!data.ranking.length ? <p style={{ color: '#8E8EA8', fontSize: 13 }}>Henüz kesinleşmiş maç yok.</p> : (
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13, minWidth: 420 }}>
                  <thead>
                    <tr style={{ color: '#8E8EA8', textAlign: 'left' }}>
                      <th style={{ padding: 6 }}>#</th><th style={{ padding: 6 }}>Takım</th>
                      {data.matchNos.map((n) => <th key={n} style={{ padding: 6, textAlign: 'right' }}>M{n}</th>)}
                      <th style={{ padding: 6, textAlign: 'right' }}>Kill</th><th style={{ padding: 6, textAlign: 'right' }}>Puan</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.ranking.map((r) => (
                      <tr key={r.teamId} style={{ borderTop: '1px solid rgba(255,255,255,0.06)', color: '#E5E5F0' }}>
                        <td style={{ padding: 6 }}>{r.rank}</td>
                        <td style={{ padding: 6 }}><span style={{ display: 'flex', alignItems: 'center', gap: 8 }}><Logo src={r.logo} size={20} />{r.teamName}{r.movement > 0 && <span style={{ color: '#4ADE80', fontSize: 11 }}>▲{r.movement}</span>}{r.movement < 0 && <span style={{ color: '#F87171', fontSize: 11 }}>▼{-r.movement}</span>}</span></td>
                        {data.matchNos.map((n) => <td key={n} style={{ padding: 6, textAlign: 'right', color: '#8E8EA8' }}>{r.perMatch?.[n] ?? '-'}</td>)}
                        <td style={{ padding: 6, textAlign: 'right' }}>{r.kills}</td>
                        <td style={{ padding: 6, textAlign: 'right', fontWeight: 800, color: ACC }}>{r.totalPoints}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>

            <section className="card" style={{ padding: 16, marginTop: 14 }}>
              <h2 style={{ fontSize: 16, fontWeight: 800, color: '#fff', marginBottom: 10 }}>Maçlar</h2>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 160px), 1fr))', gap: 8 }}>
                {data.matches.map((m) => (
                  <div key={m.matchNo} style={{ background: '#0D0D14', borderRadius: 8, padding: 10, border: `1px solid ${m.status === 'LIVE' ? 'var(--brand)' : '#242322'}` }}>
                    <div style={{ color: '#fff', fontWeight: 700 }}>Maç {m.matchNo}</div>
                    <div style={{ color: '#C8C8DC', fontSize: 12 }}>{m.mapName || '—'}{m.dayLabel ? ` · ${m.dayLabel}` : ''}</div>
                    <div style={{ color: m.status === 'LIVE' ? '#F87171' : '#8E8EA8', fontSize: 12 }}>{STATUS[m.status] || m.status}{m.scheduledAt && m.status === 'PENDING' ? ` · ${new Date(m.scheduledAt).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' })}` : ''}</div>
                  </div>
                ))}
              </div>
            </section>
            <p style={{ color: '#75758F', fontSize: 11, marginTop: 10 }}>Son güncelleme {new Date(data.updatedAt).toLocaleTimeString('tr-TR')} · sayfa 10 sn&apos;de bir yenilenir.</p>
          </>
        )}
      </main>
    </>
  )
}
