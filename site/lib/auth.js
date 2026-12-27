// Site üyeliği: oturum httpOnly çerezde (wos_uye); burada yalnız üyenin herkese açık bilgisi tutulur.
import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { clientGet, clientPost } from './api'

const AuthCtx = createContext({ member: null, ready: false, setMember: () => {}, refresh: async () => {}, logout: async () => {} })

export function AuthProvider({ children }) {
  const [member, setMember] = useState(null)
  const [ready, setReady] = useState(false)
  const refresh = useCallback(async () => {
    try { const r = await clientGet('/hesap/me'); setMember(r.member || null) } catch { setMember(null) }
    setReady(true)
  }, [])
  const logout = useCallback(async () => {
    try { await clientPost('/hesap/logout') } catch { /* çerez yine de süresi dolunca geçersiz */ }
    setMember(null)
  }, [])
  useEffect(() => { refresh() }, [refresh])
  return <AuthCtx.Provider value={{ member, ready, setMember, refresh, logout }}>{children}</AuthCtx.Provider>
}

export const useAuth = () => useContext(AuthCtx)

// Yalnız site içi yollara geri dön (açık yönlendirme olmasın)
export const safeNext = (n) => (typeof n === 'string' && /^\/(?!\/)[\w\-/?=&#%.]*$/.test(n) ? n : '/hesabim')
