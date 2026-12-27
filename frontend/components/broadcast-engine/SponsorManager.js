import { useState } from 'react'
import toast from 'react-hot-toast'
import api from '../../lib/api'
import { SponsorPlate } from '../broadcast/Sponsor'
import { btnSm, section, h2, label } from './styles'

// 2026-12-20 — Sponsorlar sekmesi. Yerler anahtar yazarak değil düğmeyle seçilir; logo, ekranda
// görüneceği gibi (aynı SponsorPlate) önizlenir. Bilinmeyen eski yer anahtarları korunur.
const PLACES = [
  [['live-lower-third'], 'Canlı maç', 'Sol altta döner.'],
  [['leaderboard'], 'Puan tablosu', 'Tablonun altında.'],
  [['replay'], 'Tekrar', 'Alt bandın sağında.'],
  [['sidebar-ad'], 'Öne çıkanlar', 'Sol sütunun altında.'],
  [['live-stats'], 'Sıralama ekranları', 'Başlığın yanında.'],
  [['starting', 'sponsored-by'], 'Yayın başlıyor ve teknik ara', 'Yayın başlıyor ekranına özel sponsor eklediyseniz orada o görünür.'],
  [['lower-third'], 'Ayrı sponsor bandı', 'Sponsor bandı linkinde.'],
]
const EMPTY = { id: null, name: '', logoUrl: '', slogan: '', places: ['live-lower-third'] }

export default function SponsorManager({ orgId, sponsors, setSponsors }) {
  const [form, setForm] = useState(EMPTY)
  const [busy, setBusy] = useState('')
  const set = (p) => setForm((f) => ({ ...f, ...p }))
  const has = (keys) => keys.some((k) => form.places.includes(k))
  const toggle = (keys) => set({ places: has(keys) ? form.places.filter((k) => !keys.includes(k)) : [...form.places, ...keys] })
  const url = `/broadcast/organizations/${orgId}/sponsors`

  const upload = async (file) => {
    if (!file) return
    if (!orgId) return toast.error('Organizasyon bulunamadı')
    setBusy('upload')
    try {
      const fd = new FormData()
      fd.append('image', file)
      fd.append('type', 'SPONSOR_BANNER')
      fd.append('label', form.name || 'Sponsor logosu')
      const r = await api.post(`/broadcast/organizations/${orgId}/assets`, fd)
      set({ logoUrl: r.data.asset.url })
    } catch (e) { toast.error(e.response?.data?.message || 'Logo yüklenemedi') }
    setBusy('')
  }

  const save = async () => {
    if (!orgId) return toast.error('Organizasyon bulunamadı')
    if (!form.name.trim()) return toast.error('Sponsor adını yazın')
    setBusy('save')
    try {
      const body = { name: form.name.trim(), logoUrl: form.logoUrl || null, slogan: form.slogan.trim(), placementsJson: form.places }
      if (form.id) {
        const r = await api.patch(`${url}/${form.id}`, body)
        setSponsors((l) => l.map((x) => (x.id === form.id ? { ...x, ...r.data.sponsor } : x)))
      } else {
        // sıra sona eklenir: aynı yerde aynı sıradaki iki sponsoru sunucu reddeder
        const r = await api.post(url, { ...body, rotationOrder: Math.max(-1, ...sponsors.map((x) => x.rotationOrder || 0)) + 1 })
        setSponsors((l) => [...l, r.data.sponsor])
      }
      toast.success(form.id ? 'Sponsor güncellendi' : 'Sponsor eklendi')
      setForm(EMPTY)
    } catch (e) { toast.error(e.response?.data?.message || 'Sponsor kaydedilemedi') }
    setBusy('')
  }

  const toggleActive = async (s) => {
    try {
      await api.patch(`${url}/${s.id}`, { isActive: !s.isActive })
      setSponsors((l) => l.map((x) => (x.id === s.id ? { ...x, isActive: !s.isActive } : x)))
    } catch (e) { toast.error(e.response?.data?.message || 'Değiştirilemedi') }
  }

  const placeNames = (s) => PLACES.filter(([k]) => k.some((x) => (s.placementsJson || []).includes(x))).map(([, n]) => n).join(' · ')

  return (
    <div className="card" style={section} data-sponsor-manager>
      <p style={h2}>{form.id ? 'Sponsoru düzenle' : 'Sponsor ekle'}</p>
      <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap', alignItems: 'flex-start', marginBottom: 24 }}>
        <div style={{ width: 300 }}>
          <span style={label}>Yayında görünüşü</span>
          <div style={{ borderRadius: 6, overflow: 'hidden', border: '1px solid #302F2E' }}><SponsorPlate s={{ name: form.name || 'Sponsor adı', logoUrl: form.logoUrl }} w={298} h={104} /></div>
          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
            <label className="btn-secondary" style={{ ...btnSm, cursor: 'pointer' }}>
              {busy === 'upload' ? 'Yükleniyor…' : form.logoUrl ? 'Görseli değiştir' : 'Logo ya da afiş yükle'}
              <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" style={{ display: 'none' }} disabled={!!busy} onChange={(e) => { upload(e.target.files?.[0]); e.target.value = '' }} />
            </label>
            {form.logoUrl && <button type="button" className="btn-secondary" style={btnSm} onClick={() => set({ logoUrl: '' })}>Kaldır</button>}
          </div>
          <p style={{ fontSize: 12, color: '#8E8EA8', margin: '8px 0 0' }}>Şeffaf PNG logo ya da 3:1 afiş (ör. 1500 × 500) en iyi sonucu verir.</p>
        </div>
        <div style={{ flex: 1, minWidth: 'min(100%, 320px)', display: 'grid', gap: 12 }}>
          <label><span style={label}>Sponsor adı</span><input className="input" data-sp-name maxLength={60} value={form.name} onChange={(e) => set({ name: e.target.value })} /></label>
          <label><span style={label}>Slogan (isteğe bağlı)</span><input className="input" maxLength={70} value={form.slogan} onChange={(e) => set({ slogan: e.target.value })} /></label>
          <div>
            <span style={label}>Nerede görünsün?</span>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {PLACES.map(([keys, name, desc]) => (
                <button key={name} type="button" data-sp-place={keys[0]} aria-pressed={has(keys)} title={desc} onClick={() => toggle(keys)}
                  style={{ ...btnSm, cursor: 'pointer', borderRadius: 6, color: '#fff', border: `1px solid ${has(keys) ? 'var(--brand)' : '#302F2E'}`, background: has(keys) ? 'rgba(212,162,46,0.22)' : 'transparent' }}>{has(keys) ? '✓ ' : ''}{name}</button>
              ))}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn-primary" data-sp-save style={btnSm} disabled={!!busy} onClick={save}>{form.id ? 'Kaydet' : 'Sponsoru ekle'}</button>
            {form.id && <button type="button" className="btn-secondary" style={btnSm} onClick={() => setForm(EMPTY)}>Vazgeç</button>}
          </div>
        </div>
      </div>

      <p style={h2}>Sponsorlarınız ({sponsors.length})</p>
      {!sponsors.length && <p style={{ fontSize: 13, color: '#8E8EA8' }}>Henüz sponsor eklenmedi.</p>}
      <div style={{ display: 'grid', gap: 10 }}>
        {sponsors.map((s) => (
          <div key={s.id} data-sp-row style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap', background: '#0D0D14', padding: 12, borderRadius: 8, opacity: s.isActive ? 1 : 0.55 }}>
            <SponsorPlate s={s} w={150} h={54} style={{ borderRadius: 4 }} />
            <div style={{ flex: 1, minWidth: 180 }}>
              <div style={{ fontSize: 14, fontWeight: 700, color: '#E2E2F0' }}>{s.name}{!s.isActive && ' (kapalı)'}</div>
              <div style={{ fontSize: 12, color: '#8E8EA8', marginTop: 3 }}>{placeNames(s) || 'Hiçbir yer seçilmedi'} · {s.impressionCount ?? 0} gösterim</div>
            </div>
            <button type="button" className="btn-secondary" style={btnSm} onClick={() => setForm({ id: s.id, name: s.name || '', logoUrl: s.logoUrl || '', slogan: s.slogan || '', places: s.placementsJson || [] })}>Düzenle</button>
            <button type="button" className="btn-secondary" style={btnSm} onClick={() => toggleActive(s)}>{s.isActive ? 'Yayından kaldır' : 'Yayına al'}</button>
          </div>
        ))}
      </div>
    </div>
  )
}
