// Canlı harita akışı (2026-12-19). Gözlemci ekranında çizilen harita alanı WebRTC ile doğrudan
// OBS ekranına gider; sunucu yalnız iki tarafı tanıştırır (backend/lib/broadcastMapFeed.js).
// Doğrudan bağlantı kurulamazsa izleyen taraf JPEG kare yoluna geçer.
import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { io } from 'socket.io-client'
import api from './api'

const SOCKET_URL = (typeof window !== 'undefined' && window.__APP_SOCKET_URL) || process.env.NEXT_PUBLIC_SOCKET_URL || 'http://localhost:5100'
const FPS = 30
const MAX_SIDE = 1440
const FRAME_SIDE = 900
const FRAME_MS = 80
export const FALLBACK_MS = 5000

// WebRTC düşük kaliteyle başlayıp yavaş yavaş netleşir; yerel ağda baştan yüksek hızla başlatılır.
export function boostSdp(sdp, kbps) {
  const extra = `x-google-start-bitrate=${kbps};x-google-min-bitrate=${Math.round(kbps / 3)}`
  const pts = [...sdp.matchAll(/^a=rtpmap:(\d+) (VP8|VP9|H264|AV1|H265)\/90000/gm)].map((m) => m[1])
  for (const pt of pts) {
    const fmtp = new RegExp(`^(a=fmtp:${pt} [^\\r\\n]*)`, 'm')
    sdp = fmtp.test(sdp) ? sdp.replace(fmtp, `$1;${extra}`) : sdp.replace(new RegExp(`^(a=rtpmap:${pt} [^\\r\\n]*)`, 'm'), `$1\r\na=fmtp:${pt} ${extra}`)
  }
  return sdp
}

// Gözlemci penceresi arkada kalınca tarayıcı zamanlayıcıları saniyede 1'e düşürür; worker'daki düşmez.
function workerTimer(ms, fn) {
  const url = URL.createObjectURL(new Blob([`setInterval(()=>postMessage(0),${ms})`], { type: 'text/javascript' }))
  const w = new Worker(url)
  w.onmessage = fn
  return () => { w.terminate(); URL.revokeObjectURL(url) }
}

const iceQueue = (pc) => {
  const wait = []
  return {
    add: (c) => (pc.remoteDescription ? pc.addIceCandidate(c).catch(() => {}) : wait.push(c)),
    flush: () => { for (const c of wait.splice(0)) pc.addIceCandidate(c).catch(() => {}) },
  }
}

// Yayınlayan taraf. canvas: ekranda da önizleme olarak duran tuval.
export class MapFeedPublisher {
  // ch: 'map' (harita) | 'match' (maç görüntüsü)
  constructor({ canvas, getSource, getBox, onState, ch = 'map' }) {
    Object.assign(this, { canvas, getSource, getBox, onState, ch })
    this.peers = new Map()
    this.frames = false
    this.ctx = canvas.getContext('2d', { alpha: false })
    this.n = 0
    this.stopTimer = workerTimer(1000 / FPS, () => this.draw())
  }

  draw() {
    if (!this.socket && this.n++ % 6) return // yayında değilken önizleme seyrek çizilir
    const el = this.getSource(), box = this.getBox()
    const W = el?.videoWidth || el?.naturalWidth || 0, H = el?.videoHeight || el?.naturalHeight || 0
    if (!W || !H || !box) return
    const sw = (box[2] - box[0]) * W, sh = (box[3] - box[1]) * H
    const k = Math.min(1, MAX_SIDE / Math.max(sw, sh))
    const w = Math.max(2, Math.round(sw * k / 2) * 2), h = Math.max(2, Math.round(sh * k / 2) * 2)
    if (this.canvas.width !== w) this.canvas.width = w
    if (this.canvas.height !== h) this.canvas.height = h
    try { this.ctx.drawImage(el, box[0] * W, box[1] * H, sw, sh, 0, 0, w, h) } catch { return }
    if (this.frames) this.sendFrame()
  }

  sendFrame() {
    const now = performance.now()
    if (this.encoding || now - (this.frameAt || 0) < FRAME_MS) return
    this.frameAt = now
    this.encoding = true
    const k = Math.min(1, FRAME_SIDE / Math.max(this.canvas.width, this.canvas.height))
    const c = (this.small ||= document.createElement('canvas'))
    c.width = Math.round(this.canvas.width * k); c.height = Math.round(this.canvas.height * k)
    c.getContext('2d').drawImage(this.canvas, 0, 0, c.width, c.height)
    c.toBlob(async (b) => { if (b) this.socket?.volatile.emit('map:frame', await b.arrayBuffer()); this.encoding = false }, 'image/jpeg', 0.8)
  }

  publish(matchId) {
    if (this.socket) return
    this.stream = this.canvas.captureStream(FPS)
    this.stream.getVideoTracks()[0].contentHint = 'detail'
    const s = io(`${SOCKET_URL}/broadcast`, {
      transports: ['websocket'], forceNew: true,
      auth: (cb) => api.post(`/broadcast/matches/${matchId}/map-feed/key`, { channel: this.ch }).then((r) => cb({ mapFeedKey: r.data.key })).catch((e) => { this.state({ error: e.response?.data?.message || 'Sunucuya bağlanılamadı' }); cb({ mapFeedKey: 'yok' }) }),
    })
    this.socket = s
    this.state({ live: false, viewers: 0, frames: false, error: null })
    s.on('connect', () => this.state({ live: true, error: null }))
    // reddedilen bağlantıyı socket.io kendiliğinden denemez
    s.on('connect_error', () => { this.state({ live: false }); if (!s.active) this.retry = setTimeout(() => s.connect(), 3000) })
    s.on('disconnect', () => { this.closePeers(); this.state({ live: false, viewers: 0 }) })
    s.on('map:replaced', () => { this.unpublish(); this.state({ error: 'Bu görüntü başka bir gözlemci penceresinden yayınlanıyor.' }) })
    s.on('map:viewer', (v) => this.addViewer(v))
    s.on('map:viewer-gone', ({ id }) => this.dropViewer(id))
    s.on('map:frames', ({ on }) => { this.frames = on; this.state({ frames: on }) })
    s.on('map:signal', async ({ from, data }) => {
      const p = this.peers.get(from)
      if (!p) return
      try {
        if (data.candidate) return p.ice.add(data.candidate)
        if (data.type === 'answer') { await p.pc.setRemoteDescription({ type: 'answer', sdp: boostSdp(data.sdp, p.small ? 1200 : 8000) }); p.ice.flush() }
      } catch { /* izleyen yedek yola geçer */ }
    })
  }

  async addViewer({ id, small }) {
    this.dropViewer(id)
    const pc = new RTCPeerConnection()
    this.peers.set(id, { pc, small, ice: iceQueue(pc) })
    this.state({ viewers: this.peers.size })
    pc.onicecandidate = (e) => { if (e.candidate) this.socket?.emit('map:signal', { to: id, data: { candidate: e.candidate.toJSON() } }) }
    try {
      const track = this.stream.getVideoTracks()[0]
      // küçük önizleme ekranlarına (panel) düşük boyut gider: bilgisayarı boşuna yormasın
      const side = Math.max(this.canvas.width, this.canvas.height)
      pc.addTransceiver(track, {
        direction: 'sendonly', streams: [this.stream],
        sendEncodings: [small ? { maxBitrate: 2e6, maxFramerate: 12, scaleResolutionDownBy: Math.max(1, side / 540) } : { maxBitrate: 14e6, maxFramerate: FPS }],
      })
      await pc.setLocalDescription(await pc.createOffer())
      this.socket?.emit('map:signal', { to: id, data: { type: 'offer', sdp: pc.localDescription.sdp } })
    } catch { /* izleyen yedek yola geçer */ }
  }

  dropViewer(id) { const p = this.peers.get(id); if (!p) return; p.pc.close(); this.peers.delete(id); this.state({ viewers: this.peers.size }) }
  closePeers() { for (const p of this.peers.values()) p.pc.close(); this.peers.clear(); this.frames = false }
  unpublish() {
    clearTimeout(this.retry)
    this.closePeers()
    const s = this.socket
    this.socket = null
    s?.disconnect()
    this.stream?.getTracks().forEach((t) => t.stop())
    this.state({ live: false, viewers: 0, frames: false, error: null })
  }
  destroy() { this.onState = null; this.unpublish(); this.stopTimer() }
  state(x) { this.onState?.(x) }
}

// İzleyen taraf (OBS ekranı). Soketi sayfanın kendisinden alır, ikinci bağlantı açmaz.
export const OverlaySocketContext = createContext(null)

export function useMapFeed(matchId, ch = 'map') {
  const socket = useContext(OverlaySocketContext)
  const videoRef = useRef(null)
  const canvasRef = useRef(null)
  const [feed, setFeed] = useState({ mode: null, aspect: 1 }) // mode: video | frames | null (görüntü yok)

  useEffect(() => {
    if (!socket || !matchId) return undefined
    const video = videoRef.current
    const mine = (p) => p?.matchId === matchId && (p.ch || 'map') === ch
    let pc = null, ice = null, timer = null, mode = null, dead = false, drawing = false
    const show = (m, w, h) => {
      mode = m
      const aspect = w && h ? Math.round((w / h) * 50) / 50 : null
      setFeed((f) => (f.mode === m && (!aspect || Math.abs(f.aspect - aspect) < 0.03) ? f : { mode: m, aspect: aspect || f.aspect }))
    }
    const closePc = () => { pc?.close(); pc = null; if (video) video.srcObject = null }
    const reset = () => { clearTimeout(timer); closePc(); show(null) }
    const askFrames = () => { if (!dead && mode !== 'video') socket.emit('map:frames', { ch, on: true }) }
    const watch = () => {
      clearTimeout(timer)
      socket.emit('map:watch', { matchId, ch, small: window.innerWidth < 1100 }, (r) => {
        if (dead) return
        if (!r?.live) return reset()
        timer = setTimeout(askFrames, FALLBACK_MS)
      })
    }
    const onLive = (p) => { if (!mine(p)) return; if (p.live) watch(); else reset() }
    const onSignal = async (p) => {
      if (!mine(p)) return
      const d = p.data
      try {
        if (d.candidate) return ice?.add(d.candidate)
        if (d.type !== 'offer') return
        pc?.close()
        const me = new RTCPeerConnection()
        pc = me
        ice = iceQueue(me)
        me.onicecandidate = (e) => { if (e.candidate && pc === me) socket.emit('map:signal', { ch, data: { candidate: e.candidate.toJSON() } }) }
        me.ontrack = (e) => { if (pc === me && video) { video.srcObject = e.streams[0]; video.play().catch(() => {}) } }
        me.onconnectionstatechange = () => { if (pc === me && me.connectionState === 'failed') { closePc(); mode = null; askFrames() } }
        await me.setRemoteDescription(d)
        ice.flush()
        await me.setLocalDescription(await me.createAnswer())
        if (pc === me) socket.emit('map:signal', { ch, data: { type: 'answer', sdp: me.localDescription.sdp } })
      } catch { if (!dead) askFrames() }
    }
    const onVideo = () => {
      if (!video.videoWidth || !video.srcObject) return
      clearTimeout(timer)
      if (mode === 'frames') socket.emit('map:frames', { ch, on: false })
      show('video', video.videoWidth, video.videoHeight)
    }
    const onFrame = async (p) => {
      if (!mine(p) || mode === 'video' || drawing) return
      drawing = true
      try {
        const bmp = await createImageBitmap(new Blob([p.buf], { type: 'image/jpeg' }))
        const c = canvasRef.current
        if (!dead && c && mode !== 'video') {
          if (c.width !== bmp.width) c.width = bmp.width
          if (c.height !== bmp.height) c.height = bmp.height
          c.getContext('2d').drawImage(bmp, 0, 0)
          show('frames', bmp.width, bmp.height)
        }
        bmp.close()
      } catch { /* bozuk kare atlanır */ }
      drawing = false
    }
    const onGone = () => reset()
    const on = [['connect', watch], ['disconnect', onGone], ['map:live', onLive], ['map:signal', onSignal], ['map:frame', onFrame]]
    on.forEach(([e, f]) => socket.on(e, f))
    const vs = ['loadeddata', 'resize', 'playing']
    vs.forEach((e) => video?.addEventListener(e, onVideo))
    if (socket.connected) watch()
    return () => {
      dead = true
      clearTimeout(timer)
      on.forEach(([e, f]) => socket.off(e, f))
      vs.forEach((e) => video?.removeEventListener(e, onVideo))
      closePc()
      socket.emit('map:unwatch', { ch })
    }
  }, [socket, matchId, ch])

  return { ...feed, videoRef, canvasRef }
}
