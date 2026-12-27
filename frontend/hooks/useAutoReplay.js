import { useEffect, useRef } from 'react'
import { io } from 'socket.io-client'
import toast from 'react-hot-toast'

const SOCKET_URL = (typeof window !== 'undefined' && window.__APP_SOCKET_URL) || process.env.NEXT_PUBLIC_SOCKET_URL || 'http://localhost:5100'

// 2026-12-22 (C2) — otomatik yönetmen seri öldürme gördüğünde sunucu `obs:replay-save` yayınlar;
// panel OBS'e bağlıysa OBS'in Tekrar Arabelleği kaydedilir. Sunucu OBS'e doğrudan ulaşamaz
// (OBS operatörün bilgisayarında), bu yüzden kayıt paneldeki bağlantıdan yapılır.
// Dinlemek için panelin önizleme anahtarı kullanılır (LivePreviewPanel üretir, sessionStorage'da).
export default function useAutoReplay(tournamentId, obs) {
  const obsRef = useRef(obs)
  obsRef.current = obs
  const connected = !!obs?.connected
  useEffect(() => {
    if (!tournamentId || !connected || typeof window === 'undefined') return undefined
    let token = null
    try { token = JSON.parse(sessionStorage.getItem(`wos-preview-token-${tournamentId}`) || 'null')?.token || null } catch { token = null }
    if (!token) return undefined
    const s = io(`${SOCKET_URL}/broadcast`, { query: { token, scene: 'panel' }, transports: ['websocket', 'polling'] })
    s.on('obs:replay-save', async (p) => {
      const ok = await obsRef.current?.saveReplay?.()
      if (ok) toast.success(`${p?.count || 3} seri vuruş: OBS tekrar kaydı alındı`)
      else toast.error('OBS tekrar kaydı alınamadı (OBS’te Tekrar Arabelleği açık mı?)')
    })
    return () => { s.disconnect() }
  }, [tournamentId, connected])
}
