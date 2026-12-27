import BroadcastCanvas, { CanvasEmbed } from '../BroadcastCanvas'
import LeaderboardPanel, { useLbDraft } from '../LeaderboardPanel'
import KillFeed from '../KillFeed'
import PlayerCamSlot, { pickCamSource, CAM_SLOT } from '../PlayerCamSlot'
import LiveEventPopups from '../LiveEventPopups'
import useAnimTest from '../useAnimTest'
import NoData from '../NoData'
import { SmashBanner, WinProbabilityCards, RecallNotice, RecallTimeTag, PredictionStrip } from '../LiveExtras'
import { SponsorBlock } from '../Sponsor'
import { Layer, parseLayers, COVERS, SPONSOR_PLACEMENTS } from '../liveLayers'
import { EndgameContent, endgameView } from './EndgameScene'
import { LeaderboardFull } from './LeaderboardScene'
import FullMapScene from './FullMapScene'
import ReplayScene from './ReplayScene'
import { CasterBand } from './ExtraScenes' // 2026-12-21 (B5)
import { TickerBar, PollBox } from '../ExtraLayers' // 2026-12-22 (B3/D4)
import { PlayerCard } from './AnalysisScenes' // 2026-12-22 (B2)

// Referans 2/3/4/6 — Ana canlı maç HUD. Oyun görüntüsü OBS'de bu overlay'in
// ALTINDA çalışır (bu sahne şeffaf zemin üzerine bindirilir).
//
// 2026-12-19 (kullanıcı: "canlı maç sırasındaki bütün sistemler tek bir ekranda olsun,
// açılıp kapansın, animasyonlu"): sponsor, son çember, harita, tam ekran tablo ve tekrar
// artık AYRI SAHNE DEĞİL, bu ekranın katmanları. Açık/kapalı bilgisi maç başına
// `liveState.layersJson` (panel: "Canlı maç ekranı: aç / kapat"). Çakışma kuralları:
//  - board/map/replay ekranın tamamını kullanır: açıkken diğerleri çekilir, kapanınca döner.
//  - Son çember yan puan tablosunun ve kazanma olasılığı kartlarının yerine geçer.
//  - Uzun tablo kameranın ya da sponsorun üstüne gelecekse kamera/sponsor yana kayar.
//
// 2026-12-14 kullanıcı isteğiyle KALDIRILANLAR (geri ekleme): sol üst REMAINING/TEAM/TIME
// kutusu, sol takım paneli, alt oyuncu HUD çubuğu, mini harita, Eliminations/Damage/Assists kutusu.
// `?animTest=1` → MOCK olay oynatıcı (useAnimTest), gerçek veriye dokunmaz.
const slide = (x, y = 0) => ({ transform: `translate(${x}px, ${-y}px)`, transition: 'transform 0.5s cubic-bezier(0.2, 0.8, 0.2, 1)' })

export default function LiveMatchScene({ data, killfeed, token, animTest, replayEvent }) {
  const sim = useAnimTest(data, killfeed || [], animTest || null)
  const lbCfg = useLbDraft(data?.leaderboard) // 2026-12-16 puan tablosu ayarları (panel taslağı ?lbdraft=1)
  if (!data) return <BroadcastCanvas><NoData /></BroadcastCanvas>

  const live = data.liveState || {}
  const teams = sim.teams
  const players = sim.players
  const selectedTeam = teams.find((t) => t.id === live.selectedTeamId) || teams[0]
  const selectedPlayer = players.find((p) => p.id === live.selectedPlayerId)
    || players.find((p) => p.teamId === selectedTeam?.id)

  const cam = pickCamSource(data, selectedPlayer, selectedTeam)
  const camPlayer = (cam?.source?.playerId && players.find((p) => p.id === cam.source.playerId)) || selectedPlayer
  const camTeamId = cam?.source?.teamId || camPlayer?.teamId || selectedTeam?.id
  const camTitle = (camPlayer?.nickname || cam?.source?.label || 'OYUNCU KAMERASI').toUpperCase()

  const on = parseLayers(live)
  const base = !COVERS.some((k) => on[k])
  const endgame = base && on.endgame
  const showLb = base && on.leaderboard && !endgame

  // Puan tablosu ayarları: "canlı maç ekranında da kullan" açıksa konum/boyut/sütunlar oradan gelir.
  const lb = lbCfg?.applyLive === false ? null : lbCfg
  const side = lb?.side === 'left' ? 'left' : 'right'
  const lbTop = lb ? lb.top : 200
  const lbWidth = 300 * ((lb?.size || 100) / 100)

  const { winner, alive } = endgameView(teams)
  const cards = endgame && alive.length >= 2 && alive.length <= 4
  const longTable = endgame && alive.length > 10 // aşağı, kamera/sponsor hizasına iner
  const camShift = side === 'right' ? (longTable ? -260 : showLb && lbWidth > 300 ? -(lbWidth - 270) : 0) : 0
  const leftShift = side === 'left' ? (longTable ? 530 : showLb ? lbWidth + 10 : 0) : 0
  const recallTop = !endgame ? 24 : winner ? 250 : cards ? 330 : 110
  // alttaki kayan şerit açıkken sponsor/tahmin/kamera şeridin üstüne çıkar
  const tickerPad = base && on.ticker && data.ticker && data.ticker.position !== 'top' ? 50 : 0

  return (
    <BroadcastCanvas>
      {/* Üst orta: kazanma olasılığı (son 4) + geri çağırma */}
      <Layer name="top" show={base} from="top">
        <div style={{ position: 'absolute', top: recallTop, left: 0, right: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
          {!endgame && <WinProbabilityCards data={data} teams={teams} players={players} />}
          <RecallNotice data={data} />
        </div>
      </Layer>

      {/* tablo sola alınırsa kill akışı sağa geçer (üst üste binmesin) */}
      <Layer name="killfeed" show={base && on.killfeed} from={side === 'left' ? 'right' : 'left'} keep>
        <div style={{ position: 'absolute', [side === 'left' ? 'right' : 'left']: 40, top: 280 }}>
          <KillFeed items={sim.killfeed} teams={teams} players={players} />
        </div>
      </Layer>

      <Layer name="leaderboard" show={showLb} from={side}>
        <div data-wos-live-lb={side} style={{ position: 'absolute', [side]: 20, top: data.smashPoint?.enabled ? Math.max(40, lbTop - 70) : lbTop, display: 'flex', flexDirection: 'column', gap: 6, transform: lb ? `scale(${(lb.size || 100) / 100})` : undefined, transformOrigin: `top ${side}` }}>
          <SmashBanner data={data} width={300} />
          <LeaderboardPanel teams={teams} selectedTeamId={selectedTeam?.id} width={300} smashPoint={data.smashPoint} config={lb} data={data} />
        </div>
      </Layer>

      <Layer name="endgame" show={endgame} from="top">
        <EndgameContent data={data} teams={teams} players={players} />
      </Layer>

      <Layer name="sponsor" show={base && on.sponsor} from="bottom">
        <div style={{ position: 'absolute', left: 30, bottom: 30, ...slide(leftShift, tickerPad) }}>
          <SponsorBlock sponsors={data.sponsors} placement={SPONSOR_PLACEMENTS} token={token} />
        </div>
      </Layer>

      {/* İzleyici tahmini (Yayın seçenekleri'nden açılır) */}
      <Layer name="prediction" show={base} from="bottom">
        <div style={{ position: 'absolute', left: 360, bottom: 30, ...slide(leftShift, tickerPad) }}>
          <PredictionStrip data={data} />
        </div>
      </Layer>

      {/* Sabit oyuncu kamerası (sağ alt) — kaynak: seçili oyuncunun/takımın
          kamerası → pipStreamUrl → ilk kamera. */}
      <Layer name="caster" show={base && on.caster} from="bottom">
        <CasterBand data={data} avoid={{ sponsor: on.sponsor, camera: on.camera }} />
      </Layer>

      {/* 2026-12-22 (B2) — seçili oyuncunun kartı: tablonun karşı tarafında, anket açıksa onun altında kalmasın diye anketle aynı anda gizlenir */}
      <Layer name="playercard" show={base && on.playercard && !(on.poll && data.poll)} from={side === 'left' ? 'right' : 'left'}>
        <PlayerCard data={data} avoidRight={side !== 'left'} />
      </Layer>

      {/* 2026-12-22 (D4) — ekrandaki anket: tablonun karşı tarafında */}
      <Layer name="poll" show={base && on.poll && !!data.poll} from={side === 'left' ? 'right' : 'left'}>
        <PollBox data={data} side={side === 'left' ? 'right' : 'left'} command={data.chatCommand || '!oy'} />
      </Layer>

      <Layer name="camera" show={base && on.camera} from="bottom">
        <div style={{ position: 'absolute', inset: 0, ...slide(camShift, tickerPad) }}>
          <div className="wos-cam-up" key={cam?.id || cam?.src || 'cam'} style={{ position: 'absolute', inset: 0 }}>
            <PlayerCamSlot cam={cam} title={camTitle} />
            {cam?.src && <RecallTimeTag data={data} camPlayer={camPlayer} camTeamId={camTeamId} slot={CAM_SLOT} />}
          </div>
        </div>
      </Layer>

      {/* Ortadaki olay kartları; son çember kartları varken onların altında açılır. */}
      <Layer name="events" show={base && on.events && !(endgame && winner)}>
        <div style={{ position: 'absolute', left: 0, right: 0, top: cards ? 240 : 0 }}>
          <LiveEventPopups teams={teams} players={players} killfeed={sim.killfeed} testLabel={animTest ? 'ANİMASYON TESTİ' : null} />
        </div>
      </Layer>

      {/* 2026-12-22 (B3) — kayan şerit */}
      <Layer name="ticker" show={base && on.ticker && !!data.ticker} from={data.ticker?.position === 'top' ? 'top' : 'bottom'}>
        <TickerBar data={data} />
      </Layer>

      <CanvasEmbed.Provider value>
        <Layer name="board" show={on.board} from="wipe"><LeaderboardFull data={data} /></Layer>
        <Layer name="map" show={on.map} from="wipe"><FullMapScene data={data} /></Layer>
        <Layer name="replay" show={on.replay}><ReplayScene data={data} replayEvent={replayEvent} /></Layer>
      </CanvasEmbed.Provider>
    </BroadcastCanvas>
  )
}
