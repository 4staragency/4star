import { useState, useEffect, useRef } from 'react'
import { io } from 'socket.io-client'
import broadcastApi from '../lib/broadcastApi'

const SOCKET_URL = (typeof window !== 'undefined' && window.__APP_SOCKET_URL) || process.env.NEXT_PUBLIC_SOCKET_URL || 'http://localhost:5100'

const emptyState = () => ({
  matchId: null, tournamentId: null, tournamentName: null, matchNo: null,
  totalMatches: 1, stageName: null, status: null, theme: null, sponsors: [],
  liveState: {}, teams: [], players: [], cameraSources: [],
})

// 4WOS yayın motoru — OBS overlay sayfalarının canlı veri bağlantısı.
//
// matchId URL'de VERİLMEDİYSE (ör. "master" linki hiçbir maç seçilmeden bir
// kere üretilip hep aynı kalsın diye kopyalandıysa) turnuvanın o anki CANLI
// maçı backend'den otomatik bulunur ve periyodik olarak yeniden kontrol
// edilir — admin yeni bir maç başlattığında overlay kendiliğinden o maça
// geçer, link tekrar kopyalanmasına gerek KALMAZ.
//
// PDF kuralı: sayfa ilk yüklendiğinde/yenilendiğinde REST'ten son state
// çekilir, ardından socket.io /broadcast namespace'i state'i canlı günceller.
// Socket event'leri state henüz null iken (REST tamamlanmadan) gelirse
// SESSİZCE ATLANMAZ — emptyState() ile birleştirilip anında uygulanır (aksi
// halde sahne değişimi gibi olaylar REST tamamlanana kadar "kaybolurdu").
//
// Denetim madde-5/14: `connected` + `lastEventAt` dışa açılır (öncesinde
// hesaplanıp hiç kullanılmıyordu) — tüketiciler (BroadcastCanvas) küçük bir
// "CANLI DEĞİL" rozeti gösterebilir. socket.io varsayılan reconnection zaten
// açık; burada sadece görünürlük eklendi.
//
// Denetim madde-7: replay izolasyonu — activeScene "replay" iken
// team:update/player:update/leaderboard:update/killfeed:add SESSİZCE
// UYGULANMAZ (canlı maç bu sırada devam etse bile replay ekranı donar).
// scene:change/match:state HER ZAMAN uygulanır (aksi halde replay'den asla
// çıkılamaz). Ayrı bir "frozen" flag'i YOK — tek doğruluk kaynağı
// state.liveState.activeScene, senkron kaybı riski olmaz.
// 2026-12-22 (E1) — çevrimdışı son durum: son payload tarayıcıda (localStorage) tutulur;
// sayfa bağlantısız açılır ya da sunucuya ulaşamazsa ekran boş kalmaz, son bilinen durum
// gösterilir (offline=true). Token saklanmaz; 12 saatten eski kayıt kullanılmaz.
const CACHE_MAX_AGE = 12 * 60 * 60 * 1000
const cacheKey = (tid, mid) => `wos-bc-last:${tid}:${mid || 'auto'}`
function readCache(tid, mid) {
  try {
    const raw = window.localStorage.getItem(cacheKey(tid, mid))
    if (!raw) return null
    const c = JSON.parse(raw)
    if (!c || !c.state || Date.now() - c.at > CACHE_MAX_AGE) return null
    return c.state
  } catch { return null }
}
function writeCache(tid, mid, state) {
  try { window.localStorage.setItem(cacheKey(tid, mid), JSON.stringify({ at: Date.now(), state })) } catch { /* kota dolu: önemsiz */ }
}

export default function useBroadcastSocket({ tournamentId, matchId, token, scene }) {
  const [resolvedMatchId, setResolvedMatchId] = useState(matchId || null)
  const [state, setState] = useState(null)
  const [killfeed, setKillfeed] = useState([])
  const [connected, setConnected] = useState(false)
  const [lastEventAt, setLastEventAt] = useState(null)
  const [replayEvent, setReplayEvent] = useState(null)
  const [sponsorEvent, setSponsorEvent] = useState(null)
  const [rankingEvent, setRankingEvent] = useState(null)
  const socketRef = useRef(null)
  const [socket, setSocket] = useState(null) // canlı harita akışı aynı soketi kullanır (lib/mapFeed.js)
  const stateRef = useRef(null)
  const [fromCache, setFromCache] = useState(false)
  const isReplayFrozen = (s) => s?.liveState?.activeScene === 'replay'

  useEffect(() => { stateRef.current = state }, [state])

  // Açılışta son durum (henüz canlı veri yoksa)
  useEffect(() => {
    if (!tournamentId || typeof window === 'undefined') return
    const cached = readCache(tournamentId, matchId)
    if (cached) { setState((s) => s || cached); setFromCache(true) }
  }, [tournamentId, matchId])

  // Canlı veri geldikçe en fazla 2 sn'de bir kaydet
  useEffect(() => {
    if (!state || !tournamentId || fromCache || typeof window === 'undefined') return undefined
    const t = setTimeout(() => writeCache(tournamentId, matchId, state), 2000)
    return () => clearTimeout(t)
  }, [state, tournamentId, matchId, fromCache])

  useEffect(() => {
    if (matchId) { setResolvedMatchId(matchId); return }
    if (!tournamentId || !token) return
    let cancelled = false
    const resolve = () =>
      broadcastApi.get(`/broadcast/tournaments/${tournamentId}/active-match?token=${token}`)
        .then((r) => {
          if (cancelled || !r.data.matchId) return
          setResolvedMatchId((prev) => (prev === r.data.matchId ? prev : r.data.matchId))
        })
        .catch(() => {})
    resolve()
    const interval = setInterval(resolve, 10000)
    return () => { cancelled = true; clearInterval(interval) }
  }, [tournamentId, matchId, token])

  // 2026-12-25 (dayanıklılık provası bulgu 3/4) — tam durumu çeker; başarısız olursa (ağ, 429)
  // artan aralıkla en fazla 5 kez yeniden dener. Önceden hata sessizce yutuluyor, ekran eski
  // veriyle kalıyordu. `gen` en son istenen çekimi tutar: eski bir denemenin cevabı yenisini ezmez.
  const fetchGenRef = useRef(0)
  const fetchState = useRef(null)
  fetchState.current = (mid) => {
    if (!mid || !token) return
    const gen = ++fetchGenRef.current
    const attempt = (n) => {
      broadcastApi.get(`/broadcast/matches/${mid}/state?token=${token}`)
        .then((r) => { if (gen === fetchGenRef.current && r.data.match) { setState(r.data.match); setFromCache(false) } })
        .catch(() => { if (gen === fetchGenRef.current && n < 5) setTimeout(() => attempt(n + 1), Math.min(15000, 1500 * 2 ** n) + Math.random() * 500) })
    }
    attempt(0)
  }

  useEffect(() => {
    if (!resolvedMatchId || !token) return
    fetchState.current(resolvedMatchId)
    return () => { fetchGenRef.current++ }
  }, [resolvedMatchId, token])

  useEffect(() => {
    if (!tournamentId || !token) return
    const socketQuery = { token }
    if (scene) socketQuery.scene = scene
    if (resolvedMatchId) socketQuery.matchId = resolvedMatchId
    const socket = io(`${SOCKET_URL}/broadcast`, { query: socketQuery, transports: ['websocket', 'polling'] })
    socketRef.current = socket
    setSocket(socket)

    // 2026-12-25 (bulgu 3) — bağlantı koptuğunda gelen olaylar sunucuda tekrar yollanmaz;
    // yeniden bağlanınca tam durum yeniden çekilir (ilk bağlantıda zaten ayrıca çekiliyor).
    // Önceden 3 sn'lik kopmada değişen sahne ekrana hiç gelmiyordu. Küçük rastgele gecikme:
    // sunucu yeniden başlayınca bütün ekranlar aynı anda istek atmasın.
    let everConnected = false
    socket.on('connect', () => {
      setConnected(true)
      if (everConnected && resolvedMatchId) setTimeout(() => fetchState.current(resolvedMatchId), Math.random() * 800)
      everConnected = true
    })
    socket.on('disconnect', () => setConnected(false))

    // İkinci tur Faz D (Overlay Sağlık Merkezi) — periyodik gerçek FPS ölçümü
    // (requestAnimationFrame sayacı, uydurma bir değer DEĞİL) + ekran
    // çözünürlüğü backend'e bildirilir. Panel tarafından tetiklenen
    // overlay:command (RELOAD/CLEAR_CACHE) burada karşılanır — ack HEMEN
    // gönderilir (reload/cache temizleme soketi anında kapatacağı için).
    let frameCount = 0
    let rafId = requestAnimationFrame(function tick() { frameCount++; rafId = requestAnimationFrame(tick) })
    const heartbeatInterval = setInterval(() => {
      socket.emit('overlay:heartbeat', {
        fps: Math.round(frameCount / 10), resolutionW: window.innerWidth, resolutionH: window.innerHeight,
      })
      frameCount = 0
    }, 10000)

    socket.on('overlay:command', (payload, ack) => {
      if (typeof ack === 'function') ack({ ok: true })
      const finish = () => setTimeout(() => window.location.reload(), 150)
      if (payload?.command === 'CLEAR_CACHE' && typeof caches !== 'undefined') {
        caches.keys().then((keys) => Promise.all(keys.map((k) => caches.delete(k)))).finally(finish)
      } else {
        finish()
      }
    })

    const belongsToMatch = (payload) => !resolvedMatchId || payload.matchId === resolvedMatchId
    const touch = () => { setLastEventAt(Date.now()); setFromCache(false) }

    socket.on('match:state', (payload) => {
      if (!belongsToMatch(payload)) return
      touch()
      // liveState (activeScene dahil) HER ZAMAN uygulanır — replay dondurma
      // sadece teams/players/killfeed'i etkiler, sahneden çıkışı asla engellemez.
      // 2026-12-15 — geri çağırma / sahne akışı / tahmin dağılımı üst seviyede de tutulur
      const lift = {}
      for (const k of ['recall', 'playlist', 'predictions']) if (payload && k in payload) lift[k] = payload[k]
      setState((s) => { const base = s || emptyState(); return { ...base, ...lift, liveState: { ...base.liveState, ...payload } } })
    })

    // 2026-12-15 — panelde takım adı/etiketi/logosu ya da oyuncu kadrosu değişti:
    // tüm maç durumu yeniden çekilir (yayın açıkken de ekrana hemen yansır).
    // 2026-12-25 (bulgu 4) — art arda gelen değişiklikler tek çekimde birleşir (500-900 ms):
    // kadroya tek tek oyuncu eklemek her eklemede her ekrana tam durum çektiriyordu.
    let rosterTimer = null
    socket.on('roster:changed', (payload) => {
      // 2026-12-15 — allMatches=true: turnuva geneli ayar (dil, ana görsel…) → her maç yeniler
      if ((!payload?.allMatches && !belongsToMatch(payload)) || !resolvedMatchId) return
      touch()
      clearTimeout(rosterTimer)
      rosterTimer = setTimeout(() => fetchState.current(resolvedMatchId), 500 + Math.random() * 400)
    })

    socket.on('team:update', (payload) => {
      if (!belongsToMatch(payload)) return
      touch()
      setState((s) => {
        const base = s || emptyState()
        if (isReplayFrozen(base)) return base
        return { ...base, teams: base.teams.map((t) => (t.id === payload.teamId ? { ...t, liveState: payload } : t)) }
      })
    })

    socket.on('player:update', (payload) => {
      if (!belongsToMatch(payload)) return
      touch()
      setState((s) => {
        const base = s || emptyState()
        if (isReplayFrozen(base)) return base
        return { ...base, players: base.players.map((p) => (p.id === payload.playerId ? { ...p, liveState: payload } : p)) }
      })
    })

    socket.on('leaderboard:update', (payload) => {
      if (!belongsToMatch(payload) || !payload.standings) return
      touch()
      setState((s) => {
        const base = s || emptyState()
        if (isReplayFrozen(base)) return base
        return {
          ...base,
          teams: payload.standings.map((st) => ({
            ...base.teams.find((t) => t.id === st.id),
            id: st.id,
            teamId: st.teamId,
            teamName: st.teamNameSnapshot || st.teamName,
            tag: st.tagSnapshot || st.tag || base.teams.find((t) => t.id === st.id)?.tag || null,
            logo: st.logoUrlSnapshot || st.logo,
            countryCode: st.countryCode,
            kills: st.kills,
            placement: st.placement,
            placePoints: st.placePoints,
            killPoints: st.killPoints,
            totalPoints: st.totalPoints,
            aliveCount: st.aliveCount,
            isEliminated: st.isEliminated,
            eliminatedAt: st.eliminatedAt,
            rank: st.rank,
            liveState: base.teams.find((t) => t.id === st.id)?.liveState || null,
          })),
        }
      })
    })

    socket.on('killfeed:add', (payload) => {
      if (!belongsToMatch(payload)) return
      if (isReplayFrozen(stateRef.current)) return
      touch()
      setKillfeed((k) => [{ ...payload, _id: `${payload.timestamp}-${Math.random().toString(36).slice(2)}` }, ...k].slice(0, 6))
    })

    socket.on('scene:change', (payload) => {
      if (!belongsToMatch(payload)) return
      touch()
      setState((s) => { const base = s || emptyState(); return { ...base, liveState: { ...base.liveState, activeScene: payload.activeScene, incidentReason: payload.incidentReason ?? null, incidentJson: payload.incidentJson ?? null } } })
    })

    // Aşama 6 — countdownEndsAt varsa CountdownTimer.js kalan süreyi bundan
    // yerel olarak tikler (saniyede bir socket emit'e gerek yok).
    socket.on('countdown:update', (payload) => {
      if (!belongsToMatch(payload)) return
      touch()
      setState((s) => { const base = s || emptyState(); return { ...base, liveState: { ...base.liveState, timerSeconds: payload.timerSeconds, countdownEndsAt: payload.countdownEndsAt ?? null } } })
    })

    // Faz E — kamera kaynakları liveState'in DIŞINDA, ayrı bir hafif event.
    socket.on('camera:update', (payload) => {
      if (!belongsToMatch(payload)) return
      touch()
      setState((s) => { const base = s || emptyState(); return { ...base, cameraSources: payload.cameraSources || [] } })
    })

    // 2026-12-22 (D4) — ekrandaki anketin oy sayıları (sunucu saniyede en fazla bir yollar)
    socket.on('poll:update', (payload) => {
      touch()
      setState((s) => { const base = s || emptyState(); if (!payload?.poll && base.poll && payload?.pollId && base.poll.id !== payload.pollId) return base; return { ...base, poll: payload?.poll || null } })
    })
    socket.on('ranking:show', (payload) => { touch(); setRankingEvent(payload) })
    socket.on('replay:trigger', (payload) => { touch(); setReplayEvent(payload) })
    socket.on('sponsor:update', (payload) => { touch(); setSponsorEvent(payload) })

    return () => { cancelAnimationFrame(rafId); clearInterval(heartbeatInterval); clearTimeout(rosterTimer); socket.disconnect() }
  }, [tournamentId, resolvedMatchId, token, scene])

  const offline = fromCache && !connected
  return { state, killfeed, connected, lastEventAt, replayEvent, sponsorEvent, rankingEvent, socket, offline }
}
