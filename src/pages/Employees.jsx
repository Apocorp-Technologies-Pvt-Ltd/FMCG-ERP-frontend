// pages/Employees.jsx — staff money can be sent to (not app logins). Money sent to a staff member's account is
// tracked under "money with staff" (Payments page) until they hand it to the owner, the same as a driver. Owner only.
import { useState } from 'react'
import { useAuth } from '../app/auth'
import { Button, Card, DataTable, ErrorNote, Input, Modal, PageHead, Switch, useLoad, useToast } from '../app/ui'
import { get, patch, post } from '../lib/api'
import { digits } from '../lib/format'

function EditModal({ item, onClose, onSaved }) {
  const isNew = !item.id
  const [f, setF] = useState({ name: '', mobile: '', note: '', is_active: true, ...item })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const save = async () => {
    setBusy(true)
    setError(null)
    try {
      const saved = isNew ? await post('/employees/', f) : await patch(`/employees/${item.id}/`, f)
      onSaved(saved)
    } catch (e) {
      setError(e)
      setBusy(false)
    }
  }
  const ready = f.name.trim().length > 0
  return (
    <Modal title={`${isNew ? 'New' : 'Change'} staff member`} size="small" onClose={onClose} busy={busy} footer={<>
      <Button onClick={onClose} disabled={busy}>Cancel</Button>
      <Button kind="primary" busy={busy} disabled={!ready} onClick={save}>Save</Button>
    </>}>
      <div className="stack" style={{ gap: 22, paddingTop: 8 }}>
        <Input label="Staff name" required value={f.name} onChange={(e) => setF((x) => ({ ...x, name: e.target.value }))}
          error={error?.errors?.name} />
        <Input label="Mobile number" inputMode="numeric" value={f.mobile} onChange={(e) => setF((x) => ({ ...x, mobile: digits(e.target.value) }))}
          error={error?.errors?.mobile} hint="Optional." />
        <Input label="Account / UPI note" value={f.note} onChange={(e) => setF((x) => ({ ...x, note: e.target.value }))}
          error={error?.errors?.note} hint="Optional — e.g. the GPay number or bank account money is sent to." />
        {!isNew && <Switch checked={f.is_active} onChange={(v) => setF((x) => ({ ...x, is_active: v }))} label={f.is_active ? 'In use' : 'Switched off'} />}
        {error && !Object.keys(error.errors || {}).length && <ErrorNote error={error} />}
      </div>
    </Modal>
  )
}

export default function Employees() {
  const { can } = useAuth()
  const mayChange = can('masters.change_employee')
  const toast = useToast()
  const employees = useLoad(() => get('/employees/'), [])
  const [editing, setEditing] = useState(null)

  const saved = (item) => {
    employees.setData((rows) => (rows?.some((r) => r.id === item.id) ? rows.map((r) => (r.id === item.id ? item : r)) : [...(rows || []), item]))
    setEditing(null)
    toast('Saved.')
  }
  const status = (r) => <span className={`badge s-${r.is_active ? 'on' : 'off'}`}>{r.is_active ? 'In use' : 'Off'}</span>

  return (
    <div>
      <PageHead title="Employees" eyebrow="Setup"
        sub="Staff whose account a customer may send money to. It shows as money with them on the Payments page until they hand it over." />
      <Card title="Staff" pad={false}
        actions={mayChange && <Button size="sm" kind="primary" icon="plus" onClick={() => setEditing({})}>Add staff</Button>}>
        {employees.error && <div className="card-body"><ErrorNote error={employees.error} /></div>}
        <DataTable loading={employees.loading} rows={employees.data}
          onRow={mayChange ? (r) => setEditing(r) : undefined} rowClass={(r) => (r.is_active ? '' : 'is-off')}
          empty="No staff yet. Add the people whose account customers sometimes pay into." columns={[
            { key: 'name', label: 'Name', render: (r) => <b>{r.name}</b> },
            { key: 'mobile', label: 'Mobile', render: (r) => (r.mobile ? <span className="mono">{r.mobile}</span> : '—') },
            { key: 'note', label: 'Account / UPI note', render: (r) => r.note || '—' },
            { key: 'is_active', label: 'Status', render: status },
          ]} />
      </Card>
      {editing && <EditModal item={editing} onClose={() => setEditing(null)} onSaved={saved} />}
    </div>
  )
}
