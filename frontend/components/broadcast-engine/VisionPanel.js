// Panel: "Maç ve Takımlar → Yapay zekâ gözlemci" (2026-12-15).
// Okuyucunun bağlı olup olmadığı, ne okuduğu ve yapay zekânın işlediği
// vuruşların onay/red listesi. Okuyucunun kendisi ayrı pencerede çalışır
// (VisionObserver) — bu kart onu açar ve izler.
import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/router'
import toast from 'react-hot-toast'
import api from '../../lib/api'
import { section, h2, btnSm } from './styles'

const REVIEW = {
  PENDING: { label: 'İşlendi, onay bekliyor', color: '#F6C400' },
  // 2026-12-15 (f8) — emin olunmayan okuma: puana YAZILMADI, onaylanınca işlenir
  HELD: { label: 'Puana yazılmadı — onayınızı bekliyor', color: '#FF9F0A' },
  APPROVED: { label: 'Onaylandı', color: '#00C776' },
  REJECTED: { label: 'Reddedildi (geri alındı)', color: '#FF3B6B' },
}

export default function VisionPanel({ tournamentId, matchId, matchState, onChanged }) {
  const router = useRouter()
  const [status, setStatus] = useState(null)
  const [kills, setKills] = useState([])
  const [busy, setBusy] = useState(null)
  const [filter, setFilter] = useState('PENDING')

  const load = useCallback(async () => {
    if (!matchId) return
    try {
      const [s, k] = await Promise.all([
        api.get(`/broadcast/matches/${matchId}/vision/status`),
        api.get(`/broadcast/matches/${matchId}/vision/kills`),
      ])
      setStatus(s.data.status)
      setKills(k.data.kills || [])
    } catch { /* yetki yoksa sessiz */ }
  }, [matchId])

  useEffect(() => {
    load()
    const t = setInterval(load, 3000)
    return () => clearInterval(t)
  }, [load])

  const teams = matchState?.teams || []
  const teamOf = (id) => teams.find((t) => t.id === id)
  const teamName = (id) => { const t = teamOf(id); return t ? `${t.slotNo ? `${t.slotNo}. ` : ''}${t.teamName}` : '—' }

  const openObserver = () => {
    const base = '/panel/gozlemci'
    window.open(`${base}/${tournamentId}?matchId=${matchId}`, 'wos-gozlemci', 'width=1500,height=950')
  }

  const act = async (k, action) => {
    let reason
    if (action === 'reject') {
      reason = window.prompt('Neden reddediyorsunuz? (vuruş puandan düşülür)', 'Yapay zekâ yanlış okudu')
      if (reason === null) return
    }
    setBusy(k.id)
    try {
      await api.post(`/broadcast/matches/${matchId}/vision/kills/${k.id}/${action}`, action === 'reject' ? { reason } : {})
      toast.success(action === 'approve' ? (k.review === 'HELD' ? 'Onaylandı ve puana işlendi' : 'Onaylandı') : (k.review === 'HELD' ? 'Reddedildi (puana hiç yazılmamıştı)' : 'Reddedildi, puandan düşüldü'))
      await load()
      if (action === 'reject' || k.review === 'HELD') onChanged?.()
    } catch (e) {
      toast.error(e.response?.data?.message || 'İşlem başarısız')
    } finally { setBusy(null) }
  }

  const approveAll = async () => {
    const pend = kills.filter((k) => k.review === 'PENDING')
    if (!pend.length) return
    if (!window.confirm(`${pend.length} vuruşun hepsini onaylamak istiyor musunuz?`)) return
    setBusy('all')
    let ok = 0
    for (const k of pend) {
      try { await api.post(`/broadcast/matches/${matchId}/vision/kills/${k.id}/approve`); ok++ } catch { /* tek tek devam */ }
    }
    setBusy(null)
    toast.success(`${ok} vuruş onaylandı`)
    load()
  }

  if (!matchId) return <div className="admin-card" style={section}>Önce üstten bir maç seçin.</div>

  const active = status?.active
  const last = status?.lastState || {}
  const shown = kills.filter((k) => filter === 'ALL' || k.review === filter || (filter === 'PENDING' && k.review === 'HELD'))
  const pendingCount = kills.filter((k) => k.review === 'PENDING').length
  const heldCount = kills.filter((k) => k.review === 'HELD').length

  return (
    <>
      <div className="admin-card" style={section}>
        <h2 style={h2}>Yapay zekâ gözlemci</h2>
        <div style={{ fontSize: 13, color: '#9999BB', lineHeight: 1.6, marginBottom: 12 }}>
          Gözlemci bilgisayarında oyun ekranını okur: vuruşlarda iki takımın logosu, alt kartta izlenen takımın logosu, kalan oyuncu/takım sayısı, izlenen oyuncunun kamerası ve &quot;Maç sona erdi&quot; olunca kazanan ekranı kendiliğinden gelir.
          Gözlemci ekranını, oyun görüntüsünün açık olduğu bilgisayarda açın.
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', marginBottom: 12 }}>
          <button className="btn-primary" onClick={openObserver}>Gözlemci ekranını aç</button>
          <span style={{ padding: '6px 12px', borderRadius: 999, fontSize: 12, fontWeight: 700, background: active ? 'rgba(0,199,118,0.15)' : 'rgba(153,153,187,0.12)', color: active ? '#00C776' : '#9999BB' }}>
            {active ? `Okuyucu bağlı${status.username ? ` · ${status.username}` : ''}` : 'Okuyucu bağlı değil'}
          </span>
          {status?.lastSeenAt && <span style={{ fontSize: 12, color: '#75758F' }}>son sinyal {new Date(status.lastSeenAt).toLocaleTimeString('tr-TR')}</span>}
        </div>
        {active && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 8, fontSize: 13 }}>
            <Box label="Kalan oyuncu" value={last.remainingPlayers ?? '—'} />
            <Box label="Kalan takım" value={last.remainingTeams ?? '—'} />
            <Box label="İzlenen oyuncu" value={last.spectatedName || '—'} />
            <Box label="İzlenen takım" value={last.selectedTeamId ? teamName(last.selectedTeamId) : '—'} />
          </div>
        )}
        {status?.finishedAt && <div style={{ marginTop: 10, fontSize: 12, color: 'var(--brand)' }}>&quot;Maç sona erdi&quot; {new Date(status.finishedAt).toLocaleTimeString('tr-TR')} itibarıyla işlendi.</div>}
        <div style={{ marginTop: 12, fontSize: 12, color: '#75758F', lineHeight: 1.6 }}>
          OBS için iki ek katman var (OBS ve Ekranlar → Önizleme → OBS linki listesinden): <b style={{ color: '#C8C8DA' }}>Yapay zekâ: logolu vuruş yazısı</b> oyunun sol üstteki vuruş yazısının üstüne,
          <b style={{ color: '#C8C8DA' }}> Yapay zekâ: izlenen takım kartı</b> alttaki &quot;Team&quot; etiketinin üstüne yerleştirilir. Oyun görüntüsüne OBS&apos;te ~1 sn gecikme verirseniz yazılar tam aynı anda çıkar.
        </div>
      </div>

      <div className="admin-card" style={section}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
          <h2 style={{ ...h2, margin: 0 }}>Yapay zekâ vuruşları {pendingCount ? `(${pendingCount} onay bekliyor)` : ''}</h2>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {[['PENDING', heldCount ? `Bekleyen (${heldCount} puana yazılmadı)` : 'Bekleyen'], ['APPROVED', 'Onaylanan'], ['REJECTED', 'Reddedilen'], ['ALL', 'Hepsi']].map(([k, l]) => (
              <button key={k} className={filter === k ? 'btn-primary' : 'btn-secondary'} style={btnSm} onClick={() => setFilter(k)}>{l}</button>
            ))}
            <button className="btn-secondary" style={btnSm} disabled={!pendingCount || busy} onClick={approveAll}>Bekleyenlerin hepsini onayla</button>
          </div>
        </div>
        <div style={{ fontSize: 12, color: '#75758F', marginBottom: 10 }}>Her vuruş okunduğu an ekrana gelir ve puana işlenir. Yanlışsa &quot;Reddet&quot;: kill puandan düşer, vurulan oyuncu yeniden hayatta sayılır. Elle giriş her zamanki gibi &quot;Puan girişi&quot;nden.</div>
        {shown.length === 0 && <div style={{ fontSize: 13, color: '#9999BB' }}>Bu listede vuruş yok.</div>}
        {shown.map((k) => {
          const rv = REVIEW[k.review] || REVIEW.PENDING
          return (
            <div key={k.id} style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', padding: '10px 0', borderTop: '1px solid rgba(255,255,255,0.06)' }}>
              <span style={{ fontSize: 12, color: '#75758F', width: 64 }}>{new Date(k.createdAt).toLocaleTimeString('tr-TR')}</span>
              <span style={{ flex: 1, minWidth: 240, fontSize: 13 }}>
                <b>{k.killerName || '?'}</b> <span style={{ color: '#9999BB' }}>({teamName(k.killerTeamId)})</span>
                <span style={{ color: '#FF3B3B', margin: '0 8px' }}>vurdu</span>
                <b>{k.victimName || '?'}</b> <span style={{ color: '#9999BB' }}>({teamName(k.victimTeamId)})</span>
                {k.confidence !== null && <span style={{ fontSize: 11, color: '#75758F', marginLeft: 8 }}>güven %{Math.round(k.confidence * 100)}</span>}
              </span>
              <span style={{ fontSize: 12, color: rv.color, fontWeight: 600 }}>{rv.label}{k.reviewedBy ? ` · ${k.reviewedBy}` : ''}</span>
              {(k.review === 'PENDING' || k.review === 'HELD') && (
                <span style={{ display: 'flex', gap: 6 }}>
                  <button className="btn-primary" style={btnSm} disabled={!!busy} onClick={() => act(k, 'approve')}>Onayla</button>
                  <button className="btn-secondary" style={{ ...btnSm, color: '#FF3B6B' }} disabled={!!busy} onClick={() => act(k, 'reject')}>Reddet</button>
                </span>
              )}
              {k.review === 'APPROVED' && (
                <button className="btn-secondary" style={{ ...btnSm, color: '#FF3B6B' }} disabled={!!busy} onClick={() => act(k, 'reject')}>Reddet</button>
              )}
            </div>
          )
        })}
      </div>

      <VisionReport matchId={matchId} />
      <VisionResults matchId={matchId} onChanged={onChanged} />
    </>
  )
}

// 2026-12-15 (a5) — gözlemci güven raporu: kaç vuruş okundu, kaçı onaylandı/reddedildi,
// güven dağılımı. Doğruluk yalnız operatörün karar verdikleri üzerinden hesaplanır.
function VisionReport({ matchId }) {
  const [r, setR] = useState(null)
  const load = useCallback(async () => {
    try { const x = await api.get(`/broadcast/matches/${matchId}/vision/report`); setR(x.data.report) } catch { setR(null) }
  }, [matchId])
  useEffect(() => { load() }, [load])
  if (!r) return null
  const kinds = { KILL: 'Kill', HEADSHOT: 'Kafadan', FINISH: 'Bitirme', GRENADE: 'Bomba', OTHER: 'Diğer' }
  return (
    <div className="admin-card" style={section} data-vision-report>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h2 style={h2}>Gözlemci güven raporu</h2>
        <button className="btn-secondary" style={btnSm} onClick={load}>Yenile</button>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: 8, fontSize: 13 }}>
        <Box label="Okunan vuruş" value={r.total} />
        <Box label="Onaylanan" value={r.approved} />
        <Box label="Reddedilen" value={r.rejected} />
        <Box label="Karar bekleyen" value={r.pending} />
        <Box label="Belirsiz (puana yazılmadı)" value={`${r.heldOpen} açık · ${r.heldApproved} onay · ${r.heldRejected} red`} />
        <Box label="Doğruluk (karar verilenler)" value={r.accuracy == null ? '—' : `%${String(r.accuracy).replace('.', ',')}`} />
        <Box label="Ortalama güven" value={r.confidence.avg == null ? '—' : `%${String(r.confidence.avg).replace('.', ',')}`} />
        <Box label="En düşük güven" value={r.confidence.min == null ? '—' : `%${String(r.confidence.min).replace('.', ',')}`} />
      </div>
      <div style={{ fontSize: 12, color: '#9999BB', marginTop: 10 }}>
        Güven dağılımı: {Object.entries(r.confidence.buckets).map(([k, v]) => `${k}: ${v}`).join(' · ')}
        {Object.keys(r.byKind).length > 0 && <> · Tür: {Object.entries(r.byKind).map(([k, v]) => `${kinds[k] || k} ${v}`).join(', ')}</>}
      </div>
      <div style={{ fontSize: 11, color: '#75758F', marginTop: 6 }}>Doğruluk, operatörün onayladığı/reddettiği vuruşlar üzerinden hesaplanır; karar verilmemiş vuruşlar sayılmaz.</div>
    </div>
  )
}

// 2026-12-15 (a1) — maç sonu sonuç tablosu. Gözlemci tabloyu okursa (Gözlemci ekranı →
// "Sonuç tablosunu oku") ya da burada elle yapıştırılırsa ÖNERİ olarak kaydedilir.
// "Uygula" yalnız BOŞ sıraları yazar; elle girilmiş sıra korunur. Kill farkı yalnız gösterilir.
function VisionResults({ matchId, onChanged }) {
  const [res, setRes] = useState(null)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const load = useCallback(async () => {
    try { const x = await api.get(`/broadcast/matches/${matchId}/vision/results`); setRes(x.data.results) } catch { setRes(null) }
  }, [matchId])
  useEffect(() => { load() }, [load])
  const submit = async () => {
    const rows = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => {
      const p = l.split(/[;\t]/).map((x) => x.trim())
      const slot = /^#?\d+$/.test(p[1] || '') ? Number(p[1].replace('#', '')) : undefined
      return { placement: Number(p[0]), slotNo: slot, teamName: slot ? undefined : p[1], kills: p[2] !== undefined && p[2] !== '' ? Number(p[2]) : undefined }
    })
    if (!rows.length) return toast.error('Satır girin')
    setBusy(true)
    try {
      const x = await api.post(`/broadcast/matches/${matchId}/vision/results`, { rows })
      toast.success(`${x.data.resolved.length} satır eşlendi${x.data.unresolved.length ? `, ${x.data.unresolved.length} eşlenemedi` : ''}`)
      setText('')
      load()
    } catch (e) { toast.error(e.response?.data?.message || 'Gönderilemedi') }
    setBusy(false)
  }
  const apply = async () => {
    if (!window.confirm('Okunan sıralar, sırası BOŞ olan takımlara yazılacak (elle girilmiş sıralar korunur). Devam edilsin mi?')) return
    setBusy(true)
    try {
      const x = await api.post(`/broadcast/matches/${matchId}/vision/results/${res.eventId}/apply`)
      toast.success(`${x.data.applied.length} sıra yazıldı, ${x.data.skipped.length} atlandı`)
      load(); onChanged?.()
    } catch (e) { toast.error(e.response?.data?.message || 'Uygulanamadı') }
    setBusy(false)
  }
  return (
    <div className="admin-card" style={section} data-vision-results>
      <h2 style={h2}>Maç sonu sonuç tablosu (öneri)</h2>
      <div style={{ fontSize: 12, color: '#9999BB', marginBottom: 10, lineHeight: 1.6 }}>
        Oyunun maç sonu tablosundan okunan sıralar burada öneri olarak bekler; &quot;Uygula&quot; yalnız sırası henüz girilmemiş takımlara yazar. Elle de girebilirsiniz: her satır <code>sıra; takım numarası ya da adı; kill</code> (kill isteğe bağlı).
      </div>
      {res ? (
        <div style={{ marginBottom: 12 }}>
          <div style={{ fontSize: 12, color: '#75758F', marginBottom: 6 }}>{new Date(res.createdAt).toLocaleTimeString('tr-TR')} · {res.readBy ? `gönderen ${res.readBy}` : 'gözlemci'} {res.applied ? '· UYGULANDI' : ''}</div>
          {(res.resolved || []).map((row) => (
            <div key={row.teamId} style={{ display: 'flex', gap: 10, fontSize: 13, padding: '3px 0' }}>
              <b style={{ width: 30 }}>{row.placement}.</b>
              <span style={{ flex: 1 }}>{row.teamName}</span>
              {row.currentPlacement != null && <span style={{ color: row.currentPlacement === row.placement ? '#00C776' : '#F6C400' }}>şu an {row.currentPlacement}.</span>}
              {row.killsDiffer && <span style={{ color: '#F6C400' }}>kill okunan {row.kills} · kayıtlı {row.currentKills}</span>}
            </div>
          ))}
          {(res.unresolved || []).map((u, i) => (
            <div key={i} style={{ fontSize: 12, color: '#FF3B6B' }}>Eşlenemedi: {u.placement}. {u.teamName || (u.slotNo ? `#${u.slotNo}` : '?')} — {u.why}</div>
          ))}
          {!res.applied && <button className="btn-primary" data-apply-results style={{ ...btnSm, marginTop: 8 }} disabled={busy || !(res.resolved || []).length} onClick={apply}>Uygula (yalnız boş sıralar)</button>}
        </div>
      ) : <div style={{ fontSize: 13, color: '#9999BB', marginBottom: 10 }}>Henüz okunan tablo yok.</div>}
      <textarea className="input" data-results-text rows={4} value={text} onChange={(e) => setText(e.target.value)} placeholder={'1; 7; 12\n2; Ege Vipers; 9'} style={{ width: '100%', fontFamily: 'monospace', fontSize: 12 }} />
      <button className="btn-secondary" style={{ ...btnSm, marginTop: 6 }} disabled={busy || !text.trim()} onClick={submit}>Öneri olarak kaydet</button>
    </div>
  )
}

function Box({ label, value }) {
  return (
    <div style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.06)', borderRadius: 8, padding: 10 }}>
      <div style={{ fontSize: 11, color: '#75758F' }}>{label}</div>
      <div style={{ fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{value}</div>
    </div>
  )
}
