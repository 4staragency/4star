// 4STAR site paneli istemcisi. Oturum yalnız httpOnly çerezde; istekler bu uygulamanın /api yolundan sunucuya iletilir.
import axios from 'axios'

const api = axios.create({
  baseURL: '/api',
  withCredentials: true,
  headers: { 'X-Requested-With': 'XMLHttpRequest', 'X-CSRF-Protection': '1' },
})

// 2026-12-29 — hassas işlemde sunucu "needReauth" derse şifre penceresi açılır, onaylanınca istek yinelenir
let reauthHandler = null
export const setReauthHandler = (fn) => { reauthHandler = fn }
// Panelin kendiliğinden yaptığı yenilemeler oturum süresini uzatmaz
export const BG = { headers: { 'X-Arka-Plan': '1' } }

api.interceptors.response.use(
  (res) => res,
  async (err) => {
    const url = err.config?.url || ''
    if (err.response?.status === 403 && err.response?.data?.needReauth && reauthHandler && err.config && !err.config._reauthed) {
      const ok = await reauthHandler()
      if (ok) return api.request({ ...err.config, _reauthed: true })
    }
    if (err.response?.status === 401 && err.response?.data?.sessionEnded && typeof window !== 'undefined') {
      try { sessionStorage.setItem('wos_oturum_mesaji', err.response.data.message || '') } catch { /* yok */ }
    }
    if (err.response?.status === 401 && typeof window !== 'undefined' && !/\/auth\/(login|me)$/.test(url) && !window.location.pathname.startsWith('/giris')) {
      window.location.href = `/giris?next=${encodeURIComponent(window.location.pathname + window.location.search)}`
    }
    return Promise.reject(err)
  }
)

export default api

export const ROLE_LABELS = { SUPER_ADMIN: 'Şirket sahibi', ADMIN: 'Yönetici' }
export const MANAGER_ROLES = ['SUPER_ADMIN', 'ADMIN']

export const login = async (loginValue, password) => (await api.post('/auth/login', { login: loginValue, password })).data.user
export const logout = async () => { try { await api.post('/auth/logout') } catch { /* zaten kapalı */ } }
export const fetchCurrentUser = async () => { try { return (await api.get('/auth/me')).data?.user || null } catch { return null } }
