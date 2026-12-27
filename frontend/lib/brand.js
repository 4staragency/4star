// 4WOS marka bilgisi — tek kaynak. Logo, ad ve renkler buradan (ortam değişkenleriyle) gelir.
// Renkler: ana renk altın (yıldız), ikinci renk lacivert ("4"), zemin siyah (halka).
const HEX = /^#[0-9a-f]{6}$/i

export const BRAND = {
  name: process.env.NEXT_PUBLIC_BRAND_NAME || '4STAR',
  color: HEX.test(process.env.NEXT_PUBLIC_BRAND_COLOR || '') ? process.env.NEXT_PUBLIC_BRAND_COLOR : '#64748B',
  colorDark: HEX.test(process.env.NEXT_PUBLIC_BRAND_COLOR_DARK || '') ? process.env.NEXT_PUBLIC_BRAND_COLOR_DARK : '#434241',
  colorLight: HEX.test(process.env.NEXT_PUBLIC_BRAND_COLOR_LIGHT || '') ? process.env.NEXT_PUBLIC_BRAND_COLOR_LIGHT : '#94A3B8',
  // İkinci renk (lacivert): yayın ekranlarında beyaz yazılı şeritler; yoksa ana renk
  accent: HEX.test(process.env.NEXT_PUBLIC_BRAND_ACCENT || '') ? process.env.NEXT_PUBLIC_BRAND_ACCENT : '',
  accentDark: HEX.test(process.env.NEXT_PUBLIC_BRAND_ACCENT_DARK || '') ? process.env.NEXT_PUBLIC_BRAND_ACCENT_DARK : '',
  // public/ altındaki logo dosyası; yoksa ad yazıyla gösterilir
  logo: process.env.NEXT_PUBLIC_BRAND_LOGO || '',
}

export const brandName = () => BRAND.name
export const brandColor = () => BRAND.color

// <html> üzerine yazılan CSS değişkenleri (panel + yayın ekranları)
export const brandCssVars = () => {
  const a = BRAND.accent || BRAND.color, ad = BRAND.accentDark || BRAND.colorDark
  return `:root{--brand:${BRAND.color};--brand-dark:${BRAND.colorDark};--brand-light:${BRAND.colorLight};` +
    `--brand-2:${a};--brand-2-dark:${ad};--brand-ink:#0B0B0E;` +
    `--wos-brand:${a};--wos-brand-dark:${ad};--wos-brand-light:${BRAND.colorLight};--wos-gold:${BRAND.color};--wos-gold-light:${BRAND.colorLight}}`
}
