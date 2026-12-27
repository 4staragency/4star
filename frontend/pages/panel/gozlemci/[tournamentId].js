import { useRouter } from 'next/router'
import Head from 'next/head'
import useBroadcastEngineGuard from '../../../hooks/useBroadcastEngineGuard'
import VisionObserver from '../../../components/broadcast-engine/vision/VisionObserver'
import { brandName } from '../../../lib/brand'

// Yapay zekâ gözlemci: gözlemci bilgisayarında ayrı pencerede, menüsüz tam ekran açık kalır.
// Ekran yakalama için sayfa https:// ya da localhost üzerinden açılmalı (tarayıcı kuralı).
export default function GozlemciPage() {
  const router = useRouter()
  const { tournamentId, matchId } = router.query
  const authorized = useBroadcastEngineGuard(tournamentId)
  if (!authorized) return null
  return (
    <>
      <Head><title>{`Yapay zekâ gözlemci — ${brandName()}`}</title></Head>
      <VisionObserver tournamentId={tournamentId} initialMatchId={typeof matchId === 'string' ? matchId : null} />
    </>
  )
}
