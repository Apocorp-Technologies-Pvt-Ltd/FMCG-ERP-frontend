// pages/Home.jsx — today at a glance, in the Finance dashboard style: banner, stat cards, today's orders, work waiting.
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../app/auth'
import { BannerButton, Card, Empty, ErrorNote, OrderBadge, PageHead, StatCard, useLoad } from '../app/ui'
import { get, qs } from '../lib/api'
import { day, isoToday, num, rupees } from '../lib/format'

function greeting() {
  const h = new Date().getHours()
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'
}

export default function Home() {
  const navigate = useNavigate()
  const { user, isOwner, can, has } = useAuth()
  const today = isoToday()
  const home = useLoad(() => get('/home/'), [])
  const orders = useLoad(() => (can('sales.view_salesorder') ? get(`/orders/${qs({ date_from: today, date_to: today, page_size: 10 })}`)
    : Promise.resolve(null)), [today, can])
  const delivery = can('logistics.view_dispatch') && has('dispatch')        // the Dispatch desk (in the plan)
  const money = can('reports.view_money_figures')
  const seeOrders = can('sales.view_salesorder')
  const board = useLoad(() => (delivery ? get('/dispatch/board/') : Promise.resolve(null)), [delivery])
  const k = home.data?.kpis
  const waiting = board.data ? [...board.data.to_dispatch, ...board.data.to_collect, ...board.data.out_for_delivery] : []
  const rs = (v) => rupees(v, { decimals: false })

  return (
    <div>
      <PageHead title={`${greeting()}, ${(user?.name || '').split(' ')[0]}`} sub={`Today · ${day(today)}`}
        actions={<>
          {delivery && <BannerButton ghost icon="truck" onClick={() => navigate('/dispatch')}>Dispatch</BannerButton>}
          {/* a new order that starts as our delivery / the customer's pickup (the Delivery box on the order page) */}
          {can('sales.add_salesorder') && <>
            <BannerButton ghost icon="pin" onClick={() => navigate('/orders/new?type=delivery')}>Our delivery</BannerButton>
            <BannerButton ghost icon="box" onClick={() => navigate('/orders/new?type=pickup')}>Customer pickup</BannerButton>
            <BannerButton icon="plus" onClick={() => navigate('/orders/new')}>New order</BannerButton>
          </>}
        </>} />

      {home.error && <div style={{ marginBottom: 16 }}><ErrorNote error={home.error} onRetry={home.reload} /></div>}
      <div className="grid">
        {!k ? [...Array(11)].map((_, i) => <div key={i} className="skel" style={{ height: 96 }} />) : <>
          {money && <StatCard label="Sales today" value={rs(k.sales_today)} sub={`${k.invoices_today} invoice${k.invoices_today === 1 ? '' : 's'}`} onClick={can('reports.view_daily_sales') ? () => navigate('/reports?r=daily-sales') : undefined} />}
          <StatCard label="Orders today" value={k.orders_today} sub="not cancelled" onClick={seeOrders ? () => navigate('/orders') : undefined} />
          <StatCard label="To dispatch" value={k.to_dispatch} tone={k.to_dispatch ? 'warn' : ''} sub={k.to_collect ? `+ ${k.to_collect} pickup` : 'due today or before'} onClick={delivery ? () => navigate('/dispatch') : undefined} />
          <StatCard label="Out for delivery" value={k.out_for_delivery} sub="with drivers now" onClick={delivery ? () => navigate('/dispatch') : undefined} />
          <StatCard label="Not delivered" value={k.not_delivered} tone={k.not_delivered ? 'bad' : ''} sub="plan the next trip" onClick={delivery ? () => navigate('/dispatch') : undefined} />
          {money && <StatCard label="Money received today" value={rs(k.received_today)} tone="good" sub="cash and UPI" onClick={can('ledger.view_payment') ? () => navigate('/payments') : undefined} />}
          {k.customer_dues !== undefined && <StatCard label="Customer dues" value={rs(k.customer_dues)} tone={Number(k.customer_dues) > 0 ? 'warn' : ''}
            sub={k.customers_owing ? `${k.customers_owing} customer${k.customers_owing === 1 ? '' : 's'} still to pay` : 'nobody owes money'}
            onClick={can('reports.view_dues') ? () => navigate('/reports?r=dues') : undefined} />}
          {k.awaiting_approval !== undefined && <StatCard label="Waiting for approval" value={k.awaiting_approval} tone={k.awaiting_approval ? 'bad' : ''}
            sub="orders over the credit limit" onClick={seeOrders ? () => navigate('/orders?status=awaiting_approval') : undefined} />}
          {k.with_staff !== undefined && <StatCard label="Money with staff" value={rs(k.with_staff)} tone={Number(k.with_staff) > 0 ? 'warn' : ''} sub={num(k.owed_to_staff) > 0 ? `${isOwner ? 'you owe' : 'owed to'} staff ${rs(k.owed_to_staff)}` : isOwner ? 'not yet handed to you' : 'not yet with the owner'}
            onClick={() => navigate('/staff-money')} />}
          {k.expenses_month !== undefined && <StatCard label="Expenses this month" value={rs(k.expenses_month)} sub="diesel, vendors and the rest"
            onClick={() => navigate('/expenses')} />}
          <StatCard label="Cans with customers" value={k.cans_out} sub="returnable cans out" onClick={can('reports.view_cans_report') ? () => navigate('/reports?r=cans') : undefined} />
        </>}
      </div>

      <div className="grid-2" style={{ marginTop: 20 }}>
        {seeOrders && <Card title="Today's orders" pad={false} actions={<button type="button" className="btn btn-ghost btn-sm" onClick={() => navigate('/orders')}>All orders</button>}>
          {orders.loading && !orders.data ? <div className="card-body"><div className="skel" style={{ height: 150 }} /></div>
            : !orders.data?.results.length ? <Empty title="No orders yet today" icon="orders">{can('sales.add_salesorder') ? 'Tap “New order” to take the first one.' : 'Orders taken today show here.'}</Empty>
              : orders.data.results.map((o) => (
                <button type="button" key={o.id} className="list-row" onClick={() => navigate(`/orders/${o.id}`)}>
                  <div className="grow"><b>{o.customer_name}</b><span>{o.number} · {o.items}</span></div>
                  <div style={{ textAlign: 'right' }}>
                    <div className="mono" style={{ fontWeight: 700, fontSize: 13.5 }}>{rupees(o.total)}</div>
                    <OrderBadge order={o} />
                  </div>
                </button>
              ))}
        </Card>}
        {delivery && <Card title="Waiting for delivery" pad={false} actions={<button type="button" className="btn btn-ghost btn-sm" onClick={() => navigate('/dispatch')}>Open dispatch</button>}>
          {board.loading && !board.data ? <div className="card-body"><div className="skel" style={{ height: 150 }} /></div>
            : !waiting.length ? <Empty title="Nothing waiting" icon="truck">Every order due today has gone out.</Empty>
              : waiting.slice(0, 10).map((o) => (
                <button type="button" key={o.id} className="list-row" onClick={() => navigate(`/orders/${o.id}`)}>
                  <div className="grow">
                    <b>{o.customer_name}</b>
                    <span>{[o.area, o.trip ? `with ${o.trip.driver_name}` : `due ${day(o.required_date)}`, o.cans_out ? `${o.cans_out} cans` : ''].filter(Boolean).join(' · ')}</span>
                  </div>
                  <OrderBadge order={o} />
                </button>
              ))}
        </Card>}
      </div>
    </div>
  )
}
