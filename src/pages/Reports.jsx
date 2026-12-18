// pages/Reports.jsx — every report on screen, with Excel and PDF export. Daily sales is for one day; the others
// take a period (This month, Last month, This quarter, This year, or your own dates); cans and dues are "as on today".
import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../app/auth'
import Icon from '../app/icons'
import { Button, Card, DataTable, ErrorNote, Input, PageHead, PeriodBar, Select, StatCard, useLoad, useToast } from '../app/ui'
import { download, get, qs } from '../lib/api'
import { amount, day, isoToday, periodPresets, qty, rupees } from '../lib/format'

const INFO = {
  'daily-sales': { title: 'Daily sales', text: 'Invoices of one day and the day total', icon: 'invoice' },
  'sales-by-customer': { title: 'Sales by customer', text: 'Invoices and amount per customer', icon: 'customers' },
  'sales-by-product': { title: 'Sales by product', text: 'Quantity and amount per flavour', icon: 'products' },
  'delivery-status': { title: 'Delivery status', text: 'Delivered, pending and failed trips', icon: 'truck' },
  payments: { title: 'Payments received', text: 'Cash and UPI, and who received it', icon: 'wallet' },
  cans: { title: 'Cans with customers', text: 'Cans and deposit each customer holds', icon: 'can' },
  'pending-payments': { title: 'Pending payments', text: 'Every order with money still to come, oldest first', icon: 'wallet' },
  dues: { title: 'Customer dues', text: 'Who still owes money', icon: 'rupee' },
  'previous-balance': { title: 'Customer previous balance', text: 'What each customer owed before the period, bills, payments and balance now', icon: 'customers' },
  'cancelled-invoices': { title: 'Cancelled invoices', text: 'Owner check: what was cancelled and why', icon: 'ban' },
  'credit-notes': { title: 'Credit notes (short deliveries)', text: 'Who took less at the door, what, why, and the value given back', icon: 'receipt' },
  'van-stock': { title: 'Van stock & trip counts', text: 'Extra on the van, extra given, what came back and any difference', icon: 'truck' },
  'invoice-register': { title: 'Invoice register', text: 'Every invoice of a period, live and cancelled', icon: 'invoice' },
  'challan-register': { title: 'Delivery challan register', text: 'Every delivery challan, its temperature and signed copy', icon: 'truck' },
  'pending-orders': { title: 'Pending orders', text: 'Not yet delivered or collected, oldest first', icon: 'clock' },
  'price-lists': { title: 'Customer price lists', text: 'Special rates next to the usual rate', icon: 'rupee' },
  'expense-register': { title: 'Expense register', text: 'Every expense of a period, where the money came from and what it went on', icon: 'receipt' },
}
const NUMERIC = ['money', 'qty', 'number']
// reports whose rows open the customer's page (the rows carry the customer's `id`), and what that is for
const OPENS_CUSTOMER = { dues: 'tap a customer to take their payment', 'previous-balance': 'tap a customer for their statement' }

function cell(value, type) {
  if (value === null || value === undefined || value === '') return '—'
  if (type === 'money') return amount(value)
  if (type === 'qty') return qty(value)
  if (type === 'date') return day(value)
  return String(value)
}

/** A line under the Total row (e.g. the day's expenses on Daily sales): the label across the columns before the one
 *  its value sits in, the value in that column, blank cells after it. A line of words (`text`, e.g. Daily sales' Cash /
 *  UPI split) runs across all the figure columns instead. */
function FooterRow({ row, columns }) {
  if (row.text !== undefined) {
    const from = Math.max(1, columns.findIndex((c) => NUMERIC.includes(c.type)))
    return (
      <tr>
        <td colSpan={from}>{row.label}</td>
        <td colSpan={Math.max(1, columns.length - from)} className="num">{row.text}</td>
      </tr>
    )
  }
  const at = Math.max(1, columns.findIndex((c) => c.key === row.key))
  return (
    <tr>
      <td colSpan={at}>{row.label}</td>
      {columns.slice(at).map((c) => (
        <td key={c.key} className={NUMERIC.includes(c.type) ? 'num' : ''}>{c.key === row.key ? cell(row.value, row.type) : ''}</td>
      ))}
    </tr>
  )
}

export default function Reports() {
  const toast = useToast()
  const { can, company } = useAuth()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const presets = periodPresets(company?.fy_start_month)
  const list = useLoad(() => get('/reports/'), [])
  const name = params.get('r') || list.data?.[0]?.name || ''      // the first report this login may open
  const period = list.data?.find((r) => r.name === name)?.period || (name === 'daily-sales' ? 'day' : ['cans', 'dues', 'pending-payments', 'pending-orders', 'price-lists'].includes(name) ? 'none' : 'range')
  const byDriver = name === 'delivery-status' || name === 'challan-register' || name === 'van-stock'
  const [filters, setFilters] = useState({ date: isoToday(), date_from: presets[1].from, date_to: presets[1].to, driver: '', receiver: '' })
  const [drivers, setDrivers] = useState([])
  const [receivers, setReceivers] = useState([])
  const [busy, setBusy] = useState(null)

  useEffect(() => {
    if (byDriver && !drivers.length) get('/drivers/').then(setDrivers).catch(() => {})
    if (name === 'payments' && !receivers.length) get('/payments/receivers/').then(setReceivers).catch(() => {})
  }, [name, byDriver, drivers.length, receivers.length])

  const query = period === 'day' ? { date: filters.date }
    : period === 'none' ? {}
      : { date_from: filters.date_from, date_to: filters.date_to,
        driver: byDriver ? filters.driver : '', receiver: name === 'payments' ? filters.receiver : '' }
  const report = useLoad(() => (name ? get(`/reports/${name}/${qs(query)}`) : Promise.resolve(null)), [name, query])

  const exportAs = async (kind) => {
    setBusy(kind)
    try { await download(`/reports/${name}/${qs({ ...query, export: kind })}`, `${name}-${query.date || query.date_from || isoToday()}.${kind}`) }
    catch (e) { toast(e.message, 'error') } finally { setBusy(null) }
  }
  const r = report.data
  const tapHint = can('masters.view_customer') ? OPENS_CUSTOMER[name] : ''

  return (
    <div>
      <PageHead title="Reports" sub="On screen, or export to Excel and PDF" />
      <div className="choice-grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))', marginBottom: 16 }}>
        {(list.data || []).map((item) => (
          <button type="button" key={item.name} className="choice" aria-pressed={item.name === name} onClick={() => setParams({ r: item.name })}>
            <b><Icon name={INFO[item.name]?.icon || 'reports'} size={15} style={{ verticalAlign: '-3px', marginRight: 6 }} />{INFO[item.name]?.title || item.name}</b>
            <span>{INFO[item.name]?.text}</span>
          </button>
        ))}
      </div>

      <Card pad={false}>
        <div className="card-bar">
          {period === 'day' && (
            <>
              <Input label="Day" type="date" value={filters.date} max={isoToday()} fieldClass="narrow"
                onChange={(e) => setFilters((f) => ({ ...f, date: e.target.value || isoToday() }))} />
              <div className="row wrap" style={{ gap: 6, flex: '1 1 200px' }}>
                {[['Today', isoToday(0)], ['Yesterday', isoToday(-1)]].map(([label, d]) => (
                  <button type="button" key={label} className="chip" aria-pressed={filters.date === d} onClick={() => setFilters((f) => ({ ...f, date: d }))}>{label}</button>
                ))}
              </div>
            </>
          )}
          {period === 'range' && (
            <PeriodBar from={filters.date_from} to={filters.date_to} presets={presets}
              onChange={(from, to) => setFilters((f) => ({ ...f, date_from: from, date_to: to }))} />
          )}
          {period === 'none' && <span className="muted" style={{ flex: 1, fontSize: 13, alignSelf: 'center' }}>As on today</span>}
          {byDriver && (
            <Select label="Driver" value={filters.driver} fieldClass="narrow" placeholder="All drivers"
              onChange={(e) => setFilters((f) => ({ ...f, driver: e.target.value }))} options={drivers.map((d) => ({ value: String(d.id), label: d.name }))} />
          )}
          {name === 'payments' && (
            <Select label="Received by" value={filters.receiver} fieldClass="narrow" placeholder="Everyone"
              onChange={(e) => setFilters((f) => ({ ...f, receiver: e.target.value }))} options={receivers} />
          )}
          <div className="row" style={{ marginLeft: 'auto' }}>
            {can('reports.export_report') && <>
              <Button icon="download" busy={busy === 'xlsx'} onClick={() => exportAs('xlsx')}>Excel</Button>
              <Button icon="download" busy={busy === 'pdf'} onClick={() => exportAs('pdf')}>PDF</Button>
            </>}
          </div>
        </div>
        {r && (
          <div className="grid" style={{ padding: '16px 18px 0' }}>
            {r.summary.map((s) => <StatCard key={s.label} label={s.label} value={s.type === 'money' ? rupees(s.value) : s.value} />)}
          </div>
        )}
        <div style={{ padding: '16px 18px 4px' }}>
          <h2 className="card-title">{r ? r.title : INFO[name]?.title}</h2>
          {r?.subtitle && <p className="card-sub">{r.subtitle}{tapHint ? ` · ${tapHint}` : ''}</p>}
        </div>
        {report.error && <div style={{ padding: 16 }}><ErrorNote error={report.error} onRetry={report.reload} /></div>}
        <DataTable loading={report.loading} rows={r?.rows} empty="Nothing to show for this period."
          onRow={tapHint ? (row) => navigate(`/customers/${row.id}`) : undefined}
          columns={(r?.columns || []).map((c) => ({ key: c.key, label: c.label, num: NUMERIC.includes(c.type), render: (row) => cell(row[c.key], c.type) }))}
          footer={r && Object.keys(r.totals || {}).length > 0 && (<>
            <tr>{r.columns.map((c, i) => (
              <td key={c.key} className={NUMERIC.includes(c.type) ? 'num' : ''}>{i === 0 ? 'Total' : c.key in r.totals ? cell(r.totals[c.key], c.type) : ''}</td>
            ))}</tr>
            {(r.footer_rows || []).map((f) => <FooterRow key={f.label} row={f} columns={r.columns} />)}
          </>)} />
      </Card>
    </div>
  )
}
