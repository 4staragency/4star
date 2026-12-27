import { useCallback, useEffect, useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import api from '../../lib/api'
import { btnSm, label, section, h2, resolveImg } from './styles'
import { STATUS_LABELS } from './sceneMeta'

// 2026-12-16 (kullanıcı: "her zaman 6 maç yapıyoruz; alttaki program yalnız o günün 6 maçı olsun,
// haritayı seçelim, harita fotoğrafları yanında olsun, maçların yerlerini ayarlardan değiştirelim,
// Miramar'ın kendi fotoğrafını ekleyeceğiz").
// Sunucu: GET/PUT /broadcast/matches/:id/day-program, POST .../day-program/fill,
//         harita fotoğrafları PATCH /broadcast/tournaments/:tid/broadcast-options { mapImages }.
// Yer değiştirme = haritalar yer değiştirir; maç numarası, saat, takımlar ve puan maçta kalır.
const BASE_MAPS = ['Erangel', 'Miramar', 'Sanhok', 'Vikendi', 'Livik', 'Karakin', 'Nusa', 'Rondo']

// büyük/küçük ve I/İ/ı farkı yok sayılır (sunucudaki normMap ile aynı)
const normMap = (s) => String(s || '').trim().replace(/[İIı]/g, 'i').toLowerCase()
const toLocalInput = (d) => {
  if (!d) return ''
  const x = new Date(d)
  const pad = (n) => String(n).padStart(2, '0')
  return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}T${pad(x.getHours())}:${pad(x.getMinutes())}`
}
const imgOf = (mapImages, name) => {
  if (!name) return null
  const k = Object.keys(mapImages || {}).find((x) => normMap(x) === normMap(name))
  return k ? mapImages[k] : null
}

function Thumb({ url, name, w = 96, h = 54 }) {
  return url
    ? <img src={resolveImg(url)} alt={name || ''} style={{ width: w, height: h, objectFit: 'cover', borderRadius: 4, border: '1px solid #2C2B2A', flexShrink: 0 }} />
    : <div style={{ width: w, height: h, borderRadius: 4, border: '1px dashed #3A3938', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#55556A', fontSize: 10, textAlign: 'center', flexShrink: 0 }}>{name ? 'Fotoğraf yok' : 'Harita yok'}</div>
}

export default function DayProgramPanel({ tournamentId, matchId, reloadMatch }) {
  const [prog, setProg] = useState(null)
  const [rows, setRows] = useState([]) // [{id, matchNo, status, mapName, scheduledAt}]
  const [busy, setBusy] = useState(false)
  const [uploading, setUploading] = useState(null)
  const [newMap, setNewMap] = useState('')

  const apply = (p) => {
    setProg(p)
    setRows(p.matches.map((m) => ({ id: m.id, matchNo: m.matchNo, status: m.status, mapName: m.mapName || '', scheduledAt: toLocalInput(m.scheduledAt) })))
  }
  const load = useCallback(async () => {
    if (!matchId) return
    try {
      const r = await api.get(`/broadcast/matches/${matchId}/day-program`)
      apply(r.data.program)
    } catch (e) { toast.error(e.response?.data?.message || 'Program yüklenemedi') }
  }, [matchId])
  useEffect(() => { load() }, [load])

  const mapImages = prog?.mapImages || {}
  const mapNames = useMemo(() => {
    const seen = new Set()
    const out = []
    for (const n of [...BASE_MAPS, ...Object.keys(mapImages), ...rows.map((r) => r.mapName)]) {
      const k = (n || '').trim()
      if (!k || seen.has(normMap(k))) continue
      seen.add(normMap(k))
      out.push(k)
    }
    return out
  }, [mapImages, rows])

  if (!matchId) return <div className="card" style={section}><p style={{ color: '#8E8EA8', fontSize: 13 }}>Önce üstten bir maç seçin.</p></div>
  if (!prog) return <div className="card" style={section}><p style={{ color: '#8E8EA8', fontSize: 13 }}>Yükleniyor…</p></div>

  const movable = () => true // kilit yok (kullanıcı: "harita kilitli olmasın")
  const original = new Map(prog.matches.map((m) => [m.id, m]))
  const dirty = rows.some((r) => {
    const o = original.get(r.id)
    return (o.mapName || '') !== r.mapName || toLocalInput(o.scheduledAt) !== r.scheduledAt
  })
  const swap = (i, j) => setRows((list) => {
    const n = list.map((x) => ({ ...x }))
    const a = n[i].mapName
    n[i].mapName = n[j].mapName
    n[j].mapName = a
    return n
  })
  const setRow = (i, patch) => setRows((list) => list.map((x, k) => (k === i ? { ...x, ...patch } : x)))

  const save = async () => {
    setBusy(true)
    try {
      const r = await api.put(`/broadcast/matches/${matchId}/day-program`, {
        matches: rows.map((x) => ({ id: x.id, mapName: x.mapName || null, scheduledAt: x.scheduledAt ? new Date(x.scheduledAt).toISOString() : null })),
      })
      apply(r.data.program)
      toast.success(r.data.changed ? 'Günün programı kaydedildi — ekranlar yenilendi' : 'Değişiklik yok')
      reloadMatch?.()
    } catch (e) { toast.error(e.response?.data?.message || 'Kaydedilemedi') }
    setBusy(false)
  }
  const fill = async () => {
    setBusy(true)
    try {
      const r = await api.post(`/broadcast/matches/${matchId}/day-program/fill`)
      apply(r.data.program)
      toast.success(r.data.created.length ? `${r.data.created.length} maç oluşturuldu` : 'Gün zaten tamam')
      reloadMatch?.()
    } catch (e) { toast.error(e.response?.data?.message || 'Oluşturulamadı') }
    setBusy(false)
  }
  const saveImages = async (patch, okMsg) => {
    setBusy(true)
    try {
      await api.patch(`/broadcast/tournaments/${tournamentId}/broadcast-options`, patch)
      toast.success(okMsg)
      await load()
    } catch (e) { toast.error(e.response?.data?.message || 'Kaydedilemedi') }
    setBusy(false)
  }
  const upload = async (name, file) => {
    if (!file) return
    setUploading(name)
    try {
      const fd = new FormData()
      fd.append('kind', 'MAP_IMAGE')
      fd.append('name', `Harita: ${name}`)
      fd.append('image', file)
      const r = await api.post(`/broadcast/matches/${matchId}/roster/image`, fd, { headers: { 'Content-Type': 'multipart/form-data' } })
      await saveImages({ mapImages: { [name]: r.data.url } }, `${name} fotoğrafı kaydedildi`)
    } catch (e) { toast.error(e.response?.data?.message || 'Yüklenemedi') }
    setUploading(null)
  }
  const addMap = async () => {
    const n = newMap.trim()
    if (!n) return
    if (mapNames.some((x) => normMap(x) === normMap(n))) return toast.error('Bu harita zaten listede')
    await saveImages({ mapImages: { [n]: null } }, `${n} eklendi`)
    setNewMap('')
  }

  const missing = Math.max(0, (prog.daySize || 6) - prog.total)
  const slots = prog.slots || []

  return (
    <div className="card" style={section}>
      <p style={h2}>Günün maç programı {prog.dayLabel ? `— ${prog.dayLabel}` : ''}</p>
      <p style={{ fontSize: 12, color: '#8E8EA8', marginBottom: 10 }}>
        &quot;Yayın başlıyor&quot; ekranının altında bu günün 6 maçı harita fotoğraflarıyla görünür. Haritayı listeden seçin; ↑ ↓ ile maçların haritaları yer değiştirir
        (maç numarası, saat, takımlar ve puanlar yerinde kalır). Başlamış ve bitmiş maçlarda da değiştirilebilir.
      </p>
      {!prog.dayLabel && (
        <p data-no-daylabel style={{ fontSize: 12, color: '#F6C400', marginBottom: 10 }}>
          Bu maçın gün etiketi boş. &quot;Maç bilgileri&quot;nden ör. &quot;1. GÜN&quot; yazın; program yalnız aynı etiketli maçları gösterir.
        </p>
      )}

      <div style={{ display: 'grid', gap: 6 }}>
        {slots.map((s, si) => {
          if (s.placeholder) {
            return (
              <div key={`ph-${s.matchNo}`} data-day-placeholder style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '8px 10px', background: '#0A0A12', border: '1px dashed #2C2B2A', borderRadius: 8, color: '#75758F', fontSize: 12 }}>
                <b style={{ width: 60 }}>{si + 1}. kutu</b> Maç {s.matchNo} — henüz oluşturulmadı (ekranda &quot;BELİRLENECEK&quot; yazar)
              </div>
            )
          }
          const i = rows.findIndex((r) => r.id === s.id)
          const r = rows[i]
          if (!r) return null
          const can = movable(r)
          const prevIdx = i - 1
          const nextIdx = i + 1
          const canUp = can && prevIdx >= 0 && movable(rows[prevIdx])
          const canDown = can && nextIdx < rows.length && movable(rows[nextIdx])
          return (
            <div key={r.id} data-day-row={r.matchNo} style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', padding: '8px 10px', background: r.id === matchId ? '#1A120C' : '#0D0D14', border: `1px solid ${r.id === matchId ? '#7A3A12' : '#242322'}`, borderRadius: 8 }}>
              <div style={{ width: 70 }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: '#E2E2F0' }}>Maç {r.matchNo}</div>
                <div style={{ fontSize: 11, color: '#8E8EA8' }}>{STATUS_LABELS[r.status] || r.status}</div>
              </div>
              <Thumb url={imgOf(mapImages, r.mapName)} name={r.mapName} />
              <select className="input" data-day-map={r.matchNo} value={r.mapName} disabled={!can || busy} onChange={(e) => setRow(i, { mapName: e.target.value })} style={{ width: 160 }}>
                <option value="">Harita seçilmedi</option>
                {mapNames.map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
              <input className="input" type="datetime-local" data-day-time={r.matchNo} value={r.scheduledAt} disabled={busy} onChange={(e) => setRow(i, { scheduledAt: e.target.value })} style={{ width: 200 }} />
              <button type="button" className="btn-secondary" aria-label="Yukarı taşı" data-day-up={r.matchNo} style={{ ...btnSm, padding: '2px 10px' }} disabled={!canUp || busy} onClick={() => swap(i, prevIdx)}>↑</button>
              <button type="button" className="btn-secondary" aria-label="Aşağı taşı" data-day-down={r.matchNo} style={{ ...btnSm, padding: '2px 10px' }} disabled={!canDown || busy} onClick={() => swap(i, nextIdx)}>↓</button>
            </div>
          )
        })}
      </div>
      {prog.total > (prog.daySize || 6) && (
        <p style={{ fontSize: 11, color: '#F6C400', marginTop: 6 }}>Bu günde {prog.total} maç var; ekranda seçili maçın bulunduğu 6&apos;lı grup görünür.</p>
      )}
      <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
        <button type="button" className="btn-primary" data-day-save style={btnSm} disabled={busy || !dirty} onClick={save}>Programı kaydet</button>
        {dirty && <button type="button" className="btn-secondary" style={btnSm} disabled={busy} onClick={() => apply(prog)}>Vazgeç</button>}
        {missing > 0 && <button type="button" className="btn-secondary" data-day-fill style={btnSm} disabled={busy || dirty} onClick={fill}>Eksik {missing} maçı oluştur (gün 6 maç olsun)</button>}
      </div>

      <div style={{ marginTop: 22 }}>
        <span style={label}>Harita fotoğrafları</span>
        <p style={{ fontSize: 12, color: '#8E8EA8', marginBottom: 8 }}>
          Her haritaya bir kez fotoğraf yükleyin; o haritanın oynandığı her maçta kullanılır. 16:9 (ör. 1280×720) önerilir, PNG/JPG/WEBP, en fazla 3 MB.
          Kendi çektiğiniz ya da kullanma hakkınız olan görseli yükleyin.
        </p>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))', gap: 10 }}>
          {mapNames.map((m) => {
            const url = imgOf(mapImages, m)
            const custom = !BASE_MAPS.some((b) => normMap(b) === normMap(m))
            const inLib = Object.keys(mapImages).some((x) => normMap(x) === normMap(m))
            const used = rows.some((r) => normMap(r.mapName) === normMap(m))
            return (
              <div key={m} data-map-card={m} style={{ background: '#0D0D14', border: '1px solid #242322', borderRadius: 8, padding: 8 }}>
                <Thumb url={url} name={m} w="100%" h={110} />
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
                  <b style={{ fontSize: 13, color: '#E2E2F0', flex: 1 }}>{m}{used && <span style={{ fontSize: 10, color: 'var(--brand)', marginLeft: 6 }}>bugün</span>}</b>
                  <label className="btn-secondary" style={{ ...btnSm, cursor: 'pointer' }}>
                    {uploading === m ? 'Yükleniyor…' : url ? 'Değiştir' : 'Fotoğraf yükle'}
                    <input type="file" accept="image/png,image/jpeg,image/webp" data-map-upload={m} style={{ display: 'none' }} disabled={!!uploading} onChange={(e) => { upload(m, e.target.files?.[0]); e.target.value = '' }} />
                  </label>
                  {url && <button type="button" className="btn-secondary" style={btnSm} disabled={busy} onClick={() => saveImages({ mapImages: { [m]: null } }, `${m} fotoğrafı kaldırıldı`)}>Kaldır</button>}
                  {custom && inLib && !used && <button type="button" className="btn-secondary" aria-label="Haritayı listeden sil" style={btnSm} disabled={busy} onClick={() => saveImages({ mapImages: {}, removeMapNames: [Object.keys(mapImages).find((x) => normMap(x) === normMap(m))] }, `${m} listeden silindi`)}>Sil</button>}
                </div>
              </div>
            )
          })}
        </div>
        <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
          <input className="input" data-new-map placeholder="Yeni harita adı (ör. Livik Gece)" maxLength={40} value={newMap} onChange={(e) => setNewMap(e.target.value)} style={{ width: 240 }} />
          <button type="button" className="btn-secondary" data-add-map style={btnSm} disabled={busy || !newMap.trim()} onClick={addMap}>Harita ekle</button>
        </div>
      </div>
    </div>
  )
}
