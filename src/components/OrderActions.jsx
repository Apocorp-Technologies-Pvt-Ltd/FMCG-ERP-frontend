// components/OrderActions.jsx — the forms used on the order page, the dispatch desk and the customer page: dispatch,
// delivery result, customer pickup, taking money with an order, and taking money against a customer's dues.
// Money (same as the server, ledger.services): taken with an order it pays that order first, then the customer's oldest
// unpaid bills; taken on the customer page it pays their oldest bills. Never more than the customer owes in all.
// Cans: any empty can may come back and gives its deposit back; at delivery / pickup the deposit is worked out again
// from the empties really brought back.
import { useEffect, useState } from 'react'
import { useAuth } from '../app/auth'
import Icon from '../app/icons'
import { usePrinter } from '../app/printing'
import { BalanceNote, Button, Check, Counter, ErrorNote, Field, Input, Loading, Modal, Segmented, Select, Textarea, useToast } from '../app/ui'
import { get, post } from '../lib/api'
import { depositText, orderDeposit } from '../lib/cans'
import { decimalInput, digits, localDateTime, num, rupees } from '../lib/format'

const LAST = 'ss.lastTrip'
/** The driver and vehicle used last time (pre-chosen next time). */
export const readLast = () => { try { return JSON.parse(localStorage.getItem(LAST)) || {} } catch { return {} } }
export const saveLast = (driver, vehicle) => { try { localStorage.setItem(LAST, JSON.stringify({ driver, vehicle })) } catch { /* fine */ } }
const MODES = [{ value: 'cash', label: 'Cash' }, { value: 'upi', label: 'UPI / GPay' }, { value: 'bank', label: 'Bank' }, { value: 'cheque', label: 'Cheque' }]
const rawDue = (order) => num(order.due ?? (num(order.total) + num(order.deposit) - num(order.paid)))
const dueOf = (order) => Math.max(0, rawDue(order))
const cents = (n) => Math.round(n * 100)
/** Error text when a typed amount is more than what may be taken (null when fine). */
export const overLimit = (value, max, where = 'in all') => (num(value) > 0 && cents(num(value)) > cents(max)
  ? (max > 0 ? `Only ${rupees(max)} is due ${where} — enter ${rupees(max)} or less.` : 'Nothing is due.') : null)
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`
/** "-4.5", "3" … for a temperature: digits, one dot, a minus sign only at the start, one decimal place. */
export const signedDecimal = (v) => {
  const text = String(v || '').replace(/[^\d.-]/g, '')
  const minus = text.startsWith('-') ? '-' : ''
  return (minus + decimalInput(text.replace(/-/g, ''), 1)).slice(0, 5)
}

/** The customer's account now (cans counted, deposit, and what they owe in all).
 *  null while loading, false if it could not be read. */
function useCustomerCans(customerId) {
  const [account, setAccount] = useState(null)
  useEffect(() => {
    if (!customerId) return undefined
    let alive = true
    get(`/customers/${customerId}/cans/`).then((a) => { if (alive) setAccount(a) }).catch(() => { if (alive) setAccount(false) })
    return () => { alive = false }
  }, [customerId])
  return account
}

/** What the order will owe once its cans are counted with `back` empties: deposit worked out again, then the balance. */
function useSettlement(order, back) {
  const { company } = useAuth()
  const deposit = orderDeposit(order.cans_out || 0, back, num(company?.can_deposit))
  return { deposit, due: Math.max(0, rawDue(order) - num(order.deposit) + deposit) }
}

/** The most that may be taken with this order: what it owes (`orderDue`) plus what the customer owes on their other
 *  bills — money over the order clears those, oldest first. The server works it out again when it saves. */
export function mostFor(order, account, orderDue) {
  if (!account) return orderDue
  const billed = !!order.status && order.status !== 'confirmed'       // a billed order is already in the customer's due
  const others = num(account.due) - (billed ? rawDue(order) : 0)
  return Math.max(orderDue, orderDue + others)
}

/** "₹1,500 for this order + ₹2,000 on older bills" under the amount, when the customer owes more than this order. */
function splitHint(orderDue, most) {
  const older = Math.round((most - orderDue) * 100) / 100
  return older > 0 ? `${rupees(orderDue)} for this order + ${rupees(older)} on older bills (cleared oldest first)` : undefined
}

/** What the customer owes in total, all orders (from the cans call the form makes anyway); nothing shown when nothing is due. */
function Owes({ account }) {
  if (!account || !(num(account.due) > 0)) return null
  return <BalanceNote account={account} />
}

/** The empties counter for delivery / pickup (any empty can, old ones too), with the deposit that follows. */
function EmptiesField({ order, label, back, setBack, settle }) {
  const hint = `Each empty gives its deposit back · deposit on this order: ${depositText(settle.deposit, rupees).toLowerCase()}`
  return (
    <Field label={label} hint={hint}>
      <div className="row" style={{ gap: 10 }}>
        <Counter label="empty cans back" value={back} max={999} onChange={setBack} />
        <span className="muted" style={{ fontSize: 12.5 }}>{plural(order.cans_out || 0, 'full can')} with this order</span>
      </div>
    </Field>
  )
}

let receiversCache = null
function useReceivers() {
  const [list, setList] = useState(receiversCache)
  useEffect(() => {
    if (receiversCache) return
    get('/payments/receivers/').then((r) => { receiversCache = r; setList(r) }).catch(() => setList([]))
  }, [])
  return list
}

function Money({ label, value, onChange, hint, required, error }) {
  return (
    <Field label={label} hint={hint} required={required} error={error}>
      <div className="input-prefix"><span>₹</span>
        <input className="input" inputMode="decimal" value={value} placeholder="0" aria-label={label}
          onChange={(e) => onChange(decimalInput(e.target.value, 2))} onFocus={(e) => e.target.select()} />
      </div>
    </Field>
  )
}

/** Amount + how it was paid + who received it. `value` = { amount, mode, received_by, reference }.
 *  `max` = the most that may be taken (what is still due); more shows an error and the caller blocks saving. */
export function PaymentFields({ value, onChange, receivers, amountLabel = 'Amount received', hint, max }) {
  const set = (k, v) => onChange({ ...value, [k]: v })
  const limitHint = max === undefined ? hint : `${hint ? `${hint} · ` : ''}at most ${rupees(max)}`
  return (
    <div className="form-grid">
      <Money label={amountLabel} value={value.amount} onChange={(v) => set('amount', v)} hint={limitHint}
        error={max === undefined ? null : overLimit(value.amount, max)} />
      <Field label="Paid by">
        <Segmented ariaLabel="Paid by" value={value.mode} onChange={(v) => set('mode', v)} options={MODES} />
      </Field>
      <Select label="Who received the money" value={value.received_by} onChange={(e) => set('received_by', e.target.value)}
        options={receivers || []} hint={value.mode === 'upi' ? 'Whose GPay / UPI did the money go into?' : 'Who has the cash now?'} />
      {value.mode !== 'cash'
        ? <Input label={value.mode === 'cheque' ? 'Cheque number' : 'UPI / transaction reference (optional)'} value={value.reference} maxLength={60}
          onChange={(e) => set('reference', e.target.value)} />
        : <span />}
    </div>
  )
}

/** Take money with an order — part or full. Anything over this order clears the customer's oldest unpaid bills (each
 *  bill gets its own entry); never more than they owe in all. Sits on the order page inside "Amount detail". */
export function PaymentForm({ order, onDone, amountRef }) {
  const toast = useToast()
  const { user } = useAuth()
  const receivers = useReceivers()
  const account = useCustomerCans(order.customer?.id ?? order.customer)
  const due = dueOf(order)
  const most = mostFor(order, account || null, due)
  const blank = { amount: '', mode: 'cash', received_by: `user:${user.id}`, reference: '' }
  const [pay, setPay] = useState(blank)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const submit = async (e) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const saved = await post('/payments/', { order: order.id, amount: pay.amount, mode: pay.mode, received_by: pay.received_by, reference: pay.reference, note })
      const others = (saved.cleared || []).filter((c) => c.order !== order.id)
      toast(`Payment of ${rupees(pay.amount)} recorded${others.length ? ` · also cleared ${others.map((c) => c.order_number).join(', ')}` : ''}.`)
      setPay(blank)
      setNote('')
      onDone()
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }
  if (!receivers || account === null) return <Loading />
  const typed = num(pay.amount)
  const ready = typed > 0 && pay.received_by && !overLimit(pay.amount, most)
  const older = Math.round((most - due) * 100) / 100
  return (
    <form className="stack" style={{ gap: 14 }} onSubmit={submit} aria-label="Record payment">
      <div className="row wrap" style={{ gap: 6 }}>
        {due > 0 && <button type="button" className="chip" onClick={() => setPay((x) => ({ ...x, amount: due.toFixed(2) }))}>Full balance {rupees(due)}</button>}
        {num(order.deposit) > 0 && num(order.deposit) < due && (
          <button type="button" className="chip" onClick={() => setPay((x) => ({ ...x, amount: num(order.deposit).toFixed(2) }))}>
            Can deposit only {rupees(order.deposit)}
          </button>
        )}
        {older > 0 && (
          <button type="button" className="chip" onClick={() => setPay((x) => ({ ...x, amount: most.toFixed(2) }))}>All dues {rupees(most)}</button>
        )}
      </div>
      <div className="form-grid">
        <Field label="Amount received" required hint={splitHint(due, most) || `Balance ${rupees(due)}`} error={overLimit(pay.amount, most)}>
          <div className="input-prefix"><span>₹</span>
            <input ref={amountRef} className="input" inputMode="decimal" value={pay.amount} placeholder="0" aria-label="Amount received"
              onChange={(e) => setPay((x) => ({ ...x, amount: decimalInput(e.target.value, 2) }))} onFocus={(e) => e.target.select()} />
          </div>
        </Field>
        <Field label="Paid by">
          <Segmented ariaLabel="Paid by" value={pay.mode} onChange={(v) => setPay((x) => ({ ...x, mode: v }))} options={MODES} />
        </Field>
        <Select label="Who received the money" value={pay.received_by} onChange={(e) => setPay((x) => ({ ...x, received_by: e.target.value }))}
          options={receivers} hint={pay.mode === 'upi' ? 'Whose GPay / UPI did the money go into?' : 'Who has the cash now?'} />
        {pay.mode !== 'cash'
          ? <Input label={pay.mode === 'cheque' ? 'Cheque number' : 'UPI / transaction reference (optional)'} value={pay.reference} maxLength={60}
            onChange={(e) => setPay((x) => ({ ...x, reference: e.target.value }))} />
          : <Input label="Note (optional)" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />}
      </div>
      <ErrorNote error={error} />
      <div className="row" style={{ gap: 10 }}>
        <Button type="submit" kind="success" icon="check" busy={busy} disabled={!ready || busy}>Save payment</Button>
        {typed > 0 && !overLimit(pay.amount, most) && (
          <span className="muted" style={{ fontSize: 12.5 }}>
            {cents(typed) < cents(due) ? `${rupees(due - typed)} will still be due on this order.`
              : cents(typed) === cents(due) ? 'Order will be fully paid.'
                : `Order fully paid · ${rupees(typed - due)} goes to older bills, oldest first.`}
          </span>
        )}
      </div>
    </form>
  )
}

/** order: { id, total, deposit, paid/due, customer: {id} | customer, delivery_address? } */
export function DispatchModal({ order, onDone, onClose }) {
  const toast = useToast()
  const printer = usePrinter()
  const last = readLast()
  const due = dueOf(order)
  const [drivers, setDrivers] = useState(null)
  const [vehicles, setVehicles] = useState([])
  const [addresses, setAddresses] = useState([])
  const [f, setF] = useState({ driver: '', vehicle: '', vehicle_number: '', instructions: '', collect: due > 0, cash: due ? due.toFixed(2) : '',
    changeDrop: false, address_id: '', address: '', landmark: '', receiver_name: '', receiver_mobile: '', printChallan: true,
    temperature: '' })
  const [owes, setOwes] = useState(null)       // the customer's balance, all orders
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }))
  const customerId = order.customer?.id ?? order.customer

  useEffect(() => {
    Promise.all([get('/drivers/'), get('/vehicles/'), customerId ? get(`/customers/${customerId}/`) : Promise.resolve(null)])
      .then(([d, v, c]) => {
        const activeDrivers = d.filter((x) => x.is_active)
        const activeVehicles = v.filter((x) => x.is_active)
        setDrivers(activeDrivers)
        setVehicles(activeVehicles)
        setAddresses((c?.addresses || []).filter((a) => a.is_active))
        setOwes(c?.account || null)
        setF((x) => ({
          ...x,
          driver: activeDrivers.some((dr) => dr.id === last.driver) ? String(last.driver) : activeDrivers.length === 1 ? String(activeDrivers[0].id) : '',
          vehicle: activeVehicles.some((ve) => ve.id === last.vehicle) ? String(last.vehicle) : '',
          address_id: order.delivery_address?.id ? String(order.delivery_address.id) : '',
        }))
      })
      .catch(setError)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customerId])

  const submit = async () => {
    setBusy(true)
    setError(null)
    const body = { driver: Number(f.driver), instructions: f.instructions, cash_to_collect: f.collect && f.cash ? f.cash : null,
      temperature: f.temperature === '' || f.temperature === '-' ? null : f.temperature }
    if (f.vehicle === 'typed') body.vehicle_number = f.vehicle_number
    else if (f.vehicle) body.vehicle = Number(f.vehicle)
    if (f.changeDrop) {
      if (f.address_id && f.address_id !== String(order.delivery_address?.id || '')) body.delivery_address = Number(f.address_id)
      const drop = {}
      if (f.address.trim()) drop.address = f.address
      if (f.landmark.trim()) drop.landmark = f.landmark
      if (f.receiver_name.trim()) drop.receiver_name = f.receiver_name
      if (f.receiver_mobile) drop.receiver_mobile = f.receiver_mobile
      if (Object.keys(drop).length) body.drop = drop
    }
    try {
      const updated = await post(`/orders/${order.id}/dispatch/`, body)
      saveLast(body.driver, body.vehicle)
      toast(`${updated.number} is out for delivery · challan ${updated.challan_number}.`)
      if (f.printChallan) {
        try { await printer.challan(order.id) } catch (e) { toast(`Printing failed: ${e.message}`, 'error') }
      }
      onDone(updated)
    } catch (e) {
      setError(e)
      setBusy(false)
    }
  }

  return (
    <Modal title="Dispatch order" sub={`${order.number}${order.cans_out ? ` · ${order.cans_out} full cans out, ${order.cans_returned || 0} empties to bring back` : ''}`}
      size="wide" onClose={onClose} busy={busy} footer={<>
        <Button onClick={onClose} disabled={busy}>Cancel</Button>
        <Button kind="primary" icon="truck" busy={busy} onClick={submit}
          disabled={!f.driver || (f.vehicle === 'typed' && !f.vehicle_number.trim()) || (f.collect && !!overLimit(f.cash, due, 'on this order'))}>
          Dispatch{f.printChallan ? ' & print challan' : ''}
        </Button>
      </>}>
      {!drivers ? <Loading /> : (
        <div className="stack" style={{ gap: 18 }}>
          <div>
            <div className="section-label">Driver</div>
            {!drivers.length ? <div className="alert alert-warn"><Icon name="alert" size={16} />No drivers yet. The owner adds them under Drivers &amp; vehicles.</div> : (
              <div className="choice-grid">
                {drivers.map((d) => (
                  <button type="button" key={d.id} className="choice" aria-pressed={f.driver === String(d.id)} onClick={() => set('driver', String(d.id))}>
                    <b>{d.name}</b><span>{d.mobile}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="form-grid">
            <Select label="Vehicle" value={f.vehicle} onChange={(e) => set('vehicle', e.target.value)} placeholder="No vehicle / on foot"
              options={[...vehicles.map((v) => ({ value: String(v.id), label: `${v.number}${v.description ? ` — ${v.description}` : ''}` })), { value: 'typed', label: 'Other (type the number)…' }]} />
            {f.vehicle === 'typed'
              ? <Input label="Vehicle number" value={f.vehicle_number} onChange={(e) => set('vehicle_number', e.target.value.toUpperCase())} placeholder="MH12AB1234" />
              : <span />}
            <Input label="Instructions for the driver" value={f.instructions} onChange={(e) => set('instructions', e.target.value)}
              fieldClass="span-2" placeholder="e.g. Call before reaching" maxLength={300} />
          </div>
          <div className="row wrap" style={{ gap: 18 }}>
            <div style={{ width: 170 }}><Input label="Product temperature (°C)" inputMode="decimal" value={f.temperature} placeholder="e.g. 4"
              onChange={(e) => set('temperature', signedDecimal(e.target.value))} /></div>
          </div>
          <Owes account={owes} />
          <div className="row wrap" style={{ gap: 18 }}>
            <Check checked={f.collect} onChange={(v) => set('collect', v)}>Driver collects money</Check>
            {f.collect && <div style={{ width: 280 }}><Money label="Amount to collect" value={f.cash} onChange={(v) => set('cash', v)}
              hint={`Still due ${rupees(due)} (bill + can deposit − paid)`} error={overLimit(f.cash, due, 'on this order')} /></div>}
          </div>
          <div>
            <Check checked={f.changeDrop} onChange={(v) => set('changeDrop', v)}>Change the drop details for this trip only</Check>
            {f.changeDrop && (
              <div className="form-grid" style={{ marginTop: 12 }}>
                {addresses.length > 1 && (
                  <Select label="Saved drop location" value={f.address_id} onChange={(e) => set('address_id', e.target.value)} fieldClass="span-2"
                    options={addresses.map((a) => ({ value: String(a.id), label: `${a.label} — ${a.address.slice(0, 70)}` }))} />
                )}
                <Textarea label="Different address (optional)" rows={2} value={f.address} onChange={(e) => set('address', e.target.value)} fieldClass="span-2" />
                <Input label="Landmark" value={f.landmark} onChange={(e) => set('landmark', e.target.value)} />
                <Input label="Receiver name" value={f.receiver_name} onChange={(e) => set('receiver_name', e.target.value)} />
                <Input label="Receiver mobile" inputMode="numeric" value={f.receiver_mobile} onChange={(e) => set('receiver_mobile', digits(e.target.value))} />
              </div>
            )}
          </div>
          <Check checked={f.printChallan} onChange={(v) => set('printChallan', v)}>Print the delivery challan now (2 copies)</Check>
          <ErrorNote error={error} />
        </div>
      )}
    </Modal>
  )
}

/** Record what happened on the trip: delivered (who received, empties back, money taken) or not delivered. */
export function DeliveryModal({ order, trip, onDone, onClose }) {
  const { meta, can } = useAuth()
  const mayPay = can('ledger.add_payment')
  const toast = useToast()
  const receivers = useReceivers()
  const due = dueOf(order)
  const account = useCustomerCans(order.customer?.id ?? order.customer)
  const [outcome, setOutcome] = useState(null)
  const [f, setF] = useState({ received_by: trip?.drop?.receiver_name || '', at: localDateTime(), signed: true, back: order.cans_returned || 0,
    reason: '', note: '' })
  const [pay, setPay] = useState({ amount: trip?.cash_to_collect ? num(trip.cash_to_collect).toFixed(2) : '', mode: 'cash',
    received_by: trip?.driver ? `driver:${trip.driver}` : '', reference: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }))
  const settle = useSettlement(order, f.back)
  const most = mostFor(order, account || null, settle.due)

  const submit = async () => {
    setBusy(true)
    setError(null)
    const body = outcome === 'delivered'
      ? { delivered: true, received_by: f.received_by, delivered_at: new Date(f.at).toISOString(), signed_challan_received: f.signed,
        cans_returned: f.back, payment: mayPay && num(pay.amount) > 0 ? pay : null }
      : { delivered: false, fail_reason: f.reason, fail_note: f.note }
    try {
      const updated = await post(`/orders/${order.id}/delivery/`, body)
      toast(outcome === 'delivered' ? `${updated.number} delivered.` : `${updated.number} marked not delivered.`)
      onDone(updated)
    } catch (e) {
      setError(e)
      setBusy(false)
    }
  }

  const ready = outcome === 'delivered'
    ? f.received_by.trim() && f.at && account !== null
      && (!mayPay || (!overLimit(pay.amount, most) && (!(num(pay.amount) > 0) || pay.received_by)))
    : outcome === 'failed' ? f.reason && (f.reason !== 'other' || f.note.trim()) : false
  return (
    <Modal title="Delivery result" sub={`${order.number}${due ? ` · ${rupees(due)} still due` : ' · fully paid'}`} size="wide" onClose={onClose} busy={busy} footer={<>
      <Button onClick={onClose} disabled={busy}>Cancel</Button>
      <Button kind={outcome === 'failed' ? 'danger' : 'success'} busy={busy} disabled={!ready} onClick={submit}>Save result</Button>
    </>}>
      <div className="stack" style={{ gap: 18 }}>
        <div className="choice-grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
          <button type="button" className="choice" aria-pressed={outcome === 'delivered'} onClick={() => setOutcome('delivered')}>
            <b style={{ color: 'var(--green)' }}><Icon name="check" size={15} /> Delivered</b><span>Signed challan came back</span>
          </button>
          <button type="button" className="choice" aria-pressed={outcome === 'failed'} onClick={() => setOutcome('failed')}>
            <b style={{ color: 'var(--red)' }}><Icon name="x" size={15} /> Not delivered</b><span>Goods came back</span>
          </button>
        </div>
        {outcome === 'delivered' && <>
          <Owes account={account} />
          <div className="form-grid">
            <Input label="Received by" required value={f.received_by} onChange={(e) => set('received_by', e.target.value)} />
            <Input label="Delivered at" type="datetime-local" value={f.at} max={localDateTime()} onChange={(e) => set('at', e.target.value)} />
            <EmptiesField order={order} label="Empty cans the driver brought back" back={f.back} setBack={(v) => set('back', v)} settle={settle} />
            <div style={{ alignSelf: 'center' }}><Check checked={f.signed} onChange={(v) => set('signed', v)}>Signed challan received</Check></div>
          </div>
          <div>
            {mayPay ? <div className="section-label">Money collected on delivery (leave the amount empty if none)</div>
              : <p className="muted" style={{ fontSize: 13 }}>Money is recorded by the owner or a colleague allowed to record payments.</p>}
            {mayPay && (!receivers ? <Loading /> : <PaymentFields value={pay} onChange={setPay} receivers={receivers} max={most}
              hint={[trip?.cash_to_collect ? `Driver was to collect ${rupees(trip.cash_to_collect)}` : '', splitHint(settle.due, most)].filter(Boolean).join(' · ') || undefined} />)}
          </div>
        </>}
        {outcome === 'failed' && (
          <div className="stack">
            <div className="row wrap" style={{ gap: 6 }}>
              {(meta?.fail_reasons || []).map((r) => (
                <button type="button" key={r.value} className="chip" aria-pressed={f.reason === r.value} onClick={() => set('reason', r.value)}>{r.label}</button>
              ))}
            </div>
            <Input label={f.reason === 'other' ? 'What happened' : 'Note (optional)'} required={f.reason === 'other'} value={f.note}
              onChange={(e) => set('note', e.target.value)} maxLength={300} />
            <p className="muted" style={{ fontSize: 13 }}>The order waits as “Not delivered” until it is dispatched again, or the owner cancels it. Its cans are not counted.</p>
          </div>
        )}
        <ErrorNote error={error} />
      </div>
    </Modal>
  )
}

/** Customer pickup handed over at the counter: who took it, empties back, money taken. */
export function CollectModal({ order, onDone, onClose }) {
  const toast = useToast()
  const { user, can } = useAuth()
  const mayPay = can('ledger.add_payment')
  const receivers = useReceivers()
  const due = dueOf(order)
  const account = useCustomerCans(order.customer?.id ?? order.customer)
  const [f, setF] = useState({ received_by: order.customer?.contact_person || order.contact_person || '', at: localDateTime(), back: order.cans_returned || 0 })
  const [pay, setPay] = useState({ amount: due ? due.toFixed(2) : '', mode: 'cash', received_by: `user:${user.id}`, reference: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const settle = useSettlement(order, f.back)
  const most = mostFor(order, account || null, settle.due)
  const submit = async () => {
    setBusy(true)
    setError(null)
    try {
      const updated = await post(`/orders/${order.id}/collect/`, { received_by: f.received_by, cans_returned: f.back,
        payment: mayPay && num(pay.amount) > 0 ? pay : null, collected_at: new Date(f.at).toISOString() })
      toast(`${updated.number} collected by ${f.received_by}.`)
      onDone(updated)
    } catch (e) {
      setError(e)
      setBusy(false)
    }
  }
  return (
    <Modal title="Customer pickup" sub={`${order.number}${due ? ` · ${rupees(due)} to collect` : ' · fully paid'}`} size="wide" onClose={onClose} busy={busy} footer={<>
      <Button onClick={onClose} disabled={busy}>Cancel</Button>
      <Button kind="success" icon="hand" busy={busy} onClick={submit}
        disabled={!f.received_by.trim() || account === null
          || (mayPay && (!!overLimit(pay.amount, most) || (num(pay.amount) > 0 && !pay.received_by)))}>
        Mark collected
      </Button>
    </>}>
      <div className="stack" style={{ gap: 18 }}>
        <Owes account={account} />
        <div className="form-grid">
          <Input label="Collected by" required value={f.received_by} onChange={(e) => setF((x) => ({ ...x, received_by: e.target.value }))} />
          <Input label="Collected at" type="datetime-local" value={f.at} max={localDateTime()} onChange={(e) => setF((x) => ({ ...x, at: e.target.value }))} />
          <EmptiesField order={order} label="Empty cans brought back" back={f.back} setBack={(v) => setF((x) => ({ ...x, back: v }))} settle={settle} />
        </div>
        {mayPay && (
          <div>
            <div className="section-label">Money taken now (leave the amount empty if paid later)</div>
            {!receivers ? <Loading /> : <PaymentFields value={pay} onChange={setPay} receivers={receivers} max={most} hint={splitHint(settle.due, most)} />}
          </div>
        )}
        <ErrorNote error={error} />
      </div>
    </Modal>
  )
}

/** How `amount` (₹) splits over bills, oldest first, as the server splits it: each bill with `piece` (what it gets) and
 *  `after` (what it still owes then). */
function splitOverBills(bills, amount) {
  let left = cents(amount)
  return bills.map((b) => {
    const balance = cents(num(b.balance))
    const piece = Math.max(0, Math.min(left, balance))
    left -= piece
    return { ...b, piece: piece / 100, after: (balance - piece) / 100 }
  })
}

/** Money a customer pays against their dues, not for one order (the customer page's "Receive payment"): it clears their
 *  oldest unpaid bills first, and the window shows which ones before saving. Part payments are fine; never more than
 *  they owe in all. `dues` = GET /customers/<id>/bills/ ({ due, paid_extra, bills: [{ order, number, invoice_number,
 *  date, balance }] }, oldest first). */
export function ReceivePaymentModal({ customer, dues, onDone, onClose }) {
  const toast = useToast()
  const { user } = useAuth()
  const receivers = useReceivers()
  const due = Math.max(0, num(dues.due))
  const [pay, setPay] = useState({ amount: due ? due.toFixed(2) : '', mode: 'cash', received_by: `user:${user.id}`, reference: '' })
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const typed = num(pay.amount)
  const tooMuch = overLimit(pay.amount, due)
  const plan = splitOverBills(dues.bills, typed)
  const billsTotal = dues.bills.reduce((t, b) => t + num(b.balance), 0)
  const credit = Math.round((billsTotal - due) * 100) / 100
  const submit = async () => {
    setBusy(true)
    setError(null)
    try {
      const saved = await post('/payments/', { customer: customer.id, amount: pay.amount, mode: pay.mode, received_by: pay.received_by,
        reference: pay.reference, note })
      const bills = (saved.cleared || []).map((c) => c.order_number).join(', ')
      toast(`${rupees(pay.amount)} received from ${customer.name}${bills ? ` · went to ${bills}` : ''}.`)
      onDone()
    } catch (e) {
      setError(e)
      setBusy(false)
    }
  }
  return (
    <Modal title={`Receive payment — ${customer.name}`} sub={`Owes ${rupees(due)} in all · the money clears the oldest bills first`}
      size="wide" onClose={onClose} busy={busy} footer={<>
        <Button onClick={onClose} disabled={busy}>Cancel</Button>
        <Button kind="success" icon="check" busy={busy} disabled={!(typed > 0) || !!tooMuch || !pay.received_by} onClick={submit}>
          Save payment
        </Button>
      </>}>
      <div className="stack" style={{ gap: 18 }}>
        <div className="row wrap" style={{ gap: 6 }}>
          <button type="button" className="chip" onClick={() => setPay((x) => ({ ...x, amount: due.toFixed(2) }))}>All dues {rupees(due)}</button>
        </div>
        {!receivers ? <Loading /> : (
          <div className="form-grid">
            <Money label="Amount received" value={pay.amount} onChange={(v) => setPay((x) => ({ ...x, amount: v }))}
              hint="Type less for a part payment" error={tooMuch} />
            <Field label="Paid by">
              <Segmented ariaLabel="Paid by" value={pay.mode} onChange={(v) => setPay((x) => ({ ...x, mode: v }))} options={MODES} />
            </Field>
            <Select label="Who received the money" value={pay.received_by} onChange={(e) => setPay((x) => ({ ...x, received_by: e.target.value }))}
              options={receivers} hint={pay.mode === 'upi' ? 'Whose GPay / UPI did the money go into?' : 'Who has the cash now?'} />
            {pay.mode !== 'cash'
              ? <Input label={pay.mode === 'cheque' ? 'Cheque number' : 'UPI / transaction reference (optional)'} value={pay.reference} maxLength={60}
                onChange={(e) => setPay((x) => ({ ...x, reference: e.target.value }))} />
              : <Input label="Note (optional)" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />}
          </div>
        )}
        <div>
          <div className="section-label">Where the money goes</div>
          <div className="amount-box" role="table" aria-label="Bills this payment clears">
            {plan.map((b) => (
              <div key={b.order} className="amount-row" role="row">
                <span>{b.invoice_number || b.number}<small>{b.invoice_number ? `order ${b.number} · ` : ''}owes {rupees(b.balance)}</small></span>
                <b style={{ color: b.piece > 0 ? (b.after > 0 ? 'var(--primary)' : 'var(--green)') : 'var(--muted)' }}>
                  {b.piece <= 0 ? 'not touched' : b.after > 0 ? `${rupees(b.piece)} · ${rupees(b.after)} left` : `${rupees(b.piece)} · fully paid`}
                </b>
              </div>
            ))}
          </div>
          {credit > 0 && (
            <p className="muted" style={{ fontSize: 12.5, marginTop: 8 }}>
              The bills add up to {rupees(billsTotal)}, but {customer.name} has {rupees(credit)} in credit (paid extra or cans given back),
              so they owe {rupees(due)}.
            </p>
          )}
        </div>
        <ErrorNote error={error} />
      </div>
    </Modal>
  )
}
