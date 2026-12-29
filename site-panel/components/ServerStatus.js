// 4STAR site paneli — sunucu durumu (2026-12-28). 10 saniyede bir yenilenir.
import { useCallback, useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import { AlertTriangle, CheckCircle2, Cpu, Database, FileText, Globe, HardDrive, Lock, MemoryStick, RotateCcw, Server, Shield, Activity, GitCommit, Clock } from 'lucide-react'
import api, { BG } from '../lib/api'
import { Empty, Modal, errMsg, fmtDate } from './ui'

const bytes = (n) => {
  if (n == null) return '—'
  const u = ['B', 'KB', 'MB', 'GB', 'TB']
  let i = 0, v = n
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++ }
  return `${v.toLocaleString('tr-TR', { maximumFractionDigits: v < 10 && i > 0 ? 1 : 0 })} ${u[i]}`
}
const duration = (s) => {
  if (s == null) return '—'
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60)
  if (d) return `${d} gün ${h} sa`
  if (h) return `${h} sa ${m} dk`
  return `${m} dk`
}
const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : 0)
const level = (p) => (p >= 90 ? 'bad' : p >= 75 ? 'warn' : 'ok')

function Meter({ icon: I, label, value, detail }) {
  return (
    <div className="sp-stat sv-meter">
      <span className="sp-stat-ic"><I size={18} /></span>
      <span className="sp-stat-label">{label}</span>
      <b className="sp-stat-value">%{value.toLocaleString('tr-TR')}</b>
      <span className={`sv-bar ${level(value)}`}><i style={{ width: `${Math.min(100, value)}%` }} /></span>
      <span className="sp-stat-sub">{detail}</span>
    </div>
  )
}

function Dot({ ok, warn }) {
  return <span className={`sv-dot ${ok ? 'ok' : warn ? 'warn' : 'bad'}`} />
}

function Row({ label, children }) {
  return <div className="sv-row"><span>{label}</span><b>{children}</b></div>
}

const STATUS_TR = { online: 'Çalışıyor', stopped: 'Durdu', errored: 'Hata', launching: 'Başlıyor', stopping: 'Duruyor', 'waiting restart': 'Yeniden başlıyor', unknown: 'Bilinmiyor' }
const svc = (s) => (s == null ? '—' : s === 'active' ? 'Çalışıyor' : 'Kapalı')

export function ServerTab() {
  const [d, setD] = useState(null)
  const [err, setErr] = useState(null)
  const [logs, setLogs] = useState(null)
  const [busy, setBusy] = useState('')
  const load = useCallback(() => {
    api.get('/site-admin/server', BG).then((r) => { setD(r.data); setErr(null) }).catch((e) => setErr(errMsg(e, 'Sunucu durumu alınamadı')))
  }, [])
  useEffect(() => {
    load()
    const id = setInterval(load, 10000)
    return () => clearInterval(id)
  }, [load])

  const restart = async (p) => {
    const extra = p.name === '4star-api' ? ' Panel birkaç saniye yanıt vermeyebilir.' : ''
    if (!window.confirm(`${p.label} yeniden başlatılsın mı?${extra}`)) return
    setBusy(p.name)
    try { const r = await api.post('/site-admin/server/restart', { app: p.name }); toast.success(r.data.message) } catch (e) { toast.error(errMsg(e)) }
    setTimeout(() => { setBusy(''); load() }, 5000)
  }
  const openLogs = async (p, kind) => {
    setLogs({ title: `${p.label} — ${kind === 'error' ? 'hata kayıtları' : 'kayıtlar'}`, text: null })
    try { const r = await api.get('/site-admin/server/logs', { params: { app: p.name, kind } }); setLogs({ title: `${p.label} — ${kind === 'error' ? 'hata kayıtları' : 'kayıtlar'}`, text: r.data.text || 'Kayıt yok.' }) } catch (e) { setLogs(null); toast.error(errMsg(e)) }
  }

  if (err && !d) return <Empty>{err}</Empty>
  if (!d) return <div className="sp-skeleton-grid">{Array.from({ length: 8 }).map((_, i) => <div key={i} className="sp-skel" />)}</div>

  const s = d.system, m = d.memory, k = d.disk
  const memP = pct(m.used, m.total), swapP = pct(m.swapUsed, m.swapTotal), diskP = k ? pct(k.used, k.total) : 0
  const danger = d.warnings.filter((w) => w.level === 'danger')
  const procs = (d.processes || []).filter((p) => p.managed)
  const fw = d.services.firewall

  return (
    <div className="sv-wrap">
      {d.warnings.length ? (
        <div className={`sp-alert ${danger.length ? 'danger' : 'sv-warn'}`} style={{ alignItems: 'flex-start' }}>
          <AlertTriangle size={18} />
          <span><b>{danger.length ? 'Dikkat gereken sorun var' : 'Uyarı'}</b>{d.warnings.map((w, i) => <span key={i} style={{ display: 'block', marginTop: 3 }}>{w.text}</span>)}</span>
        </div>
      ) : (
        <div className="sp-alert sv-good"><CheckCircle2 size={18} /> <span><b>Her şey yolunda.</b> Site, panel ve sunucu sorunsuz çalışıyor.</span></div>
      )}
      {!d.production ? <div className="sp-alert sv-warn"><AlertTriangle size={18} /> <span>Bu bilgiler geliştirme bilgisayarından geliyor. Program, servis ve sertifika bilgileri yalnız canlı sunucuda görünür.</span></div> : null}

      <div className="sp-stats">
        <Meter icon={Cpu} label="İşlemci" value={s.cpu} detail={`${s.cores} çekirdek · yük ${s.load.map((x) => x.toFixed(2)).join(' / ')}`} />
        <Meter icon={MemoryStick} label="Bellek (RAM)" value={memP} detail={`${bytes(m.used)} / ${bytes(m.total)}`} />
        <Meter icon={Activity} label="Yedek bellek (swap)" value={swapP} detail={m.swapTotal ? `${bytes(m.swapUsed)} / ${bytes(m.swapTotal)}` : 'Yok'} />
        <Meter icon={HardDrive} label="Disk" value={diskP} detail={k ? `${bytes(k.used)} / ${bytes(k.total)} · ${bytes(k.free)} boş` : '—'} />
      </div>

      <div className="card sp-card">
        <div className="sp-card-head"><h3>Programlar</h3><span className="sp-stat-sub">PM2 · 10 sn&apos;de bir yenilenir</span></div>
        {procs.length ? (
          <div style={{ overflowX: 'auto' }}>
            <table className="wos-table">
              <thead><tr><th>Program</th><th>Durum</th><th>İşlemci</th><th>Bellek</th><th>Açık kalma</th><th>Yeniden başlama</th><th /></tr></thead>
              <tbody>
                {procs.map((p) => (
                  <tr key={p.name}>
                    <td><b style={{ color: '#F4F4F6' }}>{p.label}</b><div className="sp-stat-sub">{p.name}{p.version ? ` · v${p.version}` : ''}</div></td>
                    <td><span className={`badge ${p.status === 'online' ? 'badge-open' : 'badge-rejected'}`}>{STATUS_TR[p.status] || p.status}</span></td>
                    <td>%{p.cpu}</td>
                    <td>{bytes(p.memory)}</td>
                    <td>{p.startedAt ? duration((Date.now() - new Date(p.startedAt).getTime()) / 1000) : '—'}</td>
                    <td>{p.restarts}</td>
                    <td style={{ whiteSpace: 'nowrap', textAlign: 'right' }}>
                      {d.canManage ? (
                        <>
                          <button className="btn-secondary sp-btn" onClick={() => openLogs(p, 'out')} title="Kayıtlar"><FileText size={14} /> Kayıt</button>{' '}
                          <button className="btn-secondary sp-btn" onClick={() => openLogs(p, 'error')} title="Hata kayıtları"><AlertTriangle size={14} /> Hata</button>{' '}
                          <button className="btn-secondary sp-btn" disabled={busy === p.name} onClick={() => restart(p)}><RotateCcw size={14} /> {busy === p.name ? 'Başlatılıyor…' : 'Yeniden başlat'}</button>
                        </>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="sp-stat-sub">PM2 bulunamadı (geliştirme bilgisayarı).</p>}
      </div>

      <div className="sp-cols three">
        <div className="card sp-card">
          <div className="sp-card-head"><h3><Globe size={15} style={{ verticalAlign: -2 }} /> Erişim</h3></div>
          <Row label="Site"><Dot ok={d.health.site.ok} /> {d.health.site.ok ? `Açık · ${d.health.site.ms} ms` : 'Yanıt yok'}</Row>
          <Row label="Site paneli"><Dot ok={d.health.panel.ok} /> {d.health.panel.ok ? `Açık · ${d.health.panel.ms} ms` : 'Yanıt yok'}</Row>
          <Row label="Sunucu (API)"><Dot ok /> Açık</Row>
          <Row label="Canlı bağlantı">{d.app.sockets ?? '—'}</Row>
        </div>
        <div className="card sp-card">
          <div className="sp-card-head"><h3><Shield size={15} style={{ verticalAlign: -2 }} /> Servisler</h3></div>
          <Row label="Nginx (web sunucusu)">{d.services.nginx ? <><Dot ok={d.services.nginx === 'active'} /> {svc(d.services.nginx)}</> : '—'}</Row>
          <Row label="Sertifika yenileme">{d.services.certTimer ? <><Dot ok={d.services.certTimer === 'active'} warn /> {svc(d.services.certTimer)}</> : '—'}</Row>
          <Row label="Güvenlik duvarı">{fw ? <><Dot ok={fw.active} warn /> {fw.active ? 'Açık' : 'Kapalı'}</> : '—'}</Row>
          <Row label="Açık portlar">{fw?.ports?.length ? fw.ports.join(', ') : '—'}</Row>
          <Row label="SSH girişi">{d.services.sshPassword == null ? '—' : <><Dot ok={!d.services.sshPassword} /> {d.services.sshPassword ? 'Şifre açık' : 'Yalnız anahtar'}</>}</Row>
          <Row label="Engellenen IP (fail2ban)">{d.services.fail2ban ?? '—'}</Row>
          <Row label="Program kullanıcısı">{d.services.appUser ? <><Dot ok={d.services.appUser !== 'root'} warn /> {d.services.appUser}</> : '—'}</Row>
          <Row label="Son yedek">{d.services.backup?.last ? <><Dot ok={Date.now() - new Date(d.services.backup.last).getTime() < 36 * 3600000} warn /> {fmtDate(d.services.backup.last, true)} · {bytes(d.services.backup.size)} · {d.services.backup.count} adet</> : '—'}</Row>
        </div>
        <div className="card sp-card">
          <div className="sp-card-head"><h3><Lock size={15} style={{ verticalAlign: -2 }} /> HTTPS sertifikası</h3></div>
          {d.certificates?.length ? d.certificates.map((c) => (
            <div key={c.name} style={{ marginBottom: 8 }}>
              <Row label="Kalan süre"><Dot ok={c.daysLeft >= 14} warn={c.daysLeft >= 5} /> {c.daysLeft} gün</Row>
              <Row label="Bitiş">{fmtDate(c.validTo)}</Row>
              <div className="sp-stat-sub" style={{ wordBreak: 'break-all' }}>{c.domains.join(', ')}</div>
            </div>
          )) : <p className="sp-stat-sub">Sertifika bilgisi yok.</p>}
        </div>
      </div>

      <div className="sp-cols">
        <div className="card sp-card">
          <div className="sp-card-head"><h3><Server size={15} style={{ verticalAlign: -2 }} /> Sistem</h3></div>
          <Row label="Sunucu adı">{s.hostname}</Row>
          <Row label="İşletim sistemi">{s.os}</Row>
          <Row label="Çekirdek">{s.kernel} ({s.arch})</Row>
          <Row label="İşlemci">{s.cpuModel || '—'}</Row>
          <Row label="Node.js">{s.node}</Row>
          <Row label={<><Clock size={13} style={{ verticalAlign: -2 }} /> Sunucu açık</>}>{duration(s.uptime)}</Row>
        </div>
        <div className="card sp-card">
          <div className="sp-card-head"><h3><Database size={15} style={{ verticalAlign: -2 }} /> Uygulama</h3></div>
          <Row label={<><GitCommit size={13} style={{ verticalAlign: -2 }} /> Kod sürümü</>}>{d.app.git ? `${d.app.git.hash} · ${fmtDate(d.app.git.date, true)}` : '—'}</Row>
          {d.app.git ? <div className="sp-stat-sub" style={{ margin: '-4px 0 8px' }}>{d.app.git.subject}</div> : null}
          <Row label="Veritabanı">{d.app.db ? bytes(d.app.db.size) : '—'}</Row>
          <Row label="Yüklenen dosyalar">{`${bytes(d.app.uploads.size)} · ${d.app.uploads.files.toLocaleString('tr-TR')} dosya`}</Row>
          <Row label="API açık kalma">{duration(d.app.apiUptime)}</Row>
          <Row label="API belleği">{bytes(d.app.apiMemory)}</Row>
        </div>
      </div>
      <p className="sp-stat-sub" style={{ textAlign: 'right' }}>Son güncelleme: {fmtDate(d.time, true)}</p>

      {logs ? (
        <Modal title={logs.title} width={900} onClose={() => setLogs(null)} footer={<button className="btn-secondary" onClick={() => setLogs(null)}>Kapat</button>}>
          {logs.text == null ? <p className="sp-stat-sub">Yükleniyor…</p> : <pre className="sv-log">{logs.text}</pre>}
        </Modal>
      ) : null}
    </div>
  )
}
