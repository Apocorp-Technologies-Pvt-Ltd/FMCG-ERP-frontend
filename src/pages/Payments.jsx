// pages/Payments.jsx — money received (cash and UPI / GPay) and who has it. Customers sometimes pay into an
// employee's GPay, and drivers collect on delivery. What each person holds is a running balance:
//   collected − handed over to the owner − paid out (expenses they paid) + paid back by the owner
// Below zero = the business owes them (they paid a bill from their own pocket). The owner takes all or part of what
// they hold, pays back all or part of what is owed, and opens a person's statement to see every rupee, like a passbook.
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../app/auth'
import { Button, Card, DataTable, Empty, ErrorNote, Input, Modal, PageHead, PeriodBar, ReasonModal, Segmented, Select, StatCard, useLoad, useToast } from '../app/ui'
import { get, post, qs } from '../lib/api'
import { dayTime, decimalInput, num, periodPresets, rupees } from '../lib/format'

/** Where the money for a pay-back came from: usually the day's cash at the shop, sometimes the owner's own money. */
const PAID_FROM = [
  { value: 'office', label: 'Office cash' },
  { value: 'own', label: 'My own money' },
]

/** Money between the owner and a counter person or driver. take: they hand over what they hold (all, or part).
 *  payBack: the owner gives back what they paid from their own pocket (all, or part), from office cash or own money. */
function MoneyModal({ person, payBack, onClose, onDone }) {
  const most = Math.abs(num(person.amount))
  const [amount, setAmount] = useState(String(most))
  const [note, setNote] = useState('')
  const [paidFrom, setPaidFrom] = useState('office')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const value = num(amount)
  const save = async () => {
    setBusy(true)
    setError(null)
    try {
      onDone(await (payBack ? post('/payments/pay-back/', { receiver: person.receiver, amount, note, paid_from: paidFrom })
        : post('/payments/hand-over/', { receiver: person.receiver, amount, note })))
    } catch (e) {
      setError(e)
      setBusy(false)
    }
  }
  const tooMuch = value > most
  return (
    <Modal title={payBack ? `Pay back ${person.name}` : `Money from ${person.name}`}
      sub={payBack ? `You owe them ${rupees(most)} — paid from their own pocket` : `Holding ${rupees(most)} now`} size="small" onClose={onClose} busy={busy} footer={<>
      <Button onClick={onClose} disabled={busy}>Cancel</Button>
      <Button kind="success" icon="check" busy={busy} disabled={value <= 0 || tooMuch} onClick={save}>
        {payBack ? 'Paid' : 'Received'} {rupees(value, { decimals: false })}
      </Button>
    </>}>
      <div className="stack" style={{ gap: 18, paddingTop: 6 }}>
        <Input label={payBack ? 'Amount you gave them' : 'Amount you received'} required inputMode="decimal" value={amount}
          onChange={(e) => setAmount(decimalInput(e.target.value, 2))}
          error={tooMuch ? (payBack ? `You owe ${person.name} only ${rupees(most)}.` : `${person.name} holds only ${rupees(most)}.`) : error?.errors?.amount}
          hint={value < most && value > 0
            ? (payBack ? `You will still owe them ${rupees(most - value)}.` : `${rupees(most - value)} stays with ${person.name}.`)
            : `All of it — change the amount to ${payBack ? 'pay' : 'take'} part of it.`} />
        {payBack && (
          <div>
            <div className="section-label">Paid from</div>
            <Segmented value={paidFrom} onChange={setPaidFrom} options={PAID_FROM} ariaLabel="Paid from" />
          </div>
        )}
        <Input label="Note" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)}
          placeholder={payBack ? 'e.g. for the diesel bill, by GPay' : 'e.g. at the shop, evening cash'} />
        {error && !error.errors?.amount && <ErrorNote error={error} />}
      </div>
    </Modal>
  )
}

const KIND = { received: ['Received', 'paid'], handed_over: ['Handed over', 'confirmed'], expense: ['Paid out', 'pending'],
  paid_back: ['Paid back', 'invoiced'] }

/** Holding now, or (below zero) what the business owes the person. */
function holding(value) {
  const v = num(value)
  return v < 0 ? <b style={{ color: 'var(--red)' }}>You owe {rupees(-v)}</b> : <b>{rupees(v)}</b>
}

/** A person's money like a passbook: in, out and the balance after each line (below zero = owed to them). */
function StatementModal({ person, presets, onClose, onChanged }) {
  const toast = useToast()
  const [range, setRange] = useState({ from: presets[1].from, to: presets[1].to })
  const [voiding, setVoiding] = useState(null)
  const data = useLoad(() => get(`/payments/statement/${qs({ holder: person.receiver, date_from: range.from, date_to: range.to })}`), [range, person.receiver])
  const s = data.data
  const paidBack = voiding?.kind === 'paid_back'
  return (
    <Modal title={`${person.name} — money statement`} sub="Collected from customers, bills they paid, hand-overs to you and what you paid back" size="wide" onClose={onClose}>
      <div className="card-bar" style={{ padding: 0, marginBottom: 12 }}>
        <PeriodBar from={range.from} to={range.to} presets={presets} onChange={(from, to) => setRange({ from, to })} />
      </div>
      {data.error && <ErrorNote error={data.error} onRetry={data.reload} />}
      {s && (
        <div className="grid" style={{ marginBottom: 12 }}>
          <StatCard label="Before this period" value={num(s.opening) < 0 ? `You owe ${rupees(-num(s.opening))}` : rupees(s.opening)} />
          <StatCard label="Came in" value={rupees(s.totals.in)} tone="good" />
          <StatCard label="Went out" value={rupees(s.totals.out)} />
          <StatCard label={num(s.closing) < 0 ? 'You owe them at the end' : 'Holding at the end'} value={rupees(Math.abs(num(s.closing)))}
            tone={num(s.closing) > 0 ? 'warn' : num(s.closing) < 0 ? 'bad' : ''} />
        </div>
      )}
      <DataTable loading={data.loading} rows={s?.rows} empty="Nothing in this period."
        columns={[
          { key: 'at', label: 'When', render: (r) => <span className="nowrap">{dayTime(r.at)}</span> },
          { key: 'kind', label: '', render: (r) => <span className={`badge s-${KIND[r.kind][1]}`}>{KIND[r.kind][0]}</span> },
          { key: 'text', label: 'Details', render: (r) => <>
            {r.text}
            {(r.kind === 'handed_over' || r.kind === 'paid_back') && <button type="button" className="btn btn-ghost btn-sm" style={{ marginLeft: 6 }} onClick={() => setVoiding(r)}>Cancel</button>}
          </> },
          { key: 'in', label: 'In', num: true, render: (r) => (num(r.in) ? rupees(r.in) : '') },
          { key: 'out', label: 'Out', num: true, render: (r) => (num(r.out) ? rupees(r.out) : '') },
          { key: 'balance', label: 'Holding', num: true, render: (r) => holding(r.balance) },
        ]} />
      {voiding && <ReasonModal title={paidBack ? 'Cancel this pay-back?' : 'Cancel this hand-over?'}
        intro={paidBack ? `You will owe ${person.name} ${rupees(voiding.in)} more again.` : `${rupees(voiding.out)} goes back to what ${person.name} holds.`}
        confirmLabel={paidBack ? 'Cancel pay-back' : 'Cancel hand-over'} suggestions={['Entered by mistake', 'Wrong person', 'Wrong amount']}
        onClose={() => setVoiding(null)}
        onConfirm={async (reason) => {
          await post(`/hand-overs/${voiding.id}/void/`, { reason })
          setVoiding(null)
          toast(paidBack ? 'Pay-back cancelled.' : 'Hand-over cancelled.')
          data.reload()
          onChanged()
        }} />}
    </Modal>
  )
}

function WithStaff({ presets, onChanged }) {
  const toast = useToast()
  const list = useLoad(() => get('/payments/with-staff/'), [])
  const [moving, setMoving] = useState(null)          // { person, payBack }
  const [looking, setLooking] = useState(null)
  const rows = list.data || []
  const held = rows.reduce((s, r) => s + Math.max(num(r.amount), 0), 0)
  const owed = rows.reduce((s, r) => s + Math.max(-num(r.amount), 0), 0)
  const changed = () => { list.reload(); onChanged() }
  const sub = [held ? `${rupees(held)} not yet handed to you` : 'everything collected is with you',
    owed ? `you owe staff ${rupees(owed)} (paid from their pocket)` : ''].filter(Boolean).join(' · ')
  return (
    <Card title="Money with staff" sub={sub} pad={false}>
      {list.error && <div className="card-body"><ErrorNote error={list.error} /></div>}
      {!list.loading && !rows.length ? <Empty title="Nothing pending" icon="wallet">Money collected by counter staff and drivers shows here until they hand it over or spend it on the business — and so does what you owe them when they pay a bill from their own pocket.</Empty> : (
        <DataTable loading={list.loading} rows={rows} columns={[
          { key: 'name', label: 'Person', render: (r) => <span className="strong">{r.name}</span> },
          { key: 'cash', label: 'Cash', num: true, className: 'hide-md', render: (r) => rupees(r.cash) },
          { key: 'upi', label: 'UPI / GPay', num: true, className: 'hide-md', render: (r) => rupees(r.upi) },
          { key: 'spent', label: 'Bills they paid', num: true, className: 'hide-md', render: (r) => (num(r.spent) ? rupees(r.spent) : '—') },
          { key: 'amount', label: 'Holding now', num: true, render: (r) => holding(r.amount) },
          { key: 'go', label: '', render: (r) => (
            <div className="row" style={{ gap: 6, justifyContent: 'flex-end' }}>
              <Button size="sm" onClick={() => setLooking(r)}>Statement</Button>
              {num(r.amount) > 0 && <Button size="sm" kind="success" icon="check" onClick={() => setMoving({ person: r, payBack: false })}>Take money</Button>}
              {num(r.amount) < 0 && <Button size="sm" kind="primary" icon="rupee" onClick={() => setMoving({ person: r, payBack: true })}>Pay back</Button>}
            </div>
          ) },
        ]} />
      )}
      {moving && <MoneyModal person={moving.person} payBack={moving.payBack} onClose={() => setMoving(null)} onDone={(res) => {
        const name = moving.person.name
        if (moving.payBack) {
          const from = res.paid_from === 'own' ? 'from your own money' : 'from office cash'
          toast(num(res.still_owed) > 0 ? `${rupees(res.amount)} paid back to ${name} ${from}. You still owe them ${rupees(res.still_owed)}.`
            : `${rupees(res.amount)} paid back to ${name} ${from}. You owe them nothing now.`)
        } else {
          toast(num(res.still_held) > 0 ? `${rupees(res.amount)} received from ${name}. ${rupees(res.still_held)} still with them.`
            : `${rupees(res.amount)} received from ${name}. They hold nothing now.`)
        }
        setMoving(null)
        changed()
      }} />}
      {looking && <StatementModal person={looking} presets={presets} onClose={() => setLooking(null)} onChanged={changed} />}
    </Card>
  )
}

function settledBadge(p) {
  if (p.voided) return <span className="badge s-cancelled">Cancelled</span>
  if (p.handed_over) return <span className="badge s-paid">Yes</span>
  if (num(p.settled) > 0) return <span className="badge s-pending">Part · {rupees(p.settled, { decimals: false })}</span>
  return <span className="badge s-pending">Not yet</span>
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
  const sum = (filter, value = (p) => num(p.amount)) => live.filter(filter).reduce((s, p) => s + value(p), 0)
  const withStaff = sum(() => true, (p) => num(p.amount) - num(p.settled))

  return (
    <div>
      <PageHead title="Payments" sub="Cash and UPI / GPay received, and who received it"
        actions={<span className="banner-sub" style={{ margin: 0 }}>Take a payment on the customer&rsquo;s page (their dues) or the order&rsquo;s page</span>} />
      {can('ledger.hand_over_payment') && <div style={{ marginBottom: 16 }}><WithStaff presets={presets} onChanged={list.reload} /></div>}
      {seeList && <>
      <div className="grid" style={{ marginBottom: 16 }}>
        <StatCard label="Received" value={rupees(sum(() => true), { decimals: false })} tone="good" sub={`${live.length} payment${live.length === 1 ? '' : 's'}`} />
        <StatCard label="Cash" value={rupees(sum((p) => p.mode === 'cash'), { decimals: false })} />
        <StatCard label="UPI / GPay" value={rupees(sum((p) => p.mode === 'upi'), { decimals: false })} />
        <StatCard label="Still with staff" value={rupees(withStaff, { decimals: false })} tone={withStaff ? 'warn' : ''} sub="of this period's payments" />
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
      </>}
    </div>
  )
}
