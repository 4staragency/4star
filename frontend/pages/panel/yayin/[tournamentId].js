import { useEffect, useState } from 'react'
import { useRouter } from 'next/router'
import Link from 'next/link'
import PanelLayout from '../../../components/layout/PanelLayout'
import useBroadcastEngineGuard from '../../../hooks/useBroadcastEngineGuard'
import useCachedUser from '../../../hooks/useCachedUser'
import BroadcastEngineControlPanel from '../../../components/broadcast-engine/BroadcastEngineControlPanel'

// Yayın masası: yayın motoru kontrol paneli (maç, sahne, skor, OBS, görünüm, yönetim).
export default function YayinPaneli() {
  const router = useRouter()
  const { tournamentId } = router.query
  const authorized = useBroadcastEngineGuard(tournamentId)
  const user = useCachedUser()
  const [ready, setReady] = useState(false)
  useEffect(() => { if (authorized && user) setReady(true) }, [authorized, user])

  if (!ready) return null
  return (
    <PanelLayout user={user} wide title="Yayın masası" actions={<Link href="/panel/turnuvalar" className="btn-secondary" style={{ textDecoration: 'none' }}>Turnuvalara dön</Link>}>
      <BroadcastEngineControlPanel tournamentId={tournamentId} />
    </PanelLayout>
  )
}
