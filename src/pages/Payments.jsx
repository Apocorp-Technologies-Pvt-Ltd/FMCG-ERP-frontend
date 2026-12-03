// pages/Payments.jsx — money received (cash and UPI / GPay) and who has it. Customers sometimes pay into an
// employee's GPay; the owner sees how much each person holds and marks it handed over when it reaches them.
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../app/auth'
import { Button, Card, DataTable, Empty, ErrorNote, PageHead, PeriodBar, Select, StatCard, useLoad, useToast } from '../app/ui'
import { get, post, qs } from '../lib/api'
import { dayTime, num, periodPresets, rupees } from '../lib/format'

function WithStaff() {
  const toast = useToast()
  const list = useLoad(() => get('/payments/with-staff/'), [])
  const [busy, setBusy] = useState(null)
  const handOver = async (row) => {
    setBusy(row.receiver)
    try {
      const res = await post('/payments/hand-over/', { receiver: row.receiver })
      toast(`${rupees(res.amount)} from ${row.name} marked as handed over to you.`)
      list.reload()
    } catch (e) { toast(e.message, 'error') } finally { setBusy(null) }
  }
  const total = (list.data || []).reduce((s, r) => s + num(r.amount), 0)
  return (
    <Card title="Money with staff" sub={list.data?.length ? `${rupees(total)} not yet handed to you` : 'everything received is with you'} pad={false}>
      {list.error && <div className="card-body"><ErrorNote error={list.error} /></div>}
      {!list.loading && !list.data?.length ? <Empty title="Nothing pending" icon="wallet">Money received by counter staff and drivers shows here until they hand it over.</Empty> : (
        <DataTable loading={list.loading} rows={list.data} columns={[
          { key: 'name', label: 'Person', render: (r) => <span className="strong">{r.name}</span> },
          { key: 'count', label: 'Payments', num: true },
          { key: 'cash', label: 'Cash', num: true, render: (r) => rupees(r.cash) },
          { key: 'upi', label: 'UPI / GPay', num: true, render: (r) => rupees(r.upi) },
          { key: 'amount', label: 'Total held', num: true, render: (r) => <b>{rupees(r.amount)}</b> },
          { key: 'go', label: '', render: (r) => <Button size="sm" kind="success" icon="check" busy={busy === r.receiver} onClick={() => handOver(r)}>Received from them</Button> },
        ]} />
      )}
    </Card>
  )
}

export default function Payments() {
  const navigate = useNavigate()
  const { company, can } = useAuth()
  const seeList = can('ledger.view_payment')
  const presets = periodPresets(company?.fy_start_month)
  const [range, setRange] = useState({ from: presets[1].from, to: presets[1].to })
  const [receiver, setReceiver] = useState('')
  const receivers = useLoad(() => get('/payments/receivers/'), [])
  const list = useLoad(() => (seeList ? get(`/payments/${qs({ date_from: range.from, date_to: range.to, receiver, page_size: 200 })}`)
    : Promise.resolve(null)), [range, receiver, seeList])
  const rows = list.data?.results || []
  const live = rows.filter((p) => !p.voided)
  const sum = (filter) => live.filter(filter).reduce((s, p) => s + num(p.amount), 0)

  return (
    <div>
      <PageHead title="Payments" sub="Cash and UPI / GPay received, and who received it"
        actions={<span className="banner-sub" style={{ margin: 0 }}>Record a payment from its order page</span>} />
      {can('ledger.hand_over_payment') && <div style={{ marginBottom: 16 }}><WithStaff /></div>}
      {seeList && <>
      <div className="grid" style={{ marginBottom: 16 }}>
        <StatCard label="Received" value={rupees(sum(() => true), { decimals: false })} tone="good" sub={`${live.length} payment${live.length === 1 ? '' : 's'}`} />
        <StatCard label="Cash" value={rupees(sum((p) => p.mode === 'cash'), { decimals: false })} />
        <StatCard label="UPI / GPay" value={rupees(sum((p) => p.mode === 'upi'), { decimals: false })} />
        <StatCard label="Not yet with owner" value={rupees(sum((p) => !p.handed_over), { decimals: false })} tone={sum((p) => !p.handed_over) ? 'warn' : ''} />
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
            { key: 'handed_over', label: 'With owner', render: (p) => (p.voided ? <span className="badge s-cancelled">Cancelled</span> : p.handed_over ? <span className="badge s-paid">Yes</span> : <span className="badge s-pending">Not yet</span>) },
            { key: 'amount', label: 'Amount', num: true, render: (p) => <b>{rupees(p.amount)}</b> },
          ]}
          card={(p) => ({ title: p.customer_name, right: <b className="mono">{rupees(p.amount)}</b>, lines: [dayTime(p.received_at), p.mode_label, p.receiver_name, !p.handed_over && !p.voided ? 'not yet with owner' : ''] })} />
      </Card>
      </>}
    </div>
  )
}
