// 4STAR site paneli istemcisi. Oturum yalnız httpOnly çerezde; istekler bu uygulamanın /api yolundan sunucuya iletilir.
import axios from 'axios'

const api = axios.create({
  baseURL: '/api',
  withCredentials: true,
  headers: { 'X-Requested-With': 'XMLHttpRequest', 'X-CSRF-Protection': '1' },
})

api.interceptors.response.use(
  (res) => res,
  (err) => {
    const url = err.config?.url || ''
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
