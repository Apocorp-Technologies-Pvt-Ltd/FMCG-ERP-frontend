// app/ui.jsx — shared building blocks in the ApoCorp Finance look (financeUI.jsx), sized for touch on tablets.
import { createContext, useCallback, useContext, useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import bannerImg from '../assets/banner.jpg'
import Icon from './icons'
import { num, rupees, STATUS } from '../lib/format'

/* ── hooks ─────────────────────────────────────────────────────────────────────────────────────────────────────── */

export function useMedia(query) {
  const get = () => (typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(query).matches : false)
  const [match, setMatch] = useState(get)
  useEffect(() => {
    const m = window.matchMedia(query)
    const on = () => setMatch(m.matches)
    on()
    m.addEventListener('change', on)
    return () => m.removeEventListener('change', on)
  }, [query])
  return match
}

/** Loads data and re-loads when `deps` change: { data, error, loading, reload, setData }.
 *  Only the newest request may update the screen, so a slow older answer never overwrites a newer one. */
export function useLoad(loader, deps = []) {
  const [state, setState] = useState({ data: null, error: null, loading: true })
  const run = useRef(0)
  const latest = useRef(loader)
  useEffect(() => { latest.current = loader })
  const key = JSON.stringify(deps)
  const reload = useCallback(() => {
    const id = ++run.current
    setState((s) => ({ ...s, loading: true, error: null }))
    return latest.current()
      .then((data) => { if (id === run.current) setState({ data, error: null, loading: false }) })
      .catch((error) => { if (id === run.current) setState((s) => ({ ...s, error, loading: false })) })
  }, [])
  useEffect(() => { reload() }, [key, reload])
  const setData = useCallback((data) => setState((s) => ({ ...s, data: typeof data === 'function' ? data(s.data) : data })), [])
  return { ...state, reload, setData }
}

/** Value that settles after the user stops typing. */
export function useDebounced(value, ms = 300) {
  const [v, setV] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms)
    return () => clearTimeout(t)
  }, [value, ms])
  return v
}

/* ── toasts (Finance useToast) ─────────────────────────────────────────────────────────────────────────────────── */

const ToastContext = createContext(() => {})

export function ToastProvider({ children }) {
  const [items, setItems] = useState([])
  const push = useCallback((message, kind = 'ok') => {
    const id = Math.random().toString(36).slice(2)
    setItems((list) => [...list.slice(-2), { id, message, kind }])
    setTimeout(() => setItems((list) => list.filter((t) => t.id !== id)), kind === 'error' ? 7000 : 3800)
  }, [])
  return (
    <ToastContext.Provider value={push}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={`toast ${t.kind}`}>
            <span>{t.message}</span>
            <button type="button" aria-label="Close" onClick={() => setItems((l) => l.filter((x) => x.id !== t.id))}>×</button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  )
}

export const useToast = () => useContext(ToastContext)

/* ── buttons and fields ────────────────────────────────────────────────────────────────────────────────────────── */

export function Button({ kind = 'outline', size, icon, busy, block, className = '', children, ...rest }) {
  return (
    <button type="button" className={`btn btn-${kind}${size ? ` btn-${size}` : ''}${block ? ' btn-block' : ''} ${className}`}
      disabled={busy || rest.disabled} {...rest}>
      {busy ? <span className="spin" /> : icon ? <Icon name={icon} size={size === 'lg' ? 18 : 15} /> : null}
      {children}
    </button>
  )
}

/** White button on a page banner (Finance bannerBtn); ghost = the see-through one. */
export function BannerButton({ ghost, icon, busy, children, ...rest }) {
  return (
    <button type="button" className={`banner-btn${ghost ? ' ghost' : ''}`} disabled={busy || rest.disabled} {...rest}>
      {busy ? <span className="spin" /> : icon && <Icon name={icon} size={15} />}
      {children}
    </button>
  )
}

/** Finance Field: the label sits above the box. */
export function Field({ label, required, error, hint, className = '', children, htmlFor }) {
  return (
    <div className={`field${error ? ' has-error' : ''} ${className}`}>
      {label && <label className="label" htmlFor={htmlFor}>{label}{required && <span className="req">*</span>}</label>}
      {children}
      {error ? <span className="field-error">{Array.isArray(error) ? error[0] : error}</span> : hint ? <span className="field-hint">{hint}</span> : null}
    </div>
  )
}

export function Input({ label, required, error, hint, className, fieldClass, ...rest }) {
  const id = useId()
  return (
    <Field label={label} required={required} error={error} hint={hint} className={fieldClass} htmlFor={id}>
      <input id={id} className={`input ${className || ''}`} {...rest} />
    </Field>
  )
}

export function Textarea({ label, required, error, hint, fieldClass, ...rest }) {
  const id = useId()
  return (
    <Field label={label} required={required} error={error} hint={hint} className={fieldClass} htmlFor={id}>
      <textarea id={id} className="textarea" {...rest} />
    </Field>
  )
}

export function Select({ label, required, error, hint, fieldClass, options = [], placeholder, children, ...rest }) {
  const id = useId()
  return (
    <Field label={label} required={required} error={error} hint={hint} className={fieldClass} htmlFor={id}>
      <select id={id} className="select" {...rest}>
        {placeholder !== undefined && <option value="">{placeholder}</option>}
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        {children}
      </select>
    </Field>
  )
}

export function SearchInput({ value, onChange, placeholder, ...rest }) {
  return (
    <div className="search-box">
      <Icon name="search" size={15} />
      <input className="input" type="search" value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} {...rest} />
    </div>
  )
}

export function Segmented({ value, onChange, options, ariaLabel }) {
  return (
    <div className="segmented" role="group" aria-label={ariaLabel}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)}>{o.label}</button>
      ))}
    </div>
  )
}

export function Switch({ checked, onChange, label, disabled }) {
  return (
    <label className="switch" style={disabled ? { opacity: .6, cursor: 'not-allowed' } : undefined}>
      <input type="checkbox" checked={!!checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className="track" />
      {label && <span>{label}</span>}
    </label>
  )
}

export function Check({ checked, onChange, children }) {
  return (
    <label className="check">
      <input type="checkbox" checked={!!checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{children}</span>
    </label>
  )
}

/** Whole-number counter with − / + buttons (cans). */
export function Counter({ value, onChange, min = 0, max = 1000, label }) {
  const top = Number.isFinite(max) ? max : 1000                 // a missing limit never turns the number into NaN
  const now = Number.isFinite(value) ? value : min
  const set = (v) => onChange(Math.max(min, Math.min(top, Number.isFinite(v) ? v : min)))
  return (
    <div className="stepper" role="group" aria-label={label}>
      <button type="button" aria-label={`Less ${label || ''}`} disabled={now <= min} onClick={() => set(now - 1)}>−</button>
      <input inputMode="numeric" aria-label={label} value={now}
        onChange={(e) => set(parseInt(e.target.value.replace(/\D/g, '') || '0', 10))} onFocus={(e) => e.target.select()} />
      <button type="button" aria-label={`More ${label || ''}`} disabled={now >= top} onClick={() => set(now + 1)}>+</button>
    </div>
  )
}

/* ── page parts ────────────────────────────────────────────────────────────────────────────────────────────────── */

/** Finance PageBanner: the ERP picture behind a dark gradient, the page name, and the main actions. */
export function PageHead({ title, count, sub, back, actions, eyebrow = 'Sales & Logistics', compact }) {
  const navigate = useNavigate()
  return (
    <div className={`banner${compact ? ' compact' : ''}`}
      style={{ backgroundImage: `linear-gradient(120deg, rgba(11,30,45,0.9), rgba(11,30,45,0.6)), url(${bannerImg})` }}>
      <div className="banner-text">
        <p className="banner-eyebrow">{eyebrow}</p>
        <h1 className="banner-title">{title}{count !== undefined && count !== null && <span style={{ fontWeight: 500, opacity: .7 }}> ({count})</span>}</h1>
        {sub && <p className="banner-sub">{sub}</p>}
      </div>
      {(actions || back) && (
        <div className="banner-actions">
          {back && <BannerButton ghost icon="back" onClick={() => (typeof back === 'string' ? navigate(back) : navigate(-1))}>Back</BannerButton>}
          {actions}
        </div>
      )}
    </div>
  )
}

export function Card({ title, sub, actions, children, pad = true, className = '', bar }) {
  return (
    <section className={`card ${className}`}>
      {(title || actions) && (
        <header className="card-head">
          <div>
            {title && <h2 className="card-title">{title}</h2>}
            {sub && <p className="card-sub">{sub}</p>}
          </div>
          {actions && <div className="card-actions">{actions}</div>}
        </header>
      )}
      {bar && <div className="card-bar">{bar}</div>}
      {pad ? <div className="card-body">{children}</div> : children}
    </section>
  )
}

/** Finance StatCard. tone: good | bad | warn. */
export function StatCard({ label, value, sub, tone, onClick }) {
  const Tag = onClick ? 'button' : 'div'
  return (
    <Tag type={onClick ? 'button' : undefined} className="stat" onClick={onClick}>
      <p className="stat-label">{label}</p>
      <p className={`stat-value ${tone || ''}`}>{value}</p>
      {sub && <p className="stat-sub">{sub}</p>}
    </Tag>
  )
}

export function Figure({ label, value, tone }) {
  return <div className="figure"><span>{label}</span><b className={tone || ''}>{value}</b></div>
}

export function StatusBadge({ status, label }) {
  return <span className={`badge s-${status}`}>{label || STATUS[status] || status}</span>
}

/** An order's status, or “Needs approval” while it waits over the customer's credit limit. */
export function OrderBadge({ order, label }) {
  if (order.approval === 'awaiting' && order.status !== 'cancelled') {
    return <span className="badge s-awaiting" title="Over the customer's credit limit: waits for the owner's approval">Needs approval</span>
  }
  if (order.short && order.status === 'delivered') {          // the customer took less (a credit note brought the bill down)
    return <StatusBadge status={order.status} label={`${label || 'Delivered'} – short`} />
  }
  return <StatusBadge status={order.status} label={label} />
}

/** The customer's money in one line, worded the same on every screen: what they owe in total and, when it differs
 *  from their unpaid bills, why (money paid extra); and any advance kept for orders not billed yet. `account` is the
 *  server's customer balance (due, unpaid_bills, paid_extra, advance). */
export function BalanceNote({ account, name = 'This customer', style }) {
  if (!account) return null
  const due = num(account.due)
  const unpaid = num(account.unpaid_bills)
  const extra = num(account.paid_extra)
  const advance = num(account.advance)
  const some = (n) => n >= 0.005
  let head
  let why = null
  if (some(due)) {
    head = <>{name} owes <b>{rupees(due)}</b> in total</>
    if (some(extra)) why = <>unpaid bills {rupees(unpaid)} less {rupees(extra)} credit (paid extra or cans given back)</>
  } else if (some(-due)) {
    head = <>{name} owes nothing and has <b>{rupees(-due)}</b> in credit (paid extra or cans given back)</>
    if (some(unpaid)) why = <>{rupees(extra)} credit less unpaid bills {rupees(unpaid)}</>
  } else {
    head = <>{name} owes nothing</>
    if (some(unpaid)) why = <>unpaid bills {rupees(unpaid)} are covered by their credit</>
  }
  return (
    <div className={`can-note${some(due) ? ' due' : ''}`} style={style}>
      {head}{why && <>: {why}</>}.
      {some(advance) && <> {rupees(advance)} is paid in advance for orders not billed yet.</>}
    </div>
  )
}

export function ErrorNote({ error, onRetry }) {
  if (!error) return null
  return (
    <div className="alert alert-error" role="alert">
      <Icon name="alert" size={16} />
      <div className="grow">
        {error.message || String(error)}
        {error.problems?.length > 0 && <ul>{error.problems.map((p) => <li key={p}>{p}</li>)}</ul>}
      </div>
      {onRetry && <button type="button" className="btn btn-ghost btn-sm" onClick={onRetry}>Try again</button>}
    </div>
  )
}

export function Loading({ label = 'Loading…' }) {
  return <div className="tbl-loading"><span className="ring" />{label}</div>
}

export function Empty({ title, children, icon = 'invoice', action }) {
  return (
    <div className="empty">
      <span className="empty-icon"><Icon name={icon} size={22} /></span>
      {title && <b>{title}</b>}
      {children && <p>{children}</p>}
      {action}
    </div>
  )
}

/**
 * A Finance table on laptops and tablets that turns into tappable cards on a narrow page.
 * columns: [{ key, label, render?, num?, className? }];  card(row) → { title, right, lines: [] }
 */
export function DataTable({ columns, rows, loading, empty = 'Nothing here yet.', onRow, card, rowClass, footer }) {
  return (
    <div className={card ? 'has-cards' : ''}>
      <div className="table-wrap">
        <table className="tbl">
          <thead>
            <tr>{columns.map((c) => <th key={c.key} className={`${c.num ? 'num' : ''} ${c.className || ''}`}>{c.label}</th>)}</tr>
          </thead>
          <tbody>
            {loading && !rows?.length ? (
              <tr><td colSpan={columns.length}><Loading /></td></tr>
            ) : !rows?.length ? (
              <tr><td colSpan={columns.length} className="tbl-empty">{empty}</td></tr>
            ) : rows.map((row, i) => (
              <tr key={row.id ?? i} className={`${onRow ? 'clickable' : ''} ${rowClass ? rowClass(row) : ''}`}
                onClick={onRow ? () => onRow(row) : undefined}>
                {columns.map((c) => (
                  <td key={c.key} className={`${c.num ? 'num' : ''} ${c.className || ''}`}>
                    {c.render ? c.render(row) : row[c.key] ?? '—'}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
          {footer && rows?.length > 0 && <tfoot>{footer}</tfoot>}
        </table>
      </div>
      {card && (
        <div className="cards">
          {loading && !rows?.length ? <Loading /> : !rows?.length ? <div className="tbl-empty">{empty}</div> : rows.map((row, i) => {
            const c = card(row)
            return (
              <button type="button" key={row.id ?? i} className="card-row" onClick={onRow ? () => onRow(row) : undefined}>
                <div className="card-row-top"><span className="card-row-title">{c.title}</span>{c.right}</div>
                {c.lines?.length > 0 && <div className="card-row-sub">{c.lines.filter(Boolean).map((l, j) => <span key={j}>{l}</span>)}</div>}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

export function Pager({ page, count, pageSize = 50, onPage }) {
  const pages = Math.max(1, Math.ceil((count || 0) / pageSize))
  if (pages <= 1) return null
  return (
    <div className="pager">
      <span>Page {page} of {pages} · {count} records</span>
      <div className="row" style={{ gap: 6 }}>
        <Button size="sm" icon="back" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</Button>
        <Button size="sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>Next <Icon name="chevron" size={14} /></Button>
      </div>
    </div>
  )
}

export function Tabs({ value, onChange, tabs, standalone }) {
  return (
    <div className={`tabs${standalone ? ' standalone' : ''}`} role="tablist">
      {tabs.map((t) => (
        <button key={t.value} type="button" role="tab" aria-selected={value === t.value} onClick={() => onChange(t.value)}>
          {t.label}{t.count > 0 && <span className="count">{t.count}</span>}
        </button>
      ))}
    </div>
  )
}

/** Period chips like Finance DateRangeBar: This month, Last month, This quarter, This year (financial), or own dates. */
export function PeriodBar({ from, to, onChange, presets }) {
  return (
    <>
      <Input label="From" type="date" value={from} max={to} fieldClass="narrow" onChange={(e) => onChange(e.target.value, to)} />
      <Input label="To" type="date" value={to} min={from} fieldClass="narrow" onChange={(e) => onChange(from, e.target.value)} />
      <div className="row wrap" style={{ gap: 6, flex: '1 1 300px' }}>
        {presets.map((p) => (
          <button type="button" key={p.label} className="chip" aria-pressed={p.from === from && p.to === to} onClick={() => onChange(p.from, p.to)}>{p.label}</button>
        ))}
      </div>
    </>
  )
}

/* ── modals (Finance Modal) ────────────────────────────────────────────────────────────────────────────────────── */

export function Modal({ title, sub, onClose, children, footer, size = '', busy }) {
  const box = useRef(null)
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && !busy) { e.stopPropagation(); onClose() } }
    window.addEventListener('keydown', onKey, true)
    const first = box.current?.querySelector('input:not([type=hidden]):not([disabled]), select, textarea')
    if (first && window.matchMedia('(pointer: fine)').matches) first.focus()
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose, busy])
  return createPortal(
    <div className="modal-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose() }}>
      <div className={`modal ${size}`} role="dialog" aria-modal="true" aria-label={title} ref={box}>
        <div className="modal-head">
          <div>
            <h2>{title}</h2>
            {sub && <p>{sub}</p>}
          </div>
          <button type="button" className="btn btn-ghost" aria-label="Close" onClick={onClose} disabled={busy}><Icon name="x" size={16} /></button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>,
    document.body,
  )
}

/** Asks for a reason (cancellations). onConfirm(reason) may throw an ApiError, which is shown. */
export function ReasonModal({ title, intro, confirmLabel, suggestions = [], onConfirm, onClose }) {
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const submit = async () => {
    setBusy(true)
    setError(null)
    try {
      await onConfirm(reason.trim())
    } catch (e) {
      setError(e)
      setBusy(false)
    }
  }
  return (
    <Modal title={title} sub={intro} onClose={onClose} busy={busy} size="small" footer={<>
      <Button onClick={onClose} disabled={busy}>Back</Button>
      <Button kind="danger" busy={busy} disabled={reason.trim().length < 3} onClick={submit}>{confirmLabel}</Button>
    </>}>
      <div className="stack">
        {suggestions.length > 0 && (
          <div className="row wrap" style={{ gap: 6 }}>
            {suggestions.map((s) => <button key={s} type="button" className="chip" aria-pressed={reason === s} onClick={() => setReason(s)}>{s}</button>)}
          </div>
        )}
        <Textarea label="Reason" required value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} rows={3} />
        <ErrorNote error={error} />
      </div>
    </Modal>
  )
}
