import { useRouter } from 'next/router'
import useBroadcastSocket from '../../../hooks/useBroadcastSocket'
import useBroadcastTheme from '../../../hooks/useBroadcastTheme'
import BroadcastCanvas, { ConnectionBadge } from '../../../components/broadcast/BroadcastCanvas'
import NoData from '../../../components/broadcast/NoData'
import { setOverlayLang } from '../../../components/broadcast/i18n'
import IncidentScene from '../../../components/broadcast/scenes/IncidentScene'
import StartingSoonScene from '../../../components/broadcast/scenes/StartingSoonScene'
import LiveMatchScene from '../../../components/broadcast/scenes/LiveMatchScene'
import LeaderboardScene from '../../../components/broadcast/scenes/LeaderboardScene'
import FullMapScene from '../../../components/broadcast/scenes/FullMapScene'
import MatchRankingScene from '../../../components/broadcast/scenes/MatchRankingScene'
import OverallRankingScene from '../../../components/broadcast/scenes/OverallRankingScene'
import WWCDScene from '../../../components/broadcast/scenes/WWCDScene'
import ReplayScene from '../../../components/broadcast/scenes/ReplayScene'
import HighlightScene from '../../../components/broadcast/scenes/HighlightScene'
import TopEliminatorScene from '../../../components/broadcast/scenes/TopEliminatorScene'
import TeamSpotlightScene from '../../../components/broadcast/scenes/TeamSpotlightScene'
import EndgameScene from '../../../components/broadcast/scenes/EndgameScene'
import SponsorLowerThirdScene from '../../../components/broadcast/scenes/SponsorLowerThirdScene'
import MasterScene from '../../../components/broadcast/scenes/MasterScene'
import { AiKillfeedScene, AiSpectatedScene } from '../../../components/broadcast/scenes/AiLayerScenes'
import VerticalScene from '../../../components/broadcast/scenes/VerticalScene'
import MvpScene from '../../../components/broadcast/scenes/MvpScene'
import { ChampionScene, IntermissionScene, ClosingScene } from '../../../components/broadcast/scenes/ExtraScenes' // 2026-12-21
import { DaySummaryScene, CompareScene, StagesScene, EliminationGraphScene, LeagueScene } from '../../../components/broadcast/scenes/AnalysisScenes' // 2026-12-22 (B1/B4/B5/B7)
import { OverlaySocketContext } from '../../../lib/mapFeed'
import { useBroadcastSounds } from '../../../components/broadcast/LiveExtras'

// 4WOS yayın motoru — OBS overlay sahne router'ı (PDF Faz 6). Tek dinamik
// Next.js route'u ile PDF'teki 16 sabit URL birebir karşılanır:
// /broadcast/:tournamentId/:scene?matchId=...&token=...
// scene, PDF'teki route adlarıyla (starting, live, team-panel, ...) eşleşir.
// 2026-12-19 kaldırılan sahneler: OBS'te kalmış eski link yayında hata yazısı göstermesin, boş/saydam kalsın.
const RemovedScene = () => <BroadcastCanvas />

const SCENE_MAP = {
  master: MasterScene,
  starting: StartingSoonScene,
  live: LiveMatchScene,
  'team-panel': RemovedScene,
  'player-hud': RemovedScene,
  leaderboard: LeaderboardScene,
  minimap: RemovedScene,
  'full-map': FullMapScene,
  'match-ranking': MatchRankingScene,
  'overall-ranking': OverallRankingScene,
  wwcd: WWCDScene,
  highlight: HighlightScene,
  replay: ReplayScene,
  'damage-dealers': TopEliminatorScene, // 2026-12-19 birleşti; eski link çalışsın
  'top-eliminator': TopEliminatorScene,
  'team-spotlight': TeamSpotlightScene,
  endgame: EndgameScene,
  'sponsor-lower-third': SponsorLowerThirdScene,
  incident: IncidentScene,
  'ai-killfeed': AiKillfeedScene,
  'ai-izlenen': AiSpectatedScene,
  dikey: VerticalScene, // 2026-12-15 (b5) — 1080×1920
  mvp: MvpScene, // 2026-12-15 (d4)
  sampiyon: ChampionScene, // 2026-12-21 (B2)
  ara: IntermissionScene, // 2026-12-21 (B3)
  kapanis: ClosingScene, // 2026-12-21 (B4)
  'gun-ozeti': DaySummaryScene, karsilastir: CompareScene, asamalar: StagesScene, 'eleme-grafigi': EliminationGraphScene, lig: LeagueScene, // 2026-12-22
}

export default function BroadcastSceneRouter() {
  const router = useRouter()
  const { tournamentId, scene, matchId, token, transparent, animTest, noanim, follow } = router.query

  const { state, killfeed, connected, lastEventAt, replayEvent, socket, offline } = useBroadcastSocket({
    tournamentId: typeof tournamentId === 'string' ? tournamentId : null,
    matchId: typeof matchId === 'string' ? matchId : null,
    token: typeof token === 'string' ? token : null,
    scene: typeof scene === 'string' ? scene : null,
  })
  useBroadcastTheme(state?.theme, state?.brand || null)
  // 2026-12-15 (f5) — ekran dili: linkteki ?lang= önce, yoksa panelde seçilen yayın dili
  setOverlayLang(typeof router.query.lang === 'string' ? router.query.lang : state?.theme?.overlayLang)
  // 2026-12-15 (b4) — ses efektleri: yalnız master ve canlı sahnede (aynı ses birden çok
  // OBS kaynağından iki kez çalmasın), panelde açıksa; linkte ?sound=0/1 ayarı geçersiz kılar.
  const soundParam = router.query.sound
  const soundOn = soundParam === '1' || (soundParam !== '0' && !!state?.theme?.soundEnabled && (scene === 'master' || scene === 'live') && follow !== 'preview' && !animTest)
  useBroadcastSounds(state, killfeed, { enabled: soundOn })

  if (!router.isReady) return null

  if (!token) {
    return <BroadcastCanvas><NoData label="Overlay token gerekli (?token=...)" /></BroadcastCanvas>
  }

  const Scene = SCENE_MAP[scene]
  if (!Scene) {
    return <BroadcastCanvas><NoData label={`Bilinmeyen sahne: ${scene}`} /></BroadcastCanvas>
  }

  // 2026-12-14 animasyonlar: `?noanim=1` hepsini kapatır; `?animTest=1` canlı
  // ekranda MOCK olay oynatıcıyı açar (yalnız deneme — OBS linkine koymayın);
  // `?animTest=manual` panelin "Animasyon Testi" düğmeleriyle çalışır.
  return (
    // 2026-12-22 (E3) — `?hafif=1`: zayıf cihaz/TV için video arka planı, bulanık cam,
    // gölge/filtre ve sonsuz döngülü efektler kapanır (giriş animasyonları kalır).
    <div className={[noanim === '1' ? 'wos-noanim' : '', router.query.hafif === '1' ? 'wos-lite' : ''].filter(Boolean).join(' ') || undefined}>
      <ConnectionBadge connected={connected} lastEventAt={lastEventAt} />
      {offline && (
        // 2026-12-22 (E1) — bağlantı yokken son bilinen durum gösteriliyor
        <div style={{ position: 'fixed', bottom: 8, right: 8, zIndex: 9999, background: 'rgba(10,10,10,.85)', color: '#fff', border: '1px solid #E10600', borderRadius: 4, padding: '2px 8px', fontSize: 12, fontWeight: 700, letterSpacing: 1, pointerEvents: 'none' }}>
          SON DURUM
        </div>
      )}
      {state?.rehearsal && (
        // 2026-12-21 (B9) — prova turnuvası: gerçek yayınla karışmasın diye her ekranda görünür
        <div style={{ position: 'fixed', top: 10, left: '50%', transform: 'translateX(-50%)', zIndex: 9999, background: '#0A0A0A', color: '#fff', border: '2px solid #E10600', borderRadius: 6, padding: '4px 14px', fontWeight: 800, fontSize: 18, letterSpacing: 3, pointerEvents: 'none' }}>
          PROVA
        </div>
      )}
      <OverlaySocketContext.Provider value={socket}>
      <Scene
        data={state}
        killfeed={killfeed}
        replayEvent={replayEvent}
        tournamentId={tournamentId}
        matchId={matchId}
        token={token}
        transparent={transparent !== '0'}
        animTest={animTest === '1' ? 'auto' : animTest === 'manual' ? 'manual' : null}
        follow={follow === 'preview' ? 'preview' : null}
      />
      </OverlaySocketContext.Provider>
    </div>
  )
}
