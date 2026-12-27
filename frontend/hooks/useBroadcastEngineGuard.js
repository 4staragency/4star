import { useState, useEffect } from 'react'
import { useRouter } from 'next/router'
import api, { fetchCurrentUser, PANEL_ROLES } from '../lib/api'

// Yayın paneli koruması: yayın rolleri doğrudan girer; "Ekip üyesi (izinle)" hesabı ise
// bu turnuvada en az bir yayın izni varsa girer (izinler: Yönetim → Operatör ekibi).
export default function useBroadcastEngineGuard(tournamentId) {
  const router = useRouter()
  const [authorized, setAuthorized] = useState(false)

  useEffect(() => {
    if (!tournamentId) return undefined
    let cancelled = false
    fetchCurrentUser().then(async (u) => {
      if (cancelled) return
      if (!u) { router.replace(`/giris?next=${encodeURIComponent(router.asPath)}`); return }
      if (PANEL_ROLES.includes(u.role)) { setAuthorized(true); return }
      try {
        const r = await api.get(`/broadcast/tournaments/${tournamentId}/my-permissions`)
        if (!cancelled && (r.data.permissions?.length || 0) > 0) setAuthorized(true)
        else if (!cancelled) router.replace('/panel')
      } catch {
        if (!cancelled) router.replace('/panel')
      }
    })
    return () => { cancelled = true }
  }, [tournamentId, router])

  return authorized
}
