import { useEffect, useRef, useState } from 'react'

// 4 dikey bar: alive yeşil, knocked pembe, eliminated gri/siyah (PDF Faz 8/9).
// 2026-12-14 animasyon: yerdeki (knocked) çubuk yanıp söner (CSS), canlı sayısı
// düşünce sönen çubuk kısa bir beyaz parlamayla kapanır.
export default function AliveBars({ aliveCount = 4, knockedCount = 0, eliminatedCount = 0, total = 4, height = 14, width = 5, gap = 2 }) {
  const prevAlive = useRef(aliveCount)
  const [dying, setDying] = useState(null) // { from, to, at }

  useEffect(() => {
    const before = prevAlive.current
    prevAlive.current = aliveCount
    if (before == null || aliveCount >= before) return undefined
    setDying({ from: aliveCount, to: before })
    const t = setTimeout(() => setDying(null), 700)
    return () => clearTimeout(t)
  }, [aliveCount])

  const bars = []
  for (let i = 0; i < total; i++) {
    let cls = 'wos-bar-eliminated'
    if (i < aliveCount) cls = 'wos-bar-alive'
    else if (i < aliveCount + knockedCount) cls = 'wos-bar-knocked'
    if (dying && i >= dying.from && i < dying.to && cls === 'wos-bar-eliminated') cls += ' wos-bar-die'
    bars.push(cls)
  }
  return (
    <div style={{ display: 'flex', gap }}>
      {bars.map((cls, i) => (
        <div key={i} className={cls} style={{ width, height, borderRadius: 1 }} />
      ))}
    </div>
  )
}
