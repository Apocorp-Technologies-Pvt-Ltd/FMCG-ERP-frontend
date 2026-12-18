// pages/Products.jsx — the plain mix and flavours with their default rates (spec 2.2, owner only).
import { useState } from 'react'
import { useAuth } from '../app/auth'
import { BannerButton, Card, DataTable, ErrorNote, Input, Modal, PageHead, Segmented, Select, Switch, Button, useLoad, useToast } from '../app/ui'
import { get, patch, post } from '../lib/api'
import { amount, decimalInput, qty } from '../lib/format'

function ProductModal({ product, onClose, onSaved }) {
  const { company, meta } = useAuth()
  const isNew = !product.id
  const [f, setF] = useState({ name: '', short_name: '', kind: 'flavour', unit: 'L', pack_size: '', default_rate: '', hsn: '', returnable_can: true, is_active: true,
    ...product, gst_rate: product.gst_rate == null ? '' : qty(product.gst_rate) })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }))
  const err = (k) => error?.errors?.[k]

  const save = async () => {
    setBusy(true)
    setError(null)
    const body = { name: f.name, short_name: f.short_name || '', kind: f.kind, unit: f.unit, pack_size: f.pack_size, default_rate: f.default_rate, hsn: f.hsn,
      gst_rate: f.gst_rate === '' ? null : f.gst_rate, returnable_can: f.unit === 'L' && f.returnable_can, is_active: f.is_active }
    try {
      const saved = isNew ? await post('/products/', body) : await patch(`/products/${product.id}/`, body)
      onSaved(saved, isNew)
    } catch (e) {
      setError(e)
      setBusy(false)
    }
  }

  return (
    <Modal title={isNew ? 'New product' : `Change ${product.name}`} sub="Shown as a tile on the order screen" onClose={onClose} busy={busy} footer={<>
      <Button onClick={onClose} disabled={busy}>Cancel</Button>
      <Button kind="primary" busy={busy} disabled={!f.name.trim() || !(Number(f.default_rate) > 0)} onClick={save}>Save product</Button>
    </>}>
      <div className="stack">
        <Segmented ariaLabel="Type" value={f.kind} onChange={(v) => set('kind', v)} options={meta?.product_kinds || []} />
        <div className="form-grid">
          <Input label="Product / flavour name" required value={f.name} onChange={(e) => set('name', e.target.value)} error={err('name')} fieldClass="span-2" />
          <Input label="Short name (delivery sheet column)" value={f.short_name || ''} error={err('short_name')} maxLength={6}
            placeholder={(f.name.trim().split(/\s+/)[0] || 'e.g. VAN').slice(0, 5).toUpperCase()}
            onChange={(e) => set('short_name', e.target.value.replace(/[^\p{L}\p{N}]/gu, '').toUpperCase().slice(0, 6))}
            hint="Heading of this flavour's column on the driver's sheet, e.g. VAN, CHO, BSC." />
          <Select label="Unit" value={f.unit} onChange={(e) => set('unit', e.target.value)} options={meta?.units || []} />
          <Input label="Pack size (for printing)" value={f.pack_size} onChange={(e) => set('pack_size', e.target.value)} placeholder="e.g. 10 L can" />
          <Input label="Default rate (₹ per unit)" required inputMode="decimal" value={f.default_rate} error={err('default_rate')}
            onChange={(e) => set('default_rate', decimalInput(e.target.value, 2))} hint="Pre-fills on orders; can be changed per order." />
          <div style={{ alignSelf: 'center' }}>
            {f.unit === 'L'
              ? <Switch checked={f.returnable_can} onChange={(v) => set('returnable_can', v)} label="Goes out in returnable cans (10 L and 5 L cans, one can each; 1 L packs need no can; whole litres)" />
              : <span className="muted" style={{ fontSize: 12.5 }}>Only litre products go in returnable cans.</span>}
          </div>
          <Input label="HSN code" inputMode="numeric" value={f.hsn} error={err('hsn')} onChange={(e) => set('hsn', e.target.value.replace(/\D/g, '').slice(0, 8))}
            hint={company?.gst_enabled ? 'Needed — GST billing is ON.' : 'Needed only when GST is switched on.'} />
          <Input label="GST %" inputMode="decimal" value={f.gst_rate} error={err('gst_rate')} onChange={(e) => set('gst_rate', decimalInput(e.target.value, 2))}
            hint="Confirm the rate with the CA." />
        </div>
        {!isNew && <Switch checked={f.is_active} onChange={(v) => set('is_active', v)} label={f.is_active ? 'Active — shows on new orders' : 'Discontinued — hidden on new orders'} />}
        {error && !Object.keys(error.errors || {}).length && <ErrorNote error={error} />}
      </div>
    </Modal>
  )
}

export default function Products() {
  const toast = useToast()
  const { meta, can } = useAuth()
  const mayChange = can('masters.change_product')
  const { data, error, loading, reload, setData } = useLoad(() => get('/products/'), [])
  const [editing, setEditing] = useState(null)
  const kindLabel = (k) => meta?.product_kinds?.find((x) => x.value === k)?.label || k

  return (
    <div>
      <PageHead title="Products & rates" count={data?.length} sub="Plain mix and flavours with their default rates. Discontinued items are hidden, never deleted."
        actions={can('masters.add_product') && <BannerButton icon="plus" onClick={() => setEditing({})}>Add product</BannerButton>} />
      {error && <ErrorNote error={error} onRetry={reload} />}
      <Card pad={false}>
        <DataTable loading={loading} rows={data} onRow={mayChange ? (p) => setEditing(p) : undefined} rowClass={(p) => (p.is_active ? '' : 'is-off')}
          empty="No products yet. Add the plain mix and your flavours."
          columns={[
            { key: 'code', label: 'Code', render: (p) => <span className="code">{p.code}</span> },
            { key: 'name', label: 'Product / flavour', render: (p) => <span className="strong">{p.name}{p.short_name && <span className="code" style={{ marginLeft: 8 }}>{p.short_name}</span>}</span> },
            { key: 'kind', label: 'Type', className: 'hide-md', render: (p) => kindLabel(p.kind) },
            { key: 'unit', label: 'Unit', render: (p) => `${p.unit}${p.pack_size ? ` · ${p.pack_size}` : ''}` },
            { key: 'returnable_can', label: 'Cans', className: 'hide-md', render: (p) => (p.unit === 'L' && p.returnable_can ? 'Returnable' : '—') },
            { key: 'default_rate', label: 'Default rate', num: true, render: (p) => `₹${amount(p.default_rate)}` },
            { key: 'hsn', label: 'HSN', className: 'hide-md', render: (p) => p.hsn || '—' },
            { key: 'gst_rate', label: 'GST %', className: 'hide-md', render: (p) => (p.gst_rate == null ? '—' : `${qty(p.gst_rate)}%`) },
            { key: 'is_active', label: 'Status', render: (p) => <span className={`badge s-${p.is_active ? 'on' : 'off'}`}>{p.is_active ? 'Active' : 'Discontinued'}</span> },
          ]}
          card={(p) => ({ title: p.name, right: <b className="mono">₹{amount(p.default_rate)}/{p.unit}</b>, lines: [p.code, kindLabel(p.kind), !p.is_active && 'Discontinued'] })} />
      </Card>
      {editing && (
        <ProductModal product={editing} onClose={() => setEditing(null)} onSaved={(saved, isNew) => {
          setData((list) => (isNew ? [...(list || []), saved] : list.map((p) => (p.id === saved.id ? saved : p))))
          setEditing(null)
          toast(`${saved.name} saved.`)
        }} />
      )}
    </div>
  )
}
