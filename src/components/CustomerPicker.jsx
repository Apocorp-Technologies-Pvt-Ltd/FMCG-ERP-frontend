// components/CustomerPicker.jsx — find the customer by mobile number (as the SOP says) or by name; add a new one
// in a small form without leaving the order.
import { useEffect, useRef, useState } from 'react'
import { useAuth } from '../app/auth'
import Icon from '../app/icons'
import { Button, Check, ErrorNote, Input, Modal, Select, Textarea, useDebounced } from '../app/ui'
import { get, post, qs } from '../lib/api'
import { digits, initials } from '../lib/format'

export function QuickAddCustomer({ initial = '', onCreated, onClose }) {
  const { company, meta } = useAuth()
  const looksLikeMobile = /^\d+$/.test(initial)
  const [f, setF] = useState({
    name: looksLikeMobile ? '' : initial, mobile: looksLikeMobile ? initial : '', contact_person: '',
    billing_address: '', same: true, address: '', landmark: '', area: '', gstin: '', state_code: '',
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }))
  const err = (k) => error?.errors?.[k]

  const save = async () => {
    setBusy(true)
    setError(null)
    try {
      const customer = await post('/customers/', {
        name: f.name, mobile: f.mobile, contact_person: f.contact_person, billing_address: f.billing_address,
        gstin: f.gstin, state_code: f.state_code,
        addresses: [{ label: 'Main', address: f.same ? f.billing_address : f.address, landmark: f.landmark, area: f.area,
          receiver_name: f.contact_person, is_default: true }],
      })
      onCreated(customer)
    } catch (e) {
      setError(e)
      setBusy(false)
    }
  }

  return (
    <Modal title="New customer" onClose={onClose} busy={busy} footer={<>
      <Button onClick={onClose} disabled={busy}>Cancel</Button>
      <Button kind="primary" busy={busy} onClick={save}
        disabled={!f.name.trim() || f.mobile.length !== 10 || !f.billing_address.trim() || (!f.same && !f.address.trim())}>
        Save customer
      </Button>
    </>}>
      <div className="form-grid" style={{ paddingTop: 10 }}>
        <Input label="Shop / customer name" required value={f.name} onChange={set('name')} error={err('name')} autoComplete="off" />
        <Input label="Mobile number" required inputMode="numeric" value={f.mobile} error={err('mobile')}
          onChange={(e) => setF((x) => ({ ...x, mobile: digits(e.target.value) }))} autoComplete="off" />
        <Input label="Contact person" value={f.contact_person} onChange={set('contact_person')} fieldClass="span-2" />
        <Textarea label="Billing address" required rows={2} value={f.billing_address} onChange={set('billing_address')}
          error={err('billing_address')} fieldClass="span-2" />
        <div className="span-2" style={{ marginTop: -10 }}>
          <Check checked={f.same} onChange={(v) => setF((x) => ({ ...x, same: v }))}>Drop address is the same as the billing address</Check>
        </div>
        {!f.same && <Textarea label="Drop address" required rows={2} value={f.address} onChange={set('address')} fieldClass="span-2" />}
        <Input label="Landmark (for the driver)" value={f.landmark} onChange={set('landmark')} />
        <Input label="Area / route" value={f.area} onChange={set('area')} placeholder="e.g. North zone" />
        {company?.gst_enabled && <>
          <Input label="GSTIN" value={f.gstin} onChange={(e) => setF((x) => ({ ...x, gstin: e.target.value.toUpperCase().slice(0, 15) }))}
            error={err('gstin')} hint="Leave empty for an unregistered customer." />
          <Select label="State" value={f.state_code} onChange={set('state_code')} options={meta?.states || []}
            placeholder="Same as our business" error={err('state_code')} />
        </>}
        {error && !Object.keys(error.errors || {}).length && <div className="span-2"><ErrorNote error={error} /></div>}
      </div>
    </Modal>
  )
}

/** onPicking(row | null): a customer chosen from the list is being loaded (the order screen waits for it). */
export default function CustomerPicker({ value, onChange, onPicking, disabled }) {
  const { can } = useAuth()
  const mayAdd = can('masters.add_customer')
  const [text, setText] = useState('')
  const [numeric, setNumeric] = useState(false)
  const [results, setResults] = useState([])
  const [open, setOpen] = useState(false)
  const [cursor, setCursor] = useState(0)
  const [adding, setAdding] = useState(false)
  const [loading, setLoading] = useState(false)
  const [picking, setPicking] = useState(null)     // the customer chosen from the list, while their details load
  const [pickError, setPickError] = useState(null)
  const query = useDebounced(text.trim(), 250)
  const inputRef = useRef(null)

  useEffect(() => {
    if (query.length < 2) { setResults([]); return undefined }
    let alive = true
    setLoading(true)
    get(`/customers/${qs({ search: query, active: 1, page_size: 8 })}`)
      .then((d) => { if (alive) { setResults(d.results); setCursor(0); setOpen(true) } })
      .catch(() => {})
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [query])

  const choose = async (row) => {
    if (!row || picking) return
    setOpen(false)
    setPickError(null)
    setPicking(row)
    onPicking?.(row)
    try {
      const full = await get(`/customers/${row.id}/`)
      setText('')
      onChange(full)
    } catch (e) {
      setPickError(e)
      setOpen(true)                                   // the list stays, to try again
    } finally {
      setPicking(null)
      onPicking?.(null)
    }
  }

  const onKey = (e) => {
    if (!open || !results.length) return
    if (e.key === 'ArrowDown') { e.preventDefault(); setCursor((c) => Math.min(c + 1, results.length - 1)) }
    if (e.key === 'ArrowUp') { e.preventDefault(); setCursor((c) => Math.max(c - 1, 0)) }
    if (e.key === 'Enter') { e.preventDefault(); choose(results[cursor]) }
    if (e.key === 'Escape') setOpen(false)
  }

  if (value) {
    return (
      <div className="cust-card">
        <div className="cust-mark">{initials(value.name)}</div>
        <div className="grow">
          <div style={{ fontWeight: 700, fontSize: 17 }}>{value.name}</div>
          <div className="muted" style={{ fontSize: 14 }}>
            <span className="code">{value.code}</span> · <Icon name="phone" size={13} /> {value.mobile}
            {value.contact_person && ` · ${value.contact_person}`}
          </div>
        </div>
        {!disabled && <Button size="sm" onClick={() => onChange(null)}>Change</Button>}
      </div>
    )
  }
  if (picking) {
    return (
      <div className="cust-card is-loading" aria-busy="true">
        <div className="cust-mark">{initials(picking.name)}</div>
        <div className="grow">
          <div style={{ fontWeight: 700, fontSize: 17 }}>{picking.name}</div>
          <div className="muted row" style={{ fontSize: 14, gap: 8 }}><span className="spin" /> Loading the customer’s details…</div>
        </div>
      </div>
    )
  }

  const exactMobile = /^\d{10}$/.test(text.trim())
  return (
    <div className="picker">
      <div className="row">
        <div className="field grow">
          <label className="label" htmlFor="cust-search">Customer mobile or name</label>
          <input id="cust-search" ref={inputRef} className="input" type="search" autoComplete="off" autoFocus
            inputMode={numeric ? 'numeric' : 'text'} placeholder={numeric ? 'Type the mobile number' : 'Type mobile number or shop name'}
            value={text} onChange={(e) => setText(e.target.value)} onKeyDown={onKey} onFocus={() => results.length && setOpen(true)} />
        </div>
        <button type="button" className="icon-btn" title={numeric ? 'Switch to full keyboard (letters and numbers)' : 'Switch to number pad'}
          onClick={() => { setNumeric((n) => !n); setTimeout(() => inputRef.current?.focus(), 0) }}
          style={{ width: 'auto', padding: '0 12px', fontWeight: 700, fontSize: 13 }}>
          {numeric ? 'ABC' : '123'}
        </button>
        {mayAdd && <Button kind="blue" icon="plus" onClick={() => setAdding(true)}>New</Button>}
      </div>
      {pickError && <div style={{ marginTop: 10 }}><ErrorNote error={pickError} /></div>}

      {open && query.length >= 2 && (
        <div className="picker-results" role="listbox">
          {loading && !results.length ? <div className="empty">Searching…</div>
            : !results.length ? (
              <div className="empty">
                <b>No customer found for “{query}”</b>
                {!mayAdd ? <p className="muted" style={{ marginTop: 6 }}>Ask the owner to add this customer.</p> : <Button kind="primary" icon="plus" onClick={() => { setOpen(false); setAdding(true) }} style={{ marginTop: 10 }}>
                  Add {exactMobile ? query : 'a new customer'}
                </Button>}
              </div>
            ) : results.map((r, i) => (
              <button type="button" key={r.id} className="list-row" role="option" aria-selected={i === cursor}
                onMouseEnter={() => setCursor(i)} onClick={() => choose(r)}>
                <div className="cust-mark" style={{ width: 38, height: 38, fontSize: 14 }}>{initials(r.name)}</div>
                <div className="grow">
                  <b>{r.name}</b>
                  <span>{r.mobile}{r.area ? ` · ${r.area}` : ''}{r.drop_address ? ` · ${r.drop_address}` : ''}</span>
                </div>
                <span className="code">{r.code}</span>
              </button>
            ))}
        </div>
      )}
      {open && <div style={{ position: 'fixed', inset: 0, zIndex: 25 }} onClick={() => setOpen(false)} />}
      {adding && (
        <QuickAddCustomer initial={text.trim()} onClose={() => setAdding(false)}
          onCreated={(c) => { setAdding(false); setText(''); onChange(c) }} />
      )}
    </div>
  )
}
