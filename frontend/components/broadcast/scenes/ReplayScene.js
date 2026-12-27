import BroadcastCanvas from '../BroadcastCanvas'
import TeamLogo from '../TeamLogo'
import NoData from '../NoData'
import { tx, getOverlayLang } from '../i18n'
import { BrandMark, MatchChip, PlayerPhoto, teamShort } from '../kit'
import { SponsorPlate } from '../Sponsor'

// Tekrar (replay) ekranı — 2026-12-16 premium yenileme (kullanıcı: "replay alanını daha profesyonel yap").
// Tuval ŞEFFAF: tekrar videosu (OBS Replay Buffer / medya kaynağı) bu sahnenin ALTINA konur, burası
// yalnız bilgi katmanıdır — video barındırmaz. Önceden tuval opak kırmızı/siyahtı ve videoyu örtüyordu.
//   sol üst  : TEKRAR rozeti (geri sarma simgesi, ANLIK TEKRAR / AĞIR ÇEKİM, maç zamanı)
//   sağ üst  : logo + aşama/maç etiketi
//   alt      : oyuncu fotoğrafı, olay türü, oyuncu adı, takım (logo + ad), açıklama, oyuncu istatistiği,
//              sağda "TEKRAR SUNUMU" sponsoru (yalnız "replay" yerleşimli sponsor varsa)
//   giriş    : yeni tekrar her yayına alındığında kırmızı eğik perde + alt bant kayarak gelir
// Bilgi kaynağı: canlı `replay:trigger` olayı, yoksa payload `replay` (sayfa yenilense de kalır).
const RED = 'var(--wos-brand, var(--brand))'
// Türkçe büyük harf (i → İ); yayın dili İngilizceyse İngilizce kural. toUpperCase "Mavi"yi "MAVI" yapıyordu.
const up = (s) => String(s || '').toLocaleUpperCase(getOverlayLang() === 'en' ? 'en' : 'tr')

const fmtTime = (s) => {
  if (s == null || s < 0) return null
  const m = Math.floor(s / 60)
  return `${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

const CSS = `
@keyframes wosrp-wipe { 0% { transform: translateX(-130%) skewX(-18deg) } 45% { transform: translateX(0) skewX(-18deg) } 100% { transform: translateX(130%) skewX(-18deg) } }
@keyframes wosrp-in { from { opacity: 0; transform: translateX(-60px) } to { opacity: 1; transform: none } }
@keyframes wosrp-up { from { opacity: 0; transform: translateY(40px) } to { opacity: 1; transform: none } }
@keyframes wosrp-blink { 0%, 100% { opacity: 1 } 50% { opacity: 0.25 } }
@keyframes wosrp-rew { 0% { transform: translateX(0) } 50% { transform: translateX(-6px) } 100% { transform: translateX(0) } }
@keyframes wosrp-tape { from { transform: translateX(-100%) } to { transform: translateX(100%) } }
`

// Geri sarma simgesi (iki üçgen) — kendi çizimimiz.
function RewindIcon({ size = 44 }) {
  return (
    <svg width={size} height={size * 0.7} viewBox="0 0 64 44" style={{ animation: 'wosrp-rew 1.2s ease-in-out infinite' }}>
      <path d="M30 4 L4 22 L30 40 Z" fill="#fff" />
      <path d="M60 4 L34 22 L60 40 Z" fill="#fff" opacity="0.75" />
    </svg>
  )
}

function ReplayBug({ clip, matchTime }) {
  return (
    <div data-wos-replay-bug style={{ position: 'absolute', left: 60, top: 50, display: 'flex', flexDirection: 'column', animation: 'wosrp-in .5s cubic-bezier(.2,.8,.2,1) both' }}>
      <div style={{ display: 'flex', alignItems: 'stretch', alignSelf: 'flex-start', boxShadow: '0 10px 30px rgba(0,0,0,0.5)' }}>
        <div style={{ background: RED, display: 'flex', alignItems: 'center', padding: '0 22px' }}><RewindIcon /></div>
        <div style={{ background: 'rgba(8,8,10,0.86)', backdropFilter: 'blur(6px)', padding: '8px 26px 4px', display: 'flex', alignItems: 'center', gap: 16 }}>
          <span className="wos-display" style={{ fontSize: 72, color: '#fff', lineHeight: 0.95, letterSpacing: 3 }}>{tx('TEKRAR')}</span>
        </div>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 0, marginTop: 6, alignSelf: 'flex-start' }}>
        <span className="wos-display" data-wos-replay-mode style={{ display: 'inline-flex', alignItems: 'center', gap: 10, background: '#fff', color: '#0A0A0A', fontSize: 24, letterSpacing: 2, padding: '4px 14px 2px' }}>
          <span style={{ width: 10, height: 10, borderRadius: '50%', background: RED, animation: 'wosrp-blink 1s steps(2) infinite' }} />
          {clip?.slowMo ? tx('AĞIR ÇEKİM') : tx('ANLIK TEKRAR')}
        </span>
        {matchTime && (
          <span className="wos-display" data-wos-replay-time style={{ background: 'rgba(8,8,10,0.86)', color: '#fff', fontSize: 24, letterSpacing: 2, padding: '4px 14px 2px' }}>
            <span style={{ color: '#8a8a93' }}>{tx('MAÇ ZAMANI')}</span> {matchTime}
          </span>
        )}
      </div>
    </div>
  )
}

function StatChip({ label, value }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', minWidth: 96, padding: '6px 14px', background: 'rgba(255,255,255,0.06)', borderTop: `3px solid ${RED}` }}>
      <span className="wos-display" style={{ fontSize: 42, color: '#fff', lineHeight: 1 }}>{value}</span>
      <span className="wos-display" style={{ fontSize: 15, color: '#8a8a93', letterSpacing: 2, marginTop: 2 }}>{label}</span>
    </div>
  )
}

function LowerThird({ clip, team, player, sponsor }) {
  const name = player?.nickname || team?.teamName || ''
  return (
    <div key={clip.id + (clip.triggeredAt || '')} data-wos-replay-lower style={{ position: 'absolute', left: 60, right: 60, bottom: 56, display: 'flex', alignItems: 'stretch', height: 170, animation: 'wosrp-up .55s .15s cubic-bezier(.2,.8,.2,1) both', boxShadow: '0 16px 40px rgba(0,0,0,0.55)' }}>
      {/* fotoğraf / logo bölmesi */}
      <div style={{ width: 170, background: `linear-gradient(160deg, ${RED} 0%, var(--wos-brand-dark, var(--brand-dark)) 100%)`, display: 'flex', alignItems: 'flex-end', justifyContent: 'center', overflow: 'hidden', position: 'relative' }}>
        {player
          ? <PlayerPhoto src={player.photo} size={150} />
          : team ? <div style={{ alignSelf: 'center' }}><TeamLogo logo={team.logo} name={team.teamName} size={120} /></div> : <div style={{ alignSelf: 'center' }}><RewindIcon size={80} /></div>}
      </div>

      {/* ana bilgi */}
      <div style={{ flex: 1, minWidth: 0, background: 'rgba(8,8,10,0.9)', backdropFilter: 'blur(8px)', padding: '16px 28px 14px', display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 6, position: 'relative', overflow: 'hidden' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <span className="wos-display" data-wos-replay-type style={{ background: RED, color: '#fff', fontSize: 26, letterSpacing: 2, padding: '3px 14px 1px' }}>{tx(clip.eventType || 'OTHER')}</span>
          {team && (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
              {/* yalnız takım seçiliyse büyük logo solda zaten var — burada tekrar etme */}
              {player && <TeamLogo logo={team.logo} name={team.teamName} size={34} />}
              <span className="wos-display" style={{ fontSize: 26, color: '#cfcfd6', letterSpacing: 1 }}>{up(player ? team.teamName : teamShort(team) || team.teamName)}</span>
            </span>
          )}
        </div>
        {name && <div className="wos-display" data-wos-replay-name style={{ fontSize: 66, color: '#fff', lineHeight: 0.95, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', paddingTop: 4 }}>{up(name)}</div>}
        {clip.description && <div data-wos-replay-desc style={{ fontSize: 24, color: '#d6d6dc', fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{clip.description}</div>}
        {/* alt kenarda akan "bant" çizgisi */}
        <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 3, overflow: 'hidden', background: 'rgba(255,255,255,0.06)' }}>
          <div style={{ width: '40%', height: '100%', background: `linear-gradient(90deg, transparent, ${RED}, transparent)`, animation: 'wosrp-tape 2.4s linear infinite' }} />
        </div>
      </div>

      {/* istatistik: oyuncu seçiliyse oyuncunun, yalnız takımsa takımın (bu maç) */}
      {(player || team) && (
        <div data-wos-replay-stats style={{ background: 'rgba(16,16,20,0.92)', display: 'flex', alignItems: 'center', gap: 10, padding: '0 20px', borderLeft: '1px solid rgba(255,255,255,0.08)' }}>
          <StatChip label={tx('ÖLDÜRME')} value={(player ? player.kills : team.kills) ?? 0} />
          {player
            ? <StatChip label={tx('HASAR')} value={Math.round(player.damage ?? 0)} />
            : <StatChip label={tx('PUAN')} value={team.totalPoints ?? 0} />}
        </div>
      )}

      {/* sponsor */}
      {sponsor && (
        <div data-wos-replay-sponsor style={{ width: 340, background: '#0A0A0D', borderLeft: `5px solid ${RED}`, boxSizing: 'border-box' }}>
          <div className="wos-display" style={{ height: 42, display: 'flex', alignItems: 'center', paddingLeft: 16, fontSize: 24, color: '#fff' }}>{tx('TEKRAR SUNUMU')}</div>
          <SponsorPlate s={sponsor} w={335} h={128} />
        </div>
      )}
    </div>
  )
}

export default function ReplayScene({ data, replayEvent }) {
  if (!data) return <BroadcastCanvas><NoData /></BroadcastCanvas>
  // canlı olay bu maça aitse o (clip:null = ekrandan kaldırıldı), değilse kayıtlı son tekrar
  const live = replayEvent && (!replayEvent.matchId || replayEvent.matchId === data.matchId)
  const clip = live ? replayEvent.clip : data.replay
  const team = clip?.teamId ? data.teams.find((t) => t.id === clip.teamId) : null
  const player = clip?.playerId ? data.players.find((p) => p.id === clip.playerId) : null
  // yalnız "replay" yerleşimi işaretli sponsor (başka sahnenin sponsoru buraya taşınmaz)
  const sponsor = (data.sponsors || []).find((s) => (s.placementsJson || []).includes('replay')) || null
  const matchTime = clip?.timecodeSeconds > 0 ? fmtTime(clip.timecodeSeconds) : null // 0 = girilmedi

  return (
    <BroadcastCanvas>
      <style>{CSS}</style>
      {/* okunabilirlik için üst/alt kenarda hafif karartma (orta tamamen açık) */}
      <div className="wos-no-enter" style={{ position: 'absolute', left: 0, right: 0, top: 0, height: 220, background: 'linear-gradient(180deg, rgba(0,0,0,0.55), transparent)', pointerEvents: 'none' }} />
      <div className="wos-no-enter" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 320, background: 'linear-gradient(0deg, rgba(0,0,0,0.6), transparent)', pointerEvents: 'none' }} />
      {/* ince kırmızı çerçeve köşeleri — "tekrar modunda" olduğunu tek bakışta belli eder */}
      {[{ left: 24, top: 24 }, { right: 24, top: 24 }, { left: 24, bottom: 24 }, { right: 24, bottom: 24 }].map((pos, i) => (
        <div key={i} className="wos-no-enter" style={{ position: 'absolute', width: 54, height: 54, ...pos,
          borderTop: pos.top != null ? `4px solid ${RED}` : 'none', borderBottom: pos.bottom != null ? `4px solid ${RED}` : 'none',
          borderLeft: pos.left != null ? `4px solid ${RED}` : 'none', borderRight: pos.right != null ? `4px solid ${RED}` : 'none' }} />
      ))}

      {/* yeni tekrar yayına alındığında perde */}
      {clip && (
        <div key={`wipe-${clip.id}-${clip.triggeredAt || ''}`} className="wos-no-enter" style={{ position: 'absolute', inset: '-10% -20%', pointerEvents: 'none', overflow: 'hidden' }}>
          {/* temel konum ekran DIŞI: animasyon kapalıyken (?noanim=1) perde ortada kalmasın */}
          <div data-wos-replay-wipe style={{ position: 'absolute', top: 0, bottom: 0, left: '10%', width: '80%', transform: 'translateX(130%) skewX(-18deg)', background: `linear-gradient(90deg, #0A0A0A 0 18%, ${RED} 18% 82%, #0A0A0A 82%)`, animation: 'wosrp-wipe .75s cubic-bezier(.7,0,.3,1) both' }} />
        </div>
      )}

      <ReplayBug clip={clip} matchTime={matchTime} />

      <div data-wos-replay-head style={{ position: 'absolute', right: 60, top: 50, display: 'flex', alignItems: 'center', gap: 22 }}>
        <MatchChip data={data} size={26} />
        <BrandMark data={data} height={64} />
      </div>

      {clip && <LowerThird clip={clip} team={team} player={player} sponsor={sponsor} />}
    </BroadcastCanvas>
  )
}
