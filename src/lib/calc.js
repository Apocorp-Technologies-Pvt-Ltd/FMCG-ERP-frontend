// lib/calc.js — the same totals the server works out (apps/sales/calc.py), done in whole paise so the screen and
// the printed invoice always agree to the paisa. BigInt keeps large orders exact.
const big = (v, scale) => {
  const [whole, frac = ''] = String(v ?? '0').trim().split('.')
  const padded = (frac + '0'.repeat(scale)).slice(0, scale)
  const n = BigInt((whole || '0').replace(/[^\d-]/g, '') || '0') * 10n ** BigInt(scale) + BigInt(padded || '0')
  return n
}

/** n / d rounded half-up (n, d ≥ 0). */
const divRound = (n, d) => (n * 2n + d) / (2n * d)

/** Splits a flat paise value by weight; rounding paise go to the biggest weight (as share_out on the server). */
function shareOut(value, weights) {
  const total = weights.reduce((a, b) => a + b, 0n)
  const shares = weights.map(() => 0n)
  if (value <= 0n || total <= 0n) return shares
  weights.forEach((w, i) => { shares[i] = divRound(value * w, total) })
  const left = value - shares.reduce((a, b) => a + b, 0n)
  if (left !== 0n) {
    let biggest = 0
    weights.forEach((w, i) => { if (w > weights[biggest]) biggest = i })
    shares[biggest] += left
  }
  return shares
}

/** lines: [{quantity, rate, gst_rate, discount_pct}] (strings or numbers). Returns rupee strings like the server.
 *  freight: transport charged on the bill — shared across lines by value after discount and taxed with them. */
export function computeTotals(lines, discount = 0, withGst = false, intraState = true, freight = 0) {
  const gross = lines.map((l) => divRound(big(l.quantity, 3) * big(l.rate, 2), 1000n))   // paise
  const pcts = lines.map((l) => {                                                          // 12.5 % → 1250
    const p = big(l.discount_pct || 0, 2)
    return p < 0n ? 0n : p > 10000n ? 10000n : p
  })
  const lineDiscounts = gross.map((g, i) => divRound(g * pcts[i], 10000n))
  const amounts = gross.map((g, i) => g - lineDiscounts[i])                               // after the line's discount
  const subtotal = amounts.reduce((a, b) => a + b, 0n)
  let disc = big(discount || 0, 2)
  if (disc < 0n) disc = 0n
  const tooBig = disc > subtotal

  const shares = tooBig ? amounts.map(() => 0n) : shareOut(disc, amounts)
  let fr = big(freight || 0, 2)
  if (fr < 0n) fr = 0n
  const afterDiscount = amounts.map((a, i) => a - shares[i])
  const freightShares = shareOut(fr, afterDiscount.reduce((a, b) => a + b, 0n) > 0n ? afterDiscount : amounts)

  let cgst = 0n
  let sgst = 0n
  let igst = 0n
  if (withGst) {
    lines.forEach((l, i) => {
      const taxable = amounts[i] - shares[i] + freightShares[i]
      const rate = big(l.gst_rate || 0, 2)           // 5% → 500
      if (rate === 0n) return
      if (intraState) {
        const half = divRound(taxable * rate, 20000n)
        cgst += half
        sgst += half
      } else {
        igst += divRound(taxable * rate, 10000n)
      }
    })
  }
  const taxable = subtotal - (tooBig ? 0n : disc) + fr
  const tax = cgst + sgst + igst
  const before = taxable + tax
  const total = divRound(before, 100n) * 100n
  const rs = (p) => {
    const neg = p < 0n
    const v = neg ? -p : p
    return `${neg ? '-' : ''}${v / 100n}.${String(v % 100n).padStart(2, '0')}`
  }
  return {
    amounts: amounts.map(rs),
    lineDiscounts: lineDiscounts.map(rs),
    subtotal: rs(subtotal),
    discount: rs(tooBig ? 0n : disc),
    discountTooBig: tooBig,
    freight: rs(fr),
    taxable: rs(taxable),
    cgst: rs(cgst),
    sgst: rs(sgst),
    igst: rs(igst),
    tax: rs(tax),
    roundOff: rs(total - before),
    total: rs(total),
  }
}

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve',
  'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen']
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety']
const below100 = (n) => (n < 20 ? ONES[n] : TENS[Math.floor(n / 10)] + (n % 10 ? ` ${ONES[n % 10]}` : ''))
const below1000 = (n) => [n >= 100 ? `${ONES[Math.floor(n / 100)]} Hundred` : '', n % 100 ? below100(n % 100) : ''].filter(Boolean).join(' ')

export function numberInWords(n) {
  n = Math.floor(n)
  if (n === 0) return 'Zero'
  const crore = Math.floor(n / 1e7)
  const lakh = Math.floor((n % 1e7) / 1e5)
  const thousand = Math.floor((n % 1e5) / 1000)
  const rest = n % 1000
  return [crore ? `${numberInWords(crore)} Crore` : '', lakh ? `${below100(lakh)} Lakh` : '',
    thousand ? `${below100(thousand)} Thousand` : '', rest ? below1000(rest) : ''].filter(Boolean).join(' ')
}

export function amountInWords(v) {
  const [r, p = '0'] = String(v || '0').split('.')
  const rupees = parseInt(r, 10) || 0
  const paise = parseInt(p.padEnd(2, '0').slice(0, 2), 10) || 0
  return `Rupees ${numberInWords(rupees)}${paise ? ` and ${below100(paise)} Paise` : ''} Only`
}
