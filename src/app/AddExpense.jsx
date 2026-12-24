// app/AddExpense.jsx — records money spent on the business, with a photo of the bill. Opened from Expenses (any source),
// and from Money with staff for one person who paid a vendor from what they hold (`person`): then only the bill is asked.
import { useState } from 'react'
import { useAuth } from './auth'
import Icon from './icons'
import { Button, ErrorNote, Input, Modal, Segmented, Select, useLoad } from './ui'
import { get, post } from '../lib/api'
import { decimalInput, isoToday, num, rupees } from '../lib/format'

/** Where the money for an expense came from (also the filter on the Expenses page). */
export const PAID_FROM = [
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

/** `person` ({ receiver, name, amount }): who paid, already known — from what they hold, or from their own pocket. */
export default function AddExpense({ person, onClose, onSaved }) {
  const { can, isOwner } = useAuth()
  const holders = useLoad(() => (person ? Promise.resolve([]) : get('/expenses/holders/')), [])
  const categories = useLoad(() => get('/expense-categories/'), [])
  const activeCategories = (categories.data || []).filter((c) => c.is_active)
  const [f, setF] = useState({ spent_on: isoToday(), amount: '', category: '', paid_to: '', paid_from: person ? 'staff' : 'office',
    holder: person?.receiver || '', reference: '', note: '', bill: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const set = (key, value) => setF((x) => ({ ...x, [key]: value }))
  const people = person ? [{ value: person.receiver, label: person.name, balance: person.amount }] : holders.data || []
  // the usual choice is filled in: for a person paying from what they hold, the vendor category
  const usual = (person && activeCategories.find((c) => /vendor/i.test(c.name))) || activeCategories[0]
  const category = f.category || (usual ? String(usual.id) : '')
  // a counter person without "record what someone else paid" sees only themselves; pick it for them
  const holder = f.holder || (people.length === 1 && !can('ledger.pay_from_others') ? people[0].value : '')
  const chosen = people.find((p) => p.value === holder)
  const who = chosen ? chosen.label.replace(/ \((Driver|Counter)\)$/, '') : ''
  const before = num(chosen?.balance)
  const after = before - num(f.amount)
  const payerNote = !chosen ? 'The driver or counter person who paid — from the money they hold, or from their own pocket.'
    : !num(f.amount) ? (before < 0 ? `${who} is owed ${rupees(-before)} now.` : `${who} holds ${rupees(before)} now.`)
      : after >= 0 ? `${who} holds ${rupees(before)} — this comes off it (${rupees(after)} left).`
        : `${before > 0 ? `${who} holds ${rupees(before)}; the rest` : 'This'} is from their own pocket — after saving, ${who} is owed ${rupees(-after)}.`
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
      onSaved(await post('/expenses/', { ...f, category, holder: f.paid_from === 'staff' ? holder : '' }))
    } catch (e) {
      setError(e)
      setBusy(false)
    }
  }
  const ready = num(f.amount) > 0 && category && f.paid_to.trim().length >= 2 && (f.paid_from !== 'staff' || holder)
  return (
    <Modal title={person ? `Vendor paid by ${person.name}` : 'Add expense'} size="wide"
      sub={person ? 'It comes off what they hold, and is saved in the expense book' : 'Money spent on the business — diesel, repairs, a vendor, rent …'} onClose={onClose} busy={busy} footer={<>
      <Button onClick={onClose} disabled={busy}>Cancel</Button>
      <Button kind="primary" busy={busy} disabled={!ready} onClick={save}>{person ? 'Save payment' : 'Save expense'}</Button>
    </>}>
      <div className="form-grid" style={{ paddingTop: 6 }}>
        <Input label="Amount" required inputMode="decimal" value={f.amount} onChange={(e) => set('amount', decimalInput(e.target.value, 2))}
          error={err('amount')} hint={person && payerNote} placeholder="0.00" />
        <Input label="Date" required type="date" value={f.spent_on} max={isoToday()} onChange={(e) => set('spent_on', e.target.value || isoToday())}
          error={err('spent_on')} />
        <Select label="Spent on" required value={category} onChange={(e) => set('category', e.target.value)} error={err('category')}
          options={activeCategories.map((c) => ({ value: String(c.id), label: c.name }))} placeholder={categories.loading ? 'Loading…' : 'Choose…'} />
        <Input label="Paid to" required value={f.paid_to} maxLength={100} onChange={(e) => set('paid_to', e.target.value)} error={err('paid_to')}
          placeholder="Vendor, shop or person" />
        {!person && <div className="span-2">
          <div className="section-label">Paid from</div>
          <Segmented value={f.paid_from} onChange={(v) => set('paid_from', v)} options={PAID_FROM} ariaLabel="Paid from" />
        </div>}
        {!person && f.paid_from === 'staff' && (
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
      {categories.error && <div style={{ marginTop: 14 }}><ErrorNote error={categories.error} onRetry={categories.reload} /></div>}
      {error && !Object.keys(error.errors || {}).length && <div style={{ marginTop: 14 }}><ErrorNote error={error} /></div>}
    </Modal>
  )
}
