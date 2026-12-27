import { useState, useEffect, useCallback } from 'react'
import Link from 'next/link'
import api from '../../lib/api'
import toast from 'react-hot-toast'
import { btnSm, section, h2 } from './styles'
import { keepText } from '../../lib/autoTranslateDom' // 2026-11-29 — çevrilmeyecek değerler

const PERMISSION_LABEL = {
  'broadcast.view': 'Görüntüle',
  'broadcast.control_scene': 'Sahne kontrolü',
  'broadcast.edit_score': 'Skor düzenle',
  'broadcast.finalize_match': 'Kesinleştir / geri al',
  'broadcast.manage_assets': 'Tema ve görseller',
  'broadcast.manage_sponsors': 'Sponsorlar',
  'broadcast.view_logs': 'Kayıtları görüntüle',
  'broadcast.obs_token_generate': 'OBS linki üret',
  'broadcast.manage_data_source': 'Veri kaynağı',
  'broadcast.obs_bridge_manage': 'OBS köprüsü',
  'broadcast.match_create': 'Maç oluştur',
  'broadcast.match_start': 'Maç başlat',
  'broadcast.match_pause': 'Maç duraklat / devam',
  'broadcast.match_end': 'Maç bitir',
  'broadcast.lobby_manage': 'Kadro ve lobi',
  'broadcast.lock_manage': 'Operatör kilidi',
  'broadcast.replay_manage': 'Tekrar (replay)',
  'broadcast.manage_notifications': 'Bildirim ayarları',
  'broadcast.device_manage': 'Masaüstü cihazları',
}

// 2026-12-22 (A6) — operatör ekibi: hazır görev şablonları. Şablon seçmek kişinin TÜM yetkilerini
// o listeyle değiştirir (sunucu PUT tam liste). İnce ayar için tablo hâlâ duruyor.
const PRESETS = [
  { key: 'director', label: 'Yayın yönetmeni', desc: 'Sahne, maç akışı, tekrar, OBS linkleri — puan girmez.',
    perms: ['broadcast.view', 'broadcast.control_scene', 'broadcast.match_start', 'broadcast.match_pause', 'broadcast.match_end', 'broadcast.replay_manage', 'broadcast.obs_token_generate', 'broadcast.lock_manage'] },
  { key: 'score', label: 'Skorcu', desc: 'Kill ve sıra girer, kontrol eder, kesinleştirir.',
    perms: ['broadcast.view', 'broadcast.edit_score', 'broadcast.finalize_match', 'broadcast.lock_manage', 'broadcast.view_logs'] },
  { key: 'lobby', label: 'Lobi sorumlusu', desc: 'Maç açar, takım/oyuncu/slot düzenler.',
    perms: ['broadcast.view', 'broadcast.match_create', 'broadcast.lobby_manage'] },
  { key: 'design', label: 'Tasarım ve sponsor', desc: 'Tema, görseller, sponsorlar, ekran yazıları.',
    perms: ['broadcast.view', 'broadcast.manage_assets', 'broadcast.manage_sponsors'] },
  { key: 'viewer', label: 'Yalnız izleyici', desc: 'Paneli görür, hiçbir şeyi değiştiremez.', perms: ['broadcast.view'] },
]
const presetOf = (perms) => {
  const s = [...(perms || [])].sort().join('|')
  return PRESETS.find((p) => [...p.perms].sort().join('|') === s)?.key || (perms?.length ? 'custom' : 'none')
}

// Org üyelerine (site rolü USER) yayın paneli yetkisi verilir. Platform personeli zaten tam erişimlidir.
export default function PermissionsPanel({ organizationId }) {
  const [members, setMembers] = useState([])
  const [availablePermissions, setAvailablePermissions] = useState([])
  const [operators, setOperators] = useState(null)
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState({})
  const [showGrid, setShowGrid] = useState(false)

  const fetchMembers = useCallback(async () => {
    if (!organizationId) return
    setLoading(true)
    try {
      const r = await api.get(`/broadcast/organizations/${organizationId}/broadcast-permissions`)
      setMembers(r.data.members || [])
      setAvailablePermissions(r.data.availablePermissions || [])
      setOperators(r.data.operators || null)
    } catch { /* organizasyon yoksa/erişim yoksa panel sessizce boş kalır */ }
    setLoading(false)
  }, [organizationId])

  useEffect(() => { fetchMembers() }, [fetchMembers])

  const savePerms = async (member, next) => {
    setSaving((s) => ({ ...s, [member.userId]: true }))
    try {
      await api.put(`/broadcast/organizations/${organizationId}/broadcast-permissions/${member.userId}`, { permissions: next })
      setMembers((ms) => ms.map((m) => (m.userId === member.userId ? { ...m, permissions: next } : m)))
      fetchMembers()
    } catch (e) { toast.error(e.response?.data?.message || 'Kaydedilemedi') }
    setSaving((s) => ({ ...s, [member.userId]: false }))
  }
  const togglePermission = (member, permission) => {
    const current = member.permissions || []
    savePerms(member, current.includes(permission) ? current.filter((p) => p !== permission) : [...current, permission])
  }
  const applyPreset = (member, key) => {
    if (key === 'custom') { setShowGrid(true); return }
    savePerms(member, key === 'none' ? [] : PRESETS.find((p) => p.key === key).perms)
  }

  if (!organizationId) return null
  const full = operators?.limit != null && operators.used >= operators.limit

  return (
    <div className="card" style={section}>
      <p style={h2}>Operatör ekibi</p>
      <p style={{ fontSize: 12, color: '#9999BB', marginBottom: 10, lineHeight: 1.6 }}>
        Organizasyon üyelerinize görev verin: şablon seçince kişinin yayın paneli yetkileri o göreve göre ayarlanır. Yeni kişi eklemek için önce organizasyona üye yapın.
        Platform personeli zaten tam erişimlidir.
      </p>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginBottom: 12 }}>
        {operators && (
          <span style={{ fontSize: 12, padding: '4px 10px', borderRadius: 12, background: full ? 'rgba(246,196,0,0.12)' : '#181716', border: `1px solid ${full ? '#F6C400' : '#2C2B2A'}`, color: '#E2E2F0' }}>
            Panel kullanıcısı: {operators.used}{operators.limit != null ? ` / ${operators.limit}` : ' (sınırsız)'}
          </span>
        )}
        <Link href="/panel/kullanicilar" className="btn-secondary" style={{ ...btnSm, textDecoration: 'none' }}>Ekip hesabı aç</Link>
      </div>

      {loading && <p style={{ fontSize: 12, color: '#8E8EA8' }}>Yükleniyor...</p>}
      {!loading && members.length === 0 && <p style={{ fontSize: 12, color: '#8E8EA8' }}>Bu organizasyonda üye yok.</p>}

      <div style={{ display: 'grid', gap: 8 }}>
        {members.map((m) => {
          const staff = m.role !== 'USER'
          const cur = presetOf(m.permissions)
          const desc = PRESETS.find((p) => p.key === cur)?.desc
          return (
            <div key={m.userId} style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', padding: '10px 12px', borderRadius: 8, background: '#0D0D14', border: '1px solid #2C2B2A', opacity: saving[m.userId] ? 0.5 : 1 }}>
              <div style={{ flex: 1, minWidth: 180 }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: '#E2E2F0' }}><span data-username="1">{keepText(m.username)}</span></div>
                <div style={{ fontSize: 11, color: '#8E8EA8' }}>{staff ? 'Platform personeli — tam erişimli' : (cur === 'custom' ? `Özel: ${(m.permissions || []).map((p) => PERMISSION_LABEL[p] || p).join(', ')}` : desc || 'Yetkisi yok')}</div>
              </div>
              <select className="input" disabled={staff || saving[m.userId]} value={staff ? 'staff' : cur} onChange={(e) => applyPreset(m, e.target.value)} style={{ width: 200 }}>
                {staff && <option value="staff">Tam erişim</option>}
                <option value="none">Yetki yok</option>
                {PRESETS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
                <option value="custom">Özel (tablodan)</option>
              </select>
            </div>
          )
        })}
      </div>

      <button type="button" className="btn-secondary" style={{ ...btnSm, marginTop: 12 }} onClick={() => setShowGrid((v) => !v)}>{showGrid ? 'Ayrıntılı tabloyu gizle' : 'Ayrıntılı yetki tablosu'}</button>
      {showGrid && (
        <div style={{ overflowX: 'auto', marginTop: 10 }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
            <thead>
              <tr style={{ color: '#8E8EA8', textAlign: 'left' }}>
                <th style={{ padding: '6px 8px' }}>Üye</th>
                {availablePermissions.map((p) => <th key={p} style={{ padding: '6px 8px', whiteSpace: 'nowrap' }}>{PERMISSION_LABEL[p] || p}</th>)}
              </tr>
            </thead>
            <tbody>
              {members.map((m) => (
                <tr key={m.userId} style={{ borderTop: '1px solid #242322', opacity: saving[m.userId] ? 0.5 : 1 }}>
                  <td style={{ padding: '6px 8px', color: '#E2E2F0' }}><span data-username="1">{keepText(m.username)}</span></td>
                  {availablePermissions.map((p) => (
                    <td key={p} style={{ padding: '6px 8px', textAlign: 'center' }}>
                      <input type="checkbox" disabled={m.role !== 'USER' || saving[m.userId]} checked={m.role !== 'USER' || (m.permissions || []).includes(p)} onChange={() => togglePermission(m, p)} title={m.role !== 'USER' ? 'Bu rol zaten tam erişimli' : ''} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <button className="btn-secondary" style={{ ...btnSm, marginTop: 12, marginLeft: 8 }} onClick={fetchMembers}>Yenile</button>
    </div>
  )
}
