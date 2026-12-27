import { useEffect, useState } from 'react'
import { getUser } from '../lib/api'

// Önbellekteki kullanıcıyı ilk çizimden SONRA okur (sunucu/tarayıcı çizimi uyuşsun).
// undefined = henüz bilinmiyor, null = giriş yok, nesne = kullanıcı.
export default function useCachedUser() {
  const [user, setUser] = useState(undefined)
  useEffect(() => {
    const sync = () => setUser(getUser() || null)
    sync()
    window.addEventListener('wos-user-updated', sync)
    return () => window.removeEventListener('wos-user-updated', sync)
  }, [])
  return user
}
