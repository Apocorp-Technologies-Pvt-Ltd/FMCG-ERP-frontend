// lib/short.js — a short delivery (the customer took less at the door than was sent) worked out on screen exactly as
// the server does (sales.services.short_bill / apply_short_supply), so the form shows the bill, the credit note and
// the cans before saving:
//   the bill   the invoice's lines at the quantities taken, at the invoice's rates, line discounts and GST; the ₹
//              discount shrinks in step with the sub-total, the freight stays as charged (the van still went)
//   credit     invoice total − that bill (the credit note)
//   cans       the cans of what was not taken come back: full cans out − (cans the items needed − cans they need now)
import { computeTotals } from './calc'
import { cansFor } from './cans'
import { num } from './format'

const paise = (v) => BigInt(Math.round(num(v) * 100))
const rupeeText = (p) => `${p / 100n}.${String(p % 100n).padStart(2, '0')}`

/** A short delivery's blank form for one order: every item at what was sent (the counter types what was taken). */
export const blankShort = (form) => ({
  taken: Object.fromEntries((form?.lines || []).map((l) => [l.product, String(num(l.quantity))])),
  reason: '', note: '', condition: 'good', rest: 'not_needed', cans: null,
})

/** form: the order's short_form from the server ({lines: [{product, name, unit, quantity, rate, discount_pct, gst_rate,
 *  in_cans}], subtotal, discount, freight, total, with_gst, intra_state}); short: the form's state (blankShort);
 *  cansOut: full cans that went with the order.
 *  Returns { total, credit, discount, cansWorkedOut, cansLeft, lines: [{…line, taken, short}], problem, todo }
 *  (todo: the problem is a step not done yet, not a mistake). */
export function workOutShort(form, short, cansOut) {
  const lines = (form?.lines || []).map((l) => {
    const typed = short?.taken?.[l.product]
    const taken = typed === undefined || typed === '' ? NaN : Number(typed)
    return { ...l, taken, short: Number.isNaN(taken) ? 0 : num(l.quantity) - taken }
  })
  let problem = null
  for (const l of lines) {
    if (problem) break
    if (Number.isNaN(l.taken)) problem = `${l.name}: enter what the customer took.`
    else if (l.taken < 0 || l.taken > num(l.quantity)) problem = `${l.name}: from 0 to ${num(l.quantity)} ${l.unit} (what was sent).`
    else if (l.in_cans && !Number.isInteger(l.taken)) problem = `${l.name}: enter whole litres.`
  }
  const typedOk = !problem                       // every number typed is a number the customer could have taken
  if (!problem && lines.every((l) => l.short === 0)) problem = 'Lower the number the customer took for what came back.'
  if (!problem && lines.every((l) => l.taken === 0)) problem = 'Nothing was taken: record it as Not delivered.'
  if (!problem && !short?.reason) problem = 'Choose why the customer took less.'
  if (!problem && short.reason === 'other' && !String(short.note || '').trim()) problem = 'Write why the customer took less.'
  // a step not done yet (shown as a hint), not a mistake (shown in red)
  const todo = typedOk && !!problem && problem !== 'Nothing was taken: record it as Not delivered.'

  const before = lines.reduce((n, l) => n + (l.in_cans ? cansFor(l.quantity) : 0), 0)
  const after = lines.reduce((n, l) => n + (l.in_cans && !Number.isNaN(l.taken) ? cansFor(Math.max(l.taken, 0)) : 0), 0)
  const cansWorkedOut = Math.max(num(cansOut) - (before - after), 0)
  const cansLeft = short?.cans === null || short?.cans === undefined ? cansWorkedOut : short.cans
  if (!problem && cansLeft > num(cansOut)) problem = `Only ${num(cansOut)} full cans went with this order.`

  if (problem && lines.some((l) => Number.isNaN(l.taken) || l.taken < 0)) {
    return { total: num(form?.total), credit: 0, discount: num(form?.discount), cansWorkedOut, cansLeft, lines, problem, todo }
  }
  const items = lines.map((l) => ({ quantity: String(Math.min(Math.max(l.taken, 0), num(l.quantity))), rate: l.rate,
    gst_rate: l.gst_rate, discount_pct: l.discount_pct }))
  const subtotal = paise(computeTotals(items, 0, form.with_gst, form.intra_state).subtotal)
  const oldSubtotal = paise(form.subtotal)
  const oldDiscount = paise(form.discount)
  const discount = oldDiscount > 0n && oldSubtotal > 0n ? (oldDiscount * subtotal * 2n + oldSubtotal) / (2n * oldSubtotal) : 0n
  const bill = computeTotals(items, rupeeText(discount), form.with_gst, form.intra_state, form.freight)
  const total = num(bill.total)
  const credit = Math.round((num(form.total) - total) * 100) / 100
  if (!problem && credit <= 0) problem = 'What was not taken is too little to change the bill.'
  return { total, credit, discount: Number(discount) / 100, cansWorkedOut, cansLeft, lines, problem, todo: todo && !!problem }
}

/** The short part of a delivery the server takes ({lines, reason, note, condition, rest, cans_out}). */
export const shortBody = (short) => ({
  lines: Object.entries(short.taken).map(([product, taken]) => ({ product: Number(product), taken: String(taken) })),
  reason: short.reason, note: short.note, condition: short.condition, rest: short.rest,
  ...(short.cans === null || short.cans === undefined ? {} : { cans_out: short.cans }),
})

/** "Chocolate 10 of 20 L, Mango 0 of 7 L" — what was taken short. */
export const shortItems = (worked) => worked.lines.filter((l) => l.short > 0)
  .map((l) => `${l.name} ${l.taken} of ${num(l.quantity)} ${l.unit}`).join(', ')
