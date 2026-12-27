import { useEffect, useState } from 'react'

// MOCK — YALNIZ animasyon denemesi için. Gerçek veriyi DEĞİŞTİRMEZ, sunucuya hiçbir
// şey göndermez: sayfadaki takım/oyuncu verisinin YEREL bir kopyasında olay oynatır.
//  - `?animTest=1`      → her 5 sn'de bir sırayla: sıra değişimi, elenme, seri.
//  - `?animTest=manual` → yalnız paneldeki "Animasyon Testi" düğmeleriyle
//    (window.postMessage, YALNIZ aynı kökenden) tetiklenir.
// Ekranda "ANİMASYON TESTİ" etiketi çıkar; OBS linkine bu parametre konmamalı.
// Parametre yoksa mesaj dinlenmez (OBS sayfaları etkilenmez).
const STEP_MS = 5000
const AUTO_CYCLE = ['rank', 'elim', 'streak']
export const ANIM_TEST_MSG = 'wos-anim-test'

export function useAnimTestMessages(enabled, onAction) {
  useEffect(() => {
    if (!enabled) return undefined
    const onMsg = (e) => {
      if (e.origin !== window.location.origin) return
      if (e.data?.type !== ANIM_TEST_MSG || typeof e.data.action !== 'string') return
      onAction(e.data)
    }
    window.addEventListener('message', onMsg)
    return () => window.removeEventListener('message', onMsg)
  }, [enabled, onAction])
}

export default function useAnimTest(data, killfeed, mode) {
  const enabled = !!mode
  const [actions, setActions] = useState([])

  useEffect(() => {
    if (mode !== 'auto') return undefined
    let i = 0
    const t = setInterval(() => { setActions((a) => [...a, AUTO_CYCLE[i % 3]]); i++ }, STEP_MS)
    return () => clearInterval(t)
  }, [mode])

  useAnimTestMessages(enabled, (msg) => {
    if (msg.action === 'reset') setActions([])
    else if (['rank', 'elim', 'streak', 'knock', 'points'].includes(msg.action)) setActions((a) => [...a, msg.action])
  })

  if (!enabled || !data) return { teams: data?.teams || [], players: data?.players || [], killfeed }

  const teams = (data.teams || []).map((t) => ({ ...t, liveState: t.liveState ? { ...t.liveState } : {} }))
  let players = (data.players || []).map((p) => ({ ...p }))
  const feed = [...killfeed]
  const ordered = () => [...teams].sort((a, b) => (a.rank || 99) - (b.rank || 99) || b.totalPoints - a.totalPoints)
  let streakN = 0

  actions.forEach((act, idx) => {
    const i = idx + 1
    const alive = ordered().filter((t) => !t.isEliminated)
    if (act === 'rank') {
      // Alt sıralardan bir takım puan alıp 2 sıra yükselir.
      const mover = alive[Math.min(alive.length - 1, 4 + (i % 3))]
      const target = alive[Math.max(0, alive.indexOf(mover) - 2)]
      if (mover && target && mover !== target) {
        mover.totalPoints = (target.totalPoints || 0) + 1
        mover.kills = (mover.kills || 0) + 2
        if (mover.rank && target.rank) {
          const r = target.rank
          for (const t of teams) if (t.rank >= r && t.rank < mover.rank) t.rank += 1
          mover.rank = r
        }
      }
    } else if (act === 'points') {
      const t = alive[1] || alive[0]
      if (t) { t.totalPoints = (t.totalPoints || 0) + 1; t.kills = (t.kills || 0) + 1 }
    } else if (act === 'elim') {
      // En alttaki ayakta takım, lider tarafından elenir. Ayakta tek takım kaldıysa
      // (az takımlı turnuva / art arda basma) yerel kopyada ötekiler geri gelir ve
      // kalan takım elenir — düğme her basışta kart gösterir. Gerçek veriye dokunmaz.
      let victim = alive[alive.length - 1]
      let killer = alive[0]
      if (alive.length < 2) {
        const revived = teams.filter((t) => t.isEliminated)
        revived.forEach((t) => { t.isEliminated = false; t.aliveCount = 4 })
        victim = alive[0]
        killer = revived[0]
      }
      if (victim && killer && victim !== killer) {
        victim.isEliminated = true
        victim.aliveCount = 0
        if (killer) feed.unshift({ _id: `mock-elim-${i}`, killerTeamId: killer.id, victimTeamId: victim.id })
      }
    } else if (act === 'knock') {
      // Ayakta bir takımın bir oyuncusu yere düşer (çubuk yanıp söner).
      const t = alive[2] || alive[0]
      if (t) {
        const a = t.aliveCount ?? t.liveState.aliveCount ?? 4
        t.aliveCount = Math.max(0, a - 1)
        t.liveState.knockedCount = (t.liveState.knockedCount || 0) + 1
      }
    } else if (act === 'streak') {
      // Lider takımın bir oyuncusu 3 / 5 / 7 / 10 kill serisine ulaşır (sırayla).
      const lead = ordered()[0]
      const mates = players.filter((x) => x.teamId === lead?.id)
      const p = mates[streakN % Math.max(1, mates.length)]
      const base = [2, 4, 6, 9][streakN % 4]
      streakN++
      if (p) {
        players = players.map((x) => (x.id === p.id ? { ...x, kills: base } : x))
        feed.unshift({ _id: `mock-kill-${i}`, killerTeamId: lead.id, killerPlayerId: p.id })
      }
    }
  })
  return { teams, players, killfeed: feed }
}
