import { useState, useEffect, useCallback } from 'react'
import api from '../../lib/api'
import toast from 'react-hot-toast'
import { btnSm, label, section, h2 } from './styles'

// Faz A (yayın motoru v2 şartnamesi bölüm 16/18) — BroadcastScoreRule daha önce hiçbir
// admin UI'dan yönetilemiyordu (backend'de sadece varsayılan değerlerle
// okunuyordu). Bu panel killPoint/yer puanları/assist-hasar oranları/tie-break
// sırasını gerçekten yapılandırılabilir yapar.
// 2026-12-14 — seçenek listesi sunucudan gelir (10 kural); sunucu cevap vermezse
// eski 4 kural yedek olarak kullanılır.
const FALLBACK_TIE_BREAK_LABELS = {
  totalPoints: 'Toplam Puan',
  totalWins: 'Toplam Galibiyet (WWCD)',
  totalKills: 'Toplam Kill',
  bestPlacement: 'En İyi Yer',
}

export default function ScoreRulePanel({ tournamentId }) {
  const [form, setForm] = useState({ killPoint: 1, assistPoint: 0, damagePointsPerHundred: 0, placementPoints: {} })
  const [tieBreakers, setTieBreakers] = useState(['totalPoints', 'totalWins', 'totalKills', 'bestPlacement'])
  const [placementText, setPlacementText] = useState('')
  const [tieLabels, setTieLabels] = useState(FALLBACK_TIE_BREAK_LABELS)
  const [addCriterion, setAddCriterion] = useState('')
  // 2026-12-15 (d1/d2/a2)
  const [templates, setTemplates] = useState([])
  const [templateKey, setTemplateKey] = useState('')
  const [smashTarget, setSmashTarget] = useState('')
  const [autoElim, setAutoElim] = useState(false)

  useEffect(() => {
    if (!tournamentId) return
    api.get(`/broadcast/tournaments/${tournamentId}/score-rule/templates`).then(r => setTemplates(r.data.templates || [])).catch(() => {})
  }, [tournamentId])

  const applyTemplate = async (key) => {
    const t = templates.find(x => x.key === key)
    if (!t) return
    if (!window.confirm(`"${t.name}" şablonu uygulansın mı?\n${t.desc}\n\nKill ve sıra puanları değişir, maç puanları yeniden hesaplanır (kesinleşmiş maçların site toplamı değişmez).`)) return
    try {
      await api.post(`/broadcast/tournaments/${tournamentId}/score-rule/template`, { key })
      toast.success('Şablon uygulandı')
      fetchRule()
    } catch (e) { toast.error(e.response?.data?.message || 'Hata') }
  }

  const fetchRule = useCallback(async () => {
    if (!tournamentId) return
    try {
      const r = await api.get(`/broadcast/tournaments/${tournamentId}/score-rule`)
      if (Array.isArray(r.data.tieBreakOptions) && r.data.tieBreakOptions.length) {
        setTieLabels(Object.fromEntries(r.data.tieBreakOptions.map(o => [o.key, o.label])))
      }
      const sr = r.data.scoreRule
      if (sr) {
        setForm({ killPoint: sr.killPoint, assistPoint: sr.assistPoint, damagePointsPerHundred: sr.damagePointsPerHundred, placementPoints: sr.placementPoints })
        setTieBreakers(sr.tieBreakers?.length ? sr.tieBreakers : ['totalPoints', 'totalWins', 'totalKills', 'bestPlacement'])
        setPlacementText(Object.entries(sr.placementPoints || {}).map(([k, v]) => `${k}:${v}`).join(', '))
        setSmashTarget(sr.smashPointTarget ? String(sr.smashPointTarget) : '')
        setAutoElim(!!sr.autoEliminationOrder)
        setTemplateKey(sr.templateKey || '')
      }
    } catch (e) {}
  }, [tournamentId])

  useEffect(() => { fetchRule() }, [fetchRule])

  const moveTieBreaker = (index, dir) => {
    setTieBreakers((arr) => {
      const next = [...arr]
      const target = index + dir
      if (target < 0 || target >= next.length) return arr
      ;[next[index], next[target]] = [next[target], next[index]]
      return next
    })
  }
  const removeTieBreaker = (c) => setTieBreakers(arr => (arr.length > 1 ? arr.filter(x => x !== c) : arr))
  const unusedCriteria = Object.keys(tieLabels).filter(k => !tieBreakers.includes(k))

  const save = async () => {
    const placementPoints = {}
    placementText.split(',').forEach((pair) => {
      const [k, v] = pair.split(':').map((s) => s.trim())
      if (k && v && !Number.isNaN(parseInt(v))) placementPoints[k] = parseInt(v)
    })
    try {
      await api.put(`/broadcast/tournaments/${tournamentId}/score-rule`, {
        killPoint: parseInt(form.killPoint) || 0,
        assistPoint: parseInt(form.assistPoint) || 0,
        damagePointsPerHundred: parseInt(form.damagePointsPerHundred) || 0,
        placementPoints,
        tieBreakers,
        smashPointTarget: smashTarget.trim() === '' ? null : parseInt(smashTarget),
        autoEliminationOrder: autoElim,
      })
      toast.success('Skor kuralı kaydedildi')
      fetchRule()
    } catch (e) { toast.error(e.response?.data?.message || 'Hata') }
  }

  if (!tournamentId) return null

  return (
    <div className="card" style={section}>
      <p style={h2}>Skor Kuralı</p>
      {templates.length > 0 && (
        <div style={{ marginBottom: 12 }}>
          <label style={label}>Hazır şablon (tek tıkla kill + sıra puanları)</label>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {templates.map(t => (
              <button key={t.key} type="button" data-score-template={t.key} title={t.desc} className={templateKey === t.key ? 'btn-primary' : 'btn-secondary'} style={btnSm} onClick={() => applyTemplate(t.key)}>{t.name}</button>
            ))}
          </div>
          {templateKey && <p style={{ fontSize: 11, color: '#8E8EA8', marginTop: 4 }}>{templates.find(t => t.key === templateKey)?.desc}</p>}
        </div>
      )}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end', marginBottom: 10 }}>
        <div><label style={label}>Kill Puanı</label><input className="input" type="number" style={{ width: 90 }} value={form.killPoint} onChange={e => setForm(f => ({ ...f, killPoint: e.target.value }))} /></div>
        <div><label style={label}>Assist Puanı</label><input className="input" type="number" style={{ width: 90 }} value={form.assistPoint} onChange={e => setForm(f => ({ ...f, assistPoint: e.target.value }))} /></div>
        <div><label style={label}>Her 100 Hasar İçin Puan</label><input className="input" type="number" style={{ width: 90 }} value={form.damagePointsPerHundred} onChange={e => setForm(f => ({ ...f, damagePointsPerHundred: e.target.value }))} /></div>
      </div>
      <div style={{ marginBottom: 10 }}>
        <label style={label}>Yer Puanları (yer:puan, virgülle — ör. 1:10, 2:6, 3:5)</label>
        <input className="input" style={{ width: '100%' }} value={placementText} onChange={e => setPlacementText(e.target.value)} />
      </div>
      <div style={{ marginBottom: 12 }}>
        <label style={label}>Tie-Break Sırası (ilk kriter önce karşılaştırılır)</label>
        <div style={{ display: 'grid', gap: 4 }}>
          {tieBreakers.map((c, i) => (
            <div key={c} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12, color: '#9999BB', background: '#0D0D14', padding: '6px 10px', borderRadius: 6 }}>
              <span>{i + 1}. {tieLabels[c] || c}</span>
              <span style={{ display: 'flex', gap: 4 }}>
                <button className="btn-secondary" aria-label="Yukarı taşı" style={{ ...btnSm, padding: '2px 8px' }} disabled={i === 0} onClick={() => moveTieBreaker(i, -1)}>↑</button>
                <button className="btn-secondary" aria-label="Aşağı taşı" style={{ ...btnSm, padding: '2px 8px' }} disabled={i === tieBreakers.length - 1} onClick={() => moveTieBreaker(i, 1)}>↓</button>
                <button className="btn-secondary" aria-label="Kuralı çıkar" style={{ ...btnSm, padding: '2px 8px' }} disabled={tieBreakers.length <= 1} onClick={() => removeTieBreaker(c)}>✕</button>
              </span>
            </div>
          ))}
        </div>
        {unusedCriteria.length > 0 && (
          <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
            <select className="input" aria-label="Eklenecek beraberlik kuralı" style={{ flex: 1, maxWidth: 260 }} value={addCriterion} onChange={e => setAddCriterion(e.target.value)}>
              <option value="">— kural ekle —</option>
              {unusedCriteria.map(k => <option key={k} value={k}>{tieLabels[k]}</option>)}
            </select>
            <button className="btn-secondary" style={btnSm} disabled={!addCriterion} onClick={() => { setTieBreakers(a => [...a, addCriterion]); setAddCriterion('') }}>Ekle</button>
          </div>
        )}
        <p style={{ fontSize: 11, color: '#8E8EA8', marginTop: 6 }}>Eşit puanlı takımların hangi kuralla ayrıldığı Genel Sıralama ekranında yazılır.</p>
      </div>
      <div style={{ display: 'grid', gap: 10, marginBottom: 12, padding: 10, background: '#0D0D14', borderRadius: 8 }}>
        <div>
          <label style={label}>Smash point hedefi (boş = kapalı)</label>
          <input className="input" type="number" min="1" data-smash-target style={{ width: 120 }} value={smashTarget} placeholder="ör. 80" onChange={e => setSmashTarget(e.target.value)} />
          <p style={{ fontSize: 11, color: '#8E8EA8', marginTop: 4 }}>Toplam puanı bu hedefe ulaşan takım &quot;SMASH POINT&quot; olur; SONRAKİ maçlardan birini kazanırsa şampiyondur. Hedefe ulaştığı maçı kazanması sayılmaz. Canlı ekranda ve sıralamada gösterilir.</p>
        </div>
        <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 12, color: '#CFCFE0' }}>
          <input type="checkbox" data-auto-elim checked={autoElim} onChange={e => setAutoElim(e.target.checked)} />
          <span>Eleme sırası otomatik: takımın son oyuncusu da öldüğünde en kötü boş sıra (16, 15, …) kendiliğinden yazılır; tek takım kalınca o 1. olur. Yanlışsa Puan düzenleme&apos;den düzeltilir.</span>
        </label>
      </div>
      <button className="btn-primary" style={btnSm} onClick={save}>Skor Kuralını Kaydet</button>
    </div>
  )
}
