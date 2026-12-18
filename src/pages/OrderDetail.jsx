// pages/OrderDetail.jsx — one order: where it stands, money and cans, and every next step as a button.
import { useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../app/auth'
import Icon from '../app/icons'
import { usePrinter } from '../app/printing'
import { BalanceNote, BannerButton, Button, Card, DataTable, ErrorNote, Loading, PageHead, ReasonModal, StatusBadge, useLoad, useToast } from '../app/ui'
import { CollectModal, DeliveryModal, DispatchModal, PaymentForm } from '../components/OrderActions'
import { download, get, post } from '../lib/api'
import { amountInWords } from '../lib/calc'
import { cansText, depositText } from '../lib/cans'
import { amount, day, dayTime, num, qty, rupees } from '../lib/format'

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`
const money = (n) => (Math.round(n * 100) / 100).toFixed(2)

/** The bill the way the invoice shows it, then the can deposit, what was received and the balance (ERP "Amount detail"). */
export function AmountSummary({ order, invoice }) {
  const deposit = num(order.deposit)
  const receivable = num(order.total) + deposit
  const paid = num(order.paid)
  const cancelled = order.status === 'cancelled'
  const balance = num(order.due)                 // from the server: nothing is due on a cancelled order
  const tax = invoice && invoice.kind === 'tax' ? invoice : null
  const rows = [
    ['Sub total (excl. tax)', amount(order.subtotal)],
    num(order.discount) > 0 && ['Discount', `− ${amount(order.discount)}`],
    num(order.freight) > 0 && ['Freight / transport', `+ ${amount(order.freight)}`],
    tax && (num(order.discount) > 0 || num(order.freight) > 0) && ['Taxable value', amount(tax.taxable_value)],
    ...(tax ? (tax.intra_state ? [['CGST', amount(tax.cgst)], ['SGST', amount(tax.sgst)]] : [['IGST', amount(tax.igst)]])
      : num(order.tax_total) > 0 ? [['GST', amount(order.tax_total)]] : []),
    num(order.round_off) !== 0 && ['Round off', `${num(order.round_off) > 0 ? '+' : '−'} ${amount(Math.abs(num(order.round_off)))}`],
  ].filter(Boolean)
  return (
    <div className="amount-box" role="table" aria-label="Amount detail">
      {rows.map(([label, value]) => <div className="amount-row" role="row" key={label}><span>{label}</span><b>{value}</b></div>)}
      <div className="amount-row key" role="row"><span>Total (incl. tax)</span><b>{rupees(order.total)}</b></div>
      {deposit !== 0 && (
        <div className="amount-row" role="row">
          <span>Can deposit {deposit > 0 ? 'taken' : 'given back'}<small>{plural(order.cans_out, 'can')} out · {order.cans_returned} empties back</small></span>
          <b>{deposit > 0 ? '+' : '−'} {amount(Math.abs(deposit))}</b>
        </div>
      )}
      <div className="amount-row key" role="row"><span>Total receivable{cancelled && <small>order cancelled — not due</small>}</span><b>{rupees(receivable)}</b></div>
      <div className="amount-row" role="row"><span>Received</span><b className="good">{paid > 0 ? `− ${amount(paid)}` : '₹0.00'}</b></div>
      <div className={`amount-row key ${balance > 0 ? 'due' : 'clear'}`} role="row">
        <span>{balance < 0 ? (cancelled ? 'Paid on this cancelled order' : 'Paid extra') : 'Balance receivable'}</span><b>{rupees(Math.abs(balance))}</b>
      </div>
      <p className="amount-words">{amountInWords(money(Math.abs(receivable)))}{deposit !== 0 ? ' (bill + can deposit)' : ''}</p>
      {order.customer_account && <BalanceNote account={order.customer_account} name={order.customer.name} style={{ marginTop: 10 }} />}
    </div>
  )
}

function Trail({ order }) {
  const pickup = order.delivery_type === 'pickup'
  const steps = pickup
    ? [['confirmed', 'Confirmed'], ['invoiced', 'Invoiced'], ['delivered', 'Collected']]
    : [['confirmed', 'Confirmed'], ['invoiced', 'Invoiced'], ['out_for_delivery', 'Out for delivery'], ['delivered', 'Delivered']]
  const rank = { confirmed: 0, invoiced: 1, out_for_delivery: 2, not_delivered: 2, delivered: pickup ? 2 : 3 }
  const at = order.status === 'cancelled' ? -1 : rank[order.status]
  return (
    <div className="trail" aria-label="Order progress">
      {steps.map(([key, label], i) => {
        const failed = order.status === 'not_delivered' && key === 'out_for_delivery'
        const cls = failed ? 'bad' : i < at || (i === at && order.status === 'delivered') ? 'done' : i === at ? 'now' : ''
        return (
          <div key={key} className="row" style={{ gap: 0 }}>
            {i > 0 && <span className={`trail-line${i <= at ? ' done' : ''}`} />}
            <span className={`trail-step ${cls}`}>
              <span className="trail-dot">{cls === 'done' ? <Icon name="check" size={13} stroke={3} /> : failed ? '!' : i + 1}</span>
              {failed ? 'Not delivered' : label}
            </span>
          </div>
        )
      })}
      {order.status === 'cancelled' && (
        <div className="row" style={{ gap: 0 }}><span className="trail-line" /><span className="trail-step bad"><span className="trail-dot"><Icon name="x" size={13} stroke={3} /></span>Cancelled</span></div>
      )}
    </div>
  )
}

/** The order's cans and the deposit that follows them: ₹ per can for each full can going out, back for each empty
 *  coming back (any empty can, whichever order it went out with). The deposit is on the bill: below zero it comes off
 *  what the customer pays. */
export function CansSummary({ order, held }) {
  const rate = num(held?.deposit_per_can)
  const out = order.cans_out
  const back = order.cans_returned
  const deposit = num(order.deposit)
  const done = order.cans_counted
  const row = (label, value, sub, cls = '') => (
    <div className={`amount-row ${cls}`} role="row"><span>{label}{sub && <small>{sub}</small>}</span><b>{value}</b></div>
  )
  if (order.status === 'cancelled') {
    return (
      <div className="amount-box" role="table" aria-label="Returnable cans">
        {row('Order cancelled', done ? `${plural(back, 'empty can')} taken back` : 'no cans counted',
          done ? 'their deposit was given back' : 'no cans went out on this order')}
      </div>
    )
  }
  const formula = rate > 0 && (out || back) ? `₹${rate} × ${out} out${back ? ` − ₹${rate} × ${back} back` : ''}` : ''
  return (
    <div className="amount-box" role="table" aria-label="Returnable cans">
      {row(done ? 'Full cans given' : 'Full cans going out', String(out))}
      {row(done ? 'Empty cans taken back' : 'Empty cans coming back', String(back))}
      {row(deposit < 0 ? 'Deposit given back' : 'Deposit taken', depositText(deposit, rupees), formula, 'key')}
      {deposit < 0 && <p className="amount-words">Comes off what the customer pays for this order.</p>}
    </div>
  )
}

export default function OrderDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const toast = useToast()
  const printer = usePrinter()
  const { can: may, has } = useAuth()   // may(permission): this login's permissions; `can` below = this order's actions
  const { data: order, error, loading, reload, setData } = useLoad(() => get(`/orders/${id}/`), [id])
  const [modal, setModal] = useState(null)
  const [busy, setBusy] = useState(null)
  const amountRef = useRef(null)
  const payCard = useRef(null)

  if (error && !order) return <ErrorNote error={error} onRetry={reload} />
  if (loading && !order) return <Loading />

  const can = order.can
  const invoice = order.invoices.find((i) => i.status === 'active')
  const creditNote = (order.credit_notes || []).find((n) => n.status === 'active')    // a short delivery
  const short = order.lines.some((l) => l.ordered_quantity !== null && l.ordered_quantity !== undefined)
  const openTrip = order.dispatches.find((d) => d.outcome === 'pending')
  const fromVan = order.dispatches.find((d) => d.van_sale)            // extra given from the van (an add-on order)
  const done = (updated) => { if (updated) setData(updated); else reload(); setModal(null) }
  const due = num(order.due)
  const held = order.customer_account
  const canPay = can.record_payment && due > 0
  const goPay = () => {
    payCard.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    setTimeout(() => amountRef.current?.focus({ preventScroll: true }), 350)
  }

  const run = async (key, fn) => {
    setBusy(key)
    try { await fn() } catch (e) { toast(e.message, 'error') } finally { setBusy(null) }
  }
  const makeInvoice = () => run('invoice', async () => {
    const updated = await post(`/orders/${order.id}/invoice/`)
    setData(updated)
    const inv = updated.invoices.find((i) => i.status === 'active')
    toast(`Invoice ${inv.number} issued.`)
    await printer.invoice(inv.id)
    reload()
  })
  const printInvoice = (invoiceId) => run(`print-${invoiceId}`, async () => { await printer.invoice(invoiceId); reload() })
  const printCreditNote = (noteId) => run(`cn-${noteId}`, async () => { await printer.creditNote(noteId); reload() })
  const printChallan = () => run('challan', () => printer.challan(order.id))
  const challanPdf = () => run('challan-pdf', () => download(`/orders/${order.id}/challan/pdf/`, `challan-${order.challan_number.replace(/[^\w-]+/g, '-')}.pdf`))
  const voidPayment = (p) => setModal({ kind: 'void', payment: p })
  const approve = () => run('approve', async () => {
    const updated = await post(`/orders/${order.id}/approve-credit/`)
    setData(updated)
    toast(updated.approval === 'approved' ? (fromVan ? 'Approved.' : 'Approved. The order can now be invoiced and dispatched.')
      : `${order.customer.name} is back within the credit limit, so nothing needed approval.`)
  })

  return (
    <div>
      <PageHead compact back="/orders" eyebrow={`Order · ${order.status_label}${short ? ' – short' : ''}`} title={order.number}
        sub={<>{order.customer.name} · {day(order.order_date)} · {order.delivery_type_label}</>}
        actions={may('sales.add_salesorder') && <BannerButton icon="plus" onClick={() => navigate('/orders/new')}>New order</BannerButton>} />

      {location.state?.justSaved && order.status !== 'cancelled' && (
        <div className="alert alert-ok" style={{ marginBottom: 16, alignItems: 'center' }}>
          <Icon name="check" size={16} />
          <span className="grow">Saved. {invoice ? `Invoice ${invoice.number} is ready.` : order.approval === 'awaiting' ? 'No invoice yet: it waits for approval (over the credit limit).' : 'No invoice yet.'} {due > 0 && (canPay ? `${rupees(due)} is still to be received — record it under Amount detail when the customer pays.` : `${rupees(due)} is still to be received.`)}</span>
          {canPay && <Button kind="success" icon="wallet" onClick={goPay}>Record payment</Button>}
        </div>
      )}

      <Card className="mt" pad>
        <Trail order={order} />
        <div className="row wrap" style={{ marginTop: 16, gap: 8 }}>
          {can.invoice && <Button kind="primary" icon="invoice" busy={busy === 'invoice'} onClick={makeInvoice}>Make &amp; print invoice</Button>}
          {can.print_invoice && invoice && (
            <Button kind={invoice.print_count ? 'outline' : 'primary'} icon="print" busy={busy === `print-${invoice.id}`} onClick={() => printInvoice(invoice.id)}>
              {invoice.print_count ? 'Reprint invoice' : 'Print invoice'}
            </Button>
          )}
          {can.dispatch && order.delivery_type === 'delivery' && <Button kind="blue" icon="truck" onClick={() => setModal({ kind: 'dispatch' })}>{order.status === 'not_delivered' ? 'Dispatch again' : 'Dispatch'}</Button>}
          {can.record_delivery && <Button kind="success" icon="check" onClick={() => setModal({ kind: 'delivery' })}>Record delivery</Button>}
          {can.collect && <Button kind="success" icon="hand" onClick={() => setModal({ kind: 'collect' })}>Customer collected</Button>}
          {canPay && <Button icon="wallet" onClick={goPay}>Record payment</Button>}
          {can.print_challan && <Button icon="print" busy={busy === 'challan'} onClick={printChallan}>Print challan</Button>}
          {can.print_challan && <Button icon="download" busy={busy === 'challan-pdf'} onClick={challanPdf}>Challan PDF</Button>}
          {can.dispatch && order.delivery_type === 'pickup' && <Button icon="truck" onClick={() => setModal({ kind: 'dispatch' })}>Deliver instead</Button>}
          {(can.edit || can.edit_details) && <Button icon="edit" onClick={() => navigate(`/orders/${order.id}/edit`)}>{can.edit ? 'Change order' : 'Change delivery details'}</Button>}
          <span className="spacer" />
          {can.cancel_invoice && <Button kind="danger" onClick={() => setModal({ kind: 'cancel-invoice' })}>Cancel invoice</Button>}
          {can.cancel && <Button kind="danger" icon="ban" onClick={() => setModal({ kind: 'cancel' })}>Cancel order</Button>}
        </div>
        {!may('sales.cancel_invoice') && order.status !== 'cancelled' && invoice && (
          <p className="muted" style={{ fontSize: 12.5, marginTop: 10 }}>To change items after the invoice is printed, ask the owner (SOP 9.1).</p>
        )}
      </Card>

      {fromVan && (
        <div className="alert alert-info mt">
          <Icon name="truck" size={16} />
          <span>Extra given from the van on <Link className="code" to={`/dispatch/trips/${fromVan.trip}`}>{fromVan.trip_number}</Link>
            {' '}(after line {fromVan.stop_no}), billed at {order.customer.name}&rsquo;s usual rate.</span>
        </div>
      )}
      {order.approval === 'awaiting' && order.status !== 'cancelled' && fromVan && (
        <div className="alert alert-warn mt" style={{ alignItems: 'center' }}>
          <Icon name="alert" size={16} />
          <span className="grow">
            <b>Given from the van over the credit limit.</b> With it the credit in use for {order.customer.name} is
            {' '}{rupees(order.exposure_seen)}; the limit is {rupees(order.credit_limit_seen)}. The goods are already with the
            customer, so it is billed; {can.approve_credit ? 'approve it to show you have seen it' : 'it waits for the owner to see it'}.
          </span>
          {can.approve_credit && <Button kind="primary" icon="check" busy={busy === 'approve'} onClick={approve}>Approve</Button>}
        </div>
      )}
      {order.approval === 'awaiting' && order.status !== 'cancelled' && !fromVan && (
        <div className="alert alert-warn mt" style={{ alignItems: 'center' }}>
          <Icon name="alert" size={16} />
          <span className="grow">
            <b>Waiting for approval: over the credit limit.</b> With this order the credit in use for {order.customer.name} is
            {' '}{rupees(order.exposure_seen)}; the limit is {rupees(order.credit_limit_seen)}. It cannot be invoiced, dispatched or
            collected until {can.approve_credit ? 'you approve it' : 'the owner approves it'}. A payment that brings the customer back
            within the limit releases it by itself.
          </span>
          {can.approve_credit && <Button kind="primary" icon="check" busy={busy === 'approve'} onClick={approve}>Approve</Button>}
        </div>
      )}
      {order.approval === 'approved' && order.status !== 'cancelled' && (
        <div className="alert alert-info mt">
          <Icon name="info" size={16} />
          <span>Approved over the credit limit by <b>{order.approved_by_name}</b>{order.approved_at ? ` on ${dayTime(order.approved_at)}` : ''}
            {' '}(limit {rupees(order.credit_limit_seen)}, credit in use with this order {rupees(order.exposure_seen)}).</span>
        </div>
      )}

      {creditNote && (
        <div className="alert alert-warn mt" style={{ alignItems: 'center' }}>
          <Icon name="alert" size={16} />
          <span className="grow">
            <b>Delivered short:</b> the customer took less ({creditNote.reason_label.toLowerCase()}{creditNote.note ? ` — ${creditNote.note}` : ''}).
            {' '}Credit note <b>{creditNote.number}</b> gives back {rupees(creditNote.total)} on invoice {creditNote.invoice_number}; the bill is now {rupees(order.total)}.
            {order.rest_orders?.length > 0 && <> The rest goes on {order.rest_orders.map((o, i) => (
              <span key={o.id}>{i ? ', ' : ''}<Link className="code" to={`/orders/${o.id}`}>{o.number}</Link> ({o.status_label.toLowerCase()})</span>))}.</>}
          </span>
          {can.print_credit_note && <Button icon="print" busy={busy === `cn-${creditNote.id}`} onClick={() => printCreditNote(creditNote.id)}>
            {creditNote.print_count ? 'Reprint credit note' : 'Print credit note'}</Button>}
        </div>
      )}
      {order.rest_of && (
        <div className="alert alert-info mt">
          <Icon name="info" size={16} />
          <span>The rest of <Link className="code" to={`/orders/${order.rest_of.id}`}>{order.rest_of.number}</Link>: the customer took less on that delivery.</span>
        </div>
      )}

      {order.status === 'cancelled' && (
        <div className="alert alert-error mt">
          <Icon name="ban" size={16} />
          <span>Cancelled {order.cancelled_at ? `on ${dayTime(order.cancelled_at)}` : ''} by {order.cancelled_by_name}: <b>{order.cancel_reason}</b></span>
        </div>
      )}

      <div ref={payCard} className="mt" style={{ scrollMarginTop: 12 }}>
        <Card title="Amount detail" sub={due > 0 ? `${rupees(due)} still to be received` : order.status === 'cancelled' ? 'order cancelled' : 'fully paid'}>
          <div className="amount-detail">
            <div className="stack" style={{ gap: 16 }}>
              {canPay ? <>
                <div className="section-label">Record payment</div>
                <PaymentForm order={order} amountRef={amountRef} onDone={() => reload()} />
              </> : (
                <div className={`alert ${due > 0 ? 'alert-info' : 'alert-ok'}`}>
                  <Icon name={due > 0 ? 'info' : 'check'} size={16} />
                  <span>{order.status === 'cancelled' ? 'This order is cancelled — no payment can be recorded on it.'
                    : due > 0 ? 'The owner has not allowed you to record payments. Ask a colleague or the owner.' : 'Nothing is due on this order.'}</span>
                </div>
              )}
              <div>
                <div className="section-label">Payments received</div>
                {!order.payments.length ? <p className="muted" style={{ fontSize: 13 }}>No payment yet.</p> : order.payments.map((p) => (
                  <div key={p.id} className="list-row" style={{ padding: '8px 0', minHeight: 0, opacity: p.voided ? .5 : 1 }}>
                    <div className="grow">
                      <b>{rupees(p.amount)} · {p.mode_label}{p.voided && ' (cancelled entry)'}</b>
                      <span>{dayTime(p.received_at)} · received by {p.receiver_name}{p.reference ? ` · ${p.reference}` : ''}{!p.voided && !p.handed_over ? ' · not yet with owner' : ''}</span>
                    </div>
                    {can.void_payment && !p.voided && <Button size="sm" kind="ghost" onClick={() => voidPayment(p)}>Cancel entry</Button>}
                  </div>
                ))}
              </div>
            </div>
            <AmountSummary order={order} invoice={invoice} />
          </div>
        </Card>
      </div>

      <div className="grid-2 mt">
        <Card title="Returnable cans" sub={order.cans_counted ? 'counted'
          : `10 L and 5 L cans, one can each · counted when ${order.delivery_type === 'pickup' ? 'collected' : 'delivered'}`}>
          <CansSummary order={order} held={held} />
        </Card>
      </div>

      <div className="grid-2 mt">
        <Card title="Customer & drop">
          <dl className="kv">
            <dt>Customer</dt><dd><Link to={`/customers/${order.customer.id}`}>{order.customer.name}</Link> <span className="code">{order.customer.code}</span></dd>
            <dt>Mobile</dt><dd><a href={`tel:${order.customer.mobile}`}>{order.customer.mobile}</a></dd>
            {order.delivery_address && <>
              <dt>Drop at</dt><dd>{order.delivery_address.label !== 'Main' && <b>{order.delivery_address.label}: </b>}{order.delivery_address.address}</dd>
              {order.delivery_address.landmark && <><dt>Landmark</dt><dd>{order.delivery_address.landmark}</dd></>}
              {order.delivery_address.area && <><dt>Area</dt><dd>{order.delivery_address.area}</dd></>}
              {order.delivery_address.map_link && <><dt>Map</dt><dd><a href={order.delivery_address.map_link} target="_blank" rel="noreferrer noopener">Open map</a></dd></>}
            </>}
          </dl>
        </Card>
        <Card title="Order">
          <dl className="kv">
            <dt>Order date</dt><dd>{day(order.order_date)}</dd>
            <dt>Delivery date</dt><dd>{day(order.required_date)}</dd>
            <dt>Type</dt><dd>{order.delivery_type_label}</dd>
            {order.po_number && <><dt>Customer PO</dt><dd>{order.po_number}</dd></>}
            {order.remarks && <><dt>Remarks</dt><dd>{order.remarks}</dd></>}
            <dt>Invoice</dt><dd>{invoice ? invoice.number : '—'}</dd>
            {order.challan_number && <><dt>Challan</dt><dd>{order.challan_number}</dd></>}
            {order.delivered_at && <><dt>{order.delivery_type === 'pickup' ? 'Collected' : 'Delivered'}</dt><dd>{dayTime(order.delivered_at)} · {order.received_by}</dd></>}
            <dt>Entered by</dt><dd>{order.created_by_name} · {dayTime(order.created_at)}</dd>
          </dl>
        </Card>
      </div>

      <Card title="Items" pad={false} className="mt">
        <DataTable rows={order.lines} columns={[
          { key: 'product_name', label: 'Product / flavour', render: (l) => <span className="strong">{l.product_name}</span> },
          { key: 'quantity', label: 'Qty', num: true, render: (l) => (l.ordered_quantity !== null && l.ordered_quantity !== undefined
            ? <>{qty(l.quantity)} {l.unit}<span className="sub" style={{ color: '#b45309' }}>took {qty(l.quantity)} of {qty(l.ordered_quantity)} sent</span></>
            : `${qty(l.quantity)} ${l.unit}`) },
          ...(order.lines.some((l) => num(l.discount_pct) > 0)
            ? [{ key: 'discount_pct', label: 'Disc %', num: true, render: (l) => (num(l.discount_pct) > 0 ? `${qty(l.discount_pct)}%` : '—') }] : []),
          { key: 'cans', label: 'Cans · packs', render: (l) => (l.packs ? <>{cansText(l.cans)}<span className="sub">{l.packs}</span></> : '—') },
          { key: 'rate', label: 'Rate', num: true, render: (l) => <>{amount(l.rate)}{l.rate !== l.list_rate && <span className="sub">usual {amount(l.list_rate)}</span>}</> },
          { key: 'amount', label: 'Amount', num: true, render: (l) => amount(l.amount) },
        ]} footer={
          <tr><td colSpan={4}>Bill total{num(order.discount) > 0 && ` · discount − ${amount(order.discount)}`}{num(order.freight) > 0 && ` · freight + ${amount(order.freight)}`}{num(order.tax_total) > 0 && ` · GST ${amount(order.tax_total)}`}{num(order.round_off) !== 0 && ` · round off ${amount(order.round_off)}`}</td>
            <td className="num">{rupees(order.total)}</td></tr>
        } />
      </Card>

      {order.invoices.length > 0 && (
        <Card title="Invoices" pad={false} className="mt">
          <DataTable rows={order.invoices} rowClass={(i) => (i.status === 'cancelled' ? 'is-off' : '')} columns={[
            { key: 'number', label: 'Invoice no.', render: (i) => <span className="code">{i.number}</span> },
            { key: 'invoice_date', label: 'Date', render: (i) => day(i.invoice_date) },
            { key: 'kind', label: 'Type', render: (i) => (i.kind === 'tax' ? <span className="badge plain s-tax">Tax invoice</span> : 'Invoice') },
            { key: 'status', label: 'Status', render: (i) => <span className={`badge s-${i.status}`}>{i.status === 'active' ? 'Live' : 'Cancelled'}</span> },
            { key: 'cancel_reason', label: 'Reason', className: 'hide-md', render: (i) => i.cancel_reason || '—' },
            { key: 'total', label: 'Total', num: true, render: (i) => rupees(i.total) },
            { key: 'print', label: '', render: (i) => <Button size="sm" icon="print" busy={busy === `print-${i.id}`} onClick={() => printInvoice(i.id)}>{i.print_count ? 'Reprint' : 'Print'}</Button> },
          ]} />
        </Card>
      )}

      {order.credit_notes?.length > 0 && (
        <Card title="Credit notes" sub="goods the customer did not take at the door" pad={false} className="mt">
          <DataTable rows={order.credit_notes} rowClass={(n) => (n.status === 'cancelled' ? 'is-off' : '')} columns={[
            { key: 'number', label: 'Credit note', render: (n) => <span className="code">{n.number}</span> },
            { key: 'note_date', label: 'Date', render: (n) => day(n.note_date) },
            { key: 'invoice_number', label: 'Against invoice', render: (n) => <span className="code">{n.invoice_number}</span> },
            { key: 'reason_label', label: 'Why', render: (n) => <>{n.reason_label}<span className="sub">{[n.condition_label, n.rest_label].join(' · ')}</span></> },
            { key: 'status', label: 'Status', render: (n) => <span className={`badge s-${n.status}`}>{n.status === 'active' ? 'Live' : 'Cancelled'}</span> },
            { key: 'total', label: 'Credit', num: true, render: (n) => rupees(n.total) },
            { key: 'print', label: '', render: (n) => (can.print_credit_note
              ? <Button size="sm" icon="print" busy={busy === `cn-${n.id}`} onClick={() => printCreditNote(n.id)}>{n.print_count ? 'Reprint' : 'Print'}</Button> : null) },
          ]} />
        </Card>
      )}

      {order.dispatches.length > 0 && (
        <Card title="Delivery trips" pad={false} className="mt">
          <DataTable rows={order.dispatches} columns={[
            { key: 'trip_no', label: 'Trip', render: (d) => <>{has('dispatch') ? <Link className="code" to={`/dispatch/trips/${d.trip}`}>{d.trip_number}</Link> : <span className="code">{d.trip_number}</span>}
              <span className="sub">attempt {d.trip_no} · line {d.stop_no}</span></> },
            { key: 'driver_name', label: 'Driver', render: (d) => <>{d.driver_name}<span className="sub">{d.vehicle_number}</span></> },
            { key: 'dispatched_at', label: 'Sent', render: (d) => dayTime(d.dispatched_at) },
            { key: 'outcome', label: 'Result', render: (d) => <StatusBadge status={d.outcome === 'pending' ? 'out_for_delivery' : d.outcome} label={d.outcome_label} /> },
            { key: 'note', label: 'Received by / reason', render: (d) => (d.outcome === 'delivered'
              ? <>{d.received_by}{!d.signed_challan_received && <span className="rate-warn" style={{ display: 'block' }}>Signed challan not back</span>}</>
              : d.outcome === 'not_delivered' ? `${d.fail_reason_label}${d.fail_note ? `: ${d.fail_note}` : ''}` : '—') },
            { key: 'temperature', label: 'Temp.', className: 'hide-md', render: (d) => (d.temperature != null ? `${qty(d.temperature)} °C` : '—') },
            { key: 'cash', label: 'To collect', num: true, className: 'hide-md', render: (d) => (d.cash_to_collect ? rupees(d.cash_to_collect) : '—') },
          ]} />
        </Card>
      )}

      {modal?.kind === 'dispatch' && <DispatchModal order={order} onClose={() => setModal(null)} onDone={done} />}
      {modal?.kind === 'delivery' && <DeliveryModal order={order} trip={openTrip} onClose={() => setModal(null)} onDone={done} />}
      {modal?.kind === 'collect' && <CollectModal order={order} onClose={() => setModal(null)} onDone={done} />}
      {modal?.kind === 'void' && (
        <ReasonModal title={`Cancel the ${rupees(modal.payment.amount)} payment entry?`} confirmLabel="Cancel entry" onClose={() => setModal(null)}
          intro="Use this only for an entry made by mistake. It stays in the records, marked cancelled."
          suggestions={['Entered twice', 'Wrong amount', 'Wrong customer']}
          onConfirm={async (reason) => { await post(`/payments/${modal.payment.id}/void/`, { reason }); toast('Payment entry cancelled.'); done() }} />
      )}
      {modal?.kind === 'cancel' && (
        <ReasonModal title={`Cancel order ${order.number}?`} confirmLabel="Cancel order" onClose={() => setModal(null)}
          intro={invoice ? `Invoice ${invoice.number} is cancelled too. Both numbers stay in the series, marked cancelled.` : 'The order number stays in the series, marked cancelled.'}
          suggestions={['Customer cancelled', 'Duplicate order', 'Refused at delivery', 'Entered by mistake']}
          onConfirm={async (reason) => { done(await post(`/orders/${order.id}/cancel/`, { reason })); toast('Order cancelled.') }} />
      )}
      {modal?.kind === 'cancel-invoice' && (
        <ReasonModal title={`Cancel invoice ${invoice?.number}?`} confirmLabel="Cancel invoice" onClose={() => setModal(null)}
          intro="Collect and destroy every copy of this invoice. The order can then be changed and a new invoice printed."
          suggestions={['Order changed', 'Wrong rate entered', 'Short delivery', 'Goods returned']}
          onConfirm={async (reason) => { done(await post(`/orders/${order.id}/cancel-invoice/`, { reason })); toast('Invoice cancelled.') }} />
      )}
    </div>
  )
}
