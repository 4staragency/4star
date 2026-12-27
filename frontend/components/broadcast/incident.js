// Teknik ara türleri: panel düğmesi, yayındaki etiket ve hazır açıklama.
// Anahtarlar backend/lib/broadcastIncident.js TYPES ile aynı.
export const INCIDENT_TYPES = [
  { key: 'SERVER_RESTART', label: 'Oyun sunucusu', tag: 'SUNUCU SORUNU', reason: 'Oyun sunucusu yeniden başlatılıyor' },
  { key: 'GAME_CRASH', label: 'Oyun durdu', tag: 'OYUN DURDU', reason: 'Oyunda teknik bir sorun var, ekibimiz çözüyor' },
  { key: 'INTERNET_FAILURE', label: 'İnternet', tag: 'BAĞLANTI SORUNU', reason: 'Bağlantı sorunu gideriliyor' },
  { key: 'PLAYER_DISCONNECT', label: 'Oyuncu bağlantısı', tag: 'OYUNCU BEKLENİYOR', reason: 'Bağlantısı kopan oyuncu bekleniyor' },
  { key: 'ADMIN_REVIEW', label: 'Hakem incelemesi', tag: 'HAKEM İNCELEMESİ', reason: 'Hakemler pozisyonu inceliyor' },
  { key: 'OBS_FAILURE', label: 'Yayın', tag: 'YAYIN SORUNU', reason: 'Yayındaki teknik sorun gideriliyor' },
  { key: 'OTHER', label: 'Diğer', tag: 'KISA ARA', reason: 'Kısa bir ara veriyoruz' },
]
export const incidentType = (key) => INCIDENT_TYPES.find((t) => t.key === key) || null

export function parseIncident(liveState) {
  try {
    const v = liveState?.incidentJson ? JSON.parse(liveState.incidentJson) : null
    return v && typeof v === 'object' ? v : {}
  } catch { return {} }
}
