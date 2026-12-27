// 2026-12-22 (D2) — başka sitelere / bloglara gömülebilen sonuç kutusu.
// <iframe src="https://yayin.ornek.com/embed/<turnuvaId>?tema=koyu&satir=10" width="420" height="560"></iframe>
// Girişsiz; sunucu yalnız "Herkese açık canlı sonuç" açık ve paket "embed" özelliğini içeriyorsa veri verir.
// Parametreler: tema=koyu|acik, satir=3-25, renk=RRGGBB (vurgu), canli=0 (canlı maç kutusunu gizle).
import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/router'
import Head from 'next/head'
import api from '../../lib/api'
import { resolveImg } from '../../components/broadcast-engine/styles'
import { brandName } from '../../lib/brand'

const SITE = process.env.NEXT_PUBLIC_WEB_URL || ''

function Logo({ src, size = 22, bg }) {
  const [bad, setBad] = useState(false)
  if (!src || bad) return <span style={{ width: size, height: size, borderRadius: 5, background: bg, display: 'inline-block', flexShrink: 0 }} />
  return <img src={resolveImg(src)} alt="" onError={() => setBad(true)} style={{ width: size, height: size, objectFit: 'contain', flexShrink: 0 }} />
}

export default function EmbedResults() {
  const router = useRouter()
  const { tournamentId, tema, satir, renk, canli } = router.query
  const [data, setData] = useState(null)
  const [err, setErr] = useState(null)
  const light = tema === 'acik'
  const rows = Math.min(25, Math.max(3, parseInt(satir, 10) || 10))
  const acc = /^[0-9a-fA-F]{6}$/.test(String(renk || '')) ? `#${renk}` : 'var(--brand)'
  const C = light
    ? { bg: '#FFFFFF', card: '#F4F4F6', text: '#111118', sub: '#5A5A6E', line: '#E4E4EA' }
    : { bg: '#0D0D14', card: '#1A1918', text: '#FFFFFF', sub: '#9A9AB0', line: '#282726' }

  const load = useCallback(async () => {
    if (!tournamentId) return
    try {
      const r = await api.get(`/broadcast/public/embed/${tournamentId}`)
      setData(r.data); setErr(null)
    } catch (e) {
      setErr(e?.response?.status === 404 ? 'Bu turnuvanın sonuçları şu an paylaşılmıyor.' : 'Sonuçlar yüklenemedi.')
    }
  }, [tournamentId])

  useEffect(() => {
    load()
    const t = setInterval(() => { if (document.visibilityState === 'visible') load() }, 15000)
    return () => clearInterval(t)
  }, [load])

  const live = canli === '0' ? null : data?.live
  const link = data?.tournament?.slug ? `${SITE}/canli-sonuc/${tournamentId}` : null

  return (
    <div style={{ minHeight: '100vh', background: C.bg, color: C.text, fontFamily: 'Inter, system-ui, sans-serif', padding: 12, boxSizing: 'border-box' }}>
      <Head>
        <title>{data?.tournament?.name ? `${data.tournament.name} · Sonuçlar` : 'Sonuçlar'}</title>
        <meta name="robots" content="noindex" />
      </Head>
      {err && <div style={{ padding: 20, textAlign: 'center', color: C.sub, fontSize: 14 }}>{err}</div>}
      {!err && !data && <div style={{ padding: 20, textAlign: 'center', color: C.sub, fontSize: 14 }}>Yükleniyor…</div>}
      {data && (
        <>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
            <span style={{ width: 4, height: 22, background: acc, borderRadius: 2 }} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 800, fontSize: 15, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{data.tournament?.name || 'Turnuva'}</div>
              <div style={{ fontSize: 11, color: C.sub }}>Genel sıralama · {data.matchCount}/{data.totalMatches} maç kesinleşti</div>
            </div>
            {live && <span style={{ fontSize: 11, fontWeight: 800, color: 'var(--brand-ink)', background: 'var(--brand)', borderRadius: 4, padding: '3px 7px' }}>CANLI</span>}
          </div>

          {live && (
            <div style={{ background: C.card, border: `1px solid ${C.line}`, borderRadius: 8, padding: '8px 10px', marginBottom: 10, fontSize: 12 }}>
              <b>Maç {live.matchNo}</b>{live.mapName ? ` · ${live.mapName}` : ''} · <span style={{ color: C.sub }}>ayakta {live.aliveTeams} takım</span>
              <div style={{ display: 'flex', gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
                {live.teams.slice(0, 5).map((t) => (
                  <span key={t.rank} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, opacity: t.eliminated ? 0.45 : 1, fontSize: 11 }}>
                    <Logo src={t.logo} size={16} bg={C.line} />{t.teamName} <b style={{ color: acc }}>{t.points}</b>
                  </span>
                ))}
              </div>
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: '28px 1fr 40px 46px', gap: 0, fontSize: 11, color: C.sub, padding: '0 6px 4px' }}>
            <span>#</span><span>TAKIM</span><span style={{ textAlign: 'right' }}>KILL</span><span style={{ textAlign: 'right' }}>PUAN</span>
          </div>
          {data.ranking.slice(0, rows).map((r, i) => (
            <div key={r.rank + '-' + i} style={{ display: 'grid', gridTemplateColumns: '28px 1fr 40px 46px', alignItems: 'center', padding: '7px 6px', borderTop: `1px solid ${C.line}`, fontSize: 13 }}>
              <span style={{ fontWeight: 800, color: i < 3 ? acc : C.sub }}>{r.rank}</span>
              <span style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
                <Logo src={r.logo} bg={C.line} />
                <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', fontWeight: 600 }}>{r.teamName}</span>
              </span>
              <span style={{ textAlign: 'right', color: C.sub }}>{r.kills}</span>
              <span style={{ textAlign: 'right', fontWeight: 800 }}>{r.totalPoints}</span>
            </div>
          ))}
          {!data.ranking.length && <div style={{ padding: 14, color: C.sub, fontSize: 13 }}>Henüz kesinleşmiş maç yok.</div>}

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 10, fontSize: 11, color: C.sub }}>
            <span>Güncelleme {new Date(data.updatedAt).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}</span>
            {link ? <a href={link} target="_blank" rel="noopener noreferrer" style={{ color: acc, fontWeight: 700, textDecoration: 'none' }}>{brandName()} · Tüm sonuçlar</a> : <span>{brandName()}</span>}
          </div>
        </>
      )}
    </div>
  )
}
