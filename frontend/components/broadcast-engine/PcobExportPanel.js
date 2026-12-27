import { useEffect, useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import { btnSm, label, section, h2, resolveImg } from './styles'
import { keepText } from '../../lib/autoTranslateDom'
import { DEFAULT_COLORS, LOGO_SIZES, pad3, cleanTeamName, buildIni, renderLogo, buildZip, README_TXT } from '../../lib/pcobExport'

// 2026-12-15 (kullanıcı: "ekle") — yayın motorundaki takımlardan PCOB için
// logo paketi + TeamLogoAndColor.ini. Sunucuya hiçbir şey yazmaz; renk/klasör
// tercihleri yalnız bu tarayıcıda (localStorage) saklanır.
const prefKey = (tid) => `wos-pcob-prefs-${tid}`

export default function PcobExportPanel({ tournamentId, matchState }) {
  const teams = useMemo(() => [...(matchState?.teams || [])].sort((a, b) => (a.slotNo || 999) - (b.slotNo || 999)), [matchState?.teams])
  const [prefs, setPrefs] = useState({ logoDir: 'C:/LOGO', asciiOnly: true, colors: {} })
  const [busy, setBusy] = useState(false)
  const [problems, setProblems] = useState({}) // teamId → logo hatası

  useEffect(() => {
    try { const s = JSON.parse(localStorage.getItem(prefKey(tournamentId)) || 'null'); if (s) setPrefs((p) => ({ ...p, ...s })) } catch { /* bozuk kayıt */ }
  }, [tournamentId])
  const save = (next) => { setPrefs(next); try { localStorage.setItem(prefKey(tournamentId), JSON.stringify(next)) } catch { /* yer yok */ } }

  const colorOf = (t) => prefs.colors[t.teamId] || { color: (/^#[0-9a-f]{6}$/i.test(t.color || '') ? t.color.toUpperCase() : null) || DEFAULT_COLORS[((t.slotNo || 1) - 1) % DEFAULT_COLORS.length], use: true }
  const setColor = (t, patch) => save({ ...prefs, colors: { ...prefs.colors, [t.teamId]: { ...colorOf(t), ...patch } } })

  // Kontroller: slot yok / aynı slot / logo yok.
  const slotCounts = teams.reduce((m, t) => ({ ...m, [t.slotNo]: (m[t.slotNo] || 0) + 1 }), {})
  const issueOf = (t) => {
    if (!t.slotNo) return 'Slot numarası yok — pakete girmez'
    if (slotCounts[t.slotNo] > 1) return 'Aynı slotta başka takım var'
    if (!t.logo) return 'Logo yüklenmemiş — oyunda logosuz görünür'
    if (problems[t.teamId]) return `Logo alınamadı (${problems[t.teamId]})`
    return null
  }
  const usable = teams.filter((t) => t.slotNo && slotCounts[t.slotNo] === 1)
  const blocking = teams.some((t) => t.slotNo && slotCounts[t.slotNo] > 1)

  const download = async () => {
    if (!usable.length) return toast.error('Slot numarası olan takım yok')
    if (blocking) return toast.error('Aynı slotu kullanan takımlar var — önce düzeltin')
    setBusy(true)
    const files = []
    const failed = {}
    for (const t of usable) {
      if (!t.logo) continue
      try {
        for (const size of LOGO_SIZES) {
          const data = await renderLogo(resolveImg(t.logo), size)
          files.push({ name: `LOGO/${pad3(t.slotNo)}${size === 256 ? '' : `_${size}`}.png`, data })
        }
      } catch (e) { failed[t.teamId] = e.message || 'hata' }
    }
    setProblems(failed)
    const rows = usable.map((t) => ({ slotNo: t.slotNo, teamName: t.teamName, color: colorOf(t).color, useColor: colorOf(t).use }))
    const matchLabel = `Mac ${matchState?.matchNo || ''}`.trim()
    files.unshift(
      { name: 'TeamLogoAndColor.ini', data: buildIni(rows, prefs) },
      { name: 'OKUBENI.txt', data: README_TXT(prefs.logoDir, matchLabel) },
    )
    const url = URL.createObjectURL(buildZip(files))
    const a = document.createElement('a')
    a.href = url
    a.download = `pcob-logo-paketi-mac${matchState?.matchNo || ''}.zip`
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 5000)
    setBusy(false)
    const nFail = Object.keys(failed).length
    if (nFail) toast.error(`Paket indirildi ama ${nFail} takımın logosu alınamadı — listede kırmızı`)
    else toast.success(`Paket indirildi: ${usable.length} takım`)
  }

  return (
    <div className="card" style={section}>
      <p style={h2}>PCOB logo paketi</p>
      <p style={{ fontSize: 12, color: '#9999BB', lineHeight: 1.6, marginBottom: 12 }}>
        PCOB (PUBG MOBILE gözlemci programı) oyun içinde takım logolarını ve renklerini gösterebilir. Bu düğme bu maçtaki
        takımlardan hazır paketi indirir: her takımın logosu 3 boyutta (256 / 128 / 64 px, şeffaf, ortalanmış) ve
        <b> TeamLogoAndColor.ini</b> ayar dosyası. Takım numarası = buradaki slot numarası. Pakette kurulum notu (OKUBENI.txt) da var.
      </p>
      <p style={{ fontSize: 11, color: '#F6C400', marginBottom: 14 }}>
        Dosya biçimi resmî PCOB belgesinden değil, bir topluluk aracından alındı. PCOB erişimi gelince resmî kılavuzla karşılaştırın.
      </p>

      <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'flex-end', marginBottom: 14 }}>
        <div>
          <label style={label}>Logo klasörü (gözlemci bilgisayarında)</label>
          <input className="input" style={{ width: 220 }} value={prefs.logoDir} onChange={(e) => save({ ...prefs, logoDir: e.target.value })} />
        </div>
        <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 12, color: '#C8C8DC' }}>
          <input type="checkbox" checked={prefs.asciiOnly} onChange={(e) => save({ ...prefs, asciiOnly: e.target.checked })} />
          Türkçe harfleri sadeleştir (ş→s, ğ→g…) — oyunda bozuk görünmesin diye
        </label>
      </div>

      {teams.length === 0 ? (
        <p style={{ fontSize: 12, color: '#8A8A94' }}>Bu maçta takım yok. Önce &quot;Maç ve Takımlar&quot; bölümünden takım ekleyin.</p>
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
            <thead>
              <tr style={{ color: '#8A8A94', textAlign: 'left' }}>
                <th style={{ padding: 6 }}>Slot</th><th style={{ padding: 6 }}>Logo</th><th style={{ padding: 6 }}>Oyunda görünecek ad</th>
                <th style={{ padding: 6 }}>Takım rengi</th><th style={{ padding: 6 }}>Durum</th>
              </tr>
            </thead>
            <tbody>
              {teams.map((t) => {
                const c = colorOf(t)
                const issue = issueOf(t)
                return (
                  <tr key={t.id} style={{ borderTop: '1px solid #242322' }}>
                    <td style={{ padding: 6, color: '#E2E2F0', fontWeight: 700 }}>{t.slotNo ? pad3(t.slotNo) : '—'}</td>
                    <td style={{ padding: 6 }}>
                      {t.logo
                        // eslint-disable-next-line @next/next/no-img-element
                        ? <img src={resolveImg(t.logo)} alt="" style={{ width: 32, height: 32, objectFit: 'contain' }} />
                        : <span style={{ color: '#8A8A94' }}>yok</span>}
                    </td>
                    <td style={{ padding: 6, color: '#E2E2F0' }}>{keepText(cleanTeamName(t.teamName, prefs.asciiOnly))}</td>
                    <td style={{ padding: 6 }}>
                      <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
                        <input type="color" aria-label="Takım rengi" value={c.color} disabled={!c.use} onChange={(e) => setColor(t, { color: e.target.value })} style={{ width: 34, height: 24, border: 0, background: 'none' }} />
                        <label style={{ fontSize: 11, color: '#9999BB', display: 'flex', gap: 4, alignItems: 'center' }}>
                          <input type="checkbox" checked={c.use} onChange={(e) => setColor(t, { use: e.target.checked })} />
                          {c.use ? 'kullan' : 'oyunun rengi'}
                        </label>
                      </span>
                    </td>
                    <td style={{ padding: 6, color: issue ? '#FF3B6B' : '#00C776' }}>{issue || 'Hazır'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginTop: 14, flexWrap: 'wrap' }}>
        <button className="btn-primary" style={btnSm} disabled={busy || !usable.length || blocking} onClick={download}>
          {busy ? 'Hazırlanıyor…' : 'PCOB paketini indir (.zip)'}
        </button>
        <span style={{ fontSize: 11, color: '#8A8A94' }}>{usable.length} takım pakete girecek. Sunucuya hiçbir şey kaydedilmez.</span>
      </div>
    </div>
  )
}
