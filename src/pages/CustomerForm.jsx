// pages/CustomerForm.jsx — add or change a customer: details, drop locations and (owner) special rates — all saved
// with ONE Save button — plus their cans, deposit and dues.
import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../app/auth'
import Icon from '../app/icons'
import { BalanceNote, BannerButton, Button, Card, Check, Counter, DataTable, ErrorNote, Field, Figure, Input, Loading, Modal, OrderBadge, PageHead,
  Select, Switch, Textarea, useLoad, useToast } from '../app/ui'
import { get, patch, post, qs } from '../lib/api'
import { amount, dayShort, dayTime, decimalInput, digits, isoToday, num, rupees } from '../lib/format'

const blankAddress = (address = '') => ({ key: Math.random().toString(36).slice(2), label: 'Main', address, landmark: '', area: '',
  map_link: '', receiver_name: '', receiver_mobile: '', is_default: false, is_active: true })

/** Cans or deposit outside an order: opening balance, empties returned on their own, deposit given back. */
/** Owner only: cans and deposit outside an order. The deposit follows the cans (₹ per can × cans given − × cans back)
 *  until the owner types a different amount — e.g. 0 for cans a customer already had before any deposit was taken. */
function CansAdjustModal({ customer, held, onClose, onDone }) {
  const { company } = useAuth()
  const toast = useToast()
  const perCan = num(company?.can_deposit)
  const [f, setF] = useState({ cans_in: 0, cans_out: 0, deposit: '', depositMode: 'take', typed: false, note: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const maxBack = held.available_cans + f.cans_out
  const maxGiveBack = num(held.available_deposit)
  const setCans = (k, v) => setF((x) => {
    const next = { ...x, [k]: v }
    if (x.typed) return next
    const auto = (next.cans_out - Math.min(next.cans_in, held.available_cans + next.cans_out)) * perCan
    const capped = auto < 0 ? Math.max(auto, -maxGiveBack) : auto
    return { ...next, deposit: capped ? Math.abs(capped).toFixed(2) : '', depositMode: capped < 0 ? 'return' : 'take' }
  })
  const deposit = f.depositMode === 'take' ? num(f.deposit) : -num(f.deposit)
  const problem = f.cans_in > maxBack ? `At most ${maxBack} can${maxBack === 1 ? '' : 's'} can come back.`
    : -deposit > maxGiveBack ? `Only ${rupees(maxGiveBack)} of deposit is free to give back.` : null
  const save = async () => {
    setBusy(true)
    setError(null)
    try {
      await post('/cans/adjust/', { customer: customer.id, cans_in: f.cans_in, cans_out: f.cans_out, deposit: deposit.toFixed(2), note: f.note })
      toast('Cans and deposit updated.')
      onDone()
    } catch (e) {
      setError(e)
      setBusy(false)
    }
  }
  return (
    <Modal title="Cans & deposit" sub={`${customer.name} has ${held.cans} can${held.cans === 1 ? '' : 's'} · deposit held ${rupees(held.deposit)}`}
      onClose={onClose} busy={busy} footer={<>
        <Button onClick={onClose} disabled={busy}>Cancel</Button>
        <Button kind="primary" busy={busy} disabled={(!f.cans_in && !f.cans_out && !num(f.deposit)) || !!problem} onClick={save}>Save</Button>
      </>}>
      <div className="stack">
        <p className="muted" style={{ fontSize: 13 }}>For cans and deposit outside an order — e.g. the cans a customer already had when you started using the system,
          empties brought back on their own, or the deposit given back when they stop buying.</p>
        <div className="can-row"><b>Cans given (or already with them)</b><Counter label="cans given" value={f.cans_out} onChange={(v) => setCans('cans_out', v)} /></div>
        <div className="can-row">
          <b>Empty cans brought back<small>at most {maxBack}{held.cans > held.available_cans ? ` (${held.cans - held.available_cans} promised on open orders)` : ''}</small></b>
          <Counter label="cans back" value={f.cans_in} max={maxBack} onChange={(v) => setCans('cans_in', v)} />
        </div>
        <div className="can-row">
          <b>Deposit<small>{perCan ? `₹${perCan} a can — change it if a different amount changed hands` : 'no deposit set in Settings'}</small></b>
          <div className="row" style={{ gap: 8 }}>
            <div className="segmented">
              {[['take', 'Received'], ['return', 'Given back']].map(([v, l]) => (
                <button key={v} type="button" aria-pressed={f.depositMode === v} onClick={() => setF((x) => ({ ...x, depositMode: v, typed: true }))}>{l}</button>
              ))}
            </div>
            <div className="input-prefix" style={{ width: 120 }}><span>₹</span>
              <input className="input" inputMode="decimal" value={f.deposit} placeholder="0" aria-label="Deposit"
                onChange={(e) => setF((x) => ({ ...x, deposit: decimalInput(e.target.value, 2), typed: true }))} />
            </div>
          </div>
        </div>
        <Input label="Note" value={f.note} maxLength={200} placeholder="e.g. Opening balance on 1 Dec" onChange={(e) => setF((x) => ({ ...x, note: e.target.value }))} />
        <div className="can-note">After this: <b>{held.cans - f.cans_in + f.cans_out}</b> cans · deposit <b>{rupees(num(held.deposit) + deposit)}</b></div>
        {problem && <div className="alert alert-error"><span>{problem}</span></div>}
        <ErrorNote error={error} />
      </div>
    </Modal>
  )
}

function AccountCard({ customer }) {
  const { can } = useAuth()
  const cans = useLoad(() => get(`/customers/${customer.id}/cans/`), [customer.id])
  const [adjusting, setAdjusting] = useState(false)
  const d = cans.data
  return (
    <Card title="Cans, deposit and dues" actions={d && can('ledger.add_canentry') && <Button size="sm" icon="can" onClick={() => setAdjusting(true)}>Cans &amp; deposit</Button>}>
      {!d ? <Loading /> : <>
        <div className="figures">
          <Figure label="Cans with them" value={d.cans} />
          <Figure label="Deposit held" value={rupees(d.deposit)} />
          {num(d.due) < 0
            ? <Figure label="Paid extra (credit)" value={rupees(-num(d.due))} tone="good" />
            : <Figure label="Amount due" value={rupees(d.due)} tone={num(d.due) > 0 ? 'due' : 'good'} />}
        </div>
        {(num(d.paid_extra) > 0 || num(d.advance) > 0) && <BalanceNote account={d} name={customer.name} style={{ marginTop: 10 }} />}
        {d.credit_limit !== null && d.credit_limit !== undefined && (
          <div className={`can-note${num(d.exposure) > num(d.credit_limit) ? ' due' : ''}`} style={{ marginTop: 10 }}>
            Credit limit <b>{rupees(d.credit_limit)}</b> · in use <b>{rupees(d.exposure)}</b>
            {num(d.on_order) !== 0 && <> (amount due {rupees(d.due)} + orders not billed yet {rupees(d.on_order)})</>} ·{' '}
            {num(d.exposure) > num(d.credit_limit)
              ? <>over by <b>{rupees(num(d.exposure) - num(d.credit_limit))}</b>: new orders wait for approval</>
              : <><b>{rupees(num(d.credit_limit) - num(d.exposure))}</b> still free</>}
          </div>
        )}
        {(d.open_cans_out > 0 || d.open_cans_in > 0) && (
          <p className="muted" style={{ fontSize: 12.5, marginTop: 8 }}>Open orders will add {d.open_cans_out} and take back {d.open_cans_in} when delivered.</p>
        )}
        {d.entries.length > 0 && (
          <div style={{ marginTop: 12 }}>
            <div className="section-label">Can history</div>
            {d.entries.slice(0, 8).map((e) => (
              <div key={e.id} className="row between" style={{ padding: '6px 0', borderBottom: '1px solid var(--line-2)', fontSize: 13 }}>
                <span>{dayTime(e.at)} · {e.order_number || e.note || 'Adjustment'}</span>
                <span className="mono">{e.cans_out ? `+${e.cans_out}` : ''}{e.cans_out && e.cans_in ? ' / ' : ''}{e.cans_in ? `−${e.cans_in}` : ''}{num(e.deposit) ? ` · ₹${amount(e.deposit)}` : ''}</span>
              </div>
            ))}
          </div>
        )}
      </>}
      {adjusting && <CansAdjustModal customer={customer} held={d} onClose={() => setAdjusting(false)} onDone={() => { setAdjusting(false); cans.reload() }} />}
    </Card>
  )
}

export default function CustomerForm() {
  const { id } = useParams()
  const isNew = !id
  const navigate = useNavigate()
  const toast = useToast()
  const { company, meta, can } = useAuth()
  const mayRates = can('masters.change_customerrate')
  const mayLimit = can('masters.change_credit_limit')
  const mayEdit = isNew ? can('masters.add_customer') : can('masters.change_customer')   // off = view only
  const [f, setF] = useState(null)
  const [rates, setRates] = useState(null)          // [{product, product_name, unit, default_rate, rate}] — owner edits
  const [rateEdits, setRateEdits] = useState({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [loadError, setLoadError] = useState(null)
  const orders = useLoad(() => (isNew || !can('sales.view_salesorder') ? Promise.resolve(null)
    : get(`/orders/${qs({ customer: id, page_size: 10 })}`)), [id, can])

  useEffect(() => {
    if (isNew) {
      setF({ name: '', contact_person: '', mobile: '', alt_mobile: '', email: '', credit_limit: '', billing_address: '', gstin: '', state_code: '',
        fssai_no: '', fssai_expiry: '', is_active: true,
        addresses: [{ ...blankAddress(), is_default: true }], sameAsBilling: true })
      return
    }
    get(`/customers/${id}/`).then((c) => setF({ ...c, sameAsBilling: false, addresses: c.addresses.map((a) => ({ ...a, key: String(a.id) })) }))
      .catch(setLoadError)
    if (mayRates) get(`/customers/${id}/rates/`).then(setRates).catch(() => setRates([]))
  }, [id, isNew, mayRates])

  if (loadError) return <ErrorNote error={loadError} />
  if (!f) return <Loading />

  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }))
  const setAddr = (key, changes) => setF((x) => ({ ...x, addresses: x.addresses.map((a) => (a.key === key ? { ...a, ...changes } : a)) }))
  const makeDefault = (key) => setF((x) => ({ ...x, addresses: x.addresses.map((a) => ({ ...a, is_default: a.key === key })) }))
  const err = (k) => error?.errors?.[k]
  const showGst = company?.gst_enabled || !!f.gstin
  const ratesChanged = Object.keys(rateEdits).length

  const save = async () => {
    setBusy(true)
    setError(null)
    const addresses = f.addresses.map(({ key: _key, id: addressId, ...a }, i) => ({
      ...(addressId ? { id: addressId } : {}), ...a,
      address: i === 0 && isNew && f.sameAsBilling ? f.billing_address : a.address,
    }))
    const body = { name: f.name, contact_person: f.contact_person, mobile: f.mobile, alt_mobile: f.alt_mobile, email: (f.email || '').trim(),
      billing_address: f.billing_address, gstin: f.gstin, state_code: f.state_code, fssai_no: f.fssai_no || '',
      fssai_expiry: f.fssai_expiry || null, addresses }
    if (!isNew && can('masters.switch_customer')) body.is_active = f.is_active
    if (mayLimit) body.credit_limit = f.credit_limit === '' || f.credit_limit === null || f.credit_limit === undefined ? null : f.credit_limit
    try {
      const saved = isNew ? await post('/customers/', body) : await patch(`/customers/${id}/`, body)
      if (ratesChanged) {
        await post(`/customers/${saved.id}/rates/`, Object.entries(rateEdits).map(([product, rate]) => ({ product: Number(product), rate: rate || null })))
      }
      toast(`${saved.name} saved${ratesChanged ? ` with ${ratesChanged} special rate${ratesChanged > 1 ? 's' : ''}` : ''}.`)
      navigate(isNew ? `/customers/${saved.id}` : '/customers', { replace: isNew })
    } catch (e) {
      setError(e)
      setBusy(false)
    }
  }

  return (
    <div>
      <PageHead compact back="/customers" eyebrow="Customer" title={isNew ? 'New customer' : f.name}
        sub={isNew ? 'A customer is registered once and picked on every later order.' : `${f.code} · ${f.mobile}`}
        actions={!isNew && can('sales.add_salesorder') && <BannerButton icon="plus" onClick={() => navigate('/orders/new')}>New order</BannerButton>} />

      <fieldset className="bare" disabled={!mayEdit}>
      <div className="grid-2">
        <div className="stack" style={{ gap: 16 }}>
          <Card title="Customer details">
            <div className="form-grid">
              <Input label="Customer / shop name" required value={f.name} onChange={set('name')} error={err('name')} fieldClass="span-2" />
              <Input label="Mobile number" required inputMode="numeric" value={f.mobile} error={err('mobile')}
                onChange={(e) => setF((x) => ({ ...x, mobile: digits(e.target.value) }))} hint="10 digits — used to find the customer." />
              <Input label="Alternate mobile" inputMode="numeric" value={f.alt_mobile} error={err('alt_mobile')}
                onChange={(e) => setF((x) => ({ ...x, alt_mobile: digits(e.target.value) }))} />
              <Input label="Email" type="email" inputMode="email" value={f.email || ''} error={err('email')} maxLength={120}
                onChange={set('email')} fieldClass="span-2" hint="For invoices and statements by email (optional)." />
              <Input label="Contact person" value={f.contact_person} onChange={set('contact_person')} fieldClass="span-2" />
              {(mayLimit || (f.credit_limit !== null && f.credit_limit !== '')) && (
                <Field label="Credit limit (₹)" error={err('credit_limit')} className="span-2"
                  hint={mayLimit ? 'The most they may owe, open orders included. Over it, a new order waits for your approval. Empty = no limit.'
                    : 'Set by the owner. Over it, a new order waits for the owner’s approval.'}>
                  <div className="input-prefix"><span>₹</span>
                    <input className="input" inputMode="decimal" value={f.credit_limit ?? ''} placeholder="No limit" aria-label="Credit limit"
                      disabled={!mayLimit} onChange={(e) => setF((x) => ({ ...x, credit_limit: decimalInput(e.target.value, 2) }))} />
                  </div>
                </Field>
              )}
              <Textarea label="Billing address" required rows={3} value={f.billing_address} onChange={set('billing_address')}
                error={err('billing_address')} hint="Printed on the invoice." fieldClass="span-2" />
              {showGst && <>
                <Input label="GSTIN" value={f.gstin} error={err('gstin')} hint="Only for GST bills. Leave empty if unregistered."
                  onChange={(e) => setF((x) => ({ ...x, gstin: e.target.value.toUpperCase().replace(/\s/g, '').slice(0, 15) }))} />
                <Select label="State" value={f.state_code} onChange={set('state_code')} options={meta?.states || []} error={err('state_code')}
                  placeholder="Same state as our business" hint="Decides CGST + SGST or IGST." />
              </>}
              <Input label="Customer's FSSAI licence no." inputMode="numeric" value={f.fssai_no || ''} error={err('fssai_no')}
                onChange={(e) => setF((x) => ({ ...x, fssai_no: digits(e.target.value, 14) }))} hint="Optional. Printed on the invoice." />
              <Input label="FSSAI licence valid until" type="date" value={f.fssai_expiry || ''} error={err('fssai_expiry')}
                onChange={set('fssai_expiry')} hint={f.fssai_expiry && f.fssai_expiry < isoToday() ? 'This date has passed.' : 'Optional.'} />
              {!isNew && can('masters.switch_customer') && (
                <div className="span-2"><Switch checked={f.is_active} onChange={(v) => setF((x) => ({ ...x, is_active: v }))}
                  label={f.is_active ? 'Active — can get new orders' : 'Switched off — hidden on new orders'} /></div>
              )}
            </div>
          </Card>
          {!isNew && <AccountCard customer={f} />}
        </div>

        <Card title="Drop locations" sub="where the driver delivers"
          actions={<Button size="sm" icon="plus" onClick={() => setF((x) => ({ ...x, sameAsBilling: false, addresses: [...x.addresses, { ...blankAddress(), label: `Outlet ${x.addresses.length + 1}` }] }))}>Add location</Button>}>
          {err('addresses') && <div className="field-error" style={{ marginBottom: 12 }}>{err('addresses')}</div>}
          {f.addresses.map((a, i) => (
            <div key={a.key} className={`addr-card${a.is_default ? ' is-default' : ''}${a.is_active ? '' : ' is-off'}`}>
              <div className="row between" style={{ marginBottom: 12 }}>
                <label className="check" style={{ minHeight: 0 }}>
                  <input type="radio" name="default-address" checked={a.is_default} onChange={() => makeDefault(a.key)} disabled={!a.is_active} />
                  <b>{a.is_default ? 'Default drop location' : 'Make default'}</b>
                </label>
                {(a.id || f.addresses.length > 1) && (
                  a.id ? <Check checked={a.is_active} onChange={(v) => setAddr(a.key, { is_active: v, is_default: v ? a.is_default : false })}>In use</Check>
                    : <button type="button" className="icon-btn plain" aria-label="Remove" onClick={() => setF((x) => ({ ...x, addresses: x.addresses.filter((y) => y.key !== a.key) }))}><Icon name="x" size={16} /></button>
                )}
              </div>
              <div className="form-grid">
                <Input label="Name of this location" value={a.label} onChange={(e) => setAddr(a.key, { label: e.target.value })} />
                <Input label="Area / route" value={a.area} onChange={(e) => setAddr(a.key, { area: e.target.value })} placeholder="e.g. North zone" />
                {i === 0 && isNew && (
                  <div className="span-2"><Check checked={f.sameAsBilling} onChange={(v) => setF((x) => ({ ...x, sameAsBilling: v }))}>Same as the billing address</Check></div>
                )}
                {!(i === 0 && isNew && f.sameAsBilling) && (
                  <Textarea label="Drop address" required rows={2} value={a.address} onChange={(e) => setAddr(a.key, { address: e.target.value })} fieldClass="span-2" />
                )}
                <Input label="Landmark" value={a.landmark} onChange={(e) => setAddr(a.key, { landmark: e.target.value })} placeholder="Printed for the driver" />
                <Input label="Google Maps link" type="url" inputMode="url" value={a.map_link} onChange={(e) => setAddr(a.key, { map_link: e.target.value.trim() })}
                  placeholder="https://maps.app.goo.gl/…" hint="Printed as a QR code on the challan." />
                <Input label="Receiver name" value={a.receiver_name} onChange={(e) => setAddr(a.key, { receiver_name: e.target.value })} />
                <Input label="Receiver mobile" inputMode="numeric" value={a.receiver_mobile} onChange={(e) => setAddr(a.key, { receiver_mobile: digits(e.target.value) })} />
              </div>
            </div>
          ))}
        </Card>
      </div>
      </fieldset>

      {!isNew && mayRates && (
        <Card title="Special rates for this customer" sub="leave empty to use the default rate · saved with the Save button below" pad={false} className="mt">
          <DataTable loading={!rates} rows={rates || []} empty="No active products." columns={[
            { key: 'product_name', label: 'Product', render: (r) => <span className="strong">{r.product_name}</span> },
            { key: 'default_rate', label: 'Default rate', num: true, render: (r) => `${amount(r.default_rate)} / ${r.unit}` },
            { key: 'rate', label: 'This customer', num: true, render: (r) => {
              const value = rateEdits[r.product] ?? (r.rate ?? '')
              const changed = r.product in rateEdits
              return (
                <div className="input-prefix" style={{ width: 140, marginLeft: 'auto' }}><span>₹</span>
                  <input className="input" inputMode="decimal" value={value} placeholder="default" aria-label={`Rate for ${r.product_name}`}
                    style={{ textAlign: 'right', borderColor: changed ? 'var(--accent)' : undefined }}
                    onChange={(e) => setRateEdits((x) => ({ ...x, [r.product]: decimalInput(e.target.value, 2) }))} />
                </div>
              )
            } },
          ]} />
        </Card>
      )}

      {!isNew && can('sales.view_salesorder') && (
        <Card title="Recent orders" pad={false} className="mt">
          <DataTable loading={orders.loading} rows={orders.data?.results} onRow={(o) => navigate(`/orders/${o.id}`)} empty="No orders yet."
            columns={[
              { key: 'number', label: 'Order no.', render: (o) => <span className="code">{o.number}</span> },
              { key: 'order_date', label: 'Date', render: (o) => dayShort(o.order_date) },
              { key: 'items', label: 'Items', className: 'hide-md' },
              { key: 'status', label: 'Status', render: (o) => <OrderBadge order={o} /> },
              { key: 'total', label: 'Bill', num: true, render: (o) => rupees(o.total) },
              { key: 'due', label: 'Due', num: true, render: (o) => (num(o.due) > 0 && o.status !== 'cancelled' ? rupees(o.due) : '—') },
            ]}
            card={(o) => ({ title: o.number, right: <b className="mono">{rupees(o.total)}</b>, lines: [dayShort(o.order_date), <OrderBadge key="s" order={o} />] })} />
        </Card>
      )}

      {error && <div className="mt"><ErrorNote error={error} /></div>}
      {mayEdit ? (
        <div className="action-bar">
          <span className="grow muted" style={{ fontSize: 13 }}>{ratesChanged ? `${ratesChanged} special rate${ratesChanged > 1 ? 's' : ''} changed — saved together with the details.` : ''}</span>
          <Button size="lg" onClick={() => navigate('/customers')} disabled={busy}>Cancel</Button>
          <Button kind="primary" size="lg" icon="check" busy={busy} onClick={save}
            disabled={!f.name.trim() || f.mobile.length !== 10 || !f.billing_address.trim()}>
            {isNew ? 'Save customer' : 'Save changes'}
          </Button>
        </div>
      ) : (
        <div className="action-bar">
          <span className="grow muted" style={{ fontSize: 13 }}>View only — the owner has not allowed you to change customers.</span>
          <Button size="lg" onClick={() => navigate('/customers')}>Back</Button>
        </div>
      )}
    </div>
  )
}
