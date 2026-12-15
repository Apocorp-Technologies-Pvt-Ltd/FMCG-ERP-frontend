// pages/OrderEntry.jsx — take an order in under two minutes (spec 3, SOP part A).
// Customer by mobile → tap flavours (one tap = one full 10-litre can) → adjust litres → check the empties brought
// back → Save & Print Invoice. The full cans are worked out from the items (lib/cans.js, same as the server) and can be
// changed with − / +, like the empties; the deposit follows the cans.
// Laptop: Enter in the product search adds the first match, Ctrl+S saves. Tablet: big tiles, number keypads.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useBlocker, useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../app/auth'
import Icon from '../app/icons'
import { usePrinter } from '../app/printing'
import { BalanceNote, Button, Card, Check, Counter, ErrorNote, Field, Input, Loading, Modal, PageHead, Segmented, Select, useToast } from '../app/ui'
import CustomerPicker from '../components/CustomerPicker'
import { SplitPaymentFields, blankLine, filledLines, linesTotal, useReceivers } from '../components/OrderActions'
import { get, patch, post } from '../lib/api'
import { amountInWords, computeTotals } from '../lib/calc'
import { CAN_LITRES, cansFor, inCans, orderDeposit, packsText } from '../lib/cans'
import { amount, decimalInput, isoToday, num, qty, rupees } from '../lib/format'

const REMARK_CHIPS = ['Deliver before 11 am', 'Call before reaching', 'Collect cash on delivery']
const round3 = (n) => Math.round(n * 1000) / 1000
const money = (n) => (Math.round(n * 100) / 100).toFixed(2)
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

function lineFrom(product, rate) {
  return { key: `${product.id}-${Math.random().toString(36).slice(2, 7)}`, productId: product.id, name: product.name,
    unit: product.unit, quantity: inCans(product) ? String(CAN_LITRES) : '1', rate: String(rate), listRate: String(rate), edited: false,
    discountPct: '' }
}

function RateNote({ line, pct }) {
  const list = num(line.listRate)
  const rate = num(line.rate)
  if (!list || !rate || rate === list) return null
  const change = ((rate - list) / list) * 100
  const loud = pct && Math.abs(change) > num(pct)
  return (
    <div className={loud ? 'rate-warn' : 'line-sub'}>
      {loud && <Icon name="alert" size={13} style={{ verticalAlign: '-2px', marginRight: 4 }} />}
      {Math.abs(change).toFixed(1)}% {change > 0 ? 'above' : 'below'} usual {rupees(list)}
    </div>
  )
}

/** The returnable-cans box. Full cans start at what the items need (each flavour in its own 10-litre cans) and can be
 *  changed with − / +; the empties brought back are counted in; the deposit follows. */
function CansBox({ customer, loaded, cansOut, setCansOut, autoOut, typed, back, setBack, allowPrevious, setAllowPrevious, held, available, deposit, perCan, perFlavour, counted }) {
  if (counted) {
    return (
      <div className="can-note">
        The cans of this order are already counted ({plural(cansOut, 'can')} out, {back} empties back, deposit {rupees(deposit)}).
        To correct them, the owner uses “Cans &amp; deposit” on the customer page.
      </div>
    )
  }
  const previousCans = customer && allowPrevious ? Math.max(0, back - available) : 0
  const after = held - Math.min(back, available) + cansOut
  return (
    <div>
      <div className="can-note" style={{ marginBottom: 6 }}>
        {!customer ? 'Choose the customer to see the cans they hold.'
          : !loaded ? <>Loading the cans <b>{customer.name}</b> holds…</>
            : <><b>{customer.name}</b> holds <b>{plural(held, 'can')}</b> now{available < held ? ` (${held - available} already promised back on another order)` : ''}.</>}
      </div>
      <div className="can-row">
        <b>Full cans going out
          <small>
            {typed && cansOut !== autoOut
              ? <>set by hand · the items need {autoOut}{' '}
                <button type="button" className="link" onClick={() => setCansOut(null)}>Use {autoOut}</button></>
              : perFlavour.length ? perFlavour.join(' · ') : 'each flavour in its own 10-litre cans'}
          </small>
        </b>
        <Counter label="full cans out" value={cansOut} max={999} onChange={setCansOut} />
      </div>
      <div className="can-row">
        <b>Empty cans brought back
          <small>
            {!customer ? 'at the counter, or by the driver'
              : previousCans > 0 ? `${available} tracked + ${previousCans} previous untracked`
                : allowPrevious ? 'including previous untracked cans'
                  : `at most ${available}`}
          </small>
        </b>
        <Counter label="empty cans back" value={back} max={customer && allowPrevious ? 999 : available} onChange={setBack} />
      </div>
      {customer && loaded && (
        <div style={{ padding: '4px 0 10px' }}>
          <Check checked={allowPrevious} onChange={(v) => { setAllowPrevious(v); if (!v && back > available) setBack(available) }}>
            Customer also had previous untracked cans
          </Check>
        </div>
      )}
      <div className="can-row">
        <b>Can deposit
          <small>
            {perCan
              ? `₹${perCan} × ${cansOut} out${back ? ` − ₹${perCan} × ${back} back` : ''}${previousCans > 0 ? ' (untracked cans have ₹0 deposit)' : ''}`
              : 'no deposit set in Settings'}
          </small>
        </b>
        <b className="mono" style={{ fontSize: 15, color: deposit < 0 ? 'var(--green)' : 'var(--primary)' }}>
          {deposit > 0 ? `Take ${rupees(deposit)}` : deposit < 0 ? `Give back ${rupees(-deposit)}` : '₹0'}
        </b>
      </div>
      {customer && <div className="can-row"><b>Cans with {customer.name} after this order</b><b className="mono" style={{ fontSize: 16 }}>{after}</b></div>}
    </div>
  )
}

export default function OrderEntry() {
  const { id } = useParams()
  const editing = !!id
  const navigate = useNavigate()
  const toast = useToast()
  const printer = usePrinter()
  const { company, can, user } = useAuth()
  const fixedRates = !can('sales.change_rate')   // without this permission only the usual rate is used
  const mayBill = can('sales.add_invoice') && can('sales.print_invoice')
  const mayPay = !editing && can('ledger.add_payment')   // record a payment taken when a new order is written
  const mayDiscount = !!company?.show_discount && can('sales.give_discount')
  const gst = !!company?.gst_enabled
  const perCan = num(company?.can_deposit)

  const [order, setOrder] = useState(null)
  const [customer, setCustomer] = useState(null)
  const [addressId, setAddressId] = useState('')
  const [lines, setLines] = useState([])
  const [details, setDetails] = useState({ required_date: isoToday(), delivery_type: 'delivery', remarks: '', discount: '', freight: '',
    po_number: '', order_date: isoToday() })
  const [back, setBack] = useState(0)
  const [backTouched, setBackTouched] = useState(false)
  // default ON: most customers bring back previous untracked cans with an order (owner's request, 15 Dec 2026)
  const [allowPrevious, setAllowPrevious] = useState(true)
  const [outTyped, setOutTyped] = useState(null)   // full cans typed with − / + (null = what the items need)
  const outChecked = useRef(!editing)             // a saved order: was its number of full cans typed by hand?
  const [account, setAccount] = useState(null)   // the customer's cans + deposit, from the server (this order left out)
  const [accountError, setAccountError] = useState(null)
  const [picking, setPicking] = useState(null)   // a customer chosen from the search, while their details load
  const [rates, setRates] = useState({})
  const [ratesFor, setRatesFor] = useState(null) // the customer whose agreed rates are loaded
  const [products, setProducts] = useState(null)
  const [filter, setFilter] = useState('')
  const [busy, setBusy] = useState(null)
  const [error, setError] = useState(null)
  const [loadError, setLoadError] = useState(null)
  const [dirty, setDirty] = useState(false)
  const [approveCredit, setApproveCredit] = useState(false)   // over the credit limit: approve while saving
  const receivers = useReceivers()
  const [payLines, setPayLines] = useState([blankLine(`user:${user.id}`)])   // money taken now (optional), split if needed
  const keepRates = useRef(editing)      // when opening a saved order, keep its rates as they were
  const filterRef = useRef(null)

  const touch = () => setDirty(true)

  useEffect(() => {
    get('/products/?active=1').then(setProducts).catch(setLoadError)
  }, [])

  useEffect(() => {
    if (!editing) return
    get(`/orders/${id}/`).then(async (o) => {
      const full = await get(`/customers/${o.customer.id}/`)
      setOrder(o)
      setCustomer(full)
      setAddressId(o.delivery_address ? String(o.delivery_address.id) : '')
      setLines(o.lines.map((l) => ({ key: String(l.id), productId: l.product, name: l.product_name, unit: l.unit,
        quantity: qty(l.quantity), rate: l.rate, listRate: l.list_rate, edited: l.rate !== l.list_rate,
        discountPct: num(l.discount_pct) ? qty(l.discount_pct) : '' })))
      setDetails({ required_date: o.required_date, delivery_type: o.delivery_type, remarks: o.remarks,
        discount: num(o.discount) ? o.discount : '', freight: num(o.freight) ? o.freight : '', po_number: o.po_number || '',
        order_date: o.order_date })
      setBack(o.cans_returned)
      setBackTouched(true)
      setAllowPrevious(true)
    }).catch(setLoadError)
  }, [editing, id])

  // the customer's agreed rates pre-fill; lines whose rate was not typed by hand follow them
  useEffect(() => {
    if (!customer) { setRates({}); return }
    let alive = true
    get(`/customers/${customer.id}/rates/`).then((list) => {
      if (!alive) return
      const map = {}
      list.forEach((r) => { map[r.product] = r.rate ?? r.default_rate })
      setRates(map)
      setRatesFor(customer.id)
      if (keepRates.current) { keepRates.current = false; return }
      setLines((ls) => ls.map((l) => (l.edited || map[l.productId] === undefined ? l
        : { ...l, rate: String(map[l.productId]), listRate: String(map[l.productId]) })))
    }).catch((e) => {
      if (!alive) return
      setRatesFor(customer.id)                     // saving is not held up for ever; the server still checks the rates
      toast(`Could not load the special rates of ${customer.name} (${e.message}). The usual rates are shown.`, 'error')
    })
    return () => { alive = false }
  }, [customer])   // eslint-disable-line react-hooks/exhaustive-deps -- toast is stable

  // cans the customer holds and what is still free to give back — exactly the figures the server checks against
  useEffect(() => {
    setAccountError(null)
    if (!customer) { setAccount(null); return }
    let alive = true
    const mine = editing && order && order.customer.id === customer.id ? `?exclude_order=${order.id}` : ''
    get(`/customers/${customer.id}/cans/${mine}`).then((a) => { if (alive) setAccount(a) })
      .catch((e) => { if (alive) setAccountError(e) })
    return () => { alive = false }
  }, [customer, editing, order])
  // the customer's details, rates and cans must be in before saving (else the usual rate or no cans could be saved)
  const loadingCustomer = !!picking || (!!customer && (ratesFor !== customer.id || (account === null && !accountError)))

  const pickCustomer = (c) => {
    setCustomer(c)
    const def = c?.addresses?.find((a) => a.is_default && a.is_active) || c?.addresses?.find((a) => a.is_active)
    setAddressId(def ? String(def.id) : '')
    setBackTouched(false)
    setAllowPrevious(true)
    touch()
    if (c) setTimeout(() => filterRef.current?.focus({ preventScroll: true }), 50)
  }

  const productsById = useMemo(() => Object.fromEntries((products || []).map((p) => [p.id, p])), [products])
  const productOf = (line) => productsById[line.productId] || { unit: line.unit, returnable_can: line.unit === 'L' }
  const locked = editing && order && !order.can.edit
  const counted = editing && !!order?.cans_counted
  const intra = !customer?.state_code || !company?.state_code || customer.state_code === company.state_code
  const totals = useMemo(() => computeTotals(
    lines.map((l) => ({ quantity: l.quantity || 0, rate: l.rate || 0, gst_rate: productsById[l.productId]?.gst_rate || 0,
      discount_pct: l.discountPct || 0 })),
    company?.show_discount ? details.discount || 0 : 0, gst, intra, details.freight || 0,
  ), [lines, details.discount, details.freight, gst, intra, productsById, company])
  const shown = locked
    ? { subtotal: order.subtotal, discount: order.discount, freight: order.freight, tax: order.tax_total, roundOff: order.round_off, total: order.total }
    : totals

  // ── cans: each flavour in its own 10-litre cans; what the customer holds; deposit (same rules as the server) ──
  const canLines = lines.filter((l) => inCans(productOf(l)) && num(l.quantity) > 0)
  const autoOut = canLines.reduce((s, l) => s + cansFor(l.quantity), 0)
  const cansOut = counted ? order.cans_out : outTyped ?? autoOut
  const perFlavour = canLines.map((l) => `${l.name} ${plural(cansFor(l.quantity), 'can')}`)
  // num(): a missing figure counts as 0, never NaN (e.g. an out-of-date server that does not send it)
  const held = account ? num(account.cans) : 0
  const available = account ? num(account.available_cans) : 0
  const refundable = account ? num(account.available_deposit) : 0
  const deposit = counted ? num(order.deposit) : orderDeposit(cansOut, back, perCan, refundable)
  const toCollect = num(shown.total) + deposit

  // credit limit: the credit in use — amount due + orders not billed yet (this order left out) — plus this order: the server's check
  const limit = account && account.credit_limit !== null && account.credit_limit !== undefined ? num(account.credit_limit) : null
  const owedBefore = account ? num(account.exposure) : 0
  const owedAfter = owedBefore + toCollect
  const alreadyApproved = editing && order?.approval === 'approved' && order.customer.id === customer?.id
    && toCollect <= num(order.approved_value) + 0.005
  const overLimit = limit !== null && !locked && !alreadyApproved && order?.status !== 'delivered' && owedAfter > limit + 0.005
  const mayApprove = can('sales.approve_credit')
  const holds = overLimit && !(mayApprove && approveCredit)     // saved, but no invoice until approved

  // a saved order whose full cans differ from what its items need had them typed by hand: keep that number
  useEffect(() => {
    if (outChecked.current || !order || !products) return
    outChecked.current = true
    if (!order.cans_counted && order.cans_out !== autoOut) setOutTyped(order.cans_out)
  }, [order, products, autoOut])

  // empties default to the usual swap (empties back for full cans out), until someone changes the number
  useEffect(() => {
    if (backTouched || counted) return
    setBack(Math.max(0, Math.min(available, cansOut)))
  }, [available, cansOut, backTouched, counted])

  const add = useCallback((product) => {
    if (locked) return
    const step = inCans(product) ? CAN_LITRES : 1
    setLines((ls) => {
      const i = ls.findIndex((l) => l.productId === product.id)
      if (i >= 0) {
        const copy = [...ls]
        copy[i] = { ...copy[i], quantity: String(round3(num(copy[i].quantity) + step)) }
        return copy
      }
      return [...ls, lineFrom(product, rates[product.id] ?? product.default_rate)]
    })
    touch()
  }, [rates, locked])

  const setLine = (key, changes) => { setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...changes } : l))); touch() }
  const step = (line, by) => {
    const next = round3(num(line.quantity) + by)
    if (next <= 0) { setLines((ls) => ls.filter((l) => l.key !== line.key)); touch(); return }
    setLine(line.key, { quantity: String(next) })
  }
  const setDetail = (k, v) => { setDetails((d) => ({ ...d, [k]: v })); touch() }

  const previousCans = customer && allowPrevious ? Math.max(0, back - available) : 0
  const notWhole = canLines.find((l) => !Number.isInteger(num(l.quantity)))
  const canProblem = account && !counted && !allowPrevious && back > available
    ? `${customer.name} has only ${available} empty can${available === 1 ? '' : 's'} to give back. Lower the empty cans.` : null
  const problem = locked ? canProblem
    : !customer ? 'Choose the customer first.'
      : !lines.length ? 'Add at least one item.'
        : lines.some((l) => num(l.quantity) <= 0 || num(l.rate) <= 0) ? 'Every item needs a quantity and a rate more than 0.'
          : notWhole ? `${notWhole.name}: enter whole litres (packs are 10, 5 and 1 litre).`
            : lines.some((l) => num(l.discountPct) > 100) ? 'A line discount cannot be more than 100 %.'
            : num(details.freight) > 1000000 ? 'That freight amount is too large.'
              : canProblem || (totals.discountTooBig ? 'The discount is more than the sub-total.'
                : (mayPay && Math.round(linesTotal(payLines) * 100) > Math.round(toCollect * 100))
                  ? 'The payment entered is more than the amount to collect. Lower it.' : null)

  const save = async (andPrint) => {
    if (loadingCustomer) { setError({ message: `Loading ${(picking || customer).name}’s details — one moment, then save.` }); return }
    if (problem) { setError({ message: problem }); return }
    setBusy(andPrint ? 'print' : 'save')
    setError(null)
    const body = { required_date: details.required_date, delivery_type: details.delivery_type, remarks: details.remarks,
      delivery_address: addressId ? Number(addressId) : null }
    if (!counted) {
      body.cans_returned = Math.max(0, Math.trunc(num(back)))
      body.previous_cans = Math.max(0, Math.trunc(num(previousCans)))
      if (outTyped !== null) body.cans_out = Math.max(0, Math.trunc(num(outTyped)))
    }
    if (!locked) {
      body.customer = customer.id
      body.lines = lines.map((l) => ({ product: l.productId, quantity: l.quantity, rate: l.rate, discount_pct: l.discountPct || '0' }))
      body.po_number = details.po_number
      body.discount = company?.show_discount && details.discount ? details.discount : '0'
      body.freight = details.freight || '0'
    }
    if (can('sales.backdate_salesorder') && details.order_date !== (order?.order_date ?? isoToday())) body.order_date = details.order_date
    if (mayPay) {
      const payments = filledLines(payLines)
      if (payments.length) body.payments = payments
    }
    if (andPrint) body.issue_invoice = true
    if (overLimit && mayApprove && approveCredit) body.approve_credit = true
    try {
      const saved = editing ? await patch(`/orders/${id}/`, { ...body, updated_at: order.updated_at }) : await post('/orders/', body)
      setDirty(false)
      const invoice = saved.invoices.find((i) => i.status === 'active')
      if (saved.approval === 'awaiting') {
        toast(`Order ${saved.number} saved. It is over the credit limit, so it waits for approval before the invoice.`, 'warn')
      } else {
        toast(`Order ${saved.number} saved${andPrint && invoice ? ` · invoice ${invoice.number}` : ''}.`)
      }
      if (andPrint && invoice) {
        try { await printer.invoice(invoice.id) } catch (e) { toast(`Saved, but printing failed: ${e.message}`, 'error') }
      }
      navigate(`/orders/${saved.id}`, { replace: true, state: { justSaved: true } })
    } catch (e) {
      setError(e)
      setBusy(null)
    }
  }

  // Ctrl+S saves (laptop)
  const saveRef = useRef(save)
  useEffect(() => { saveRef.current = save })
  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); if (!busy) saveRef.current(false) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [busy])

  // leaving with unsaved changes asks first
  useEffect(() => {
    if (!dirty) return undefined
    const warn = (e) => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && !busy && currentLocation.pathname !== nextLocation.pathname)

  const visible = useMemo(() => {
    const f = filter.trim().toLowerCase()
    return (products || []).filter((p) => !f || p.name.toLowerCase().includes(f) || p.code.toLowerCase().includes(f))
  }, [products, filter])
  const inOrder = useMemo(() => Object.fromEntries(lines.map((l) => [l.productId, l.quantity])), [lines])
  const activeAddresses = (customer?.addresses || []).filter((a) => a.is_active || String(a.id) === addressId)

  if (loadError) return <ErrorNote error={loadError} />
  if (editing && !order) return <Loading />

  return (
    <div>
      <PageHead compact back={editing ? `/orders/${id}` : '/'} title={editing ? `Change order ${order.number}` : 'New order'}
        sub={editing ? `Status: ${order.status_label}` : 'Ask the customer for their mobile number, then tap the flavours.'} />
      {gst && <div className="gst-banner"><Icon name="alert" size={16} />GST billing is ON — this order will be billed on a Tax Invoice.</div>}

      {locked && (
        <div className="alert alert-info" style={{ marginBottom: 16 }}>
          <Icon name="info" size={16} />
          <span>Invoice {order.invoices.find((i) => i.status === 'active')?.number} is already issued, so items, customer and discount are locked.
            You can still change the delivery details and the empty cans. {can('sales.cancel_invoice') ? 'To change items, cancel the invoice from the order page.' : 'To change items, ask the owner.'}</span>
        </div>
      )}

      <div className="order-layout">
        <div className="stack" style={{ gap: 16 }}>
          <Card title="Customer">
            <CustomerPicker value={customer} onChange={pickCustomer} onPicking={setPicking} disabled={locked} />
            {customer && account && <BalanceNote account={account} name={customer.name} style={{ marginTop: 10 }} />}
            {customer && accountError && (
              <div style={{ marginTop: 10 }}>
                <ErrorNote error={{ message: `Could not load the cans and dues of ${customer.name} (${accountError.message}). The server still checks them when you save.` }} />
              </div>
            )}
            {customer && account && limit !== null && (
              <div className={`can-note${overLimit ? ' due' : ''}`} style={{ marginTop: 8 }}>
                Credit limit <b>{rupees(limit)}</b> · in use <b>{rupees(owedBefore)}</b>
                {lines.length > 0 && !locked && <> · with this order <b>{rupees(owedAfter)}</b></>}
              </div>
            )}
          </Card>

          {!locked && (
            <Card title="Products & flavours" sub={products ? 'tap a flavour = one full 10-litre can · tap again for another can' : ''}
              actions={
                <div className="search-box" style={{ width: 220 }}>
                  <Icon name="search" size={15} />
                  <input ref={filterRef} className="input" type="search" placeholder="Find a flavour…" value={filter}
                    onChange={(e) => setFilter(e.target.value)} aria-label="Find a product"
                    onKeyDown={(e) => { if (e.key === 'Enter' && visible[0]) { e.preventDefault(); add(visible[0]); setFilter('') } }} />
                </div>
              }>
              {!products ? <Loading /> : !products.length ? (
                <div className="empty"><b>No products yet</b><p>{can('masters.add_product') ? <Link to="/products">Add your products and flavours first →</Link> : 'Ask the owner to add the products.'}</p></div>
              ) : (
                <div className="tiles">
                  {visible.map((p) => (
                    <button type="button" key={p.id} className={`tile${inOrder[p.id] ? ' in-order' : ''}`} onClick={() => add(p)}>
                      {inOrder[p.id] && <span className="tile-qty">{qty(inOrder[p.id])} {p.unit}</span>}
                      <span className="tile-name">{p.name}</span>
                      <span className="tile-rate">{rupees(rates[p.id] ?? p.default_rate, { decimals: false })} / {p.unit}{inCans(p) ? ' · +10 L' : ''}</span>
                    </button>
                  ))}
                  {!visible.length && <div className="muted">No product matches “{filter}”.</div>}
                </div>
              )}
            </Card>
          )}
          {mayPay && customer && (
            <Card title="Record payment (optional)"
              sub="If the customer pays now — part cash, part online, or into a staff member’s account.">
              {!receivers ? <Loading /> : (
                <SplitPaymentFields lines={payLines} setLines={setPayLines} receivers={receivers} due={toCollect} />
              )}
            </Card>
          )}
        </div>

        <div className="order-side stack" style={{ gap: 16 }}>
          <Card title="Order items" sub={lines.length ? plural(lines.length, 'item') : 'tap a flavour to add it'}>
            {!lines.length ? (
              <div className="empty" style={{ padding: '20px 10px' }}><b>No items yet</b><p>Tap a flavour to add one full can (10 L). Tap again for another can.</p></div>
            ) : (
              <div className="lines">
                {lines.map((l, index) => {
                  const canLine = inCans(productOf(l))
                  const off = num(l.discountPct)
                  return (
                    <div className="line" key={l.key}>
                      <div>
                        <div className="line-name">{l.name}</div>
                        <div className="line-sub">{qty(l.quantity || 0)} {l.unit} × {rupees(l.rate || 0)}</div>
                        {canLine && num(l.quantity) > 0 && Number.isInteger(num(l.quantity)) && (
                          <div className="line-sub">{plural(cansFor(l.quantity), 'can')} · packs {packsText(l.quantity)}</div>
                        )}
                        {canLine && !Number.isInteger(num(l.quantity)) && <div className="rate-warn">Whole litres only</div>}
                        {off > 0 && <div className="line-sub">Discount {qty(l.discountPct)}% · − {rupees(totals.lineDiscounts[index] || 0)}</div>}
                        <RateNote line={l} pct={company?.rate_warning_pct} />
                      </div>
                      <div className="line-amount">{rupees(totals.amounts[index] || 0)}</div>
                      {!locked && (
                        <div className="line-controls">
                          <div className="stepper">
                            <button type="button" aria-label={`One ${l.unit} less ${l.name}`} onClick={() => step(l, -1)}>
                              {num(l.quantity) <= 1 ? <Icon name="x" size={16} /> : '−'}
                            </button>
                            <input inputMode={canLine ? 'numeric' : 'decimal'} aria-label={`Quantity of ${l.name}`} value={l.quantity}
                              onChange={(e) => setLine(l.key, { quantity: decimalInput(e.target.value, 3) })} onFocus={(e) => e.target.select()} />
                            <button type="button" aria-label={`One ${l.unit} more ${l.name}`} onClick={() => step(l, 1)}>+</button>
                          </div>
                          <span className="muted">{l.unit}</span>
                          {canLine && <>
                            <button type="button" className="chip" disabled={num(l.quantity) <= 0} onClick={() => step(l, -5)}>−5 L</button>
                            <button type="button" className="chip" disabled={num(l.quantity) <= 0} onClick={() => step(l, -10)}>−10 L</button>
                            <button type="button" className="chip" onClick={() => step(l, 5)}>+5 L</button>
                            <button type="button" className="chip" onClick={() => step(l, 10)}>+10 L</button>
                          </>}
                          <div className="input-prefix rate-box"><span>₹</span>
                            <input className="input" inputMode="decimal" aria-label={`Rate of ${l.name}`} value={l.rate} readOnly={fixedRates}
                              title={fixedRates ? 'The usual rate is used — the owner has not allowed changing rates.' : undefined}
                              onChange={(e) => setLine(l.key, { rate: decimalInput(e.target.value, 2), edited: true })} onFocus={(e) => e.target.select()} />
                          </div>
                          {mayDiscount && (
                            <div className="input-prefix pct-box"><span>%</span>
                              <input className="input" inputMode="decimal" aria-label={`Discount % on ${l.name}`} value={l.discountPct} placeholder="0"
                                title="Discount on this line, in %" onChange={(e) => setLine(l.key, { discountPct: decimalInput(e.target.value, 2) })}
                                onFocus={(e) => e.target.select()} />
                            </div>
                          )}
                          <span className="spacer" />
                          <button type="button" className="icon-btn plain" aria-label={`Remove ${l.name}`}
                            onClick={() => { setLines((ls) => ls.filter((x) => x.key !== l.key)); touch() }}>
                            <Icon name="x" size={16} />
                          </button>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
            {lines.length > 0 && (
              <dl className="totals" style={{ marginTop: 14 }}>
                <dt>Sub-total</dt><dd>{amount(shown.subtotal)}</dd>
                {num(shown.discount) > 0 && <><dt>Discount</dt><dd>− {amount(shown.discount)}</dd></>}
                {num(shown.freight) > 0 && <><dt>Freight / transport</dt><dd>+ {amount(shown.freight)}</dd></>}
                {gst && !locked && (intra
                  ? <><dt>CGST</dt><dd>{amount(totals.cgst)}</dd><dt>SGST</dt><dd>{amount(totals.sgst)}</dd></>
                  : <><dt>IGST</dt><dd>{amount(totals.igst)}</dd></>)}
                {locked && num(shown.tax) > 0 && <><dt>GST</dt><dd>{amount(shown.tax)}</dd></>}
                {num(shown.roundOff) !== 0 && <><dt>Round off</dt><dd>{num(shown.roundOff) > 0 ? '+' : '−'} {amount(Math.abs(num(shown.roundOff)))}</dd></>}
                <dt className="grand">Bill total</dt><dd className="grand">{rupees(shown.total)}</dd>
                {deposit !== 0 && <><dt>Can deposit ({deposit > 0 ? 'take' : 'give back'})</dt><dd>{deposit > 0 ? '+' : '−'} {amount(Math.abs(deposit))}</dd>
                  <dt className="grand">To collect</dt><dd className="grand">{rupees(toCollect)}</dd></>}
              </dl>
            )}
          </Card>

          <Card title="Returnable cans" sub={`each flavour in its own 10-litre cans${perCan ? ` · deposit ₹${perCan} a can` : ''}`}>
            <CansBox customer={customer} loaded={account !== null || !!accountError} cansOut={cansOut} autoOut={autoOut} typed={outTyped !== null}
              back={back} allowPrevious={allowPrevious} setAllowPrevious={(v) => { setAllowPrevious(v); touch() }}
              held={held} available={available} deposit={deposit} perCan={perCan} perFlavour={perFlavour} counted={counted}
              setCansOut={(v) => { setOutTyped(v === null || v === autoOut ? null : v); touch() }}
              setBack={(v) => { setBack(v); setBackTouched(true); touch() }} />
          </Card>

          <Card title="Delivery">
            <div className="stack" style={{ gap: 16 }}>
              <Segmented ariaLabel="Delivery type" value={details.delivery_type} onChange={(v) => setDetail('delivery_type', v)}
                options={[{ value: 'delivery', label: 'Our delivery' }, { value: 'pickup', label: 'Customer pickup' }]} />
              <div className="form-grid">
                <Input label="Delivery date" type="date" value={details.required_date} min={details.order_date}
                  onChange={(e) => setDetail('required_date', e.target.value)} />
                <Input label="Customer PO number" value={details.po_number} maxLength={30} disabled={locked} placeholder="Optional"
                  onChange={(e) => setDetail('po_number', e.target.value)} hint="Their purchase order number, printed on the invoice and challan." />
                {can('sales.backdate_salesorder') && (
                  <Input label="Order date" type="date" value={details.order_date} max={isoToday()} disabled={locked}
                    onChange={(e) => setDetail('order_date', e.target.value)} />
                )}
                <Field label="Freight / transport (₹)" hint={gst ? 'Added to the bill; GST is charged on it like the goods' : 'Added to the bill'}>
                  <div className="input-prefix"><span>₹</span>
                    <input className="input" inputMode="decimal" value={details.freight} disabled={locked} placeholder="0" aria-label="Freight / transport"
                      onChange={(e) => setDetail('freight', decimalInput(e.target.value, 2))} onFocus={(e) => e.target.select()} />
                  </div>
                </Field>
                {company?.show_discount && can('sales.give_discount') && (
                  <Field label="Discount (₹ flat)">
                    <div className="input-prefix"><span>₹</span>
                      <input className="input" inputMode="decimal" value={details.discount} disabled={locked} placeholder="0"
                        onChange={(e) => setDetail('discount', decimalInput(e.target.value, 2))} />
                    </div>
                  </Field>
                )}
              </div>
              {details.delivery_type === 'delivery' && customer && (
                <Select label="Drop location" value={addressId} onChange={(e) => { setAddressId(e.target.value); touch() }}
                  options={activeAddresses.map((a) => ({ value: String(a.id), label: `${a.label}${a.area ? ` (${a.area})` : ''} — ${a.address.slice(0, 60)}` }))} />
              )}
              <div className="stack" style={{ gap: 8 }}>
                <Input label="Remarks" value={details.remarks} maxLength={300} placeholder="e.g. Deliver before 11 am"
                  onChange={(e) => setDetail('remarks', e.target.value)} />
                <div className="row wrap" style={{ gap: 6 }}>
                  {REMARK_CHIPS.map((c) => (
                    <button type="button" key={c} className="chip" aria-pressed={details.remarks === c}
                      onClick={() => setDetail('remarks', details.remarks === c ? '' : c)}>{c}</button>
                  ))}
                </div>
              </div>
            </div>
          </Card>
        </div>
      </div>

      {overLimit && (
        <div className="alert alert-warn" style={{ marginTop: 16 }}>
          <Icon name="alert" size={16} />
          <div className="grow">
            <b>Over the credit limit.</b> With this order {customer.name} would owe {rupees(owedAfter)}, which is {rupees(owedAfter - limit)} more
            than the limit of {rupees(limit)}.{' '}
            {mayApprove
              ? 'Without your approval the order is saved but waits: it cannot be invoiced, dispatched or collected.'
              : 'The order is saved, but it waits for the owner’s approval before it can be invoiced, dispatched or collected.'}
            {mayApprove && (
              <div style={{ marginTop: 8 }}>
                <Check checked={approveCredit} onChange={setApproveCredit}>I approve this order over the credit limit</Check>
              </div>
            )}
          </div>
        </div>
      )}

      {error && <div style={{ marginTop: 16 }}><ErrorNote error={error} /></div>}

      <div className="action-bar">
        <div className="total-block grow">
          <div className="muted" style={{ fontSize: 11.5, fontWeight: 600, letterSpacing: '.04em', textTransform: 'uppercase' }}>
            {deposit !== 0 ? 'To collect (bill + can deposit)' : 'Grand total'}
          </div>
          <div className="grand-figure">{rupees(toCollect)}</div>
          {num(shown.total) > 0 && <div className="words hide-md">{amountInWords(money(toCollect))}</div>}
        </div>
        <Button size="lg" icon="check" busy={busy === 'save'} disabled={!!busy || loadingCustomer} onClick={() => save(false)}
          title={loadingCustomer ? 'Loading the customer…' : 'Save (Ctrl+S)'}>Save</Button>
        {mayBill && !holds && (
          <Button kind="primary" size="lg" icon="print" busy={busy === 'print'} disabled={!!busy || loadingCustomer} onClick={() => save(true)}>
            Save &amp; print invoice
          </Button>
        )}
      </div>

      {blocker.state === 'blocked' && (
        <Modal title="Leave without saving?" size="small" onClose={() => blocker.reset()} footer={<>
          <Button onClick={() => blocker.reset()}>Stay</Button>
          <Button kind="danger" onClick={() => blocker.proceed()}>Leave</Button>
        </>}>
          <p className="muted">This order is not saved yet. If you leave now, it is lost.</p>
        </Modal>
      )}
    </div>
  )
}
