// pages/Payments.jsx — money received (cash and UPI / GPay) and who received it. Customers sometimes pay into an
// employee's GPay, and drivers collect on delivery; who holds that money now is on its own page (StaffMoney.jsx).
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../app/auth'
import { Card, DataTable, ErrorNote, PageHead, PeriodBar, Select, StatCard, useLoad } from '../app/ui'
import { get, qs } from '../lib/api'
import { dayTime, num, periodPresets, rupees } from '../lib/format'

function settledBadge(p) {
  if (p.voided) return <span className="badge s-cancelled">Cancelled</span>
  if (p.handed_over) return <span className="badge s-paid">Yes</span>
  if (num(p.settled) > 0) return <span className="badge s-pending">Part · {rupees(p.settled, { decimals: false })}</span>
  return <span className="badge s-pending">Not yet</span>
}

export default function Payments() {
  const navigate = useNavigate()
  const { company, can } = useAuth()
  const presets = periodPresets(company?.fy_start_month)
  const [range, setRange] = useState({ from: presets[1].from, to: presets[1].to })
  const [receiver, setReceiver] = useState('')
  const receivers = useLoad(() => get('/payments/receivers/'), [])
  const list = useLoad(() => get(`/payments/${qs({ date_from: range.from, date_to: range.to, receiver, page_size: 200 })}`), [range, receiver])
  const rows = list.data?.results || []
  const live = rows.filter((p) => !p.voided)
  const sum = (filter, value = (p) => num(p.amount)) => live.filter(filter).reduce((s, p) => s + value(p), 0)
  const withStaff = sum(() => true, (p) => num(p.amount) - num(p.settled))

  return (
    <div>
      <PageHead title="Payments" sub="Cash and UPI / GPay received, and who received it"
        actions={<span className="banner-sub" style={{ margin: 0 }}>Take a payment on the customer&rsquo;s page (their dues) or the order&rsquo;s page</span>} />
      <div className="grid" style={{ marginBottom: 16 }}>
        <StatCard label="Received" value={rupees(sum(() => true), { decimals: false })} tone="good" sub={`${live.length} payment${live.length === 1 ? '' : 's'}`} />
        <StatCard label="Cash" value={rupees(sum((p) => p.mode === 'cash'), { decimals: false })} />
        <StatCard label="UPI / GPay" value={rupees(sum((p) => p.mode === 'upi'), { decimals: false })} />
        <StatCard label="Not handed over yet" value={rupees(withStaff, { decimals: false })} tone={withStaff ? 'warn' : ''} sub="still with the person who received it"
          onClick={can('ledger.hand_over_payment') ? () => navigate('/staff-money') : undefined} />
      </div>
      <Card pad={false}>
        <div className="card-bar">
          <PeriodBar from={range.from} to={range.to} presets={presets} onChange={(from, to) => setRange({ from, to })} />
          <Select label="Received by" value={receiver} fieldClass="narrow" placeholder="Everyone" options={receivers.data || []}
            onChange={(e) => setReceiver(e.target.value)} />
        </div>
        {list.error && <div style={{ padding: 16 }}><ErrorNote error={list.error} onRetry={list.reload} /></div>}
        <DataTable loading={list.loading} rows={rows} empty="No payments in this period." rowClass={(p) => (p.voided ? 'is-off' : 'clickable')}
          onRow={(p) => p.order && navigate(`/orders/${p.order}`)}
          columns={[
            { key: 'received_at', label: 'Received on', render: (p) => <span className="nowrap">{dayTime(p.received_at)}</span> },
            { key: 'customer_name', label: 'Customer', render: (p) => <><span className="strong">{p.customer_name}</span>{p.order_number && <span className="sub">{p.order_number}</span>}</> },
            { key: 'mode_label', label: 'Paid by' },
            { key: 'receiver_name', label: 'Received by' },
            { key: 'reference', label: 'Reference', className: 'hide-md', render: (p) => p.reference || (p.voided ? `Cancelled: ${p.void_reason}` : '—') },
            { key: 'handed_over', label: 'Settled', render: settledBadge },
            { key: 'amount', label: 'Amount', num: true, render: (p) => <b>{rupees(p.amount)}</b> },
          ]}
          card={(p) => ({ title: p.customer_name, right: <b className="mono">{rupees(p.amount)}</b>, lines: [dayTime(p.received_at), p.mode_label, p.receiver_name,
            !p.handed_over && !p.voided ? (num(p.settled) ? `${rupees(num(p.amount) - num(p.settled))} still with staff` : 'not yet with owner') : ''] })} />
      </Card>
    </div>
  )
}
