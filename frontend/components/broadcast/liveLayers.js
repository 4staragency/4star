import { useEffect, useState } from 'react'

// 2026-12-19 — canlı ekran katmanları. Anahtar ve varsayılanlar backend/lib/broadcastLayers.js ile AYNI.
export const DEFAULT_LAYERS = {
  leaderboard: true, killfeed: true, events: true, camera: true, sponsor: true,
  endgame: false, board: false, map: false, replay: false,
  caster: false, // 2026-12-21 yorumcu isim bandı (B5)
  ticker: true, poll: true, // 2026-12-22 kayan şerit / ekrandaki anket (içerik yoksa görünmez)
  playercard: false, // 2026-12-22 (B2): seçili oyuncunun kartı
}
export const COVERS = ['board', 'map', 'replay'] // ekranın tamamını kullananlar
export const SPONSOR_PLACEMENTS = ['live-lower-third', 'lower-third']

export function parseLayers(liveState) {
  let o = {}
  try { o = JSON.parse(liveState?.layersJson || '{}') || {} } catch { o = {} }
  return Object.fromEntries(Object.entries(DEFAULT_LAYERS).map(([k, d]) => [k, typeof o[k] === 'boolean' ? o[k] : d]))
}

// Açılıp kapanan katman. Kapanırken çıkış animasyonu bitene kadar ekranda kalır, sonra kaldırılır.
// keep: kapalıyken de bağlı (görünmez) kalır — kill akışı yeniden bağlanınca eski vuruşları
// baştan oynatıyordu. Animasyon stilleri: wos-theme.css "Canlı ekran katmanları".
const OUT_MS = 420
export function Layer({ name, show, from = 'fade', keep = false, children }) {
  const [mounted, setMounted] = useState(show)
  useEffect(() => {
    if (show) { setMounted(true); return undefined }
    const t = setTimeout(() => setMounted(false), OUT_MS)
    return () => clearTimeout(t)
  }, [show])
  const state = show ? 'in' : mounted ? 'out' : 'idle'
  if (state === 'idle' && !keep) return null
  return <div className={`wos-layer wos-layer--${from}`} data-wos-layer={name} data-state={state}>{children}</div>
}
