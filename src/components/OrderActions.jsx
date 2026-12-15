// components/OrderActions.jsx — the forms used on the order page and the dispatch desk: dispatch, delivery result,
// customer pickup, and recording a payment (cash or UPI / GPay, and who received the money).
// Limits (same as the server): no payment more than what is still due; no more empties back than the cans the
// customer holds. At delivery / pickup the deposit is worked out again from the empties really brought back.
import { useEffect, useState } from 'react'
import { useAuth } from '../app/auth'
import Icon from '../app/icons'
import { usePrinter } from '../app/printing'
import { BalanceNote, Button, Check, Counter, ErrorNote, Field, Input, Loading, Modal, Segmented, Select, Textarea, useToast } from '../app/ui'
import { get, post } from '../lib/api'
import { orderDeposit } from '../lib/cans'
import { decimalInput, digits, localDateTime, num, rupees } from '../lib/format'

const LAST = 'ss.lastTrip'
/** The driver and vehicle used last time (pre-chosen next time). */
export const readLast = () => { try { return JSON.parse(localStorage.getItem(LAST)) || {} } catch { return {} } }
export const saveLast = (driver, vehicle) => { try { localStorage.setItem(LAST, JSON.stringify({ driver, vehicle })) } catch { /* fine */ } }
const MODES = [{ value: 'cash', label: 'Cash' }, { value: 'upi', label: 'UPI / GPay' }, { value: 'bank', label: 'Bank' }, { value: 'cheque', label: 'Cheque' }]
const rawDue = (order) => num(order.due ?? (num(order.total) + num(order.deposit) - num(order.paid)))
const dueOf = (order) => Math.max(0, rawDue(order))
const cents = (n) => Math.round(n * 100)
/** Error text when a typed amount is more than what is still due (null when fine). */
export const overLimit = (value, max) => (num(value) > 0 && cents(num(value)) > cents(max)
  ? (max > 0 ? `Only ${rupees(max)} is still due — enter ${rupees(max)} or less.` : 'Nothing is due — this order is fully paid.') : null)
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`
/** "-4.5", "3" … for a temperature: digits, one dot, a minus sign only at the start, one decimal place. */
export const signedDecimal = (v) => {
  const text = String(v || '').replace(/[^\d.-]/g, '')
  const minus = text.startsWith('-') ? '-' : ''
  return (minus + decimalInput(text.replace(/-/g, ''), 1)).slice(0, 5)
}

/** The customer's cans and deposit as counted now (what delivery / pickup checks the empties against).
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
function useSettlement(order, account, back) {
  const { company } = useAuth()
  const perCan = num(company?.can_deposit)
  if (!account) return { deposit: num(order.deposit), due: dueOf(order), held: null, failed: account === false }
  const deposit = orderDeposit(order.cans_out || 0, back, perCan, num(account.deposit))
  return { deposit, due: Math.max(0, rawDue(order) - num(order.deposit) + deposit), held: num(account.cans) }
}

/** The empties counter for delivery / pickup, capped at the cans the customer holds, with the deposit that follows. */
/** What the customer owes in total, all orders (from the cans call the form makes anyway); nothing shown when nothing is due. */
function Owes({ account }) {
  if (!account || !(num(account.due) > 0)) return null
  return <BalanceNote account={account} />
}

function EmptiesField({ order, label, back, setBack, allowPrevious, setAllowPrevious, settle }) {
  const { held, deposit, failed } = settle
  const previousCans = held !== null && allowPrevious ? Math.max(0, back - held) : 0
  const hint = failed ? 'Could not read the cans the customer holds — the number is checked when you save.'
    : held === null ? 'Checking the cans the customer holds…'
    : `Customer holds ${plural(held, 'can')} · ${previousCans > 0 ? `${held} tracked + ${previousCans} previous untracked` : allowPrevious ? 'including previous untracked cans' : `at most ${held} back`} · deposit ${deposit > 0 ? `take ${rupees(deposit)}` : deposit < 0 ? `give back ${rupees(-deposit)}` : '₹0'}`
  return (
    <Field label={label} hint={hint} error={held !== null && !allowPrevious && back > held ? `They hold only ${plural(held, 'can')}.` : null}>
      <div className="stack" style={{ gap: 8 }}>
        <div className="row" style={{ gap: 10 }}>
          <Counter label="empty cans back" value={back} max={allowPrevious ? 999 : (held ?? 1000)} onChange={setBack} />
          <span className="muted" style={{ fontSize: 12.5 }}>{plural(order.cans_out || 0, 'full can')} with this order</span>
        </div>
        {held !== null && (
          <Check checked={allowPrevious} onChange={(v) => { setAllowPrevious(v); if (!v && back > held) setBack(held) }}>
            Customer also had previous untracked cans
          </Check>
        )}
      </div>
    </Field>
  )
}

let receiversCache = null
export function useReceivers() {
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
      <Select label="Received by / sent to" value={value.received_by} onChange={(e) => set('received_by', e.target.value)}
        options={receivers || []} hint={value.mode === 'cash' ? 'Who has the cash now?' : 'Whose account / GPay did the money go into?'} />
      {value.mode !== 'cash'
        ? <Input label={value.mode === 'cheque' ? 'Cheque number' : 'UPI / transaction reference (optional)'} value={value.reference} maxLength={60}
          onChange={(e) => set('reference', e.target.value)} />
        : <span />}
    </div>
  )
}

/** One blank split-payment line. The money can be in cash, online, or sent to a staff member's account (the receiver
 *  dropdown lists the owner, counter staff, drivers and staff members). */
export const blankLine = (received_by) => ({ amount: '', mode: 'cash', received_by, reference: '', note: '' })
export const linesTotal = (lines) => lines.reduce((s, l) => s + num(l.amount), 0)
/** Payment lines ready to send: only the ones with an amount, trimmed to what the server takes. */
export const filledLines = (lines) => lines.filter((l) => num(l.amount) > 0)
  .map((l) => ({ amount: l.amount, mode: l.mode, received_by: l.received_by, reference: l.mode === 'cash' ? '' : l.reference,
    note: l.mode === 'cash' ? l.note : '' }))
/** Whether the lines can be saved against a balance of `max`: at least one amount, every amount has a receiver, and the
 *  total is not more than what is due. */
export const linesReady = (lines, max) => {
  const filled = filledLines(lines)
  return filled.length > 0 && filled.every((l) => l.received_by) && cents(linesTotal(lines)) <= cents(max)
}

/** The money-received lines: amount + how it was paid + who got it (cash now, online, or into a staff member's
 *  account), one or more, so a customer who pays part in cash and part online is recorded as each. `max` = what is
 *  still due; more than that shows an error and the caller blocks saving. */
export function SplitPaymentFields({ lines, setLines, receivers, due, firstRef }) {
  const setLine = (i, changes) => setLines(lines.map((l, j) => (j === i ? { ...l, ...changes } : l)))
  const addLine = () => setLines([...lines, blankLine(lines[lines.length - 1]?.received_by || (receivers?.[0]?.value ?? ''))])
  const removeLine = (i) => setLines(lines.filter((_, j) => j !== i))
  const total = linesTotal(lines)
  const over = cents(total) > cents(due)
  const many = lines.length > 1
  return (
    <div className="stack" style={{ gap: 14 }}>
      {lines.map((l, i) => (
        <div key={i} className={many ? 'pay-line' : ''} style={many ? { borderTop: i ? '1px solid var(--line)' : undefined, paddingTop: i ? 12 : 0 } : undefined}>
          {many && (
            <div className="row" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
              <span className="section-label" style={{ margin: 0 }}>Payment {i + 1}</span>
              <button type="button" className="link" onClick={() => removeLine(i)}>Remove</button>
            </div>
          )}
          <div className="form-grid">
            <Field label={many ? 'Amount' : 'Amount received'} required hint={!many ? `Balance ${rupees(due)} · at most this` : undefined}
              error={i === 0 && over ? overLimit(total, due) : null}>
              <div className="input-prefix"><span>₹</span>
                <input ref={i === 0 ? firstRef : undefined} className="input" inputMode="decimal" value={l.amount} placeholder="0"
                  aria-label={`Amount ${i + 1}`} onChange={(e) => setLine(i, { amount: decimalInput(e.target.value, 2) })}
                  onFocus={(e) => e.target.select()} />
              </div>
            </Field>
            <Field label="Paid by">
              <Segmented ariaLabel="Paid by" value={l.mode} onChange={(v) => setLine(i, { mode: v })} options={MODES} />
            </Field>
            <Select label="Received by / sent to" value={l.received_by} onChange={(e) => setLine(i, { received_by: e.target.value })}
              options={receivers || []} hint={l.mode === 'cash' ? 'Who has the cash now?' : 'Whose account / GPay did the money go into?'} />
            {l.mode !== 'cash'
              ? <Input label={l.mode === 'cheque' ? 'Cheque number' : 'UPI / transaction reference (optional)'} value={l.reference} maxLength={60}
                onChange={(e) => setLine(i, { reference: e.target.value })} />
              : <Input label="Note (optional)" value={l.note} maxLength={200} onChange={(e) => setLine(i, { note: e.target.value })} />}
          </div>
        </div>
      ))}
      <div className="row wrap" style={{ gap: 12 }}>
        <Button type="button" size="sm" kind="ghost" icon="plus" onClick={addLine}>Add another payment</Button>
        {total > 0 && (
          <span className="muted" style={{ fontSize: 12.5 }}>
            {many && <>Total {rupees(total)} · </>}
            {over ? `That is more than the ${rupees(due)} due.`
              : cents(total) === cents(due) ? 'This fully pays the balance.' : `${rupees(due - total)} will still be due.`}
          </span>
        )}
      </div>
    </div>
  )
}

/** Record money received against an order — part or full, never more than what is still due, split across cash /
 *  online / a staff member's account if needed. Sits on the order page inside "Amount detail" (printing an invoice
 *  does not mean it is paid). */
export function PaymentForm({ order, onDone, amountRef }) {
  const toast = useToast()
  const { user } = useAuth()
  const receivers = useReceivers()
  const due = dueOf(order)
  const [lines, setLines] = useState([blankLine(`user:${user.id}`)])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const submit = async (e) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const payments = filledLines(lines)
      await post('/payments/', { order: order.id, payments })
      toast(`Payment of ${rupees(linesTotal(lines))} recorded.`)
      setLines([blankLine(`user:${user.id}`)])
      onDone()
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }
  if (!receivers) return <Loading />
  const setAmount = (amount) => setLines([{ ...blankLine(`user:${user.id}`), ...lines[0], amount }])
  return (
    <form className="stack" style={{ gap: 14 }} onSubmit={submit} aria-label="Record payment">
      <div className="row wrap" style={{ gap: 6 }}>
        <button type="button" className="chip" onClick={() => setAmount(due.toFixed(2))}>Full balance {rupees(due)}</button>
        {num(order.deposit) > 0 && num(order.deposit) < due && (
          <button type="button" className="chip" onClick={() => setAmount(num(order.deposit).toFixed(2))}>
            Can deposit only {rupees(order.deposit)}
          </button>
        )}
      </div>
      <SplitPaymentFields lines={lines} setLines={setLines} receivers={receivers} due={due} firstRef={amountRef} />
      <ErrorNote error={error} />
      <div className="row" style={{ gap: 10 }}>
        <Button type="submit" kind="success" icon="check" busy={busy} disabled={!linesReady(lines, due) || busy}>Save payment</Button>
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
          disabled={!f.driver || (f.vehicle === 'typed' && !f.vehicle_number.trim()) || (f.collect && !!overLimit(f.cash, due))}>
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
              hint={`Still due ${rupees(due)} (bill + can deposit − paid)`} error={overLimit(f.cash, due)} /></div>}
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
    allowPrevious: true, reason: '', note: '' })
  const [pay, setPay] = useState({ amount: trip?.cash_to_collect ? num(trip.cash_to_collect).toFixed(2) : '', mode: 'cash',
    received_by: trip?.driver ? `driver:${trip.driver}` : '', reference: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }))
  const settle = useSettlement(order, account, f.back)
  const tooManyBack = settle.held !== null && !f.allowPrevious && f.back > settle.held

  const submit = async () => {
    setBusy(true)
    setError(null)
    const previousCans = settle.held !== null && f.allowPrevious ? Math.max(0, f.back - settle.held) : 0
    const body = outcome === 'delivered'
      ? { delivered: true, received_by: f.received_by, delivered_at: new Date(f.at).toISOString(), signed_challan_received: f.signed,
        cans_returned: f.back, previous_cans: previousCans, payment: mayPay && num(pay.amount) > 0 ? pay : null }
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
    ? f.received_by.trim() && f.at && account !== null && !tooManyBack
      && (!mayPay || (!overLimit(pay.amount, settle.due) && (!(num(pay.amount) > 0) || pay.received_by)))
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
            <EmptiesField order={order} label="Empty cans the driver brought back" back={f.back} setBack={(v) => set('back', v)}
              allowPrevious={f.allowPrevious} setAllowPrevious={(v) => set('allowPrevious', v)} settle={settle} />
            <div style={{ alignSelf: 'center' }}><Check checked={f.signed} onChange={(v) => set('signed', v)}>Signed challan received</Check></div>
          </div>
          <div>
            {mayPay ? <div className="section-label">Money collected on delivery (leave the amount empty if none)</div>
              : <p className="muted" style={{ fontSize: 13 }}>Money is recorded by the owner or a colleague allowed to record payments.</p>}
            {mayPay && (!receivers ? <Loading /> : <PaymentFields value={pay} onChange={setPay} receivers={receivers} max={settle.due}
              hint={trip?.cash_to_collect ? `Driver was to collect ${rupees(trip.cash_to_collect)}` : undefined} />)}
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
  const [f, setF] = useState({ received_by: order.customer?.contact_person || order.contact_person || '', at: localDateTime(), back: order.cans_returned || 0,
    allowPrevious: true })
  const [pay, setPay] = useState({ amount: due ? due.toFixed(2) : '', mode: 'cash', received_by: `user:${user.id}`, reference: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const settle = useSettlement(order, account, f.back)
  const tooManyBack = settle.held !== null && !f.allowPrevious && f.back > settle.held
  const submit = async () => {
    setBusy(true)
    setError(null)
    const previousCans = settle.held !== null && f.allowPrevious ? Math.max(0, f.back - settle.held) : 0
    try {
      const updated = await post(`/orders/${order.id}/collect/`, { received_by: f.received_by, cans_returned: f.back, previous_cans: previousCans,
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
        disabled={!f.received_by.trim() || account === null || tooManyBack
          || (mayPay && (!!overLimit(pay.amount, settle.due) || (num(pay.amount) > 0 && !pay.received_by)))}>
        Mark collected
      </Button>
    </>}>
      <div className="stack" style={{ gap: 18 }}>
        <Owes account={account} />
        <div className="form-grid">
          <Input label="Collected by" required value={f.received_by} onChange={(e) => setF((x) => ({ ...x, received_by: e.target.value }))} />
          <Input label="Collected at" type="datetime-local" value={f.at} max={localDateTime()} onChange={(e) => setF((x) => ({ ...x, at: e.target.value }))} />
          <EmptiesField order={order} label="Empty cans brought back" back={f.back} setBack={(v) => setF((x) => ({ ...x, back: v }))}
            allowPrevious={f.allowPrevious} setAllowPrevious={(v) => setF((x) => ({ ...x, allowPrevious: v }))} settle={settle} />
        </div>
        {mayPay && (
          <div>
            <div className="section-label">Money taken now (leave the amount empty if paid later)</div>
            {!receivers ? <Loading /> : <PaymentFields value={pay} onChange={setPay} receivers={receivers} max={settle.due} />}
          </div>
        )}
        <ErrorNote error={error} />
      </div>
    </Modal>
  )
}
