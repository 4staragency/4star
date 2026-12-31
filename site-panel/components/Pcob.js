// 4STAR site paneli — PCOB bağlantısı (2026-12-31).
// PCOB bilgisayarındaki "4STAR PCOB Köprüsü"nün Cloudflare adresi ve anahtarı burada girilir.
// Gelen veri henüz yorumlanmaz (alan adları gerçek maç kaydından eşleştirilecek); sayımlar ve ham veri gösterilir.
import { useCallback, useEffect, useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import { AlertTriangle, CheckCircle2, Download, Radio, Link2, PlugZap, FileJson, Package, Eye, MonitorPlay, Copy, RefreshCw, ExternalLink } from 'lucide-react'
import api, { BG } from '../lib/api'
import { Empty, Field, Modal, errMsg, fmtDate } from './ui'

function Dot({ ok, warn }) { return <span className={`sv-dot ${ok ? 'ok' : warn ? 'warn' : 'bad'}`} /> }
function Row({ label, children }) { return <div className="sv-row"><span>{label}</span><b>{children}</b></div> }
const ago = (d) => {
  if (!d) return '—'
  const s = Math.max(0, Math.round((Date.now() - new Date(d).getTime()) / 1000))
  return s < 60 ? `${s} sn önce` : s < 3600 ? `${Math.round(s / 60)} dk önce` : fmtDate(d, true)
}
const kb = (n) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1048576).toFixed(1)} MB`)


const EKRANLAR = [
  { key: 'hepsi', title: 'Hepsi bir arada', desc: 'Tablo, öldürme akışı ve izlenen oyuncu tek kaynakta' },
  { key: 'tablo', title: 'Canlı takım tablosu', desc: 'Sağ üst: sıra, logo, ayakta kalan 4 çizgi, öldürme' },
  { key: 'akis', title: 'Öldürme akışı', desc: 'Sol: kim kimi eledi ya da bayılttı, 7 sn görünür' },
  { key: 'oyuncu', title: 'İzlenen oyuncu kartı', desc: 'Sol alt: gözlemcinin izlediği oyuncu, can ve istatistik' },
]
function OverlayCard({ canManage }) {
  const [d, setD] = useState(null)
  const [busy, setBusy] = useState(false)
  const load = useCallback(() => { api.get('/site-admin/pcob/yayin', BG).then((r) => setD(r.data)).catch(() => setD({ error: true })) }, [])
  useEffect(() => { load() }, [load])
  const origin = typeof window !== 'undefined' ? window.location.origin : ''
  const link = (k) => `${origin}/yayin/${d.token}/${k}`
  const copy = async (k) => { try { await navigator.clipboard.writeText(link(k)); toast.success('Bağlantı kopyalandı') } catch { toast.error('Kopyalanamadı, kutudan seçip kopyalayın') } }
  const rotate = async () => {
    if (!window.confirm('Yeni bağlantılar oluşturulsun mu? OBS\'teki eski bağlantılar hemen çalışmayı bırakır, yenilerini eklemeniz gerekir.')) return
    setBusy(true)
    try { const r = await api.post('/site-admin/pcob/yayin/yenile'); setD((x) => ({ ...x, token: r.data.token })); toast.success('Bağlantılar yenilendi') } catch (e) { if (!e?.response?.data?.needReauth) toast.error(errMsg(e)) }
    setBusy(false)
  }
  return (
    <div className="card sp-card">
      <div className="sp-card-head"><h3><MonitorPlay size={15} style={{ verticalAlign: -2 }} /> Yayın ekranları (OBS)</h3><span className="sp-stat-sub">1920 × 1080, şeffaf</span></div>
      <p className="sp-stat-sub" style={{ marginTop: 0 }}>OBS&apos;te <b>Kaynak ekle → Tarayıcı</b> seçin, bağlantıyı yapıştırın, genişlik 1920 ve yükseklik 1080 yapın. Veri PCOB&apos;dan saniyede bir yenilenir; bağlantı yokken ekran boş (şeffaf) kalır. Yerleştirmeyi maç olmadan denemek için <b>Örnekle aç</b>: uydurma veri gösterir ve köşede ÖRNEK VERİ yazar. Bağlantıları kimseyle paylaşmayın.</p>
      {!d ? <p className="sp-stat-sub">Yükleniyor…</p> : d.error ? <p className="sp-stat-sub">Bağlantılar alınamadı.</p> : (
        <>
          {EKRANLAR.map((e) => (
            <div key={e.key} style={{ padding: '10px 0', borderTop: '1px solid rgba(255,255,255,.06)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                <div><b>{e.title}</b><div className="sp-stat-sub">{e.desc}</div></div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <button className="btn-secondary sp-btn" style={{ padding: '2px 10px' }} onClick={() => copy(e.key)}><Copy size={13} /> Kopyala</button>
                  <a className="btn-secondary sp-btn" style={{ padding: '2px 10px' }} href={link(e.key) + '?ornek=1'} target="_blank" rel="noreferrer"><ExternalLink size={13} /> Örnekle aç</a>
                </div>
              </div>
              <input className="input" readOnly value={link(e.key)} onFocus={(ev) => ev.target.select()} style={{ marginTop: 6, fontSize: 12 }} spellCheck={false} />
            </div>
          ))}
          <div className="sv-row" style={{ alignItems: 'flex-start' }}>
            <span>Takım adları ve logoları</span>
            <b style={{ fontWeight: 400, textAlign: 'right' }}>{d.teams?.length ? `Son logo paketindeki sıra (${d.teams.length} takım): ${d.teams.slice(0, 6).map((t) => `${t.no}. ${t.tag || t.name}`).join(', ')}${d.teams.length > 6 ? '…' : ''}` : 'Logo paketi henüz indirilmedi; ekranlarda PCOB\'un takım adları (Team4 gibi) görünür.'}</b>
          </div>
          {canManage ? <button className="btn-secondary sp-btn" style={{ marginTop: 8 }} disabled={busy} onClick={rotate}><RefreshCw size={13} /> Bağlantıları yenile</button> : null}
        </>
      )}
    </div>
  )
}

function ConnectionCard({ d, reload }) {
  const [url, setUrl] = useState(d.url || '')
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState('')
  const test = async () => {
    setBusy('test')
    try {
      const r = await api.post('/site-admin/pcob/test', { url, ...(key ? { key } : {}) })
      if (r.data.ok) toast.success(r.data.inGame ? 'Bağlantı çalışıyor, maç oynanıyor' : 'Bağlantı çalışıyor (şu an maç yok)')
      else toast.error(r.data.message || 'Bağlanılamadı')
    } catch (e) { toast.error(errMsg(e)) }
    setBusy('')
  }
  const save = async (clear) => {
    if (clear && !window.confirm('PCOB bağlantısı kapatılsın ve anahtar silinsin mi?')) return
    setBusy(clear ? 'clear' : 'save')
    try {
      await api.put('/site-admin/pcob/config', clear ? { url: '', clear: true } : { url, ...(key ? { key } : {}) })
      toast.success(clear ? 'PCOB bağlantısı kapatıldı' : 'Kaydedildi, bağlanılıyor…')
      setKey(''); if (clear) setUrl('')
      setTimeout(reload, 2500)
    } catch (e) { if (!e?.response?.data?.needReauth) toast.error(errMsg(e)) }
    setBusy('')
  }
  return (
    <div className="card sp-card">
      <div className="sp-card-head"><h3><Link2 size={15} style={{ verticalAlign: -2 }} /> Köprü bağlantısı</h3></div>
      <p className="sp-stat-sub" style={{ marginTop: 0 }}>
        PCOB bilgisayarında <b>pcob-kopru\BASLAT.bat</b> çalışınca iki bilgi çıkar: <b>https://….trycloudflare.com</b> adresi ve <b>köprü anahtarı</b>. İkisini buraya girin. Adres köprü her açıldığında değişir.
      </p>
      <Field label="Köprü adresi">
        <input className="input" placeholder="https://ornek-adres.trycloudflare.com" value={url} onChange={(e) => setUrl(e.target.value.trim())} autoComplete="off" spellCheck={false} />
      </Field>
      <Field label="Köprü anahtarı" hint={d.hasKey ? 'Kayıtlı bir anahtar var. Değiştirmek için yenisini yazın, boş bırakırsanız kayıtlı anahtar kullanılır.' : 'Köprü penceresinde "KOPRU ANAHTARI" satırında yazar.'}>
        <input className="input" type="password" placeholder={d.hasKey ? '•••••••• (kayıtlı)' : 'Anahtarı yapıştırın'} value={key} onChange={(e) => setKey(e.target.value.trim())} autoComplete="off" spellCheck={false} />
      </Field>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button className="btn-secondary sp-btn" disabled={!url || !!busy} onClick={test}><PlugZap size={14} /> {busy === 'test' ? 'Deneniyor…' : 'Dene'}</button>
        <button className="btn-primary sp-btn" disabled={!url || (!key && !d.hasKey) || !!busy} onClick={() => save(false)}>{busy === 'save' ? 'Kaydediliyor…' : 'Kaydet ve bağlan'}</button>
        {d.configured || d.hasKey ? <button className="btn-secondary sp-btn" disabled={!!busy} onClick={() => save(true)}>Bağlantıyı kapat</button> : null}
      </div>
    </div>
  )
}

function RawModal({ ep, onClose }) {
  const [text, setText] = useState(null)
  useEffect(() => {
    api.get(`/site-admin/pcob/raw/${ep}`).then((r) => setText(JSON.stringify(r.data.data, null, 2) || 'Veri yok')).catch((e) => setText(errMsg(e)))
  }, [ep])
  return (
    <Modal title={`Ham veri — ${ep}`} onClose={onClose} width={760}>
      <pre style={{ maxHeight: '60vh', overflow: 'auto', fontSize: 12, background: '#05070D', padding: 12, borderRadius: 10, whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>{text ?? 'Yükleniyor…'}</pre>
    </Modal>
  )
}

function LogoPackageCard() {
  const [teams, setTeams] = useState(null)
  const [sel, setSel] = useState([]) // [{id, color}]
  const [logoDir, setLogoDir] = useState('c:/logo/')
  const [killFeed, setKillFeed] = useState(true)
  const [useTag, setUseTag] = useState(false)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    api.get('/site-admin/teams', { params: { status: 'APPROVED' } }).then((r) => setTeams(r.data.teams || [])).catch(() => setTeams([]))
  }, [])
  const byId = useMemo(() => new Map((teams || []).map((t) => [t.id, t])), [teams])
  const toggle = (id) => setSel((s) => (s.some((x) => x.id === id) ? s.filter((x) => x.id !== id) : s.length >= 25 ? s : [...s, { id, color: '#D4A22E' }]))
  const move = (i, dir) => setSel((s) => { const a = [...s]; const j = i + dir; if (j < 0 || j >= a.length) return a; [a[i], a[j]] = [a[j], a[i]]; return a })
  const build = async () => {
    setBusy(true)
    try {
      const r = await api.post('/site-admin/pcob/logo-package', { logoDir, killFeed, teams: sel.map((x, i) => ({ id: x.id, no: i + 1, color: x.color, useTag })) }, { responseType: 'blob' })
      const missing = decodeURIComponent(r.headers['x-logo-eksik'] || '')
      const a = document.createElement('a')
      a.href = URL.createObjectURL(r.data); a.download = '4STAR-PCOB-logo-paketi.zip'; a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 4000)
      toast.success('Logo paketi indirildi')
      if (missing) toast(`Logosu olmayan takımlara geçici logo konuldu: ${missing.split('|').join(', ')}`, { duration: 7000 })
    } catch (e) {
      let m = 'Paket oluşturulamadı'
      try { m = JSON.parse(await e.response.data.text()).message || m } catch { /* */ }
      toast.error(m)
    }
    setBusy(false)
  }
  return (
    <div className="card sp-card">
      <div className="sp-card-head"><h3><Package size={15} style={{ verticalAlign: -2 }} /> PCOB takım logo paketi</h3><span className="sp-stat-sub">TeamLogoAndColor.ini + logolar</span></div>
      <p className="sp-stat-sub" style={{ marginTop: 0 }}>Takımları <b>oyundaki takım numarası sırasıyla</b> seçin (1. seçilen = 1 numaralı takım, en fazla 25). Paket, her logoyu PCOB&apos;un istediği 4 boyutta (256, 64, 128, 256) ve ayar dosyasıyla birlikte verir. Kurulum adımları paketin içindeki OKU-BENI.txt dosyasında.</p>
      {teams === null ? <p className="sp-stat-sub">Takımlar yükleniyor…</p> : !teams.length ? <Empty>Onaylı takım yok.</Empty> : (
        <div className="sp-cols" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(260px,1fr))', gap: 14 }}>
          <div>
            <div className="sp-stat-sub" style={{ marginBottom: 6 }}>Onaylı takımlar ({teams.length})</div>
            <div style={{ maxHeight: 320, overflow: 'auto', border: '1px solid rgba(255,255,255,.08)', borderRadius: 10 }}>
              {teams.map((t) => {
                const on = sel.some((x) => x.id === t.id)
                return (
                  <label key={t.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 10px', cursor: 'pointer', borderBottom: '1px solid rgba(255,255,255,.05)' }}>
                    <input type="checkbox" checked={on} onChange={() => toggle(t.id)} />
                    {t.logoUrl ? <img src={t.logoUrl} alt="" width={24} height={24} style={{ borderRadius: 6, objectFit: 'cover' }} /> : <span style={{ width: 24, height: 24, borderRadius: 6, background: '#1B2545', display: 'inline-block' }} />}
                    <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.name}{t.tag ? <span className="sp-stat-sub"> · {t.tag}</span> : null}</span>
                  </label>
                )
              })}
            </div>
          </div>
          <div>
            <div className="sp-stat-sub" style={{ marginBottom: 6 }}>PCOB sırası ({sel.length}/25)</div>
            {!sel.length ? <p className="sp-stat-sub">Soldan takım seçin.</p> : (
              <div style={{ maxHeight: 320, overflow: 'auto', border: '1px solid rgba(255,255,255,.08)', borderRadius: 10 }}>
                {sel.map((x, i) => (
                  <div key={x.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 10px', borderBottom: '1px solid rgba(255,255,255,.05)' }}>
                    <b style={{ width: 28, color: '#F2CD55' }}>{String(i + 1).padStart(2, '0')}</b>
                    <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{byId.get(x.id)?.name}</span>
                    <input type="color" value={x.color} title="Takım rengi" aria-label="Takım rengi" onChange={(e) => setSel((s) => s.map((y) => (y.id === x.id ? { ...y, color: e.target.value } : y)))} style={{ width: 30, height: 26, padding: 0, border: 0, background: 'none' }} />
                    <button className="btn-secondary sp-btn" style={{ padding: '2px 8px' }} onClick={() => move(i, -1)} disabled={!i} aria-label="Yukarı">↑</button>
                    <button className="btn-secondary sp-btn" style={{ padding: '2px 8px' }} onClick={() => move(i, 1)} disabled={i === sel.length - 1} aria-label="Aşağı">↓</button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
      <div className="sp-cols" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(220px,1fr))', gap: 12, marginTop: 12 }}>
        <Field label="Logo klasörü (PCOB bilgisayarında)" hint="Belgedeki örnek: c:/logo/">
          <input className="input" value={logoDir} onChange={(e) => setLogoDir(e.target.value)} spellCheck={false} />
        </Field>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, justifyContent: 'center' }}>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}><input type="checkbox" checked={killFeed} onChange={(e) => setKillFeed(e.target.checked)} /> Öldürme akışında bayrak yerine takım logosu</label>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}><input type="checkbox" checked={useTag} onChange={(e) => setUseTag(e.target.checked)} /> Takım adı yerine kısaltma (etiket) yaz</label>
        </div>
      </div>
      <button className="btn-primary sp-btn" style={{ marginTop: 8 }} disabled={!sel.length || busy} onClick={build}><Download size={14} /> {busy ? 'Hazırlanıyor…' : 'Logo paketini indir'}</button>
    </div>
  )
}

export function PcobTab() {
  const [d, setD] = useState(null)
  const [err, setErr] = useState(null)
  const [caps, setCaps] = useState(null)
  const [raw, setRaw] = useState(null)
  const load = useCallback(() => {
    api.get('/site-admin/pcob', BG).then((r) => { setD(r.data); setErr(null) }).catch((e) => setErr(errMsg(e, 'PCOB durumu alınamadı')))
  }, [])
  const loadCaps = useCallback(() => { api.get('/site-admin/pcob/captures', BG).then((r) => setCaps(r.data.captures)).catch(() => setCaps([])) }, [])
  useEffect(() => { load(); const id = setInterval(load, 3000); return () => clearInterval(id) }, [load])
  useEffect(() => { if (d?.canManage) loadCaps() }, [d?.canManage, d?.capturing, loadCaps])

  const download = async (name) => {
    try {
      const r = await api.get(`/site-admin/pcob/captures/${name}`, { responseType: 'blob' })
      const a = document.createElement('a'); a.href = URL.createObjectURL(r.data); a.download = name; a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 4000)
    } catch { toast.error('Kayıt indirilemedi') }
  }

  if (err && !d) return <Empty>{err}</Empty>
  if (!d) return <div className="sp-skeleton-grid">{Array.from({ length: 4 }).map((_, i) => <div key={i} className="sp-skel" />)}</div>
  const s = d.summary

  return (
    <div className="sv-wrap">
      {!d.configured ? (
        <div className="sp-alert sv-warn"><AlertTriangle size={18} /> <span><b>PCOB bağlı değil.</b> PCOB bilgisayarında köprüyü başlatıp aşağıya adresini ve anahtarını girin.</span></div>
      ) : d.connected ? (
        <div className="sp-alert sv-good"><CheckCircle2 size={18} /> <span><b>PCOB bağlı.</b> {d.inGame ? `Maç oynanıyor (${ago(d.inGameSince)} başladı). Maç kaydı tutuluyor.` : 'Şu an maç yok; maç başlayınca veri kendiliğinden gelir.'}</span></div>
      ) : (
        <div className="sp-alert danger"><AlertTriangle size={18} /> <span><b>PCOB&apos;a ulaşılamıyor.</b> {d.lastError || ''} Köprü penceresi açık mı, adres değişti mi kontrol edin.</span></div>
      )}

      <div className="sp-stats">
        <div className="sp-stat"><span className="sp-stat-ic"><Radio size={18} /></span><span className="sp-stat-label">Bağlantı</span><b className="sp-stat-value" style={{ fontSize: 20 }}><Dot ok={d.connected} warn={!d.configured} /> {d.connected ? 'Bağlı' : d.configured ? 'Kopuk' : 'Ayarlanmadı'}</b><span className="sp-stat-sub">Son veri: {ago(d.lastOkAt)}</span></div>
        <div className="sp-stat"><span className="sp-stat-label">Maç</span><b className="sp-stat-value" style={{ fontSize: 20 }}>{d.inGame ? 'Oynanıyor' : 'Yok'}</b><span className="sp-stat-sub">{d.capturing ? 'Kayıt tutuluyor' : '—'}</span></div>
        <div className="sp-stat"><span className="sp-stat-label">Oyuncu / Takım</span><b className="sp-stat-value">{s.players} / {s.teams}</b><span className="sp-stat-sub">PCOB&apos;dan gelen listeler</span></div>
        <div className="sp-stat"><span className="sp-stat-label">Öldürme kaydı</span><b className="sp-stat-value">{s.kills}</b><span className="sp-stat-sub">Bu maçta</span></div>
      </div>

      {d.canManage ? <ConnectionCard d={d} reload={load} /> : null}

      <div className="sp-cols" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(300px,1fr))' }}>
        <div className="card sp-card">
          <div className="sp-card-head"><h3><FileJson size={15} style={{ verticalAlign: -2 }} /> Gelen veriler</h3><span className="sp-stat-sub">İnceleme için ham hali</span></div>
          <p className="sp-stat-sub" style={{ marginTop: 0 }}>Takım tablosu, öldürme akışı ve izlenen oyuncu verisi aşağıdaki yayın ekranlarına bağlı. Maç sonu puan tablosu ilk tam maç kaydı incelenince eklenecek.</p>
          {d.endpoints.map((ep) => (
            <div key={ep} className="sv-row">
              <span><Dot ok={s.received.includes(ep)} warn /> {ep}</span>
              <b><button className="btn-secondary sp-btn" style={{ padding: '2px 10px' }} disabled={!d.connected} onClick={() => setRaw(ep)}><Eye size={13} /> Göster</button></b>
            </div>
          ))}
          {s.allInfoKeys?.length ? <Row label="Maç verisindeki alanlar">{s.allInfoKeys.join(', ')}</Row> : null}
        </div>
        {d.canManage ? (
          <div className="card sp-card">
            <div className="sp-card-head"><h3><Download size={15} style={{ verticalAlign: -2 }} /> Maç kayıtları</h3><span className="sp-stat-sub">Son 30 maç</span></div>
            <p className="sp-stat-sub" style={{ marginTop: 0 }}>Maç başladığında gelen veriler kendiliğinden dosyaya yazılır. Puan tablosu ve yayın ekranlarını bağlamak için bu kayıtlar kullanılacak.</p>
            {caps === null ? <p className="sp-stat-sub">Yükleniyor…</p> : !caps.length ? <p className="sp-stat-sub">Henüz kayıt yok.</p> : caps.map((c) => (
              <div key={c.name} className="sv-row">
                <span>{fmtDate(c.at, true)} <span className="sp-stat-sub">· {kb(c.size)}</span></span>
                <b><button className="btn-secondary sp-btn" style={{ padding: '2px 10px' }} onClick={() => download(c.name)}><Download size={13} /> İndir</button></b>
              </div>
            ))}
          </div>
        ) : null}
      </div>

      <OverlayCard canManage={d.canManage} />
      <LogoPackageCard />
      {raw ? <RawModal ep={raw} onClose={() => setRaw(null)} /> : null}
    </div>
  )
}
