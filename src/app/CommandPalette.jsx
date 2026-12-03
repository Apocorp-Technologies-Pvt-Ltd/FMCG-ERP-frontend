// app/CommandPalette.jsx — Ctrl+K anywhere (as in ApoCorp Finance): jump to a page, a customer or an order.
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { get, qs } from '../lib/api'
import { rupees } from '../lib/format'
import { useAuth } from './auth'
import { buildMenu } from './menu'
import { useDebounced } from './ui'

const TAGS = {
  page: { label: 'Page', color: '#122C41', bg: '#e2e8f0' },
  customer: { label: 'Customer', color: '#1565c0', bg: '#eff6ff' },
  order: { label: 'Order', color: '#5b21b6', bg: '#ede9fe' },
}

export default function CommandPalette() {
  const navigate = useNavigate()
  const { isOwner, can, has } = useAuth()
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [found, setFound] = useState([])
  const [active, setActive] = useState(0)
  const query = useDebounced(text.trim(), 200)
  const listRef = useRef(null)

  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setOpen((o) => !o); setText(''); setActive(0) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    if (!open || query.length < 2) { setFound([]); return undefined }
    let alive = true
    Promise.all([
      get(`/customers/${qs({ search: query, page_size: 6 })}`).catch(() => ({ results: [] })),
      get(`/orders/${qs({ search: query, page_size: 6 })}`).catch(() => ({ results: [] })),
    ]).then(([c, o]) => {
      if (!alive) return
      setFound([
        ...c.results.map((x) => ({ kind: 'customer', label: x.name, hint: `${x.code} · ${x.mobile}${x.cans ? ` · ${x.cans} cans` : ''}`, to: `/customers/${x.id}` })),
        ...o.results.map((x) => ({ kind: 'order', label: `${x.number} — ${x.customer_name}`, hint: `${x.status_label} · ${rupees(x.total)}`, to: `/orders/${x.id}` })),
      ])
    })
    return () => { alive = false }
  }, [query, open])

  const items = useMemo(() => {
    const t = text.trim().toLowerCase()
    const pages = buildMenu(isOwner, {}, can, has).filter((m) => m.path && (!t || m.label.toLowerCase().includes(t)))
      .map((m) => ({ kind: 'page', label: m.label, hint: '', to: m.path }))
    return [...pages, ...found]
  }, [text, found, isOwner, can, has])

  useEffect(() => { listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }) }, [active])

  if (!open) return null
  const go = (item) => { setOpen(false); navigate(item.to) }
  const onKey = (e) => {
    if (e.key === 'Escape') setOpen(false)
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, items.length - 1)) }
    if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)) }
    if (e.key === 'Enter' && items[active]) go(items[active])
  }
  return (
    <div className="palette-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) setOpen(false) }}>
      <div className="palette" role="dialog" aria-modal="true" aria-label="Search and jump">
        <input autoFocus value={text} onChange={(e) => { setText(e.target.value); setActive(0) }} onKeyDown={onKey}
          placeholder="Search pages, customers (name or mobile), orders…" aria-label="Search" />
        <div className="palette-list" role="listbox" ref={listRef}>
          {items.length === 0 && <div style={{ padding: 18, fontSize: 13, color: 'var(--muted)' }}>Nothing found.</div>}
          {items.map((it, i) => (
            <button type="button" key={`${it.kind}-${it.to}`} className="palette-item" role="option" aria-selected={i === active}
              onMouseEnter={() => setActive(i)} onClick={() => go(it)}>
              <span className="palette-tag" style={{ color: TAGS[it.kind].color, background: TAGS[it.kind].bg }}>{TAGS[it.kind].label}</span>
              <span style={{ flex: 1, minWidth: 0 }}><b>{it.label}</b>{it.hint && <small>{it.hint}</small>}</span>
            </button>
          ))}
        </div>
        <div className="palette-foot"><span>↑ ↓ move</span><span>Enter open</span><span>Esc close</span><span style={{ marginLeft: 'auto' }}>Ctrl+K anywhere</span></div>
      </div>
    </div>
  )
}
