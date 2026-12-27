import StartingSoonScene from './StartingSoonScene'
import LiveMatchScene from './LiveMatchScene'
import LeaderboardScene from './LeaderboardScene'
import FullMapScene from './FullMapScene'
import MatchRankingScene from './MatchRankingScene'
import OverallRankingScene from './OverallRankingScene'
import WWCDScene from './WWCDScene'
import ReplayScene from './ReplayScene'
import HighlightScene from './HighlightScene'
import TopEliminatorScene from './TopEliminatorScene'
import TeamSpotlightScene from './TeamSpotlightScene'
import EndgameScene from './EndgameScene'
import IncidentScene from './IncidentScene'
import MvpScene from './MvpScene'
import { ChampionScene, IntermissionScene, ClosingScene } from './ExtraScenes' // 2026-12-21
import { DaySummaryScene, CompareScene, StagesScene, EliminationGraphScene, LeagueScene } from './AnalysisScenes' // 2026-12-22 (B1/B4/B5/B7)
import NoData from '../NoData'
import BroadcastCanvas from '../BroadcastCanvas'
import BroadcastTransition from '../BroadcastTransition'
import { imgUrl } from '../kit'
import { useAnimTestMessages } from '../useAnimTest'
import { useState } from 'react'

// /broadcast/:tournamentId/master — tek route, admin panelin sahne
// değiştirici (scene:change event'i → liveState.activeScene) belirlediği
// sahneyi otomatik gösterir. Ayrı ayrı overlay route eklemek istemeyen
// yayıncılar tek bir Browser Source kullanabilir (PDF Faz 6).
const SCENE_MAP = {
  starting: StartingSoonScene,
  live: LiveMatchScene,
  leaderboard: LeaderboardScene,
  'full-map': FullMapScene,
  'match-ranking': MatchRankingScene,
  'overall-ranking': OverallRankingScene,
  wwcd: WWCDScene,
  replay: ReplayScene,
  highlight: HighlightScene,
  'damage-dealers': TopEliminatorScene, // 2026-12-19 birleşti; eski link çalışsın
  'top-eliminator': TopEliminatorScene,
  'team-spotlight': TeamSpotlightScene,
  endgame: EndgameScene,
  incident: IncidentScene,
  mvp: MvpScene, // 2026-12-15 (d4)
  sampiyon: ChampionScene, // 2026-12-21 (B2)
  ara: IntermissionScene, // 2026-12-21 (B3)
  kapanis: ClosingScene, // 2026-12-21 (B4)
  'gun-ozeti': DaySummaryScene, karsilastir: CompareScene, asamalar: StagesScene, 'eleme-grafigi': EliminationGraphScene, lig: LeagueScene, // 2026-12-22
}

export default function MasterScene(props) {
  // Animasyon testi (panel): sahne YALNIZ bu sayfada yerel olarak değişir —
  // sunucudaki activeScene'e dokunulmaz. Parametre yoksa dinlenmez.
  const [testScene, setTestScene] = useState(null)
  useAnimTestMessages(!!props.animTest, (msg) => {
    if (msg.action === 'scene' && SCENE_MAP[msg.scene]) setTestScene(msg.scene)
  })
  // `?follow=preview` (paneldeki ÖNİZLEME ekranı): yayındaki değil, önizlemeye
  // seçilen sahneyi izler — böylece önizlemede de geçiş perdesi görünür.
  // Önceden önizleme her seçimde sayfayı baştan yüklüyordu, perde hiç oynamıyordu.
  const ls = props.data?.liveState || {}
  const followed = props.follow === 'preview' ? (ls.previewScene || ls.activeScene) : ls.activeScene
  // 2026-12-19 — sponsor artık canlı maçın katmanı: eskiden seçilmiş kalan sahne canlı maçı gösterir
  const picked = testScene || followed || 'starting'
  const activeScene = picked === 'sponsor-lower-third' ? 'live' : picked
  const Scene = SCENE_MAP[activeScene]
  const content = !Scene
    // Kaldırılmış sahne seçili kalmışsa yazı yalnız panel önizlemesinde çıkar; yayında ekran boş/saydam kalır
    ? <BroadcastCanvas>{props.follow === 'preview' && <NoData label="Bu sahne kaldırıldı. Başka bir sahne seçin." />}</BroadcastCanvas>
    : <Scene {...props} />
  const logo = props.data?.theme?.logoUrl ? imgUrl(props.data.theme.logoUrl) : null
  return <BroadcastTransition transitionKey={activeScene} logoUrl={logo} stinger={props.data?.stinger || null}>{content}</BroadcastTransition>
}
