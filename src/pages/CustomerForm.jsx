// pages/CustomerForm.jsx — add or change a customer: details, drop locations and (owner) special rates — all saved
// with ONE Save button — plus their dues (with "Receive payment": the money clears their oldest bills first), their
// cans, and their statement for a period as a PDF.
import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../app/auth'
import Icon from '../app/icons'
import { BalanceNote, BannerButton, Button, Card, Check, Counter, DataTable, ErrorNote, Field, Figure, Input, Loading, Modal, OrderBadge, PageHead,
  PeriodBar, Select, Switch, Textarea, useLoad, useToast } from '../app/ui'
import { ReceivePaymentModal } from '../components/OrderActions'
import { download, get, patch, post, qs } from '../lib/api'
import { depositText } from '../lib/cans'
import { amount, dayShort, dayTime, decimalInput, digits, isoToday, num, periodPresets, qty, rupees } from '../lib/format'

const blankAddress = (address = '') => ({ key: Math.random().toString(36).slice(2), label: 'Main', address, landmark: '', area: '',
  map_link: '', receiver_name: '', receiver_mobile: '', is_default: false, is_active: true })

/** Owner only: cans and deposit outside an order — most often a customer who brings empties back without ordering
 *  (each gives its deposit back in cash), or cans a customer already had when the system started. The deposit follows
 *  the cans (₹ per can × cans given − × cans back) until the owner types a different amount. */
function CansAdjustModal({ customer, onClose, onDone }) {
  const { company } = useAuth()
  const toast = useToast()
  const perCan = num(company?.can_deposit)
  const [f, setF] = useState({ cans_in: 0, cans_out: 0, deposit: '', depositMode: 'return', typed: false, note: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const setCans = (k, v) => setF((x) => {
    const next = { ...x, [k]: v }
    if (x.typed) return next
    const auto = (next.cans_out - next.cans_in) * perCan
    return { ...next, deposit: auto ? Math.abs(auto).toFixed(2) : '', depositMode: auto > 0 ? 'take' : 'return' }
  })
  const deposit = f.depositMode === 'take' ? num(f.deposit) : -num(f.deposit)
  const save = async () => {
    setBusy(true)
    setError(null)
    try {
      await post('/cans/adjust/', { customer: customer.id, cans_in: f.cans_in, cans_out: f.cans_out, deposit: deposit.toFixed(2), note: f.note })
      toast(deposit < 0 ? `Saved · give ${customer.name} ${rupees(-deposit)}.` : 'Cans and deposit saved.')
      onDone()
    } catch (e) {
      setError(e)
      setBusy(false)
    }
  }
  return (
    <Modal title="Cans & deposit" sub={`${customer.name} · outside an order`} onClose={onClose} busy={busy} footer={<>
        <Button onClick={onClose} disabled={busy}>Cancel</Button>
        <Button kind="primary" busy={busy} disabled={!f.cans_in && !f.cans_out && !num(f.deposit)} onClick={save}>Save</Button>
      </>}>
      <div className="stack">
        <p className="muted" style={{ fontSize: 13 }}>For a customer who brings empty cans back without an order (each gives its deposit back),
          or cans a customer already had when you started using the system. With an order, enter the empties on the order instead.</p>
        <div className="can-row"><b>Empty cans brought back<small>any empty can, old ones too</small></b>
          <Counter label="cans back" value={f.cans_in} max={999} onChange={(v) => setCans('cans_in', v)} /></div>
        <div className="can-row"><b>Cans given (or already with them)</b><Counter label="cans given" value={f.cans_out} max={999} onChange={(v) => setCans('cans_out', v)} /></div>
        <div className="can-row">
          <b>Deposit<small>{perCan ? `₹${perCan} a can — change it if a different amount changed hands` : 'no deposit set in Settings'}</small></b>
          <div className="row" style={{ gap: 8 }}>
            <div className="segmented">
              {[['return', 'Given back'], ['take', 'Received']].map(([v, l]) => (
                <button key={v} type="button" aria-pressed={f.depositMode === v} onClick={() => setF((x) => ({ ...x, depositMode: v, typed: true }))}>{l}</button>
              ))}
            </div>
            <div className="input-prefix" style={{ width: 120 }}><span>₹</span>
              <input className="input" inputMode="decimal" value={f.deposit} placeholder="0" aria-label="Deposit"
                onChange={(e) => setF((x) => ({ ...x, deposit: decimalInput(e.target.value, 2), typed: true }))} />
            </div>
          </div>
        </div>
        <Input label="Note" value={f.note} maxLength={200} placeholder="e.g. Empties brought back, no order" onChange={(e) => setF((x) => ({ ...x, note: e.target.value }))} />
        {deposit < 0 && <div className="can-note">Give {customer.name} <b>{rupees(-deposit)}</b> in cash.</div>}
        <ErrorNote error={error} />
      </div>
    </Modal>
  )
}

/** The customer's can movements (each order's full cans out and empties back, and any adjustment), newest first. Only
 *  the money matters to the business — each empty gives its deposit back — so no "cans held" balance is shown. */
function CansCard({ customer }) {
  const { can } = useAuth()
  const cans = useLoad(() => get(`/customers/${customer.id}/cans/`), [customer.id])
  const [adjusting, setAdjusting] = useState(false)
  const d = cans.data
  return (
    <Card title="Cans" sub="full cans out and empties back" actions={d && can('ledger.add_canentry') && <Button size="sm" icon="can" onClick={() => setAdjusting(true)}>Empties without an order</Button>}>
      {!d ? <Loading /> : <>
        {(d.open_cans_out > 0 || d.open_cans_in > 0) && (
          <p className="muted" style={{ fontSize: 12.5, marginBottom: 8 }}>Open orders: {d.open_cans_out} full out, {d.open_cans_in} empties back when delivered.</p>
        )}
        {!d.entries.length ? <p className="muted" style={{ fontSize: 13 }}>No cans yet.</p> : d.entries.slice(0, 8).map((e) => (
          <div key={e.id} className="row between" style={{ padding: '6px 0', borderBottom: '1px solid var(--line-2)', fontSize: 13 }}>
            <span>{dayTime(e.at)} · {e.order_number || e.note || 'Adjustment'}</span>
            <span className="mono">{e.cans_out ? `${e.cans_out} out` : ''}{e.cans_out && e.cans_in ? ' · ' : ''}{e.cans_in ? `${e.cans_in} back` : ''}
              {num(e.deposit) ? ` · ${depositText(num(e.deposit), rupees).toLowerCase()}` : ''}</span>
          </div>
        ))}
      </>}
      {adjusting && <CansAdjustModal customer={customer} onClose={() => setAdjusting(false)} onDone={() => { setAdjusting(false); cans.reload() }} />}
    </Card>
  )
}

/** What the customer owes and the bills still owing, oldest first, with "Receive payment": the customer pays all or
 *  part of their dues and the money clears their oldest bills first (no adding up invoices by hand). */
function DuesCard({ customer, onChanged }) {
  const navigate = useNavigate()
  const { can, isOwner } = useAuth()
  const dues = useLoad(() => get(`/customers/${customer.id}/bills/`), [customer.id])
  const [receiving, setReceiving] = useState(false)
  const [addingPrev, setAddingPrev] = useState(false)
  const d = dues.data
  const due = num(d?.due)
  return (
    <Card title="Dues" pad={false} className="mt"
      sub={!d ? '' : due > 0 ? `${customer.name} owes ${rupees(due)}` : due < 0 ? `${rupees(-due)} in credit` : 'nothing due'}
      actions={d && <>
        {isOwner && <Button icon="plus" onClick={() => setAddingPrev(true)}>Previous balance</Button>}
        {due > 0 && can('ledger.add_payment') && <Button kind="success" icon="rupee" onClick={() => setReceiving(true)}>Receive payment</Button>}
      </>}>
      {dues.error ? <div style={{ padding: 16 }}><ErrorNote error={dues.error} onRetry={dues.reload} /></div> : <>
        {d && (num(d.paid_extra) > 0 || num(d.advance) > 0) && <div style={{ padding: '12px 16px 0' }}><BalanceNote account={d} name={customer.name} /></div>}
        <DataTable loading={dues.loading} rows={d?.bills} onRow={(b) => navigate(`/orders/${b.order}`)} empty="No unpaid bills."
          columns={[
            { key: 'date', label: 'Date', render: (b) => dayShort(b.date) },
            { key: 'number', label: 'Bill', render: (b) => <><span className="code">{b.invoice_number || b.number}</span>{b.invoice_number && <span className="sub">{b.number}</span>}</> },
            { key: 'bill', label: 'Bill amount', num: true, className: 'hide-md', render: (b) => rupees(num(b.bill) + num(b.deposit)) },
            { key: 'paid', label: 'Paid', num: true, className: 'hide-md', render: (b) => (num(b.paid) ? rupees(b.paid) : '—') },
            { key: 'balance', label: 'Still due', num: true, render: (b) => <b>{rupees(b.balance)}</b> },
          ]}
          card={(b) => ({ title: b.invoice_number || b.number, right: <b className="mono">{rupees(b.balance)}</b>, lines: [dayShort(b.date)] })} />
      </>}
      {receiving && d && <ReceivePaymentModal customer={customer} dues={d} onClose={() => setReceiving(false)}
        onDone={() => { setReceiving(false); dues.reload(); onChanged?.() }} />}
      {addingPrev && <AddPreviousBalanceModal customer={customer} onClose={() => setAddingPrev(false)}
        onDone={() => { setAddingPrev(false); dues.reload(); onChanged?.() }} />}
    </Card>
  )
}

/** Owner only: a due the customer already owed from before (or outside) the system — one the bulk import did not pick
 *  up. Recorded as one opening-balance bill, so it joins the customer's dues and a payment clears it oldest-first. */
function AddPreviousBalanceModal({ customer, onClose, onDone }) {
  const toast = useToast()
  const [f, setF] = useState({ amount: '', note: '' })
  const [busy, setBusy] = useState(false)
  const save = async () => {
    setBusy(true)
    try {
      await post(`/customers/${customer.id}/bills/`, { amount: num(f.amount).toFixed(2), note: f.note })
      toast(`Previous balance of ${rupees(num(f.amount))} added for ${customer.name}`)
      onDone()
    } catch (e) {
      toast(e?.response?.data?.detail || 'Could not add the previous balance', 'error')
      setBusy(false)
    }
  }
  return (
    <Modal title="Previous balance" sub={`${customer.name} · a due from before the system`} onClose={onClose} busy={busy} footer={<>
      <Button onClick={onClose}>Cancel</Button>
      <Button kind="primary" busy={busy} disabled={!num(f.amount)} onClick={save}>Add to dues</Button>
    </>}>
      <div style={{ padding: 16, display: 'grid', gap: 12 }}>
        <p className="muted" style={{ fontSize: 13 }}>For money this customer already owed before you started using the
          system (or that the balance import missed). It is added as one bill, so it shows in their dues and a payment
          clears it along with the rest.</p>
        <Field label="Amount owed (₹)" required>
          <Input inputMode="decimal" autoFocus value={f.amount} placeholder="e.g. 5000"
            onChange={(e) => setF((x) => ({ ...x, amount: decimalInput(e.target.value, 2) }))} />
        </Field>
        <Input label="Note (optional)" value={f.note} maxLength={260} placeholder="e.g. Carried over from the old register"
          onChange={(e) => setF((x) => ({ ...x, note: e.target.value }))} />
      </div>
    </Modal>
  )
}

/** The customer's statement for a period (they ask "how much did I take this month, and what do I owe?"): the figures
 *  on screen, and the full statement — every bill and payment with the balance — as a PDF (or Excel) to print or send. */
function StatementModal({ customer, onClose }) {
  const { company } = useAuth()
  const toast = useToast()
  const presets = periodPresets(company?.fy_start_month).filter((p) => p.label !== 'Today')
  const [range, setRange] = useState({ from: presets[0].from, to: presets[0].to })
  const [busy, setBusy] = useState(null)
  const url = `/customers/${customer.id}/statement/${qs({ date_from: range.from, date_to: range.to })}`
  const data = useLoad(() => get(url), [url])
  const save = async (kind) => {
    setBusy(kind)
    try {
      const name = (customer.code || customer.name).replace(/[^\w-]+/g, '-')
      await download(`${url}&export=${kind}`, `statement-${name}-${range.from}.${kind}`)
    } catch (e) {
      toast(e.message, 'error')
    } finally {
      setBusy(null)
    }
  }
  const s = data.data
  return (
    <Modal title={`Statement — ${customer.name}`} sub="Bills, payments and the balance for a period" size="wide" onClose={onClose} footer={<>
        <Button onClick={onClose}>Close</Button>
        <Button icon="download" busy={busy === 'xlsx'} disabled={!s || !!busy} onClick={() => save('xlsx')}>Excel</Button>
        <Button kind="primary" icon="download" busy={busy === 'pdf'} disabled={!s || !!busy} onClick={() => save('pdf')}>Download PDF</Button>
      </>}>
      <div className="stack" style={{ gap: 16 }}>
        <div className="row wrap" style={{ gap: 12, alignItems: 'flex-end' }}>
          <PeriodBar from={range.from} to={range.to} presets={presets} onChange={(from, to) => setRange({ from, to })} />
        </div>
        {data.error ? <ErrorNote error={data.error} onRetry={data.reload} /> : !s ? <Loading /> : <>
          <div className="figures">
            {s.summary.map((x) => (
              <Figure key={x.label} label={x.label} value={x.type === 'money' ? rupees(x.value) : x.type === 'qty' ? `${qty(x.value)} L` : String(x.value)} />
            ))}
          </div>
          <p className="muted" style={{ fontSize: 12.5 }}>
            Brought forward {rupees(s.opening)} · {s.rows.length - 1} line{s.rows.length === 2 ? '' : 's'} in this period. The PDF lists every bill
            (what they took) and every payment with the balance after each.
          </p>
        </>}
      </div>
    </Modal>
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
  const [statement, setStatement] = useState(false)
  const orders = useLoad(() => (isNew || !can('sales.view_salesorder') ? Promise.resolve(null)
    : get(`/orders/${qs({ customer: id, page_size: 10 })}`)), [id, can])

  useEffect(() => {
    if (isNew) {
      setF({ name: '', contact_person: '', mobile: '', alt_mobile: '', email: '', credit_limit: '', billing_address: '', gstin: '', state_code: '',
        fssai_no: '', fssai_expiry: '', show_balance_on_invoice: true, is_active: true,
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
      fssai_expiry: f.fssai_expiry || null, show_balance_on_invoice: f.show_balance_on_invoice, addresses }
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
              <div className="span-2"><Switch checked={f.show_balance_on_invoice} onChange={(v) => setF((x) => ({ ...x, show_balance_on_invoice: v }))}
                label={f.show_balance_on_invoice ? 'Invoices show their previous balance and total outstanding'
                  : 'Previous balance hidden on their invoices'} /></div>
              {!isNew && can('masters.switch_customer') && (
                <div className="span-2"><Switch checked={f.is_active} onChange={(v) => setF((x) => ({ ...x, is_active: v }))}
                  label={f.is_active ? 'Active — can get new orders' : 'Switched off — hidden on new orders'} /></div>
              )}
            </div>
          </Card>
          {!isNew && <CansCard customer={f} />}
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

      {!isNew && (can('sales.view_salesorder') || can('ledger.add_payment')) && <DuesCard customer={f} onChanged={orders.reload} />}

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
        <Card title="Recent orders" pad={false} className="mt"
          actions={<Button size="sm" icon="download" onClick={() => setStatement(true)}>Statement (PDF)</Button>}>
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

      {statement && <StatementModal customer={f} onClose={() => setStatement(false)} />}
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
