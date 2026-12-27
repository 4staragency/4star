import { Html, Head, Main, NextScript } from 'next/document'

// Marka renkleri yayın paneliyle aynı (altın + lacivert)
export default function Document() {
  return (
    <Html lang="tr">
      <Head>
        <style>{':root{--brand:#D4A22E;--brand-dark:#8A6414;--brand-light:#F2CD55;--brand-2:#1745B8;--brand-2-dark:#00287A;--brand-ink:#0B0B0E;--wos-brand:#1745B8;--wos-brand-dark:#00287A;--wos-brand-light:#F2CD55;--wos-gold:#D4A22E;--wos-gold-light:#F2CD55}'}</style>
      </Head>
      <body>
        <Main />
        <NextScript />
      </body>
    </Html>
  )
}
