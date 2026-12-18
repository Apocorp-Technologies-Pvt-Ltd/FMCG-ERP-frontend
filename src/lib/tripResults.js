// lib/tripResults.js — the trip's result form worked out the way the server saves it (logistics record_trip_results):
// line after line, in stop order. So a customer with two orders on one trip has the second line start from what the
// first one leaves — their balance, and the bills the first line's money has already paid. Same rules as the server
// (ledger.services):
//   Deposit: ₹ per can × full cans out − ₹ per can × empties back (any empty can, old ones too).
//   Short (the customer took less, 17 Dec 2026): the bill comes down by the credit note and the cans of what came back
//   come off (lib/short.js), before the money is counted.
//   Money: never more than the customer owes in all (or this order's balance, if more); it pays this order first,
//   then the customer's oldest unpaid bills that are not on this trip (the line's old balance), and only then the
//   customer's other orders on this trip, in line order (each has its own line on the sheet; 16 Dec 2026).
// All money is worked in paise (whole numbers), so no rupee figure picks up a rounding error.
import { orderDeposit } from './cans'
import { num, rupees } from './format'
import { workOutShort } from './short'

const paise = (v) => Math.round(num(v) * 100)

/** What a stop's money lines add up to, in paise (`lines`: [{ amount, … }], one per way it was paid). */
export const linesPaise = (lines) => (lines || []).reduce((s, l) => s + paise(l.amount), 0)

/** stops: the trip's stops still out, in stop order (each with `now`, the figures when the page loaded, and
 *  `short_form`, the invoice's figures for a short delivery).
 *  rows: { [stop id]: { result: '' | 'delivered' | 'short' | 'failed', back, lines: [{ amount, mode, … }], fail_reason,
 *  fail_note, short (lib/short.js blankShort) } }.
 *  bills: { [customer id]: [{ order, balance }] }, each customer's bills, oldest first (from the server).
 *  tripLines: every line of the trip in line order, recorded or not: [{ order (id), stop_no, number }].
 *  Returns { [stop id]: { deposit, after, orderDue, most, left, forLines, problem } } —
 *    deposit   this order's deposit with the empties typed (₹; below zero = given back)
 *    after     the customer's earlier lines on this trip marked Delivered (stop numbers): `left` counts them
 *    orderDue  what this order still owes before this line's money, ₹ ("Full balance"; Delivered lines only, else null)
 *    most      the most this line may take: the customer's dues in all, or this order's balance if more ("All dues")
 *    left      what the customer owes after this line, in ₹ (lines marked Delivered only, else null)
 *    forLines  what this line's money pays on the customer's other lines of this trip: [{ stop_no, number, amount (₹) }]
 *    problem   what stops the save, or null */
export function workOutResults(stops, rows, { perCan, mayPay, bills = {}, tripLines = [] }) {
  const lineOf = Object.fromEntries(tripLines.map((l) => [l.order, l]))
  const customers = {}
  const out = {}
  for (const stop of stops) {
    const id = stop.customer.id
    if (!customers[id]) {
      customers[id] = {
        due: paise(stop.now.customer_due),
        bills: (bills[id] || []).map((b) => ({ order: b.order, balance: paise(b.balance) })), lines: [],
      }
    }
    const c = customers[id]
    const row = rows[stop.id]
    const line = { deposit: num(stop.now.deposit), after: [...c.lines], orderDue: null, most: null, left: null, forLines: [], problem: null }
    out[stop.id] = line
    if (!row) continue
    if (row.result === 'failed') {                       // nothing changes for the customer: the order waits to go again
      if (!row.fail_reason) line.problem = 'Choose why it was not delivered.'
      else if (row.fail_reason === 'other' && !String(row.fail_note || '').trim()) line.problem = 'Write what happened.'
      continue
    }
    if (row.result !== 'delivered' && row.result !== 'short') continue     // left blank: stays out, not sent

    const name = stop.customer.name
    // short: fewer full cans, and the credit note off the bill
    const short = row.result === 'short' ? workOutShort(stop.short_form, row.short, stop.cans_out) : null
    line.short = short
    if (short?.problem) line.problem = short.problem
    // the deposit follows the empties really brought back
    const deposit = paise(orderDeposit(short ? short.cansLeft : stop.cans_out, row.back, num(perCan)))
    line.deposit = deposit / 100
    // the credit comes off as soon as the litres can be worked out (0 until then), so the money shown does not jump
    // when the reason is picked
    const change = deposit - paise(stop.now.deposit) - (short ? paise(short.credit) : 0)
    let bill = c.bills.find((b) => b.order === stop.order.id)
    if (!bill) {                                         // never expected: the server lists every order on the trip
      bill = { order: stop.order.id, balance: paise(stop.now.order_balance) }
      c.bills.push(bill)
    }
    bill.balance += change
    c.due += change
    c.lines.push(stop.stop_no)

    const paid = mayPay ? linesPaise(row.lines) : 0
    const thisOrder = Math.max(bill.balance, 0)
    const most = Math.max(c.due, thisOrder)
    line.orderDue = thisOrder / 100
    line.most = Math.max(most, 0) / 100
    if (paid > most && !line.problem) line.problem = most > 0 ? `${name} owes ${rupees(most / 100)} in all.` : 'Nothing is due.'
    let rest = paid                                      // this order first,
    if (thisOrder > 0) {
      const piece = Math.min(rest, thisOrder)
      bill.balance -= piece
      rest -= piece
    }
    const offTrip = c.bills.filter((b) => !lineOf[b.order])            // then the oldest bills not on this trip,
    const onTrip = tripLines.map((l) => c.bills.find((b) => b.order === l.order)).filter(Boolean)  // then the other lines
    for (const other of [...offTrip, ...onTrip]) {
      if (rest <= 0) break
      if (other === bill || other.balance <= 0) continue
      const piece = Math.min(rest, other.balance)
      other.balance -= piece
      rest -= piece
      const where = lineOf[other.order]
      if (where) line.forLines.push({ stop_no: where.stop_no, number: where.number, amount: piece / 100 })
    }
    c.due -= paid
    line.left = c.due / 100
  }
  return out
}
