import { btnSm, section, h2 } from './styles'

// Aşama 4 — kritik işlemler (finalize/rollback) için kod tabanının var olan
// tutarlı deseni: window.confirm(...) (yeni bir modal bileşeni icat edilmedi,
// bkz. ~30 benzer kullanım admin/logs.js, organizasyonlar.js, matches.js vb.)
// 2026-12-14 — düğmeler sunucudaki durum makinesiyle aynı kurala göre görünür
// (backend/lib/broadcastMatchState.js). Önceden "Başlat"/"Bitir" her durumda
// görünüyordu; kesinleşmiş maçı "Bitir" ile açıp puanı iki kez eklemek mümkündü.
const STATUS_LABELS = {
  PENDING: 'Hazır (başlamadı)', LIVE: 'Canlı', PAUSED: 'Duraklatıldı', ENDED: 'Bitti',
  REVIEW: 'İncelemede', FINALIZING: 'Kesinleştiriliyor', FINALIZED: 'Kesinleşti',
  FAILED: 'Kesinleştirme başarısız', ROLLED_BACK: 'Geri alındı', CANCELLED: 'İptal',
}
const CAN = {
  start: ['PENDING'],
  pause: ['LIVE'],
  resume: ['PAUSED'],
  end: ['PENDING', 'LIVE', 'PAUSED'],
  review: ['ENDED'],
  reopen: ['REVIEW'],
  finalize: ['ENDED', 'REVIEW', 'FAILED', 'ROLLED_BACK'],
  recalculate: ['PENDING', 'LIVE', 'PAUSED', 'ENDED', 'REVIEW', 'FAILED', 'ROLLED_BACK'],
  rollback: ['FINALIZED'],
}

// 2026-12-14 — her durumda operatöre "şimdi ne yapmalıyım" cümlesi.
const NEXT_STEP = {
  PENDING: 'Takımlar ve OBS hazırsa “Başlat”a basın. Maç oynanmadan sonuç girecekseniz “Bitir”.',
  LIVE: 'Maç sürüyor. Bitince “Bitir”e basın. Kısa bir ara için “Duraklat”.',
  PAUSED: 'Maç duraklatıldı. Devam etmek için “Devam ettir”.',
  ENDED: 'Sonuçları “Sonuçlar” bölümünden kontrol edin, sonra “İncelemeye al” ya da doğrudan “Kesinleştir”.',
  REVIEW: 'Sıra ve kill’ler doğruysa “Kesinleştir”e basın — puanlar genel sıralamaya işlenir.',
  FAILED: 'Kesinleştirme yarım kaldı. Hata mesajını kontrol edip tekrar “Kesinleştir”e basın.',
  ROLLED_BACK: 'Sonuçlar geri alındı. Düzeltip tekrar “Kesinleştir”.',
  FINALIZED: 'Maç tamamlandı. Puanlar kilitli değil: yanlış bir şey varsa Puan girişi’nden düzeltin, sıralama kendiliğinden güncellenir. Sıradaki maçı yukarıdan seçin.',
}

export default function MatchControlPanel({
  lockedByOther, matchState, runMatchAction, rollbackReason, setRollbackReason,
}) {
  const status = matchState?.status
  const can = (a) => CAN[a].includes(status)
  const unresolved = status !== 'PENDING' && status !== 'FINALIZED'
    ? (matchState?.teams || []).filter(t => t.placement === null || t.placement === undefined)
    : []

  return (
    <>
      {lockedByOther && (
        <div className="card" style={{ ...section, background: 'rgba(255,59,107,0.10)', border: '1px solid #FF3B6B', color: '#FF9AA8' }}>
          🔒 Bu maçı şu an <b>{lockedByOther.userName || 'başka bir admin'}</b> kontrol ediyor — skor/sahne değişiklikleri geçici olarak devre dışı (30sn içinde bırakılmazsa otomatik açılır).
        </div>
      )}

      <div className="card" style={section}>
        <p style={h2}>1 · Maç durumu: <span style={{ color: 'var(--brand)' }}>{STATUS_LABELS[status] || status}</span></p>
        {NEXT_STEP[status] && (
          <p style={{ fontSize: 13, color: '#E2E2F0', background: '#0A0A12', borderLeft: '3px solid var(--brand)', padding: '8px 12px', borderRadius: 6, marginBottom: 12 }}>
            <b style={{ color: 'var(--brand)' }}>Sıradaki adım:</b> {NEXT_STEP[status]}
          </p>
        )}
        {matchState?.disputeWindowEndsAt && matchState.status === 'FINALIZED' && (
          <p style={{ fontSize: 12, color: '#F6C400', marginBottom: 10 }}>
            ⚠ İtiraz penceresi {new Date(matchState.disputeWindowEndsAt).toLocaleString('tr-TR')} tarihine kadar açık — bu tarihten önce ödül/wallet akışına bağlanmamalı.
          </p>
        )}
        {unresolved.length > 0 && (
          <p style={{ fontSize: 12, color: '#FF3B6B', marginBottom: 10 }}>
            ⚠ {unresolved.length} takımın sırası girilmedi, bu yüzden kesinleştirilemez: {unresolved.map(t => t.teamName).join(', ')}. Sıraları &quot;Maç ve Takımlar → Puan girişi&quot;nden girin.
          </p>
        )}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          {can('start') && (
            <button className="btn-primary" style={btnSm} disabled={!!lockedByOther} onClick={() => runMatchAction('start', {}, 'Maç canlıya alındı')}>Başlat</button>
          )}
          {can('pause') && (
            <button className="btn-secondary" style={btnSm} disabled={!!lockedByOther} onClick={() => runMatchAction('pause', {}, 'Maç duraklatıldı')}>Duraklat</button>
          )}
          {can('resume') && (
            <button className="btn-primary" style={btnSm} disabled={!!lockedByOther} onClick={() => runMatchAction('resume', {}, 'Maç devam ediyor')}>Devam ettir</button>
          )}
          {can('end') && (
            <button className="btn-secondary" style={btnSm} disabled={!!lockedByOther} title="Canlı veri alımını durdurur, maçı incelemeye hazırlar" onClick={() => {
              if (status === 'PENDING' && !window.confirm('Maç hiç başlatılmadı. Sonuçları elle girmek için bitirilsin mi?')) return
              runMatchAction('end', {}, 'Maç bitirildi')
            }}>Bitir</button>
          )}
          {can('review') && (
            <button className="btn-secondary" style={btnSm} disabled={!!lockedByOther} title="Sonuçları kontrol aşamasına alır" onClick={() => runMatchAction('review', {}, 'Maç incelemeye alındı')}>İncelemeye al</button>
          )}
          {can('reopen') && (
            <button className="btn-secondary" style={btnSm} disabled={!!lockedByOther} onClick={() => runMatchAction('reopen', {}, 'İnceleme kapatıldı')}>İncelemeden çık</button>
          )}
          {can('finalize') && (
            <button className="btn-primary" style={btnSm} disabled={!!lockedByOther} title="Sonuçları kesinleştirir ve genel sıralamaya işler (sonradan da düzeltilebilir)" onClick={() => runMatchAction('finalize', {}, 'Sonuçlar kesinleştirildi')}>Kesinleştir</button>
          )}
          {can('recalculate') && (
            <button className="btn-secondary" style={btnSm} disabled={!!lockedByOther} onClick={() => runMatchAction('recalculate', {}, 'Puanlar yeniden hesaplandı')}>Puanları yeniden hesapla</button>
          )}
          {can('rollback') && (
            <>
              <input className="input" aria-label="Geri alma sebebi" placeholder="Geri alma sebebi (zorunlu)" style={{ width: 220 }} value={rollbackReason} onChange={e => setRollbackReason(e.target.value)} />
              <button className="btn-secondary" style={{ ...btnSm, color: '#FF3B6B' }} disabled={!!lockedByOther} onClick={() => {
                if (!rollbackReason.trim()) return window.alert('Geri alma sebebi zorunlu')
                if (!window.confirm(`Kesinleşmiş sonuç geri alınacak (sebep: "${rollbackReason}"). Takım puanları düşülür. Emin misiniz?`)) return
                runMatchAction('rollback', { reason: rollbackReason }, 'Kesinleştirme geri alındı').then(() => setRollbackReason(''))
              }}>Kesinleştirmeyi geri al</button>
            </>
          )}
          {status === 'FINALIZED' && (
            <span style={{ fontSize: 12, color: '#8A8A94' }}>Skor kilitli değil — düzeltmeler genel sıralamaya ve site toplamlarına kendiliğinden yansır.</span>
          )}
        </div>
      </div>
    </>
  )
}

