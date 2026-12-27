import { useEffect, useState } from 'react'
import { useRouter } from 'next/router'
import { fetchCurrentUser } from '../lib/api'

// Panel sayfası koruması: oturum yoksa girişe, rol yetmiyorsa panel ana sayfasına yönlendirir.
// roles verilmezse oturum açmış her hesap girer (sayfa içi yetki sunucuda denetlenir).
export default function usePanelGuard(roles = null) {
  const router = useRouter()
  const [user, setUser] = useState(null)
  const key = roles ? roles.join(',') : ''

  useEffect(() => {
    let alive = true
    fetchCurrentUser().then((u) => {
      if (!alive) return
      if (!u) { router.replace(`/giris?next=${encodeURIComponent(router.asPath)}`); return }
      if (roles && !roles.includes(u.role)) { router.replace('/panel'); return }
      setUser(u)
    })
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  return user
}
