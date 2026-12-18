// lib/cans.js — the same can rules as the server (backend/apps/sales/cans.py and ledger/services.py).
// Each flavour is packed in the fewest packs of 10, 5 and 1 litre (whole litres only; flavours never share a pack). The
// 10 L and 5 L packs are the returnable cans, one can each; the 1 to 4 litres left over go in 1 L packs, not in a can.
//   Vanilla 20 L → 2 cans (10 + 10) · Chocolate 15 L → 2 cans (10 + 5) · Strawberry 3 L → no can (3 × 1 L)
//   Mango 23 L → 2 cans, packs 2 × 10 L + 3 × 1 L
// Deposit = ₹ per can × full cans out − ₹ per can × empties back. Any empty can gives its deposit back, whichever order
// it went out with — even one from before the system (the client's rule, 15 Dec 2026). Below zero = money given back:
// it comes off what the customer pays.
import { num } from './format'

export const CAN_LITRES = 10          // one tap on a flavour tile adds a full 10 L can
const PACK_SIZES = [10, 5, 1]
const CAN_SIZES = [10, 5]              // packs that are returnable cans; 1 L packs are not

export const inCans = (product) => !!product && product.unit === 'L' && !!product.returnable_can

export function packsFor(litres) {
  let left = Math.max(0, Math.floor(Math.round(num(litres) * 1000) / 1000))
  const packs = []
  PACK_SIZES.forEach((size) => {
    const count = Math.floor(left / size)
    left -= count * size
    if (count) packs.push([size, count])
  })
  return packs
}

export const packsText = (litres) => packsFor(litres).map(([size, count]) => `${count} × ${size} L`).join(' + ')

/** Returnable cans for one flavour: its 10 L and 5 L packs, one can each (23 L → 2, 15 L → 2, 3 L → 0). */
export const cansFor = (litres) => packsFor(litres).reduce((n, [size, count]) => n + (CAN_SIZES.includes(size) ? count : 0), 0)

/** "1 can", "2 cans", or "no can" (only 1 L packs). */
export const cansText = (cans) => (num(cans) > 0 ? `${num(cans)} ${num(cans) === 1 ? 'can' : 'cans'}` : 'no can')

export function orderDeposit(cansOut, cansBack, rate) {
  return Math.round((num(cansOut) - num(cansBack)) * num(rate) * 100) / 100
}

/** "Take ₹250" / "Give back ₹150" / "₹0" for a deposit. */
export const depositText = (deposit, rupees) => (deposit > 0 ? `Take ${rupees(deposit)}` : deposit < 0 ? `Give back ${rupees(-deposit)}` : '₹0')
