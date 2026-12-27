/** @type {import('next').NextConfig} */
// 4WOS herkese açık site. Veriler 4WOS sunucusundan (varsayılan 5100) gelir; tarayıcı hep sitenin
// kendi adresine istek atar (/api, /uploads), Next bunları sunucuya iletir — başka port/CORS derdi yok.
const API = process.env.WOS_API_URL || 'http://127.0.0.1:5100'

module.exports = {
  reactStrictMode: true,
  distDir: process.env.NEXT_DIST_DIR || '.next',
  images: { unoptimized: true },
  poweredByHeader: false,
  async rewrites() {
    return [
      { source: '/api/site/:path*', destination: `${API}/api/site/:path*` },
      { source: '/uploads/:path*', destination: `${API}/uploads/:path*` },
    ]
  },
  async headers() {
    return [{
      source: '/(.*)',
      headers: [
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
        { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
      ],
    }]
  },
}
