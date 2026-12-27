import { btnSm, label, section, h2 } from './styles'
import { LINK_GROUPS } from './sceneMeta'

// 2026-12-15 (f1/o3) — Türkçe sahne adları sceneMeta'dan; link listesinde amaç,
// son kullanım, cihaz sayısı/sınırı, engellenen deneme; kullanılmayanları toplu iptal.
const PURPOSE = (p) => (!p ? 'Elle üretilmiş' : p === 'obs' ? 'OBS yayın linki' : p.startsWith('preview') ? 'Panel önizleme' : p)
const dt = (d) => (d ? new Date(d).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' }) : '—')

export default function OverlayTokenPanel({
  tokenLabel, setTokenLabel, tokenAllowedIp, setTokenAllowedIp,
  tokenExpiresInHours, setTokenExpiresInHours, generateToken,
  lastGeneratedToken, copyOverlayUrl, overlayTokens, revokeToken, revokeAllTokens,
  revokeUnusedTokens, resetTokenDevices,
}) {
  const now = Date.now()
  const active = overlayTokens.filter((t) => !t.revokedAt && !(t.expiresAt && new Date(t.expiresAt).getTime() < now))
  const closed = overlayTokens.length - active.length
  return (
    <div className="card" style={section}>
      <p style={h2}>OBS linkleri</p>
      <p style={{ fontSize: 12, color: '#9999BB', marginTop: -6, marginBottom: 12, lineHeight: 1.5 }}>
        Günlük kullanım için Yayın masası → Önizleme kartındaki &quot;Linki kopyala&quot; yeterli: aynı link tekrar verilir. Burası ayrı bir link (ör. başka bilgisayar, IP kısıtlı) üretmek ve linkleri yönetmek için.
      </p>
      <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
        <input className="input" placeholder="Link adı (ör. OBS-2)" style={{ width: 190 }} value={tokenLabel} onChange={e => setTokenLabel(e.target.value)} />
        <input className="input" placeholder="İzinli IP (isteğe bağlı)" style={{ width: 170 }} value={tokenAllowedIp} onChange={e => setTokenAllowedIp(e.target.value)} title="Doldurulursa link yalnız bu IP adresinden çalışır" />
        <input className="input" type="number" placeholder="Kaç saat geçerli (boş = süresiz)" style={{ width: 220 }} value={tokenExpiresInHours} onChange={e => setTokenExpiresInHours(e.target.value)} />
        <button className="btn-primary" style={btnSm} onClick={generateToken}>Yeni link üret</button>
      </div>
      {lastGeneratedToken && (
        <>
          <p style={{ fontSize: 12, color: '#00C776', marginBottom: 10 }}>
            Link üretildi ({lastGeneratedToken.label || 'adsız'}). Aşağıdaki düğmeler bu linki kopyalar. Sayfa yenilenirse bu link bir daha gösterilmez.
          </p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(220px,1fr))', gap: 8, marginBottom: 10 }}>
            {LINK_GROUPS.main.map(([k, s]) => (
              <button key={k} className="btn-secondary" style={{ ...btnSm, textAlign: 'left' }} onClick={() => copyOverlayUrl(k)}>Kopyala: {s.label}</button>
            ))}
          </div>
          <p style={{ ...label, marginBottom: 6 }}>İsteğe bağlı</p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(220px,1fr))', gap: 8, marginBottom: 10 }}>
            {LINK_GROUPS.optional.map(([k, s]) => (
              <button key={k} className="btn-secondary" style={{ ...btnSm, textAlign: 'left' }} onClick={() => copyOverlayUrl(k)}>Kopyala: {s.label}</button>
            ))}
          </div>
          <details style={{ marginBottom: 16 }}>
            <summary style={{ fontSize: 12, color: '#8E8EA8', cursor: 'pointer' }}>Eski tek başına linkler (bunlar artık Canlı maç ekranının içinde aç/kapa katman)</summary>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(220px,1fr))', gap: 8, marginTop: 8 }}>
              {LINK_GROUPS.legacy.map(([k, s]) => (
                <button key={k} className="btn-secondary" style={{ ...btnSm, textAlign: 'left' }} onClick={() => copyOverlayUrl(k)}>Kopyala: {s.label}</button>
              ))}
            </div>
          </details>
        </>
      )}

      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 8 }}>
        <p style={{ ...label, margin: 0, flex: 1 }}>Çalışan linkler: {active.length}{closed ? ` · kapalı: ${closed}` : ''}</p>
        <button className="btn-secondary" style={btnSm} onClick={revokeUnusedTokens} title="Hiç kullanılmamış (1 günden eski) ya da 14 gündür kullanılmayan linkler">Kullanılmayanları iptal et</button>
        {active.length > 0 && <button className="btn-secondary" style={{ ...btnSm, color: '#FF3B6B' }} onClick={revokeAllTokens}>Hepsini iptal et</button>}
      </div>
      <div style={{ display: 'grid', gap: 6 }}>
        {active.map(t => (
          <div key={t.id} style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', fontSize: 12, color: '#C9C9DA', background: '#0D0D14', border: '1px solid #2C2B2A', borderRadius: 8, padding: '8px 10px' }}>
            <span style={{ flex: '1 1 260px', minWidth: 0 }}>
              <b>{t.label || 'Adsız'}</b> · {PURPOSE(t.purpose)}
              {!t.expiresAt && <span style={{ color: '#F6C400' }}> · süresiz</span>}
              <br />
              <span style={{ color: '#8E8EA8' }}>
                Bitiş: {t.expiresAt ? dt(t.expiresAt) : 'yok'} · Son kullanım: {dt(t.lastUsedAt)}
                {t.allowedIp ? ` · Yalnız IP ${t.allowedIp}` : ''}
                {' · '}Cihaz: {t.devices?.length || 0}{t.maxDevices ? ` / ${t.maxDevices}` : ' (sınırsız)'}
                {t.blockedCount ? <span style={{ color: '#FF6B8B' }}> · {t.blockedCount} engellenen deneme</span> : null}
              </span>
            </span>
            {t.maxDevices ? <button className="btn-secondary" style={{ ...btnSm, padding: '4px 10px' }} onClick={() => resetTokenDevices(t.id)} title="OBS bilgisayarı değiştiyse">Cihazları sıfırla</button> : null}
            <button className="btn-secondary" style={{ ...btnSm, padding: '4px 10px', color: '#FF6B8B' }} onClick={() => revokeToken(t.id)}>İptal et</button>
          </div>
        ))}
        {active.length === 0 && <p style={{ fontSize: 12, color: '#8E8EA8' }}>Çalışan link yok.</p>}
      </div>
    </div>
  )
}
