/** @type {import('next').NextConfig} */
// 4WOS herkese açık site. Veriler 4WOS sunucusundan (varsayılan 5100) gelir; tarayıcı hep sitenin
// kendi adresine istek atar (/api, /uploads), Next bunları sunucuya iletir — başka port/CORS derdi yok.
const API = process.env.WOS_API_URL || 'http://127.0.0.1:5100'
const CSP = [
  "default-src 'self'",
  "script-src 'self' https://www.googletagmanager.com",
  "connect-src 'self' https://*.google-analytics.com https://*.analytics.google.com https://www.googletagmanager.com",
  "img-src 'self' data: blob: https:",
  "media-src 'self' blob:",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data:",
  "frame-src https://www.youtube.com https://www.youtube-nocookie.com https://player.twitch.tv https://player.kick.com",
  "frame-ancestors 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join('; ')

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
        // 2026-12-29 — içerik güvenlik politikası (yalnız üretimde; geliştirme sunucusu eval kullanır).
        // Dış kaynaklar: Google Analytics (onay verilirse), gömülü yayın oynatıcıları, https görseller (R7 takım logoları).
        ...(process.env.NODE_ENV === 'production' ? [{ key: 'Content-Security-Policy', value: CSP }] : []),
      ],
    }]
  },
}
