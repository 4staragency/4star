// Yapay zekâ gözlemci ekranı (2026-12-15). Gözlemci bilgisayarında AYRI bir
// pencerede açık kalır: oyun görüntüsünü (ekran/pencere yakalama ya da deneme
// için video/görüntü dosyası) yerelde okur, sonuçları yayın motoruna gönderir.
// Okuma için görüntü hiçbir yere gönderilmez; tek istisna kullanıcının "Tam harita ekranına
// aktar" kartında açtığı harita ve maç görüntüsüdür (MapFeedCard → OBS ekranına canlı gider).
// 2026-12-19 — ÜÇ EKRAN: aynı anda üç cihaz bağlanır, her işin (JOBS) hangi ekrandan yapılacağı seçilir.
import { useCallback, useEffect, useRef, useState } from 'react'
import toast from 'react-hot-toast'
import api from '../../../lib/api'
import { VisionEngine, detectGameRect, sourceSize } from '../../../lib/vision/engine'
import { JOBS, JOB_KEYS, ONE_SCREEN, REGION_DEFS, REGION_JOB, REGION_KEYS, SCREEN_COUNT, THREE_SCREENS, cleanJobs, defaultBoxes, loadBoxes, saveBoxes, loadOptional, saveOptional, screenKey } from '../../../lib/vision/regions'
import { normName, similarity } from '../../../lib/vision/match'
import { KILL_KINDS, KIND_LABEL } from '../../../lib/vision/killIcons'
import { STATUS_LABELS } from '../sceneMeta'
import { resolveImg } from '../styles'
import MapFeedCard from './MapFeedCard'
import ScreenPane, { GAME_AREA, MAP_AREA, TeamMark } from './ScreenPane'

const C = { bg: '#0A0A12', card: '#181716', line: '#2B2A29', text: '#E5E5F0', dim: '#8E8EA8', accent: 'var(--brand)', ok: '#00C776', warn: '#F6C400', bad: '#FF3B6B', blue: '#38BDF8' }
const card = { background: C.card, border: `1px solid ${C.line}`, borderRadius: 12, padding: 16, marginBottom: 14 }
const h3 = { fontSize: 14, fontWeight: 700, color: C.text, margin: '0 0 10px' }
const hint = { fontSize: 12, color: C.dim, lineHeight: 1.5 }
const btn = (bg = '#2B2A29', color = C.text) => ({ background: bg, color, border: 'none', borderRadius: 8, padding: '8px 14px', fontSize: 13, fontWeight: 600, cursor: 'pointer' })

// 2026-12-15 — autoRoster (f2): öğrenilen ad kadroya eklenir; holdBelow (f8): güven bu yüzdenin altındaysa vuruş onaya düşer (0 = kapalı)
const DEFAULT_SETTINGS = { send: false, kills: true, counters: true, spectate: true, autoWwcd: true, autoRoster: true, holdBelow: 0 }

function loadJson(key, fallback) {
  try { const v = JSON.parse(localStorage.getItem(key) || 'null'); return v && typeof v === 'object' ? v : fallback } catch { return fallback }
}
function saveJson(key, v) { try { localStorage.setItem(key, JSON.stringify(v)) } catch { /* depolama kapalı */ } }

const SCREENS = Array.from({ length: SCREEN_COUNT }, (_, i) => i)
const EMPTY_SCREEN = { kind: null, url: null, stream: null, deviceId: '' } // kind: screen | file | image
const FULL = [0, 0, 1, 1]
const isBox = (b) => Array.isArray(b) && b.length === 4 && b.every((v) => typeof v === 'number' && v >= 0 && v <= 1) && b[2] > b[0] && b[3] > b[1]
const put = (list, i, v) => list.map((x, n) => (n === i ? v : x))
const closeSource = (s) => { s.stream?.getTracks().forEach((tr) => tr.stop()); if (s.url) URL.revokeObjectURL(s.url) }

const teamLabelOf = (t) => (t ? `${t.slotNo ? `${t.slotNo}. ` : ''}${t.teamName}` : '?')

export default function VisionObserver({ tournamentId, initialMatchId }) {
  const [matches, setMatches] = useState([])
  const [matchId, setMatchId] = useState(initialMatchId || null)
  const [match, setMatch] = useState(null)
  const [settings, setSettings] = useState(DEFAULT_SETTINGS)
  // Her ekranın kendi görüntüsü, oyun alanı, bölge kutuları ve harita alanı vardır.
  const [screens, setScreens] = useState(() => SCREENS.map(() => EMPTY_SCREEN))
  const [active, setActive] = useState(0) // büyük gösterilen ve üstünde çizim yapılan ekran
  const [jobs, setJobs] = useState(ONE_SCREEN)
  const [allBoxes, setAllBoxes] = useState(() => SCREENS.map(defaultBoxes))
  const [rects, setRects] = useState(() => SCREENS.map(() => FULL))
  const [mapBoxes, setMapBoxes] = useState(() => SCREENS.map(() => null)) // çizilmedikçe yok
  const [aliases, setAliases] = useState({})
  const sourceKind = screens.find((s) => s.kind)?.kind || null
  const [engineState, setEngineState] = useState('idle') // idle | loading | ready | running
  const [statusText, setStatusText] = useState('')
  const [tick, setTick] = useState({ stats: {}, reads: {} })
  const [log, setLog] = useState([])
  const [unknowns, setUnknowns] = useState([])
  const [counts, setCounts] = useState({ kills: 0, sent: 0, dup: 0, unknown: 0, errors: 0, knocks: 0, held: 0 })
  const [selRegion, setSelRegion] = useState('killfeed')
  const [regionPreview, setRegionPreview] = useState(null)
  const [hud, setHud] = useState({})
  // 2026-12-15 (a1/a3) — isteğe bağlı alanlar (bölge sayacı, sonuç tablosu) + okunan tablo
  const [optional, setOptional] = useState({ zone: false, results: false })
  const [resultsRead, setResultsRead] = useState(null)
  // Önizlemede yayın görünümü: okunan bilgilerle logolu kart + logolu vuruş satırları
  // canlı görüntünün üstüne çizilir (OBS'teki ai-izlenen / ai-killfeed katmanlarının aynısı).
  const [view, setView] = useState('yayin') // 'yayin' | 'ayar'
  const [recentKills, setRecentKills] = useState([])
  const [now, setNow] = useState(Date.now())
  const [logoState, setLogoState] = useState({}) // teamId → 'ok' | 'yok'
  // Simgesi kesin tanınamayan satırlar (operatöre sorulur) + operatörün öğrettiği simgeler.
  const [iconAsks, setIconAsks] = useState([])
  const [learnedCount, setLearnedCount] = useState(0)
  const learnedIcons = useRef([])
  useEffect(() => {
    learnedIcons.current = loadJson('wos-vision-icons', [])
    setLearnedCount(learnedIcons.current.length)
  }, [])

  const els = useRef([]) // ekran no → <video> ya da <img>
  const setEl = useCallback((i, el) => { els.current[i] = el }, [])
  const engineRef = useRef(null)
  const live = useRef({})
  live.current = { settings, screens, jobs, allBoxes, rects, aliases, match, matchId, sourceKind, optional }

  const addLog = useCallback((type, text) => {
    setLog((l) => [{ id: `${Date.now()}-${Math.random()}`, at: new Date().toLocaleTimeString('tr-TR'), type, text }, ...l].slice(0, 150))
  }, [])
  const bump = (k) => setCounts((c) => ({ ...c, [k]: c[k] + 1 }))

  // ── tercihler ──
  useEffect(() => {
    setSettings({ ...DEFAULT_SETTINGS, ...loadJson('wos-vision-settings', {}), send: false }) // her açılışta "gönder" kapalı başlar
    setAllBoxes(SCREENS.map((i) => loadBoxes(i)))
    setRects(SCREENS.map((i) => { const b = loadJson(screenKey('wos-vision-gamerect', i), null); return isBox(b) ? b : FULL }))
    setMapBoxes(SCREENS.map((i) => { const b = loadJson(screenKey('wos-vision-mapbox', i), null); return isBox(b) ? b : null }))
    setJobs(cleanJobs(loadJson('wos-vision-jobs', null)))
    setOptional(loadOptional())
  }, [])
  useEffect(() => { saveJson('wos-vision-settings', settings) }, [settings])
  useEffect(() => { if (matchId) setAliases(loadJson(`wos-vision-aliases-${matchId}`, {})) }, [matchId])
  const updateAliases = useCallback((fn) => {
    setAliases((a) => {
      const next = fn(a)
      if (live.current.matchId) saveJson(`wos-vision-aliases-${live.current.matchId}`, next)
      return next
    })
  }, [])

  // ── maç verisi ──
  useEffect(() => {
    if (!tournamentId) return
    api.get(`/broadcast/tournaments/${tournamentId}/matches`).then((r) => {
      const list = r.data.matches || []
      setMatches(list)
      if (!initialMatchId && list.length) setMatchId((cur) => cur || (list.find((m) => m.status === 'LIVE') || list[list.length - 1]).id)
    }).catch(() => toast.error('Maçlar yüklenemedi'))
  }, [tournamentId, initialMatchId])

  const fetchMatch = useCallback(() => {
    if (!matchId) return
    api.get(`/broadcast/matches/${matchId}`).then((r) => setMatch(r.data.match)).catch(() => {})
  }, [matchId])
  useEffect(() => {
    fetchMatch()
    const t = setInterval(fetchMatch, 15000)
    return () => clearInterval(t)
  }, [fetchMatch])

  // ── sunucuya gönderme ──
  const post = useCallback(async (path, body) => {
    const id = live.current.matchId
    if (!id) return null
    return api.post(`/broadcast/matches/${id}/vision/${path}`, body)
  }, [])

  // 2026-12-15 (f2) — öğrenilen adı takımın kadrosuna ekler (aynı ad zaten varsa eklemez).
  // Sunucu vuruşta adı kadroda bulunca kill'i oyuncuya da yazar.
  const rosterAdding = useRef(new Set())
  const addToRoster = useCallback(async (name, teamId, why = '') => {
    const m = live.current.match
    const id = live.current.matchId
    const nick = String(name || '').trim()
    if (!m || !id || !teamId || nick.length < 2) return false
    const key = `${teamId}|${normName(nick)}`
    if (rosterAdding.current.has(key)) return false
    const team = m.teams?.find((t) => t.id === teamId)
    const tagN = normName(team?.tag || '')
    const exists = (m.players || []).some((p) => p.teamId === teamId && (normName(p.nickname) === normName(nick) || (tagN && tagN + normName(p.nickname) === normName(nick))))
    if (exists) return false
    rosterAdding.current.add(key)
    try {
      const r = await api.post(`/broadcast/matches/${id}/teams/${teamId}/players`, { nickname: nick })
      const pid = r.data?.player?.id
      if (pid) updateAliases((a) => (a[normName(nick)] ? { ...a, [normName(nick)]: { ...a[normName(nick)], playerId: pid } } : a))
      addLog('info', `Kadroya eklendi: "${nick}" → ${teamLabelOf(team)}${why ? ` (${why})` : ''}`)
      api.get(`/broadcast/matches/${id}`).then((x) => setMatch(x.data.match)).catch(() => {})
      return true
    } catch (e) {
      rosterAdding.current.delete(key)
      addLog('error', `Kadroya eklenemedi "${nick}": ${e.response?.data?.message || e.message}`)
      return false
    }
  }, [addLog, updateAliases])

  const onEngine = useCallback((type, d) => {
    const s = live.current.settings
    const m = live.current.match
    const teamName = (id) => teamLabelOf(m?.teams?.find((t) => t.id === id))
    switch (type) {
      case 'status': setStatusText(d.text); break
      case 'error': bump('errors'); addLog('error', d.text); break
      case 'tick': setTick(d); break
      case 'knock': {
        bump('knocks')
        if (!d.killerTeamId) { addLog('info', `Yere düşürme satırı (puan değil): ${d.rawText}`); break }
        // Simgeden tanınan bayıltma: puana yazılmaz, yalnız yayın satırı olarak gider.
        setRecentKills((k) => [{ ...d, at: Date.now(), id: `${Date.now()}-${Math.random()}` }, ...k].slice(0, 5))
        const kl = `Bayıltma (puan değil): ${d.killerName} (${teamName(d.killerTeamId)}) → ${d.victimName} (${teamName(d.victimTeamId)})`
        if (!s.send || !s.kills) { addLog('info', `[deneme] ${kl}`); break }
        post('kill', d).then(() => addLog('info', `Gönderildi: ${kl}`)).catch((e) => { bump('errors'); addLog('error', `Bayıltma satırı gönderilemedi (${e.response?.data?.message || e.message})`) })
        break
      }
      case 'iconUnknown': {
        setIconAsks((a) => [d, ...a.filter((x) => x.token !== d.token)].slice(0, 10))
        addLog('warn', `Simge soruluyor (${d.reason}): ${d.killerName} → ${d.victimName}`)
        break
      }
      case 'kill': {
        bump('kills')
        setRecentKills((k) => [{ ...d, at: Date.now(), id: `${Date.now()}-${Math.random()}` }, ...k].slice(0, 5))
        const line = `${d.kind && d.kind !== 'KILL' ? `${KIND_LABEL[d.kind]}: ` : ''}${d.killerName} (${teamName(d.killerTeamId)}) → ${d.victimName} (${teamName(d.victimTeamId)}) · güven %${Math.round(d.confidence * 100)}${d.answeredBy ? ' · simgeyi operatör seçti' : ''}`
        // 2026-12-15 (f8) — güven eşiğin altındaysa puana yazılmaz, panelde onaya düşer
        const hold = s.holdBelow > 0 && (d.confidence ?? 1) * 100 < s.holdBelow
        if (!s.send || !s.kills) { addLog('kill', `[deneme] ${hold ? 'Onaya düşerdi: ' : ''}${line}`); break }
        post('kill', hold ? { ...d, hold: true } : d).then((r) => {
          if (r?.data?.duplicate) { bump('dup'); addLog('info', `Zaten işlenmiş: ${line}`) }
          else if (r?.data?.held) { bump('held'); addLog('warn', `Onaya düştü (emin değil): ${line}`) }
          else { bump('sent'); addLog('kill', `Gönderildi: ${line}`) }
        }).catch((e) => { bump('errors'); addLog('error', `Vuruş gönderilemedi (${e.response?.data?.message || e.message}): ${line}`) })
        break
      }
      case 'unknown': {
        bump('unknown')
        setUnknowns((u) => [{ id: `${Date.now()}`, ...d }, ...u.filter((x) => x.killerText !== d.killerText || x.victimText !== d.victimText)].slice(0, 12))
        // Önizlemede de göster: bilinen tarafın logosu, bilinmeyen tarafta "?" (yayına gitmez).
        setRecentKills((k) => [{
          unknown: true, at: Date.now(), id: `u-${Date.now()}-${Math.random()}`,
          killerName: d.killerText, victimName: d.victimText,
          killerTeamId: d.killer?.teamId || null, victimTeamId: d.victim?.teamId || null,
        }, ...k].slice(0, 5))
        addLog('warn', `Tanınmayan ad: "${d.killerText}" → "${d.victimText}"`)
        break
      }
      case 'learn': {
        updateAliases((a) => (a[d.key]?.source === 'elle' ? a : { ...a, [d.key]: { name: d.name, teamId: d.teamId, playerId: d.playerId, source: 'öğrenildi' } }))
        addLog('info', `Öğrenildi: "${d.name}" → ${teamName(d.teamId)} (alt karttan)`)
        // 2026-12-15 (f2) — kadroda yoksa kadroya eklenir: kill'ler oyuncuya da yazılır
        // (yalnız yayına gönderme açıkken; deneme modunda sunucuya yazılmaz).
        if (s.send && s.autoRoster && !d.playerId) addToRoster(d.name, d.teamId, 'alt karttan')
        break
      }
      case 'nosuchslot': break
      case 'state': {
        setHud((h) => ({ ...h, ...d }))
        if (!s.send) break
        const body = { stats: { fps: 0, ocrMs: engineRef.current?.stats?.ocrMs || 0, source: live.current.sourceKind } }
        if (s.counters) { if (d.remainingPlayers !== undefined) body.remainingPlayers = d.remainingPlayers; if (d.remainingTeams !== undefined) body.remainingTeams = d.remainingTeams; if (d.zoneSeconds !== undefined) body.zoneSeconds = d.zoneSeconds }
        if (s.spectate) { if (d.spectatedTeamId) body.spectatedTeamId = d.spectatedTeamId; if (d.spectatedPlayerId) body.spectatedPlayerId = d.spectatedPlayerId; if (d.spectatedName) body.spectatedName = d.spectatedName; if (typeof d.cardVisible === 'boolean') body.cardVisible = d.cardVisible }
        post('state', body).catch((e) => { bump('errors'); addLog('error', `Durum gönderilemedi: ${e.response?.data?.message || e.message}`) })
        if (d.spectatedTeamId) addLog('info', `İzlenen: ${d.spectatedName || '?'} · ${teamName(d.spectatedTeamId)}`)
        break
      }
      case 'finished': {
        addLog('finish', `"Maç sona erdi" okundu${s.send ? '' : ' [deneme]'}`)
        if (!s.send) break
        post('match-finished', { spectatedTeamId: d.spectatedTeamId, autoScene: !!s.autoWwcd }).then((r) => {
          const w = r?.data
          if (w?.alreadyHandled) return addLog('info', 'Maç sonu zaten işlenmişti.')
          addLog('finish', `Kazanan: ${w?.winnerTeamId ? teamName(w.winnerTeamId) : 'belirlenemedi — sırayı panelden girin'}${w?.sceneTaken ? ' · WWCD yayına alındı' : ''}${w?.placementError ? ` · sıra yazılamadı: ${w.placementError}` : ''}`)
          toast.success('Maç sonu işlendi')
        }).catch((e) => { bump('errors'); addLog('error', `Maç sonu gönderilemedi: ${e.response?.data?.message || e.message}`) })
        break
      }
      default: break
    }
  }, [addLog, post, updateAliases, addToRoster])

  // Gönderme açıkken 5 sn'de bir yaşam sinyali (panel "okuyucu bağlı" görsün).
  useEffect(() => {
    if (!settings.send || engineState !== 'running') return
    const t = setInterval(() => {
      const card = engineRef.current?.hud?.card
      post('state', { stats: { ocrMs: engineRef.current?.stats?.ocrMs || 0, source: live.current.sourceKind }, ...(live.current.settings.spectate && typeof card === 'boolean' ? { cardVisible: card } : {}) }).catch(() => {})
    }, 5000)
    return () => clearInterval(t)
  }, [settings.send, engineState, post])

  // ── motor ──
  const sourceOf = useCallback((i) => (live.current.screens[i]?.kind ? els.current[i] || null : null), [])
  const screenOf = useCallback((region) => live.current.jobs[REGION_JOB[region]] ?? 0, [])
  const getSource = useCallback((region) => sourceOf(screenOf(region)), [sourceOf, screenOf])
  useEffect(() => {
    engineRef.current = new VisionEngine({
      getSource,
      getBoxes: (k) => live.current.allBoxes[screenOf(k)],
      getGameRect: (k) => live.current.rects[screenOf(k)],
      getContext: () => ({ match: live.current.match, aliases: live.current.aliases }),
      getLearnedIcons: () => learnedIcons.current,
      isOptionalOn: (k) => !!live.current.optional?.[k],
      saveLearnedIcons: (list) => {
        learnedIcons.current = list
        saveJson('wos-vision-icons', list)
        setLearnedCount(list.length)
      },
      on: (type, d) => onEngine(type, d),
    })
    return () => { engineRef.current?.destroy() }
  }, [getSource, screenOf, onEngine])

  // 2026-12-15 (a1) — sonuç tablosu: okunan takım adı kadrodaki ad/etiketle yaklaşık eşlenir;
  // en iyi aday ≥0,75 ve ikinciden belirgin iyi değilse eşlenmez (yanlış takıma yazmasın).
  const readResultsTable = async () => {
    try {
      const r = await engineRef.current.readResults()
      const teams = live.current.match?.teams || []
      const rows = r.rows.map((row) => {
        const scored = teams.map((t) => ({ t, s: Math.max(similarity(normName(row.teamName), normName(t.teamName)), t.tag ? similarity(normName(row.teamName), normName(t.tag)) : 0) })).sort((a, b) => b.s - a.s)
        const ok = scored[0] && scored[0].s >= 0.75 && (!scored[1] || scored[0].s - scored[1].s >= 0.1)
        return { ...row, team: ok ? scored[0].t : null }
      })
      setResultsRead({ text: r.text, rows })
      addLog('info', `Sonuç tablosu okundu: ${rows.length} satır, ${rows.filter((x) => x.team).length} eşlendi`)
    } catch (e) { toast.error(`Okunamadı: ${e.message}`) }
  }
  const sendResultsTable = async () => {
    if (!resultsRead?.rows?.length) return
    try {
      const rows = resultsRead.rows.map((r) => (r.team ? { placement: r.placement, slotNo: r.team.slotNo || undefined, teamName: r.team.slotNo ? undefined : r.team.teamName, kills: r.kills } : { placement: r.placement, teamName: r.teamName, kills: r.kills }))
      const x = await post('results', { rows })
      toast.success(`Panele gönderildi: ${x?.data?.resolved?.length || 0} eşlendi`)
      addLog('finish', 'Sonuç tablosu panele öneri olarak gönderildi (Maç ve Takımlar → Yapay zekâ gözlemci).')
    } catch (e) { toast.error(e.response?.data?.message || 'Gönderilemedi') }
  }

  const answerIconAsk = (a, kind) => {
    setIconAsks((l) => l.filter((x) => x.token !== a.token))
    const n = engineRef.current?.answerIcon(a.token, kind)
    if (n === null || n === undefined) return toast.error('Bu satır artık beklemede değil')
    addLog('info', `Simge "${KIND_LABEL[kind]}" olarak öğrenildi: ${a.killerName} → ${a.victimName}`)
  }
  const dropIconAsk = (a) => {
    setIconAsks((l) => l.filter((x) => x.token !== a.token))
    engineRef.current?.dropIconAsk(a.token)
    addLog('info', `Vuruş sayılmadı: ${a.killerName} → ${a.victimName}`)
  }
  const resetLearnedIcons = () => {
    learnedIcons.current = []
    saveJson('wos-vision-icons', [])
    setLearnedCount(0)
    toast.success('Öğrenilen simgeler silindi')
  }

  const startEngine = async () => {
    const eng = engineRef.current
    if (!eng) return
    if (!['kills', 'player', 'counters'].some((k) => sourceSize(sourceOf(jobs[k])))) return toast.error('Önce okunacak ekrana bir görüntü seçin')
    if (!match) return toast.error('Maç verisi yüklenmedi')
    try {
      setEngineState('loading')
      await eng.init()
      eng.start()
      setEngineState('running')
      addLog('info', 'Okuma başladı.')
    } catch (e) {
      setEngineState('idle')
      toast.error(`Okuma motoru açılamadı: ${e?.message || e}`)
    }
  }
  const stopEngine = () => {
    engineRef.current?.stop()
    setEngineState('ready')
    addLog('info', 'Okuma durduruldu.')
    // Okuma durunca logolu kart katmanı ekranda takılı kalmasın.
    if (settings.send) post('state', { cardVisible: false }).catch(() => {})
    if (engineRef.current) engineRef.current.hud.card = null
  }
  const resetReadings = async () => {
    engineRef.current?.reset()
    setUnknowns([]); setHud({})
    setCounts({ kills: 0, sent: 0, dup: 0, unknown: 0, errors: 0, knocks: 0 })
    if (settings.send) await post('reset-finished', {}).catch(() => {})
    addLog('info', 'Okumalar sıfırlandı (yeni maç için).')
  }

  // ── kaynaklar ──
  useEffect(() => () => live.current.screens.forEach(closeSource), [])
  const openScreen = (i, next) => { closeSource(live.current.screens[i]); setScreens((l) => put(l, i, { ...EMPTY_SCREEN, ...next })); setActive(i) }
  const closeScreen = (i) => { closeSource(live.current.screens[i]); setScreens((l) => put(l, i, EMPTY_SCREEN)) }
  const watchEnd = (i, stream) => stream.getVideoTracks()[0]?.addEventListener('ended', () => {
    addLog('warn', `${i + 1}. ekranın görüntüsü kapandı.`)
    setScreens((l) => (l[i].stream === stream ? put(l, i, EMPTY_SCREEN) : l))
  })

  const pickScreen = async (i) => {
    if (!navigator.mediaDevices?.getDisplayMedia) {
      // Tarayıcı ekran yakalamayı yalnız https ya da localhost'ta açar.
      toast.error('Bu adreste ekran yakalama kapalı (https ya da localhost gerekir). Gözlemciyi GOZLEMCI_AC.bat ile açın (yerel HTTPS köprüsü, https://localhost:3443).', { duration: 9000 })
      addLog('warn', `Ekran yakalama bu adreste kapalı: ${location.origin} güvenli sayılmıyor.`)
      return
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: false })
      openScreen(i, { kind: 'screen', stream })
      watchEnd(i, stream)
      addLog('info', `${i + 1}. ekran: ekran/pencere yakalama açıldı.`)
    } catch {
      toast.error('Ekran seçimi iptal edildi')
    }
  }
  // Yakalama kartı (tablet/telefon → HDMI → USB yakalama kartı) tarayıcıya kamera olarak görünür.
  const [devices, setDevices] = useState([])
  const listDevices = async () => (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput' && d.deviceId)
  const usedBy = (i) => screens.filter((s, n) => n !== i && s.deviceId).map((s) => s.deviceId)
  const openDevice = async (i, wanted) => {
    if (!navigator.mediaDevices?.getUserMedia) {
      toast.error('Bu adreste kamera/yakalama kartı kapalı (https ya da localhost gerekir). Gözlemciyi GOZLEMCI_AC.bat ile açın (yerel HTTPS köprüsü, https://localhost:3443).', { duration: 9000 })
      return
    }
    try {
      let id = wanted || screens[i].deviceId
      if (!id) {
        // Başka ekranda açık olmayan ilk kart seçilir; aynı cihaz iki ekrana konmaz.
        const list = await listDevices()
        id = list.find((d) => !usedBy(i).includes(d.deviceId))?.deviceId
        if (!id && usedBy(i).length) return toast.error('Boşta yakalama kartı yok. Her cihaz için ayrı bir kart takın ya da “Ekran / pencere seç”i kullanın.', { duration: 7000 })
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { ...(id ? { deviceId: { exact: id } } : {}), width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } },
        audio: false,
      })
      const cur = stream.getVideoTracks()[0]
      const s = cur?.getSettings?.() || {}
      openScreen(i, { kind: 'screen', stream, deviceId: s.deviceId || id || '' })
      watchEnd(i, stream)
      setDevices(await listDevices())
      addLog('info', `${i + 1}. ekran: ${cur?.label || 'kamera'} açıldı, ${s.width || '?'}x${s.height || '?'}. Görüntünün kenarında siyah boşluk varsa "Siyah kenarı algıla"ya basın.`)
    } catch (e) {
      toast.error(`Kamera/yakalama kartı açılamadı: ${e?.message || e}`)
    }
    return undefined
  }
  const pickFile = (i, e) => {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f) return
    openScreen(i, { kind: f.type.startsWith('image/') ? 'image' : 'file', url: URL.createObjectURL(f) })
    addLog('info', `${i + 1}. ekran: ${f.name} açıldı (deneme için)`)
  }

  // ── bölge ayarı (önizlemede sürükleyerek çiz) ──
  // GAME_AREA: oyun alanının kendisi çizilir (ör. TikTok LIVE Studio / OBS penceresinde
  // oyun görüntüsü pencerenin yalnız bir bölümündeyse).
  const regionsOf = (i) => REGION_KEYS.filter((k) => jobs[REGION_JOB[k]] === i)
  const restSel = (i) => (view === 'ayar' ? regionsOf(i)[0] || null : null)
  const activate = (i) => { if (i === active) return; setActive(i); setSelRegion(restSel(i)) }
  const pickRegion = (k) => { setActive(jobs[REGION_JOB[k]]); setSelRegion(k) }
  const toggleGameArea = () => setSelRegion(selRegion === GAME_AREA ? restSel(active) : GAME_AREA)
  const toggleMapArea = () => {
    if (selRegion === MAP_AREA) return setSelRegion(restSel(active))
    setActive(jobs.map)
    return setSelRegion(MAP_AREA)
  }
  const setRect = (i, r) => { setRects((l) => put(l, i, r)); saveJson(screenKey('wos-vision-gamerect', i), r) }
  const setMapBox = (i, b) => { setMapBoxes((l) => put(l, i, b)); saveJson(screenKey('wos-vision-mapbox', i), b) }
  const setBoxesOf = (i, b) => { setAllBoxes((l) => put(l, i, b)); saveBoxes(b, i) }
  const commitBox = (i, key, b) => {
    if (key === MAP_AREA) { setMapBox(i, b); setSelRegion(restSel(i)) } else if (key === GAME_AREA) { setRect(i, b); setSelRegion(restSel(i)) } else setBoxesOf(i, { ...allBoxes[i], [key]: b })
  }
  const changeJobs = (next) => {
    setJobs(next)
    saveJson('wos-vision-jobs', next)
    setSelRegion(view === 'ayar' ? REGION_KEYS.find((k) => next[REGION_JOB[k]] === active) || null : null)
  }
  const autoDetect = () => {
    const el = sourceOf(active)
    if (!sourceSize(el)) return toast.error(`${active + 1}. ekranda görüntü yok`)
    const r = detectGameRect(el)
    setRect(active, r)
    return toast.success(r.join(',') === '0,0,1,1' ? 'Siyah kenar yok, tüm görüntü oyun alanı' : 'Oyun alanı bulundu')
  }
  const resetBoxes = () => { setBoxesOf(active, defaultBoxes()); toast.success(`${active + 1}. ekranın bölgeleri varsayılana döndü`) }

  useEffect(() => {
    const t = setInterval(() => {
      if (!REGION_DEFS[selRegion] || !engineRef.current || !sourceSize(getSource(selRegion))) return setRegionPreview(null)
      return setRegionPreview(engineRef.current.previewRegion(selRegion))
    }, 700)
    return () => clearInterval(t)
  }, [selRegion, getSource])

  // ── eşleme ──
  const mapName = (text, teamId) => {
    const key = normName(text)
    if (!key) return
    updateAliases((a) => {
      const next = { ...a }
      if (!teamId) delete next[key]
      else next[key] = { name: text, teamId, playerId: null, source: 'elle' }
      return next
    })
  }

  // Bütün takım logolarını önceden yükle (kart değişince beklemeden gelsin) ve durumunu göster.
  const logoKey = (match?.teams || []).map((t) => `${t.id}:${t.logo || ''}`).join('|')
  useEffect(() => {
    const list = match?.teams || []
    const imgs = []
    for (const t of list) {
      if (!t.logo) { setLogoState((s) => ({ ...s, [t.id]: 'yok' })); continue }
      const im = new Image()
      im.onload = () => setLogoState((s) => ({ ...s, [t.id]: 'ok' }))
      im.onerror = () => setLogoState((s) => ({ ...s, [t.id]: 'yok' }))
      im.src = resolveImg(t.logo)
      imgs.push(im)
    }
    return () => { for (const im of imgs) { im.onload = null; im.onerror = null } }
  }, [logoKey]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (view !== 'yayin') return
    const t = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(t)
  }, [view])

  const teams = [...(match?.teams || [])].sort((a, b) => (a.slotNo || 99) - (b.slotNo || 99))
  const noSlot = teams.filter((t) => !t.slotNo)
  const spectTeam = teams.find((t) => t.id === hud.spectatedTeamId)
  const curMatch = matches.find((m) => m.id === matchId)
  const logoReady = teams.filter((t) => logoState[t.id] === 'ok').length

  return (
    <div style={{ minHeight: '100vh', background: C.bg, color: C.text, padding: 16, fontFamily: 'system-ui, sans-serif' }}>
      <div style={{ maxWidth: 1500, margin: '0 auto' }}>
        <div style={{ ...card, display: 'flex', flexWrap: 'wrap', gap: 14, alignItems: 'center', justifyContent: 'space-between' }}>
          <div>
            <div style={{ fontSize: 20, fontWeight: 800 }}>Yapay zekâ gözlemci</div>
            <div style={hint}>Oyun ekranını bu bilgisayarda okur; vuruşlar, kalan sayılar, izlenen oyuncu ve maç sonu yayına kendiliğinden gelir. Aynı anda 3 cihaz bağlanabilir. Görüntü hiçbir yere gönderilmez; yalnız “Tam harita ekranına aktar”ı açarsanız harita ve maç görüntüsü yayın ekranına gider.</div>
          </div>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <select className="input" value={matchId || ''} onChange={(e) => setMatchId(e.target.value || null)} style={{ minWidth: 220 }}>
              <option value="">— maç seçin —</option>
              {matches.map((m) => <option key={m.id} value={m.id}>Maç {m.matchNo}{m.mapName ? ` · ${m.mapName}` : ''} — {STATUS_LABELS[m.status] || m.status}</option>)}
            </select>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px', borderRadius: 8, background: settings.send ? 'rgba(0,199,118,0.15)' : 'rgba(246,196,0,0.12)', border: `1px solid ${settings.send ? C.ok : C.warn}`, cursor: 'pointer', fontWeight: 700, fontSize: 13 }}>
              <input type="checkbox" checked={settings.send} onChange={(e) => setSettings((s) => ({ ...s, send: e.target.checked }))} />
              {settings.send ? 'YAYINA GÖNDERİLİYOR' : 'Deneme modu (yayına gönderilmiyor)'}
            </label>
          </div>
        </div>

        {curMatch && !['LIVE', 'PAUSED', 'PENDING'].includes(curMatch.status) && (
          <div style={{ ...card, borderColor: C.warn, color: C.warn, fontSize: 13 }}>
            Bu maçın durumu &quot;{STATUS_LABELS[curMatch.status] || curMatch.status}&quot;, canlı değil. Yayına göndermeden önce üstten oynanan maçı seçin (kesinleşmiş maça vuruş yazılamaz).
          </div>
        )}
        {noSlot.length > 0 && (
          <div style={{ ...card, borderColor: C.warn, fontSize: 13, color: C.warn }}>
            {noSlot.length} takımın slot numarası yok ({noSlot.map((t) => t.teamName).join(', ')}). Alt karttaki takım numarası slot numarasıyla eşleşir; &quot;Maç ve Takımlar → Slotlar&quot;dan oyundaki oda sırasına göre slot verin.
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.6fr) minmax(0, 1fr)', gap: 14 }}>
          <div>
            <div style={card}>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12, alignItems: 'center' }}>
                <button style={btn()} onClick={autoDetect}>Siyah kenarı algıla</button>
                <button style={btn(selRegion === GAME_AREA ? C.blue : '#2B2A29', selRegion === GAME_AREA ? '#131211' : C.text)} onClick={toggleGameArea} title="Oyun görüntüsü pencerenin yalnız bir bölümündeyse (TikTok LIVE Studio, OBS)">{selRegion === GAME_AREA ? 'Şimdi oyun alanını sürükleyerek çizin' : 'Oyun alanını çiz'}</button>
                <span style={hint}>Büyük görünen {active + 1}. ekran için</span>
                <div style={{ flex: 1 }} />
                {engineState === 'running'
                  ? <button style={btn(C.bad, '#fff')} onClick={stopEngine}>Okumayı durdur</button>
                  : <button style={btn(C.ok, '#04120B')} onClick={startEngine} disabled={engineState === 'loading'}>{engineState === 'loading' ? 'Yükleniyor…' : 'Okumayı başlat'}</button>}
                <button style={btn()} onClick={resetReadings} title="Yeni maça başlarken">Yeni maç: sıfırla</button>
              </div>
              {statusText && <div style={{ ...hint, marginBottom: 8 }}>{statusText}</div>}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10, alignItems: 'start' }}>
                {SCREENS.map((i) => (
                  <ScreenPane
                    key={i} i={i} screen={screens[i]} setEl={setEl} active={i === active} onActivate={() => activate(i)}
                    jobs={jobs} boxes={allBoxes[i]} rect={rects[i]} mapBox={mapBoxes[i]} sel={selRegion} view={view} onCommit={(k, b) => commitBox(i, k, b)}
                    hud={hud} recentKills={recentKills} now={now} teams={teams} logoState={logoState}
                    devices={devices} usedDevices={usedBy(i)} onScreen={() => pickScreen(i)} onDevice={(id) => openDevice(i, id)} onFile={(e) => pickFile(i, e)} onClose={() => closeScreen(i)} btn={btn}
                  />
                ))}
              </div>
              <div style={{ display: 'flex', gap: 6, marginTop: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <span style={hint}>Görünüm:</span>
                {[['yayin', 'Yayın görünümü (logolar)'], ['ayar', 'Bölge ayarı (renkli kutular)']].map(([k, l]) => (
                  <button key={k} onClick={() => { setView(k); setSelRegion(k === 'ayar' ? regionsOf(active)[0] || null : null) }} style={{ background: view === k ? C.accent : '#0D0D14', color: '#fff', border: `1px solid ${view === k ? C.accent : '#3A3938'}`, borderRadius: 999, padding: '5px 12px', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>{l}</button>
                ))}
              </div>
              {view === 'yayin' && (
                <div style={{ ...hint, marginTop: 6 }}>
                  Okunan bilgilerle yayında görünecek hali: alt kartta numara yerine logo, &quot;Team&quot; etiketi yerine takım adı, vuruş satırlarında iki tarafın logosu. Bölgeleri ayarlamak için &quot;Bölge ayarı&quot;na geçin.
                </div>
              )}
              {view === 'ayar' && <div style={{ marginTop: 10 }}>
                <div style={{ ...hint, marginBottom: 6 }}>
                  <b style={{ color: C.text }}>Bölge ayarı:</b> önce aşağıdan hangi bölgeyi çizeceğinizi seçin, sonra görüntünün üstünde fareyle sürükleyin. Her bölge için ayrı ayrı yapın. Yalnız {active + 1}. ekranda okunan bölgeler görünür; başka ekran için küçük görüntüsüne tıklayın. Ayar bu tarayıcıda saklanır.
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {regionsOf(active).length === 0 && <span style={hint}>Bu ekranda okunan bir bölge yok.</span>}
                  {regionsOf(active).map((k) => {
                    const on = k === selRegion
                    const col = REGION_DEFS[k].color
                    return (
                      <button
                        key={k}
                        onClick={() => setSelRegion(k)}
                        style={{ background: on ? col : '#0D0D14', color: on ? '#0A0A12' : C.text, border: `2px solid ${col}`, borderRadius: 999, padding: '5px 12px', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
                      >
                        {on ? 'Çiziliyor: ' : ''}{REGION_DEFS[k].label}
                      </button>
                    )
                  })}
                </div>
              </div>}
            </div>

            <div style={card} data-jobs-card>
              <div style={h3}>Hangi ekran ne yapsın?</div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
                <button type="button" data-preset="3" style={btn(C.accent, '#fff')} onClick={() => changeJobs(THREE_SCREENS)}>3 ekran: 1 harita · 2 maç ve oyuncular · 3 vuruşlar</button>
                <button type="button" data-preset="1" style={btn()} onClick={() => changeJobs(ONE_SCREEN)}>Hepsi 1. ekrandan</button>
              </div>
              {JOB_KEYS.map((k) => (
                <div key={k} data-job={k} style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', padding: '8px 0', borderTop: `1px solid ${C.line}` }}>
                  <span style={{ flex: '1 1 220px', minWidth: 0 }}><span style={{ fontSize: 13, fontWeight: 600 }}>{JOBS[k].label}</span><span style={{ display: 'block', ...hint }}>{JOBS[k].desc}</span></span>
                  {!screens[jobs[k]].kind && <span style={{ fontSize: 12, color: C.warn }}>görüntü yok</span>}
                  <span role="radiogroup" aria-label={JOBS[k].label} style={{ display: 'flex', gap: 4 }}>
                    {SCREENS.map((i) => <button key={i} type="button" role="radio" aria-checked={jobs[k] === i} aria-label={`${i + 1}. ekran`} onClick={() => changeJobs({ ...jobs, [k]: i })} style={{ ...btn(jobs[k] === i ? C.accent : '#2B2A29', '#fff'), width: 40, padding: '8px 0' }}>{i + 1}</button>)}
                  </span>
                </div>
              ))}
            </div>

            <MapFeedCard
              matchId={matchId} drawing={selRegion === MAP_AREA} onDraw={toggleMapArea} onClear={() => setMapBox(jobs.map, null)}
              map={{ screen: jobs.map, hasSource: !!screens[jobs.map].kind, getSource: () => sourceOf(jobs.map), box: mapBoxes[jobs.map] }}
              video={{ screen: jobs.video, hasSource: !!screens[jobs.video].kind, getSource: () => sourceOf(jobs.video), box: rects[jobs.video] }}
              cardStyle={card} titleStyle={h3} btn={btn}
            />

            <div style={card}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
                <div style={h3}>Takım logoları</div>
                <div style={hint}>{teams.length ? `${logoReady}/${teams.length} logo hazır` : 'Maç seçin'}</div>
              </div>
              <div style={{ ...hint, marginBottom: 8 }}>
                Oyunda alt karttaki numara okununca o numaralı takımın logosu gelir. Numara = takımın slot numarası. Logosu olmayan takımda kısaltma görünür; logo &quot;Maç ve Takımlar&quot;dan ya da takım sayfasından yüklenir.
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 8 }}>
                {teams.map((t) => {
                  const on = spectTeam?.id === t.id
                  return (
                    <div key={t.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: 8, borderRadius: 8, background: on ? 'rgba(23,69,184,0.15)' : '#0D0D14', border: `1px solid ${on ? 'var(--brand)' : C.line}` }}>
                      <span style={{ fontWeight: 800, fontSize: 18, width: 26, textAlign: 'center', color: C.text }}>{t.slotNo || '—'}</span>
                      <span style={{ background: '#0E0E10', borderRadius: 6, padding: 2, display: 'flex' }}><TeamMark team={t} size={36} ok={logoState[t.id] === 'ok'} /></span>
                      <span style={{ minWidth: 0 }}>
                        <span style={{ display: 'block', fontSize: 12, fontWeight: 700, color: C.text, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{t.teamName}</span>
                        <span style={{ display: 'block', fontSize: 11, color: logoState[t.id] === 'ok' ? C.ok : C.warn }}>{logoState[t.id] === 'ok' ? 'Logo hazır' : logoState[t.id] === 'yok' ? 'Logo yok' : 'Yükleniyor…'}{on ? ' · izleniyor' : ''}</span>
                      </span>
                    </div>
                  )
                })}
              </div>
            </div>

            <div style={card}>
              <div style={h3}>Okunan bölgeler</div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: 8 }}>
                {REGION_KEYS.map((k) => {
                  const r = tick.reads?.[k]
                  return (
                    <button key={k} onClick={() => pickRegion(k)} style={{ textAlign: 'left', background: k === selRegion ? 'rgba(212,162,46,0.12)' : '#0D0D14', border: `1px solid ${k === selRegion ? C.accent : C.line}`, borderLeft: `4px solid ${REGION_DEFS[k].color}`, borderRadius: 8, padding: 10, color: C.text, cursor: 'pointer' }}>
                      <div style={{ fontSize: 12, fontWeight: 700 }}>{REGION_DEFS[k].label} <span style={{ color: C.accent }}>· {jobs[REGION_JOB[k]] + 1}. ekran</span></div>
                      <div style={{ fontSize: 11, color: C.dim, marginBottom: 4 }}>{REGION_DEFS[k].hint}</div>
                      <div style={{ fontSize: 12, fontFamily: 'monospace', whiteSpace: 'pre-wrap', maxHeight: 64, overflow: 'hidden', color: r?.text ? C.text : C.dim }}>{r ? (r.text || (r.empty ? '(boş)' : '—')) : '—'}</div>
                    </button>
                  )
                })}
              </div>
              {REGION_DEFS[selRegion] && (
                <div style={{ marginTop: 12 }}>
                  <div style={{ ...hint, marginBottom: 6 }}>Seçili bölgenin okumaya giden hali (siyah yazı görünmeli): <b style={{ color: C.text }}>{REGION_DEFS[selRegion].label}</b></div>
                  {regionPreview ? <img src={regionPreview} alt="Bölge önizlemesi" style={{ maxWidth: '100%', maxHeight: 160, background: '#fff', borderRadius: 4 }} /> : <div style={hint}>Kaynak yok.</div>}
                  <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                    <button style={btn()} onClick={resetBoxes}>{active + 1}. ekranın bölgelerini varsayılana döndür</button>
                  </div>
                </div>
              )}
            </div>

            {/* 2026-12-15 (a3/a1) — isteğe bağlı alanlar */}
            <div style={card} data-vision-optional>
              <div style={h3}>İsteğe bağlı alanlar</div>
              <div style={{ ...hint, marginBottom: 8 }}>Bu iki alanın yeri elimizdeki örnek ekranlarda yoktu, varsayılan kutular yalnız başlangıçtır. Önce &quot;Bölge ayarı&quot; görünümünde kendi ekranınızda çizin, sonra açın.</div>
              {[['zone', 'Bölge sayacını oku', 'Kalan süre (ör. 1:25) okunur, tam harita ve canlı ekrandaki SÜRE kendiliğinden güncellenir ("Kalan oyuncu / takım" gönderimi açıkken).'], ['results', 'Sonuç tablosu okumayı aç', 'Maç sonu tablosu yalnız aşağıdaki düğmeyle okunur; sonuç panelde ÖNERİ olarak bekler, onaylanmadan puana yazılmaz.']].map(([k, l, d]) => (
                <label key={k} style={{ display: 'flex', gap: 8, alignItems: 'flex-start', marginBottom: 8, cursor: 'pointer' }}>
                  <input type="checkbox" data-optional={k} checked={!!optional[k]} onChange={(e) => { const v = { ...optional, [k]: e.target.checked }; setOptional(v); saveOptional(v) }} style={{ marginTop: 3 }} />
                  <span><span style={{ fontSize: 13, color: C.text, fontWeight: 600 }}>{l}</span><span style={{ display: 'block', ...hint }}>{d}</span></span>
                </label>
              ))}
              {optional.results && (
                <div style={{ marginTop: 6 }}>
                  <button style={btn(C.accent, '#0D0D14')} data-read-results disabled={!screens[jobs.counters].kind} onClick={readResultsTable}>Sonuç tablosunu oku</button>
                  {resultsRead && (
                    <div style={{ marginTop: 10 }}>
                      {resultsRead.rows.length === 0 ? <div style={hint}>Tablo satırı bulunamadı. Bölgeyi tablonun üstüne çizdiğinizden emin olun.</div> : resultsRead.rows.map((r) => (
                        <div key={r.placement} style={{ display: 'flex', gap: 8, fontSize: 12, padding: '2px 0', color: r.team ? C.text : C.warn }}>
                          <b style={{ width: 28 }}>{r.placement}.</b>
                          <span style={{ flex: 1 }}>{r.teamName}</span>
                          <span>{r.team ? `→ ${teamLabelOf(r.team)}` : 'eşlenemedi'}</span>
                          {r.kills !== undefined && <span style={{ color: C.dim }}>{r.kills} kill</span>}
                        </div>
                      ))}
                      {resultsRead.rows.length > 0 && (
                        <button style={{ ...btn(), marginTop: 8 }} data-send-results disabled={!settings.send} onClick={sendResultsTable}>{settings.send ? 'Panele öneri olarak gönder' : 'Göndermek için "Yayına gönder"i açın'}</button>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          <div>
            <div style={card}>
              <div style={h3}>Ne gönderilsin?</div>
              {[
                ['kills', 'Vuruşlar', 'Okunan vuruş hemen ekrana gelir ve puana işlenir; panelde onaylar ya da reddedersiniz.'],
                ['counters', 'Kalan oyuncu / takım', 'Sol üstteki sayılar ekrandaki grafiklere yansır.'],
                ['spectate', 'İzlenen oyuncu → kamera', 'Hangi oyuncuyu izliyorsanız onun takımı seçilir ve kamerası açılır.'],
                ['autoWwcd', '"Maç sona erdi" → kazanan ekranı', 'Yazı görülünce son ayakta kalan takım 1. yazılır ve WWCD sahnesi yayına alınır.'],
                ['autoRoster', 'Öğrenilen adı kadroya ekle', 'Alt karttan öğrenilen ad kadroda yoksa takımına eklenir; kill\'leri oyuncuya da yazılır (WWCD ve oyuncu sıralamaları dolar).'],
              ].map(([k, l, d]) => (
                <label key={k} style={{ display: 'flex', gap: 10, padding: '8px 0', borderTop: `1px solid ${C.line}`, cursor: 'pointer' }}>
                  <input type="checkbox" checked={!!settings[k]} onChange={(e) => setSettings((s) => ({ ...s, [k]: e.target.checked }))} style={{ marginTop: 3 }} />
                  <span><span style={{ fontSize: 13, fontWeight: 600 }}>{l}</span><br /><span style={hint}>{d}</span></span>
                </label>
              ))}
              <label style={{ display: 'flex', gap: 10, padding: '8px 0', borderTop: `1px solid ${C.line}`, alignItems: 'flex-start' }}>
                <select className="input" value={settings.holdBelow || 0} onChange={(e) => setSettings((s) => ({ ...s, holdBelow: Number(e.target.value) }))} style={{ width: 110, fontSize: 12 }}>
                  <option value={0}>Kapalı</option>
                  <option value={70}>%70 altı</option>
                  <option value={80}>%80 altı</option>
                  <option value={90}>%90 altı</option>
                  <option value={101}>Hepsi</option>
                </select>
                <span><span style={{ fontSize: 13, fontWeight: 600 }}>Emin olunmayan vuruş onaya düşsün</span><br /><span style={hint}>Okuma güveni seçilen değerin altındaysa vuruş puana yazılmaz ve ekrana gelmez; yayın panelinde &quot;Onay bekliyor&quot; olarak durur.</span></span>
              </label>
            </div>

            <div style={card}>
              <div style={h3}>Şu an</div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, fontSize: 13 }}>
                <Stat label="Kalan oyuncu" value={hud.remainingPlayers ?? '—'} />
                <Stat label="Kalan takım" value={hud.remainingTeams ?? '—'} />
                <Stat label="İzlenen" value={hud.spectatedName ? `${hud.spectatedName}` : '—'} sub={spectTeam ? teamLabelOf(spectTeam) : ''} />
                <Stat label="Okuma hızı" value={tick.stats?.killLoopMs ? `${tick.stats.killLoopMs} ms` : '—'} sub={tick.stats?.hudLoopMs ? `alt kart/sayaç ${tick.stats.hudLoopMs} ms` : ''} />
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 10, fontSize: 12 }}>
                {[['kills', 'okunan vuruş', C.text], ['sent', 'gönderilen', C.ok], ['dup', 'tekrar', C.dim], ['unknown', 'tanınmayan', C.warn], ['knocks', 'yere düşürme', C.blue], ['held', 'onaya düşen', C.warn], ['errors', 'hata', C.bad]].map(([k, l, col]) => (
                  <span key={k} style={{ padding: '3px 8px', borderRadius: 999, background: '#0D0D14', border: `1px solid ${C.line}`, color: col }}>{counts[k]} {l}</span>
                ))}
              </div>
            </div>

            <div style={card}>
              <div style={h3}>Simge soruları {iconAsks.length > 0 && <span style={{ color: C.warn }}>({iconAsks.length})</span>}</div>
              <div style={{ ...hint, marginBottom: 8 }}>Vuruş satırındaki simge örneklerden birine kesin benzemezse tahmin edilmez, burada sorulur; cevap verene kadar puana yazılmaz. Cevabınız örnek olarak saklanır, aynı simge bir daha sorulmaz. Öğrenilen simge: {learnedCount}{learnedCount > 0 && <> · <button type="button" onClick={resetLearnedIcons} style={{ background: 'none', border: 'none', color: C.blue, cursor: 'pointer', padding: 0, fontSize: 12 }}>sıfırla</button></>}</div>
              {iconAsks.length === 0 && <div style={hint}>Yok.</div>}
              {iconAsks.map((a) => (
                <div key={a.token} style={{ borderTop: `1px solid ${C.line}`, padding: '8px 0', fontSize: 12 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span style={{ fontWeight: 700 }}>{a.killerName}</span>
                    {a.icon
                      ? <img src={a.icon} alt="satırdaki simge" style={{ height: 28, background: '#1A1A22', padding: '2px 6px', borderRadius: 4 }} />
                      : <span style={{ color: C.dim }}>(simge kesilemedi)</span>}
                    <span style={{ fontWeight: 700 }}>{a.victimName}</span>
                  </div>
                  <div style={{ color: C.dim, margin: '4px 0 6px' }}>{a.reason}</div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {KILL_KINDS.map((kd) => (
                      <button key={kd} type="button" className="btn-secondary" style={{ fontSize: 12, padding: '4px 8px' }} onClick={() => answerIconAsk(a, kd)}>{KIND_LABEL[kd]}</button>
                    ))}
                    <button type="button" className="btn-secondary" style={{ fontSize: 12, padding: '4px 8px', color: C.dim }} onClick={() => dropIconAsk(a)}>Vuruş değil</button>
                  </div>
                </div>
              ))}
            </div>

            <div style={card}>
              <div style={h3}>Tanınmayan adlar</div>
              <div style={{ ...hint, marginBottom: 8 }}>Vuruş yazısında bir ad maçtaki hiçbir oyuncuya benzemediyse burada çıkar. Takımını seçin; satır ekranda dururken bir sonraki okumada vuruş işlenir. Kaçanı &quot;Puan girişi&quot;nden elle girebilirsiniz.</div>
              {unknowns.length === 0 && <div style={hint}>Yok.</div>}
              {unknowns.map((u) => (
                <div key={u.id} style={{ borderTop: `1px solid ${C.line}`, padding: '8px 0', fontSize: 12 }}>
                  {[['Vuran', u.killerText, u.killer], ['Vurulan', u.victimText, u.victim]].map(([l, text, known]) => (
                    <div key={l} style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 4 }}>
                      <span style={{ width: 56, color: C.dim }}>{l}</span>
                      <span style={{ flex: 1, fontFamily: 'monospace' }}>{text}</span>
                      {known
                        ? <span style={{ color: C.ok }}>{teamLabelOf(teams.find((t) => t.id === known.teamId))}</span>
                        : (
                          <select className="input" style={{ maxWidth: 170, fontSize: 12 }} value={aliases[normName(text)]?.teamId || ''} onChange={(e) => mapName(text, e.target.value)}>
                            <option value="">takım seç…</option>
                            {teams.map((t) => <option key={t.id} value={t.id}>{teamLabelOf(t)}</option>)}
                          </select>
                        )}
                    </div>
                  ))}
                </div>
              ))}
            </div>

            <div style={card}>
              <div style={h3}>Öğrenilen adlar ({Object.keys(aliases).length})</div>
              <div style={{ ...hint, marginBottom: 8 }}>Oyundaki ad, paneldeki kadro adından farklıysa sistem alt karttan öğrenir. Yanlışsa düzeltin ya da silin.</div>
              <div style={{ maxHeight: 220, overflow: 'auto' }}>
                {Object.entries(aliases).map(([k, a]) => (
                  <div key={k} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '4px 0', fontSize: 12, borderTop: `1px solid ${C.line}` }}>
                    <span style={{ flex: 1, fontFamily: 'monospace' }}>{a.name}</span>
                    <span style={{ color: C.dim, fontSize: 11 }}>{a.source}</span>
                    {!a.playerId && !(match?.players || []).some((p) => p.teamId === a.teamId && normName(p.nickname) === k) && (
                      <button style={{ ...btn(), padding: '4px 8px', fontSize: 12 }} onClick={() => addToRoster(a.name, a.teamId, 'elle')} title="Kill'leri oyuncuya da yazılsın">Kadroya ekle</button>
                    )}
                    <select className="input" style={{ maxWidth: 160, fontSize: 12 }} value={a.teamId} onChange={(e) => mapName(a.name, e.target.value)}>
                      {teams.map((t) => <option key={t.id} value={t.id}>{teamLabelOf(t)}</option>)}
                    </select>
                    <button style={{ ...btn(), padding: '4px 8px', fontSize: 12 }} onClick={() => mapName(a.name, null)}>Sil</button>
                  </div>
                ))}
              </div>
            </div>

            <div style={card}>
              <div style={h3}>Kayıt</div>
              <div style={{ maxHeight: 320, overflow: 'auto', fontSize: 12, fontFamily: 'monospace' }}>
                {log.length === 0 && <div style={hint}>Henüz bir şey okunmadı.</div>}
                {log.map((l) => (
                  <div key={l.id} style={{ padding: '3px 0', borderTop: `1px solid ${C.line}`, color: l.type === 'error' ? C.bad : l.type === 'warn' ? C.warn : l.type === 'kill' ? C.ok : l.type === 'finish' ? C.accent : C.dim }}>
                    <span style={{ color: '#6C6C76' }}>{l.at}</span> {l.text}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

function Stat({ label, value, sub }) {
  return (
    <div style={{ background: '#0D0D14', border: `1px solid ${C.line}`, borderRadius: 8, padding: 10 }}>
      <div style={{ fontSize: 11, color: C.dim }}>{label}</div>
      <div style={{ fontSize: 16, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{value}</div>
      {sub ? <div style={{ fontSize: 11, color: C.dim }}>{sub}</div> : null}
    </div>
  )
}
