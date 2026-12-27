import { buildEmbedSrc, REAL_TYPES } from './PlayerCameraLayer'

// 2026-12-14 (kullanıcı: "oyuncu kamerası attığım yerde olacak") — canlı maç
// sahnesinde SABİT oyuncu kamerası yuvası. Referans ekrandaki yer: sağ altta,
// istatistik kutusunun hemen sağında, ekranın alt kenarına dayalı; üstte kırmızı
// başlık şeridi. 1920×1080 tuvalde: x=1284, y=857, 336×223 (şerit 35 px).
export const CAM_SLOT = { left: 1284, top: 857, width: 336, height: 223, header: 35 }

// Hangi kaynak bu yuvaya girer: seçili oyuncunun kamerası → seçili takımın
// kamerası → eski tekil pipStreamUrl → ilk gerçek (gömülebilir) kaynak.
export function pickCamSource(data, selectedPlayer, selectedTeam) {
  const real = (data?.cameraSources || []).filter((c) => REAL_TYPES.includes(c.sourceType) && buildEmbedSrc(c))
  const byPlayer = selectedPlayer && real.find((c) => c.playerId === selectedPlayer.id)
  const byTeam = selectedTeam && real.find((c) => c.teamId === selectedTeam.id)
  const chosen = byPlayer || byTeam
  if (chosen) return { id: chosen.id, src: buildEmbedSrc(chosen), source: chosen }
  const pip = data?.liveState?.pipStreamUrl
  if (pip) return { id: null, src: pip, source: null }
  if (real[0]) return { id: real[0].id, src: buildEmbedSrc(real[0]), source: real[0] }
  return null
}

export default function PlayerCamSlot({ cam, title }) {
  if (!cam?.src) return null
  const s = CAM_SLOT
  return (
    <div style={{ position: 'absolute', left: s.left, top: s.top, width: s.width, height: s.height, boxShadow: '0 -4px 24px rgba(0,0,0,0.45)' }}>
      <div className="wos-display" style={{
        height: s.header, display: 'flex', alignItems: 'center', justifyContent: 'center',
        background: 'linear-gradient(90deg, var(--wos-brand, var(--brand)) 0%, var(--wos-brand-dark, var(--brand-dark)) 55%, var(--wos-brand-light, var(--brand-light)) 100%)',
        color: '#fff', fontSize: 26, whiteSpace: 'nowrap', overflow: 'hidden', padding: '0 10px',
      }}>
        {title}
      </div>
      <div style={{ height: s.height - s.header, background: '#000', overflow: 'hidden' }}>
        <iframe
          src={cam.src}
          title="Oyuncu kamerası"
          style={{ width: '100%', height: '100%', border: 'none', display: 'block' }}
          allow={`autoplay; fullscreen${cam.source && !cam.source.isMuted ? '; microphone' : ''}`}
        />
      </div>
    </div>
  )
}
