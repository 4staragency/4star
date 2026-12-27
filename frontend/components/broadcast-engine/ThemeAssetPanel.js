import { BRAND } from '../../lib/brand'
import { useState, useEffect, useCallback } from 'react'
import api from '../../lib/api'
import toast from 'react-hot-toast'
import { btnSm, label, section, h2, resolveImg } from './styles'

// Faz 6 (Tema versiyonlama, yayın motoru şartnamesi madde 17) — versiyon geçmişi bu
// bileşenin kendi state'inde tutulur (self-contained, PubgDataCenterPanel ile
// aynı desen), saveTheme her çağrıldığında yeni bir versiyon oluştuğu için
// listeyi de yeniden çeker.
export default function ThemeAssetPanel({ tournamentId, theme, themeForm, setThemeForm, saveTheme, uploadThemeAsset, assetUploading, assets }) {
  const [versions, setVersions] = useState([])
  const [showVersions, setShowVersions] = useState(false)

  const fetchVersions = useCallback(async () => {
    if (!tournamentId) return
    try {
      const r = await api.get(`/broadcast/tournaments/${tournamentId}/theme/versions`)
      setVersions(r.data.versions || [])
    } catch (e) {}
  }, [tournamentId])

  useEffect(() => { if (showVersions) fetchVersions() }, [showVersions, fetchVersions, theme])

  const restoreVersion = async (versionId) => {
    if (!window.confirm('Bu sürüme dönülsün mü? Mevcut tema ayarları değiştirilecek (bu da yeni bir sürüm olarak kaydedilir, istenirse geri alınabilir).')) return
    try {
      await api.post(`/broadcast/tournaments/${tournamentId}/theme/versions/${versionId}/restore`)
      toast.success('Önceki sürüme dönüldü — overlay sayfasını yenileyin')
      fetchVersions()
    } catch (e) { toast.error(e.response?.data?.message || 'Hata') }
  }

  return (
    <div className="card" style={section}>
      <p style={h2}>Tema &amp; Marka Varlıkları</p>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
        <div>
          <p style={label}>Ana renk</p>
          <input className="input" type="color" style={{ width: 50, height: 32, padding: 2 }} value={themeForm.primaryColor || BRAND.color} onChange={e => setThemeForm(f => ({ ...f, primaryColor: e.target.value }))} />
        </div>
        <div>
          <p style={label}>Koyu ton</p>
          <input className="input" type="color" style={{ width: 50, height: 32, padding: 2 }} value={themeForm.primaryDark || BRAND.colorDark} onChange={e => setThemeForm(f => ({ ...f, primaryDark: e.target.value }))} />
        </div>
        <div>
          <p style={label}>Arka plan</p>
          <input className="input" type="color" style={{ width: 50, height: 32, padding: 2 }} value={themeForm.backgroundColor || '#060606'} onChange={e => setThemeForm(f => ({ ...f, backgroundColor: e.target.value }))} />
        </div>
        <div>
          <p style={label}>Vurgu rengi</p>
          <input className="input" type="color" style={{ width: 50, height: 32, padding: 2 }} value={themeForm.accentColor || '#F6C400'} onChange={e => setThemeForm(f => ({ ...f, accentColor: e.target.value }))} />
        </div>
        <div>
          <p style={label}>Font ailesi (opsiyonel)</p>
          <input className="input" placeholder="ör. 'Rajdhani', sans-serif" style={{ width: 200 }} value={themeForm.fontFamily} onChange={e => setThemeForm(f => ({ ...f, fontFamily: e.target.value }))} />
        </div>
        <button className="btn-primary" style={{ ...btnSm, alignSelf: 'flex-end' }} onClick={saveTheme}>Temayı Kaydet</button>
      </div>
      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'flex-start' }}>
        <div>
          <p style={label}>Turnuva logosu {theme?.logoUrl && '(yüklü)'}</p>
          {theme?.logoUrl && <img src={resolveImg(theme.logoUrl)} alt="" style={{ height: 40, marginBottom: 6, borderRadius: 4, border: '1px solid #302F2E' }} onError={e => { e.target.style.display = 'none' }} />}
          <label className="btn-secondary" style={{ ...btnSm, cursor: 'pointer', display: 'block', width: 'fit-content', opacity: assetUploading ? 0.6 : 1 }}>
            {assetUploading ? 'Yükleniyor...' : '📁 Logo Yükle'}
            <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" style={{ display: 'none' }} disabled={assetUploading} onChange={e => uploadThemeAsset(e.target.files?.[0], 'LOGO')} />
          </label>
        </div>
        <div>
          <p style={label}>Arka plan görseli {theme?.backgroundUrl && '(yüklü)'}</p>
          {theme?.backgroundUrl && <img src={resolveImg(theme.backgroundUrl)} alt="" style={{ height: 40, marginBottom: 6, borderRadius: 4, border: '1px solid #302F2E' }} onError={e => { e.target.style.display = 'none' }} />}
          <label className="btn-secondary" style={{ ...btnSm, cursor: 'pointer', display: 'block', width: 'fit-content', opacity: assetUploading ? 0.6 : 1 }}>
            {assetUploading ? 'Yükleniyor...' : '📁 Arka Plan Yükle'}
            <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" style={{ display: 'none' }} disabled={assetUploading} onChange={e => uploadThemeAsset(e.target.files?.[0], 'BACKGROUND')} />
          </label>
        </div>
      </div>
      {assets.length > 0 && (
        <p style={{ fontSize: 11, color: '#666', marginTop: 12 }}>{assets.length} asset organizasyon kütüphanesinde kayıtlı.</p>
      )}

      {tournamentId && (
        <div style={{ marginTop: 14 }}>
          <button className="btn-secondary" style={btnSm} onClick={() => setShowVersions(v => !v)}>
            {showVersions ? 'Sürüm Geçmişini Kapat' : '🕘 Sürüm Geçmişi'}
          </button>
          {showVersions && (
            <div style={{ display: 'grid', gap: 4, marginTop: 8 }}>
              {versions.length === 0 && <span style={{ fontSize: 12, color: '#8A8A94' }}>Henüz sürüm yok</span>}
              {versions.map((v, i) => (
                <div key={v.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12, color: '#9999BB', background: '#0D0D14', padding: '6px 10px', borderRadius: 6 }}>
                  <span>
                    v{v.version} {i === 0 ? '(yayındaki)' : ''} · {new Date(v.createdAt).toLocaleString('tr-TR')}
                    <span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: '50%', background: v.primaryColor, marginLeft: 8, verticalAlign: 'middle' }} />
                  </span>
                  {i !== 0 && <button className="btn-secondary" style={{ ...btnSm, padding: '2px 8px' }} onClick={() => restoreVersion(v.id)}>Bu Sürüme Dön</button>}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
