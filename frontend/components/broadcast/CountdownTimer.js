import { useState, useEffect } from 'react'

function formatMMSS(totalSeconds) {
  const s = Math.max(0, totalSeconds | 0)
  const mm = String(Math.floor(s / 60)).padStart(2, '0')
  const ss = String(s % 60).padStart(2, '0')
  return `${mm}:${ss}`
}

// MM:SS formatı; 10 saniye altında pulse animasyonu (PDF Faz 7 kuralı).
//
// Aşama 6 — sunucu artık saniyede bir emit ATMIYOR, sadece bir hedef zaman
// (endsAt, ISO string) yayınlıyor. endsAt verilmişse kalan süre burada yerel
// bir setInterval ile hesaplanır (soket trafiği yok, OBS yenilense bile REST
// üzerinden gelen endsAt'ten doğru devam eder). endsAt yoksa (eski davranış/
// elle set edilmiş sabit değer) düz `seconds` prop'u statik gösterilir.
export default function CountdownTimer({ seconds = 0, endsAt = null, fontSize = 64 }) {
  const [tick, setTick] = useState(() => (endsAt ? Math.round((new Date(endsAt).getTime() - Date.now()) / 1000) : seconds))

  useEffect(() => {
    if (!endsAt) { setTick(seconds); return undefined }
    const compute = () => Math.round((new Date(endsAt).getTime() - Date.now()) / 1000)
    setTick(compute())
    const interval = setInterval(() => setTick(compute()), 1000)
    return () => clearInterval(interval)
  }, [endsAt, seconds])

  return (
    <div
      className={`wos-heading ${tick > 0 && tick <= 10 ? 'wos-countdown-pulse' : ''}`}
      style={{ fontSize, color: 'var(--wos-white)' }}
    >
      {formatMMSS(tick)}
    </div>
  )
}
