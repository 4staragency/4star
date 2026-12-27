import BroadcastCanvas from '../BroadcastCanvas'
import { SponsorBlock } from '../Sponsor'
import NoData from '../NoData'

// Standalone sponsor lower-third route — herhangi bir sahnenin OBS'de ayrı
// bir katman olarak (ör. üstte oyun, altta bu) eklenebilmesi için.
export default function SponsorLowerThirdScene({ data, token }) {
  if (!data) return <BroadcastCanvas><NoData /></BroadcastCanvas>
  return (
    <BroadcastCanvas>
      <div style={{ position: 'absolute', left: 30, bottom: 30 }}>
        <SponsorBlock sponsors={data.sponsors} placement="lower-third" token={token} w={420} h={140} />
      </div>
    </BroadcastCanvas>
  )
}
