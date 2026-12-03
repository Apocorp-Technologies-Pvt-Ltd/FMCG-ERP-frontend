// lib/format.js — Indian money, quantities, dates and labels.
const money2 = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const money0 = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 })

export const num = (v) => {
  const n = typeof v === 'number' ? v : parseFloat(v)
  return Number.isFinite(n) ? n : 0
}

/** ₹1,25,000.00 */
export const rupees = (v, { decimals = true } = {}) => `₹${(decimals ? money2 : money0).format(num(v))}`
export const amount = (v) => money2.format(num(v))

/** 2.500 → "2.5", 5.000 → "5" */
export function qty(v) {
  const n = num(v)
  return Number.isInteger(n) ? String(n) : String(parseFloat(n.toFixed(3)))
}

const DAY = new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
const DAY_SHORT = new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short' })
const TIME = new Intl.DateTimeFormat('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true })

/** "2026-11-25" (a date) is read as that calendar day, never shifted by time zones. */
function toDate(v) {
  if (!v) return null
  if (v instanceof Date) return v
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) {
    const [y, m, d] = v.split('-').map(Number)
    return new Date(y, m - 1, d)
  }
  const d = new Date(v)
  return Number.isNaN(d.getTime()) ? null : d
}

export const day = (v) => { const d = toDate(v); return d ? DAY.format(d) : '—' }
export const dayShort = (v) => { const d = toDate(v); return d ? DAY_SHORT.format(d) : '—' }
export const time = (v) => { const d = toDate(v); return d ? TIME.format(d) : '' }
export const dayTime = (v) => { const d = toDate(v); return d ? `${DAY.format(d)}, ${TIME.format(d)}` : '—' }

/** Today as YYYY-MM-DD in this device's time zone. */
export function isoToday(offsetDays = 0) {
  const d = new Date()
  d.setDate(d.getDate() + offsetDays)
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export function firstOfMonth() {
  return `${isoToday().slice(0, 8)}01`
}

const isoOf = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/** Period chips for reports: this month, last month, this quarter and this (financial) year. */
export function periodPresets(fyStartMonth = 4) {
  const now = new Date()
  const y = now.getFullYear()
  const m = now.getMonth()
  const today = isoOf(now)
  const start = (fyStartMonth || 4) - 1
  const fyYear = m >= start ? y : y - 1
  const intoQuarter = ((m - start + 12) % 12) % 3
  return [
    { label: 'Today', from: today, to: today },
    { label: 'This month', from: isoOf(new Date(y, m, 1)), to: today },
    { label: 'Last month', from: isoOf(new Date(y, m - 1, 1)), to: isoOf(new Date(y, m, 0)) },
    { label: 'This quarter', from: isoOf(new Date(y, m - intoQuarter, 1)), to: today },
    { label: 'This year', from: isoOf(new Date(fyYear, start, 1)), to: today },
  ]
}

/** For <input type="datetime-local">: "2026-11-25T10:30" in local time. */
export function localDateTime(v = new Date()) {
  const d = toDate(v)
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export const STATUS = {
  confirmed: 'Confirmed',
  invoiced: 'Invoiced',
  out_for_delivery: 'Out for delivery',
  delivered: 'Delivered',
  not_delivered: 'Not delivered',
  cancelled: 'Cancelled',
}

export const initials = (name = '') =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?'

/** Keeps only digits (mobile number fields). */
export const digits = (v, max = 10) => String(v || '').replace(/\D/g, '').slice(0, max)

/** Keeps a decimal number as typed: "2.5", "10", "" (quantity and rate fields). */
export function decimalInput(v, places = 3) {
  let text = String(v || '').replace(places > 0 ? /[^\d.]/g : /\D/g, '')
  const dot = text.indexOf('.')
  if (dot !== -1) text = text.slice(0, dot + 1) + text.slice(dot + 1).replace(/\./g, '').slice(0, places)
  return text.slice(0, 12)
}
