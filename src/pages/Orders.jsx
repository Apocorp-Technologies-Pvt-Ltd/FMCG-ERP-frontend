// pages/Orders.jsx — every order, filtered by date, status and search (spec 7.1 screen 6), Finance register style.
import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../app/auth'
import { BannerButton, Card, DataTable, ErrorNote, OrderBadge, PageHead, Pager, PeriodBar, SearchInput, Tabs, useDebounced, useLoad } from '../app/ui'
import { get, qs } from '../lib/api'
import { dayShort, num, periodPresets, rupees, STATUS } from '../lib/format'

const STATUS_TABS = [
  { value: '', label: 'All orders' },
  { value: 'confirmed,invoiced', label: 'Not dispatched' },
  { value: 'awaiting_approval', label: 'Waiting for approval' },
  { value: 'out_for_delivery', label: 'Out for delivery' },
  { value: 'not_delivered', label: 'Not delivered' },
  { value: 'delivered', label: 'Delivered' },
  { value: 'cancelled', label: 'Cancelled' },
]

export default function Orders() {
  const navigate = useNavigate()
  const { company, can } = useAuth()
  const [params, setParams] = useSearchParams()
  const [search, setSearch] = useState(params.get('search') || '')
  const status = params.get('status') || ''
  const dateFrom = params.get('from') || ''
  const dateTo = params.get('to') || ''
  const page = Number(params.get('page') || 1)
  const q = useDebounced(search.trim(), 350)

  const update = (changes) => {
    const next = new URLSearchParams(params)
    Object.entries(changes).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)))
    if (!('page' in changes)) next.delete('page')
    setParams(next, { replace: true })
  }

  const { data, error, loading, reload } = useLoad(
    () => get(`/orders/${qs({ search: q, status, date_from: dateFrom, date_to: dateTo, page })}`),
    [q, status, dateFrom, dateTo, page],
  )

  return (
    <div>
      <PageHead title="Orders" count={data?.count} sub="Every order with its status, bill and what is still due"
        actions={can('sales.add_salesorder') && <BannerButton icon="plus" onClick={() => navigate('/orders/new')}>New order</BannerButton>} />

      <Card pad={false}>
        <Tabs value={status} onChange={(v) => update({ status: v })} tabs={STATUS_TABS} />
        <div className="card-bar">
          <div style={{ flex: '1 1 240px' }}>
            <SearchInput value={search} onChange={setSearch} placeholder="Order no., customer, mobile or invoice no." aria-label="Search orders" />
          </div>
          <PeriodBar from={dateFrom} to={dateTo} presets={periodPresets(company?.fy_start_month)}
            onChange={(f, t) => update({ from: f, to: t })} />
          {(dateFrom || dateTo) && <button type="button" className="link" onClick={() => update({ from: '', to: '' })}>All dates</button>}
        </div>
        {error && <div style={{ padding: 16 }}><ErrorNote error={error} onRetry={reload} /></div>}
        <DataTable loading={loading} rows={data?.results} onRow={(o) => navigate(`/orders/${o.id}`)}
          empty="No orders match these filters."
          columns={[
            { key: 'order_date', label: 'Date', render: (o) => <span className="nowrap">{dayShort(o.order_date)}</span> },
            { key: 'number', label: 'Order no.', render: (o) => <span className="code">{o.number}</span> },
            { key: 'customer_name', label: 'Customer', render: (o) => <><span className="strong">{o.customer_name}</span><span className="sub">{o.customer_mobile}</span></> },
            { key: 'items', label: 'Items', className: 'hide-md', render: (o) => <span className="sub" style={{ fontSize: 12.5 }}>{o.items}{o.cans_out ? ` · ${o.cans_out} cans` : ''}</span> },
            { key: 'status', label: 'Status', render: (o) => <OrderBadge order={o} label={STATUS[o.status]} /> },
            { key: 'invoice_number', label: 'Invoice', className: 'hide-md', render: (o) => o.invoice_number || '—' },
            { key: 'total', label: 'Bill', num: true, render: (o) => rupees(o.total) },
            { key: 'due', label: 'Due', num: true, render: (o) => (o.status === 'cancelled' ? '—' : num(o.due) > 0 ? <span style={{ color: '#c2410c', fontWeight: 600 }}>{rupees(o.due)}</span> : <span className="badge s-paid">Paid</span>) },
          ]}
          card={(o) => ({
            title: o.customer_name,
            right: <b className="mono">{rupees(o.total)}</b>,
            lines: [o.number, dayShort(o.order_date), <OrderBadge key="s" order={o} />, num(o.due) > 0 && o.status !== 'cancelled' ? `due ${rupees(o.due)}` : ''],
          })} />
        <Pager page={page} count={data?.count} onPage={(p) => update({ page: String(p) })} />
      </Card>
    </div>
  )
}
