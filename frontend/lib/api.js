// 4WOS panel istemcisi. Oturum yalnız httpOnly çerezde (accessToken); tarayıcıda token tutulmaz.
// 401 gelirse giriş sayfasına dönülür. OBS ekranları bu istemciyi değil lib/broadcastApi.js'i kullanır.
import axios from 'axios'

export const API_URL = (typeof window !== 'undefined' && window.__APP_API_URL) || process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5100'

const api = axios.create({
  baseURL: `${API_URL}/api`,
  withCredentials: true,
  headers: { 'X-Requested-With': 'XMLHttpRequest', 'X-CSRF-Protection': '1' },
})

const USER_KEY = 'wos_user'

api.interceptors.response.use(
  (res) => res,
  (err) => {
    const url = err.config?.url || ''
    if (err.response?.status === 401 && typeof window !== 'undefined' && !/\/auth\/(login|me)$/.test(url)) {
      clearAuth()
      if (!window.location.pathname.startsWith('/giris')) {
        const next = encodeURIComponent(window.location.pathname + window.location.search)
        window.location.href = `/giris?next=${next}`
      }
    }
    return Promise.reject(err)
  }
)

export default api

// Arayüzün ilk çizimi için hafif profil önbelleği. Yetki kararı değildir; sunucu her istekte çerezi doğrular.
export const getUser = () => {
  if (typeof window === 'undefined') return null
  try { return JSON.parse(localStorage.getItem(USER_KEY) || 'null') } catch { return null }
}

export const setAuth = (_token, user) => {
  if (typeof window === 'undefined' || !user) return
  try { localStorage.setItem(USER_KEY, JSON.stringify(user)) } catch {}
  window.dispatchEvent(new Event('wos-user-updated'))
}

export const clearAuth = () => {
  if (typeof window === 'undefined') return
  try { localStorage.removeItem(USER_KEY) } catch {}
}

export const login = async (loginValue, password) => {
  const r = await api.post('/auth/login', { login: loginValue, password })
  setAuth(null, r.data.user)
  return r.data.user
}

export const logout = async (everywhere = false) => {
  try { await api.post(everywhere ? '/auth/logout-all' : '/auth/logout') } catch {}
  clearAuth()
}

// Sunucudan güncel kullanıcı; oturum yoksa null.
export const fetchCurrentUser = async () => {
  try {
    const r = await api.get('/auth/me')
    if (r.data?.user) { setAuth(null, r.data.user); return r.data.user }
  } catch {}
  clearAuth()
  return null
}

export const ROLE_LABELS = {
  SUPER_ADMIN: 'Şirket sahibi',
  ADMIN: 'Yönetici',
  BROADCAST_OPERATOR: 'Yayın operatörü',
  SCORE_MANAGER: 'Skor sorumlusu',
  USER: 'Ekip üyesi (izinle)',
}
export const PANEL_ROLES = ['SUPER_ADMIN', 'ADMIN', 'BROADCAST_OPERATOR', 'SCORE_MANAGER']
export const MANAGER_ROLES = ['SUPER_ADMIN', 'ADMIN']
export const isAdmin = () => PANEL_ROLES.includes(getUser()?.role)
export const isManager = (u = getUser()) => MANAGER_ROLES.includes(u?.role)
