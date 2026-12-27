import TeamLogo from './TeamLogo'

// Dinamik 1-4 satır, ikonlu ve fade out (PDF Faz 8 kuralı) — killfeed:add
// event'lerinden gelen son olayları listeler.
export default function KillFeed({ items = [], teams = [], players = [] }) {
  const teamById = (id) => teams.find((t) => t.id === id)
  const playerById = (id) => players.find((p) => p.id === id)

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, width: 320 }}>
      {items.slice(0, 4).map((ev) => {
        const killerTeam = teamById(ev.killerTeamId)
        const killerPlayer = playerById(ev.killerPlayerId)
        const victimPlayer = playerById(ev.victimPlayerId)
        return (
          <div key={ev._id} className="wos-card wos-killfeed-fade" style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 10px', minWidth: 0 }}>
            <TeamLogo logo={killerTeam?.logo} name={killerTeam?.teamName} size={18} />
            <span className="wos-body wos-truncate" style={{ fontSize: 12, color: 'var(--wos-white)', fontWeight: 600, maxWidth: 120 }}>
              {killerPlayer?.nickname || killerTeam?.teamName || '?'}
            </span>
            <span style={{ fontSize: 12, color: 'var(--wos-red)', flex: 'none' }}>✕</span>
            <span className="wos-body wos-truncate" style={{ fontSize: 12, color: '#CFCFCF', maxWidth: 120 }}>
              {victimPlayer?.nickname || 'oyuncu'}
            </span>
          </div>
        )
      })}
    </div>
  )
}
