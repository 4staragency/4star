import { SITE_URL } from '../lib/seo'

// Hesap ve form sayfaları aranmaz; site haritası bildirilir
export default function Robots() { return null }

export async function getServerSideProps({ req, res }) {
  const base = SITE_URL || `${req.headers['x-forwarded-proto'] || 'http'}://${req.headers.host}`
  const body = ['User-agent: *', 'Allow: /', 'Disallow: /hesabim', 'Disallow: /giris', 'Disallow: /kaydol', 'Disallow: /sifremi-unuttum', 'Disallow: /sifre-sifirla', 'Disallow: /bulten', 'Disallow: /api/', '', `Sitemap: ${base}/sitemap.xml`, ''].join('\n')
  res.setHeader('Content-Type', 'text/plain; charset=utf-8')
  res.setHeader('Cache-Control', 'public, max-age=3600')
  res.end(body)
  return { props: {} }
}
