// app/printing.jsx — prints a document without leaving the screen (works on laptops and on tablets).
// The document is drawn into #print-root, which only shows when printing; the page size follows the settings.
import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { get, post } from '../lib/api'
import { ChallanDoc, ChallansDoc, CreditNoteDoc, DeliverySheetDoc, InvoiceDoc } from './docs'
import { Button } from './ui'

const PrintContext = createContext(null)
const DOCS = { invoice: InvoiceDoc, creditNote: CreditNoteDoc, challan: ChallanDoc, challans: ChallansDoc, sheet: DeliverySheetDoc }
const MARGINS = { A5: '6mm', A4: '11mm' }

// The paper size goes in a constructed style sheet: the web app's security policy blocks inline <style> tags.
let pageSheet = null
function setPageSize(rule) {
  if ('adoptedStyleSheets' in document && typeof CSSStyleSheet === 'function') {
    try {
      if (!pageSheet) {
        pageSheet = new CSSStyleSheet()
        document.adoptedStyleSheets = [...document.adoptedStyleSheets, pageSheet]
      }
      pageSheet.replaceSync(rule)
      return
    } catch { /* older browser: fall back below */ }
  }
  let style = document.getElementById('print-page-size')
  if (!style) {
    style = document.createElement('style')
    style.id = 'print-page-size'
    document.head.appendChild(style)
  }
  style.textContent = rule
}

function triggerBrowserPrint() {
  const root = document.getElementById('print-root')
  if (!root) { window.print(); return Promise.resolve() }
  const images = [...root.querySelectorAll('img')]
  return Promise.all(images.map((img) => (img.complete ? null : new Promise((r) => { img.onload = r; img.onerror = r }))))
    .then(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
    .then(() => window.print())
}

export function PrintProvider({ children }) {
  const [job, setJob] = useState(null)

  useEffect(() => {
    if (!job) return undefined
    let alive = true
    setPageSize(`@page { size: ${job.paper} ${job.orientation}; margin: ${job.margin || MARGINS[job.paper] || '10mm'}; }`)
    if (!job.previewOnly) {
      triggerBrowserPrint().then(() => { /* printed */ })
    }
    const onKey = (e) => { if (job.previewOnly && e.key === 'Escape') setJob(null) }
    window.addEventListener('keydown', onKey)
    return () => { alive = false; window.removeEventListener('keydown', onKey); void alive }
  }, [job])

  const print = useCallback((kind, data, paper = 'A5', orientation = 'portrait', margin = null, previewOnly = false) => {
    setJob({ kind, data, paper, orientation, margin, previewOnly, at: Date.now() })
  }, [])

  const Doc = job ? DOCS[job.kind] : null
  return (
    <PrintContext.Provider value={print}>
      {children}
      {job?.previewOnly && (
        <div className="inv-preview" role="dialog" aria-modal="true" aria-label="Invoice preview"
          onClick={(e) => { if (e.target === e.currentTarget) setJob(null) }}>
          <div className="inv-preview-bar">
            <div className="inv-preview-title">
              <b>{job.data?.invoice?.number || 'Invoice'}</b>
              <span className="inv-preview-meta">{job.paper} · {job.data?.print?.copies?.length || 1} cop{job.data?.print?.copies?.length === 1 ? 'y' : 'ies'}</span>
            </div>
            <div className="row" style={{ gap: 8 }}>
              <Button kind="primary" icon="print" onClick={() => triggerBrowserPrint()}>Print / Save PDF</Button>
              <Button kind="outline" icon="x" onClick={() => setJob(null)}>Close</Button>
            </div>
          </div>
          <div className="inv-preview-pages" onClick={(e) => { if (e.target === e.currentTarget) setJob(null) }}>
            <InvoiceDoc data={job.data} />
          </div>
        </div>
      )}
      {job && createPortal(<Doc key={job.at} data={job.data} />, document.getElementById('print-root'))}
    </PrintContext.Provider>
  )
}

/** Challans: each copy is half an A4 sheet (app/docs.jsx) — two copies on one A4 sheet, or one A5 sheet turned sideways.
 *  The 6 mm page margin puts the line to cut along exactly in the middle of the A4 sheet. */
const challanPrint = (paperSize) => (paperSize === 'A5' ? ['A5', 'landscape', '6mm'] : ['A4', 'portrait', '6mm'])

/** A challan's print data, with the QR code of the drop's map link when it has one. */
async function loadChallan(orderId) {
  const data = await get(`/orders/${orderId}/challan/`)
  if (data.drop?.map_link) {
    try {
      const { default: QRCode } = await import('qrcode')        // loaded only when a challan is printed
      data.qr = await QRCode.toDataURL(data.drop.map_link, { margin: 1, width: 240, errorCorrectionLevel: 'M' })
    } catch { /* print without the QR code */ }
  }
  return data
}

/** Returns { invoice(id), creditNote(id), challan(orderId), challans(orderIds), deliverySheet(tripId) } — each fetches,
 *  then opens the print dialog. */
export function usePrinter() {
  const print = useContext(PrintContext)
  return {
    invoice: useCallback(async (invoiceId) => {
      const data = await post(`/invoices/${invoiceId}/print/`)
      print('invoice', data, data.print.paper_size, 'portrait', null, true)
      return data
    }, [print]),
    creditNote: useCallback(async (creditNoteId) => {     // a short delivery's credit note: straight to the printer
      const data = await post(`/credit-notes/${creditNoteId}/print/`)
      print('creditNote', data, data.print.paper_size, 'portrait')
      return data
    }, [print]),
    challan: useCallback(async (orderId) => {
      const data = await loadChallan(orderId)
      print('challan', data, ...challanPrint(data.print.paper_size))
      return data
    }, [print]),
    challans: useCallback(async (orderIds) => {        // every challan of a trip, in one print
      const list = []
      for (const id of orderIds) list.push(await loadChallan(id))      // one at a time: easy on the server
      if (list.length) print('challans', list, ...challanPrint(list[0].print.paper_size))
      return list
    }, [print]),
    deliverySheet: useCallback(async (tripId) => {
      const data = await get(`/trips/${tripId}/sheet/`)
      print('sheet', data, 'A4', 'portrait')
      return data
    }, [print]),
  }
}
