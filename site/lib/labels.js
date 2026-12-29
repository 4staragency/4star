export const ROLE_LABELS = { IGL: 'Lider (IGL)', FRAGGER: 'Saldırı', SUPPORT: 'Destek', SNIPER: 'Keskin nişancı', SCOUT: 'Keşif', FLEX: 'Esnek' }
export const TIER_LABELS = { MAIN: 'Ana sponsor', GOLD: 'Altın sponsor', SILVER: 'Gümüş sponsor', SUPPORTER: 'Destekçi' }
export const TIER_ORDER = ['MAIN', 'GOLD', 'SILVER', 'SUPPORTER']
export const TOURNAMENT_STATUS = { UPCOMING: 'Yaklaşan', ONGOING: 'Devam ediyor', COMPLETED: 'Tamamlandı', CANCELLED: 'İptal' }
// R7 Broadcast Engine maç durumları: PENDING, LIVE, PAUSED, ENDED, REVIEW, FINALIZING, FINALIZED, FAILED, ROLLED_BACK, CANCELLED
export const MATCH_STATUS = { PENDING: 'Planlandı', DRAFT: 'Planlandı', SCHEDULED: 'Planlandı', LOBBY: 'Lobi', LIVE: 'Canlı', PAUSED: 'Duraklatıldı', ENDED: 'Bitti', FINISHED: 'Bitti', REVIEW: 'Sonuç inceleniyor', FAILED: 'Sonuç inceleniyor', ROLLED_BACK: 'Sonuç inceleniyor', FINALIZING: 'Kesinleşiyor', FINALIZED: 'Kesinleşti', CANCELLED: 'İptal' }
export const BUDGET_LABELS = { '0-25K': '25.000 TL altı', '25K-50K': '25.000 – 50.000 TL', '50K-100K': '50.000 – 100.000 TL', '100K-250K': '100.000 – 250.000 TL', '250K+': '250.000 TL üstü', BELIRSIZ: 'Henüz belli değil' }
export const SOCIAL_LABELS = { instagram: 'Instagram', youtube: 'YouTube', tiktok: 'TikTok', twitch: 'Twitch', kick: 'Kick', discord: 'Discord', x: 'X' }

export const fmtDate = (d) => {
  if (!d) return ''
  try { return new Date(d).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Istanbul' }) } catch { return '' }
}
