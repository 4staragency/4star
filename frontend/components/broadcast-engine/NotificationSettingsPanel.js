import { useState, useEffect, useCallback } from 'react'
import api from '../../lib/api'
import toast from 'react-hot-toast'
import { btnSm, label, section, h2 } from './styles'

// İkinci tur Faz F (yayın motoru v2 şartnamesi bölüm 23/26 — çok kanallı bildirim).
// Mevcut in-app bildirim (zil ikonu + socket) DEĞİŞMEDİ — bunlar org'un
// isteğe bağlı açtığı EK kanallar. Webhook URL asla düz metin olarak geri
// okunmaz (sadece "yapılandırılmış mı" bilgisi) — girildikten sonra tekrar
// göstermek yerine "değiştir" akışı kullanılır (overlay/collector token'la
// AYNI ihtiyat, farkı bu bir sır değil sadece org'un kendi ayarı).
export default function NotificationSettingsPanel({ organizationId }) {
  const [settings, setSettings] = useState(null)
  const [webhookInput, setWebhookInput] = useState('')
  const [busy, setBusy] = useState(false)

  const fetchSettings = useCallback(async () => {
    if (!organizationId) return
    try {
      const r = await api.get(`/broadcast/organizations/${organizationId}/notification-settings`)
      setSettings(r.data.settings)
    } catch (e) {}
  }, [organizationId])

  useEffect(() => { fetchSettings() }, [fetchSettings])

  const saveWebhook = async () => {
    setBusy(true)
    try {
      const r = await api.patch(`/broadcast/organizations/${organizationId}/notification-settings`, { webhookUrl: webhookInput.trim() || null })
      setSettings(r.data.settings)
      setWebhookInput('')
      toast.success(webhookInput.trim() ? 'Webhook kaydedildi' : 'Webhook kaldırıldı')
    } catch (e) { toast.error(e.response?.data?.message || 'Hata') }
    setBusy(false)
  }

  const toggleEmail = async () => {
    setBusy(true)
    try {
      const r = await api.patch(`/broadcast/organizations/${organizationId}/notification-settings`, { notifyEmail: !settings.notifyEmail })
      setSettings(r.data.settings)
    } catch (e) { toast.error(e.response?.data?.message || 'Hata') }
    setBusy(false)
  }

  if (!organizationId || !settings) return null

  return (
    <div className="card" style={section}>
      <p style={h2}>Bildirim Ayarları</p>
      <p style={{ fontSize: 11, color: '#5C5C66', marginBottom: 12 }}>
        Uygulama içi bildirim her zaman aktiftir. Aşağıdaki kanallar isteğe bağlı EK bildirimlerdir.
      </p>

      <div style={{ marginBottom: 14 }}>
        <label style={label}>Discord/Slack Webhook URL {settings.webhookConfigured && <span style={{ color: '#00C776' }}>(yapılandırıldı)</span>}</label>
        <div style={{ display: 'flex', gap: 8 }}>
          <input className="input" style={{ flex: 1 }} placeholder="https://discord.com/api/webhooks/... veya Slack Incoming Webhook URL"
            value={webhookInput} onChange={(e) => setWebhookInput(e.target.value)} />
          <button className="btn-primary" style={btnSm} disabled={busy} onClick={saveWebhook}>Kaydet</button>
          {settings.webhookConfigured && (
            <button className="btn-secondary" style={{ ...btnSm, color: '#FF3B6B' }} disabled={busy} onClick={() => { setWebhookInput(''); api.patch(`/broadcast/organizations/${organizationId}/notification-settings`, { webhookUrl: null }).then((r) => { setSettings(r.data.settings); toast.success('Webhook kaldırıldı') }) }}>Kaldır</button>
          )}
        </div>
      </div>

      <label style={{ ...label, display: 'flex', alignItems: 'center', gap: 6 }}>
        <input type="checkbox" checked={settings.notifyEmail} disabled={busy} onChange={toggleEmail} />
        Kritik bildirimler için {settings.contactEmail} adresine e-posta gönder
      </label>
    </div>
  )
}
