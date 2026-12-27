// 2026-12-15 (e4, kullanıcı seçimi) — yayın motorundaki kayıtsız (misafir) takımı siteye bağlama daveti.
// Organizatör kadro panelinden "Siteye davet et" ile link üretir (7 gün). Takımın sahibi ya da kaptanı
// burada kendi site takımını seçip kabul eder; bu turnuvanın yayın kayıtları o takıma bağlanır
// (puanlar/olaylar korunur). Site takımı bu turnuvanın yayınında zaten varsa bağlanamaz.
import { useEffect, useState } from 'react'
import { useRouter } from 'next/router'
import Link from 'next/link'
import SEOMeta from '../../components/SEOMeta'
import api from '../../lib/api'
import useCachedUser from '../../hooks/useCachedUser'
import { resolveImg } from '../../components/broadcast-engine/styles'

export default function BroadcastInvitePage() {
  const router = useRouter()
  const { token } = router.query
  const user = useCachedUser()
  const [state, setState] = useState({ loading: true })
  const [teamId, setTeamId] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(null)

  useEffect(() => {
    if (!token) return
    api.get(`/broadcast/invite/${encodeURIComponent(token)}`)
      .then((r) => {
        setState({ loading: false, invite: r.data.invite, myTeams: r.data.myTeams })
        if (r.data.myTeams?.length === 1) setTeamId(r.data.myTeams[0].id)
      })
      .catch((e) => setState({ loading: false, error: e?.response?.data?.message || 'Davet açılamadı.' }))
  }, [token, user?.id])

  const accept = async () => {
    if (!teamId) return
    setBusy(true)
    try {
      const r = await api.post(`/broadcast/invite/${encodeURIComponent(token)}/accept`, { teamId })
      setDone(r.data)
    } catch (e) {
      setState((s) => ({ ...s, actionError: e?.response?.data?.message || 'Bağlanamadı' }))
    }
    setBusy(false)
  }

  const goLogin = () => {
    try { sessionStorage.setItem('wos-login-next', router.asPath) } catch { /* depolama kapalı */ }
    router.push(`/auth/login?next=${encodeURIComponent(router.asPath)}`)
  }

  const inv = state.invite
  return (
    <>
      <SEOMeta title="Yayın takımı daveti" description="Turnuva yayınındaki takımı site takımına bağla." />
      <main style={{ maxWidth: 560, margin: '0 auto', padding: '32px 16px 60px', minHeight: '70vh' }}>
        {state.loading && <p style={{ color: '#8E8EA8' }}>Yükleniyor…</p>}
        {state.error && (
          <div className="card" style={{ padding: 24, textAlign: 'center' }}>
            <h1 style={{ fontSize: 20, color: '#fff', marginBottom: 8 }}>Davet geçersiz</h1>
            <p style={{ color: '#C8C8DC', fontSize: 14 }}>{state.error}</p>
            <Link href="/" className="btn-secondary" style={{ display: 'inline-block', marginTop: 16 }}>Ana sayfaya dön</Link>
          </div>
        )}
        {inv && !done && (
          <div className="card" style={{ padding: 24 }} data-invite-card>
            <p style={{ fontSize: 12, color: '#8E8EA8', letterSpacing: 1, textTransform: 'uppercase' }}>Yayın takımı daveti</p>
            <div style={{ display: 'flex', alignItems: 'center', gap: 14, margin: '12px 0' }}>
              {inv.logo && <img src={resolveImg(inv.logo)} alt="" style={{ width: 56, height: 56, objectFit: 'contain' }} />}
              <div>
                <h1 style={{ fontSize: 22, color: '#fff', fontWeight: 800 }}>{inv.teamName}{inv.tag ? ` (${inv.tag})` : ''}</h1>
                <p style={{ color: '#C8C8DC', fontSize: 13 }}>{inv.tournamentName} · {inv.matchCount} maç</p>
              </div>
            </div>
            <p style={{ color: '#C8C8DC', fontSize: 14, lineHeight: 1.6 }}>
              Bu takım turnuva yayınında siteye kayıtsız olarak oynadı. Kendi site takımına bağlarsan bu turnuvadaki yayın kayıtları (puanlar, kill sayıları) takımının adına görünür. Yalnız takımın sahibi ya da kaptanı bağlayabilir.
            </p>
            <p style={{ color: '#8E8EA8', fontSize: 12, marginTop: 6 }}>Davetin son günü: {new Date(inv.expiresAt).toLocaleDateString('tr-TR')}</p>

            {user === null || state.myTeams === null ? (
              <button type="button" className="btn-primary" style={{ marginTop: 16 }} onClick={goLogin}>Giriş yap ve devam et</button>
            ) : !state.myTeams?.length ? (
              <p style={{ color: 'var(--brand)', fontSize: 14, marginTop: 16 }}>Sahibi ya da kaptanı olduğun bir takım yok. Önce bir takım kur ya da takımının sahibine bu linki gönder.</p>
            ) : (
              <div style={{ marginTop: 16 }}>
                <label htmlFor="wos-invite-team" style={{ fontSize: 13, color: '#C8C8DC', display: 'block', marginBottom: 6 }}>Hangi takımına bağlansın?</label>
                <select id="wos-invite-team" className="input" data-invite-team value={teamId} onChange={(e) => setTeamId(e.target.value)} style={{ width: '100%' }}>
                  <option value="">Takım seç…</option>
                  {state.myTeams.map((t) => <option key={t.id} value={t.id}>{t.name}{t.tag ? ` (${t.tag})` : ''} — {t.role === 'OWNER' ? 'sahibi' : 'kaptan'}</option>)}
                </select>
                {state.actionError && <p style={{ color: '#F87171', fontSize: 13, marginTop: 8 }}>{state.actionError}</p>}
                <button type="button" className="btn-primary" data-invite-accept style={{ marginTop: 12, width: '100%' }} disabled={!teamId || busy} onClick={accept}>{busy ? 'Bağlanıyor…' : 'Takımıma bağla'}</button>
              </div>
            )}
          </div>
        )}
        {done && (
          <div className="card" style={{ padding: 24, textAlign: 'center' }} data-invite-done>
            <h1 style={{ fontSize: 20, color: '#fff', marginBottom: 8 }}>Bağlandı</h1>
            <p style={{ color: '#C8C8DC', fontSize: 14 }}>&quot;{done.guestName}&quot; artık {done.teamName} takımının yayın kaydı ({done.matchRows} maç).</p>
            <Link href="/" className="btn-secondary" style={{ display: 'inline-block', marginTop: 16 }}>Ana sayfaya dön</Link>
          </div>
        )}
      </main>
    </>
  )
}
