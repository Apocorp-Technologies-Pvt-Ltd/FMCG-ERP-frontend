// lib/tripResults.js — the trip's result form worked out the way the server saves it (logistics record_trip_results):
// line after line, in stop order. So a customer with two orders on one trip has the second line start from what the
// first one leaves — the cans they then hold, the deposit they have paid, their balance, and the bills the first
// line's money has already paid. Same rules as the server (ledger.services):
//   Cans: no more empties back than the customer holds.
//   Deposit: ₹ per can × full cans out − ₹ per can × empties back (never more back than the deposit paid).
//   Money: never more than the customer owes in all (or this order's balance, if more); it pays this order first,
//   then the customer's oldest unpaid bills.
// All money is worked in paise (whole numbers), so no rupee figure picks up a rounding error.
import { orderDeposit } from './cans'
import { num, rupees } from './format'

const paise = (v) => Math.round(num(v) * 100)
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

/** stops: the trip's stops still out, in stop order (each with `now`, the figures when the page loaded).
 *  rows: { [stop id]: { result: '' | 'delivered' | 'failed', back, paid, fail_reason, fail_note } }.
 *  bills: { [customer id]: [{ order, balance }] }, each customer's bills in paying order (from the server).
 *  Returns { [stop id]: { held, after, left, problem } } —
 *    held     the cans the customer holds before this line
 *    after    the customer's earlier lines on this trip marked Delivered (stop numbers): `held` counts them
 *    left     what the customer owes after this line, in ₹ (lines marked Delivered only, else null)
 *    problem  what stops the save, or null */
export function workOutResults(stops, rows, { perCan, mayPay, bills = {} }) {
  const customers = {}
  const out = {}
  for (const stop of stops) {
    const id = stop.customer.id
    if (!customers[id]) {
      customers[id] = {
        cans: num(stop.now.held_cans), deposit: paise(stop.now.held_deposit), due: paise(stop.now.customer_due),
        bills: (bills[id] || []).map((b) => ({ order: b.order, balance: paise(b.balance) })), lines: [],
      }
    }
    const c = customers[id]
    const row = rows[stop.id]
    const line = { held: c.cans, after: [...c.lines], left: null, problem: null }
    out[stop.id] = line
    if (!row) continue
    if (row.result === 'failed') {                       // nothing changes for the customer: the order waits to go again
      if (!row.fail_reason) line.problem = 'Choose why it was not delivered.'
      else if (row.fail_reason === 'other' && !String(row.fail_note || '').trim()) line.problem = 'Write what happened.'
      continue
    }
    if (row.result !== 'delivered') continue             // left blank: stays out, not sent

    const name = stop.customer.name
    const previous = row.allow_previous ? Math.max(0, row.back - Math.max(0, c.cans)) : 0
    if (!row.allow_previous && row.back > c.cans) line.problem = `${name} holds only ${plural(c.cans, 'can')}.`
    // the deposit follows the empties really brought back, against the deposit the customer has paid by now
    const deposit = paise(orderDeposit(stop.cans_out, row.back, num(perCan), c.deposit / 100))
    const change = deposit - paise(stop.now.deposit)
    let bill = c.bills.find((b) => b.order === stop.order.id)
    if (!bill) {                                         // never expected: the server lists every order on the trip
      bill = { order: stop.order.id, balance: paise(stop.now.order_balance) }
      c.bills.push(bill)
    }
    bill.balance += change
    c.due += change
    c.cans += stop.cans_out - (row.back - previous)
    c.deposit += deposit
    c.lines.push(stop.stop_no)

    const paid = mayPay ? paise(row.paid) : 0
    const thisOrder = Math.max(bill.balance, 0)
    const most = Math.max(c.due, thisOrder)
    if (paid > most && !line.problem) line.problem = most > 0 ? `${name} owes ${rupees(most / 100)} in all.` : 'Nothing is due.'
    let rest = paid                                      // this order first, then the oldest unpaid bills
    if (thisOrder > 0) {
      const piece = Math.min(rest, thisOrder)
      bill.balance -= piece
      rest -= piece
    }
    for (const other of c.bills) {
      if (rest <= 0) break
      if (other === bill || other.balance <= 0) continue
      const piece = Math.min(rest, other.balance)
      other.balance -= piece
      rest -= piece
    }
    c.due -= paid
    line.left = c.due / 100
  }
  return out
}
