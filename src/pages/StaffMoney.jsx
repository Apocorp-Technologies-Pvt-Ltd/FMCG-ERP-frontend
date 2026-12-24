// pages/StaffMoney.jsx — "Money with staff" (24 Dec 2026): one running balance for each driver, counter login and staff
// member, and the three things that happen to it:
//   Take money   they hand over all or part of what they hold (the rest stays with them, for vendors)
//   Give money   money given to them, apart from their collections; it first clears what the business owes them
//   Pay vendor   they paid a vendor or another bill: an expense that comes off what they hold
// A counter login that takes money holds it from then on, and gives only from what it holds, so money never leaves one
// person without showing with the next. Below zero = the business owes them (they paid from their own pocket). Pressing a
// name opens the person's statement: every rupee in and out, like a passbook.
import { useState } from 'react'
import AddExpense from '../app/AddExpense'
import { useAuth } from '../app/auth'
import Icon from '../app/icons'
import { Button, Card, DataTable, Empty, ErrorNote, Input, Loading, Modal, PageHead, PeriodBar, ReasonModal, Segmented, StatCard, useLoad, useToast } from '../app/ui'
import { get, post, qs } from '../lib/api'
import { dayTime, decimalInput, num, periodPresets, rupees } from '../lib/format'

const PAID_FROM = [
  { value: 'office', label: 'Office cash' },
  { value: 'own', label: 'My own money' },
]

/** Take money from a person, or give it to them (which also pays back what they are owed). `mine`: what the counter
 *  login doing this holds now — it can give no more than that; undefined for the owner. */
function MoneyModal({ person, give, mine, onClose, onDone }) {
  const holds = num(person.amount)
  const owed = Math.max(-holds, 0)
  const byOwner = mine === undefined
  const [amount, setAmount] = useState(give ? (owed ? String(owed) : '') : String(holds))
  const [note, setNote] = useState('')
  const [paidFrom, setPaidFrom] = useState('office')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const value = num(amount)
  const after = give ? holds + value : holds - value
  const most = give ? (byOwner ? Infinity : mine) : holds
  const tooMuch = value > most
  const save = async () => {
    setBusy(true)
    setError(null)
    try {
      onDone(await (give ? post('/payments/give/', { receiver: person.receiver, amount, note, paid_from: paidFrom })
        : post('/payments/hand-over/', { receiver: person.receiver, amount, note })))
    } catch (e) {
      setError(e)
      setBusy(false)
    }
  }
  const { name } = person
  const hint = value <= 0 ? '' : after < 0 ? `${name} will still be owed ${rupees(-after)}.`
    : give ? `${name} will hold ${rupees(after)}.` : after > 0 ? `${rupees(after)} stays with ${name}.` : 'All of it — change the amount to take part of it.'
  return (
    <Modal title={give ? `${owed ? 'Pay back' : 'Give money to'} ${name}` : `Money from ${name}`} size="small" onClose={onClose} busy={busy}
      sub={owed ? `${byOwner ? 'You owe them' : 'They are owed'} ${rupees(owed)} — paid from their own pocket` : `Holding ${rupees(holds)} now`} footer={<>
        <Button onClick={onClose} disabled={busy}>Cancel</Button>
        <Button kind="success" icon="check" busy={busy} disabled={value <= 0 || tooMuch} onClick={save}>
          {give ? (owed ? 'Paid' : 'Given') : 'Received'} {rupees(value, { decimals: false })}
        </Button>
      </>}>
      <div className="stack" style={{ gap: 18, paddingTop: 6 }}>
        <Input label={give ? 'Amount you gave them' : 'Amount you received'} required inputMode="decimal" value={amount} placeholder="0.00"
          onChange={(e) => setAmount(decimalInput(e.target.value, 2))} hint={hint}
          error={tooMuch ? (give ? `You hold only ${rupees(most)}.` : `${name} holds only ${rupees(most)}.`) : error?.errors?.amount} />
        {give && byOwner && (
          <div>
            <div className="section-label">Paid from</div>
            <Segmented value={paidFrom} onChange={setPaidFrom} options={PAID_FROM} ariaLabel="Paid from" />
          </div>
        )}
        {!byOwner && <div className="field-hint">{give ? `This comes off what you hold (${rupees(mine)}).`
          : 'This is added to what you hold, until the owner takes it from you.'}</div>}
        <Input label="Note" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)}
          placeholder={give ? 'e.g. for the diesel, for Gupta Packaging' : 'e.g. at the shop, evening cash'} />
        {error && !error.errors?.amount && <ErrorNote error={error} />}
      </div>
    </Modal>
  )
}

/** Holding now, or (below zero) what the business owes the person. */
function Holding({ value }) {
  const { isOwner } = useAuth()
  const v = num(value)
  return <b style={{ color: v < 0 ? 'var(--red)' : v ? 'var(--ink)' : 'var(--faint)' }}>{v < 0 ? `${isOwner ? 'You owe' : 'Owed'} ${rupees(-v)}` : rupees(v)}</b>
}

// the kinds of line on a statement: what cancelling one does (m: the money, name: the person's). A customer's payment is
// cancelled on the order's or customer's page.
const UNDO = {
  given: (m, name) => `${m} comes off what ${name} holds.`,
  taken: (m) => `${m} goes back to the person it was taken from.`,
  paid_back: (m, name) => `${name} will be owed ${m} again.`,
  handed_over: (m, name) => `${m} goes back to what ${name} holds.`,
  given_out: (m, name) => `${m} comes back to what ${name} holds.`,
  expense: (m, name) => `${m} goes back to what ${name} holds. The expense stays in the expense book, marked cancelled.`,
}

/** A person's money like a passbook: in, out and the balance after each line (below zero = owed to them). */
function StatementModal({ person, presets, mayCancelExpense, onClose, onChanged }) {
  const toast = useToast()
  const [range, setRange] = useState({ from: presets[1].from, to: presets[1].to })
  const [voiding, setVoiding] = useState(null)
  const data = useLoad(() => get(`/payments/statement/${qs({ holder: person.receiver, date_from: range.from, date_to: range.to })}`), [range, person.receiver])
  const s = data.data
  const closing = num(s?.closing)
  // the balance before the period is the first line, as in a passbook
  const rows = s && [...(num(s.opening) ? [{ id: 'before', text: 'Balance before this period', balance: s.opening }] : []),
    ...s.rows.map((r) => ({ ...r, id: `${r.kind}-${r.id}`, entry: r.id }))]
  const mayCancel = (r) => UNDO[r.kind] && (r.kind !== 'expense' || mayCancelExpense)
  return (
    <Modal title={`${person.name} — money statement`} sub="Every rupee that came to them and went out" size="wide" onClose={onClose}>
      <div className="card-bar" style={{ padding: '0 0 12px', marginBottom: 12 }}>
        <PeriodBar from={range.from} to={range.to} presets={presets} onChange={(from, to) => setRange({ from, to })} />
      </div>
      {data.error && <ErrorNote error={data.error} onRetry={data.reload} />}
      {s && (
        <div className="grid" style={{ marginBottom: 12 }}>
          <StatCard label="Came in" value={rupees(s.totals.in)} tone="good" />
          <StatCard label="Went out" value={rupees(s.totals.out)} />
          <StatCard label={closing < 0 ? 'Owed to them at the end' : 'Holding at the end'} value={rupees(Math.abs(closing))}
            tone={closing > 0 ? 'warn' : closing < 0 ? 'bad' : ''} />
        </div>
      )}
      <div className="statement">
        <DataTable loading={data.loading} rows={rows} empty="Nothing in this period."
          columns={[
            { key: 'text', label: 'Details', render: (r) => <>
              <span className="strong">{r.text}</span>
              {r.at && <span className="sub">{dayTime(r.at)}
                {mayCancel(r) && <> · <button type="button" className="link" onClick={() => setVoiding(r)}>Cancel</button></>}</span>}
            </> },
            { key: 'amount', label: 'In / out', num: true, render: (r) => (num(r.in) ? <span className="money-in">+ {rupees(r.in)}</span>
              : num(r.out) ? <>− {rupees(r.out)}</> : '') },
            { key: 'balance', label: 'Holding', num: true, render: (r) => <Holding value={r.balance} /> },
          ]} />
      </div>
      {voiding && <ReasonModal title="Cancel this entry?" confirmLabel="Cancel entry" suggestions={['Entered by mistake', 'Wrong person', 'Wrong amount']}
        intro={UNDO[voiding.kind](rupees(num(voiding.in) || voiding.out), person.name)}
        onClose={() => setVoiding(null)}
        onConfirm={async (reason) => {
          await post(voiding.kind === 'expense' ? `/expenses/${voiding.entry}/void/` : `/hand-overs/${voiding.entry}/void/`, { reason })
          setVoiding(null)
          toast('Entry cancelled.')
          data.reload()
          onChanged()
        }} />}
    </Modal>
  )
}

/** Where the money they hold came from: customers (cash, UPI), and the owner or other staff. */
function sources(p) {
  const customers = num(p.cash) + num(p.upi)
  return [customers && `${rupees(customers)} from customers${num(p.upi) ? ` (${rupees(p.upi)} by UPI)` : ''}`,
    num(p.from_others) && `${rupees(p.from_others)} from the owner or staff`].filter(Boolean).join(' · ')
}

export default function StaffMoney() {
  const toast = useToast()
  const { user, company, can, has, isOwner } = useAuth()
  const presets = periodPresets(company?.fy_start_month)
  const list = useLoad(() => get('/payments/with-staff/?everyone=1'), [])
  const [open, setOpen] = useState(null)              // { what: 'take' | 'give' | 'vendor' | 'statement', person }
  const rows = list.data || []
  const me = isOwner ? '' : `user:${user?.id}`
  const mine = isOwner ? undefined : Math.max(num(rows.find((r) => r.receiver === me)?.amount), 0)
  const held = rows.reduce((s, r) => s + Math.max(num(r.amount), 0), 0)
  const owed = rows.reduce((s, r) => s + Math.max(-num(r.amount), 0), 0)
  const holding = rows.filter((r) => num(r.amount) > 0).length
  const maySpend = (r) => has('expenses') && can('ledger.add_expense') && (r.receiver === me || can('ledger.pay_from_others'))
  const close = () => setOpen(null)
  const done = (message) => { toast(message); close(); list.reload() }

  return (
    <div>
      <PageHead title="Money with staff" sub="What each driver and staff member is holding now" />
      <div className="grid" style={{ marginBottom: 16 }}>
        <StatCard label="With staff & drivers" value={list.data ? rupees(held, { decimals: false }) : '…'} tone={held ? 'warn' : ''}
          sub={holding ? `${holding} ${holding === 1 ? 'person' : 'people'}, not yet ${isOwner ? 'handed to you' : 'with the owner'}` : 'nobody holds money now'} />
        {!isOwner && <StatCard label="With you" value={list.data ? rupees(mine, { decimals: false }) : '…'} sub="until the owner takes it from you" />}
        <StatCard label={isOwner ? 'You owe them' : 'Owed to staff'} value={list.data ? rupees(owed, { decimals: false }) : '…'} tone={owed ? 'bad' : ''}
          sub="bills paid from their own pocket" />
      </div>
      <Card title="People" sub="Press a name to see every rupee in and out" pad={false}>
        {list.error && <div className="card-body"><ErrorNote error={list.error} onRetry={list.reload} /></div>}
        {!list.data && !list.error && <Loading />}
        {list.data && !rows.length && <Empty title="No drivers or staff yet" icon="driver">Add drivers under Drivers &amp; vehicles, and staff under Employees.</Empty>}
        <ul className="staff-list">
          {rows.map((p) => {
            const amount = num(p.amount)
            const isMe = p.receiver === me
            return (
              <li key={p.receiver} className="staff-row">
                <div className="staff-who">
                  <button type="button" className="staff-name" onClick={() => setOpen({ what: 'statement', person: p })}>
                    {p.name}{isMe && ' — you'}<Icon name="chevron" size={14} />
                  </button>
                  <span className="staff-from">{sources(p)}</span>
                </div>
                <div className="staff-amount"><Holding value={amount} /></div>
                <div className="staff-actions">
                  {amount > 0 && !isMe && <Button size="sm" kind="success" icon="check" className="act-take" onClick={() => setOpen({ what: 'take', person: p })}>Take money</Button>}
                  {!isMe && <Button size="sm" kind={amount < 0 ? 'primary' : 'outline'} icon="rupee" className="act-give"
                    onClick={() => setOpen({ what: 'give', person: p })}>
                    {amount < 0 ? 'Pay back' : 'Give money'}</Button>}
                  {maySpend(p) && <Button size="sm" icon="receipt" className="act-vendor" onClick={() => setOpen({ what: 'vendor', person: p })}>Pay vendor</Button>}
                </div>
              </li>
            )
          })}
        </ul>
      </Card>

      {open?.what === 'take' && <MoneyModal person={open.person} mine={mine} onClose={close} onDone={(res) => done(
        `${rupees(res.amount)} received from ${open.person.name}${res.with_you ? ' and added to your total' : ''}. `
        + (num(res.still_held) > 0 ? `${rupees(res.still_held)} still with them.` : 'They hold nothing now.'))} />}
      {open?.what === 'give' && <MoneyModal give person={open.person} mine={mine} onClose={close} onDone={(res) => done(
        `${rupees(res.amount)} given to ${open.person.name}${res.from_you ? ' from your total' : ''}. `
        + (num(res.holds) < 0 ? `They are still owed ${rupees(-num(res.holds))}.` : `They hold ${rupees(res.holds)} now.`))} />}
      {open?.what === 'vendor' && <AddExpense person={open.person} onClose={close} onSaved={(e) => done(
        `${e.number} saved — ${open.person.name} paid ${rupees(e.amount)} to ${e.paid_to}.`)} />}
      {open?.what === 'statement' && <StatementModal person={open.person} presets={presets} onClose={close} onChanged={list.reload}
        mayCancelExpense={has('expenses') && can('ledger.void_expense')} />}
    </div>
  )
}
