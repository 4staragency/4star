import { useState, useEffect, useCallback } from 'react'
import api from '../../lib/api'
import toast from 'react-hot-toast'
import { btnSm, label, section, h2 } from './styles'

// 4WOS yayın motoru — Faz 3 (Güvenli/sunucu-taraflı OBS Bridge, yayın motoru
// spec madde 3). Panel → backend → güvenli WSS → tools/wos-obs-bridge/ →
// localhost:4455 → OBS. Bu panel bridge token yönetimi + bağlı bridge'lere
// komut gönderme (sahne/kaynak select kutusu ELLE YAZILMAZ, bridge heartbeat'i
// üzerinden otomatik gelir) içindir. DOĞRULAMA NOTU: gerçek bir OBS'e karşı
// test edilemedi (bkz. tools/wos-obs-bridge/README.md) — backend↔bridge
// bağlantısının kendisi uçtan uca doğrulandı.
const STATUS_COLORS = {
  CONNECTED: '#00C776',
  OBS_DISCONNECTED: '#F5A623',
  DISCONNECTED: '#8A8A94',
}

export default function ObsBridgePanel({ tournamentId }) {
  const [bridges, setBridges] = useState([])
  const [tokenLabel, setTokenLabel] = useState('')
  const [lastToken, setLastToken] = useState(null)
  const [sceneChoice, setSceneChoice] = useState({})
  const [sourceChoice, setSourceChoice] = useState({})
  const [busy, setBusy] = useState(null)
  const [screenshots, setScreenshots] = useState({})

  const fetchBridges = useCallback(async () => {
    if (!tournamentId) return
    try {
      const r = await api.get(`/broadcast/tournaments/${tournamentId}/obs-bridges`)
      setBridges(r.data.bridges || [])
    } catch (e) {}
  }, [tournamentId])

  useEffect(() => {
    fetchBridges()
    if (!tournamentId) return
    const interval = setInterval(fetchBridges, 8000)
    return () => clearInterval(interval)
  }, [tournamentId, fetchBridges])

  const generateToken = async () => {
    try {
      const r = await api.post(`/broadcast/tournaments/${tournamentId}/obs-bridge-token`, { label: tokenLabel })
      setLastToken(r.data)
      setTokenLabel('')
      fetchBridges()
      toast.success('Bridge token üretildi — tools/wos-obs-bridge/.env dosyasına kopyalayın (bir daha gösterilmeyecek)')
    } catch (e) { toast.error(e.response?.data?.message || 'Hata') }
  }

  const revokeBridge = async (bridgeId) => {
    try {
      await api.delete(`/broadcast/tournaments/${tournamentId}/obs-bridges/${bridgeId}`)
      toast.success('Bridge iptal edildi')
      fetchBridges()
    } catch (e) { toast.error(e.response?.data?.message || 'Hata') }
  }

  const sendCommand = async (bridgeId, command, params, successMsg) => {
    setBusy(`${bridgeId}:${command}`)
    try {
      const r = await api.post(`/broadcast/obs-bridges/${bridgeId}/command`, { command, params })
      if (successMsg) toast.success(successMsg)
      return r.data.response
    } catch (e) {
      toast.error(e.response?.data?.message || 'Komut gönderilemedi')
      return null
    } finally {
      setBusy(null)
    }
  }

  if (!tournamentId) return null

  return (
    <div className="card" style={section}>
      <p style={h2}>OBS köprüsü (güvenli / sunucu taraflı)</p>
      <p style={{ fontSize: 11, color: '#8A8A94', marginBottom: 10 }}>
        Yayın bilgisayarında çalışan <code>tools/wos-obs-bridge</code> scriptiyle güvenli bağlantı — OBS şifresi tarayıcıya hiç girmez. Kurulum için <code>tools/wos-obs-bridge/README.md</code>.
      </p>

      <div style={{ display: 'flex', gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
        <input className="input" placeholder="etiket (ör. Stüdyo-1)" style={{ width: 200 }} value={tokenLabel} onChange={e => setTokenLabel(e.target.value)} />
        <button className="btn-primary" style={btnSm} onClick={generateToken}>+ Bridge Token Üret</button>
      </div>
      {lastToken && (
        <p style={{ fontSize: 12, color: '#00C776', marginBottom: 12, wordBreak: 'break-all' }}>
          Token: <code>{lastToken.token}</code> — bir daha gösterilmeyecek.
        </p>
      )}

      <div style={{ display: 'grid', gap: 10 }}>
        {bridges.length === 0 && <span style={{ fontSize: 12, color: '#8A8A94' }}>Henüz bridge bağlanmadı</span>}
        {bridges.map(b => (
          <div key={b.id} style={{ background: '#0D0D14', borderRadius: 8, padding: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, flexWrap: 'wrap', gap: 6 }}>
              <span style={{ fontSize: 13, color: '#E2E2F0' }}>
                {b.label || 'etiketsiz'} {b.studioName ? `· ${b.studioName}` : ''} {b.deviceTag ? `· ${b.deviceTag}` : ''}
              </span>
              <span style={{ fontSize: 12, color: STATUS_COLORS[b.connectionStatus] || '#8A8A94' }}>
                {b.revokedAt ? 'İPTAL EDİLDİ' : b.connectionStatus}
                {b.obsVersion ? ` · OBS v${b.obsVersion}` : ''}
              </span>
              {!b.revokedAt && <button className="btn-secondary" style={{ ...btnSm, padding: '2px 8px' }} onClick={() => revokeBridge(b.id)}>İptal Et</button>}
            </div>

            {b.connectionStatus === 'CONNECTED' && (
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                <select className="input" style={{ width: 160 }} value={sceneChoice[b.id] || ''} onChange={e => setSceneChoice(f => ({ ...f, [b.id]: e.target.value }))}>
                  <option value="">Sahne seç...</option>
                  {(b.scenes || []).map(s => <option key={s} value={s}>{s}</option>)}
                </select>
                <button className="btn-secondary" style={btnSm} disabled={!sceneChoice[b.id] || busy === `${b.id}:switchScene`}
                  onClick={() => sendCommand(b.id, 'switchScene', { sceneName: sceneChoice[b.id] }, 'Sahne değiştirildi')}>
                  Sahneyi Yayına Al
                </button>

                <select className="input" style={{ width: 160 }} value={sourceChoice[b.id] || ''} onChange={e => setSourceChoice(f => ({ ...f, [b.id]: e.target.value }))}>
                  <option value="">Kaynak seç...</option>
                  {(b.sources || []).map(s => <option key={s} value={s}>{s}</option>)}
                </select>
                <button className="btn-secondary" style={btnSm} disabled={!sourceChoice[b.id] || busy === `${b.id}:refresh`}
                  onClick={() => sendCommand(b.id, 'refreshBrowserSource', { inputName: sourceChoice[b.id] }, 'Kaynak yenilendi')}>
                  Browser Source Yenile
                </button>

                <button className="btn-secondary" style={btnSm} disabled={busy === `${b.id}:startReplayBuffer`}
                  onClick={() => sendCommand(b.id, 'startReplayBuffer', {}, 'Replay Buffer başlatıldı')}>
                  ⏺ Replay Buffer Başlat
                </button>
                <button className="btn-secondary" style={btnSm} disabled={busy === `${b.id}:stopReplayBuffer`}
                  onClick={() => sendCommand(b.id, 'stopReplayBuffer', {}, 'Replay Buffer durduruldu')}>
                  ⏹ Replay Buffer Durdur
                </button>

                {/* İkinci tur Faz H — Studio Mode, kayıt/yayın/vcam, ekran görüntüsü */}
                <button className="btn-secondary" style={btnSm} disabled={busy === `${b.id}:studioMode`}
                  onClick={async () => {
                    const r = await sendCommand(b.id, 'getStudioModeEnabled', {})
                    const currentlyOn = r?.result?.studioModeEnabled
                    await sendCommand(b.id, 'setStudioModeEnabled', { enabled: !currentlyOn }, `Studio Mode ${!currentlyOn ? 'açıldı' : 'kapatıldı'}`)
                  }}>
                  🎛 Studio Mode Aç/Kapat
                </button>
                <button className="btn-secondary" style={btnSm} disabled={busy === `${b.id}:startRecording`}
                  onClick={() => sendCommand(b.id, 'startRecording', {}, 'Kayıt başlatıldı')}>
                  ⏺ Kayıt Başlat
                </button>
                <button className="btn-secondary" style={btnSm} disabled={busy === `${b.id}:stopRecording`}
                  onClick={() => sendCommand(b.id, 'stopRecording', {}, 'Kayıt durduruldu')}>
                  ⏹ Kayıt Durdur
                </button>
                <button className="btn-secondary" style={btnSm} disabled={busy === `${b.id}:startStreaming`}
                  onClick={() => sendCommand(b.id, 'startStreaming', {}, 'Yayın başlatıldı')}>
                  📡 Yayın Başlat
                </button>
                <button className="btn-secondary" style={btnSm} disabled={busy === `${b.id}:stopStreaming`}
                  onClick={() => sendCommand(b.id, 'stopStreaming', {}, 'Yayın durduruldu')}>
                  ⏹ Yayın Durdur
                </button>
                <button className="btn-secondary" style={btnSm} disabled={busy === `${b.id}:startVirtualCam`}
                  onClick={() => sendCommand(b.id, 'startVirtualCam', {}, 'Sanal kamera başlatıldı')}>
                  🎥 Sanal Kamera Başlat
                </button>
                <button className="btn-secondary" style={btnSm} disabled={busy === `${b.id}:stopVirtualCam`}
                  onClick={() => sendCommand(b.id, 'stopVirtualCam', {}, 'Sanal kamera durduruldu')}>
                  ⏹ Sanal Kamera Durdur
                </button>
                <button className="btn-secondary" style={btnSm} disabled={busy === `${b.id}:getProgramScreenshot`}
                  onClick={async () => {
                    const r = await sendCommand(b.id, 'getProgramScreenshot', { imageWidth: 480 })
                    if (r?.result?.imageData) setScreenshots((s) => ({ ...s, [b.id]: r.result.imageData }))
                  }}>
                  📸 Program Ekran Görüntüsü
                </button>
              </div>
            )}

            {screenshots[b.id] && (
              <div style={{ marginTop: 10 }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={screenshots[b.id]} alt="OBS Program ekran görüntüsü" style={{ maxWidth: '100%', borderRadius: 6, border: '1px solid #242322' }} />
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}
