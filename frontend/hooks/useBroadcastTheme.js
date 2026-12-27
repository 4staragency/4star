import { useEffect } from 'react'

const API_URL = (typeof window !== 'undefined' && window.__APP_API_URL) || process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5100'
const resolveUrl = (src) => (src ? (src.startsWith('http') ? src : `${API_URL}${src}`) : null)

// Denetim (Faz 1/3) — BroadcastTheme DB satırı zaten backend'den geliyordu
// (state.theme, bkz. lib/broadcastRealtime.js buildLiveStatePayload) ama hiçbir
// overlay bileşeni tüketmiyordu; renkler wos-theme.css'teki statik :root
// değerlerinde sabit kalıyordu. Bu hook, turnuvaya özel tema varsa CSS custom
// property'lerini ÜZERİNE YAZAR — tema yoksa/eksikse dokunmaz, statik
// varsayılanlar (wos-theme.css) fallback olarak kalır, kırılma riski yok.
// 2026-12-22 (A3) — Kurumsal paket: `brand` (yalnız açık + paket uygunsa payload'da gelir)
// marka renginı (--wos-brand, sahnelerde var(--wos-brand, var(--brand))) ve yazı tiplerini değiştirir.
const FONT_CSS = {
  'Brand Display': "'Brand Display', 'Rajdhani', sans-serif", Rajdhani: "'Rajdhani', sans-serif", Inter: "'Inter', sans-serif",
  'Bebas Neue': "'wosname-bebas-neue', sans-serif", 'Russo One': "'wosname-russo-one', sans-serif", 'Chakra Petch': "'wosname-chakra-petch', sans-serif",
  'Exo 2': "'wosname-exo-2', sans-serif", 'Black Ops One': "'wosname-black-ops-one', sans-serif", Audiowide: "'wosname-audiowide', sans-serif",
}
function useBrand(brand) {
  useEffect(() => {
    if (!brand) return undefined
    const root = document.documentElement
    const o = {
      '--wos-brand': brand.primary, '--wos-brand-dark': brand.dark, '--wos-brand-light': brand.primary ? `color-mix(in srgb, ${brand.primary} 72%, #ffffff)` : null, '--wos-red': brand.primary, '--wos-red-dark': brand.dark, '--wos-gold': brand.primary, '--wos-gold-light': brand.primary ? `color-mix(in srgb, ${brand.primary} 72%, #ffffff)` : null,
      '--wos-highlight-yellow': brand.accent, '--wos-black': brand.panel,
      '--wos-font-display': FONT_CSS[brand.font], '--wos-font-heading': FONT_CSS[brand.font], '--wos-font-body': FONT_CSS[brand.bodyFont],
    }
    const applied = []
    for (const [k, v] of Object.entries(o)) { if (v) { root.style.setProperty(k, v); applied.push(k) } }
    return () => applied.forEach((k) => root.style.removeProperty(k))
  }, [brand?.primary, brand?.dark, brand?.accent, brand?.panel, brand?.font, brand?.bodyFont]) // eslint-disable-line react-hooks/exhaustive-deps
}

export default function useBroadcastTheme(theme, brand = null) {
  useBrand(brand)
  useEffect(() => {
    const root = document.documentElement
    if (!theme) return undefined

    const overrides = {
      '--wos-red': theme.primaryColor,
      '--wos-red-dark': theme.primaryDark,
      '--wos-black': theme.backgroundColor,
      '--wos-highlight-yellow': theme.accentColor,
    }
    if (theme.fontFamily) {
      overrides['--wos-font-heading'] = theme.fontFamily
      overrides['--wos-font-body'] = theme.fontFamily
    }

    const applied = []
    for (const [key, value] of Object.entries(overrides)) {
      if (!value) continue
      root.style.setProperty(key, value)
      applied.push(key)
    }

    return () => { applied.forEach((key) => root.style.removeProperty(key)) }
  }, [theme?.primaryColor, theme?.primaryDark, theme?.backgroundColor, theme?.accentColor, theme?.fontFamily])

  return {
    logoUrl: resolveUrl(theme?.logoUrl),
    backgroundUrl: resolveUrl(theme?.backgroundUrl),
  }
}
