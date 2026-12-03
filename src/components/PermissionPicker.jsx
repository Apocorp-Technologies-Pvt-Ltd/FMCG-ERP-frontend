// components/PermissionPicker.jsx — what a counter-staff login may do, the way Django's admin shows it: "Available
// permissions" and "Chosen permissions" side by side, each with a filter, arrows to move the selected ones, and Choose
// all / Remove all. Above them: ready-made sets, and whole areas (Orders, Payments …) on or off in one tap.
// Tap (or click) to select, double-click to move at once. What a permission needs comes with it (taking orders needs
// seeing orders and customers), and removing a permission also removes the ones that need it.
// The list and its wording come from the server (core/permissions.py), which checks every permission again.
import { useMemo, useState } from 'react'
import Icon from '../app/icons'

const text = (p) => `${p.area} | ${p.thing} | ${p.label}`

function Box({ title, hint, items, selected, setSelected, onMove, onAll, allLabel, chosen, filter, setFilter }) {
  const toggle = (perm) => setSelected((s) => {
    const next = new Set(s)
    if (next.has(perm)) next.delete(perm)
    else next.add(perm)
    return next
  })
  return (
    <div className={`perm-box${chosen ? ' chosen' : ''}`}>
      <div className="perm-head"><b>{title}</b><span>{hint}</span></div>
      <label className="perm-filter">
        <Icon name="search" size={15} />
        <input type="search" placeholder="Filter" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label={`Filter ${title.toLowerCase()}`} />
      </label>
      <div className="perm-list" role="listbox" aria-label={title} aria-multiselectable="true">
        {!items.length && <p className="perm-empty">{filter ? 'Nothing matches the filter.' : chosen ? 'None chosen yet.' : 'Everything is chosen.'}</p>}
        {items.map((p) => (
          <button type="button" key={p.perm} role="option" aria-selected={selected.has(p.perm)} className="perm-item"
            onClick={() => toggle(p.perm)} onDoubleClick={() => onMove([p.perm])} title={p.perm}>
            {text(p)}
          </button>
        ))}
      </div>
      <button type="button" className="perm-all" disabled={!items.length} onClick={() => onAll(items.map((p) => p.perm))}>{allLabel}</button>
    </div>
  )
}

export default function PermissionPicker({ value, onChange, access }) {
  const list = useMemo(() => access?.permissions || [], [access])
  const byPerm = useMemo(() => Object.fromEntries(list.map((p) => [p.perm, p])), [list])
  const [filterA, setFilterA] = useState('')
  const [filterC, setFilterC] = useState('')
  const [selA, setSelA] = useState(() => new Set())
  const [selC, setSelC] = useState(() => new Set())
  const chosen = new Set(value)
  const ordered = (set) => list.filter((p) => set.has(p.perm)).map((p) => p.perm)
  const match = (p, f) => !f.trim() || text(p).toLowerCase().includes(f.trim().toLowerCase())

  /** the permissions plus what they need */
  const withNeeds = (perms) => {
    const out = new Set(perms)
    const stack = [...out]
    while (stack.length) {
      (byPerm[stack.pop()]?.needs || []).forEach((n) => { if (!out.has(n)) { out.add(n); stack.push(n) } })
    }
    return out
  }
  /** the permissions plus every chosen one that needs them */
  const withDependents = (perms) => {
    const gone = new Set(perms)
    let grew = true
    while (grew) {
      grew = false
      value.forEach((p) => { if (!gone.has(p) && (byPerm[p]?.needs || []).some((n) => gone.has(n))) { gone.add(p); grew = true } })
    }
    return gone
  }
  const add = (perms) => { onChange(ordered(withNeeds([...chosen, ...perms]))); setSelA(new Set()) }
  const remove = (perms) => { const gone = withDependents(perms); onChange(value.filter((p) => !gone.has(p))); setSelC(new Set()) }

  const areas = [...new Set(list.map((p) => p.area))]
  const areaState = (area) => {
    const all = list.filter((p) => p.area === area)
    const on = all.filter((p) => chosen.has(p.perm)).length
    return on === 0 ? 'none' : on === all.length ? 'all' : 'some'
  }
  const toggleArea = (area) => {
    const perms = list.filter((p) => p.area === area).map((p) => p.perm)
    if (areaState(area) === 'all') remove(perms)
    else add(perms)
  }
  const samePreset = (preset) => preset.perms.length === value.length && preset.perms.every((p) => chosen.has(p))

  return (
    <div className="stack" style={{ gap: 10 }}>
      <div>
        <div className="section-label">Start from</div>
        <div className="row wrap" style={{ gap: 6 }}>
          {(access?.presets || []).map((preset) => (
            <button type="button" key={preset.key} className="chip" aria-pressed={samePreset(preset)} onClick={() => onChange(preset.perms)}>
              {preset.label}
            </button>
          ))}
        </div>
      </div>
      <div>
        <div className="section-label">Whole areas (tap to switch all of an area on or off)</div>
        <div className="row wrap" style={{ gap: 6 }}>
          {areas.map((area) => {
            const state = areaState(area)
            return (
              <button type="button" key={area} className={`chip area-${state}`} aria-pressed={state === 'all'} onClick={() => toggleArea(area)}
                title={state === 'some' ? 'Partly on — tap to switch all on' : undefined}>
                {area}{state === 'some' ? ' (part)' : ''}
              </button>
            )
          })}
        </div>
      </div>
      <div className="perm-picker">
        <Box title="Available permissions" hint="Choose permissions by selecting them, then the → arrow."
          items={list.filter((p) => !chosen.has(p.perm) && match(p, filterA))} selected={selA} setSelected={setSelA}
          onMove={add} onAll={add} allLabel="Choose all →" filter={filterA} setFilter={setFilterA} />
        <div className="perm-arrows">
          <button type="button" aria-label="Choose the selected permissions" disabled={!selA.size} onClick={() => add([...selA])}>
            <Icon name="chevron" size={20} />
          </button>
          <button type="button" aria-label="Remove the selected permissions" disabled={!selC.size} onClick={() => remove([...selC])}>
            <Icon name="chevron" size={20} style={{ transform: 'rotate(180deg)' }} />
          </button>
        </div>
        <Box chosen title="Chosen permissions" hint="Remove permissions by selecting them, then the ← arrow."
          items={list.filter((p) => chosen.has(p.perm) && match(p, filterC))} selected={selC} setSelected={setSelC}
          onMove={remove} onAll={remove} allLabel="← Remove all" filter={filterC} setFilter={setFilterC} />
      </div>
      <p className="muted" style={{ fontSize: 12.5 }}>
        {value.length} of {list.length} chosen. What a permission needs comes with it (taking orders needs seeing orders and customers);
        removing one also removes those that need it. Settings, users and the activity log stay with owners.
      </p>
    </div>
  )
}
