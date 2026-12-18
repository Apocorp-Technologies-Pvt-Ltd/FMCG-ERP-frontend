// pages/Dispatch.jsx — the packing and dispatch desk (SOP parts B and D). The client sends many orders at a time, by
// area: tick the orders, send them out together on one trip (one driver, one vehicle, one delivery sheet), and record
// the whole trip from the driver's sheet when he is back (pages/TripDetail.jsx). Also: orders out now, pickups waiting.
// Van stock (17 Dec 2026): a trip may also carry extra mix with no buyer yet (components/VanLines).
import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import Icon from '../app/icons'
import { useAuth } from '../app/auth'
import { usePrinter } from '../app/printing'
import { BannerButton, Button, Card, Check, Empty, ErrorNote, Input, Loading, Modal, OrderBadge, PageHead, SearchInput, Select,
  useLoad, useToast } from '../app/ui'
import { CollectModal, readLast, saveLast, signedDecimal } from '../components/OrderActions'
import VanLines, { useActiveProducts, vanBody, vanProblem } from '../components/VanLines'
import { cansFor, inCans } from '../lib/cans'
import { download, get, post, qs } from '../lib/api'
import { day, dayTime, isoToday, num, rupees, time } from '../lib/format'

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`
const NO_AREA = 'No area'
const areaOf = (o) => o.area || NO_AREA

function OrderRow({ o, children }) {
  const navigate = useNavigate()
  const cans = o.cans_out ? `${o.cans_out} full can${o.cans_out > 1 ? 's' : ''} out${o.cans_returned ? `, ${o.cans_returned} empties back` : ''}` : ''
  return (
    <div className="list-row" style={{ flexWrap: 'wrap' }}>
      <button type="button" className="grow" style={{ border: 'none', background: 'none', textAlign: 'left', minWidth: 220, padding: 0 }}
        onClick={() => navigate(`/orders/${o.id}`)}>
        <b>{o.customer_name} <span className="code" style={{ fontWeight: 500, fontSize: 12.5 }}>{o.number}</span></b>
        <span>{[o.area, o.address].filter(Boolean).join(' · ') || 'Pickup at the counter'}</span>
        <span>{[o.items, cans, o.remarks && `“${o.remarks}”`].filter(Boolean).join(' · ')}</span>
      </button>
      <div style={{ textAlign: 'right', minWidth: 110 }}>
        <div className="mono" style={{ fontWeight: 700, fontSize: 13.5 }}>{rupees(o.total)}</div>
        <OrderBadge order={o} label={o.status_label} />
        {num(o.due) > 0 && <div className="sub" style={{ fontSize: 12, color: '#c2410c' }}>due {rupees(o.due)}</div>}
      </div>
      <div className="row" style={{ gap: 8 }}>{children}</div>
    </div>
  )
}

/** Send the ticked orders out together: one driver, one vehicle, one delivery sheet. */
function SendOutModal({ orders, onClose, onDone }) {
  const toast = useToast()
  const printer = usePrinter()
  const last = readLast()
  const fleet = useLoad(() => Promise.all([get('/drivers/'), get('/vehicles/')]), [])
  const [drivers, vehicles] = fleet.data ? [fleet.data[0].filter((d) => d.is_active), fleet.data[1].filter((v) => v.is_active)] : [null, []]
  const [f, setF] = useState({ driver: '', vehicle: '', vehicle_number: '', instructions: '', temperature: '', collect: true, printSheet: true })
  const products = useActiveProducts()
  const [extra, setExtra] = useState([])            // extra on the van: [{product, quantity}]
  const extraProblem = vanProblem(extra, products)
  const extraCans = vanBody(extra).reduce((n, l) => {
    const product = (products || []).find((p) => p.id === l.product)
    return n + (product && inCans(product) ? cansFor(num(l.quantity)) : 0)
  }, 0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }))
  const driver = f.driver || (drivers && (drivers.some((d) => d.id === last.driver) ? String(last.driver) : drivers.length === 1 ? String(drivers[0].id) : ''))
  const vehicle = f.vehicle || (vehicles.some((v) => v.id === last.vehicle) ? String(last.vehicle) : '')
  const cans = orders.reduce((s, o) => s + (o.cans_out || 0), 0)
  const toCollect = orders.reduce((s, o) => s + Math.max(0, num(o.due)), 0)
  const areas = [...new Set(orders.map(areaOf))]

  const submit = async () => {
    setBusy(true)
    setError(null)
    const body = { orders: orders.map((o) => o.id), driver: Number(driver), instructions: f.instructions, collect: f.collect,
      temperature: f.temperature === '' || f.temperature === '-' ? null : f.temperature, extra: vanBody(extra) }
    if (vehicle === 'typed') body.vehicle_number = f.vehicle_number
    else if (vehicle) body.vehicle = Number(vehicle)
    try {
      const trip = await post('/trips/', body)
      saveLast(body.driver, body.vehicle)
      toast(`${trip.number}: ${plural(trip.stops, 'order')} out with ${trip.driver.name}.`)
      if (f.printSheet) {
        try { await printer.deliverySheet(trip.id) } catch (e) { toast(`Printing failed: ${e.message}`, 'error') }
      }
      onDone(trip)
    } catch (e) {
      setError(e)
      setBusy(false)
    }
  }

  return (
    <Modal title="Send out on one trip"
      sub={`${plural(orders.length, 'order')} · ${plural(cans, 'full can')}${extraCans ? ` + ${extraCans} extra` : ''} · ${areas.join(', ')}`}
      size="wide" onClose={onClose} busy={busy} footer={<>
        <Button onClick={onClose} disabled={busy}>Cancel</Button>
        <Button kind="primary" icon="truck" busy={busy} onClick={submit}
          disabled={!driver || (vehicle === 'typed' && !f.vehicle_number.trim()) || !!extraProblem}>
          Send {plural(orders.length, 'order')}{f.printSheet ? ' & print sheet' : ''}
        </Button>
      </>}>
      {fleet.error ? <ErrorNote error={fleet.error} onRetry={fleet.reload} /> : !drivers ? <Loading /> : (
        <div className="stack" style={{ gap: 18 }}>
          <div>
            <div className="section-label">Driver</div>
            {!drivers.length ? <div className="alert alert-warn"><Icon name="alert" size={16} />No drivers yet. The owner adds them under Drivers &amp; vehicles.</div> : (
              <div className="choice-grid">
                {drivers.map((d) => (
                  <button type="button" key={d.id} className="choice" aria-pressed={driver === String(d.id)} onClick={() => set('driver', String(d.id))}>
                    <b>{d.name}</b><span>{d.mobile}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="form-grid">
            <Select label="Vehicle" value={vehicle} onChange={(e) => set('vehicle', e.target.value)} placeholder="No vehicle / on foot"
              options={[...vehicles.map((v) => ({ value: String(v.id), label: `${v.number}${v.description ? ` — ${v.description}` : ''}` })), { value: 'typed', label: 'Other (type the number)…' }]} />
            {vehicle === 'typed'
              ? <Input label="Vehicle number" value={f.vehicle_number} onChange={(e) => set('vehicle_number', e.target.value.toUpperCase())} placeholder="MH12AB1234" />
              : <span />}
            <Input label="Product temperature (°C)" inputMode="decimal" value={f.temperature} placeholder="e.g. 4"
              onChange={(e) => set('temperature', signedDecimal(e.target.value))} />
            <span />
            <Input label="Instructions for the driver" value={f.instructions} onChange={(e) => set('instructions', e.target.value)}
              fieldClass="span-2" placeholder="e.g. Collect all old dues" maxLength={300} />
          </div>
          <div>
            <div className="section-label">Extra on the van <span className="muted" style={{ textTransform: 'none', letterSpacing: 0 }}>(optional — no buyer yet)</span></div>
            {products === null ? <Loading /> : <VanLines lines={extra} onChange={setExtra} products={products} />}
            {extraProblem
              ? <div className="field-error">{extraProblem}</div>
              : <p className="muted" style={{ fontSize: 12.5, margin: '6px 0 0' }}>
                  For a customer who wants more, or a shop on the route. It prints on the sheet with the load total; what the
                  driver gives from it is recorded on the trip page, and the van is counted back when it returns.
                </p>}
          </div>
          <div className="stack" style={{ gap: 8 }}>
            <Check checked={f.collect} onChange={(v) => set('collect', v)}>
              Driver collects what is due on each order{toCollect > 0 ? ` (${rupees(toCollect)} in all)` : ''}
            </Check>
            <Check checked={f.printSheet} onChange={(v) => set('printSheet', v)}>Print the driver&rsquo;s delivery sheet</Check>
          </div>
          <p className="muted" style={{ fontSize: 12.5, margin: 0 }}>
            Each order gets its invoice (if not made yet) and its delivery challan number. The orders go on the sheet in the
            order you ticked them. The challans can be printed together from the trip page.
          </p>
          <ErrorNote error={error} />
        </div>
      )}
    </Modal>
  )
}

export default function Dispatch() {
  const toast = useToast()
  const navigate = useNavigate()
  const { can } = useAuth()
  const mayDispatch = can('logistics.add_dispatch')
  const mayRecord = can('logistics.change_dispatch')
  const printer = usePrinter()
  const [date, setDate] = useState(isoToday())
  const [later, setLater] = useState(false)          // also orders due after the day
  const { data, error, loading, reload } = useLoad(() => get(`/dispatch/board/${qs({ date, all: later ? '1' : '' })}`), [date, later])
  const [area, setArea] = useState('')
  const [search, setSearch] = useState('')
  const [picked, setPicked] = useState(() => new Set())
  const [modal, setModal] = useState(null)          // { kind, order, trip }
  const [busy, setBusy] = useState(null)

  const waiting = useMemo(() => data?.to_dispatch || [], [data])
  const areas = useMemo(() => {
    const counts = new Map()
    waiting.forEach((o) => counts.set(areaOf(o), (counts.get(areaOf(o)) || 0) + 1))
    return [...counts.entries()].sort(([a], [b]) => (a === NO_AREA) - (b === NO_AREA) || a.localeCompare(b))
  }, [waiting])
  const words = search.trim().toLowerCase()
  const shown = waiting.filter((o) => (!area || areaOf(o) === area)
    && (!words || `${o.customer_name} ${o.number} ${o.area} ${o.items}`.toLowerCase().includes(words)))
  const pickable = (o) => o.approval !== 'awaiting'
  // in the order they were ticked (a Set keeps it): that is the order of the lines on the delivery sheet. Orders that
  // went meanwhile drop out.
  const byId = useMemo(() => new Map(waiting.map((o) => [o.id, o])), [waiting])
  const chosen = [...picked].map((id) => byId.get(id)).filter((o) => o && pickable(o))
  const lineNo = new Map(chosen.map((o, i) => [o.id, i + 1]))
  const shownPickable = shown.filter(pickable)
  const allShown = shownPickable.length > 0 && shownPickable.every((o) => picked.has(o.id))

  const toggle = (id) => setPicked((s) => { const next = new Set(s); if (next.has(id)) next.delete(id); else next.add(id); return next })
  const toggleShown = () => setPicked((s) => {
    const next = new Set(s)
    shownPickable.forEach((o) => (allShown ? next.delete(o.id) : next.add(o.id)))
    return next
  })
  const done = () => { setModal(null); reload() }
  const sent = (trip) => { setModal(null); setPicked(new Set()); navigate(`/dispatch/trips/${trip.id}`) }
  const run = async (key, job) => {
    setBusy(key)
    try { await job() } catch (e) { toast(e.message, 'error') } finally { setBusy(null) }
  }
  const asOrder = (o) => ({ ...o, customer: { id: o.customer, contact_person: o.contact_person, name: o.customer_name },
    delivery_address: o.address_id ? { id: o.address_id } : null })
  const chosenCans = chosen.reduce((s, o) => s + (o.cans_out || 0), 0)
  const chosenDue = chosen.reduce((s, o) => s + Math.max(0, num(o.due)), 0)

  return (
    <div>
      <PageHead title="Dispatch & delivery" sub={later ? 'Every order waiting to go' : `Orders due on or before ${day(date)}`}
        actions={<>
          <Input label="Day" type="date" value={date} onChange={(e) => setDate(e.target.value || isoToday())} fieldClass="narrow" />
          <BannerButton ghost icon="refresh" onClick={reload}>Refresh</BannerButton>
        </>} />
      {error && <ErrorNote error={error} onRetry={reload} />}
      {loading && !data ? <Loading /> : data && (
        <div className="stack" style={{ gap: 16 }}>
          <Card title="Orders to send" pad={false}
            sub={`${plural(waiting.length, 'order')} waiting · tick the orders going on one vehicle, then Send out`}>
            <div className="card-bar" style={{ flexWrap: 'wrap', gap: 8 }}>
              <div className="row wrap" style={{ gap: 6, flex: '1 1 320px' }}>
                <button type="button" className="chip" aria-pressed={!area} onClick={() => setArea('')}>All areas · {waiting.length}</button>
                {areas.map(([name, count]) => (
                  <button type="button" key={name} className="chip" aria-pressed={area === name} onClick={() => setArea(area === name ? '' : name)}>
                    {name} · {count}
                  </button>
                ))}
              </div>
              <div style={{ flex: '0 1 240px' }}>
                <SearchInput value={search} onChange={setSearch} placeholder="Customer, order no., flavour" aria-label="Find an order" />
              </div>
              <Check checked={later} onChange={setLater}>Show later orders too</Check>
            </div>
            {!shown.length ? <Empty title={waiting.length ? 'No order matches' : 'Nothing to send'} icon="truck">
              {waiting.length ? 'Try another area or clear the search.' : 'All orders due have gone out.'}</Empty> : (
              <div className="table-wrap">
                <table className="tbl pick-table">
                  <thead>
                    <tr>
                      <th className="pick">{mayDispatch && <input type="checkbox" aria-label="Tick every order shown" checked={allShown}
                        disabled={!shownPickable.length} onChange={toggleShown} />}</th>
                      <th>Customer</th><th className="hide-md">Area</th><th>Items</th><th className="num">Cans<span className="th-sub"> out / back</span></th>
                      <th className="num">Bill</th><th className="num">To collect</th><th className="hide-md">Due date</th><th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((o) => {
                      const ok = pickable(o)
                      const on = picked.has(o.id) && ok
                      return (
                        <tr key={o.id} className={`${mayDispatch && ok ? 'clickable' : ''}${on ? ' is-picked' : ''}`}
                          onClick={mayDispatch && ok ? () => toggle(o.id) : undefined}>
                          <td className="pick">{mayDispatch && <input type="checkbox" checked={on} disabled={!ok} aria-label={`Tick ${o.customer_name} ${o.number}`}
                            onChange={() => toggle(o.id)} onClick={(e) => e.stopPropagation()} />}
                            {on && <span className="pick-no" title="Line on the delivery sheet">{lineNo.get(o.id)}</span>}</td>
                          <td>
                            <span className="strong">{o.customer_name}</span>
                            <div className="sub"><Link className="code" to={`/orders/${o.id}`} onClick={(e) => e.stopPropagation()}>{o.number}</Link>
                              {o.remarks && ` · “${o.remarks}”`}</div>
                          </td>
                          <td className="hide-md">{o.area || '—'}</td>
                          <td>{o.items}</td>
                          <td className="num">{o.cans_out} / {o.cans_returned}</td>
                          <td className="num">{rupees(o.total)}</td>
                          <td className="num">{num(o.due) > 0 ? rupees(o.due) : <span className="badge s-paid">Paid</span>}</td>
                          <td className="hide-md">{o.required_date < isoToday() ? <span className="rate-warn">{day(o.required_date)}</span> : day(o.required_date)}</td>
                          <td>
                            <OrderBadge order={o} label={o.status_label} />
                            {!ok && <div className="sub">Over the credit limit: waits for approval</div>}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card title="Trips" sub={`out now, back to count, and sent on ${day(date)}`} pad={false}>
            {!data.trips.length ? <Empty icon="truck">No trips out, and none sent this day.</Empty> : data.trips.map((t) => (
              <div key={t.id} className="list-row" style={{ flexWrap: 'wrap' }}>
                <div className="cust-mark" style={{ width: 38, height: 38 }}><Icon name="truck" size={18} /></div>
                <div className="grow" style={{ minWidth: 220 }}>
                  <b><Link to={`/dispatch/trips/${t.id}`}>{t.number}</Link> · {t.driver.name}{t.vehicle_number ? ` · ${t.vehicle_number}` : ''}</b>
                  <span>{plural(t.stops, 'order')} · {t.open ? `${t.open} still out` : 'all recorded'} · sent {dayTime(t.dispatched_at)}
                    {num(t.to_collect) > 0 ? ` · to collect ${rupees(t.to_collect)}` : ''}</span>
                </div>
                <span className={`badge s-${t.status === 'out' ? 'out_for_delivery' : t.status === 'back' ? 'due' : 'delivered'}`}
                  title={t.status === 'back' ? 'Every stop is recorded: count the van back to close the trip' : undefined}>
                  {t.status === 'out' ? 'Out' : t.status === 'back' ? 'Back · count the van' : 'Closed'}</span>
                <Button icon="print" busy={busy === `sheet-${t.id}`} onClick={() => run(`sheet-${t.id}`, () => printer.deliverySheet(t.id))}>Delivery sheet</Button>
                <Button kind={t.open && mayRecord ? 'success' : undefined} icon={t.open && mayRecord ? 'check' : 'eye'}
                  onClick={() => navigate(`/dispatch/trips/${t.id}`)}>{t.open && mayRecord ? 'Record results' : 'Open'}</Button>
              </div>
            ))}
          </Card>

          <Card title="Out for delivery" sub={`${data.out_for_delivery.length} with drivers · results are recorded on the trip's page (or the order's page)`} pad={false}>
            {!data.out_for_delivery.length ? <Empty icon="truck">No drivers are out right now.</Empty>
              : data.out_for_delivery.map((o) => (
                <OrderRow key={o.id} o={{ ...o, area: [o.trip && `${o.trip.number} · ${o.trip.driver_name} · since ${time(o.trip.dispatched_at)}`, o.area].filter(Boolean).join(' · ') }}>
                  <Button icon="print" busy={busy === `challan-${o.id}`} className="hide-phone"
                    onClick={() => run(`challan-${o.id}`, () => printer.challan(o.id))}>Challan</Button>
                  <Button icon="download" title="Download the challan as PDF" className="hide-phone" busy={busy === `pdf-${o.id}`}
                    onClick={() => run(`pdf-${o.id}`, () => download(`/orders/${o.id}/challan/pdf/`, `challan-${o.number.replace(/[^\w-]+/g, '-')}.pdf`))}>PDF</Button>
                  {o.trip && <Button kind={mayRecord ? 'success' : undefined} icon={mayRecord ? 'check' : 'eye'}
                    onClick={() => navigate(`/dispatch/trips/${o.trip.id}`)}>{mayRecord ? 'Record on trip' : 'Trip'}</Button>}
                </OrderRow>
              ))}
          </Card>

          <Card title="Customer pickups" sub={`${data.to_collect.length} waiting at the counter`} pad={false}>
            {!data.to_collect.length ? <Empty icon="hand">No pickups waiting.</Empty>
              : data.to_collect.map((o) => (
                <OrderRow key={o.id} o={o}>
                  {o.approval === 'awaiting' ? <span className="muted" style={{ fontSize: 12.5 }}>Over the credit limit: waits for approval</span>
                    : mayRecord && <Button kind="success" icon="hand" onClick={() => setModal({ kind: 'collect', order: asOrder(o) })}>Collected</Button>}
                </OrderRow>
              ))}
          </Card>
        </div>
      )}

      {mayDispatch && chosen.length > 0 && (
        <div className="action-bar">
          <div className="grow">
            <b>{plural(chosen.length, 'order')} ticked</b>
            <div className="muted" style={{ fontSize: 12.5 }}>
              {plural(chosenCans, 'full can')} · to collect {rupees(chosenDue)} · {[...new Set(chosen.map(areaOf))].join(', ')}
            </div>
          </div>
          <Button onClick={() => setPicked(new Set())}>Clear</Button>
          <Button kind="primary" size="lg" icon="truck" onClick={() => setModal({ kind: 'send' })}>Send out on one trip</Button>
        </div>
      )}

      {modal?.kind === 'send' && <SendOutModal orders={chosen} onClose={() => setModal(null)} onDone={sent} />}
      {modal?.kind === 'collect' && <CollectModal order={modal.order} onClose={() => setModal(null)} onDone={done} />}
    </div>
  )
}
