// components/VanStock.jsx — van stock on the trip page (17 Dec 2026). The extra on the van (loaded with no buyer yet)
// and what is left of it; extra given from it at a stop or to a shop on the route — an add-on order billed at the
// customer's rate (even over the credit limit: it then waits for the owner's approval, so the owner sees it); and the
// van count when it is back: the litres of each product and the empty cans against what should be back. A count that
// does not match needs a reason, and only the owner can close the trip with it. The server checks all of it again.
import { useEffect, useState } from 'react'
import { useAuth } from '../app/auth'
import Icon from '../app/icons'
import { Button, Card, ErrorNote, Input, Loading, Modal, useToast } from '../app/ui'
import CustomerPicker from './CustomerPicker'
import { SplitPaymentFields, blankLine, filledLines, linesTotal } from './OrderActions'
import VanLines, { blankVanLine, useActiveProducts, vanBody, vanProblem } from './VanLines'
import { get, post } from '../lib/api'
import { computeTotals } from '../lib/calc'
import { cansFor, inCans } from '../lib/cans'
import { dayTime, decimalInput, digits, num, qty, rupees } from '../lib/format'

const litres = (v, unit) => `${qty(v)} ${unit}`
const signed = (v, unit) => `${num(v) > 0 ? '+' : '−'}${qty(Math.abs(num(v)))}${unit ? ` ${unit}` : ''}`

/** Change the extra on the van (forgotten when it was sent, or loaded later). */
function ExtraModal({ trip, onClose, onSaved }) {
  const toast = useToast()
  const products = useActiveProducts()
  const [lines, setLines] = useState(trip.extra.length
    ? trip.extra.map((e) => ({ product: String(e.product), quantity: qty(e.quantity) })) : [blankVanLine()])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const problem = vanProblem(lines, products)
  const save = async () => {
    setBusy(true)
    setError(null)
    try {
      onSaved(await post(`/trips/${trip.id}/extra/`, { lines: vanBody(lines) }))
      toast('The extra on the van is saved.')
    } catch (e) {
      setError(e)
      setBusy(false)
    }
  }
  return (
    <Modal title="Extra on the van" sub={`${trip.number} · mix with no buyer yet`} onClose={onClose} busy={busy} footer={<>
      <Button onClick={onClose} disabled={busy}>Cancel</Button>
      <Button kind="primary" icon="check" busy={busy} disabled={!products || !!problem} onClick={save}>Save</Button>
    </>}>
      {!products ? <Loading /> : (
        <div className="stack" style={{ gap: 12 }}>
          <VanLines lines={lines} onChange={setLines} products={products} />
          {problem && <div className="field-error">{problem}</div>}
          <p className="muted" style={{ fontSize: 12.5, margin: 0 }}>Never less than what was already given from the van.</p>
          <ErrorNote error={error} />
        </div>
      )}
    </Modal>
  )
}

/** Extra given from the van: to a customer on the trip (their line), or to a shop on the route (a new line). */
function VanSaleModal({ trip, receivers, onClose, onSaved }) {
  const toast = useToast()
  const { company } = useAuth()
  const products = useActiveProducts()
  const driverKey = `driver:${trip.driver.id}`
  const onTrip = []                                     // the trip's customers, each once (their first line)
  for (const s of trip.stop_list) {
    if (!s.van_sale && s.outcome !== 'not_delivered' && !onTrip.some((c) => c.id === s.customer.id)) {
      onTrip.push({ ...s.customer, stop: s.id, stop_no: s.stop_no, receiver: s.receiver_name })
    }
  }
  const [who, setWho] = useState(onTrip.length ? String(onTrip[0].stop) : 'other')
  const [shop, setShop] = useState(null)                // a shop on the route (CustomerPicker)
  const [lines, setLines] = useState([blankVanLine()])
  const [receivedBy, setReceivedBy] = useState(onTrip[0]?.receiver || '')
  const [pay, setPay] = useState([blankLine(driverKey)])
  const [rates, setRates] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const atStop = onTrip.find((c) => String(c.stop) === who)
  const customer = atStop || (who === 'other' ? shop : null)
  const customerId = customer?.id

  useEffect(() => {                                     // the customer's usual rates (their special rate, else the list rate)
    if (!customerId) { setRates(null); return undefined }
    let alive = true
    get(`/customers/${customerId}/rates/`).then((list) => {
      if (alive) setRates(Object.fromEntries(list.map((r) => [r.product, r.rate ?? r.default_rate])))
    }).catch(() => { if (alive) setRates({}) })
    return () => { alive = false }
  }, [customerId])

  const left = Object.fromEntries((trip.van || []).map((v) => [v.product, num(v.left)]))
  const problem = vanProblem(lines, products, left)
  const body = vanBody(lines)
  const byId = Object.fromEntries((products || []).map((p) => [p.id, p]))
  const bill = rates ? num(computeTotals(body.map((l) => ({ quantity: l.quantity, rate: rates[l.product] ?? byId[l.product]?.default_rate ?? 0,
    gst_rate: byId[l.product]?.gst_rate || 0 })), 0, !!company?.gst_enabled, true, 0).total) : 0
  const cans = body.reduce((n, l) => n + (byId[l.product] && inCans(byId[l.product]) ? cansFor(num(l.quantity)) : 0), 0)
  const due = Math.round((bill + cans * num(trip.deposit_per_can)) * 100) / 100
  const paid = linesTotal(pay)
  const ready = customer && body.length && !problem && paid <= due + 0.001

  const pick = (value) => {
    setWho(value)
    setReceivedBy(onTrip.find((c) => String(c.stop) === value)?.receiver || '')
  }
  const save = async () => {
    setBusy(true)
    setError(null)
    try {
      const saved = await post(`/trips/${trip.id}/van-sale/`, {
        customer: customer.id, at_stop: atStop ? atStop.stop : null, lines: body, received_by: receivedBy,
        payments: trip.can.pay ? filledLines(pay).map((l) => ({ ...l, amount: decimalInput(l.amount, 2) })) : [] })
      toast(`${saved.sold.order_number}: given from the van to ${customer.name}, ${rupees(saved.sold.total)}.`)
      if (saved.sold.over_limit) {
        toast(`${customer.name} is over the credit limit: ${saved.sold.order_number} waits for the owner's approval.`, 'error')
      }
      onSaved(saved)
    } catch (e) {
      setError(e)
      setBusy(false)
    }
  }
  return (
    <Modal title="Give from the van" sub={`${trip.number} · billed at the customer's usual rate, as an add-on order`} size="wide"
      onClose={onClose} busy={busy} footer={<>
        <Button onClick={onClose} disabled={busy}>Cancel</Button>
        <Button kind="primary" icon="check" busy={busy} disabled={!ready || busy} onClick={save}>
          Save{bill > 0 ? ` · ${rupees(due)}` : ''}
        </Button>
      </>}>
      {!products ? <Loading /> : (
        <div className="stack" style={{ gap: 16 }}>
          <div>
            <div className="section-label">Given to</div>
            <div className="row wrap" style={{ gap: 6 }} role="group" aria-label="Given to">
              {onTrip.map((c) => (
                <button key={c.stop} type="button" className="chip" aria-pressed={who === String(c.stop)} onClick={() => pick(String(c.stop))}>
                  {c.stop_no}. {c.name}
                </button>
              ))}
              <button type="button" className="chip" aria-pressed={who === 'other'} onClick={() => pick('other')}>A shop on the route…</button>
            </div>
            {who === 'other' && <div style={{ marginTop: 10 }}><CustomerPicker value={shop} onChange={setShop} /></div>}
          </div>
          <div>
            <div className="section-label">What was given</div>
            <VanLines lines={lines} onChange={setLines} products={products} left={left} rates={rates} label="Given from the van" />
            {problem && <div className="field-error">{problem}</div>}
            {bill > 0 && (
              <p className="muted" style={{ fontSize: 12.5, margin: '6px 0 0' }}>
                Bill {rupees(bill)}{cans ? ` + ${cans} can${cans === 1 ? '' : 's'} deposit ${rupees(cans * num(trip.deposit_per_can))}` : ''} = {rupees(due)}.
                {atStop ? ` On its own line after line ${atStop.stop_no}.` : ' On a new line at the end of the trip.'}
              </p>
            )}
          </div>
          <Input label="Received by" value={receivedBy} maxLength={80} onChange={(e) => setReceivedBy(e.target.value)}
            placeholder="Name of the person who took it" />
          {trip.can.pay && customer && bill > 0 && (
            <div>
              <div className="section-label">Paid for it now (optional)</div>
              <SplitPaymentFields lines={pay} setLines={setPay} receivers={receivers} due={due} most={due} />
            </div>
          )}
          <ErrorNote error={error} />
        </div>
      )}
    </Modal>
  )
}

/** The extra on the van and what is left of it, with Change extra / Give from the van. */
export function VanCard({ trip, receivers, onSaved }) {
  const [modal, setModal] = useState(null)
  const closed = trip.status === 'closed'
  const van = trip.van || []
  const anyLeft = van.some((v) => num(v.left) > 0)
  const saved = (data) => { setModal(null); onSaved(data) }
  if (!van.length && !trip.extra.length && !trip.can.extra) return null
  return (
    <Card title="Extra on the van" className="mt" pad={false}
      sub={closed ? 'as loaded' : anyLeft ? 'mix with no buyer yet · what the driver gave from it is recorded here' : 'nothing left to give'}
      actions={<div className="row" style={{ gap: 8 }}>
        {trip.can.extra && <Button size="sm" icon="edit" onClick={() => setModal('extra')}>{trip.extra.length ? 'Change extra' : 'Add extra'}</Button>}
        {trip.can.sell && anyLeft && <Button size="sm" kind="success" icon="plus" onClick={() => setModal('sell')}>Give from the van</Button>}
      </div>}>
      {closed || !van.length ? (
        <p className="muted" style={{ padding: '12px 20px', margin: 0 }}>
          {trip.extra.length ? trip.extra.map((e) => `${e.name} ${litres(e.quantity, e.unit)}`).join(', ') : 'No extra on this van.'}
        </p>
      ) : (
        <div className="table-wrap">
          <table className="tbl">
            <thead><tr><th>Product</th><th className="num">Loaded as extra</th><th className="num">Not taken, came back good</th>
              <th className="num">Given from the van</th><th className="num">Left on the van</th></tr></thead>
            <tbody>
              {van.map((v) => (
                <tr key={v.product}>
                  <td className="strong">{v.name}</td>
                  <td className="num">{num(v.extra) ? litres(v.extra, v.unit) : '—'}</td>
                  <td className="num">{num(v.back_good) ? litres(v.back_good, v.unit) : '—'}</td>
                  <td className="num">{num(v.given) ? litres(v.given, v.unit) : '—'}</td>
                  <td className="num"><b>{litres(v.left, v.unit)}</b></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {modal === 'extra' && <ExtraModal trip={trip} onClose={() => setModal(null)} onSaved={saved} />}
      {modal === 'sell' && <VanSaleModal trip={trip} receivers={receivers} onClose={() => setModal(null)} onSaved={saved} />}
    </Card>
  )
}

/** The van count: when the trip is back, count what came off the van and close it; once closed, the count as kept. */
export function CountCard({ trip, onSaved }) {
  const toast = useToast()
  const { meta } = useAuth()
  const count = trip.count
  const [counted, setCounted] = useState({})            // product id → {counted, damaged}
  const [empties, setEmpties] = useState('')
  const [reason, setReason] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  if (!count) return null

  if (count.closed) {
    const diffs = count.lines.filter((l) => num(l.difference))
    const emptiesDiff = num(count.empties_counted) - num(count.empties)
    return (
      <Card title="Van count" className="mt" pad={false}
        sub={count.closed_at ? `closed ${dayTime(count.closed_at)}${count.closed_by_name ? ` by ${count.closed_by_name}` : ''}` : 'closed'}>
        {!count.lines.length ? <p className="muted" style={{ padding: '12px 20px', margin: 0 }}>{count.note || 'Not counted.'}</p> : (
          <div className="table-wrap">
            <table className="tbl">
              <thead><tr><th>Product</th><th className="num">Went out</th><th className="num">Taken</th><th className="num">Should be back</th>
                <th className="num">Counted back</th><th className="num">Difference</th></tr></thead>
              <tbody>
                {count.lines.map((l) => (
                  <tr key={l.product}>
                    <td className="strong">{l.name}</td>
                    <td className="num">{litres(num(l.sent) + num(l.extra), l.unit)}</td>
                    <td className="num">{litres(l.delivered, l.unit)}</td>
                    <td className="num">{litres(l.expected, l.unit)}</td>
                    <td className="num">{litres(l.counted, l.unit)}{num(l.damaged) > 0 && <div className="sub">{litres(l.damaged, l.unit)} damaged</div>}</td>
                    <td className="num">{num(l.difference) ? <b style={{ color: '#c2410c' }}>{signed(l.difference, l.unit)}</b> : '—'}</td>
                  </tr>
                ))}
                <tr>
                  <td className="strong">Empty cans</td><td /><td className="num">{count.empties} collected</td><td className="num">{count.empties}</td>
                  <td className="num">{count.empties_counted}</td>
                  <td className="num">{emptiesDiff ? <b style={{ color: '#c2410c' }}>{signed(emptiesDiff)}</b> : '—'}</td>
                </tr>
              </tbody>
            </table>
          </div>
        )}
        {(diffs.length > 0 || emptiesDiff !== 0) && count.reason && (
          <p style={{ padding: '10px 20px', margin: 0, fontSize: 13 }}>
            <b>Why it does not match:</b> {count.reason_label}{count.note ? ` — ${count.note}` : ''}
          </p>
        )}
      </Card>
    )
  }

  const value = (pid, key) => counted[pid]?.[key] ?? ''
  const setValue = (pid, key, v) => setCounted((c) => ({ ...c, [pid]: { ...c[pid], [key]: v } }))
  const rows = count.lines.map((l) => {
    const typed = value(l.product, 'counted')
    return { ...l, typed, difference: typed === '' ? null : num(typed) - num(l.expected) }
  })
  const missing = rows.filter((r) => r.typed === '' && num(r.expected) !== 0)
  const emptiesDiff = empties === '' ? null : num(empties) - num(count.empties)
  const differences = [...rows.filter((r) => r.difference).map((r) => `${r.name} ${signed(r.difference, r.unit)}`),
    ...(emptiesDiff ? [`empty cans ${signed(emptiesDiff)}`] : [])]
  const damagedOver = rows.find((r) => num(value(r.product, 'damaged')) > num(r.typed))
  const mayClose = trip.can.close
  const needOwner = differences.length > 0 && !trip.can.approve_difference
  const ready = mayClose && !missing.length && empties !== '' && !damagedOver && !needOwner
    && (!differences.length || (reason && (reason !== 'other' || note.trim())))

  const close = async () => {
    setBusy(true)
    setError(null)
    try {
      const saved = await post(`/trips/${trip.id}/close/`, {
        counts: rows.filter((r) => r.typed !== '').map((r) => ({ product: r.product, counted: r.typed, damaged: value(r.product, 'damaged') || '0' })),
        empties_counted: Number(empties), reason: differences.length ? reason : '', note })
      toast(`${trip.number} is closed${differences.length ? ` with a difference: ${differences.join(', ')}` : ': the van count matches'}.`)
      onSaved(saved)
    } catch (e) {
      setError(e)
      setBusy(false)
    }
  }
  return (
    <Card title="Count the van back" className="mt" pad={false}
      sub="every stop is recorded · count what came off the van, then close the trip">
      <div className="table-wrap">
        <table className="tbl count-table">
          <thead><tr><th>Product</th><th className="num">Went out<div className="sub">orders + extra</div></th><th className="num">Taken by customers</th>
            <th className="num">Should be back</th><th>Counted back</th><th>Of it damaged</th><th className="num">Difference</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.product}>
                <td className="strong">{r.name}</td>
                <td className="num">{litres(num(r.sent) + num(r.extra), r.unit)}
                  {num(r.extra) > 0 && <div className="sub">{litres(r.sent, r.unit)} + {litres(r.extra, r.unit)} extra</div>}</td>
                <td className="num">{litres(r.delivered, r.unit)}</td>
                <td className="num"><b>{litres(r.expected, r.unit)}</b>{num(r.damaged) > 0 && <div className="sub">{litres(r.damaged, r.unit)} came back damaged</div>}</td>
                <td><div className="van-qty">
                  <input className="input" inputMode="decimal" value={r.typed} placeholder={num(r.expected) ? '' : '0'} disabled={!mayClose}
                    aria-label={`Counted back: ${r.name}`} onChange={(e) => setValue(r.product, 'counted', decimalInput(e.target.value, 3))} />
                  <span>{r.unit}</span></div></td>
                <td><div className="van-qty">
                  <input className="input" inputMode="decimal" value={value(r.product, 'damaged')} placeholder="0" disabled={!mayClose}
                    aria-label={`Damaged: ${r.name}`} onChange={(e) => setValue(r.product, 'damaged', decimalInput(e.target.value, 3))} />
                  <span>{r.unit}</span></div></td>
                <td className="num">{r.difference === null ? '' : r.difference ? <b style={{ color: '#c2410c' }}>{signed(r.difference, r.unit)}</b> : <span className="badge s-paid">OK</span>}</td>
              </tr>
            ))}
            <tr>
              <td className="strong">Empty cans</td><td /><td className="num">{count.empties} collected at the stops</td>
              <td className="num"><b>{count.empties}</b></td>
              <td><input className="input" inputMode="numeric" value={empties} disabled={!mayClose} aria-label="Empty cans counted"
                style={{ maxWidth: 90 }} onChange={(e) => setEmpties(digits(e.target.value, 5))} /></td>
              <td />
              <td className="num">{emptiesDiff === null ? '' : emptiesDiff ? <b style={{ color: '#c2410c' }}>{signed(emptiesDiff)}</b> : <span className="badge s-paid">OK</span>}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <div className="stack" style={{ gap: 10, padding: '12px 20px 16px' }}>
        {damagedOver && <div className="field-error">{damagedOver.name}: the damaged part cannot be more than what was counted back.</div>}
        {differences.length > 0 && <>
          <div className="alert alert-warn" style={{ margin: 0 }}>
            <Icon name="alert" size={16} />
            <span><b>The count does not match: {differences.join(', ')}.</b>{' '}
              {needOwner ? 'Only the owner can close this trip: ask the owner to count it with you.' : 'Choose why before closing.'}</span>
          </div>
          {!needOwner && (
            <div className="row wrap" style={{ gap: 6 }} role="group" aria-label="Why the count does not match">
              {(meta?.van_count_reasons || []).map((r) => (
                <button key={r.value} type="button" className="chip" aria-pressed={reason === r.value} onClick={() => setReason(r.value)}>{r.label}</button>
              ))}
            </div>
          )}
          {!needOwner && <Input label={reason === 'other' ? 'What happened' : 'Note (optional)'} value={note} maxLength={300}
            onChange={(e) => setNote(e.target.value)} />}
        </>}
        {!mayClose && <p className="muted" style={{ margin: 0, fontSize: 12.5 }}>A colleague allowed to record deliveries counts the van back.</p>}
        <ErrorNote error={error} />
        {mayClose && (
          <div><Button kind="primary" icon="check" busy={busy} disabled={!ready || busy} onClick={close}>Close the trip</Button></div>
        )}
      </div>
    </Card>
  )
}
