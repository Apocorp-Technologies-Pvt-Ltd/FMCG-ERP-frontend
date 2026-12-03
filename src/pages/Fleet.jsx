// pages/Fleet.jsx — the driver list and the vehicle list (spec 5.1, screen 8, owner only).
import { useState } from 'react'
import { useAuth } from '../app/auth'
import { Button, Card, DataTable, ErrorNote, Input, Modal, PageHead, Switch, useLoad, useToast } from '../app/ui'
import { get, patch, post } from '../lib/api'
import { digits } from '../lib/format'

function EditModal({ kind, item, onClose, onSaved }) {
  const isDriver = kind === 'driver'
  const isNew = !item.id
  const [f, setF] = useState(isDriver ? { name: '', mobile: '', is_active: true, ...item } : { number: '', description: '', is_active: true, ...item })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const path = isDriver ? '/drivers/' : '/vehicles/'
  const save = async () => {
    setBusy(true)
    setError(null)
    try {
      const saved = isNew ? await post(path, f) : await patch(`${path}${item.id}/`, f)
      onSaved(saved)
    } catch (e) {
      setError(e)
      setBusy(false)
    }
  }
  const ready = isDriver ? f.name.trim() && f.mobile.length === 10 : f.number.trim().length >= 4
  return (
    <Modal title={`${isNew ? 'New' : 'Change'} ${isDriver ? 'driver' : 'vehicle'}`} size="small" onClose={onClose} busy={busy} footer={<>
      <Button onClick={onClose} disabled={busy}>Cancel</Button>
      <Button kind="primary" busy={busy} disabled={!ready} onClick={save}>Save</Button>
    </>}>
      <div className="stack" style={{ gap: 22, paddingTop: 8 }}>
        {isDriver ? <>
          <Input label="Driver name" required value={f.name} onChange={(e) => setF((x) => ({ ...x, name: e.target.value }))} error={error?.errors?.name} />
          <Input label="Mobile number" required inputMode="numeric" value={f.mobile} onChange={(e) => setF((x) => ({ ...x, mobile: digits(e.target.value) }))}
            error={error?.errors?.mobile} hint="Printed on the challan and trip sheet." />
        </> : <>
          <Input label="Vehicle number" required value={f.number} onChange={(e) => setF((x) => ({ ...x, number: e.target.value.toUpperCase() }))}
            error={error?.errors?.number} placeholder="MH12AB1234" />
          <Input label="Description" value={f.description} onChange={(e) => setF((x) => ({ ...x, description: e.target.value }))} placeholder="e.g. Tata Ace with freezer box" />
        </>}
        {!isNew && <Switch checked={f.is_active} onChange={(v) => setF((x) => ({ ...x, is_active: v }))} label={f.is_active ? 'In use' : 'Switched off'} />}
        {error && !Object.keys(error.errors || {}).length && <ErrorNote error={error} />}
      </div>
    </Modal>
  )
}

export default function Fleet() {
  const { can } = useAuth()
  const mayDrivers = can('masters.change_driver')
  const mayVehicles = can('masters.change_vehicle')
  const toast = useToast()
  const drivers = useLoad(() => get('/drivers/'), [])
  const vehicles = useLoad(() => get('/vehicles/'), [])
  const [editing, setEditing] = useState(null)        // { kind, item }

  const saved = (kind, item) => {
    const list = kind === 'driver' ? drivers : vehicles
    list.setData((rows) => (rows?.some((r) => r.id === item.id) ? rows.map((r) => (r.id === item.id ? item : r)) : [...(rows || []), item]))
    setEditing(null)
    toast('Saved.')
  }
  const status = (r) => <span className={`badge s-${r.is_active ? 'on' : 'off'}`}>{r.is_active ? 'In use' : 'Off'}</span>

  return (
    <div>
      <PageHead title="Drivers & vehicles" sub="Drivers do not sign in — they work from the printed challan and trip sheet." eyebrow="Setup" />
      <div className="grid-2">
        <Card title="Drivers" pad={false} actions={mayDrivers && <Button size="sm" kind="primary" icon="plus" onClick={() => setEditing({ kind: 'driver', item: {} })}>Add driver</Button>}>
          {drivers.error && <div className="card-body"><ErrorNote error={drivers.error} /></div>}
          <DataTable loading={drivers.loading} rows={drivers.data} onRow={mayDrivers ? (r) => setEditing({ kind: 'driver', item: r }) : undefined} rowClass={(r) => (r.is_active ? '' : 'is-off')}
            empty="No drivers yet." columns={[
              { key: 'name', label: 'Name', render: (r) => <b>{r.name}</b> },
              { key: 'mobile', label: 'Mobile', render: (r) => <span className="mono">{r.mobile}</span> },
              { key: 'is_active', label: 'Status', render: status },
            ]} />
        </Card>
        <Card title="Vehicles" pad={false} actions={mayVehicles && <Button size="sm" kind="primary" icon="plus" onClick={() => setEditing({ kind: 'vehicle', item: {} })}>Add vehicle</Button>}>
          {vehicles.error && <div className="card-body"><ErrorNote error={vehicles.error} /></div>}
          <DataTable loading={vehicles.loading} rows={vehicles.data} onRow={mayVehicles ? (r) => setEditing({ kind: 'vehicle', item: r }) : undefined} rowClass={(r) => (r.is_active ? '' : 'is-off')}
            empty="No vehicles yet." columns={[
              { key: 'number', label: 'Number', render: (r) => <span className="code">{r.number}</span> },
              { key: 'description', label: 'Description', render: (r) => r.description || '—' },
              { key: 'is_active', label: 'Status', render: status },
            ]} />
        </Card>
      </div>
      {editing && <EditModal kind={editing.kind} item={editing.item} onClose={() => setEditing(null)} onSaved={(item) => saved(editing.kind, item)} />}
    </div>
  )
}
