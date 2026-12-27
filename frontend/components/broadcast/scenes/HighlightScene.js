import BroadcastCanvas from '../BroadcastCanvas'
import TeamLogo from '../TeamLogo'
import CountryFlag from '../CountryFlag'
import NoData from '../NoData'
import { tx, getOverlayLang } from '../i18n'
import { BrandMark, MatchChip, PlayerPhoto, imgUrl, sponsorFor, teamShort } from '../kit'
import { SponsorSpot } from '../Sponsor'

// Öne çıkanlar — maçın öne çıkan anları. 2026-12-20 yenileme (kullanıcı: "gerçek e-spor kalitesinde olsun"):
//   sol sütun : logo, turnuva, başlık, bu maçta yayına alınan anların listesi (ekrandaki vurgulu), sponsor
//   sağ       : 16:9 çerçeveli VİDEO PENCERESİ. İçi ŞEFFAF: klip OBS'te bu sahnenin ALTINA, tam bu ölçüyle konur.
//   alt       : oyuncu/takım, olay türü, açıklama, bu maçtaki istatistik
// Bilgi "Tekrar" panelinden gelir; burada hiçbir an ya da sayı uydurulmaz.
// WIN değişirse sceneMeta.js'teki OBS ölçüsünü de güncelle.
const RED = 'var(--wos-brand, var(--brand))'
const WIN = { x: 480, y: 112, w: 1400, h: 788 }
const RAIL = 440
const HOLE = `path(evenodd, "M0 0H1920V1080H0Z M${WIN.x} ${WIN.y}H${WIN.x + WIN.w}V${WIN.y + WIN.h}H${WIN.x}Z")`

const up = (s) => String(s || '').toLocaleUpperCase(getOverlayLang() === 'en' ? 'en' : 'tr')
const clock = (s) => (s > 0 ? `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}` : null) // 0 = girilmedi
const cut = { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }
// Bebas Neue'da bir harf yaklaşık 0,42 em
const fit = (text, width, max) => Math.min(max, width / (Math.max(1, text.length) * 0.43))

function Moment({ clip, team, player, active, i }) {
  return (
    <div data-moment data-active={active || undefined} className="wos-no-enter wos-hl-moment" style={{ animationDelay: `${0.35 + i * 0.08}s`, position: 'relative', display: 'flex', alignItems: 'center', gap: 12, height: 72, padding: '0 14px 0 18px', background: active ? `linear-gradient(90deg, ${RED}, var(--wos-brand-dark, var(--brand-dark)))` : 'rgba(255,255,255,0.06)' }}>
      <div style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 5, background: active ? '#fff' : 'rgba(255,255,255,0.22)' }} />
      {team && <TeamLogo logo={team.logo} name={team.teamName} size={44} />}
      <div style={{ flex: 1, minWidth: 0 }}>
        <div className="wos-display" style={{ ...cut, fontSize: 27, lineHeight: 1.12, color: '#fff' }}>{tx(clip.eventType || 'OTHER')}</div>
        <div style={{ ...cut, fontSize: 18, lineHeight: 1.2, fontWeight: 600, color: active ? 'rgba(255,255,255,0.88)' : '#A9A9B4' }}>{player?.nickname || team?.teamName || ''}</div>
      </div>
      {clock(clip.timecodeSeconds) && <span className="wos-display" style={{ fontSize: 24, color: active ? '#fff' : '#A9A9B4', fontVariantNumeric: 'tabular-nums' }}>{clock(clip.timecodeSeconds)}</span>}
    </div>
  )
}

function Stat({ label, value }) {
  return (
    <div style={{ minWidth: 118, padding: '0 20px', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', borderLeft: '1px solid rgba(255,255,255,0.14)' }}>
      <span className="wos-display" style={{ fontSize: 56, lineHeight: 1, color: '#fff', fontVariantNumeric: 'tabular-nums' }}>{value}</span>
      <span className="wos-display" style={{ fontSize: 20, color: '#B9B9C4' }}>{label}</span>
    </div>
  )
}

export default function HighlightScene({ data, replayEvent, follow }) {
  if (!data) return <BroadcastCanvas><NoData /></BroadcastCanvas>
  // canlı olay bu maça aitse o, değilse kayıtlı son durum (sayfa yenilenince bilgi kaybolmasın)
  const live = replayEvent && (!replayEvent.matchId || replayEvent.matchId === data.matchId) ? replayEvent : null
  const clip = live ? live.clip : data.replay
  const moments = (live?.highlights || data.highlights || []).slice(0, 5)
  const teamOf = (c) => (c?.teamId ? data.teams.find((t) => t.id === c.teamId) : null)
  const playerOf = (c) => (c?.playerId ? data.players.find((p) => p.id === c.playerId) : null)
  const team = teamOf(clip)
  const player = playerOf(clip)
  const ad = sponsorFor(data, 'sidebar-ad')
  const photo = data.mapImageUrl ? imgUrl(data.mapImageUrl) : null
  const mapName = (data.mapName || '').toLocaleUpperCase('en') // harita adları özel ad: MIRAMAR
  const title = tx('ÖNE ÇIKANLAR').split(' ')
  const titleSize = fit(title.reduce((a, b) => (b.length > a.length ? b : a), ''), RAIL - 72, 124)
  const name = player?.nickname || up(team?.teamName) || ''
  const desc = (clip?.description || '').replace(/\s*\(otomatik\)\s*$/i, '') // iç not, izleyiciye gitmez
  const clipKey = clip ? `${clip.id}-${clip.triggeredAt || ''}` : 'yok'
  const time = clock(clip?.timecodeSeconds)

  return (
    <BroadcastCanvas>
      {/* zemin: video penceresi kadar kesik, arkadaki OBS görüntüsü oradan görünür */}
      <div className="wos-no-enter" style={{ position: 'absolute', inset: 0, clipPath: HOLE, background: '#0B0B0E' }}>
        {photo && <img src={photo} alt="" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', opacity: 0.2, filter: 'grayscale(0.7)' }} />}
        <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(90deg, rgba(11,11,14,0.2), rgba(11,11,14,0.86) 60%)' }} />
      </div>

      {/* SOL SÜTUN */}
      <div data-wos-hl-panel className="wos-no-enter wos-fm-left" style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: RAIL, boxSizing: 'border-box', padding: '36px 36px 40px', display: 'flex', flexDirection: 'column', background: 'linear-gradient(168deg, var(--wos-brand, #C20C22) 0%, var(--wos-brand-dark, var(--brand-dark)) 24%, rgba(7,10,22,0.97) 46%, rgba(11,11,14,0.97) 78%)', borderRight: `5px solid ${RED}`, boxShadow: '14px 0 44px rgba(0,0,0,0.5)' }}>
        <div style={{ alignSelf: 'flex-start' }}><BrandMark data={data} height={76} /></div>
        <div data-fit className="wos-display" style={{ fontSize: 25, lineHeight: 1.15, color: 'rgba(255,255,255,0.9)', marginTop: 14 }}>{(data.tournamentName || '').toLocaleUpperCase('tr').replace(/MOBİLE/g, 'MOBILE')}</div>
        <div className="wos-display" style={{ fontSize: titleSize, lineHeight: 1, marginTop: 26, whiteSpace: 'nowrap', textShadow: '0 8px 26px rgba(0,0,0,0.45)' }}>
          {title.map((w, i) => <div key={w} style={{ color: i === title.length - 1 && i > 0 ? 'var(--wos-brand-light, var(--brand-light))' : '#fff', paddingTop: '0.07em' }}>{w}</div>)}
        </div>
        <div style={{ width: 96, height: 5, background: RED, margin: '14px 0 22px' }} />
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {moments.map((c, i) => <Moment key={c.id} clip={c} team={teamOf(c)} player={playerOf(c)} active={c.id === clip?.id} i={i} />)}
        </div>
        <div style={{ flex: 1 }} />
        {ad && (
          <div data-wos-hl-ad><SponsorSpot list={[ad]} w={363} h={110} style={{ boxShadow: 'none' }} slogan={moments.length < 5} /></div>
        )}
      </div>

      {/* ÜST SATIR */}
      <div data-fit style={{ position: 'absolute', left: WIN.x, top: 38, width: WIN.w, height: 54, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 20 }}>
          <MatchChip data={data} size={30} />
          <span className="wos-display" style={{ fontSize: 34, color: '#fff' }}>{mapName}</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 22 }}>
          {clip?.slowMo && <span className="wos-display" style={{ fontSize: 26, color: '#0B0B0E', background: '#fff', padding: '5px 14px 3px' }}>{tx('AĞIR ÇEKİM')}</span>}
          {time && <span className="wos-display" style={{ fontSize: 28, color: '#B9B9C4' }}>{tx('MAÇ ZAMANI')} <span style={{ color: '#fff', fontSize: 36, fontVariantNumeric: 'tabular-nums' }}>{time}</span></span>}
        </div>
      </div>

      {/* VİDEO PENCERESİ: yalnız çerçeve, içi boş */}
      <div data-wos-hl-window className="wos-no-enter" style={{ position: 'absolute', left: WIN.x, top: WIN.y, width: WIN.w, height: WIN.h, overflow: 'hidden' }}>
        {follow === 'preview' && <div className="wos-display" style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#15151B', color: '#8E8EA8', fontSize: 40 }}>Klip burada oynar (OBS)</div>}
        {/* yeni an yayına alınınca perde; durağan konumu pencerenin dışı */}
        <div key={clipKey} className="wos-hl-wipe" style={{ position: 'absolute', top: 0, bottom: 0, left: '-20%', width: '140%', background: `linear-gradient(90deg, #0B0B0E 0 14%, ${RED} 14% 86%, #0B0B0E 86%)` }} />
      </div>
      <div className="wos-no-enter" style={{ position: 'absolute', left: WIN.x - 3, top: WIN.y - 3, width: WIN.w + 6, height: WIN.h + 6, boxSizing: 'border-box', border: '3px solid rgba(255,255,255,0.24)', pointerEvents: 'none' }} />
      {[['left', 'top', 'Left', 'Top'], ['right', 'bottom', 'Right', 'Bottom']].map(([h, v, H, V]) => (
        <div key={h} className="wos-no-enter" style={{ position: 'absolute', width: 92, height: 92, boxSizing: 'border-box', [h]: h === 'left' ? WIN.x - 8 : 1920 - WIN.x - WIN.w - 8, [v]: v === 'top' ? WIN.y - 8 : 1080 - WIN.y - WIN.h - 8, [`border${H}`]: `8px solid ${RED}`, [`border${V}`]: `8px solid ${RED}` }} />
      ))}

      {/* ALT BANT */}
      <div key={`alt-${clipKey}`} data-wos-hl-strip className="wos-no-enter wos-hl-lower" style={{ position: 'absolute', left: WIN.x, top: 922, width: WIN.w, height: 124, display: 'flex', background: 'linear-gradient(90deg, #17171D, #0E0E12)', boxShadow: '0 14px 36px rgba(0,0,0,0.5)' }}>
        <div style={{ width: 128, flex: 'none', overflow: 'hidden', display: 'flex', alignItems: player ? 'flex-end' : 'center', justifyContent: 'center', background: `linear-gradient(160deg, ${RED}, var(--wos-brand-dark, var(--brand-dark)))` }}>
          {player ? <PlayerPhoto src={player.photo} size={106} /> : team ? <TeamLogo logo={team.logo} name={team.teamName} size={92} /> : <BrandMark data={data} height={54} />}
        </div>
        <div style={{ width: name ? 500 : 'auto', flex: name ? 'none' : 1, minWidth: 0, boxSizing: 'border-box', padding: '0 24px', display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 6 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
            <span className="wos-display" style={{ flex: 'none', fontSize: 26, lineHeight: 1.1, color: '#fff', background: RED, padding: '5px 12px 2px' }}>{clip ? tx(clip.eventType || 'OTHER') : tx('ÖNE ÇIKANLAR')}</span>
            {team && <CountryFlag countryCode={team.countryCode} size={22} />}
            {player && team && <TeamLogo logo={team.logo} name={team.teamName} size={34} />}
            {player && team && <span className="wos-display" style={{ ...cut, fontSize: 27, lineHeight: 1.2, color: '#B9B9C4' }}>{up(teamShort(team))}</span>}
          </div>
          <div data-fit className="wos-display" style={{ ...cut, fontSize: name ? fit(name, 452, 60) : 42, lineHeight: 1.08, color: '#fff', paddingTop: 4 }}>{name || `${mapName} · ${tx('MAÇ')} ${data.matchNo ?? '—'}`}</div>
        </div>
        <div style={{ flex: name ? 1 : 'none', minWidth: 0, display: 'flex', alignItems: 'center', padding: desc ? '0 24px' : 0 }}>
          {desc && <p data-fit style={{ margin: 0, fontSize: desc.length > 70 ? 22 : 27, lineHeight: 1.25, fontWeight: 600, color: '#E4E4EA' }}>{desc}</p>}
        </div>
        {(player || team) && <Stat label={tx('ÖLDÜRME')} value={(player || team).kills ?? 0} />}
        {player && <Stat label={tx('HASAR')} value={Math.round(player.damage ?? 0)} />}
        {!player && team && <Stat label={tx('PUAN')} value={team.totalPoints ?? 0} />}
      </div>
    </BroadcastCanvas>
  )
}
