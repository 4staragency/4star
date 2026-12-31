/** @type {import('next').NextConfig} */
// 4STAR site paneli. Tarayıcı hep bu uygulamanın kendi adresine istek atar;
// /api ve /uploads 4STAR sunucusuna (varsayılan 5100) iletilir — başka port ya da CORS derdi yok.
const API = process.env.WOS_API_URL || 'http://127.0.0.1:5100'

module.exports = {
  reactStrictMode: true,
  distDir: process.env.NEXT_DIST_DIR || '.next',
  images: { unoptimized: true },
  poweredByHeader: false,
  async rewrites() {
    return [
      { source: '/api/auth/:path*', destination: `${API}/api/auth/:path*` },
      { source: '/api/site-admin/:path*', destination: `${API}/api/site-admin/:path*` },
      { source: '/api/manage/upload', destination: `${API}/api/manage/upload` },
      // 2026-12-28 — turnuva kataloğu (yayın motoru kopyası kaldırılınca turnuva ekranı buraya taşındı)
      { source: '/api/manage/tournaments', destination: `${API}/api/manage/tournaments` },
      { source: '/api/manage/tournaments/:path*', destination: `${API}/api/manage/tournaments/:path*` },
      // 2026-12-31 — PCOB yayın ekranları (OBS tarayıcı kaynağı)
      { source: '/yayin/:path*', destination: `${API}/api/yayin/:path*` },
      { source: '/uploads/:path*', destination: `${API}/uploads/:path*` },
    ]
  },
  async headers() {
    return [{
      source: '/(.*)',
      headers: [
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
      ],
    }]
  },
}
