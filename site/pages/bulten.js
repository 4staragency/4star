import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/router'
import Layout from '../components/Layout'
import { clientPost } from '../lib/api'

// Bülten onay (?onay=) ve abonelikten çıkma (?ayril=) bağlantıları. Ayrılma bir düğmeyle onaylanır
// (e-posta programlarının bağlantıları önceden açması yanlışlıkla aboneliği bitirmesin).
export default function Bulten() {
  const router = useRouter()
  const onay = typeof router.query.onay === 'string' ? router.query.onay : ''
  const ayril = typeof router.query.ayril === 'string' ? router.query.ayril : ''
  const [state, setState] = useState({ busy: false, done: '', err: '' })
  useEffect(() => {
    if (!router.isReady || !onay) return
    setState({ busy: true, done: '', err: '' })
    clientPost('/newsletter/confirm', { token: onay })
      .then(() => setState({ busy: false, done: 'Aboneliğiniz onaylandı. Turnuva duyuruları ve sonuçlar e-posta kutunuza gelecek.', err: '' }))
      .catch((x) => setState({ busy: false, done: '', err: x.message }))
  }, [router.isReady, onay])
  const leave = () => {
    setState({ busy: true, done: '', err: '' })
    clientPost('/newsletter/unsubscribe', { token: ayril })
      .then(() => setState({ busy: false, done: 'Bülten aboneliğiniz sonlandırıldı. Artık bülten e-postası almayacaksınız.', err: '' }))
      .catch((x) => setState({ busy: false, done: '', err: x.message }))
  }
  return (
    <Layout title="Bülten" noindex>
      <section className="section">
        <div className="wrap narrow">
          <div className="card card-pad center" style={{ display: 'grid', gap: 16, justifyItems: 'center' }}>
            <img src="/brand/logo-192.png" alt="" width={72} height={72} />
            <h1 style={{ fontSize: '1.7rem' }}>Bülten</h1>
            {state.done ? <div className="alert ok">{state.done}</div> : state.err ? <div className="alert">{state.err}</div> : null}
            {!state.done && ayril ? <><p className="muted" style={{ margin: 0 }}>Bülten aboneliğinizi sonlandırmak istiyor musunuz?</p><button type="button" className="btn btn-gold" onClick={leave} disabled={state.busy}>{state.busy ? 'İşleniyor' : 'Abonelikten çık'}</button></> : null}
            {!onay && !ayril ? <p className="muted" style={{ margin: 0 }}>Bültene sitenin alt kısmındaki formdan abone olabilirsiniz.</p> : null}
            {onay && state.busy ? <p className="muted" style={{ margin: 0 }}>Onaylanıyor</p> : null}
            <Link href="/" className="btn btn-ghost">Ana sayfa</Link>
          </div>
        </div>
      </section>
    </Layout>
  )
}
