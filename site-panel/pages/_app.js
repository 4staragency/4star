import Head from 'next/head'
import { Toaster } from 'react-hot-toast'
import ReauthGate from '../components/ReauthGate'
import '../styles/globals.css'

export default function App({ Component, pageProps }) {
  return (
    <>
      <Head>
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <meta name="theme-color" content="#070708" />
        <meta name="robots" content="noindex, nofollow" />
        <link rel="icon" type="image/png" href="/brand/logo-64.png" />
        <title>4STAR Site Paneli</title>
      </Head>
      <div className="wos-backdrop" aria-hidden="true" />
      <Component {...pageProps} />
      <ReauthGate />
      <Toaster
        position="top-right"
        toastOptions={{
          style: { background: '#111114', color: '#ECECEF', border: '1px solid #2E2E36', borderLeft: '3px solid var(--brand)', borderRadius: 3 },
          success: { iconTheme: { primary: '#4ADE80', secondary: '#070708' } },
          error: { iconTheme: { primary: '#F87171', secondary: '#070708' } },
        }}
      />
    </>
  )
}
