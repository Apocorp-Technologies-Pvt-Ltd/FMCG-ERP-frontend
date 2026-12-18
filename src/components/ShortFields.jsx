// components/ShortFields.jsx — a short delivery (the customer took less at the door than was sent), asked as three
// plain questions, top to bottom:
//   1  how much the customer took of each item (what comes back is shown beside it)
//   2  why they took less
//   3  the goods that came back: good or damaged, sent again later or not, and the full cans left with the customer
//      (only once something comes back; the cans are worked out, the stepper corrects them)
// then the bill and the credit note, worked out as the server will (lib/short.js). Used on the order page's delivery
// result and on the trip's results.
import { useAuth } from '../app/auth'
import { Counter } from '../app/ui'
import { decimalInput, digits, num, rupees } from '../lib/format'

// the server's words for what came back, said as answers to the question beside them
const CONDITION_WORDS = { good: 'Good', damaged: 'Damaged' }
const REST_WORDS = { not_needed: 'No, not needed', send_later: 'Yes, on a new order' }

function Choice({ label, options, value, onChange, kind = 'chips', words = {} }) {
  return (
    <div className={kind === 'chips' ? 'short-chips' : 'segmented'} role="group" aria-label={label}>
      {options.map((o) => (
        <button type="button" key={o.value} className={kind === 'chips' ? 'chip' : undefined} aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}>{words[o.value] || o.label}</button>
      ))}
    </div>
  )
}

const badTaken = (l) => Number.isNaN(l.taken) || l.taken < 0 || l.taken > num(l.quantity) || (l.in_cans && !Number.isInteger(l.taken))

/** form: the order's short_form (the invoice's lines and figures); short: the form's state (lib/short.js blankShort);
 *  worked: workOutShort(form, short, cansOut); name: the customer (in the field names, for a trip of many). */
export default function ShortFields({ short, onChange, worked, cansOut, name = '', mayAddOrder = true }) {
  const { meta } = useAuth()
  const set = (changes) => onChange({ ...short, ...changes })
  const at = name ? ` at ${name}` : ''
  const rests = (meta?.short_rests || []).filter((r) => mayAddOrder || r.value !== 'send_later')
  const comesBack = worked.lines.some((l) => l.short > 0)
  const out = num(cansOut)
  const cansBack = Math.max(out - worked.cansLeft, 0)
  const cansChanged = short.cans !== null && short.cans !== undefined && short.cans !== worked.cansWorkedOut
  return (
    <div className="short-fields">
      <section className="short-step">
        <h4 className="short-q"><span className="short-n">1</span>How much did the customer take?</h4>
        <div className="short-lines" role="table" aria-label={`What the customer took${at}`}>
          <div className="short-line short-head" role="row">
            <span role="columnheader">Item</span>
            <span role="columnheader" className="num">Sent</span>
            <span role="columnheader">Customer took</span>
            <span role="columnheader" className="num">Comes back</span>
          </div>
          {worked.lines.map((l) => {
            const bad = badTaken(l)
            return (
              <div key={l.product} className={`short-line${l.short > 0 && !bad ? ' is-short' : ''}`} role="row">
                <span className="short-name" role="cell">{l.name}</span>
                <span className="num muted" role="cell">{num(l.quantity)} {l.unit}</span>
                <span className="short-took" role="cell">
                  <input className="input input-sm short-qty" inputMode={l.in_cans ? 'numeric' : 'decimal'} value={short.taken[l.product] ?? ''}
                    aria-label={`${l.name} taken${at}`} aria-invalid={bad || undefined} onFocus={(e) => e.target.select()}
                    onChange={(e) => set({ taken: { ...short.taken, [l.product]: l.in_cans ? digits(e.target.value, 6) : decimalInput(e.target.value, 3) } })} />
                  <span className="muted">{l.unit}</span>
                </span>
                <span className="num short-back" role="cell">{!bad && l.short > 0 ? `${num(l.short)} ${l.unit}` : '—'}</span>
              </div>
            )
          })}
        </div>
      </section>

      <section className="short-step">
        <h4 className="short-q"><span className="short-n">2</span>Why did they take less?</h4>
        <Choice label={`Why the customer took less${at}`} options={meta?.short_reasons || []} value={short.reason} onChange={(v) => set({ reason: v })} />
        {short.reason && (
          <input className="input input-sm short-note" value={short.note} maxLength={300} aria-label={`Short delivery note${at}`}
            placeholder={short.reason === 'other' ? 'What happened (needed)' : 'Note (optional)'} onChange={(e) => set({ note: e.target.value })} />
        )}
      </section>

      {comesBack && (
        <section className="short-step">
          <h4 className="short-q"><span className="short-n">3</span>The goods coming back</h4>
          <div className="short-asks">
            <span className="short-ask">In what state?</span>
            <Choice kind="segmented" label={`How the goods not taken came back${at}`} options={meta?.short_conditions || []}
              value={short.condition} words={CONDITION_WORDS} onChange={(v) => set({ condition: v })} />
            {rests.length > 1 && <>
              <span className="short-ask">Send them again later?</span>
              <Choice kind="segmented" label={`What happens to the goods not taken${at}`} options={rests} value={short.rest}
                words={REST_WORDS} onChange={(v) => set({ rest: v })} />
            </>}
            {out > 0 && <>
              <span className="short-ask">Full cans left with the customer</span>
              <div className="short-cans">
                <Counter label={`full cans left${at}`} value={worked.cansLeft} max={out}
                  onChange={(v) => set({ cans: v === worked.cansWorkedOut ? null : v })} />
                <span className="muted">
                  of {out} that went{cansBack > 0 ? ` · ${cansBack} come${cansBack === 1 ? 's' : ''} back` : ''}
                  {cansChanged && <> · <button type="button" className="link" onClick={() => set({ cans: null })}>use {worked.cansWorkedOut}</button></>}
                </span>
              </div>
            </>}
          </div>
        </section>
      )}

      <div className={`short-sum${worked.problem ? (worked.todo ? ' is-todo' : ' is-error') : ''}`} aria-live="polite">
        {worked.problem ? <span>{worked.problem}</span> : <>
          <span><span className="muted">Bill</span>{' '}<s className="mono">{rupees(worked.total + worked.credit)}</s>{' '}→{' '}<b className="mono">{rupees(worked.total)}</b></span>
          <span><span className="muted">Credit note</span>{' '}<b className="mono">{rupees(worked.credit)}</b></span>
          {short.rest === 'send_later' && <span className="muted">What came back goes on a new order</span>}
        </>}
      </div>
    </div>
  )
}
