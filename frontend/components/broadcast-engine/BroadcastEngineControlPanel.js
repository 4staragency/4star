import { useState, useEffect, useCallback } from 'react'
import api from '../../lib/api'
import toast from 'react-hot-toast'
import { section } from './styles'
import MatchSelector from './MatchSelector'
import MatchControlPanel from './MatchControlPanel'
import IncidentPanel from './IncidentPanel'
import ReadinessCard from './ReadinessCard' // 2026-12-21 (B1) yayına hazır mı?
import ExtraScreensPanel from './ExtraScreensPanel' // 2026-12-21 (B2-B5)
import SponsorReportCard from './SponsorReportCard' // 2026-12-21 (B6)
import ChaptersCard from './ChaptersCard' // 2026-12-21 (B7)
import RehearsalCard from './RehearsalCard' // 2026-12-21 (B9)
import PhoneRemoteCard from './PhoneRemoteCard' // 2026-12-21 (B8)
import ObsCollectionCard from './ObsCollectionCard' // 2026-12-22 (A5)
import SetupWizard from './SetupWizard' // 2026-12-22 (A4)
import { BrandPanel, StingerPanel, TickerPanel, AutoDirectorPanel, AutoPostPanel, ChatSettingsPanel, PollsPanel } from './AdvancedSettingsPanels' // 2026-12-22
import useAutoReplay from '../../hooks/useAutoReplay' // 2026-12-22 (C2)
import HealthPanel from './HealthPanel'
import LiveHealthCard from './LiveHealthCard' // 2026-12-22 (E2)
import PresenceBanner from './PresenceBanner' // 2026-12-22 (E4)
import PlayerArchivePanel from './PlayerArchivePanel' // 2026-12-22 (F2/F3)
import LeaguePanel from './LeaguePanel' // 2026-12-22 (F1)
import OverlayHealthPanel from './OverlayHealthPanel'
import PubgDataCenterPanel from './PubgDataCenterPanel'
import SceneSwitcher, { LiveInfoPanel } from './SceneSwitcher'
import LiveLayersCard, { LAYER_KEYS } from './LiveLayersCard' // 2026-12-19 canlı ekran aç/kapa
import { parseLayers } from '../broadcast/liveLayers'
import ScoreEditor from './ScoreEditor'
import LobbyMappingPanel from './LobbyMappingPanel'
import SlotBoardPanel from './SlotBoardPanel' // 2026-12-20 slot tablosu (1-25) + odaya/Discord/WhatsApp paylaşma
import RosterPanel from './RosterPanel' // 2026-12-15 — kadro düzenleme + kayıtsız takımlar
import LockAuditPanel from './LockAuditPanel'
import CameraSourcePanel from './CameraSourcePanel'
import ScoreRulePanel from './ScoreRulePanel'
import ScoreReviewPanel from './ScoreReviewPanel'
import LivePreviewPanel from './LivePreviewPanel'
import ReplayMarkerPanel from './ReplayMarkerPanel'
import OverlayTokenPanel from './OverlayTokenPanel'
import ThemeAssetPanel from './ThemeAssetPanel'
import SponsorManager from './SponsorManager'
import AuditLogPanel from './AuditLogPanel'
import ReportsPanel from './ReportsPanel'
import PermissionsPanel from './PermissionsPanel'
import NotificationSettingsPanel from './NotificationSettingsPanel'
import ObsWebSocketPanel from './ObsWebSocketPanel'
import ObsBridgePanel from './ObsBridgePanel'
import PcobExportPanel from './PcobExportPanel'
import VisionPanel from './VisionPanel'
import BroadcastOptionsPanel from './BroadcastOptionsPanel' // 2026-12-15 paket 2
import MatchInfoPanel from './MatchInfoPanel'
import DayProgramPanel from './DayProgramPanel' // 2026-12-16 günün 6 maçı + harita fotoğrafları
import StartingScreenPanel from './StartingScreenPanel' // 2026-12-16 yayın başlıyor ekranı düzenleyici
import LeaderboardSettingsPanel from './LeaderboardSettingsPanel' // 2026-12-16 puan tablosu düzenleyici
import ResultsToolsPanel from './ResultsToolsPanel'
import LiveToolsPanel from './LiveToolsPanel'
import useObsWebSocket, { getObsConfig } from '../../hooks/useObsWebSocket'

const FRONTEND_URL = process.env.NEXT_PUBLIC_FRONTEND_URL || (typeof window !== 'undefined' ? window.location.origin : '')

// Navigasyon: üstte 6 bölüm düğmesi (mobilde de sarılarak aynı ızgara; eski
// sabit alt menü kaldırıldı), seçili bölümün alt sekmeleri ve açıklaması.
// "Bağlı ekranlar" (OverlayHealthPanel) önceden her zaman üstteydi; artık
// "OBS ve Ekranlar" altında.
// 2026-12-14 (kullanıcı: "çok karmaşık, hangi tuş ne işe yarıyor belli değil;
// sade ve düzenli olsun") — 17 İngilizce sekme 6 Türkçe bölüme toplandı. Her
// bölümün ve sekmenin tek cümlelik açıklaması ekranda yazar. Sekme anahtarları
// ve altındaki bileşenler aynı; yalnız gruplama/etiket değişti.
const GROUPS = [
  { key: 'yayin', label: 'Canlı Yayın', desc: 'Maç sırasında burada çalışırsınız: maçı başlatın, ekrana gelecek sahneyi seçip yayına alın.', tabs: [
    { key: 'live', label: 'Yayın masası', desc: 'Maç durumu, sahne seçimi, önizleme ve ekrandaki bilgiler — yukarıdan aşağıya sırayla.' },
    { key: 'chatvote', label: 'İzleyici anketi', desc: 'Anket ya da maç tahmini açın, ekrana alın; izleyiciler siteden ya da Twitch/YouTube sohbetinden oy verir.' },
    { key: 'wizard', label: 'Kurulum sihirbazı', desc: 'İlk yayından önce: maç, takımlar, logolar, OBS dosyası ve prova — beş adımda.' },
  ] },
  { key: 'mac', label: 'Maç ve Takımlar', desc: 'Maçtan önce takımları ve oyuncuları hazırlayın; maç sırasında kill ve sıraları girin.', tabs: [
    { key: 'slots', label: 'Slotlar', desc: 'Hangi takım hangi slotta (1-25). Bir kez doldurun, her maça gelsin; turnuva odasına, Discord ya da WhatsApp’a gönderin.' },
    { key: 'matchinfo', label: 'Maç bilgileri', desc: 'Harita, gün, aşama, grup, planlanan saat (başlıklar, maç programı ve tam harita bunları gösterir).' },
    { key: 'dayprogram', label: 'Günün maç programı', desc: 'Günün 6 maçı: haritayı seçin, maçların yerini değiştirin, eksik maçları oluşturun ve harita fotoğraflarını yükleyin (Yayın başlıyor ekranının altı).' },
    // 2026-12-21 (A3) — "Lobi kontrolü" ayrı sekme değil, Kadro'nun altında.
    { key: 'roster', label: 'Kadro ve lobi', desc: 'Takım adı, etiketi, logosu ve numarası; oyuncu ekle, değiştir, taşı. Altta lobi kontrolü: eksikler, önceki maçtan kopyalama, CSV ile toplu yükleme.' },
    { key: 'scoring', label: 'Puan girişi', desc: 'Kill ve sıra girin; gerekirse düzeltme, ceza ya da diskalifiye uygulayın. Takım/oyuncu eklemek için Kadro ve lobi.' },
    { key: 'ai', label: 'Yapay zekâ gözlemci', desc: 'Oyun ekranını okuyup vuruşları, kalan sayıları, izlenen oyuncuyu ve maç sonunu kendiliğinden yayına getirir, oyundaki haritayı canlı aktarır; okunan vuruşları buradan onaylayın.' },
    // 2026-12-21 (A1) — "Otomatik veri (PUBG)" kaldırıldı: gerçek PCOB bağlantısı yok, yalnız sahte veri çalışıyordu → Yönetim → Test araçları.
  ] },
  { key: 'sonuc', label: 'Sonuçlar', desc: 'Maç bittikten sonra sonuçları kontrol edin; puan kurallarını belirleyin.', tabs: [
    { key: 'review', label: 'Kontrol ve geçmiş', desc: 'Kesinleştirmeden önce eksik/çakışan sıra ve kill’leri gösterir; yapılan düzeltmeleri gerekçeyle geri alırsınız.' },
    { key: 'rules', label: 'Puan kuralı', desc: 'Kill başına puan ve sıralama puanları, hazır şablonlar, smash point ve otomatik eleme sırası (turnuvanın tamamı için geçerli).' },
    { key: 'league', label: 'Lig / sezon', desc: 'Bu turnuvayı bir lige bağlayın; birden fazla turnuvanın toplam sıralaması (yayın ekranı: Lig sıralaması).' },
      { key: 'archive', label: 'Oyuncu arşivi ve Excel', desc: 'Oyuncuların turnuva ya da organizasyon geneli toplamları; sonuçları üç sayfalık Excel dosyası olarak indirin.' },
    { key: 'tools', label: 'Aşamalar, MVP ve rapor', desc: 'Smash point durumu, grup/aşama sıralamaları ve üst tura aktarma, turnuva MVP, PDF rapor ve maç sonu paylaşım görseli.' },
  ] },
  { key: 'obs', label: 'OBS ve Ekranlar', desc: 'Yayın programınızı (OBS) bağlayın; kameraları ve tekrar görüntülerini yönetin.', tabs: [
    { key: 'overlays', label: 'OBS linkleri', desc: 'OBS’e eklenecek ekran linklerini üretin ve eskileri iptal edin.' },
    { key: 'screens', label: 'Bağlı ekranlar', desc: 'Şu an açık olan OBS ekranları; takılan ekranı buradan yeniden yükleyin.' },
    { key: 'cameras', label: 'Kameralar', desc: 'Oyuncu/takım kameralarının linkleri (Canlı maç ekranının sağ altındaki kutu).' },
    { key: 'replay', label: 'Tekrar (replay)', desc: 'Önemli anı işaretleyin (olay türü, oyuncu, zaman), tek tuşla tekrar ekranına alın, bitince canlı maça dönün.' },
    { key: 'pcob', label: 'PCOB logo paketi', desc: 'Gözlemci programı (PCOB) için takım logoları ve renk ayar dosyasını tek tuşla indirin.' },
    // 2026-12-21 (A2) — masaüstü uygulaması + köprü + doğrudan bağlantı tek sekmede.
    { key: 'obsconnect', label: 'OBS bağlantısı', desc: 'OBS’i panelden yönetmek için: güvenli köprü programı ya da bu tarayıcıdan doğrudan bağlantı.' },
  ] },
  { key: 'gorunum', label: 'Görünüm', desc: 'Yayın ekranlarının renkleri, logosu ve sponsorları.', tabs: [
    { key: 'starting', label: 'Yayın başlıyor ekranı', desc: 'Başlık, alt başlık, duyuru şeridi, sponsorlar, sosyal medya hesapları ve geri sayım. Yazdıkça önizlemede görünür.' },
    { key: 'extrascreens', label: 'Yeni ekranlar', desc: 'Turnuva şampiyonu, maç arası ve yayın kapanışı ekranlarının yazıları; yorumcu isim bandı.' },
    { key: 'leaderboard', label: 'Puan tablosu', desc: 'Puan tablosunun başlığı, tam ekran ya da yan panel, konumu, boyutu, sütunları ve elenen takımların görünüşü. Canlı maç ekranındaki tablo da bu ayarları kullanır.' },
    { key: 'themes', label: 'Tema ve logo', desc: 'Renkler, yazı tipi, turnuva logosu ve arka plan.' },
    { key: 'options', label: 'Yayın seçenekleri', desc: 'Ekran dili, sesler, kazanma olasılığı, izleyici tahmini, herkese açık sonuç sayfası, ana görsel ve maç sonu sahne akışı.' },
    { key: 'brand', label: 'Kurumsal marka', desc: 'Kendi renkleriniz, yazı tipiniz ve geçiş perdeniz.' },
    { key: 'ticker', label: 'Kayan şerit', desc: 'Canlı maç ekranında kayan bilgi şeridi: kendi yazılarınız, genel sıralama ve sıradaki maç.' },
    { key: 'sponsors', label: 'Sponsorlar', desc: 'Ekranlarda dönen sponsor logoları, nerede görünecekleri ve her sponsorun yayında ne kadar göründüğü (rapor, PDF).' },
  ] },
  { key: 'yonetim', label: 'Yönetim', desc: 'Kayıtlar, yetkiler ve sistem durumu. Maç sırasında genelde gerekmez.', tabs: [
    { key: 'automation', label: 'Otomasyon', desc: 'Otomatik yönetmen (kesinleşince sonuç ekranları sırayla), seri vuruşta OBS tekrar kaydı, maç sonu Discord paylaşımı.' },
    { key: 'audit', label: 'Kayıtlar ve raporlar', desc: 'Kim ne zaman ne yaptı; maç raporlarını CSV olarak indirin; YouTube bölüm listesi.' },
    { key: 'health', label: 'Sistem durumu', desc: 'Veri kaynağı, OBS köprüsü ve linklerin çalışıp çalışmadığı (yeşil = sorun yok).' },
    { key: 'notifications', label: 'Bildirimler', desc: 'Sorun olduğunda kime ve nasıl bildirim gideceği.' },
    { key: 'settings', label: 'Operatör ekibi', desc: 'Ekip üyelerine bu turnuvada görev verin (yönetmen, skorcu, lobi, tasarım).' },
    { key: 'testtools', label: 'Prova ve test', desc: 'Prova modu (turnuvanın ayrı kopyasında baştan sona deneme) ve sahte veri araçları. Sahte veriyi gerçek maçta kullanmayın.' },
    // 2026-12-21 (A5) — eski "Kilitler ve teknik aralar"; teknik ara artık yayın masasında.
    { key: 'incidents', label: 'Teknik geçmiş', desc: 'Geçmiş teknik aralar, aynı işi iki kişinin yapmasını önleyen kilitler ve yedek anlık görüntüler. Teknik arayı başlatmak için Yayın masası → Teknik ara.' },
  ] },
]
const TAB_DEFS = GROUPS.flatMap((g) => g.tabs.map((t) => ({ ...t, group: g.key })))

// İlk kez kullanan için 5 adımlık kısa yol.
const HOW_TO = [
  ['Maçı seçin', 'Yukarıdaki listeden oynanacak maçı seçin ya da “+ Yeni maç” ile açın.'],
  ['Takımları hazırlayın', '“Maç ve Takımlar → Slotlar”ı bir kez doldurun; takım adı, logo ve oyuncular için “Kadro ve lobi” (önceki maçtan kopyalama da orada).'],
  ['OBS’i bağlayın', '“Canlı Yayın → Kurulum sihirbazı” ya da “OBS ve Ekranlar → OBS linkleri”nden hazır OBS dosyasını indirip OBS’te Sahne Koleksiyonu → İçe Aktar ile açın. Bir kez yapılır.'],
  ['Yayını yönetin', '“Başlat”a basın, sahneyi seçin, önizlemede kontrol edip “Yayına al”a basın.'],
  ['Maçı kapatın', '“Bitir” → “Sonuçlar”dan kontrol → “Kesinleştir”. Puanlar genel sıralamaya işlenir.'],
]

// Aşama 4 — bu bileşen önceden pages/admin/broadcast-engine/[tournamentId].js'in
// TAMAMIYDI (tek layout'a bağlıydı). 2026-07-31 — org kullanıcıları turnuvaya
// tıklayınca kendilerini platform staff'ının paylaşılan AdminLayout'unda
// (tüm kullanıcı/ödeme/organizasyon nav linkleriyle) buluyordu — kafa
// karıştırıcı ve yanlıştı. Artık bu bileşen SADECE panel içeriğini üretir,
// layout'tan (AdminLayout vs OrgLayout) tamamen bağımsız — iki ayrı sayfa
// (admin/broadcast-engine/[tournamentId].js staff için, org/broadcast-engine/
// [tournamentId].js org kendi üyeleri için) kendi layout'larıyla sarar.
// Guard (useBroadcastEngineGuard) da bilinçli olarak burada DEĞİL, çağıran
// sayfada — her sayfa "yetkisizse nereye yönlendir" kararını kendi verir.
export default function BroadcastEngineControlPanel({ tournamentId }) {
  const [tournament, setTournament] = useState(null)
  const [matches, setMatches] = useState([])
  const [selectedMatchId, setSelectedMatchId] = useState(null)
  // Navigasyon durumu: seçili sekme (bölüm sekmeden türetilir).
  const [activeTab, setActiveTab] = useState('live')
  const [showHowTo, setShowHowTo] = useState(false)
  const activeTabDef = TAB_DEFS.find((t) => t.key === activeTab) || TAB_DEFS[0]
  const activeGroup = GROUPS.find((g) => g.key === activeTabDef.group)
  const [matchState, setMatchState] = useState(null)
  const [teams, setTeams] = useState([])
  const [loading, setLoading] = useState(true)

  const [newMatchForm, setNewMatchForm] = useState({ matchNo: 1, totalMatches: 12, stageName: 'Grand Finals', mapName: '', groupId: '' })
  const [manualAdjust, setManualAdjust] = useState({})
  const [placementInput, setPlacementInput] = useState({})
  const [dqForm, setDqForm] = useState({})
  const [liveStateForm, setLiveStateForm] = useState({ remainingPlayers: 64, remainingTeams: 16, circleStage: 1, zoneTimerSeconds: 0 })
  const [rollbackReason, setRollbackReason] = useState('')
  const [countdownInput, setCountdownInput] = useState(60)

  const [overlayTokens, setOverlayTokens] = useState([])
  const [lastGeneratedToken, setLastGeneratedToken] = useState(null)
  const [tokenLabel, setTokenLabel] = useState('')
  const [tokenAllowedIp, setTokenAllowedIp] = useState('')

  const [sponsors, setSponsors] = useState([])

  // Faz 1/3 — turnuva teması (BroadcastTheme) + marka assetleri (BroadcastAsset)
  const [theme, setTheme] = useState(null)
  const [themeForm, setThemeForm] = useState({ primaryColor: '', primaryDark: '', backgroundColor: '', accentColor: '', fontFamily: '' })
  const [assets, setAssets] = useState([])
  const [assetUploading, setAssetUploading] = useState(false)


  // Denetim madde-8: eşzamanlı admin çakışması — soft-lock. lockedByOther
  // doluysa kritik kontroller (skor/sahne) devre dışı bırakılır.
  const [lockedByOther, setLockedByOther] = useState(null)

  // Aşama 11 — OBS WebSocket (opsiyonel, gerçek bir OBS örneğine karşı test
  // edilemedi — bkz. hooks/useObsWebSocket.js). Bağlantı tarayıcıdan kurulur.
  const obs = useObsWebSocket()
  useAutoReplay(tournamentId, obs)

  const fetchMatches = useCallback(async () => {
    if (!tournamentId) return
    try {
      const r = await api.get(`/broadcast/tournaments/${tournamentId}/matches`)
      setMatches(r.data.matches || [])
    } catch (e) {
      toast.error(e.response?.data?.message || 'Maçlar yüklenemedi')
    }
  }, [tournamentId])

  const fetchMatchState = useCallback(async (matchId) => {
    if (!matchId) return
    try {
      const r = await api.get(`/broadcast/matches/${matchId}`)
      setMatchState(r.data.match)
    } catch (e) { toast.error('Maç durumu yüklenemedi') }
  }, [])

  const fetchOverlayTokens = useCallback(async () => {
    if (!tournamentId) return
    try {
      const r = await api.get(`/broadcast/tournaments/${tournamentId}/overlay-tokens`)
      setOverlayTokens(r.data.tokens || [])
    } catch (e) {}
  }, [tournamentId])

  useEffect(() => {
    if (!tournamentId) return
    setLoading(true)
    Promise.all([
      // 2026-12-20 — tek turnuva özeti: yalnız yayın için açılan (sitede listelenmeyen) turnuvalar da gelir
      api.get(`/broadcast/tournaments/${tournamentId}/summary`).then(r => setTournament(r.data.tournament || null)).catch(() => setTournament(null)),
      api.get('/manage/teams').then(r => setTeams(r.data.teams || [])).catch(() => setTeams([])),
      fetchMatches(),
      fetchOverlayTokens(),
    ]).finally(() => setLoading(false))
  }, [tournamentId, fetchMatches, fetchOverlayTokens])

  useEffect(() => {
    if (selectedMatchId) {
      fetchMatchState(selectedMatchId)
    } else {
      setMatchState(null)
    }
  }, [selectedMatchId, fetchMatchState])

  // Denetim madde-8: seçili maç değişince kilidi almayı dener, 15sn'de bir
  // yeniler (LOCK_TTL_MS=30sn'nin yarısı — sekme arka planda kalsa bile TTL
  // dolmadan yenilenir), sayfadan ayrılırken/maç değişince bırakır. Kilit
  // başka bir admin'de ise engellemez ama lockedByOther set edilir — UI bunu
  // kullanarak kritik butonları devre dışı bırakır.
  useEffect(() => {
    if (!selectedMatchId) { setLockedByOther(null); return }
    let cancelled = false
    const tryAcquire = () => {
      api.post(`/broadcast/matches/${selectedMatchId}/lock`)
        .then(() => { if (!cancelled) setLockedByOther(null) })
        .catch((e) => { if (!cancelled && e.response?.status === 409) setLockedByOther(e.response.data.holder || {}) })
    }
    tryAcquire()
    const interval = setInterval(tryAcquire, 15000)
    return () => {
      cancelled = true
      clearInterval(interval)
      api.delete(`/broadcast/matches/${selectedMatchId}/lock`).catch(() => {})
    }
  }, [selectedMatchId])

  useEffect(() => {
    if (!tournament?.organization?.id) return
    api.get(`/broadcast/organizations/${tournament.organization.id}/sponsors`)
      .then(r => setSponsors(r.data.sponsors || []))
      .catch(() => {})
  }, [tournament])

  useEffect(() => {
    if (!tournamentId) return
    api.get(`/broadcast/tournaments/${tournamentId}/theme`)
      .then(r => {
        const t = r.data.theme
        setTheme(t)
        if (t) setThemeForm({ primaryColor: t.primaryColor || '', primaryDark: t.primaryDark || '', backgroundColor: t.backgroundColor || '', accentColor: t.accentColor || '', fontFamily: t.fontFamily || '' })
      })
      .catch(() => {})
  }, [tournamentId])

  useEffect(() => {
    if (!tournament?.organization?.id) return
    api.get(`/broadcast/organizations/${tournament.organization.id}/assets`)
      .then(r => setAssets(r.data.assets || []))
      .catch(() => {})
  }, [tournament])

  const reloadMatch = () => selectedMatchId && fetchMatchState(selectedMatchId)

  // ── Maç yaşam döngüsü ──────────────────────────────────────────────────
  const createMatch = async () => {
    try {
      const r = await api.post(`/broadcast/tournaments/${tournamentId}/matches`, { ...newMatchForm, groupId: newMatchForm.groupId?.trim() || undefined })
      toast.success('Maç oluşturuldu')
      await fetchMatches()
      setSelectedMatchId(r.data.match.id)
    } catch (e) { toast.error(e.response?.data?.message || 'Hata') }
  }

  const runMatchAction = async (action, extra = {}, successMsg) => {
    // 2026-12-22 (C5) — kesinleştirmeden önce denetim: uyarılar ve engeller tek onay penceresinde
    if (action === 'finalize' && !extra.checked) {
      let v = null
      try { v = (await api.get(`/broadcast/matches/${selectedMatchId}/verify`)).data.verify } catch { v = null }
      const lines = [...(v?.blocking || []).map((b) => `• ENGEL: ${b.text}`), ...(v?.warnings || []).map((w) => `• ${w.text}`)]
      const head = `Maç ${matchState?.matchNo} sonuçları kesinleştirilecek. Puanlar takımlara ve genel sıralamaya işlenir (sonradan düzeltilebilir).`
      const msg = lines.length ? `${head}\n\nKontrol sonucu:\n${lines.join('\n')}\n\n${v?.blocking?.length ? 'Engel olduğu hâlde kesinleştirilsin mi? (Bu karar denetim kaydına yazılır.)' : 'Yine de kesinleştirilsin mi?'}` : `${head}\n\nKontrolde sorun bulunmadı. Emin misiniz?`
      if (!window.confirm(msg)) return
      return runMatchAction('finalize', { ...extra, checked: true, ...(v?.blocking?.length ? { force: true } : {}) }, successMsg)
    }
    try {
      const r = await api.post(`/broadcast/matches/${selectedMatchId}/${action}`, extra)
      toast.success(successMsg)
      reloadMatch()
      fetchMatches()
      return r.data
    } catch (e) {
      const data = e.response?.data
      // 2026-12-14 — lobi eksikse sunucu başlatmayı durdurur; operatör eksikleri
      // görüp bilerek devam edebilir (sunucu bu kararı denetim kaydına yazar).
      if (action === 'start' && data?.code === 'MATCH_NOT_READY' && !extra.force) {
        const d = data.details || {}
        const lines = []
        if (d.noTeams) lines.push('• Maçta hiç takım yok')
        if (d.teamsWithoutPlayers?.length) lines.push(`• Oyuncusu olmayan takımlar: ${d.teamsWithoutPlayers.map(t => t.teamName).join(', ')}`)
        if (d.duplicateSlots?.length) lines.push(`• Aynı slotu kullanan takımlar: ${d.duplicateSlots.map(s => `slot ${s.slotNo} → ${s.teamNames.join(', ')}`).join('; ')}`)
        if (d.duplicateUserAssignment?.length) lines.push(`• İki takımda görünen oyuncu: ${d.duplicateUserAssignment.length}`)
        if (window.confirm(`${data.message}\n\n${lines.join('\n')}\n\nYine de başlatılsın mı? (Bu karar denetim kaydına yazılır.)`)) {
          return runMatchAction('start', { ...extra, force: true }, successMsg)
        }
        return
      }
      toast.error(data?.message || 'Hata')
    }
  }

  // Takım / oyuncu ekleme 2026-12-15'ten beri yalnız Kadro sekmesinde (RosterPanel).

  // ── Skor olayları ─────────────────────────────────────────────────────
  const applyKill = async (killerTeamId) => {
    try {
      await api.post(`/broadcast/matches/${selectedMatchId}/events`, { eventType: 'KILL', killerTeamId })
      reloadMatch()
    } catch (e) { toast.error(e.response?.data?.message || 'Hata') }
  }

  const applyPlacement = async (teamId) => {
    const placement = parseInt(placementInput[teamId])
    if (!placement) return toast.error('Geçerli bir yer girin')
    try {
      await api.post(`/broadcast/matches/${selectedMatchId}/events`, { eventType: 'PLACEMENT', teamId, placement })
      toast.success(`Takım ${placement}. sıraya yerleşti`)
      reloadMatch()
    } catch (e) { toast.error(e.response?.data?.message || 'Hata') }
  }

  const applyManualAdjustment = async (teamId) => {
    const form = manualAdjust[teamId] || {}
    if (!form.reason?.trim()) return toast.error('Sebep zorunlu')
    try {
      await api.post(`/broadcast/matches/${selectedMatchId}/events`, {
        eventType: 'MANUAL_ADJUSTMENT', teamId, killsDelta: parseInt(form.killsDelta) || 0,
        bonusPointsDelta: parseInt(form.bonusPointsDelta) || 0,
        placement: form.placement ? parseInt(form.placement) : undefined, reason: form.reason,
      })
      toast.success('Manuel düzeltme uygulandı')
      setManualAdjust(f => ({ ...f, [teamId]: {} }))
      reloadMatch()
    } catch (e) { toast.error(e.response?.data?.message || 'Hata') }
  }

  // Denetim madde-15: DQ / WO / ceza puanı.
  const applyDq = async (teamId, type) => {
    const form = dqForm[teamId] || {}
    if (!form.reason?.trim()) return toast.error('Sebep zorunlu')
    if (type === 'PENALTY' && !(parseInt(form.penaltyPoints) > 0)) return toast.error('Pozitif bir ceza puanı girin')
    try {
      await api.post(`/broadcast/matches/${selectedMatchId}/events`, {
        eventType: type, teamId, reason: form.reason, penaltyPoints: parseInt(form.penaltyPoints) || undefined,
      })
      toast.success(type === 'PENALTY' ? 'Ceza puanı uygulandı' : `Takım ${type === 'WALKOVER' ? 'WO' : 'diskalifiye'} edildi`)
      setDqForm(f => ({ ...f, [teamId]: {} }))
      reloadMatch()
    } catch (e) { toast.error(e.response?.data?.message || 'Hata') }
  }

  // ── Canlı durum / sahne (Program/Preview — Denetim madde-11) ────────
  const updateLiveState = async (patch) => {
    try {
      await api.patch(`/broadcast/matches/${selectedMatchId}/live-state`, patch)
      reloadMatch()
    } catch (e) { toast.error(e.response?.data?.message || 'Hata') }
  }

  const toggleLayer = (n) => {
    const key = LAYER_KEYS[n]
    if (key) updateLiveState({ layers: { [key]: !parseLayers(matchState?.liveState)[key] } })
  }

  const setPreview = (sceneKey) => updateLiveState({ previewScene: sceneKey }).then(() => toast.success(`Preview: ${sceneKey} (yayına almak için TAKE'e basın)`))

  // Aşama 6 — sunucu taraflı otomatik geri sayım (tek seferlik hedef zaman,
  // saniyede bir istek atılmıyor).
  const startCountdown = async (seconds) => {
    if (!seconds || seconds <= 0) return toast.error('Geçerli bir saniye girin')
    try {
      await api.post(`/broadcast/matches/${selectedMatchId}/countdown/start`, { seconds })
      toast.success(`Geri sayım başlatıldı: ${seconds}sn`)
      reloadMatch()
    } catch (e) { toast.error(e.response?.data?.message || 'Hata') }
  }

  const stopCountdown = async () => {
    try {
      await api.post(`/broadcast/matches/${selectedMatchId}/countdown/stop`)
      toast.success('Geri sayım durduruldu')
      reloadMatch()
    } catch (e) { toast.error(e.response?.data?.message || 'Hata') }
  }

  const takeScene = async () => {
    try {
      const r = await api.post(`/broadcast/matches/${selectedMatchId}/take`)
      toast.success(`Yayına alındı: ${r.data.liveState.activeScene}`)
      reloadMatch()
      // Aşama 11 — OBS WebSocket otomatik tetikleme: admin bağlıysa ve
      // "otomatik değiştir" açıksa, TAKE anında admin'in KENDİ OBS'inde de
      // eşlenen sahneye geçilir (bkz. hooks/useObsWebSocket.js — test edilemedi).
      const obsConfig = getObsConfig()
      if (obs.connected && obsConfig?.autoTrigger) {
        const obsSceneName = obsConfig.sceneMap?.[r.data.liveState.activeScene]
        if (obsSceneName) obs.switchScene(obsSceneName)
      }
    } catch (e) { toast.error(e.response?.data?.message || 'Hata') }
  }

  // ── Overlay token — Denetim madde-9: opsiyonel IP kısıtı ─────────────
  // Faz 5 — spec madde 10: opsiyonel süre sınırı (expiresInHours) + toplu iptal.
  const [tokenExpiresInHours, setTokenExpiresInHours] = useState('')
  const generateToken = async () => {
    try {
      const r = await api.post(`/broadcast/tournaments/${tournamentId}/overlay-token`, {
        label: tokenLabel, allowedIp: tokenAllowedIp.trim() || undefined,
        expiresInHours: tokenExpiresInHours ? parseInt(tokenExpiresInHours) : undefined,
      })
      setLastGeneratedToken(r.data)
      setTokenLabel('')
      setTokenAllowedIp('')
      setTokenExpiresInHours('')
      fetchOverlayTokens()
      toast.success('Token üretildi — aşağıdan kopyalayın (bir daha gösterilmeyecek)')
    } catch (e) { toast.error(e.response?.data?.message || 'Hata') }
  }

  const revokeToken = async (tokenId) => {
    try {
      await api.delete(`/broadcast/tournaments/${tournamentId}/overlay-tokens/${tokenId}`)
      toast.success('Token iptal edildi')
      fetchOverlayTokens()
    } catch (e) { toast.error(e.response?.data?.message || 'Hata') }
  }

  const revokeAllTokens = async () => {
    if (!window.confirm('Bu turnuvanın TÜM aktif overlay token\'ları iptal edilecek — tüm OBS Browser Source\'ları kesilecek. Emin misiniz?')) return
    try {
      const r = await api.post(`/broadcast/tournaments/${tournamentId}/overlay-tokens/revoke-all`)
      toast.success(`${r.data.count} token iptal edildi`)
      fetchOverlayTokens()
    } catch (e) { toast.error(e.response?.data?.message || 'Hata') }
  }

  // 2026-12-15 (f1/o3)
  const revokeUnusedTokens = async () => {
    try {
      const r = await api.post(`/broadcast/tournaments/${tournamentId}/overlay-tokens/revoke-unused`)
      toast.success(`${r.data.count} kullanılmayan link iptal edildi`)
      fetchOverlayTokens()
    } catch (e) { toast.error(e.response?.data?.message || 'Hata') }
  }
  const resetTokenDevices = async (tokenId) => {
    try {
      await api.post(`/broadcast/tournaments/${tournamentId}/overlay-tokens/${tokenId}/reset-devices`)
      toast.success('Cihaz listesi sıfırlandı')
      fetchOverlayTokens()
    } catch (e) { toast.error(e.response?.data?.message || 'Hata') }
  }

  const copyOverlayUrl = (sceneKey) => {
    if (!lastGeneratedToken) return toast.error('Önce bir overlay token üretin')
    const url = `${FRONTEND_URL}/broadcast/${tournamentId}/${sceneKey}?matchId=${selectedMatchId || ''}&token=${lastGeneratedToken.token}`
    navigator.clipboard?.writeText(url)
    toast.success('OBS Browser Source linki kopyalandı')
  }

  // ── Tema & Marka Varlıkları (Faz 1/3) ──────────────────────────────────
  const saveTheme = async () => {
    try {
      const data = {}
      Object.entries(themeForm).forEach(([k, v]) => { if (v) data[k] = v })
      const r = await api.put(`/broadcast/tournaments/${tournamentId}/theme`, data)
      setTheme(r.data.theme)
      toast.success('Tema kaydedildi — overlay sayfasını yenileyin')
    } catch (e) { toast.error(e.response?.data?.message || 'Tema kaydedilemedi') }
  }

  const uploadThemeAsset = async (file, type) => {
    if (!file) return
    if (!tournament?.organization?.id) return toast.error('Organizasyon bulunamadı')
    setAssetUploading(true)
    try {
      const fd = new FormData()
      fd.append('image', file)
      fd.append('type', type)
      fd.append('label', type === 'LOGO' ? 'Turnuva logosu' : 'Arka plan')
      const r = await api.post(`/broadcast/organizations/${tournament.organization.id}/assets`, fd)
      setAssets(a => [r.data.asset, ...a])
      const field = type === 'LOGO' ? 'logoAssetId' : 'backgroundAssetId'
      const saved = await api.put(`/broadcast/tournaments/${tournamentId}/theme`, { [field]: r.data.asset.id })
      setTheme(saved.data.theme)
      toast.success('Yüklendi ve temaya bağlandı')
    } catch (e) { toast.error(e.response?.data?.message || 'Yüklenemedi') }
    setAssetUploading(false)
  }

  return (
    <>
      {loading ? (
        <div style={{ textAlign: 'center', padding: 60, color: '#8A8A94' }}>Yükleniyor...</div>
      ) : (
        <>
          <RehearsalCard tournamentId={tournamentId} mode="band" />
          {/* Üst bölüm: turnuva adı + maç seçimi + nasıl kullanılır */}
          <div className="card" style={{ ...section, marginBottom: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap', marginBottom: 14 }}>
              <div>
                <p style={{ fontSize: 11, color: '#8A8A94', letterSpacing: 1, textTransform: 'uppercase' }}>Yayın Motoru</p>
                <h2 style={{ fontSize: 20, fontWeight: 800, color: '#E2E2F0' }}>{tournament?.name || 'Turnuva'}</h2>
              </div>
              <button className="btn-secondary" style={{ fontSize: 12, padding: '6px 12px' }} onClick={() => setShowHowTo((v) => !v)}>
                {showHowTo ? 'Rehberi kapat' : 'Nasıl kullanılır?'}
              </button>
            </div>
            {showHowTo && (
              <ol style={{ listStyle: 'none', padding: 0, margin: '0 0 14px', display: 'grid', gap: 8 }}>
                {HOW_TO.map(([title, text], i) => (
                  <li key={title} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', background: '#0A0A12', borderRadius: 8, padding: '8px 10px' }}>
                    <span style={{ flexShrink: 0, width: 22, height: 22, borderRadius: '50%', background: 'var(--brand)', color: '#0D0D14', fontSize: 12, fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{i + 1}</span>
                    <span style={{ fontSize: 13, color: '#C8C8DC', lineHeight: 1.5 }}><b style={{ color: '#E2E2F0' }}>{title}.</b> {text}</span>
                  </li>
                ))}
              </ol>
            )}
            <MatchSelector
              matches={matches} selectedMatchId={selectedMatchId} setSelectedMatchId={setSelectedMatchId}
              newMatchForm={newMatchForm} setNewMatchForm={setNewMatchForm} createMatch={createMatch}
            />
          </div>

          {!selectedMatchId ? (
            <div className="card" style={{ ...section, textAlign: 'center', color: '#8E8EA8', lineHeight: 1.7 }}>
              <p style={{ fontSize: 15, color: '#E2E2F0', fontWeight: 700, marginBottom: 4 }}>Başlamak için bir maç seçin</p>
              Yukarıdaki &quot;Maç&quot; listesinden seçin ya da &quot;+ Yeni maç&quot; ile oluşturun. İlk kez kullanıyorsanız &quot;Nasıl kullanılır?&quot;a bakın.
            </div>
          ) : null}
          {/* slotlar maç açmadan da hazırlanabilir */}
          {/* 2026-12-22 (A4) — ilk kurulumda sihirbaz maç seçmeden de görünür */}
          {!selectedMatchId && (
            <SetupWizard
              tournamentId={tournamentId} matches={matches} selectedMatchId={null} matchState={null}
              onMatchCreated={async (id) => { await fetchMatches(); setSelectedMatchId(id); setActiveTab('wizard') }}
              reloadMatch={reloadMatch} goTab={setActiveTab}
            />
          )}
          {!selectedMatchId && <SlotBoardPanel tournamentId={tournamentId} tournament={tournament} matches={matches} matchState={null} />}
          {selectedMatchId && (
            <>
              {/* Ana bölümler */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 6, marginBottom: 10 }}>
                {GROUPS.map((g) => {
                  const on = g.key === activeGroup.key
                  return (
                    <button key={g.key} onClick={() => setActiveTab(g.tabs[0].key)} style={{
                      padding: '11px 10px', borderRadius: 10, cursor: 'pointer', fontSize: 14, fontWeight: 700,
                      border: `1px solid ${on ? 'var(--brand)' : '#2C2B2A'}`, background: on ? 'var(--brand)' : '#181716', color: on ? '#0D0D14' : '#C8C8DC',
                    }}>{g.label}</button>
                  )
                })}
              </div>

              {/* Seçili bölümün açıklaması + alt sekmeler */}
              <div style={{ background: '#0A0A12', border: '1px solid #242322', borderRadius: 10, padding: '12px 14px', marginBottom: 16 }}>
                <p style={{ fontSize: 13, color: '#9999BB', marginBottom: activeGroup.tabs.length > 1 ? 10 : 0 }}>{activeGroup.desc}</p>
                {activeGroup.tabs.length > 1 && (
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {activeGroup.tabs.map((t) => (
                      <button key={t.key} onClick={() => setActiveTab(t.key)} style={tabBtnStyle(activeTab === t.key)}>{t.label}</button>
                    ))}
                  </div>
                )}
                {activeGroup.tabs.length > 1 && (
                  <p style={{ fontSize: 12, color: '#E2E2F0', marginTop: 10 }}><b style={{ color: 'var(--brand)' }}>{activeTabDef.label}:</b> {activeTabDef.desc}</p>
                )}
              </div>

              <PresenceBanner tournamentId={tournamentId} tab={activeTab} matchId={selectedMatchId} tabLabel={activeTabDef.label} />

              {activeTab === 'live' && (
                <>
                  <ReadinessCard matchId={selectedMatchId} onOpenTab={setActiveTab} refreshKey={matchState?.status} />
            <LiveHealthCard tournamentId={tournamentId} matchId={selectedMatchId} obs={obs} />
                  <MatchControlPanel
                    lockedByOther={lockedByOther} matchState={matchState} runMatchAction={runMatchAction}
                    rollbackReason={rollbackReason} setRollbackReason={setRollbackReason}
                  />
                  <SceneSwitcher lockedByOther={lockedByOther} matchState={matchState} setPreview={setPreview} takeScene={takeScene} />
                  <LiveLayersCard key={selectedMatchId} matchState={matchState} disabled={!!lockedByOther} updateLiveState={updateLiveState} />
                  <LivePreviewPanel tournamentId={tournamentId} matchId={selectedMatchId} matchState={matchState} disabled={!!lockedByOther} />
                  <LiveInfoPanel
                    lockedByOther={lockedByOther} matchState={matchState}
                    liveStateForm={liveStateForm} setLiveStateForm={setLiveStateForm} updateLiveState={updateLiveState}
                    countdownInput={countdownInput} setCountdownInput={setCountdownInput}
                    startCountdown={startCountdown} stopCountdown={stopCountdown}
                  />
                  <IncidentPanel key={`ara-${selectedMatchId}`} matchId={selectedMatchId} matchState={matchState} onChanged={reloadMatch} />
                  <LiveToolsPanel tournamentId={tournamentId} matchId={selectedMatchId} matchState={matchState} setPreview={setPreview} takeScene={takeScene} toggleLayer={toggleLayer} disabled={!!lockedByOther} reloadMatch={reloadMatch} />
                  <PhoneRemoteCard tournamentId={tournamentId} />
                </>
              )}

              {activeTab === 'screens' && <OverlayHealthPanel tournamentId={tournamentId} />}

              {activeTab === 'ai' && <VisionPanel tournamentId={tournamentId} matchId={selectedMatchId} matchState={matchState} onChanged={reloadMatch} />}
        {activeTab === 'pcob' && <PcobExportPanel tournamentId={tournamentId} matchState={matchState} />}

              {activeTab === 'slots' && <SlotBoardPanel tournamentId={tournamentId} tournament={tournament} matches={matches} matchState={matchState} onMatchChanged={() => { reloadMatch(); fetchMatches() }} />}

              {activeTab === 'roster' && (
                <>
                  <RosterPanel matchId={selectedMatchId} matchState={matchState} reloadMatch={reloadMatch} siteTeams={teams} />
                  <LobbyMappingPanel matchId={selectedMatchId} tournamentId={tournamentId} matches={matches} reloadMatch={reloadMatch} />
                </>
              )}

              {activeTab === 'testtools' && (
                <>
                  <RehearsalCard tournamentId={tournamentId} matchId={selectedMatchId} />
                  <PubgDataCenterPanel matchId={selectedMatchId} tournamentId={tournamentId} />
                </>
              )}

              {activeTab === 'scoring' && (
                <>
                  <ScoreEditor
                    matchId={selectedMatchId} matchState={matchState} reloadMatch={reloadMatch}
                    applyKill={applyKill} placementInput={placementInput} setPlacementInput={setPlacementInput} applyPlacement={applyPlacement}
                    manualAdjust={manualAdjust} setManualAdjust={setManualAdjust} applyManualAdjustment={applyManualAdjustment}
                    dqForm={dqForm} setDqForm={setDqForm} applyDq={applyDq}
                  />
                </>
              )}

              {activeTab === 'review' && (
                <ScoreReviewPanel
                  matchId={selectedMatchId} matchStatus={matchState?.status} teams={matchState?.teams}
                  onChanged={reloadMatch} disabled={!!lockedByOther}
                />
              )}

              {activeTab === 'rules' && <ScoreRulePanel tournamentId={tournamentId} />}
              {activeTab === 'archive' && <PlayerArchivePanel tournamentId={tournamentId} />}
          {activeTab === 'league' && <LeaguePanel tournamentId={tournamentId} />}
              {activeTab === 'tools' && <ResultsToolsPanel tournamentId={tournamentId} matchState={matchState} matches={matches} reloadMatches={fetchMatches} />}
              {activeTab === 'matchinfo' && <MatchInfoPanel matchId={selectedMatchId} matchState={matchState} reloadMatch={() => { reloadMatch(); fetchMatches() }} />}
              {activeTab === 'dayprogram' && <DayProgramPanel tournamentId={tournamentId} matchId={selectedMatchId} reloadMatch={() => { reloadMatch(); fetchMatches() }} />}
              {activeTab === 'options' && <BroadcastOptionsPanel tournamentId={tournamentId} matchId={selectedMatchId} />}
              {activeTab === 'starting' && <StartingScreenPanel tournamentId={tournamentId} matchId={selectedMatchId} />}
              {activeTab === 'extrascreens' && <ExtraScreensPanel tournamentId={tournamentId} matchId={selectedMatchId} setPreview={setPreview} />}
              {activeTab === 'leaderboard' && <LeaderboardSettingsPanel tournamentId={tournamentId} matchId={selectedMatchId} />}

              {activeTab === 'obsconnect' && (
                <>
                  <ObsBridgePanel tournamentId={tournamentId} />
                  <ObsWebSocketPanel obs={obs} />
                </>
              )}

              {activeTab === 'brand' && (<><BrandPanel tournamentId={tournamentId} /><StingerPanel tournamentId={tournamentId} /></>)}
              {activeTab === 'ticker' && <TickerPanel tournamentId={tournamentId} />}
              {activeTab === 'automation' && (<><AutoDirectorPanel tournamentId={tournamentId} /><AutoPostPanel tournamentId={tournamentId} /></>)}
              {activeTab === 'chatvote' && <><PollsPanel tournamentId={tournamentId} matchId={selectedMatchId} /><ChatSettingsPanel tournamentId={tournamentId} /></>}

              {activeTab === 'wizard' && (
                <SetupWizard
                  tournamentId={tournamentId} matches={matches} selectedMatchId={selectedMatchId} matchState={matchState}
                  onMatchCreated={async (id) => { await fetchMatches(); setSelectedMatchId(id) }}
                  reloadMatch={reloadMatch} goTab={setActiveTab}
                />
              )}

              {activeTab === 'overlays' && <ObsCollectionCard tournamentId={tournamentId} />}
              {activeTab === 'overlays' && (
                <OverlayTokenPanel
                  tokenLabel={tokenLabel} setTokenLabel={setTokenLabel} tokenAllowedIp={tokenAllowedIp} setTokenAllowedIp={setTokenAllowedIp}
                  tokenExpiresInHours={tokenExpiresInHours} setTokenExpiresInHours={setTokenExpiresInHours}
                  generateToken={generateToken} lastGeneratedToken={lastGeneratedToken} copyOverlayUrl={copyOverlayUrl}
                  overlayTokens={overlayTokens} revokeToken={revokeToken} revokeAllTokens={revokeAllTokens}
                  revokeUnusedTokens={revokeUnusedTokens} resetTokenDevices={resetTokenDevices}
                />
              )}

      
              {activeTab === 'replay' && (
                <ReplayMarkerPanel tournamentId={tournamentId} matchId={selectedMatchId} matchState={matchState} onChanged={() => fetchMatchState(selectedMatchId)} />
              )}

              {activeTab === 'cameras' && (
                <CameraSourcePanel matchId={selectedMatchId} teams={matchState?.teams} players={matchState?.players} />
              )}

              {activeTab === 'sponsors' && (
                <>
                  <SponsorManager
                    orgId={tournament?.organization?.id} sponsors={sponsors} setSponsors={setSponsors}
                  />
                  <SponsorReportCard tournamentId={tournamentId} />
                </>
              )}

              {activeTab === 'themes' && (
                <ThemeAssetPanel
                  tournamentId={tournamentId}
                  theme={theme} themeForm={themeForm} setThemeForm={setThemeForm} saveTheme={saveTheme}
                  uploadThemeAsset={uploadThemeAsset} assetUploading={assetUploading} assets={assets}
                />
              )}

              {activeTab === 'incidents' && (
                <LockAuditPanel matchId={selectedMatchId} tournamentId={tournamentId} />
              )}

              {activeTab === 'notifications' && (
                <NotificationSettingsPanel organizationId={tournament?.organization?.id} />
              )}

              {activeTab === 'audit' && (
                <>
                  <ReportsPanel tournamentId={tournamentId} />
                  <ChaptersCard tournamentId={tournamentId} />
                  <AuditLogPanel tournamentId={tournamentId} matchId={selectedMatchId} />
                </>
              )}

              {activeTab === 'health' && (
                <HealthPanel matchId={selectedMatchId} />
              )}

              {activeTab === 'settings' && (
                <PermissionsPanel organizationId={tournament?.organization?.id} />
              )}

            </>
          )}
        </>
      )}
    </>
  )
}

function tabBtnStyle(active) {
  return {
    padding: '7px 14px', fontSize: 13, borderRadius: 8, cursor: 'pointer',
    border: `1px solid ${active ? 'var(--brand)' : '#2C2B2A'}`,
    background: active ? 'rgba(212,162,46,0.15)' : '#181716', color: active ? 'var(--brand-light)' : '#9999BB', fontWeight: active ? 700 : 500,
  }
}
