import { useState, useEffect, useRef, useCallback } from 'react'
import OBSWebSocket from 'obs-websocket-js'

const STORAGE_KEY = 'wos_obs_ws_config'

export function getObsConfig() {
  if (typeof window === 'undefined') return null
  try { return JSON.parse(window.localStorage.getItem(STORAGE_KEY) || 'null') } catch { return null }
}
export function setObsConfig(config) {
  if (typeof window === 'undefined') return
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(config))
}

// Aşama 11 — OBS WebSocket v5 entegrasyonu (PDF Faz 14, "Pro Max" seviyesi —
// PDF'in kendisi bunu MVP dışı bırakmıştı). Bilinçli mimari karar: bağlantı
// TARAYICIDAN admin'in kendi bilgisayarındaki OBS'e kurulur (genelde
// ws://localhost:4455) — backend sunucusu admin'in LAN'ındaki/localhost'undaki
// OBS'e hiçbir zaman ulaşamaz, bu yüzden bağlantı sunucu tarafında OLAMAZ ve
// backend'e hiç dokunulmadı.
//
// DOĞRULAMA NOTU: Bu kod gerçek bir OBS örneğine karşı TEST EDİLEMEDİ (bu
// ortamda OBS çalıştırmak mümkün değil) — obs-websocket-js v5 (OBS 28+'ın
// yerleşik WebSocket sunucu protokolü) API'sine göre yazıldı. İlk gerçek
// kullanımda (admin kendi OBS'iyle) doğrulanmalı.
export default function useObsWebSocket() {
  const obsRef = useRef(null)
  const [connected, setConnected] = useState(false)
  const [error, setError] = useState(null)

  const connect = useCallback(async (config) => {
    setError(null)
    try {
      const obs = new OBSWebSocket()
      await obs.connect(`ws://${config.host}:${config.port}`, config.password || undefined)
      obs.on('ConnectionClosed', () => setConnected(false))
      obsRef.current = obs
      setConnected(true)
      setObsConfig(config)
    } catch (e) {
      setError(e?.message || 'OBS WebSocket bağlantısı kurulamadı')
      setConnected(false)
    }
  }, [])

  const disconnect = useCallback(() => {
    obsRef.current?.disconnect()
    obsRef.current = null
    setConnected(false)
  }, [])

  const switchScene = useCallback(async (sceneName) => {
    if (!obsRef.current || !connected || !sceneName) return
    try {
      await obsRef.current.call('SetCurrentProgramScene', { sceneName })
    } catch (e) {
      console.error('OBS sahne değişimi başarısız:', e?.message)
    }
  }, [connected])

  // 2026-12-22 (C2) — OBS Tekrar Arabelleği (Replay Buffer) açıksa son saniyeleri dosyaya kaydeder
  const saveReplay = useCallback(async () => {
    if (!obsRef.current || !connected) return false
    try { await obsRef.current.call('SaveReplayBuffer'); return true } catch (e) { console.error('OBS tekrar kaydı başarısız:', e?.message); return false }
  }, [connected])

  useEffect(() => () => { obsRef.current?.disconnect() }, [])

  // 2026-12-22 (E2) — sağlık kartı: OBS kare hızı, atlanan kareler, yayın/kayıt durumu (salt okunur)
  const getStats = useCallback(async () => {
    if (!obsRef.current) return null
    try {
      const [st, sm] = await Promise.all([obsRef.current.call('GetStats'), obsRef.current.call('GetStreamStatus').catch(() => null)])
      return { fps: st.activeFps, renderSkipped: st.renderSkippedFrames, renderTotal: st.renderTotalFrames, outputSkipped: st.outputSkippedFrames, outputTotal: st.outputTotalFrames, cpu: st.cpuUsage, streaming: !!sm?.outputActive, streamSkipped: sm?.outputSkippedFrames ?? null, streamTotal: sm?.outputTotalFrames ?? null }
    } catch { return null }
  }, [])

  return { connected, error, connect, disconnect, switchScene, saveReplay, getStats }
}
