import Head from 'next/head'
import { brandName } from '../lib/brand'

// Herkese açık sayfaların (canlı sonuç, yayın daveti) başlık bilgisi.
export default function SEOMeta({ title, description, noIndex = false }) {
  const full = title ? `${title} — ${brandName()}` : brandName()
  return (
    <Head>
      <title>{full}</title>
      {description && <meta name="description" content={description} />}
      <meta property="og:title" content={full} />
      {description && <meta property="og:description" content={description} />}
      <meta property="og:site_name" content={brandName()} />
      {noIndex && <meta name="robots" content="noindex, nofollow" />}
    </Head>
  )
}
