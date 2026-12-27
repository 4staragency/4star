import Head from 'next/head'
import { Toaster } from 'react-hot-toast'
import '../styles/globals.css'
import '../styles/broadcast/overlay-theme.css'
import { brandName, BRAND } from '../lib/brand'

// OBS ekranları (/broadcast/*, /embed/*) şeffaf tuval: bildirim kutusu vb. çizilmez.
const isOverlay = (p) => p.startsWith('/broadcast/') || p.startsWith('/embed/')

export default function App({ Component, pageProps, router }) {
  const overlay = isOverlay(router.pathname)
  return (
    <>
      <Head>
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <meta name="theme-color" content="#070708" />
        {BRAND.logo && <link rel="icon" type="image/png" href="/brand/logo-64.png" />}
        <title>{brandName()}</title>
      </Head>
      {/* Panel zemini (çatlak dokusu): OBS ekranlarında hiç çizilmez, tuval şeffaf kalır */}
      {!overlay && <div className="wos-backdrop" aria-hidden="true" />}
      <Component {...pageProps} />
      {!overlay && (
        <Toaster
          position="top-right"
          toastOptions={{
            style: { background: '#111114', color: '#ECECEF', border: '1px solid #2E2E36', borderLeft: '3px solid var(--brand)', borderRadius: 3 },
            success: { iconTheme: { primary: '#4ADE80', secondary: '#070708' } },
            error: { iconTheme: { primary: '#F87171', secondary: '#070708' } },
          }}
        />
      )}
    </>
  )
}
