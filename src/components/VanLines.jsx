// components/VanLines.jsx — van stock (17 Dec 2026): a short list of products and how much of each — the extra loaded
// on the van when a trip goes out, or the extra given from it at a stop. The mix is in whole litres (packed in 10 / 5 /
// 1 L packs; the 10 L and 5 L are cans), so each line shows its cans.
import { useEffect, useState } from 'react'
import { Button } from '../app/ui'
import { get } from '../lib/api'
import { cansFor, cansText, inCans } from '../lib/cans'
import { decimalInput, num, qty, rupees } from '../lib/format'

export const blankVanLine = () => ({ product: '', quantity: '' })

/** The products that can go on a van (switched on), or null while loading. */
export function useActiveProducts() {
  const [products, setProducts] = useState(null)
  useEffect(() => {
    let alive = true
    get('/products/?active=1').then((list) => { if (alive) setProducts(list) }).catch(() => { if (alive) setProducts([]) })
    return () => { alive = false }
  }, [])
  return products
}

/** The lines ready to send: [{product, quantity}] — only the complete ones. */
export const vanBody = (lines) => lines.filter((l) => l.product && num(l.quantity) > 0)
  .map((l) => ({ product: Number(l.product), quantity: l.quantity }))

/** What is wrong with the lines, or null: a product without a quantity, a quantity without a product, more than is left. */
export function vanProblem(lines, products, left = null) {
  for (const l of lines) {
    const product = (products || []).find((p) => String(p.id) === l.product)
    if (l.product && !(num(l.quantity) > 0)) return `${product?.name || 'A product'}: enter how much.`
    if (!l.product && num(l.quantity) > 0) return 'Choose the product for each line.'
    if (left && product && num(l.quantity) > num(left[product.id])) {
      return `Only ${qty(left[product.id] || 0)} ${product.unit} ${product.name} is left on the van.`
    }
  }
  return null
}

/** lines: [{product (id as text), quantity (text)}]. `left`: {product id: how much is left on the van} when giving from
 *  it (only those products are offered), null when loading extra (any product). `rates`: {product id: rate} to show
 *  each line's value. `label` names the fields ("Extra on the van: Chocolate"). */
export default function VanLines({ lines, onChange, products, left = null, rates = null, label = 'Extra on the van' }) {
  const set = (i, changes) => onChange(lines.map((l, j) => (j === i ? { ...l, ...changes } : l)))
  const offered = left ? products.filter((p) => num(left[p.id]) > 0) : products
  return (
    <div className="van-lines">
      {lines.map((l, i) => {
        const product = products.find((p) => String(p.id) === l.product)
        const quantity = num(l.quantity)
        const taken = new Set(lines.filter((_, j) => j !== i).map((o) => o.product))
        const choices = offered.filter((p) => !taken.has(String(p.id)) || String(p.id) === l.product)
        if (product && !choices.includes(product)) choices.push(product)
        const over = left && product && quantity > num(left[product.id])
        const notes = [product && quantity > 0 && inCans(product) ? cansText(cansFor(quantity)) : '',
          product && quantity > 0 && rates?.[product.id] !== undefined ? rupees(quantity * num(rates[product.id])) : '']
        return (
          <div className="van-line" key={i}>
            <select className="select" aria-label={`${label}: product ${i + 1}`} value={l.product}
              onChange={(e) => set(i, { product: e.target.value })}>
              <option value="">Choose a product…</option>
              {choices.map((p) => (
                <option key={p.id} value={String(p.id)}>{p.name}{left ? ` — ${qty(left[p.id] || 0)} ${p.unit} left` : ''}</option>
              ))}
            </select>
            <div className="van-qty">
              <input className="input" inputMode={product && !inCans(product) ? 'decimal' : 'numeric'} value={l.quantity} placeholder="0"
                aria-label={`${label}: ${product ? product.name : `line ${i + 1}`}`} onFocus={(e) => e.target.select()}
                onChange={(e) => set(i, { quantity: decimalInput(e.target.value, product && inCans(product) ? 0 : 3) })} />
              <span>{product?.unit || 'L'}</span>
            </div>
            <span className={`van-note${over ? ' field-error' : ''}`}>
              {over ? `Only ${qty(left[product.id])} ${product.unit} left` : notes.filter(Boolean).join(' · ')}
            </span>
            <button type="button" className="link" aria-label={`Remove ${product ? product.name : `line ${i + 1}`}`}
              onClick={() => onChange(lines.filter((_, j) => j !== i))}>Remove</button>
          </div>
        )
      })}
      {(!left || offered.length > lines.length) && (
        <div><Button size="sm" kind="ghost" icon="plus" onClick={() => onChange([...lines, blankVanLine()])}>Add a product</Button></div>
      )}
    </div>
  )
}
