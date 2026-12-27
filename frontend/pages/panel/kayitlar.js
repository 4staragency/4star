import { useCallback, useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import PanelLayout from '../../components/layout/PanelLayout'
import usePanelGuard from '../../hooks/usePanelGuard'
import api, { MANAGER_ROLES } from '../../lib/api'
import { Empty, errMsg, fmtDate } from '../../components/panel/ui'

const PAGE = 100

export default function Kayitlar() {
  const user = usePanelGuard(MANAGER_ROLES)
  const [rows, setRows] = useState(null)
  const [more, setMore] = useState(false)
  const [q, setQ] = useState('')

  const load = useCallback(async (before) => {
    try {
      const r = await api.get('/manage/audit-log', { params: { limit: PAGE, before } })
      const got = r.data.rows || []
      setRows((prev) => (before ? [...(prev || []), ...got] : got))
      setMore(got.length === PAGE)
    } catch (e) { toast.error(errMsg(e, 'Kayıtlar yüklenemedi')); setRows((p) => p || []) }
  }, [])
  useEffect(() => { if (user) load() }, [user, load])

  if (!user) return null
  const needle = q.trim().toLocaleLowerCase('tr')
  const shown = (rows || []).filter((r) => !needle || `${r.action} ${r.detail || ''} ${r.admin?.username || ''}`.toLocaleLowerCase('tr').includes(needle))

  return (
    <PanelLayout user={user} title="İşlem kayıtları">
      <p className="wos-muted" style={{ marginBottom: 14 }}>Kim, ne zaman, ne yaptı: girişler, hesap/turnuva değişiklikleri ve yayın işlemleri. Kayıtlar panelden silinemez.</p>
      <input className="input" placeholder="Kayıtlarda ara (kişi, işlem, ayrıntı)" value={q} onChange={(e) => setQ(e.target.value)} style={{ maxWidth: 360, marginBottom: 14 }} />
      {rows === null ? <p className="wos-muted">Yükleniyor…</p> : shown.length === 0 ? <Empty>Kayıt yok.</Empty> : (
        <div className="card" style={{ overflowX: 'auto' }}>
          <table className="wos-table">
            <thead><tr><th>Zaman</th><th>Kişi</th><th>İşlem</th><th>Ayrıntı</th><th>IP</th></tr></thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.id}>
                  <td style={{ whiteSpace: 'nowrap' }}>{fmtDate(r.createdAt, true)}</td>
                  <td>{r.admin?.username || 'sistem'}</td>
                  <td style={{ fontFamily: 'monospace', fontSize: 12 }}>{r.action}</td>
                  <td style={{ color: '#C9CDD6' }}>{r.detail || '—'}</td>
                  <td style={{ fontFamily: 'monospace', fontSize: 12, color: '#8A91A0' }}>{r.ip || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {more && !needle && <div style={{ textAlign: 'center', marginTop: 14 }}><button className="btn-secondary" onClick={() => load(rows[rows.length - 1]?.createdAt)}>Daha eski kayıtlar</button></div>}
    </PanelLayout>
  )
}
