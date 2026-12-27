import BroadcastCanvas from '../BroadcastCanvas'
import TeamLogo from '../TeamLogo'
import AliveBars from '../AliveBars'
import { SponsorSpot } from '../Sponsor'
import { BrandMark, MatchChip, imgUrl } from '../kit'
import { RankBox, aliveSummary, sortTeams } from '../LeaderboardPanel'
import { SOCIAL_LABEL } from './StartingSoonScene'
import { fmtClock, useNow } from '../LiveExtras'
import { incidentType, parseIncident } from '../incident'
import { tx, getOverlayLang } from '../i18n'

// Teknik ara (2026-12-20 yenileme, kullanıcı: "gerçek e-spor kalitesinde olsun").
//   sol : ara türü, büyük başlık, sebep, tahmini kalan süre (girildiyse) + geçen süre
//   sağ : maçın o anki durumu (puan yoksa takımlar) + sponsor
//   alt : sosyal hesaplar ("Yayın başlıyor" ekranındaki liste)
// Süre yalnız operatör girdiyse yazar; sıfırlanınca uydurma süre yerine "ÇOK AZ KALDI" der.
const RED = 'var(--wos-brand, var(--brand))'
const PAD = 80
const LEFT_W = 1060
const RIGHT = { x: 1220, w: 620, y: 168 }
const GLASS = { background: 'linear-gradient(180deg, rgba(20,20,25,0.94), rgba(10,10,13,0.94))', boxShadow: '0 20px 48px rgba(0,0,0,0.5)' }
const cut = { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }
const up = (s) => String(s || '').toLocaleUpperCase(getOverlayLang() === 'en' ? 'en' : 'tr')
const ms = (v) => { const t = v ? new Date(v).getTime() : NaN; return Number.isFinite(t) ? t : null }

function Clock({ label, value, big, progress }) {
  return (
    <div data-wos-inc-clock={big ? 'main' : 'side'} style={{ ...GLASS, position: 'relative', minWidth: big ? 470 : 290, boxSizing: 'border-box', padding: big ? '18px 36px 14px' : '18px 30px 22px', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', borderTop: `5px solid ${big ? RED : 'rgba(255,255,255,0.3)'}` }}>
      <span className="wos-display" style={{ fontSize: 28, lineHeight: 1.15, color: '#B9B9C4', whiteSpace: 'nowrap' }}>{label}</span>
      <span className="wos-display" data-fit style={{ fontSize: big && value.length <= 6 ? 150 : 84, lineHeight: 1, paddingTop: '0.06em', color: '#fff', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{value}</span>
      <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 6, overflow: 'hidden', background: 'rgba(255,255,255,0.1)' }}>
        {progress != null && <div style={{ width: `${progress * 100}%`, height: '100%', background: RED, transition: 'width 0.5s linear' }} />}
        {progress == null && big && <div className="wos-inc-scan" style={{ width: '30%', height: '100%', background: RED }} />}
      </div>
    </div>
  )
}

function PanelHead({ title, right }) {
  return (
    <div style={{ height: 56, display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 20px', background: `linear-gradient(90deg, ${RED}, var(--wos-brand-dark, var(--brand-dark)))` }}>
      <span className="wos-display" style={{ fontSize: 32, lineHeight: 1.15, color: '#fff', paddingTop: 3 }}>{title}</span>
      <span className="wos-display" style={{ fontSize: 24, color: 'rgba(255,255,255,0.85)' }}>{right}</span>
    </div>
  )
}

function Standings({ teams, rows, finished }) {
  const sum = aliveSummary(teams)
  const cols = finished ? '56px minmax(0, 1fr) 90px 100px' : '56px minmax(0, 1fr) 80px 80px 90px'
  const th = { fontSize: 19, color: '#A9A9B4', textAlign: 'center' }
  const num = { fontSize: 29, lineHeight: 1, textAlign: 'center', color: '#fff', fontVariantNumeric: 'tabular-nums' }
  return (
    <div data-wos-inc-teams="table" style={GLASS}>
      <PanelHead title={tx(finished ? 'MAÇ SONUCU' : 'MAÇTA SON DURUM')} right={finished ? '' : `${sum.tAlive}/${sum.total} ${tx('TAKIM AYAKTA')}`} />
      <div className="wos-display" style={{ display: 'grid', gridTemplateColumns: cols, alignItems: 'center', height: 34 }}>
        <span style={th}>#</span>
        <span style={{ ...th, textAlign: 'left', paddingLeft: 14 }}>{tx('TAKIM')}</span>
        {!finished && <span style={th}>{tx('AYAKTA')}</span>}
        <span style={th}>{tx('ELEME')}</span>
        <span style={th}>{tx('PUAN')}</span>
      </div>
      {sortTeams(teams).slice(0, rows).map((t, i) => {
        const out = !finished && t.isEliminated
        return (
          <div key={t.id} data-wos-inc-row style={{ display: 'grid', gridTemplateColumns: cols, alignItems: 'center', height: 48, background: i % 2 ? 'transparent' : 'rgba(255,255,255,0.05)' }}>
            <RankBox rank={t.rank || i + 1} top={i < 3} size={56} fontSize={27} />
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0, paddingLeft: 14, opacity: out ? 0.5 : 1 }}>
              <TeamLogo logo={t.logo} name={t.teamName} size={34} />
              <span className="wos-display" style={{ ...cut, fontSize: 27, lineHeight: 1.25, color: '#fff' }}>{up(t.teamName)}</span>
            </div>
            {!finished && (
              <div style={{ display: 'flex', justifyContent: 'center' }}>
                <AliveBars aliveCount={out ? 0 : t.aliveCount ?? 0} knockedCount={out ? 0 : t.liveState?.knockedCount || 0} height={22} width={8} gap={3} />
              </div>
            )}
            <span className="wos-display" style={{ ...num, opacity: out ? 0.5 : 1 }}>{t.kills ?? 0}</span>
            <span className="wos-display" style={{ ...num, fontSize: 33 }}>{t.totalPoints ?? 0}</span>
          </div>
        )
      })}
    </div>
  )
}

function TeamWall({ teams }) {
  const list = [...teams].sort((a, b) => (a.slotNo || 99) - (b.slotNo || 99)).slice(0, 20)
  const dense = list.length > 16
  return (
    <div data-wos-inc-teams="wall" style={GLASS}>
      <PanelHead title={tx('TAKIMLAR')} right={teams.length} />
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 2, padding: 2 }}>
        {list.map((t) => (
          <div key={t.id} style={{ height: dense ? 86 : 106, padding: '0 8px', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 5, background: 'rgba(255,255,255,0.05)' }}>
            <TeamLogo logo={t.logo} name={t.teamName} size={dense ? 44 : 58} />
            <span className="wos-display" style={{ ...cut, maxWidth: '100%', fontSize: 22, lineHeight: 1.2, color: '#fff' }}>{up(t.tag || t.teamName)}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

export default function IncidentScene({ data, token }) {
  const now = useNow(500)
  const live = data?.liveState
  const info = parseIncident(live)
  const type = incidentType(info.type)
  const since = ms(info.startedAt)
  const ends = ms(info.endsAt)
  const left = ends ? Math.max(0, Math.ceil((ends - now) / 1000)) : null
  const passed = since ? Math.max(0, Math.floor((now - since) / 1000)) : null
  const progress = ends && since && ends > since ? Math.min(1, Math.max(0, (now - since) / (ends - since))) : null

  const teams = data?.teams || []
  const started = teams.some((t) => t.totalPoints > 0 || t.isEliminated || t.placement)
  const finished = ['ENDED', 'REVIEW', 'FINALIZING', 'FINALIZED'].includes(data?.status)
  const sponsors = (data?.sponsors || []).filter((s) => (s.placementsJson || []).includes('starting'))
  const socials = data?.startingScreen?.show?.socials === false ? [] : data?.startingScreen?.socials || []
  const photo = data?.mapImageUrl ? imgUrl(data.mapImageUrl) : null
  const title = tx('TEKNİK ARA')
  const back = tx('Yayın birazdan devam edecek')
  const reason = live?.incidentReason || back

  return (
    <BroadcastCanvas fullScene>
      <div className="wos-no-enter" style={{ position: 'absolute', inset: 0, overflow: 'hidden', background: '#0B0B0E' }}>
        {photo && <img src={photo} alt="" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', opacity: 0.34, filter: 'grayscale(1) blur(3px)', transform: 'scale(1.03)' }} />}
        <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(105deg, rgba(20,56,150,0.78) 0%, rgba(10,14,29,0.86) 34%, rgba(11,11,14,0.9) 66%, rgba(11,11,14,0.94) 100%)' }} />
        <div className="wos-spot-beam" style={{ left: 260 }} />
        <div className="wos-spot-beam wos-spot-beam--2" style={{ left: 1180 }} />
      </div>

      {/* ÜST SATIR */}
      <div style={{ position: 'absolute', left: PAD, right: PAD, top: 40, height: 84, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 24 }}>
          <BrandMark data={data} height={80} />
          {data?.tournamentName && (
            <>
              <div style={{ width: 2, height: 52, background: 'rgba(255,255,255,0.25)' }} />
              <span className="wos-display" style={{ ...cut, maxWidth: 800, fontSize: 34, lineHeight: 1.2, color: '#fff' }}>{up(data.tournamentName).replace(/MOBİLE/g, 'MOBILE')}</span>
            </>
          )}
        </div>
        {data && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 20 }}>
            <span className="wos-display" style={{ fontSize: 32, color: '#fff' }}>{(data.mapName || '').toLocaleUpperCase('en')}</span>
            <MatchChip data={data} size={28} />
          </div>
        )}
      </div>

      {/* SOL */}
      <div style={{ position: 'absolute', left: PAD, top: 190, width: LEFT_W }}>
        <span className="wos-display" style={{ display: 'inline-flex', alignItems: 'center', gap: 14, background: '#fff', color: '#0B0B0E', fontSize: 34, lineHeight: 1.15, padding: '9px 20px 5px 18px' }}>
          <span className="wos-inc-dot" style={{ width: 15, height: 15, borderRadius: '50%', background: RED, marginTop: -4 }} />
          {tx(type?.tag || 'YAYIN DURAKLATILDI')}
        </span>
        <div className="wos-display" data-fit style={{ fontSize: Math.min(250, LEFT_W / (title.length * 0.43)), lineHeight: 1, paddingTop: '0.08em', marginTop: 14, color: '#fff', whiteSpace: 'nowrap', textShadow: '0 12px 40px rgba(0,0,0,0.5)' }}>{title}</div>
        <div style={{ display: 'flex', gap: 22, marginTop: 14 }}>
          <div style={{ width: 7, flex: 'none', background: RED }} />
          <div style={{ minWidth: 0 }}>
            <p data-fit style={{ margin: 0, fontSize: reason.length > 80 ? 34 : 42, lineHeight: 1.25, fontWeight: 700, color: '#fff', overflowWrap: 'anywhere' }}>{reason}</p>
            {reason !== back && <p style={{ margin: '8px 0 0', fontSize: 28, lineHeight: 1.25, fontWeight: 500, color: '#C9C9D2' }}>{back}</p>}
          </div>
        </div>
      </div>

      {passed != null && (
        <div data-wos-inc-clocks style={{ position: 'absolute', left: PAD, top: 744, height: 236, display: 'flex', gap: 22 }}>
          {left != null && <Clock big label={tx('TAHMİNİ KALAN SÜRE')} value={left > 0 ? fmtClock(left) : tx('ÇOK AZ KALDI')} progress={progress} />}
          <Clock big={left == null} label={tx('GEÇEN SÜRE')} value={fmtClock(passed)} />
        </div>
      )}

      {/* SAĞ */}
      <div data-wos-inc-right style={{ position: 'absolute', left: RIGHT.x, top: RIGHT.y, width: RIGHT.w, display: 'flex', flexDirection: 'column', gap: 26 }}>
        {teams.length > 0 && (started ? <Standings teams={teams} rows={sponsors.length ? 9 : 14} finished={finished} /> : <TeamWall teams={teams} />)}
        {sponsors.length > 0 && <SponsorSpot list={sponsors} w={RIGHT.w} h={206} token={token} slogan={false} />}
      </div>

      {/* ALT */}
      {socials.length > 0 && (
        <div data-wos-inc-socials style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 56, boxSizing: 'border-box', display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: `0 ${PAD}px`, background: 'rgba(6,6,8,0.94)', borderTop: `3px solid ${RED}` }}>
          <span className="wos-display" style={{ fontSize: 25, color: '#C9C9D2' }}>{tx('BİZİ TAKİP EDİN')}</span>
          <div style={{ display: 'flex', gap: 30 }}>
            {socials.map((s, i) => (
              <span key={i} style={{ display: 'inline-flex', alignItems: 'center', gap: 10, whiteSpace: 'nowrap' }}>
                <span style={{ fontSize: 16, fontWeight: 800, color: '#fff', background: RED, padding: '2px 9px' }}>{SOCIAL_LABEL[s.platform] || s.platform}</span>
                <span style={{ fontSize: 23, fontWeight: 600, color: '#fff' }}>{s.handle}</span>
              </span>
            ))}
          </div>
        </div>
      )}
    </BroadcastCanvas>
  )
}
