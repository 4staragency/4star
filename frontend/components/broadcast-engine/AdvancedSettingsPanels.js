import { useEffect, useState, useCallback } from 'react'
import Link from 'next/link'
import toast from 'react-hot-toast'
import api from '../../lib/api'
import { btnSm, section, h2 } from './styles'

// 2026-12-22 — paketli ek ayarların panelleri. Sunucu: GET/PUT /broadcast/tournaments/:tid/<seg>
// (lib/broadcastAdvancedSettings.js). Paket yetmiyorsa sunucu 403 PLAN_FEATURE_REQUIRED döner → kilit kartı.

const label = { fontSize: 12, color: '#B8B8CC', display: 'block', marginBottom: 4 }
const note = { fontSize: 12, color: '#9999BB', marginTop: -6, marginBottom: 12, lineHeight: 1.5 }
const row = { display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end', marginBottom: 10 }

function useAdvanced(tournamentId, seg) {
  const [data, setData] = useState(null)
  const [locked, setLocked] = useState(null)
  const [busy, setBusy] = useState(false)
  const load = useCallback(() => {
    api.get(`/broadcast/tournaments/${tournamentId}/${seg}`)
      .then((r) => { setData(r.data.settings); setLocked(null) })
      .catch((e) => {
        if (e.response?.data?.code === 'PLAN_FEATURE_REQUIRED') setLocked(e.response.data)
        else toast.error(e.response?.data?.message || 'Yüklenemedi')
      })
  }, [tournamentId, seg])
  useEffect(() => { if (tournamentId) load() }, [tournamentId, load])
  const save = async (body) => {
    setBusy(true)
    try { const r = await api.put(`/broadcast/tournaments/${tournamentId}/${seg}`, body); setData(r.data.settings); toast.success('Kaydedildi') }
    catch (e) { toast.error(e.response?.data?.message || 'Kaydedilemedi') }
    setBusy(false)
  }
  return { data, setData, locked, busy, save, reload: load }
}

export function PlanLock({ locked, title }) {
  const NAMES = { BASLANGIC: 'Başlangıç', PRO: 'Pro', KURUMSAL: 'Kurumsal' }
  const min = NAMES[locked?.details?.requiredPlan] || 'üst paket'
  return (
    <div className="card" style={section}>
      <p style={h2}>{title}</p>
      <p style={{ fontSize: 13, color: '#C8C8DC', lineHeight: 1.6 }}>
        Bu özellik <b>{min}</b> paketinde. {locked?.message || ''}
      </p>
    </div>
  )
}

const Color = ({ value, onChange, text }) => (
  <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
    <span style={label}>{text}</span>
    <span style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
      <input type="color" value={value || '#000000'} onChange={(e) => onChange(e.target.value.toUpperCase())} style={{ width: 40, height: 32, border: 'none', background: 'none' }} />
      <input className="input" value={value || ''} onChange={(e) => onChange(e.target.value)} style={{ width: 96, fontFamily: 'monospace' }} />
    </span>
  </label>
)
const Check = ({ checked, onChange, children }) => (
  <label style={{ fontSize: 13, color: '#D8D8E8', display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8 }}>
    <input type="checkbox" checked={!!checked} onChange={(e) => onChange(e.target.checked)} /> {children}
  </label>
)

const FONT_LIST = ['Brand Display', 'Rajdhani', 'Inter', 'Bebas Neue', 'Russo One', 'Chakra Petch', 'Exo 2', 'Black Ops One', 'Audiowide']

// ── A3 Kurumsal marka ──────────────────────────────────────────────────────
export function BrandPanel({ tournamentId }) {
  const { data, setData, locked, busy, save } = useAdvanced(tournamentId, 'brand')
  if (locked) return <PlanLock locked={locked} title="Kurumsal renkler" />
  if (!data) return null
  const set = (k) => (v) => setData((d) => ({ ...d, [k]: v }))
  return (
    <div className="card" style={section}>
      <p style={h2}>Kurumsal renkler ve yazı tipi</p>
      <p style={note}>Açıkken tüm yayın ekranlarındaki ana renk sizin renginizle, başlık yazı tipi sizin seçtiğinizle değişir. Kapatınca 4WOS görünümüne döner.</p>
      <Check checked={data.enabled} onChange={set('enabled')}>Kurumsal görünümü kullan</Check>
      <div style={row}>
        <Color text="Ana renk" value={data.primary} onChange={set('primary')} />
        <Color text="Koyu ton" value={data.dark} onChange={set('dark')} />
        <Color text="Vurgu" value={data.accent} onChange={set('accent')} />
        <Color text="Panel zemini" value={data.panel} onChange={set('panel')} />
      </div>
      <div style={row}>
        <label><span style={label}>Başlık yazı tipi</span>
          <select className="input" value={data.font} onChange={(e) => set('font')(e.target.value)}>{FONT_LIST.map((f) => <option key={f}>{f}</option>)}</select></label>
        <label><span style={label}>Metin yazı tipi</span>
          <select className="input" value={data.bodyFont} onChange={(e) => set('bodyFont')(e.target.value)}>{FONT_LIST.map((f) => <option key={f}>{f}</option>)}</select></label>
      </div>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', margin: '6px 0 12px' }}>
        <span style={{ background: data.primary, color: '#fff', padding: '6px 14px', fontWeight: 800 }}>ÖRNEK BAŞLIK</span>
        <span style={{ background: data.panel, color: '#fff', padding: '6px 14px', borderTop: `3px solid ${data.primary}` }}>Panel</span>
        <span style={{ color: data.accent, fontWeight: 800 }}>VURGU</span>
      </div>
      <button className="btn-primary" style={btnSm} disabled={busy} onClick={() => save(data)}>Kaydet</button>
    </div>
  )
}

// ── B6 Kendi geçiş perdesi ─────────────────────────────────────────────────
export function StingerPanel({ tournamentId }) {
  const { data, setData, locked, busy, save } = useAdvanced(tournamentId, 'stinger')
  const [uploading, setUploading] = useState(false)
  if (locked) return <PlanLock locked={locked} title="Kendi geçiş perdeniz" />
  if (!data) return null
  const set = (k) => (v) => setData((d) => ({ ...d, [k]: v }))
  const upload = async (file) => {
    if (!file) return
    setUploading(true)
    try {
      const fd = new FormData(); fd.append('image', file)
      const r = await api.post(`/broadcast/tournaments/${tournamentId}/stinger/logo`, fd, { headers: { 'Content-Type': 'multipart/form-data' } })
      set('logoUrl')(r.data.url || null)
    } catch (e) { toast.error(e.response?.data?.message || 'Yüklenemedi') }
    setUploading(false)
  }
  return (
    <div className="card" style={section}>
      <p style={h2}>Kendi geçiş perdeniz</p>
      <p style={note}>Master linkinde sahne değişirken oynayan perde. Renklerinizi, logonuzu ve kısa bir yazı koyabilirsiniz. Yalnız master linkinde oynar.</p>
      <Check checked={data.enabled} onChange={set('enabled')}>Kendi perdemi kullan</Check>
      <div style={row}>
        <label><span style={label}>Hareket</span>
          <select className="input" value={data.style} onChange={(e) => set('style')(e.target.value)}>
            <option value="slash">Eğik kesik</option><option value="wipe">Yatay silme</option><option value="zoom">Logo büyüme</option>
          </select></label>
        <Color text="Renk 1" value={data.color1} onChange={set('color1')} />
        <Color text="Renk 2" value={data.color2} onChange={set('color2')} />
        <label><span style={label}>Süre (ms)</span>
          <input className="input" type="number" min={400} max={1500} step={50} value={data.durationMs} onChange={(e) => set('durationMs')(Number(e.target.value))} style={{ width: 100 }} /></label>
      </div>
      <div style={row}>
        <label style={{ flex: 1, minWidth: 200 }}><span style={label}>Perde yazısı (en fazla 24)</span>
          <input className="input" maxLength={24} value={data.text || ''} onChange={(e) => set('text')(e.target.value)} style={{ width: '100%' }} /></label>
        <label><span style={label}>Logo</span>
          <input type="file" accept="image/png,image/webp,image/jpeg" disabled={uploading} onChange={(e) => upload(e.target.files?.[0])} /></label>
        {data.logoUrl && <button className="btn-secondary" style={btnSm} onClick={() => set('logoUrl')(null)}>Logoyu kaldır</button>}
      </div>
      <button className="btn-primary" style={btnSm} disabled={busy} onClick={() => save(data)}>Kaydet</button>
    </div>
  )
}

// ── B3 Kayan şerit ─────────────────────────────────────────────────────────
export function TickerPanel({ tournamentId }) {
  const { data, setData, locked, busy, save } = useAdvanced(tournamentId, 'ticker')
  if (locked) return <PlanLock locked={locked} title="Kayan şerit" />
  if (!data) return null
  const set = (k) => (v) => setData((d) => ({ ...d, [k]: v }))
  return (
    <div className="card" style={section}>
      <p style={h2}>Kayan şerit</p>
      <p style={note}>Canlı maç ekranının altında (ya da üstünde) sürekli kayan bilgi şeridi. Kendi yazılarınızı ekleyin; isterseniz genel sıralamanın ilk 5’i ve sıradaki maç kendiliğinden eklenir. Canlı maç katmanlarından “Kayan şerit” ile açılıp kapanır.</p>
      <Check checked={data.enabled} onChange={set('enabled')}>Şeridi kullan</Check>
      <div style={row}>
        <label><span style={label}>Etiket</span><input className="input" maxLength={24} value={data.label} onChange={(e) => set('label')(e.target.value)} style={{ width: 160 }} /></label>
        <label><span style={label}>Hız (px/sn)</span><input className="input" type="number" min={30} max={240} value={data.speed} onChange={(e) => set('speed')(Number(e.target.value))} style={{ width: 90 }} /></label>
        <label><span style={label}>Konum</span>
          <select className="input" value={data.position} onChange={(e) => set('position')(e.target.value)}><option value="bottom">Alt</option><option value="top">Üst</option></select></label>
      </div>
      <Check checked={data.autoStandings} onChange={set('autoStandings')}>Genel sıralamanın ilk 5’ini ekle</Check>
      <Check checked={data.autoNext} onChange={set('autoNext')}>Sıradaki maçı ekle (harita, saat)</Check>
      <label><span style={label}>Yazılar (her satır bir yazı, en fazla 20)</span>
        <textarea className="input" rows={5} value={(data.items || []).join('\n')} onChange={(e) => set('items')(e.target.value.split('\n'))} style={{ width: '100%' }} /></label>
      <div style={{ marginTop: 10 }}><button className="btn-primary" style={btnSm} disabled={busy} onClick={() => save({ ...data, items: (data.items || []).filter((x) => x.trim()) })}>Kaydet</button></div>
    </div>
  )
}

// ── C1/C2 Otomatik yönetmen ────────────────────────────────────────────────
const AFTER = [['wwcd', 'Kazanan (WWCD)'], ['match-ranking', 'Maç sonucu'], ['overall-ranking', 'Genel sıralama'], ['top-eliminator', 'En iyi oyuncular'], ['mvp', 'MVP'], ['highlight', 'Öne çıkanlar'], ['eleme-grafigi', 'Eleme grafiği'], ['gun-ozeti', 'Günün özeti'], ['karsilastir', 'Takım karşılaştırma'], ['asamalar', 'Aşamalar'], ['lig', 'Lig sıralaması']]
const IDLE = [['ara', 'Maç arası'], ['starting', 'Yayın başlıyor'], ['leaderboard', 'Puan tablosu'], ['kapanis', 'Kapanış'], ['live', 'Canlı maç']]
export function AutoDirectorPanel({ tournamentId }) {
  const { data, setData, locked, busy, save } = useAdvanced(tournamentId, 'auto-director')
  if (locked) return <PlanLock locked={locked} title="Otomatik yönetmen" />
  if (!data) return null
  const set = (k) => (v) => setData((d) => ({ ...d, [k]: v }))
  const setStep = (i, k, v) => setData((d) => ({ ...d, steps: d.steps.map((s, j) => (j === i ? { ...s, [k]: v } : s)) }))
  return (
    <div className="card" style={section}>
      <p style={h2}>Otomatik yönetmen</p>
      <p style={note}>Maç sonuçlarını kesinleştirdiğinizde aşağıdaki ekranlar sırayla ve belirlediğiniz süre kadar yayına gelir, sonra seçtiğiniz bekleme ekranına geçer. Siz herhangi bir sahneyi elle seçerseniz akış hemen durur. (Maç bitince başlayan “Sahne akışı” ayrı bir ayardır: Yayın seçenekleri.)</p>
      <Check checked={data.enabled} onChange={set('enabled')}>Kesinleştirince otomatik oynat</Check>
      {data.steps.map((s, i) => (
        <div key={i} style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 6 }}>
          <span style={{ width: 22, color: '#8E8EA8', fontSize: 12 }}>{i + 1}.</span>
          <select className="input" value={s.scene} onChange={(e) => setStep(i, 'scene', e.target.value)}>{AFTER.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          <input className="input" type="number" min={5} max={180} value={s.holdSec} onChange={(e) => setStep(i, 'holdSec', Number(e.target.value))} style={{ width: 80 }} />
          <span style={{ fontSize: 12, color: '#8E8EA8' }}>sn</span>
          <button className="btn-secondary" style={btnSm} onClick={() => setData((d) => ({ ...d, steps: d.steps.filter((_, j) => j !== i) }))}>Sil</button>
        </div>
      ))}
      {data.steps.length < 6 && <button className="btn-secondary" style={{ ...btnSm, marginBottom: 10 }} onClick={() => setData((d) => ({ ...d, steps: [...d.steps, { scene: 'overall-ranking', holdSec: 20 }] }))}>+ Adım ekle</button>}
      <div style={row}>
        <label><span style={label}>Sonra bekleme ekranı</span>
          <select className="input" value={data.thenScene} onChange={(e) => set('thenScene')(e.target.value)}>{IDLE.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
      </div>
      <hr style={{ border: 'none', borderTop: '1px solid #2C2B2A', margin: '12px 0' }} />
      <Check checked={data.replayOnStreak} onChange={set('replayOnStreak')}>Seri vuruşta OBS tekrar kaydı al</Check>
      <div style={row}>
        <label><span style={label}>Kaç vuruşta (20 sn içinde)</span><input className="input" type="number" min={3} max={10} value={data.streakMin} onChange={(e) => set('streakMin')(Number(e.target.value))} style={{ width: 80 }} /></label>
      </div>
      <p style={{ fontSize: 12, color: '#8E8EA8', marginBottom: 10, lineHeight: 1.5 }}>
        Tekrar kaydı OBS’in kendi “Tekrar Arabelleği” ile alınır: OBS → Ayarlar → Çıkış → Tekrar Arabelleği’ni açıp başlatın, bu panelde “OBS ve Ekranlar → OBS bağlantısı” ile OBS’e bağlanın ve Canlı Önizleme bir kez açılmış olsun. Panel kapalıysa kayıt alınmaz.
      </p>
      <button className="btn-primary" style={btnSm} disabled={busy} onClick={() => save(data)}>Kaydet</button>
    </div>
  )
}

// ── C4 Discord otomatik paylaşım ───────────────────────────────────────────
export function AutoPostPanel({ tournamentId }) {
  const { data, setData, locked, busy, save } = useAdvanced(tournamentId, 'auto-post')
  const [url, setUrl] = useState('')
  if (locked) return <PlanLock locked={locked} title="Maç sonu Discord paylaşımı" />
  if (!data) return null
  const set = (k) => (v) => setData((d) => ({ ...d, [k]: v }))
  const saveHook = async (value) => {
    try { const r = await api.put(`/broadcast/tournaments/${tournamentId}/auto-post/webhook`, { url: value }); setData(r.data.settings); setUrl(''); toast.success(value ? 'Discord adresi kaydedildi' : 'Discord adresi silindi') }
    catch (e) { toast.error(e.response?.data?.message || 'Kaydedilemedi') }
  }
  const test = async () => {
    try { await api.post(`/broadcast/tournaments/${tournamentId}/auto-post/test`); toast.success('Deneme mesajı gönderildi') }
    catch (e) { toast.error(e.response?.data?.message || 'Gönderilemedi') }
  }
  return (
    <div className="card" style={section}>
      <p style={h2}>Maç sonu Discord paylaşımı</p>
      <p style={note}>Maç sonuçlarını kesinleştirdiğinizde sıralama Discord kanalınıza kendiliğinden gönderilir. Discord’da kanal ayarları → Entegrasyonlar → Webhook oluşturun ve adresini buraya yapıştırın. Adres şifreli saklanır, bir daha gösterilmez. (Instagram ve X için uygulama onayı gerektiğinden yalnız Discord var.)</p>
      <div style={row}>
        <input className="input" type="password" autoComplete="off" placeholder={data.hasWebhook ? 'Kayıtlı adres var — değiştirmek için yenisini yapıştırın' : 'https://discord.com/api/webhooks/…'} value={url} onChange={(e) => setUrl(e.target.value)} style={{ flex: 1, minWidth: 260 }} />
        <button className="btn-secondary" style={btnSm} disabled={!url.trim()} onClick={() => saveHook(url.trim())}>Adresi kaydet</button>
        {data.hasWebhook && <button className="btn-secondary" style={btnSm} onClick={() => saveHook('')}>Adresi sil</button>}
        {data.hasWebhook && <button className="btn-secondary" style={btnSm} onClick={test}>Deneme gönder</button>}
      </div>
      <Check checked={data.enabled} onChange={set('enabled')}>Otomatik paylaşımı aç</Check>
      <Check checked={data.onMatchFinalized} onChange={set('onMatchFinalized')}>Her maç kesinleşince maç sonucunu gönder</Check>
      <Check checked={data.includeOverall} onChange={set('includeOverall')}>Genel sıralamayı da ekle</Check>
      <button className="btn-primary" style={btnSm} disabled={busy} onClick={() => save(data)}>Kaydet</button>
    </div>
  )
}

// ── D1 Sohbet oylaması (ayar) ──────────────────────────────────────────────
export function ChatSettingsPanel({ tournamentId }) {
  const { data, setData, locked, busy, save } = useAdvanced(tournamentId, 'chat')
  if (locked) return <PlanLock locked={locked} title="Twitch / YouTube sohbetinden oylama" />
  if (!data) return null
  const set = (k) => (v) => setData((d) => ({ ...d, [k]: v }))
  return (
    <div className="card" style={section}>
      <p style={h2}>Sohbetten oylama</p>
      <p style={note}>Açık bir anket varken izleyiciler sohbete <code>{data.command} 2</code> yazarak oy verir (kişi başı bir oy, değiştirebilir). Twitch sohbeti girişsiz okunur. YouTube için sunucuda YouTube API anahtarı tanımlı olmalı; yoksa yalnız Twitch ve web oyu çalışır.</p>
      <Check checked={data.enabled} onChange={set('enabled')}>Sohbetten oy al</Check>
      <div style={row}>
        <label><span style={label}>Twitch kanal adı</span><input className="input" value={data.twitchChannel || ''} onChange={(e) => set('twitchChannel')(e.target.value)} placeholder="kanaladi" style={{ width: 180 }} /></label>
        <label><span style={label}>YouTube canlı yayın video kimliği (11 karakter)</span><input className="input" value={data.youtubeVideoId || ''} onChange={(e) => set('youtubeVideoId')(e.target.value)} placeholder="dQw4w9WgXcQ" style={{ width: 160 }} /></label>
        <label><span style={label}>Komut</span><input className="input" value={data.command} onChange={(e) => set('command')(e.target.value)} style={{ width: 90 }} /></label>
      </div>
      <button className="btn-primary" style={btnSm} disabled={busy} onClick={() => save(data)}>Kaydet</button>
    </div>
  )
}

// 2026-12-22 (D1/D4) — izleyici anketi / tahmin. Sunucu: /broadcast/tournaments/:tid/polls,
// /broadcast/polls/:id/{screen,close}. Ekrana alınan anket Canlı maç ekranındaki "Anket kutusu" katmanında görünür.
export function PollsPanel({ tournamentId, matchId }) {
  const [list, setList] = useState(null)
  const [chat, setChat] = useState(null)
  const [locked, setLocked] = useState(null)
  const [busy, setBusy] = useState(false)
  const [q, setQ] = useState('')
  const [opts, setOpts] = useState(['', ''])
  const [kind, setKind] = useState('POLL')
  const load = useCallback(() => {
    api.get(`/broadcast/tournaments/${tournamentId}/polls`)
      .then((r) => { setList(r.data.polls); setChat(r.data.chat); setLocked(null) })
      .catch((e) => { if (e.response?.data?.code === 'PLAN_FEATURE_REQUIRED') setLocked(e.response.data); else toast.error(e.response?.data?.message || 'Yüklenemedi') })
  }, [tournamentId])
  useEffect(() => {
    if (!tournamentId) return undefined
    load()
    const t = setInterval(load, 4000) // oy sayıları
    return () => clearInterval(t)
  }, [tournamentId, load])
  if (locked) return <PlanLock locked={locked} title="İzleyici anketi" />
  if (!list) return null
  const act = async (fn, ok) => {
    setBusy(true)
    try { await fn(); if (ok) toast.success(ok); load() } catch (e) { toast.error(e.response?.data?.message || 'Olmadı') }
    setBusy(false)
  }
  const create = () => act(async () => {
    await api.post(`/broadcast/tournaments/${tournamentId}/polls`, { question: q, options: opts, kind, matchId: kind === 'PREDICTION' ? matchId : undefined, onScreen: true })
    setQ(''); setOpts(['', ''])
  }, 'Anket açıldı ve ekrana alındı')
  return (
    <div className="card" style={section}>
      <p style={h2}>İzleyici anketi</p>
      <p style={note}>Anket açılınca ekrana alınır (Canlı maç ekranı → “Anket kutusu” katmanı açık olmalı). Oylar: siteye girişli izleyiciler ve ayarlıysa Twitch/YouTube sohbeti. Ekranda aynı anda tek anket olur.</p>
      {chat && (
        <p style={{ fontSize: 12, color: chat.running ? '#00C878' : '#9999BB', marginBottom: 10 }}>
          Sohbet okuyucu: {chat.running ? `açık (${[chat.twitch && 'Twitch', chat.youtube && 'YouTube'].filter(Boolean).join(', ') || 'kanal yok'})` : 'kapalı — açık anket yok ya da Sohbetten oylama ayarı kapalı'}
          {chat.youtubeUnavailable ? ' · YouTube çalışmıyor: sunucuda YouTube API anahtarı yok' : ''}
        </p>
      )}
      <div style={row}>
        <label><span style={label}>Tür</span>
          <select className="input" value={kind} onChange={(e) => setKind(e.target.value)} style={{ width: 200 }}>
            <option value="POLL">Anket (kendi seçenekleriniz)</option>
            <option value="PREDICTION" disabled={!matchId}>Tahmin (maçtaki takımlar)</option>
          </select>
        </label>
        <label style={{ flex: 1, minWidth: 240 }}><span style={label}>Soru</span><input className="input" value={q} maxLength={120} onChange={(e) => setQ(e.target.value)} placeholder={kind === 'PREDICTION' ? 'Bu maçı kim kazanır?' : 'Sıradaki harita hangisi olsun?'} style={{ width: '100%' }} /></label>
      </div>
      {kind === 'POLL' && (
        <div style={{ display: 'grid', gap: 6, marginBottom: 10 }}>
          {opts.map((o, i) => (
            <div key={i} style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <span style={{ width: 22, fontWeight: 800, color: '#E2E2F0' }}>{i + 1}</span>
              <input className="input" value={o} maxLength={40} onChange={(e) => setOpts((a) => a.map((x, j) => (j === i ? e.target.value : x)))} style={{ flex: 1 }} />
              {opts.length > 2 && <button type="button" className="btn-secondary" style={btnSm} onClick={() => setOpts((a) => a.filter((_, j) => j !== i))}>Sil</button>}
            </div>
          ))}
          {opts.length < 6 && <button type="button" className="btn-secondary" style={{ ...btnSm, justifySelf: 'start' }} onClick={() => setOpts((a) => [...a, ''])}>+ Seçenek</button>}
        </div>
      )}
      <button className="btn-primary" style={btnSm} disabled={busy || q.trim().length < 3} onClick={create}>Anketi aç ve ekrana al</button>

      <div style={{ marginTop: 16, display: 'grid', gap: 10 }}>
        {list.length === 0 && <p style={{ fontSize: 12, color: '#8E8EA8' }}>Henüz anket yok.</p>}
        {list.map((p) => (
          <div key={p.id} style={{ padding: 12, borderRadius: 8, background: '#0D0D14', border: `1px solid ${p.onScreen ? '#00704A' : '#2C2B2A'}` }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <b style={{ color: '#E2E2F0', flex: 1, minWidth: 180 }}>{p.question}</b>
              <span style={{ fontSize: 11, color: p.status === 'OPEN' ? '#00C878' : '#9999BB' }}>{p.status === 'OPEN' ? 'Açık' : 'Kapalı'} · {p.total} oy{p.onScreen ? ' · ekranda' : ''}</span>
            </div>
            <div style={{ display: 'grid', gap: 4, margin: '8px 0' }}>
              {p.options.map((o) => (
                <div key={o.key} style={{ position: 'relative', height: 24, background: '#1F1E1D', borderRadius: 4, overflow: 'hidden', fontSize: 12, color: '#E2E2F0', display: 'flex', alignItems: 'center', padding: '0 8px' }}>
                  <div style={{ position: 'absolute', inset: 0, width: `${o.percent}%`, background: 'color-mix(in srgb, var(--wos-brand, var(--brand)) 35%, transparent)' }} />
                  <span style={{ position: 'relative', flex: 1 }}>{o.key}. {o.label}</span>
                  <span style={{ position: 'relative' }}>{o.votes} · %{Math.round(o.percent)}</span>
                </div>
              ))}
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <button className="btn-secondary" style={btnSm} disabled={busy} onClick={() => act(() => api.post(`/broadcast/polls/${p.id}/screen`, { on: !p.onScreen }), p.onScreen ? 'Ekrandan kaldırıldı' : 'Ekrana alındı')}>{p.onScreen ? 'Ekrandan kaldır' : 'Ekrana al'}</button>
              {p.status === 'OPEN' && <button className="btn-secondary" style={btnSm} disabled={busy} onClick={() => act(() => api.post(`/broadcast/polls/${p.id}/close`), 'Oylama kapandı, sonuç ekranda')}>Oylamayı kapat</button>}
              <button className="btn-secondary" style={btnSm} disabled={busy} onClick={() => { if (window.confirm('Anket ve oyları silinsin mi?')) act(() => api.delete(`/broadcast/polls/${p.id}`), 'Silindi') }}>Sil</button>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
