// 4WOS uzaktan erişim aracısı (2026-12-27).
// Tek adres: /api, /uploads, /socket.io → sunucu (5100); geri kalan her şey → panel (3100).
// Cloudflare tüneli bu porta (3190) bağlanır; böylece başka ağdaki OBS tek https adresiyle çalışır.
// Origin yalnız tünelin KENDİ adresiyse yerel panel adresine çevrilir (başka sitelerin isteği değişmez,
// sunucunun CSRF/CORS kontrolü onları yine reddeder).
const http = require('http')
const net = require('net')

const PORT = Number(process.env.UZAK_PORT || 3190)
const API = { host: '127.0.0.1', port: Number(process.env.API_PORT || 5100) }
const WEB = { host: '127.0.0.1', port: Number(process.env.WEB_PORT || 3100) }
const LOCAL_ORIGIN = `http://localhost:${WEB.port}`

const toApi = (url) => /^\/(api|uploads|socket\.io)(\/|\?|$)/.test(url || '')

function fixHeaders(req, target) {
  const h = { ...req.headers }
  const selfOrigin = `https://${req.headers.host}`
  if (target === API) {
    if (h.origin === selfOrigin) h.origin = LOCAL_ORIGIN
    if (h.referer && h.referer.startsWith(selfOrigin + '/')) h.referer = LOCAL_ORIGIN + h.referer.slice(selfOrigin.length)
  }
  h['x-forwarded-host'] = req.headers.host
  h['x-forwarded-proto'] = 'https'
  return h
}

const server = http.createServer((req, res) => {
  const target = toApi(req.url) ? API : WEB
  const up = http.request({ ...target, method: req.method, path: req.url, headers: fixHeaders(req, target) }, (r) => {
    res.writeHead(r.statusCode, r.headers)
    r.pipe(res)
  })
  up.on('error', () => { if (!res.headersSent) res.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' }); res.end('4STAR sunucusuna ulaşılamadı') })
  req.pipe(up)
})

// WebSocket (socket.io canlı veri + panel geliştirme yenilemesi)
server.on('upgrade', (req, socket, head) => {
  const target = toApi(req.url) ? API : WEB
  const up = net.connect(target.port, target.host, () => {
    const h = fixHeaders(req, target)
    const lines = [`${req.method} ${req.url} HTTP/1.1`]
    for (const [k, v] of Object.entries(h)) for (const val of [].concat(v)) lines.push(`${k}: ${val}`)
    up.write(lines.join('\r\n') + '\r\n\r\n')
    if (head && head.length) up.write(head)
    up.pipe(socket); socket.pipe(up)
  })
  up.on('error', () => socket.destroy())
  socket.on('error', () => up.destroy())
})

server.listen(PORT, '127.0.0.1', () => console.log(`4STAR uzaktan erişim aracısı :${PORT} (api→${API.port}, panel→${WEB.port})`))
