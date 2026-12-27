import { useState, useEffect, useCallback, useRef } from 'react'
import Link from 'next/link'
import api from '../../lib/api'
import toast from 'react-hot-toast'
import { btnSm, label, resolveImg } from './styles'
import { uploadSlotImage } from './SlotBoardPanel'
import { keepText } from '../../lib/autoTranslateDom'

// 2026-12-20 — "Sadece yayın" turnuvaları: yalnız yayın motorunu kullanmak için ad + logo ile açılır.
// Sitede, uygulamada, aramada ve bildirimlerde görünmez; kaydı ve odası yoktur.
const errMsg = (e) => e.response?.data?.message || 'İşlem yapılamadı'

export default function HiddenTournaments({ basePath, organizationId = null }) {
  const [list, setList] = useState(null)
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [file, setFile] = useState(null)
  const [preview, setPreview] = useState(null)
  const [busy, setBusy] = useState(false)
  const fileRef = useRef(null)

  const load = useCallback(() => {
    api.get('/broadcast/hidden-tournaments', { params: { organizationId: organizationId || undefined } })
      .then((r) => setList(r.data.tournaments || []))
      .catch((e) => { setList([]); if (e.response?.status !== 403) toast.error(errMsg(e)) })
  }, [organizationId])
  useEffect(() => { load() }, [load])

  useEffect(() => {
    if (!file) { setPreview(null); return undefined }
    const u = URL.createObjectURL(file)
    setPreview(u)
    return () => URL.revokeObjectURL(u)
  }, [file])

  const create = async (e) => {
    e.preventDefault()
    if (name.trim().length < 3) return toast.error('Turnuva adı en az 3 harf olmalı')
    setBusy(true)
    try {
      const t = (await api.post('/broadcast/hidden-tournaments', { name: name.trim(), organizationId })).data.tournament
      if (file) {
        try {
          const logoUrl = await uploadSlotImage(t.id, file, 'TOURNAMENT_LOGO')
          await api.patch(`/broadcast/hidden-tournaments/${t.id}`, { logoUrl })
        } catch (err) { toast.error(`Turnuva açıldı ama logo yüklenemedi: ${errMsg(err)}`) }
      }
      toast.success('Turnuva açıldı. Yalnız yayın motorunda görünür.')
      setName(''); setFile(null); setOpen(false)
      load()
    } catch (err) { toast.error(errMsg(err)) }
    setBusy(false)
  }
  const changeLogo = async (t, f) => {
    if (!f) return
    try {
      await api.patch(`/broadcast/hidden-tournaments/${t.id}`, { logoUrl: await uploadSlotImage(t.id, f, 'TOURNAMENT_LOGO') })
      toast.success('Logo değişti'); load()
    } catch (err) { toast.error(errMsg(err)) }
  }
  const remove = async (t) => {
    const confirmName = window.prompt(`"${t.name}" ve içindeki ${t._count.broadcastMatches} maç kalıcı olarak silinir. Silmek için turnuva adını yazın:`)
    if (!confirmName) return
    try { await api.delete(`/broadcast/hidden-tournaments/${t.id}`, { data: { confirmName } }); toast.success('Turnuva silindi'); load() } catch (err) { toast.error(errMsg(err)) }
  }

  return (
    <section data-testid="hidden-tournaments" style={{ marginBottom: 28 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 10 }}>
        <div style={{ flex: 1, minWidth: 220 }}>
          <h3 style={{ fontSize: 16, fontWeight: 700, color: '#F5F5F7' }}>Sadece yayın turnuvaları</h3>
          <p style={{ fontSize: 13, color: '#AEAEB2', marginTop: 2 }}>Yalnız yayın motorunda görünür. Sitede ve uygulamada hiç çıkmaz, kayıt almaz.</p>
        </div>
        {!open && <button className="btn-primary" style={btnSm} onClick={() => setOpen(true)}>Yeni yayın turnuvası</button>}
      </div>

      {open && (
        <form onSubmit={create} className="card" style={{ padding: 18, marginBottom: 12, display: 'grid', gap: 14 }}>
          <div>
            <label style={label} htmlFor="hidden-name">Turnuva adı</label>
            <input id="hidden-name" className="input" autoFocus maxLength={100} value={name} onChange={(e) => setName(e.target.value)} style={{ width: '100%' }} />
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            {preview && <img src={preview} alt="" style={{ width: 56, height: 56, objectFit: 'contain' }} />}
            <button type="button" className="btn-secondary" style={btnSm} onClick={() => fileRef.current?.click()}>{file ? 'Logoyu değiştir' : 'Logo seç (isteğe bağlı)'}</button>
            <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" style={{ display: 'none' }} onChange={(e) => { setFile(e.target.files?.[0] || null); e.target.value = '' }} />
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="submit" className="btn-primary" style={btnSm} disabled={busy}>{busy ? 'Açılıyor…' : 'Turnuvayı aç'}</button>
            <button type="button" className="btn-secondary" style={btnSm} onClick={() => setOpen(false)}>Vazgeç</button>
          </div>
        </form>
      )}

      <div style={{ display: 'grid', gap: 10 }}>
        {(list || []).map((t) => (
          <div key={t.id} data-hidden-id={t.id} className="card" style={{ padding: 14, display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <label title="Logoyu değiştir" style={{ width: 44, height: 44, borderRadius: 10, background: '#22222A', display: 'grid', placeItems: 'center', cursor: 'pointer', overflow: 'hidden', flexShrink: 0, fontSize: 11, color: '#AEAEB2' }}>
              {t.banner ? <img src={resolveImg(t.banner)} alt="" style={{ width: '100%', height: '100%', objectFit: 'contain' }} /> : 'Logo'}
              <input type="file" accept="image/png,image/jpeg,image/webp" style={{ display: 'none' }} onChange={(e) => { changeLogo(t, e.target.files?.[0]); e.target.value = '' }} />
            </label>
            <div style={{ flex: 1, minWidth: 140 }}>
              <p style={{ fontSize: 15, fontWeight: 700, color: '#F5F5F7' }}>{keepText(t.name)}</p>
              <p style={{ fontSize: 12, color: '#8E8E93', marginTop: 2 }}>{t._count.broadcastMatches} maç{!organizationId && t.organization ? ` · ${t.organization.name}` : ''}</p>
            </div>
            <button className="btn-secondary" style={{ ...btnSm, color: '#FF6B8B' }} onClick={() => remove(t)}>Sil</button>
            <Link href={`${basePath}/${t.id}`} className="btn-primary" style={{ ...btnSm, textDecoration: 'none' }}>Paneli aç</Link>
          </div>
        ))}
      </div>
    </section>
  )
}
