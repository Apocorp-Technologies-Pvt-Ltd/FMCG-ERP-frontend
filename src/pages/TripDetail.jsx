// pages/TripDetail.jsx — one trip (one vehicle, many orders): print its delivery sheet and challans, and when the
// driver is back record the whole sheet in one go — delivered or not, empty cans back, money collected (which also
// clears the customer's old bills, as the sheet's TOTAL does). Same rules as the server: any empty can may come back
// (each gives its deposit back), no more money than the customer owes in all. The lines are worked out one after another, as the
// server saves them, so a customer's second order on the trip starts from what their first line leaves.
// Short (17 Dec 2026): the customer took less than was sent — a credit note brings the bill down (components/ShortFields).
// Van stock (17 Dec 2026): the extra on the van, extra given from it, and the van count that closes the trip
// (components/VanStock).
import { Fragment, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useAuth } from '../app/auth'
import Icon from '../app/icons'
import { usePrinter } from '../app/printing'
import { BannerButton, Button, Card, Check, Counter, ErrorNote, Loading, PageHead, StatusBadge, useLoad, useToast } from '../app/ui'
import { blankLine, filledLines, linesTotal, nextLine, pickReceiver, useReceivers, withMode } from '../components/OrderActions'
import ShortFields from '../components/ShortFields'
import { CountCard, VanCard } from '../components/VanStock'
import { get, post } from '../lib/api'
import { dayTime, decimalInput, num, rupees } from '../lib/format'
import { depositText } from '../lib/cans'
import { blankShort, shortBody } from '../lib/short'
import { workOutResults } from '../lib/tripResults'

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`
const MODES = [{ value: 'cash', label: 'Cash' }, { value: 'upi', label: 'UPI / GPay' }, { value: 'bank', label: 'Bank' }, { value: 'cheque', label: 'Cheque' }]

/** A stop's blank result. `lines`: the money taken there, one line per way it was paid (cash, UPI …), each received by
 *  the trip's driver (`driverKey`) unless changed. */
const blankRow = (stop, driverKey) => ({ result: '', received_by: stop.receiver_name || '', back: stop.cans_back,
  lines: [blankLine(driverKey)], fail_reason: '', fail_note: '', short: blankShort(stop.short_form) })
/** Delivered in full or short: the goods (some of them) stayed with the customer. */
const took = (row) => row?.result === 'delivered' || row?.result === 'short'

/** "₹3,100 of this pays line 2 (SO/26-27/0020)": money at one stop that went to the same customer's order on another line
 *  of the trip (more than this line's sheet total). `paid` for money already recorded. */
const otherLinesText = (pieces, paid) => pieces
  .map((p, i) => `${rupees(p.amount)}${i ? '' : ' of this'} ${paid ? 'paid' : 'pays'} line ${p.stop_no} (${p.number})`).join(' · ')

/** The money taken at one stop, as on the order page: Full balance / All dues, a part payment, or several payments
 *  (part cash, part UPI …), each with who has the money now. `orderDue` = this order's balance (the empties typed
 *  counted); `most` = all the customer's dues — over `orderDue` clears their oldest bills. */
function StopPayment({ name, lines, onChange, receivers, orderDue, most, forLines }) {
  const many = lines.length > 1
  const setLine = (i, changes) => onChange(lines.map((l, j) => (j === i ? { ...l, ...changes } : l)))
  const setAmount = (amount) => onChange([{ ...lines[0], amount }])
  const older = Math.round((most - orderDue) * 100) / 100
  const total = linesTotal(lines)
  return (
    <div className="stop-pay">
      {(orderDue > 0 || older > 0) && (
        <div className="row wrap" style={{ gap: 6 }}>
          {orderDue > 0 && <button type="button" className="chip" onClick={() => setAmount(orderDue.toFixed(2))}>Full balance {rupees(orderDue)}</button>}
          {older > 0 && <button type="button" className="chip" onClick={() => setAmount(most.toFixed(2))}>All dues {rupees(most)}</button>}
        </div>
      )}
      {lines.map((l, i) => {
        const where = i ? `payment ${i + 1} at ${name}` : `at ${name}`
        return (
          <div key={i} className="stop-pay-line">
            {many && (
              <div className="stop-pay-head">
                <span>Payment {i + 1}</span>
                <button type="button" className="link" onClick={() => onChange(lines.filter((_, j) => j !== i))}>Remove</button>
              </div>
            )}
            <div className="stop-pay-fields">
              <div className="input-prefix"><span>₹</span>
                <input className="input" inputMode="decimal" value={l.amount} placeholder="0" aria-label={i ? `Paid, ${where}` : `Paid at ${name}`}
                  onChange={(e) => setLine(i, { amount: decimalInput(e.target.value, 2) })} onFocus={(e) => e.target.select()} />
              </div>
              <select className="input input-sm" value={l.mode} aria-label={`Paid by, ${where}`}
                onChange={(e) => onChange(lines.map((x, j) => (j === i ? withMode(x, e.target.value, receivers) : x)))}>
                {MODES.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
              </select>
              <label className="stop-pay-who stop-pay-wide">
                <span>{l.mode === 'cash' ? 'Cash is with' : 'Sent to'}</span>
                <select className="input input-sm" value={l.received_by} aria-label={`Received by, ${where}`}
                  onChange={(e) => onChange(lines.map((x, j) => (j === i ? pickReceiver(x, e.target.value) : x)))}>
                  {receivers.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
                </select>
              </label>
              {l.mode !== 'cash' && (
                <input className="input input-sm stop-pay-wide" value={l.reference} maxLength={60} aria-label={`Reference, ${where}`}
                  placeholder={l.mode === 'cheque' ? 'Cheque number' : 'UPI / transaction ref (optional)'}
                  onChange={(e) => setLine(i, { reference: e.target.value })} />
              )}
            </div>
          </div>
        )
      })}
      {forLines.length > 0 && <div className="stop-pay-note">{otherLinesText(forLines)}</div>}
      <div className="row wrap" style={{ gap: 8, alignItems: 'center' }}>
        <Button type="button" size="sm" kind="ghost" icon="plus"
          onClick={() => onChange([...lines, nextLine(lines, receivers)])}>
          Add another payment
        </Button>
        {many && total > 0 && <span className="muted" style={{ fontSize: 12.5 }}>Total {rupees(total)}</span>}
      </div>
    </div>
  )
}

/** "after line 4" / "after lines 4 and 5": the customer's earlier lines on this trip that the new balance counts. */
const afterLines = (lines) => (!lines.length ? ''
  : ` after line${lines.length === 1 ? '' : 's'} ${lines.length === 1 ? lines[0] : `${lines.slice(0, -1).join(', ')} and ${lines[lines.length - 1]}`}`)

function SheetMoney({ stop }) {
  if (stop.bill_amount === null || stop.bill_amount === undefined) return <span className="muted">—</span>
  const total = num(stop.bill_amount) - num(stop.paid_before) + num(stop.previous_balance)
  const parts = [`bill ${rupees(stop.bill_amount)}`, num(stop.paid_before) > 0 && `paid ${rupees(stop.paid_before)}`,
    num(stop.previous_balance) !== 0 && `old ${rupees(stop.previous_balance)}`].filter(Boolean)
  return <><b className="mono">{rupees(total)}</b><div className="sub">{parts.join(' · ')}</div></>
}

export default function TripDetail() {
  const { id } = useParams()
  const toast = useToast()
  const printer = usePrinter()
  const { meta, can } = useAuth()
  const { data: loaded, error: loadError, reload } = useLoad(() => get(`/trips/${id}/`), [id])
  const listed = useReceivers()
  const [trip, setTrip] = useState(null)
  const [rows, setRows] = useState({})
  const [busy, setBusy] = useState(null)
  const [error, setError] = useState(null)

  useEffect(() => {
    if (!loaded) return
    setTrip(loaded)
    setRows(Object.fromEntries(loaded.stop_list.filter((s) => s.outcome === 'pending')
      .map((s) => [s.id, blankRow(s, `driver:${loaded.driver.id}`)])))
  }, [loaded])

  if (loadError) return <ErrorNote error={loadError} onRetry={reload} />
  if (!trip) return <Loading />

  const perCan = num(trip.deposit_per_can)
  const mayRecord = trip.can.record
  const mayPay = trip.can.pay
  const mayShort = !!trip.can.short
  const driverKey = `driver:${trip.driver.id}`
  // who may receive money (owner, counter staff, drivers, staff members); the trip's driver is always there
  const receivers = (listed || []).some((r) => r.value === driverKey) ? listed
    : [{ value: driverKey, label: `${trip.driver.name} (Driver)` }, ...(listed || [])]
  const pending = trip.stop_list.filter((s) => s.outcome === 'pending')
  const recorded = trip.stop_list.filter((s) => s.outcome !== 'pending')
  const setRow = (stopId, changes) => setRows((r) => ({ ...r, [stopId]: { ...r[stopId], ...changes } }))
  const chosen = pending.filter((s) => rows[s.id]?.result)
  const tripLines = trip.stop_list.map((s) => ({ order: s.order.id, stop_no: s.stop_no, number: s.order.number }))
  const worked = workOutResults(pending, rows, { perCan, mayPay, bills: trip.customer_bills, tripLines })
  const problems = Object.fromEntries(pending.map((s) => [s.id, worked[s.id]?.problem || null]))
  const blocked = chosen.some((s) => problems[s.id])
  const takings = chosen.reduce((t, s) => {
    const row = rows[s.id]
    if (!took(row) || !mayPay) return t
    for (const l of row.lines) t[l.mode] = (t[l.mode] || 0) + num(l.amount)
    return t
  }, {})
  const backTotal = chosen.reduce((n, s) => n + (took(rows[s.id]) ? rows[s.id].back : 0), 0)
  const shortCount = chosen.filter((s) => rows[s.id].result === 'short').length
  const allDelivered = () => setRows((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v.result ? v : { ...v, result: 'delivered' }])))

  const print = async (key, job) => {
    setBusy(key)
    try { await job() } catch (e) { toast(e.message, 'error') } finally { setBusy(null) }
  }
  const save = async () => {
    setBusy('save')
    setError(null)
    const stops = chosen.map((s) => {
      const row = rows[s.id]
      if (row.result === 'failed') return { stop: s.id, delivered: false, fail_reason: row.fail_reason, fail_note: row.fail_note }
      const body = { stop: s.id, delivered: true, received_by: row.received_by, cans_returned: row.back }
      if (row.result === 'short') body.short = shortBody(row.short)
      const payments = mayPay ? filledLines(row.lines).map((l) => ({ ...l, amount: decimalInput(l.amount, 2) })) : []
      if (payments.length) body.payments = payments
      return body
    })
    try {
      const saved = await post(`/trips/${trip.id}/results/`, { stops })
      toast(`Saved ${plural(stops.length, 'result')}${saved.open ? ` · ${saved.open} still out` : ' · the trip is back'}.`)
      setTrip(saved)
      setRows((r) => Object.fromEntries(saved.stop_list.filter((s) => s.outcome === 'pending')
        .map((s) => [s.id, r[s.id] || blankRow(s, driverKey)])))
    } catch (e) {
      setError(e)
    } finally {
      setBusy(null)
    }
  }

  return (
    <div>
      <PageHead title={trip.number} back="/dispatch"
        sub={`${trip.driver.name}${trip.vehicle_number ? ` · ${trip.vehicle_number}` : ''} · sent ${dayTime(trip.dispatched_at)} · ${plural(trip.stops, 'order')}`}
        actions={<>
          <BannerButton icon="print" busy={busy === 'sheet'} onClick={() => print('sheet', () => printer.deliverySheet(trip.id))}>Delivery sheet</BannerButton>
          <BannerButton ghost icon="print" busy={busy === 'challans'}
            onClick={() => print('challans', () => printer.challans(trip.stop_list.map((s) => s.order.id)))}>All challans ({trip.stop_list.length})</BannerButton>
        </>} />

      {pending.length > 0 && mayRecord && (
        <Card title="Record the results" pad={false}
          sub={`${plural(pending.length, 'order')} still out · fill in from the driver's sheet; lines left blank stay out`}
          actions={<Button size="sm" icon="check" onClick={allDelivered}>Mark all delivered</Button>}>
          <div className="table-wrap">
            <table className="tbl results-table">
              <thead>
                <tr>
                  <th className="num">#</th><th>Customer</th><th className="num">Sheet total</th><th>Result</th>
                  <th>Empties back</th>{mayPay && <th>Paid</th>}<th className="num">New balance</th>
                </tr>
              </thead>
              <tbody>
                {pending.map((s) => {
                  const row = rows[s.id]
                  if (!row) return null
                  const line = worked[s.id]
                  const left = took(row) ? line.left : null
                  const fullOut = line.short ? line.short.cansLeft : s.cans_out
                  return (
                    <Fragment key={s.id}>
                    <tr className={row.result ? 'is-picked' : ''}>
                      <td className="num stop-num">{s.stop_no}</td>
                      <td className="stop-cust">
                        <span className="strong">{s.customer.name}</span>
                        <div className="sub"><Link className="code" to={`/orders/${s.order.id}`}>{s.order.number}</Link>{s.area ? ` · ${s.area}` : ''}</div>
                        <div className="sub">{s.items}</div>
                      </td>
                      <td className="num stop-sheet"><span className="stop-lbl">Sheet total</span><div><SheetMoney stop={s} /></div></td>
                      <td className="stop-result">
                        <span className="stop-lbl">Result</span>
                        <div className="stop-result-row">
                          <div className="row stop-result-chips" style={{ gap: 6 }}>
                            <button type="button" className="chip" aria-pressed={row.result === 'delivered'}
                              onClick={() => setRow(s.id, { result: row.result === 'delivered' ? '' : 'delivered' })}>Delivered</button>
                            {mayShort && s.short_form && (
                              <button type="button" className="chip" aria-pressed={row.result === 'short'} title="Delivered, but the customer took less"
                                onClick={() => setRow(s.id, { result: row.result === 'short' ? '' : 'short' })}>Short</button>
                            )}
                            <button type="button" className="chip" aria-pressed={row.result === 'failed'}
                              onClick={() => setRow(s.id, { result: row.result === 'failed' ? '' : 'failed' })}>Not delivered</button>
                          </div>
                          {took(row) && (
                            <input className="input input-sm" value={row.received_by} maxLength={80} placeholder="Received by"
                              aria-label={`Received by at ${s.customer.name}`} onChange={(e) => setRow(s.id, { received_by: e.target.value })} />
                          )}
                        </div>
                      </td>
                      {row.result === 'failed' ? (
                        <td className="stop-fail" colSpan={mayPay ? 3 : 2}>
                          <span className="stop-lbl">Why not delivered</span>
                          <div className="row wrap" style={{ gap: 6 }}>
                            {(meta?.fail_reasons || []).map((r) => (
                              <button type="button" key={r.value} className="chip" aria-pressed={row.fail_reason === r.value}
                                onClick={() => setRow(s.id, { fail_reason: r.value })}>{r.label}</button>
                            ))}
                          </div>
                          <input className="input input-sm" style={{ marginTop: 6 }} value={row.fail_note} maxLength={300}
                            placeholder={row.fail_reason === 'other' ? 'What happened' : 'Note (optional)'} aria-label={`Note for ${s.customer.name}`}
                            onChange={(e) => setRow(s.id, { fail_note: e.target.value })} />
                          {problems[s.id] && <div className="field-error">{problems[s.id]}</div>}
                        </td>
                      ) : <>
                        <td className="stop-empties">
                          <span className="stop-lbl">Empties back</span>
                          {took(row)
                            ? <><Counter label={`empties back at ${s.customer.name}`} value={row.back} max={999}
                              onChange={(v) => setRow(s.id, { back: v })} />
                              <div className="sub" style={{ marginTop: 4 }}>{fullOut} full out · deposit {depositText(line.deposit, rupees).toLowerCase()}</div></>
                            : <span className="muted">{s.cans_out} out / {s.cans_back} back</span>}
                        </td>
                        {mayPay && (
                          <td className="stop-paid">
                            {took(row) && <>
                              <span className="stop-lbl">Paid</span>
                              <StopPayment name={s.customer.name} lines={row.lines} onChange={(lines) => setRow(s.id, { lines })}
                                receivers={receivers} orderDue={line.orderDue ?? 0} most={line.most ?? 0} forLines={line.forLines} />
                            </>}
                          </td>
                        )}
                        <td className="num stop-balance">
                          {left !== null && <><span className="stop-lbl">New balance</span><b className="mono" style={{ color: left > 0.004 ? '#c2410c' : 'var(--green)' }}>{rupees(left)}</b>
                            {line.after.length > 0 && <div className="sub">{afterLines(line.after).trim()}</div>}</>}
                          {problems[s.id] && <div className="field-error">{problems[s.id]}</div>}
                        </td>
                      </>}
                    </tr>
                    {row.result === 'short' && line.short && (
                      <tr className="short-row is-picked">
                        <td colSpan={mayPay ? 7 : 6}>
                          <ShortFields short={row.short} onChange={(v) => setRow(s.id, { short: v })} worked={line.short} cansOut={s.cans_out}
                            name={s.customer.name} mayAddOrder={can('sales.add_salesorder')} />
                        </td>
                      </tr>
                    )}
                    </Fragment>
                  )
                })}
              </tbody>
            </table>
          </div>
          <p className="muted" style={{ fontSize: 12.5, margin: '10px 20px' }}>
            Money collected pays this order first, then the customer&rsquo;s oldest unpaid bills. A customer who paid part in cash and
            part online gets one line for each (Add another payment). Each stays with whoever received it ({trip.driver.name} unless
            changed) until it is handed over (Payments). Not delivered orders wait to be sent again.
          </p>
        </Card>
      )}
      {pending.length > 0 && !mayRecord && (
        <div className="alert alert-info"><Icon name="info" size={16} /><span>{plural(pending.length, 'order')} still out. Results are recorded by a colleague allowed to record deliveries.</span></div>
      )}

      <VanCard trip={trip} receivers={receivers} onSaved={setTrip} />

      <Card title={pending.length ? 'Already recorded' : 'Results'} className="mt" pad={false}
        sub={pending.length ? `${recorded.length} of ${trip.stops}` : `all ${trip.stops} recorded${trip.back_at ? ` · back ${dayTime(trip.back_at)}` : ''}`}>
        {!recorded.length ? <p className="muted" style={{ padding: '14px 20px', margin: 0 }}>Nothing recorded yet.</p> : (
          <div className="table-wrap">
            <table className="tbl">
              <thead><tr><th className="num">#</th><th>Customer</th><th>Result</th><th className="num">Sheet total</th><th className="num">Collected</th></tr></thead>
              <tbody>
                {recorded.map((s) => (
                  <tr key={s.id}>
                    <td className="num">{s.van_sale ? `${s.stop_no}+` : s.stop_no}</td>
                    <td><span className="strong">{s.customer.name}</span>
                      <div className="sub"><Link className="code" to={`/orders/${s.order.id}`}>{s.order.number}</Link>{s.area ? ` · ${s.area}` : ''}</div></td>
                    <td><StatusBadge status={s.outcome} label={s.van_sale ? 'Extra from the van' : s.credit_note ? 'Delivered – short' : s.outcome_label} />
                      <div className="sub">{s.outcome === 'delivered' ? `${s.received_by} · ${dayTime(s.delivered_at)}` : [s.fail_reason_label, s.fail_note].filter(Boolean).join(' · ')}</div>
                      {s.credit_note && (
                        <div className="sub">Took less ({s.credit_note.reason_label.toLowerCase()}) · credit note{' '}
                          <button type="button" className="link" onClick={() => print(`cn-${s.id}`, () => printer.creditNote(s.credit_note.id))}>
                            {s.credit_note.number}</button>{' '}{rupees(s.credit_note.total)}</div>
                      )}</td>
                    <td className="num"><SheetMoney stop={s} /></td>
                    <td className="num">{num(s.collected) > 0 ? rupees(s.collected) : '—'}
                      {s.paid_for_lines?.length > 0 && <div className="sub">{otherLinesText(s.paid_for_lines, true)}</div>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <CountCard key={`${trip.id}-${trip.status}`} trip={trip} onSaved={setTrip} />

      {error && <div style={{ marginTop: 16 }}><ErrorNote error={error} /></div>}

      {mayRecord && pending.length > 0 && (
        <div className="action-bar">
          <div className="grow">
            <b>{chosen.length ? `${plural(chosen.length, 'result')} to save` : 'Choose Delivered or Not delivered for each order'}</b>
            {chosen.length > 0 && (
              <div className="muted" style={{ fontSize: 12.5 }}>
                {[...MODES.filter((m) => takings[m.value] > 0).map((m) => `${m.label} ${rupees(takings[m.value])}`),
                  `${plural(backTotal, 'empty can')} back`, shortCount ? `${shortCount} short ${shortCount === 1 ? 'delivery' : 'deliveries'}` : '']
                  .filter(Boolean).join(' · ')}
              </div>
            )}
          </div>
          <Button kind="primary" size="lg" icon="check" busy={busy === 'save'} disabled={!chosen.length || blocked || !!busy} onClick={save}>
            Save results
          </Button>
        </div>
      )}
    </div>
  )
}
