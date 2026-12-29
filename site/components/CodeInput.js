import { useEffect, useState } from 'react'

// 6 haneli e-posta kodu alanı (2026-12-29). Tek alan: yapıştırma, otomatik doldurma (one-time-code) ve
// ekran okuyucularla sorunsuz çalışır; yalnız rakam kabul eder.
export default function CodeInput({ value, onChange, autoFocus, disabled, id = 'kod' }) {
  return (
    <input
      id={id}
      className="input code-input"
      inputMode="numeric"
      autoComplete="one-time-code"
      pattern="[0-9]*"
      maxLength={6}
      placeholder="••••••"
      aria-label="6 haneli doğrulama kodu"
      autoFocus={autoFocus}
      disabled={disabled}
      value={value}
      onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 6))}
    />
  )
}

// Yeniden gönderme için geri sayım (saniye)
export function useCountdown(initial = 0) {
  const [left, setLeft] = useState(initial)
  useEffect(() => {
    if (left <= 0) return undefined
    const t = setTimeout(() => setLeft((s) => s - 1), 1000)
    return () => clearTimeout(t)
  }, [left])
  return [left, setLeft]
}
