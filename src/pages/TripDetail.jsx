// pages/TripDetail.jsx — one trip (one vehicle, many orders): print its delivery sheet and challans, and when the
// driver is back record the whole sheet in one go — delivered or not, empty cans back, money collected (which also
// clears the customer's old bills, as the sheet's TOTAL does). Same rules as the server: no more empties than the
// customer holds, no more money than the customer owes in all. The lines are worked out one after another, as the
// server saves them, so a customer's second order on the trip starts from what their first line leaves.
import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useAuth } from '../app/auth'
import Icon from '../app/icons'
import { usePrinter } from '../app/printing'
import { BannerButton, Button, Card, Check, Counter, ErrorNote, Loading, PageHead, StatusBadge, useLoad, useToast } from '../app/ui'
import { get, post } from '../lib/api'
import { dayTime, decimalInput, num, rupees } from '../lib/format'
import { workOutResults } from '../lib/tripResults'

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`
const MODES = [{ value: 'cash', label: 'Cash' }, { value: 'upi', label: 'UPI / GPay' }, { value: 'bank', label: 'Bank' }, { value: 'cheque', label: 'Cheque' }]

const blankRow = (stop) => ({ result: '', received_by: stop.receiver_name || '', back: stop.cans_back,
  allow_previous: (stop.previous_cans || 0) > 0, paid: '', mode: 'cash', fail_reason: '', fail_note: '' })

/** "after line 4" / "after lines 4 and 5": the customer's earlier lines on this trip that the cans held count. */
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
  const { meta } = useAuth()
  const { data: loaded, error: loadError, reload } = useLoad(() => get(`/trips/${id}/`), [id])
  const [trip, setTrip] = useState(null)
  const [rows, setRows] = useState({})
  const [busy, setBusy] = useState(null)
  const [error, setError] = useState(null)

  useEffect(() => {
    if (!loaded) return
    setTrip(loaded)
    setRows(Object.fromEntries(loaded.stop_list.filter((s) => s.outcome === 'pending').map((s) => [s.id, blankRow(s)])))
  }, [loaded])

  if (loadError) return <ErrorNote error={loadError} onRetry={reload} />
  if (!trip) return <Loading />

  const perCan = num(trip.deposit_per_can)
  const mayRecord = trip.can.record
  const mayPay = trip.can.pay
  const pending = trip.stop_list.filter((s) => s.outcome === 'pending')
  const recorded = trip.stop_list.filter((s) => s.outcome !== 'pending')
  const setRow = (stopId, changes) => setRows((r) => ({ ...r, [stopId]: { ...r[stopId], ...changes } }))
  const chosen = pending.filter((s) => rows[s.id]?.result)
  const worked = workOutResults(pending, rows, { perCan, mayPay, bills: trip.customer_bills })
  const problems = Object.fromEntries(pending.map((s) => [s.id, worked[s.id]?.problem || null]))
  const blocked = chosen.some((s) => problems[s.id])
  const takings = chosen.reduce((t, s) => {
    const row = rows[s.id]
    if (row.result !== 'delivered' || !mayPay) return t
    return { ...t, [row.mode]: (t[row.mode] || 0) + num(row.paid) }
  }, {})
  const backTotal = chosen.reduce((n, s) => n + (rows[s.id].result === 'delivered' ? rows[s.id].back : 0), 0)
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
      const previousCans = row.allow_previous ? Math.max(0, row.back - Math.max(0, worked[s.id]?.held ?? 0)) : 0
      const body = { stop: s.id, delivered: true, received_by: row.received_by, cans_returned: row.back, previous_cans: previousCans }
      if (mayPay && num(row.paid) > 0) body.payment = { amount: decimalInput(row.paid, 2), mode: row.mode }
      return body
    })
    try {
      const saved = await post(`/trips/${trip.id}/results/`, { stops })
      toast(`Saved ${plural(stops.length, 'result')}${saved.open ? ` · ${saved.open} still out` : ' · the trip is back'}.`)
      setTrip(saved)
      setRows((r) => Object.fromEntries(saved.stop_list.filter((s) => s.outcome === 'pending').map((s) => [s.id, r[s.id] || blankRow(s)])))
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
                  const left = row.result === 'delivered' ? line.left : null
                  return (
                    <tr key={s.id} className={row.result ? 'is-picked' : ''}>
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
                            <button type="button" className="chip" aria-pressed={row.result === 'failed'}
                              onClick={() => setRow(s.id, { result: row.result === 'failed' ? '' : 'failed' })}>Not delivered</button>
                          </div>
                          {row.result === 'delivered' && (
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
                          {row.result === 'delivered'
                            ? <><Counter label={`empties back at ${s.customer.name}`} value={row.back} max={row.allow_previous ? 999 : Math.max(0, line.held)}
                              onChange={(v) => setRow(s.id, { back: v })} />
                              <div className="sub" style={{ marginTop: 4 }}>{s.cans_out} full out · holds {line.held}{afterLines(line.after)}</div>
                              <div style={{ marginTop: 4 }}>
                                <label className="check check-sm">
                                  <input type="checkbox" checked={!!row.allow_previous} onChange={(e) => {
                                    const v = e.target.checked
                                    setRow(s.id, { allow_previous: v, ...(!v && row.back > line.held ? { back: Math.max(0, line.held) } : {}) })
                                  }} />
                                  <span>Previous untracked cans</span>
                                </label>
                              </div></>
                            : <span className="muted">{s.cans_out} out / {s.cans_back} back</span>}
                        </td>
                        {mayPay && (
                          <td className="stop-paid">
                            {row.result === 'delivered' && <>
                              <span className="stop-lbl">Paid</span>
                              <div className="stop-pay-fields">
                                <div className="input-prefix"><span>₹</span>
                                  <input className="input" inputMode="decimal" value={row.paid} placeholder="0" aria-label={`Paid at ${s.customer.name}`}
                                    onChange={(e) => setRow(s.id, { paid: decimalInput(e.target.value, 2) })} onFocus={(e) => e.target.select()} />
                                </div>
                                <select className="input input-sm" value={row.mode} aria-label={`Paid by at ${s.customer.name}`}
                                  onChange={(e) => setRow(s.id, { mode: e.target.value })}>
                                  {MODES.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
                                </select>
                              </div>
                            </>}
                          </td>
                        )}
                        <td className="num stop-balance">
                          {left !== null && <><span className="stop-lbl">New balance</span><b className="mono" style={{ color: left > 0.004 ? '#c2410c' : 'var(--green)' }}>{rupees(left)}</b></>}
                          {problems[s.id] && <div className="field-error">{problems[s.id]}</div>}
                        </td>
                      </>}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <p className="muted" style={{ fontSize: 12.5, margin: '10px 20px' }}>
            Money collected pays this order first, then the customer&rsquo;s oldest unpaid bills. It stays with {trip.driver.name} until
            it is handed over (Payments). Not delivered orders wait to be sent again.
          </p>
        </Card>
      )}
      {pending.length > 0 && !mayRecord && (
        <div className="alert alert-info"><Icon name="info" size={16} /><span>{plural(pending.length, 'order')} still out. Results are recorded by a colleague allowed to record deliveries.</span></div>
      )}

      <Card title={pending.length ? 'Already recorded' : 'Results'} className="mt" pad={false}
        sub={pending.length ? `${recorded.length} of ${trip.stops}` : `all ${trip.stops} recorded${trip.back_at ? ` · back ${dayTime(trip.back_at)}` : ''}`}>
        {!recorded.length ? <p className="muted" style={{ padding: '14px 20px', margin: 0 }}>Nothing recorded yet.</p> : (
          <div className="table-wrap">
            <table className="tbl">
              <thead><tr><th className="num">#</th><th>Customer</th><th>Result</th><th className="num">Sheet total</th><th className="num">Collected</th></tr></thead>
              <tbody>
                {recorded.map((s) => (
                  <tr key={s.id}>
                    <td className="num">{s.stop_no}</td>
                    <td><span className="strong">{s.customer.name}</span>
                      <div className="sub"><Link className="code" to={`/orders/${s.order.id}`}>{s.order.number}</Link>{s.area ? ` · ${s.area}` : ''}</div></td>
                    <td><StatusBadge status={s.outcome} label={s.outcome_label} />
                      <div className="sub">{s.outcome === 'delivered' ? `${s.received_by} · ${dayTime(s.delivered_at)}` : [s.fail_reason_label, s.fail_note].filter(Boolean).join(' · ')}</div></td>
                    <td className="num"><SheetMoney stop={s} /></td>
                    <td className="num">{num(s.collected) > 0 ? rupees(s.collected) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {error && <div style={{ marginTop: 16 }}><ErrorNote error={error} /></div>}

      {mayRecord && pending.length > 0 && (
        <div className="action-bar">
          <div className="grow">
            <b>{chosen.length ? `${plural(chosen.length, 'result')} to save` : 'Choose Delivered or Not delivered for each order'}</b>
            {chosen.length > 0 && (
              <div className="muted" style={{ fontSize: 12.5 }}>
                {[...MODES.filter((m) => takings[m.value] > 0).map((m) => `${m.label} ${rupees(takings[m.value])}`),
                  `${plural(backTotal, 'empty can')} back`].join(' · ')}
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
