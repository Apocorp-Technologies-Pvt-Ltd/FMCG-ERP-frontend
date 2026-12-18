// pages/Expenses.jsx — the expense book: diesel, repairs, vendors, rent and the rest, with a photo of the bill and
// where the money came from: office cash, bank, UPI, or a staff member or driver — which comes off what that person
// holds; more than they hold came from their own pocket, and the business then owes it to them (Payments → Money with
// staff → Pay back). Expenses are never deleted: a wrong one is cancelled with a reason, and the person's balance goes
// back.
import { useState } from 'react'
import { useAuth } from '../app/auth'
import Icon from '../app/icons'
import { Button, Card, DataTable, Empty, ErrorNote, Input, Modal, PageHead, Pager, PeriodBar, ReasonModal, SearchInput, Segmented, Select,
  StatCard, Switch, useDebounced, useLoad, useToast } from '../app/ui'
import { get, patch, post, qs } from '../lib/api'
import { day, decimalInput, isoToday, num, periodPresets, rupees } from '../lib/format'

const PAID_FROM = [
  { value: 'office', label: 'Office cash' },
  { value: 'bank', label: 'Bank' },
  { value: 'upi', label: 'UPI / GPay' },
  { value: 'staff', label: 'Staff / driver' },
]
const BILL_LIMIT = 500000          // characters of the data URL (the server takes a picture of up to 400 KB)

/** A phone photo of a bill → a JPEG data URL small enough to send (long side at most 1600 px, quality stepped down). */
function shrinkPhoto(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('Could not read that file.'))
    reader.onload = () => {
      const img = new Image()
      img.onerror = () => reject(new Error('That file is not a picture. Take a photo of the bill or choose a picture.'))
      img.onload = () => {
        let side = 1600
        for (let tries = 0; tries < 8; tries += 1) {
          const scale = Math.min(1, side / Math.max(img.width, img.height))
          const canvas = document.createElement('canvas')
          canvas.width = Math.max(1, Math.round(img.width * scale))
          canvas.height = Math.max(1, Math.round(img.height * scale))
          const ctx = canvas.getContext('2d')
          ctx.fillStyle = '#fff'                       // a transparent PNG gets a white page, not a black one
          ctx.fillRect(0, 0, canvas.width, canvas.height)
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
          const url = canvas.toDataURL('image/jpeg', tries < 3 ? 0.8 - tries * 0.1 : 0.6)
          if (url.length <= BILL_LIMIT) { resolve(url); return }
          if (tries >= 2) side = Math.round(side * 0.8)
        }
        reject(new Error('That picture is too big even after shrinking. Take the photo again a little closer.'))
      }
      img.src = reader.result
    }
    reader.readAsDataURL(file)
  })
}

function AddExpense({ categories, onClose, onSaved }) {
  const { can, isOwner } = useAuth()
  const holders = useLoad(() => get('/expenses/holders/'), [])
  const firstCategory = categories.find((c) => c.is_active)?.id
  const [f, setF] = useState({ spent_on: isoToday(), amount: '', category: firstCategory ? String(firstCategory) : '', paid_to: '',
    paid_from: 'office', holder: '', reference: '', note: '', bill: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const set = (key, value) => setF((x) => ({ ...x, [key]: value }))
  const people = holders.data || []
  // a counter person without "record what someone else paid" sees only themselves; pick it for them
  const holder = f.holder || (people.length === 1 && !can('ledger.pay_from_others') ? people[0].value : '')
  const chosen = people.find((p) => p.value === holder)
  const who = chosen ? chosen.label.replace(/ \((Driver|Counter)\)$/, '') : ''
  const before = num(chosen?.balance)
  const after = before - num(f.amount)
  const payerNote = !chosen ? 'The driver or counter person who paid — from the money they collected, or from their own pocket.'
    : after >= 0 ? `${who} holds ${rupees(before)} from collections — this comes off it (${rupees(after)} left).`
      : `${before > 0 ? `${who} holds ${rupees(before)}; the rest` : 'This'} is from their own pocket — after saving, you owe ${who} ${rupees(-after)}.`
  const err = (key) => error?.errors?.[key]
  const pickBill = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try { set('bill', await shrinkPhoto(file)) } catch (x) { setError(x) }
  }
  const save = async () => {
    setBusy(true)
    setError(null)
    try {
      onSaved(await post('/expenses/', { ...f, holder: f.paid_from === 'staff' ? holder : '' }))
    } catch (e) {
      setError(e)
      setBusy(false)
    }
  }
  const ready = num(f.amount) > 0 && f.category && f.paid_to.trim().length >= 2 && (f.paid_from !== 'staff' || holder)
  const activeCategories = categories.filter((c) => c.is_active)
  return (
    <Modal title="Add expense" sub="Money spent on the business — diesel, repairs, a vendor, rent …" size="wide" onClose={onClose} busy={busy} footer={<>
      <Button onClick={onClose} disabled={busy}>Cancel</Button>
      <Button kind="primary" busy={busy} disabled={!ready} onClick={save}>Save expense</Button>
    </>}>
      <div className="form-grid" style={{ paddingTop: 6 }}>
        <Input label="Amount" required inputMode="decimal" value={f.amount} onChange={(e) => set('amount', decimalInput(e.target.value, 2))}
          error={err('amount')} placeholder="0.00" />
        <Input label="Date" required type="date" value={f.spent_on} max={isoToday()} onChange={(e) => set('spent_on', e.target.value || isoToday())}
          error={err('spent_on')} />
        <Select label="Spent on" required value={f.category} onChange={(e) => set('category', e.target.value)} error={err('category')}
          options={activeCategories.map((c) => ({ value: String(c.id), label: c.name }))} placeholder="Choose…" />
        <Input label="Paid to" required value={f.paid_to} maxLength={100} onChange={(e) => set('paid_to', e.target.value)} error={err('paid_to')}
          placeholder="Vendor, shop or person" />
        <div className="span-2">
          <div className="section-label">Paid from</div>
          <Segmented value={f.paid_from} onChange={(v) => set('paid_from', v)} options={PAID_FROM} ariaLabel="Paid from" />
        </div>
        {f.paid_from === 'staff' && (
          <Select label="Paid by" required fieldClass="span-2" value={holder} onChange={(e) => set('holder', e.target.value)}
            error={err('holder')} hint={payerNote}
            placeholder={holders.loading ? 'Loading…' : 'Choose the person'}
            options={people.map((p) => ({ value: p.value, label: `${p.label} — ${num(p.balance) < 0
              ? `you owe ${rupees(-num(p.balance), { decimals: false })}` : `holds ${rupees(p.balance, { decimals: false })}`}` }))} />
        )}
        <Input label="Bill no. / UPI ref" value={f.reference} maxLength={60} onChange={(e) => set('reference', e.target.value)} />
        <Input label="Note" value={f.note} maxLength={200} onChange={(e) => set('note', e.target.value)}
          placeholder={f.paid_from === 'staff' && isOwner ? 'e.g. told on the phone to pay it' : ''} />
        <div className="span-2">
          <div className="section-label">Photo of the bill</div>
          <div className="row wrap" style={{ gap: 16 }}>
            {f.bill && <div className="logo-preview"><img src={f.bill} alt="Bill" /></div>}
            <label className="btn btn-outline"><Icon name="camera" />{f.bill ? 'Take again' : 'Take photo / choose'}
              <input type="file" accept="image/*" capture="environment" onChange={pickBill} hidden />
            </label>
            {f.bill && <Button kind="ghost" onClick={() => set('bill', '')}>Remove</Button>}
          </div>
          {err('bill') && <div className="field-error">{err('bill')}</div>}
        </div>
      </div>
      {error && !Object.keys(error.errors || {}).length && <div style={{ marginTop: 14 }}><ErrorNote error={error} /></div>}
    </Modal>
  )
}

function BillPhoto({ expense, onClose }) {
  const bill = useLoad(() => get(`/expenses/${expense.id}/bill/`), [expense.id])
  return (
    <Modal title={`Bill — ${expense.number}`} sub={`${expense.paid_to} · ${rupees(expense.amount)}`} size="wide" onClose={onClose}>
      {bill.error && <ErrorNote error={bill.error} onRetry={bill.reload} />}
      {bill.data?.bill ? <img src={bill.data.bill} alt="Bill" style={{ display: 'block', maxWidth: '100%', maxHeight: '70vh', margin: '0 auto', borderRadius: 8 }} />
        : !bill.error && <div className="skel" style={{ height: 300 }} />}
    </Modal>
  )
}

/** Owner: add categories, rename them, switch off the ones not used (never deleted — old expenses keep theirs). */
function Categories({ categories, onClose, onChanged }) {
  const toast = useToast()
  const [name, setName] = useState('')
  const [editing, setEditing] = useState({})          // id → new name
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const run = async (job, done) => {
    setBusy(true)
    setError(null)
    try { await job(); onChanged(); if (done) toast(done) } catch (e) { setError(e) } finally { setBusy(false) }
  }
  return (
    <Modal title="Expense categories" sub="What the money is spent on. Switch off the ones you do not use." size="small" onClose={onClose} busy={busy}
      footer={<Button onClick={onClose} disabled={busy}>Done</Button>}>
      <div className="stack" style={{ gap: 10 }}>
        <div className="row" style={{ gap: 8, alignItems: 'flex-end' }}>
          <Input label="New category" value={name} maxLength={60} fieldClass="grow" onChange={(e) => setName(e.target.value)} placeholder="e.g. Freezer service" />
          <Button kind="primary" icon="plus" disabled={name.trim().length < 2 || busy}
            onClick={() => run(async () => { await post('/expense-categories/', { name }); setName('') }, 'Category added.')}>Add</Button>
        </div>
        <ErrorNote error={error} />
        {categories.map((c) => (
          <div key={c.id} className="row" style={{ gap: 10, alignItems: 'center', borderBottom: '1px solid var(--line-2)', paddingBottom: 8 }}>
            {c.id in editing ? <>
              <input className="input grow" value={editing[c.id]} maxLength={60} onChange={(e) => setEditing((x) => ({ ...x, [c.id]: e.target.value }))} />
              <Button size="sm" kind="primary" disabled={editing[c.id].trim().length < 2 || busy}
                onClick={() => run(async () => { await patch(`/expense-categories/${c.id}/`, { name: editing[c.id] }); setEditing(({ [c.id]: _, ...rest }) => rest) })}>Save</Button>
            </> : <>
              <span className={`grow ${c.is_active ? 'strong' : 'faint'}`}>{c.name}</span>
              <Button size="sm" kind="ghost" icon="edit" onClick={() => setEditing((x) => ({ ...x, [c.id]: c.name }))}>Rename</Button>
            </>}
            <Switch checked={c.is_active} disabled={busy} onChange={(v) => run(() => patch(`/expense-categories/${c.id}/`, { is_active: v }))} />
          </div>
        ))}
      </div>
    </Modal>
  )
}

export default function Expenses() {
  const toast = useToast()
  const { company, can, isOwner } = useAuth()
  const mayAdd = can('ledger.add_expense')
  const seeAll = can('ledger.view_expense')
  const mayVoid = can('ledger.void_expense')
  const presets = periodPresets(company?.fy_start_month)
  const [filters, setFilters] = useState({ from: presets[1].from, to: presets[1].to, category: '', paid_from: '' })
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [adding, setAdding] = useState(false)
  const [managing, setManaging] = useState(false)
  const [photo, setPhoto] = useState(null)
  const [voiding, setVoiding] = useState(null)
  const words = useDebounced(search.trim())
  const query = { date_from: filters.from, date_to: filters.to, category: filters.category, paid_from: filters.paid_from, search: words }
  const categories = useLoad(() => get('/expense-categories/'), [])
  const list = useLoad(() => get(`/expenses/${qs({ ...query, page })}`), [query, page])
  const summary = useLoad(() => get(`/expenses/summary/${qs(query)}`), [query])
  const setFilter = (key, value) => { setFilters((x) => ({ ...x, [key]: value })); setPage(1) }
  const reloadAll = () => { list.reload(); summary.reload() }
  const s = summary.data
  const source = (key) => num(s?.by_source.find((r) => r.paid_from === key)?.amount)
  // office cash also pays back staff and drivers for bills they paid (Payments → Pay back): counted here only when no
  // category, search or other source is chosen (a pay-back has none of those)
  const paidBack = !filters.category && !words && ['', 'office'].includes(filters.paid_from) ? num(s?.office_paid_back) : 0
  const officeBills = source('office')
  // "Out of office cash", not "Office cash": it is what left the office cash over these dates, pay-backs included —
  // not the Daily sales report's day of every expense (18 Dec 2026)
  const officeSub = !paidBack ? 'bills paid from office cash'
    : officeBills ? `${rupees(officeBills, { decimals: false })} bills + ${rupees(paidBack, { decimals: false })} paid back to staff`
      : 'paid back to staff & drivers'
  const rows = list.data?.results || []

  return (
    <div>
      <PageHead title="Expenses" sub={seeAll ? 'Money spent on the business, and whose money paid for it' : 'The expenses you entered'}
        actions={<>
          {isOwner && <Button icon="settings" onClick={() => setManaging(true)}>Categories</Button>}
          {mayAdd && <Button kind="primary" icon="plus" onClick={() => setAdding(true)}>Add expense</Button>}
        </>} />

      <div className="grid" style={{ marginBottom: 16 }}>
        <StatCard label="Spent" value={s ? rupees(s.total, { decimals: false }) : '…'} tone="bad" sub={s ? `${s.count} expense${s.count === 1 ? '' : 's'}` : ''} />
        <StatCard label="Paid by staff & drivers" value={s ? rupees(source('staff'), { decimals: false }) : '…'} sub="from collections or own pocket" />
        <StatCard label="Out of office cash" value={s ? rupees(officeBills + paidBack, { decimals: false }) : '…'} sub={officeSub} />
        <StatCard label="Bank & UPI" value={s ? rupees(source('bank') + source('upi'), { decimals: false }) : '…'}
          sub={s?.by_category[0] ? `most on ${s.by_category[0].category}` : ''} />
      </div>

      <Card pad={false}>
        <div className="card-bar">
          <PeriodBar from={filters.from} to={filters.to} presets={presets} onChange={(from, to) => { setFilters((x) => ({ ...x, from, to })); setPage(1) }} />
          <Select label="Spent on" value={filters.category} fieldClass="narrow" placeholder="All categories"
            options={(categories.data || []).map((c) => ({ value: String(c.id), label: c.name }))} onChange={(e) => setFilter('category', e.target.value)} />
          <Select label="Paid from" value={filters.paid_from} fieldClass="narrow" placeholder="Anywhere" options={PAID_FROM}
            onChange={(e) => setFilter('paid_from', e.target.value)} />
          <SearchInput value={search} onChange={(v) => { setSearch(v); setPage(1) }} placeholder="Paid to, number, note…" />
        </div>
        {(list.error || summary.error) && <div style={{ padding: 16 }}><ErrorNote error={list.error || summary.error} onRetry={reloadAll} /></div>}
        {!list.loading && !rows.length && !words && !filters.category && !filters.paid_from ? (
          <Empty title="No expenses in this period" icon="receipt" action={mayAdd && <Button kind="primary" icon="plus" onClick={() => setAdding(true)}>Add expense</Button>}>
            Record diesel, repairs, vendor payments and the rest here — with a photo of the bill.
          </Empty>
        ) : (
          <DataTable loading={list.loading} rows={rows} empty="No expenses match." rowClass={(e) => (e.voided ? 'is-off' : '')}
            columns={[
              { key: 'spent_on', label: 'Date', render: (e) => <span className="nowrap">{day(e.spent_on)}</span> },
              { key: 'number', label: 'No.', className: 'hide-md', render: (e) => <span className="code">{e.number}</span> },
              { key: 'category_name', label: 'Spent on' },
              { key: 'paid_to', label: 'Paid to', render: (e) => <><span className="strong">{e.paid_to}</span>
                {(e.voided || e.note || e.reference) && <span className="sub">{e.voided ? `Cancelled: ${e.void_reason}` : [e.reference, e.note].filter(Boolean).join(' · ')}</span>}</> },
              { key: 'paid_from', label: 'Paid from', render: (e) => (e.holder_name ? <>{e.holder_name}<span className="sub">staff / driver</span></> : e.paid_from_label) },
              { key: 'bill', label: 'Bill', render: (e) => (e.has_bill ? <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPhoto(e)}><Icon name="eye" size={15} />See</button> : '—') },
              { key: 'amount', label: 'Amount', num: true, render: (e) => (e.voided ? <s>{rupees(e.amount)}</s> : <b>{rupees(e.amount)}</b>) },
              ...(mayVoid ? [{ key: 'go', label: '', render: (e) => !e.voided && <Button size="sm" kind="ghost" icon="ban" onClick={() => setVoiding(e)}>Cancel</Button> }] : []),
            ]}
            card={(e) => ({ title: e.paid_to, right: <b className="mono">{rupees(e.amount)}</b>,
              lines: [day(e.spent_on), e.category_name, e.holder_name || e.paid_from_label, e.voided ? 'cancelled' : e.has_bill ? 'bill photo' : ''] })} />
        )}
        <Pager page={page} count={list.data?.count} onPage={setPage} />
      </Card>

      {adding && categories.data && <AddExpense categories={categories.data} onClose={() => setAdding(false)} onSaved={(e) => {
        setAdding(false)
        toast(`${e.number} saved — ${rupees(e.amount)} to ${e.paid_to}${e.holder_name ? `, paid by ${e.holder_name}` : ''}.`)
        reloadAll()
      }} />}
      {managing && <Categories categories={categories.data || []} onClose={() => setManaging(false)} onChanged={categories.reload} />}
      {photo && <BillPhoto expense={photo} onClose={() => setPhoto(null)} />}
      {voiding && <ReasonModal title={`Cancel ${voiding.number}?`}
        intro={`${rupees(voiding.amount)} to ${voiding.paid_to}.${voiding.holder_name ? ` ${voiding.holder_name}'s balance goes back as it was.` : ''} It stays in the list, marked cancelled.`}
        confirmLabel="Cancel expense" suggestions={['Entered twice', 'Wrong amount', 'Not paid after all']}
        onClose={() => setVoiding(null)}
        onConfirm={async (reason) => {
          await post(`/expenses/${voiding.id}/void/`, { reason })
          setVoiding(null)
          toast('Expense cancelled.')
          reloadAll()
        }} />}
    </div>
  )
}
