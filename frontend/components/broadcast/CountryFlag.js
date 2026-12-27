// Takım ülke bayrağı (2026-12-15, kullanıcı seçimi g10). SVG'ler country-flag-icons
// paketinden (MIT) — yalnız listedeki ülkeler pakete girer. Emoji bayrak KULLANILMAZ
// (Windows/OBS emoji bayrağı harf olarak çizer).
import {
  TR, AZ, KZ, UZ, KG, TM, DE, GB, FR, NL, BE, ES, IT, PT, PL, RU, UA, GE, AM,
  US, CA, BR, MX, AR, SA, AE, QA, KW, IQ, IR, EG, MA, DZ, TN, JO, LB, SY, PK,
  IN, BD, NP, ID, MY, TH, VN, PH, SG, CN, TW, HK, KR, JP, MN, AU, SE, NO, FI, DK,
} from 'country-flag-icons/string/3x2'

const SVG = { TR, AZ, KZ, UZ, KG, TM, DE, GB, FR, NL, BE, ES, IT, PT, PL, RU, UA, GE, AM, US, CA, BR, MX, AR, SA, AE, QA, KW, IQ, IR, EG, MA, DZ, TN, JO, LB, SY, PK, IN, BD, NP, ID, MY, TH, VN, PH, SG, CN, TW, HK, KR, JP, MN, AU, SE, NO, FI, DK }

// Panel seçicisindeki sıra ve Türkçe adlar
export const COUNTRIES = [
  ['TR', 'Türkiye'], ['AZ', 'Azerbaycan'], ['KZ', 'Kazakistan'], ['UZ', 'Özbekistan'], ['KG', 'Kırgızistan'], ['TM', 'Türkmenistan'],
  ['DE', 'Almanya'], ['GB', 'Birleşik Krallık'], ['FR', 'Fransa'], ['NL', 'Hollanda'], ['BE', 'Belçika'], ['ES', 'İspanya'], ['IT', 'İtalya'], ['PT', 'Portekiz'],
  ['PL', 'Polonya'], ['RU', 'Rusya'], ['UA', 'Ukrayna'], ['GE', 'Gürcistan'], ['AM', 'Ermenistan'], ['SE', 'İsveç'], ['NO', 'Norveç'], ['FI', 'Finlandiya'], ['DK', 'Danimarka'],
  ['US', 'ABD'], ['CA', 'Kanada'], ['BR', 'Brezilya'], ['MX', 'Meksika'], ['AR', 'Arjantin'],
  ['SA', 'Suudi Arabistan'], ['AE', 'BAE'], ['QA', 'Katar'], ['KW', 'Kuveyt'], ['IQ', 'Irak'], ['IR', 'İran'], ['EG', 'Mısır'], ['MA', 'Fas'], ['DZ', 'Cezayir'], ['TN', 'Tunus'], ['JO', 'Ürdün'], ['LB', 'Lübnan'], ['SY', 'Suriye'],
  ['PK', 'Pakistan'], ['IN', 'Hindistan'], ['BD', 'Bangladeş'], ['NP', 'Nepal'], ['ID', 'Endonezya'], ['MY', 'Malezya'], ['TH', 'Tayland'], ['VN', 'Vietnam'], ['PH', 'Filipinler'], ['SG', 'Singapur'],
  ['CN', 'Çin'], ['TW', 'Tayvan'], ['HK', 'Hong Kong'], ['KR', 'Güney Kore'], ['JP', 'Japonya'], ['MN', 'Moğolistan'], ['AU', 'Avustralya'],
]

export function hasFlag(code) {
  return !!SVG[String(code || '').toUpperCase()]
}

// height px; 3:2 oran. Bilinmeyen kodda hiçbir şey çizmez (layout bozulmasın diye null).
export default function CountryFlag({ code, height = 18, style = {}, title }) {
  const svg = SVG[String(code || '').toUpperCase()]
  if (!svg) return null
  return (
    <span
      role="img"
      aria-label={title || code}
      title={title}
      style={{ display: 'inline-block', width: Math.round(height * 1.5), height, lineHeight: 0, flexShrink: 0, borderRadius: 2, overflow: 'hidden', boxShadow: '0 0 0 1px rgba(255,255,255,0.18)', ...style }}
      // Paketin kendi SVG metni (sabit, kullanıcı girdisi değil)
      dangerouslySetInnerHTML={{ __html: svg.replace('<svg ', '<svg width="100%" height="100%" preserveAspectRatio="none" ') }}
    />
  )
}
