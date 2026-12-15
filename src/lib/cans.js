// lib/cans.js — the same can rules as the server (backend/apps/sales/cans.py and ledger/services.py).
// Each flavour goes in its OWN 10-litre cans; inside, the mix is in packs of 10, 5 and 1 litre (whole litres only).
//   Chocolate 23 L → 3 cans (10 + 10 + 3), packs 2 × 10 L + 3 × 1 L
// Deposit = ₹ per can × full cans out − ₹ per can × empties back. Any empty can gives its deposit back, whichever order
// it went out with — even one from before the system (the client's rule, 15 Dec 2026). Below zero = money given back:
// it comes off what the customer pays.
import { num } from './format'

export const CAN_LITRES = 10
const PACK_SIZES = [10, 5, 1]

export const inCans = (product) => !!product && product.unit === 'L' && !!product.returnable_can

export const cansFor = (litres) => (num(litres) > 0 ? Math.ceil(Math.round(num(litres) * 1000) / 1000 / CAN_LITRES) : 0)

export function packsFor(litres) {
  let left = Math.floor(num(litres))
  const packs = []
  PACK_SIZES.forEach((size) => {
    const count = Math.floor(left / size)
    left -= count * size
    if (count) packs.push([size, count])
  })
  return packs
}

export const packsText = (litres) => packsFor(litres).map(([size, count]) => `${count} × ${size} L`).join(' + ')

export function orderDeposit(cansOut, cansBack, rate) {
  return Math.round((num(cansOut) - num(cansBack)) * num(rate) * 100) / 100
}

/** "Take ₹250" / "Give back ₹150" / "₹0" for a deposit. */
export const depositText = (deposit, rupees) => (deposit > 0 ? `Take ${rupees(deposit)}` : deposit < 0 ? `Give back ${rupees(-deposit)}` : '₹0')
