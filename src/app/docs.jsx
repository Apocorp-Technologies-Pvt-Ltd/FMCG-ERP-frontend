// app/docs.jsx — the printed documents: invoice (plain or GST), credit note (a short delivery), delivery challan with
// drop details, and the driver's delivery sheet for a trip.
import { amount, day, dayTime, qty, rupees } from '../lib/format'

/** The plain header of the driver's delivery sheet: logo, name, address and contacts, the title and the sheet number. */
function SellerHead({ seller, logo, logoHasName, title, copy, stamps = [] }) {
  const lines = [seller.address, [seller.mobile && `Mobile: ${seller.mobile}`, seller.email].filter(Boolean).join('  ·  ')]
  return (
    <header className="doc-head">
      <div className="doc-seller">
        {logo && <img className={logoHasName ? 'doc-logo wide' : 'doc-logo'} src={logo} alt={seller.name} />}
        <div>
          {!(logo && logoHasName) && <div className="doc-seller-name">{seller.name}</div>}
          <div className="doc-seller-lines">{lines.filter(Boolean).join('\n')}</div>
        </div>
      </div>
      <div className="doc-title-box">
        <div className="doc-title">{title}</div>
        {copy && <div className="doc-copy">{copy}</div>}
        {stamps.map((s) => <div key={s}><span className="doc-stamp">{s}</span></div>)}
      </div>
    </header>
  )
}

/** The company's colour for the printed documents (Settings → Printing) — the headings, title and lines. */
const docColor = (print) => (print?.color ? { '--doc-navy': print.color } : undefined)

/** '2029-04-06' → '06/04/2029' (as licences are written) */
const dmy = (iso) => (iso ? iso.split('-').reverse().join('/') : '')

/** The invoice letterhead: logo / business name, address and contacts, the title in a box, and a strip with the brand,
 *  the FSSAI licence, the GSTIN (tax invoices only — GST details never show while GST billing is off) and the PAN. */
function InvoiceHead({ seller, print, title, copy, stamps = [], tax }) {
  const contacts = [seller.mobile && `Mob.: ${seller.mobile}`, seller.email && `E-mail: ${seller.email}`].filter(Boolean).join('   ·   ')
  const strip = [
    seller.brand_name && <>Brand name: <b>{seller.brand_name}</b></>,
    seller.fssai_no && <>FSSAI: <b>{seller.fssai_no}</b>{seller.fssai_expiry && <>   Exp.: <b>{dmy(seller.fssai_expiry)}</b></>}</>,
    tax && seller.gstin && <>GSTIN: <b>{seller.gstin}</b>{seller.state_name && `  ·  ${seller.state_name} (${seller.state_code})`}</>,
    seller.pan && <>PAN: <b>{seller.pan}</b></>,
  ].filter(Boolean)
  const wideLogo = print.logo && print.logo_has_name
  if (print.letterhead) {
    return (
      <header className="lh lh-custom">
        <img className="lh-banner" src={print.letterhead} alt={seller.name} />
        <div className="lh-subbar">
          <div className="lh-subbar-strip">
            {strip.map((item, i) => <span key={i}>{item}</span>)}
          </div>
          <div className="lh-subbar-title">
            <div className="lh-title-box">{title}</div>
            {copy && <div className="doc-copy">{copy}</div>}
            {stamps.map((s) => <span key={s} className="doc-stamp">{s}</span>)}
          </div>
        </div>
      </header>
    )
  }
  return (
    <header className="lh">
      <div className="lh-head">
        <div className="lh-brand">
          {wideLogo ? <img className="lh-logo-wide" src={print.logo} alt={seller.name} /> : (
            <div className="lh-name-row">
              {print.logo && <img className="lh-logo" src={print.logo} alt="" />}
              <div className="lh-name">{seller.name}</div>
            </div>
          )}
        </div>
        <div className="lh-title">
          <div className="lh-title-box">{title}</div>
          {copy && <div className="doc-copy">{copy}</div>}
          {stamps.map((s) => <div key={s}><span className="doc-stamp">{s}</span></div>)}
        </div>
      </div>
      {seller.address && <div className="lh-lines">{seller.address}</div>}
      {contacts && <div className="lh-lines">{contacts}</div>}
      {strip.length > 0 && <div className="lh-strip">{strip.map((item, i) => <span key={i}>{item}</span>)}</div>}
    </header>
  )
}

export function InvoiceDoc({ data }) {
  const { invoice: inv, print, cans, account } = data
  const deposit = Number(cans?.deposit || 0)
  const credit = Number(data.credit_note?.total || 0)          // a short delivery: what was not taken comes off
  const prevBalance = Number(account?.previous_balance || 0)
  const showCans = cans && (cans.out || cans.returned || deposit)
  const tax = inv.kind === 'tax'
  const stamps = [print.reprint && 'REPRINT', inv.status === 'cancelled' && 'CANCELLED'].filter(Boolean)
  const discount = Number(inv.discount) > 0
  const lineDiscounts = inv.lines.some((l) => Number(l.discount_pct) > 0)
  const terms = (inv.footer?.footer_note || '').split('\n').map((t) => t.trim()).filter(Boolean)
  return (
    <div className={`doc paper-${print.paper_size}`} style={docColor(print)}>
      {print.copies.map((copy) => (
        <section className="doc-page" key={copy}>
          <InvoiceHead seller={inv.seller} print={print} title={inv.title} copy={copy} stamps={stamps} tax={tax} />

          <div className="doc-meta">
            <div className="doc-box">
              <div className="doc-box-label">Bill to</div>
              <b>{inv.buyer.name}</b>
              <div className="pre">{inv.buyer.address}</div>
              <div>Mobile: {inv.buyer.mobile}</div>
              {inv.buyer.email && <div>Email: {inv.buyer.email}</div>}
              {tax && <div>GSTIN: <b>{inv.buyer.gstin || 'Unregistered'}</b>  ·  {inv.buyer.state_name} ({inv.buyer.state_code})</div>}
              {inv.buyer.fssai_no && <div className="licence">FSSAI: <b>{inv.buyer.fssai_no}</b>{inv.buyer.fssai_expiry && `  ·  Exp.: ${dmy(inv.buyer.fssai_expiry)}`}</div>}
            </div>
            <div className="doc-box">
              <div className="doc-kv">
                <span>Invoice no.</span><span>{inv.number}</span>
                <span>Date</span><span>{day(inv.invoice_date)}</span>
                <span>Order no.</span><span>{inv.order_number}</span>
                {inv.po_number && <><span>Your PO no.</span><span>{inv.po_number}</span></>}
                {tax && <><span>Place of supply</span><span>{inv.buyer.state_name} ({inv.buyer.state_code})</span>
                  <span>Reverse charge</span><span>No</span></>}
              </div>
            </div>
          </div>

          <table className="doc-table">
            <thead>
              <tr>
                <th className="c">S.No</th><th>Product / flavour</th>{tax && <th>HSN</th>}
                <th className="r">Qty</th><th>Unit</th><th className="r">Rate (₹)</th>
                {lineDiscounts && <th className="r">Disc %</th>}{tax && <th className="r">GST %</th>}<th className="r">Amount (₹)</th>
              </tr>
            </thead>
            <tbody>
              {inv.lines.map((l) => (
                <tr key={l.position}>
                  <td className="c">{l.position}</td><td>{l.name}</td>{tax && <td>{l.hsn}</td>}
                  <td className="r">{qty(l.quantity)}</td><td>{l.unit}</td><td className="r">{amount(l.rate)}</td>
                  {lineDiscounts && <td className="r">{Number(l.discount_pct) > 0 ? `${qty(l.discount_pct)}%` : '—'}</td>}
                  {tax && <td className="r">{qty(l.gst_rate)}%</td>}<td className="r">{amount(l.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="doc-bottom">
            <div className="doc-words">
              <b>Amount in words</b>{inv.total_words}
              {tax && <><b style={{ marginTop: '2mm' }}>Tax in words</b>{inv.tax_words}</>}
              {inv.footer?.bank_details && (
                <div className="doc-box" style={{ marginTop: '3mm' }}>
                  <div className="doc-box-label">Payment details</div>
                  <div className="pre">{inv.footer.bank_details}</div>
                </div>
              )}
            </div>
            <div className="doc-totals">
              <span>Sub-total</span><span>{amount(inv.subtotal)}</span>
              {discount && <><span>Discount</span><span>− {amount(inv.discount)}</span></>}
              {Number(inv.freight) > 0 && <><span>Freight / transport</span><span>+ {amount(inv.freight)}</span></>}
              {tax && <><span>Taxable value</span><span>{amount(inv.taxable_value)}</span></>}
              {tax && inv.intra_state && <><span>CGST</span><span>{amount(inv.cgst)}</span><span>SGST</span><span>{amount(inv.sgst)}</span></>}
              {tax && !inv.intra_state && <><span>IGST</span><span>{amount(inv.igst)}</span></>}
              {Number(inv.round_off) !== 0 && <><span>Round off</span><span>{Number(inv.round_off) > 0 ? '+' : '−'} {amount(Math.abs(inv.round_off))}</span></>}
              <span className="grand">Grand total</span><span className="grand">{rupees(inv.total)}</span>
              {credit > 0 && <>
                <span>Less credit note {data.credit_note.number} (not taken)</span><span>− {amount(credit)}</span>
                <span><b>Bill for what was taken</b></span><span><b>{rupees(Number(inv.total) - credit)}</b></span>
              </>}
              {deposit !== 0 && <>
                <span>{deposit > 0 ? 'Can deposit (refundable)' : 'Can deposit given back'}</span><span>{deposit > 0 ? '+' : '−'} {amount(Math.abs(deposit))}</span>
                <span><b>Amount to pay</b></span><span><b>{rupees(Number(inv.total) - credit + deposit)}</b></span>
              </>}
              {prevBalance > 0.005 && <>
                <span>Previous balance</span><span>+ {amount(prevBalance)}</span>
                <span className="grand">Total outstanding</span><span className="grand">{rupees(account.current_due)}</span>
              </>}
            </div>
          </div>
          {showCans && (
            <div className="doc-box inv-cans">
              <b>Returnable cans:</b> {cans.out} full can{cans.out === 1 ? '' : 's'} given{cans.returned ? `, ${cans.returned} empty can${cans.returned === 1 ? '' : 's'} taken back` : ''}.
              {' '}Cans remain our property; the deposit is not part of this bill and is refunded when the cans are returned.
            </div>
          )}

          {inv.footer?.declaration && <div className="inv-declaration">{inv.footer.declaration}</div>}
          {terms.length > 0 && (
            <div className="inv-terms"><b>Terms:</b>
              <ul>{terms.map((t) => <li key={t}>{t}</li>)}</ul>
              <span className="inv-eoe">E. &amp; O.E.</span>
            </div>
          )}

          <footer className="doc-foot inv-foot">
            <div className="doc-sign receiver"><div className="line">Receiver’s signature</div></div>
            <div className="doc-thanks">Thank you for your business!</div>
            <div className="doc-sign"><div className="line">For {inv.seller.name}<br />Authorised signatory</div></div>
          </footer>
        </section>
      ))}
    </div>
  )
}

/** A credit note for a short delivery (the customer took less at the door): the invoice it is against, what was sent,
 *  taken and not taken, and the value given back with the GST that comes off. The invoice's letterhead and copies. */
export function CreditNoteDoc({ data }) {
  const { credit_note: cn, print } = data
  const tax = cn.kind === 'tax'
  const stamps = [print.reprint && 'REPRINT', cn.status === 'cancelled' && 'CANCELLED'].filter(Boolean)
  const items = cn.lines.filter((l) => Number(l.quantity) > 0)
  const lineDiscounts = items.some((l) => Number(l.discount_pct) > 0)
  const roundOff = Number(cn.round_off)
  return (
    <div className={`doc paper-${print.paper_size}`} style={docColor(print)}>
      {print.copies.map((copy) => (
        <section className="doc-page" key={copy}>
          <InvoiceHead seller={cn.seller} print={print} title={cn.title} copy={copy} stamps={stamps} tax={tax} />

          <div className="doc-meta">
            <div className="doc-box">
              <div className="doc-box-label">Credit to</div>
              <b>{cn.buyer.name}</b>
              <div className="pre">{cn.buyer.address}</div>
              <div>Mobile: {cn.buyer.mobile}</div>
              {tax && <div>GSTIN: <b>{cn.buyer.gstin || 'Unregistered'}</b>  ·  {cn.buyer.state_name} ({cn.buyer.state_code})</div>}
            </div>
            <div className="doc-box">
              <div className="doc-kv">
                <span>Credit note no.</span><span>{cn.number}</span>
                <span>Date</span><span>{day(cn.note_date)}</span>
                <span>Against invoice</span><span>{cn.invoice_number} of {day(cn.invoice_date)}</span>
                <span>Order no.</span><span>{cn.order_number}</span>
                {cn.challan_number && <><span>Challan no.</span><span>{cn.challan_number}</span></>}
                <span>Reason</span><span>{cn.reason_label}{cn.note ? ` — ${cn.note}` : ''}</span>
              </div>
            </div>
          </div>

          <table className="doc-table">
            <thead>
              <tr>
                <th className="c">S.No</th><th>Product / flavour</th>{tax && <th>HSN</th>}
                <th className="r">Sent</th><th className="r">Taken</th><th className="r">Not taken</th><th>Unit</th><th className="r">Rate (₹)</th>
                {lineDiscounts && <th className="r">Disc %</th>}{tax && <th className="r">GST %</th>}<th className="r">Amount (₹)</th>
              </tr>
            </thead>
            <tbody>
              {items.map((l, i) => (
                <tr key={l.position}>
                  <td className="c">{i + 1}</td><td>{l.name}</td>{tax && <td>{l.hsn}</td>}
                  <td className="r">{qty(l.sent)}</td><td className="r">{qty(l.taken)}</td><td className="r"><b>{qty(l.quantity)}</b></td>
                  <td>{l.unit}</td><td className="r">{amount(l.rate)}</td>
                  {lineDiscounts && <td className="r">{Number(l.discount_pct) > 0 ? `${qty(l.discount_pct)}%` : '—'}</td>}
                  {tax && <td className="r">{qty(l.gst_rate)}%</td>}<td className="r">{amount(l.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="doc-bottom">
            <div className="doc-words">
              <b>Amount in words</b>{cn.total_words}
              <div style={{ marginTop: '3mm' }}>
                Invoice {cn.invoice_number}: {rupees(cn.invoice_total)}<br />
                Less this credit note: {rupees(cn.total)}<br />
                <b>Bill for what was taken: {rupees(Number(cn.invoice_total) - Number(cn.total))}</b>
              </div>
            </div>
            <div className="doc-totals">
              <span>Goods not taken</span><span>{amount(cn.subtotal)}</span>
              {Number(cn.discount) !== 0 && <><span>Less their share of the discount</span><span>− {amount(cn.discount)}</span></>}
              {Number(cn.freight) !== 0 && <><span>Freight / transport</span><span>{amount(cn.freight)}</span></>}
              {tax && <><span>Taxable value</span><span>{amount(cn.taxable_value)}</span></>}
              {tax && cn.intra_state && <><span>CGST</span><span>{amount(cn.cgst)}</span><span>SGST</span><span>{amount(cn.sgst)}</span></>}
              {tax && !cn.intra_state && <><span>IGST</span><span>{amount(cn.igst)}</span></>}
              {roundOff !== 0 && <><span>Round off</span><span>{roundOff > 0 ? '+' : '−'} {amount(Math.abs(roundOff))}</span></>}
              <span className="grand">Credit total</span><span className="grand">{rupees(cn.total)}</span>
            </div>
          </div>

          <footer className="doc-foot inv-foot">
            <div className="doc-sign receiver"><div className="line">Receiver’s signature</div></div>
            <div className="doc-thanks">The goods not taken came back with our driver.</div>
            <div className="doc-sign"><div className="line">For {cn.seller.name}<br />Authorised signatory</div></div>
          </footer>
        </section>
      ))}
    </div>
  )
}

/** One copy (Customer / Office) of a delivery challan, filling half an A4 sheet: who and where to deliver to (large, for
 *  the driver), the order's numbers and its line on the trip's delivery sheet, the goods with their cans and packs,
 *  one short block for cans, temperature, cash and instructions, and the receiver's signature at the foot. The PDF
 *  (backend apps/logistics/challan_pdf.py) is laid out the same way. */
function ChallanCopy({ d, copy, cut }) {
  const drop = d.drop || {}
  const cans = d.cans || {}
  const toCollect = d.cash_to_collect !== null && d.cash_to_collect !== undefined && Number(d.cash_to_collect) > 0
  const todo = [toCollect && `Collect cash ${rupees(d.cash_to_collect)}`, d.instructions, d.order_remarks].filter(Boolean)
  const stamps = [d.cancelled && 'CANCELLED', d.trip_no > 1 && `TRIP ${d.trip_no}`].filter(Boolean)
  const sellerLine = [(d.seller.address || '').replace(/\s*\n\s*/g, ', '), d.seller.mobile && `Mobile ${d.seller.mobile}`,
    d.seller.gstin && `GSTIN ${d.seller.gstin}`].filter(Boolean).join('  ·  ')
  const where = [drop.landmark && <><b>Landmark:</b> {drop.landmark}</>, drop.area && <><b>Area:</b> {drop.area}</>].filter(Boolean)
  return (
    <section className={`ch${cut ? ' cut' : ''}`}>
      <header className="ch-head">
        <div className="ch-seller">
          {d.print.logo && <img className={d.print.logo_has_name ? 'ch-logo wide' : 'ch-logo'} src={d.print.logo} alt={d.seller.name} />}
          <div>
            {!(d.print.logo && d.print.logo_has_name) && <div className="ch-seller-name">{d.seller.name}</div>}
            <div className="ch-seller-line">{sellerLine}</div>
          </div>
        </div>
        <div className="ch-title">
          <div><b>Delivery challan</b><span className="ch-copy">{copy}</span>{stamps.map((s) => <span key={s} className="ch-stamp">{s}</span>)}</div>
          <div><b className="ch-no">{d.challan_number}</b>  ·  {dayTime(d.date)}</div>
        </div>
      </header>

      <div className={`ch-mid${d.qr ? ' with-qr' : ''}`}>
        <div className="ch-drop">
          <div className="ch-label">Deliver to</div>
          <div className="ch-shop">{drop.shop}{drop.label && drop.label !== 'Main' ? ` — ${drop.label}` : ''}</div>
          <div>{drop.address}</div>
          {where.length > 0 && <div>{where.map((w, i) => <span key={i}>{i > 0 && '   '}{w}</span>)}</div>}
          <div><b>Receiver:</b> {[drop.receiver_name, drop.receiver_mobile].filter(Boolean).join('  ·  ') || '—'}</div>
        </div>
        <div className="ch-refs">
          <span>Order</span><span>{d.order_number}</span>
          <span>Invoice</span><span>{d.invoice_number || '—'}</span>
          {d.po_number && <><span>PO</span><span>{d.po_number}</span></>}
          {d.trip_number && <><span>Trip</span><span>{d.trip_number}  ·  line {d.stop_no || 1}</span></>}
          <span>Driver</span><span>{[d.driver.name, d.driver.mobile].filter(Boolean).join('  ·  ')}</span>
          <span>Vehicle</span><span>{d.vehicle_number || '—'}</span>
        </div>
        {d.qr && <div className="ch-qr"><img src={d.qr} alt="" />Map</div>}
      </div>

      <table className="ch-items">
        <thead><tr><th>#</th><th>Product / flavour</th><th className="r">Qty</th><th className="c">Cans</th><th>Packs inside</th></tr></thead>
        <tbody>
          {d.items.map((it, i) => (
            <tr key={i}><td>{i + 1}</td><td className="name">{it.name}</td><td className="r">{it.quantity} {it.unit}</td>
              <td className="c">{it.cans || '—'}</td><td>{it.packs || '—'}</td></tr>
          ))}
        </tbody>
      </table>

      <div className="ch-notes">
        {(cans.out > 0 || cans.returned > 0) && (
          <div><b>Cans:</b> {cans.out} full out  ·  collect {cans.returned} empty  ·  empties collected: ______</div>
        )}
        <div><b>Temperature at loading:</b> {d.temperature !== null && d.temperature !== undefined ? `${qty(d.temperature)} °C` : '______ °C'}</div>
        {todo.length > 0 && <div><b>{todo.join('  ·  ')}</b></div>}
      </div>

      <footer className="ch-foot">
        <b>Received the above goods in good condition.</b>
        <div className="ch-sign"><span>Receiver’s name</span><span>Signature &amp; stamp</span><span>Date &amp; time</span><span>Driver’s signature</span></div>
      </footer>
    </section>
  )
}

/** The delivery challans of one or more orders (a trip's "All challans"). Each copy is half an A4 sheet: on A4 paper
 *  one order's Customer copy on top and its Office copy below, with a line to cut along; on A5 paper each copy is one
 *  A5 sheet turned sideways (the same size). A trip of 20 orders = 20 sheets. */
function Challans({ list }) {
  const a4 = list[0]?.print.paper_size !== 'A5'
  const sheets = []
  list.forEach((d) => {
    const copies = d.print.copies
    if (a4) {
      for (let i = 0; i < copies.length; i += 2) sheets.push({ key: `${d.challan_number}-${i}`, d, copies: copies.slice(i, i + 2) })
    } else {
      copies.forEach((c) => sheets.push({ key: `${d.challan_number}-${c}`, d, copies: [c] }))
    }
  })
  return (
    <div className={`doc challan paper-${a4 ? 'A4' : 'A5'}`} style={docColor(list[0]?.print)}>
      {sheets.map((s) => (
        <div className="ch-sheet" key={s.key}>
          {s.copies.map((c, i) => <ChallanCopy key={c} d={s.d} copy={c} cut={i === 1} />)}
        </div>
      ))}
    </div>
  )
}

export function ChallanDoc({ data }) {
  return <Challans list={[data]} />
}

export function ChallansDoc({ data }) {
  return <Challans list={data} />
}

const sheetMoney = (v) => {
  if (v === null || v === undefined || v === '') return ''
  const n = Number(v)
  if (!n) return '–'
  return n.toLocaleString('en-IN', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })
}

/** The driver's delivery sheet: one line per order, the litres of each flavour in its own column, AMT (bill + can
 *  deposit), P. BAL (the customer's other dues), TOTAL to collect, then PAID / N. BAL and the narrow CD / CE (cans) for
 *  the driver to fill in — like the client's paper sheet. The lines come in the order the orders were ticked, one plain
 *  list (17 Dec 2026, client's wish). A line names only the customer, in a column as wide as the longest name: no area,
 *  invoice or challan number (24 Dec 2026, client's wish). Spare numbered lines for notes. */
export function DeliverySheetDoc({ data }) {
  const d = data
  const cols = d.columns
  const fillIn = <><td /><td /><td /><td /></>      // PAID, N. BAL, CD, CE: the driver writes them in
  const spare = Math.max(3, 18 - d.rows.length)
  const flavours = cols.length + (d.has_other ? 1 : 0)       // many flavours: the sheet tightens to stay on the page
  const fit = flavours > 6 ? ' tightest' : flavours > 5 ? ' tight' : ''
  return (
    <div className="doc paper-A4 sheet" style={docColor(data.print)}>
      <section className="doc-page">
        <SellerHead seller={d.seller} logo={d.print.logo} logoHasName={d.print.logo_has_name} title="Delivery Sheet" copy={d.number} />
        <div className="doc-kv sheet-meta">
          <span>Date</span><span>{day(d.date)}</span>
          <span>Driver</span><span>{d.driver.name}{d.driver.mobile ? `  ·  ${d.driver.mobile}` : ''}</span>
          <span>Vehicle</span><span>{d.vehicle_number || '—'}</span>
          <span>Temperature</span><span>{d.temperature !== null && d.temperature !== undefined ? `${qty(d.temperature)} °C` : '______ °C'}</span>
          {d.instructions && <><span>Instructions</span><span>{d.instructions}</span></>}
        </div>
        <table className={`doc-table sheet-table${fit}`}>
          <thead>
            <tr>
              <th className="c">Sr</th><th className="name">Name</th>
              {cols.map((c) => <th key={c.product} className="c flavour" title={c.name}>{c.label}{c.unit && <small> {c.unit}</small>}</th>)}
              {d.has_other && <th>Other</th>}
              <th className="r">Amt</th><th className="r">P. Bal</th><th className="r">Total</th>
              <th><div className="fill">Paid</div></th><th><div className="fill">N. Bal</div></th>
              <th className="c cans">CD</th><th className="c cans">CE</th>
            </tr>
          </thead>
          <tbody>
            {d.rows.map((r) => (
              <tr key={`${r.sr}-${r.order_number}`}>
                <td className="c">{r.sr}</td>
                <td className={r.customer.length > 26 ? 'long' : 'nowrap'}><b>{r.customer}</b></td>
                {cols.map((c) => <td key={c.product} className="c">{r.qty[c.product] || ''}</td>)}
                {d.has_other && <td className="small">{r.other}</td>}
                <td className="r">{sheetMoney(r.amount)}{Number(r.paid_before) > 0 && <span className="sub">paid {sheetMoney(r.paid_before)}</span>}</td>
                <td className="r">{sheetMoney(r.previous_balance)}</td>
                <td className="r"><b>{sheetMoney(r.total)}</b></td>
                {fillIn}
              </tr>
            ))}
            {Array.from({ length: spare }, (_, i) => (
              <tr key={`spare-${i}`} className="spare">
                <td className="c">{d.rows.length + i + 1}</td><td />
                {cols.map((c) => <td key={c.product} />)}{d.has_other && <td />}
                <td /><td /><td />{fillIn}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="sheet-total">
              <td /><td><b>Total</b>  ·  {d.rows.length} order{d.rows.length === 1 ? '' : 's'}</td>
              {cols.map((c) => <td key={c.product} className="c"><b>{d.totals.qty[c.product] || ''}</b></td>)}
              {d.has_other && <td />}
              <td /><td /><td />{fillIn}
            </tr>
            {d.extra && <>
              {/* van stock (17 Dec 2026): mix with no buyer yet, and the load for whoever loads the van */}
              <tr className="sheet-extra">
                <td /><td>Extra on van (no buyer yet){d.extra.cans ? `  ·  ${d.extra.cans} can${d.extra.cans === 1 ? '' : 's'}` : ''}</td>
                {cols.map((c) => <td key={c.product} className="c">{d.extra.qty[c.product] || ''}</td>)}
                {d.has_other && <td className="small">{d.extra.other}</td>}
                <td /><td /><td />{fillIn}
              </tr>
              <tr className="sheet-total">
                <td /><td><b>Load</b>  ·  orders + extra{d.load.cans ? `  ·  ${d.load.cans} full can${d.load.cans === 1 ? '' : 's'}` : ''}</td>
                {cols.map((c) => <td key={c.product} className="c"><b>{d.load.qty[c.product] || ''}</b></td>)}
                {d.has_other && <td />}
                <td /><td /><td />{fillIn}
              </tr>
            </>}
          </tfoot>
        </table>
        <footer className="doc-foot sheet-foot">
          <div>
            <div className="sheet-cash">Cash ₹ ____________   UPI ₹ ____________   Total collected ₹ ____________</div>
            <div className="sheet-cash">Signed challans back ______ / {d.rows.length}</div>
            {d.extra && <div className="sheet-cash">Extra given from the van (customer · litres) ________________________________</div>}
          </div>
          <div className="row" style={{ gap: '8mm' }}>
            <div className="doc-sign"><div className="line">Driver</div></div>
            <div className="doc-sign"><div className="line">Checked by</div></div>
          </div>
        </footer>
      </section>
    </div>
  )
}
