// pages/Settings.jsx — one settings page, owner only (spec 6): business details, the GST switch, printing and
// numbering, users, and the activity log.
import { useEffect, useMemo, useState } from 'react'
import { useAuth } from '../app/auth'
import Icon from '../app/icons'
import { Button, Card, Check, DataTable, ErrorNote, Field, Input, Loading, Modal, PageHead, Segmented, Select, Switch, Tabs, Textarea, useLoad, useToast } from '../app/ui'
import PermissionPicker from '../components/PermissionPicker'
import { get, patch, post } from '../lib/api'
import { day, dayTime, decimalInput, digits, isoToday } from '../lib/format'

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const ACTIONS = {
  order_cancelled: 'Cancelled an order', invoice_cancelled: 'Cancelled an invoice', settings_changed: 'Changed settings',
  gst_on: 'Switched GST billing ON', gst_off: 'Switched GST billing OFF', customer_rates_changed: 'Changed customer rates',
  default_rate_changed: 'Changed a default rate', user_added: 'Added a user', user_changed: 'Changed a user',
  user_unlocked: 'Unlocked a user', password_changed: 'Changed own password', customer_on: 'Switched a customer on',
  customer_off: 'Switched a customer off', cans_adjusted: 'Changed cans / deposit', payment_voided: 'Cancelled a payment entry',
  money_handed_over: 'Received money from staff', credit_hold: 'Order over the credit limit (waiting)',
  credit_approved: 'Approved an order over the credit limit', credit_released: 'Order back within the credit limit',
  credit_limit_changed: 'Changed a credit limit', cans_set_by_hand: 'Typed the full cans of an order',
  cans_recounted: 'Cans of an order worked out again (new can rule)',
  short_delivery: 'Recorded a short delivery (credit note)',
  van_extra_set: 'Changed the extra on a van', van_sale: 'Recorded extra given from the van (add-on order)',
  trip_closed: 'Counted the van back and closed a trip',
  handover_voided: 'Cancelled a hand-over / pay-back', money_paid_back: 'Paid money back to staff',
  money_given: 'Gave money to staff', expense_added: 'Recorded an expense', expense_voided: 'Cancelled an expense',
  expense_category_added: 'Added an expense category', expense_category_changed: 'Changed an expense category',
}
const SETTING_FIELDS = ['name', 'address', 'mobile', 'email', 'logo', 'logo_has_name', 'letterhead', 'brand_name', 'fssai_no', 'fssai_expiry', 'gstin', 'state_code',
  'pan', 'bank_details', 'invoice_title', 'footer_note', 'declaration', 'doc_color',
  'prefix_order', 'prefix_invoice', 'prefix_tax_invoice', 'prefix_challan', 'fy_start_month', 'show_discount', 'rate_warning_pct', 'paper_size', 'invoice_copies',
  'can_deposit']
// the warranty food businesses print on invoices (FSSAI, Form E) — one tap fills it in
const FOOD_WARRANTY = 'I/we hereby certify that food/foods mentioned in this invoice is/are warranted to be of the nature and quality which it/these purports/purported to be.'
const TERMS_EXAMPLE = ['Goods once sold will not be taken back or exchanged.', 'Subject to Pune jurisdiction only.'].join(String.fromCharCode(10))
// colours for the printed documents (the heading bar, title and lines); any dark colour can be picked too
const DOC_COLORS = [['#122C41', 'Navy (standard)'], ['#E0318D', 'Pink'], ['#1F5F3A', 'Green'], ['#7A1F1F', 'Maroon'], ['#1E3A8A', 'Blue'], ['#111827', 'Black']]

/** Shrinks a chosen picture to a PNG / WebP / JPEG data URL within size and byte limits for printing. */
function shrinkPicture(file, maxW = 600, maxH = 300, maxUrlLen = 390000) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('Could not read that file.'))
    reader.onload = () => {
      const img = new Image()
      img.onerror = () => reject(new Error('That file is not a picture.'))
      img.onload = () => {
        const scale = Math.min(1, maxW / img.width, maxH / img.height)
        const canvas = document.createElement('canvas')
        canvas.width = Math.max(1, Math.round(img.width * scale))
        canvas.height = Math.max(1, Math.round(img.height * scale))
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height)
        let url = canvas.toDataURL('image/png')
        if (url.length > maxUrlLen) url = canvas.toDataURL('image/webp', 0.88)
        if (url.length > maxUrlLen) url = canvas.toDataURL('image/jpeg', 0.88)
        resolve(url)
      }
      img.src = reader.result
    }
    reader.readAsDataURL(file)
  })
}

function GstCard({ settings, onChanged }) {
  const toast = useToast()
  const log = useLoad(() => get('/settings/gst-log/'), [settings.gst_enabled])
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const flip = async () => {
    setBusy(true)
    setError(null)
    try {
      const next = await post('/settings/gst/', { enabled: !settings.gst_enabled })
      onChanged(next)
      setConfirm(false)
      toast(next.gst_enabled ? 'GST billing is ON. New invoices are tax invoices.' : 'GST billing is OFF. New invoices are plain invoices.')
    } catch (e) {
      setError(e)
    } finally { setBusy(false) }
  }
  return (
    <Card title="GST billing">
      <div className="row wrap" style={{ gap: 16 }}>
        <div className="grow" style={{ minWidth: 240 }}>
          <div style={{ fontSize: 18, fontWeight: 800, color: settings.gst_enabled ? 'var(--red)' : 'var(--navy)' }}>
            {settings.gst_enabled ? 'ON — new invoices are Tax Invoices' : 'OFF — plain invoices, no tax anywhere'}
          </div>
          <p className="muted" style={{ marginTop: 4, fontSize: 14 }}>Only invoices made after a switch change. Old invoices always reprint exactly as issued. Every switch is logged.</p>
        </div>
        <Button kind={settings.gst_enabled ? 'danger' : 'primary'} onClick={() => { setError(null); setConfirm(true) }}>
          {settings.gst_enabled ? 'Switch GST off' : 'Switch GST on'}
        </Button>
      </div>
      {log.data?.length > 0 && (
        <div style={{ marginTop: 16 }}>
          <div className="section-label">Switch log</div>
          {log.data.slice(0, 6).map((l, i) => (
            <div key={i} className="row" style={{ fontSize: 14, padding: '4px 0' }}>
              <span className={`badge s-${l.turned_on ? 'cancelled' : 'on'}`}>{l.turned_on ? 'ON' : 'OFF'}</span>
              <span>{dayTime(l.at)} · {l.by}</span>
            </div>
          ))}
        </div>
      )}
      {confirm && (
        <Modal title={settings.gst_enabled ? 'Switch GST billing off?' : 'Switch GST billing on?'} size="small" busy={busy} onClose={() => setConfirm(false)} footer={<>
          <Button onClick={() => setConfirm(false)} disabled={busy}>Cancel</Button>
          <Button kind={settings.gst_enabled ? 'solid-danger' : 'primary'} busy={busy} onClick={flip}>{settings.gst_enabled ? 'Switch off' : 'Switch on'}</Button>
        </>}>
          <div className="stack">
            {settings.gst_enabled
              ? <p>New invoices will be plain invoices with no GSTIN, HSN or tax. Invoices already issued stay as they are.</p>
              : <>
                <p>New invoices will print as <b>Tax Invoice</b> with GSTIN, HSN, and CGST + SGST or IGST, on a separate number series.</p>
                <p className="muted">Needed first: business GSTIN and state, and an HSN code and GST % on every active product. Confirm the GST rate for soft-serve mix with your CA.</p>
              </>}
            <p className="muted" style={{ fontSize: 13.5 }}>Anyone billing on another device right now will start getting the new kind of invoice.</p>
            <ErrorNote error={error} />
          </div>
        </Modal>
      )}
    </Card>
  )
}

function UserModal({ user, onClose, onSaved }) {
  const isNew = !user.id
  const { meta } = useAuth()
  const access = meta?.access
  const starter = () => access?.presets.find((p) => p.key === access.default_preset)?.perms || []
  const [f, setF] = useState(() => ({ username: '', full_name: '', mobile: '', role: 'staff', is_active: true, ...user, password: '',
    permissions: isNew || user.role === 'owner' ? starter() : (user.permissions || []) }))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }))
  const save = async () => {
    setBusy(true)
    setError(null)
    const body = { username: f.username, full_name: f.full_name, mobile: f.mobile, role: f.role, is_active: f.is_active }
    if (f.role === 'staff') body.permissions = f.permissions
    if (f.password) body.password = f.password
    try {
      onSaved(isNew ? await post('/users/', body) : await patch(`/users/${user.id}/`, body))
    } catch (e) {
      setError(e)
      setBusy(false)
    }
  }
  return (
    <Modal title={isNew ? 'New user' : `Change ${user.username}`} size="wide" onClose={onClose} busy={busy} footer={<>
      <Button onClick={onClose} disabled={busy}>Cancel</Button>
      <Button kind="primary" busy={busy} disabled={!f.username.trim() || (isNew && f.password.length < 8)} onClick={save}>Save user</Button>
    </>}>
      <div className="form-grid" style={{ paddingTop: 8 }}>
        <Input label="Username" required value={f.username} autoCapitalize="none" error={error?.errors?.username}
          onChange={(e) => set('username', e.target.value.toLowerCase().replace(/\s/g, ''))} hint="Used to sign in." />
        <Input label="Full name" value={f.full_name} onChange={(e) => set('full_name', e.target.value)} />
        <Input label="Mobile" inputMode="numeric" value={f.mobile} onChange={(e) => set('mobile', digits(e.target.value))} />
        <Select label="Role" value={f.role} onChange={(e) => set('role', e.target.value)} error={error?.errors?.role}
          options={[{ value: 'staff', label: 'Counter staff' }, { value: 'owner', label: 'Owner (everything)' }]} />
        <Input label={isNew ? 'Password' : 'New password (to reset)'} required={isNew} type="password" autoComplete="new-password" value={f.password}
          onChange={(e) => set('password', e.target.value)} error={error?.errors?.password} fieldClass="span-2"
          hint={isNew ? 'At least 8 characters, not only numbers.' : 'Leave empty to keep the current password. Resetting signs the user out everywhere.'} />
        {!isNew && <div className="span-2"><Switch checked={f.is_active} onChange={(v) => set('is_active', v)} label={f.is_active ? 'Can sign in' : 'Switched off — cannot sign in'} /></div>}
        <div className="span-2">
          {f.role === 'owner'
            ? <p className="muted" style={{ fontSize: 13 }}>An owner can do everything, including settings, rates, users and cancellations.</p>
            : <PermissionPicker value={f.permissions} access={access} onChange={(v) => set('permissions', v)} />}
        </div>
        {error && !Object.keys(error.errors || {}).length && <div className="span-2"><ErrorNote error={error} /></div>}
      </div>
    </Modal>
  )
}

const MODULE_NAMES = { dispatch: 'Dispatch desk & trips', payments: 'Payments desk', reports: 'Reports & exports', expenses: 'Expense book' }

/** The company's subscription as ApoCorp set it (core/plans.py) — read only here. */
function PlanCard({ plan, activeLogins }) {
  if (!plan || plan.state === 'unlimited') return null
  const status = { trial: 'Trial', active: 'Active', grace: 'Ended — in the grace days', view_only: 'View only' }[plan.state]
  const missing = Object.keys(MODULE_NAMES).filter((m) => !plan.modules.includes(m))
  return (
    <div style={{ marginBottom: 16 }}><Card title="Your plan" sub="set by ApoCorp">
      <dl className="kv">
        <dt>Plan</dt><dd><b>{plan.plan}</b> · {status}</dd>
        <dt>Until</dt><dd>{plan.ends_on ? `${day(plan.ends_on)}${plan.state !== 'view_only' && plan.grace_until ? ` (works until ${day(plan.grace_until)} if not renewed)` : ''}` : 'No end date'}</dd>
        <dt>Logins</dt><dd>{activeLogins ?? plan.logins.used} active of {plan.logins.allowed} allowed (switched-off logins do not count)</dd>
        <dt>Included</dt><dd>Orders, invoices, customers, products, sending and delivering orders, payments on orders and returnable cans{plan.modules.length ? `, ${plan.modules.map((m) => MODULE_NAMES[m]).join(', ')}` : ''}.</dd>
        {missing.length > 0 && <><dt>Not included</dt><dd className="muted">{missing.map((m) => MODULE_NAMES[m]).join(', ')} — ask ApoCorp to add them.</dd></>}
      </dl>
    </Card></div>
  )
}

function UsersTab() {
  const toast = useToast()
  const { user: me, meta, plan } = useAuth()
  const users = useLoad(() => get('/users/'), [])
  const [editing, setEditing] = useState(null)
  const unlock = async (u) => {
    try { await post(`/users/${u.id}/unlock/`); toast(`${u.username} can sign in again.`); users.reload() } catch (e) { toast(e.message, 'error') }
  }
  const active = users.data ? users.data.filter((u) => u.is_active).length : null
  const allowed = plan?.logins?.allowed ?? null
  const full = allowed !== null && active !== null && active >= allowed
  return (
    <>
    <PlanCard plan={plan} activeLogins={active} />
    <Card title="Users" pad={false} sub={allowed !== null && active !== null ? `${active} of ${allowed} logins in use` : undefined}
      actions={<Button size="sm" kind="primary" icon="plus" disabled={full} onClick={() => setEditing({})}
        title={full ? 'Every login your plan allows is in use. Switch one off, or ask ApoCorp for more.' : undefined}>Add user</Button>}>
      {users.error && <div className="card-body"><ErrorNote error={users.error} /></div>}
      <DataTable loading={users.loading} rows={users.data} onRow={(u) => setEditing(u)} rowClass={(u) => (u.is_active ? '' : 'is-off')} columns={[
        { key: 'username', label: 'Username', render: (u) => <><b>{u.username}</b>{u.id === me.id && <span className="muted"> (you)</span>}</> },
        { key: 'full_name', label: 'Name', render: (u) => u.full_name || '—' },
        { key: 'role', label: 'Role', render: (u) => (u.role === 'owner' ? 'Owner' : 'Counter staff') },
        { key: 'permissions', label: 'May do', className: 'hide-md', render: (u) => {
          const all = meta?.access?.permissions.length || 0
          const mine = u.permissions?.length || 0
          return u.role === 'owner' || mine === all ? 'Everything' : `${mine} of ${all} permissions`
        } },
        { key: 'last_login', label: 'Last sign-in', className: 'hide-md', render: (u) => (u.last_login ? dayTime(u.last_login) : 'Never') },
        { key: 'is_active', label: 'Status', render: (u) => (u.locked
          ? <Button size="sm" kind="danger" icon="lock" onClick={(e) => { e.stopPropagation(); unlock(u) }}>Locked — unlock</Button>
          : <span className={`badge s-${u.is_active ? 'on' : 'off'}`}>{u.is_active ? 'Active' : 'Off'}</span>) },
      ]} />
      {editing && <UserModal user={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); toast('User saved.'); users.reload() }} />}
    </Card>
    </>
  )
}

function ActivityTab() {
  const log = useLoad(() => get('/settings/audit-log/'), [])
  return (
    <Card title="Activity log" sub="the last 200 important actions" pad={false}>
      {log.error && <div className="card-body"><ErrorNote error={log.error} /></div>}
      <DataTable loading={log.loading} rows={log.data} empty="Nothing logged yet." columns={[
        { key: 'at', label: 'When', render: (r) => <span className="nowrap">{dayTime(r.at)}</span> },
        { key: 'by', label: 'Who' },
        { key: 'action', label: 'What', render: (r) => <b>{ACTIONS[r.action] || r.action}</b> },
        { key: 'label', label: 'Which', render: (r) => r.label || '—' },
        { key: 'detail', label: 'Details', className: 'hide-md', render: (r) => <span className="line-sub" style={{ fontSize: 13 }}>{r.detail?.reason || (r.detail?.old && `${r.detail.old} → ${r.detail.new}`)
          || (r.detail?.typed !== undefined && `${r.detail.typed} full cans (the items need ${r.detail.worked_out})`) || ''}</span> },
      ]} />
    </Card>
  )
}

export default function Settings() {
  const toast = useToast()
  const { meta, refresh } = useAuth()
  const [tab, setTab] = useState('business')
  const [saved, setSaved] = useState(null)
  const [f, setF] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  useEffect(() => { get('/settings/').then((s) => { setSaved(s); setF(s) }).catch(setError) }, [])
  const changes = useMemo(() => (f && saved ? Object.fromEntries(SETTING_FIELDS.filter((k) => f[k] !== saved[k]).map((k) => [k, f[k]])) : {}), [f, saved])
  const dirty = Object.keys(changes).length > 0

  if (!f) return error ? <ErrorNote error={error} /> : <Loading />
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }))
  const err = (k) => error?.errors?.[k]

  const save = async () => {
    setBusy(true)
    setError(null)
    try {
      const next = await patch('/settings/', { ...changes, rate_warning_pct: 'rate_warning_pct' in changes ? (changes.rate_warning_pct || null) : undefined,
        fssai_expiry: 'fssai_expiry' in changes ? (changes.fssai_expiry || null) : undefined })
      setSaved(next)
      setF(next)
      refresh()
      toast('Settings saved.')
    } catch (e) { setError(e) } finally { setBusy(false) }
  }
  const pickImage = (field, ...dims) => async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try { set(field, await shrinkPicture(file, ...dims)) } catch (x) { toast(x.message, 'error') }
  }

  const formTabs = ['business', 'billing', 'printing']
  return (
    <div>
      <PageHead title="Settings & users" eyebrow="Setup" sub={`${saved.name} · company code ${saved.code}`} />
      <Tabs standalone value={tab} onChange={setTab} tabs={[
        { value: 'business', label: 'Business' }, { value: 'billing', label: 'Billing & GST' }, { value: 'printing', label: 'Printing, cans & numbering' },
        { value: 'users', label: 'Users' }, { value: 'activity', label: 'Activity log' },
      ]} />

      {tab === 'business' && (
        <Card title="Business details" sub="printed on every document">
          <div className="form-grid">
            <Input label="Business name" required value={f.name} onChange={(e) => set('name', e.target.value)} error={err('name')} fieldClass="span-2" />
            <Textarea label="Address" rows={3} value={f.address} onChange={(e) => set('address', e.target.value)} fieldClass="span-2" />
            <Input label="Mobile" inputMode="tel" value={f.mobile} onChange={(e) => set('mobile', e.target.value.slice(0, 15))} />
            <Input label="E-mail" type="email" value={f.email} onChange={(e) => set('email', e.target.value)} error={err('email')} />
            <div className="span-2">
              <div className="section-label">Logo</div>
              <div className="row wrap" style={{ gap: 16 }}>
                <div className="logo-preview">{f.logo ? <img src={f.logo} alt="Logo" /> : <span className="faint">No logo</span>}</div>
                <label className="btn btn-outline"><Icon name="download" style={{ transform: 'rotate(180deg)' }} />Choose picture
                  <input type="file" accept="image/png,image/jpeg,image/webp" onChange={pickImage('logo', 600, 300, 390000)} hidden />
                </label>
                {f.logo && <Button kind="ghost" onClick={() => set('logo', '')}>Remove</Button>}
              </div>
              {err('logo') && <div className="field-error">{err('logo')}</div>}
              {f.logo && <div style={{ marginTop: 10 }}><Check checked={f.logo_has_name} onChange={(v) => set('logo_has_name', v)}>
                The logo already shows the business name (print it large instead of the name)</Check></div>}
            </div>
            <div className="span-2">
              <div className="section-label">Invoice letterhead (horizontal banner)</div>
              <div className="row wrap" style={{ gap: 16 }}>
                <div className="letterhead-preview">{f.letterhead ? <img src={f.letterhead} alt="Letterhead" /> : <span className="faint">No letterhead banner</span>}</div>
                <label className="btn btn-outline"><Icon name="download" style={{ transform: 'rotate(180deg)' }} />Choose banner
                  <input type="file" accept="image/png,image/jpeg,image/webp" onChange={pickImage('letterhead', 1400, 420, 1300000)} hidden />
                </label>
                {f.letterhead && <Button kind="ghost" onClick={() => set('letterhead', '')}>Remove</Button>}
              </div>
              {err('letterhead') && <div className="field-error">{err('letterhead')}</div>}
              <div className="field-hint">Optional full-width banner image. When uploaded, it replaces the business name, logo, address and contact lines at the top of invoices.</div>
            </div>
            <Input label="Brand name" value={f.brand_name} onChange={(e) => set('brand_name', e.target.value)} maxLength={60}
              placeholder="e.g. GOLLAGUL" hint="Printed on invoices as “Brand name”." error={err('brand_name')} />
            <span />
            <Input label="FSSAI licence no." inputMode="numeric" value={f.fssai_no} error={err('fssai_no')}
              onChange={(e) => set('fssai_no', digits(e.target.value, 14))} hint="14 digits. Printed on every invoice." />
            <Input label="FSSAI licence valid until" type="date" value={f.fssai_expiry || ''} error={err('fssai_expiry')}
              onChange={(e) => set('fssai_expiry', e.target.value)}
              hint={f.fssai_expiry && f.fssai_expiry < isoToday() ? 'This date has passed — renew the licence.' : 'Printed next to the licence number.'} />
          </div>
        </Card>
      )}

      {tab === 'billing' && (
        <div className="stack" style={{ gap: 16 }}>
          <GstCard settings={saved} onChanged={(next) => { setSaved((s) => ({ ...s, gst_enabled: next.gst_enabled })); setF((x) => ({ ...x, gst_enabled: next.gst_enabled })); refresh() }} />
          <Card title="Billing details">
            <div className="form-grid">
              <Input label="Business GSTIN" value={f.gstin} error={err('gstin')} onChange={(e) => set('gstin', e.target.value.toUpperCase().replace(/\s/g, '').slice(0, 15))}
                hint="Needed before GST can be switched on." />
              <Select label="Business state" value={f.state_code} onChange={(e) => set('state_code', e.target.value)} options={meta?.states || []}
                placeholder="Choose the state" error={err('state_code')} hint="Decides CGST + SGST or IGST." />
              <Input label="Invoice title (GST off)" value={f.invoice_title} onChange={(e) => set('invoice_title', e.target.value)} placeholder="Invoice"
                hint="e.g. Bill or Cash Memo. With GST on it is always “Tax Invoice”." />
              <Input label="PAN" value={f.pan} error={err('pan')} onChange={(e) => set('pan', e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10))}
                hint={f.gstin?.length === 15 ? `Printed on invoices. The PAN inside your GSTIN is ${f.gstin.slice(2, 12)}.` : 'Printed on invoices (optional).'} />
              <Textarea label="Bank / UPI details" rows={3} value={f.bank_details} onChange={(e) => set('bank_details', e.target.value)}
                hint="Printed in the invoice footer." fieldClass="span-2" />
              <Textarea label="Terms (one per line)" rows={3} value={f.footer_note} onChange={(e) => set('footer_note', e.target.value)} maxLength={300}
                placeholder={TERMS_EXAMPLE} error={err('footer_note')}
                hint="Printed as points at the foot of the invoice, followed by “E. & O.E.”." fieldClass="span-2" />
              <div className="span-2">
                <Textarea label="Declaration" rows={2} value={f.declaration} onChange={(e) => set('declaration', e.target.value)} maxLength={600}
                  error={err('declaration')} hint="Printed on invoices above the signatures. Leave empty for none." />
                {f.declaration !== FOOD_WARRANTY && <Button size="sm" style={{ marginTop: 6 }} onClick={() => set('declaration', FOOD_WARRANTY)}>
                  Use the food warranty (FSSAI)</Button>}
              </div>
            </div>
          </Card>
        </div>
      )}

      {tab === 'printing' && (
        <div className="grid-2">
          <Card title="Printing">
            <div className="stack" style={{ gap: 22 }}>
              <div><div className="section-label">Paper size</div>
                <Segmented value={f.paper_size} onChange={(v) => set('paper_size', v)} options={[{ value: 'A5', label: 'A5 (half page)' }, { value: 'A4', label: 'A4' }]} /></div>
              <div><div className="section-label">Copies of each plain invoice</div>
                <Segmented value={f.invoice_copies} onChange={(v) => set('invoice_copies', v)} options={[1, 2, 3].map((n) => ({ value: n, label: String(n) }))} />
                <div className="field-hint">GST tax invoices always print 2: Original for Recipient, Duplicate for Supplier.</div></div>
              <div><div className="section-label">Colour of the printed documents</div>
                <div className="row wrap" style={{ gap: 8 }}>
                  {DOC_COLORS.map(([value, label]) => (
                    <button type="button" key={value} className="chip" aria-pressed={f.doc_color === value} onClick={() => set('doc_color', value)}>
                      <span className="swatch" style={{ background: value }} />{label}</button>
                  ))}
                  <input type="color" className="color-pick" aria-label="Another colour" value={f.doc_color} onChange={(e) => set('doc_color', e.target.value.toUpperCase())} />
                </div>
                {err('doc_color') ? <div className="field-error">{err('doc_color')}</div>
                  : <div className="field-hint">The headings, title and lines of invoices, challans and the delivery sheet.</div>}</div>
              <Switch checked={f.show_discount} onChange={(v) => set('show_discount', v)} label="Show a discount box on orders" />
              <Input label="Warn when a rate differs from the usual by more than (%)" inputMode="decimal" value={f.rate_warning_pct ?? ''}
                onChange={(e) => set('rate_warning_pct', decimalInput(e.target.value, 2))} placeholder="No warning" error={err('rate_warning_pct')} />
            </div>
          </Card>
          <Card title="Returnable cans">
            <div className="form-grid">
              <Field label="One can holds" hint="Each flavour in its own cans; 10 L and 5 L cans count as one can each, the 1–4 L left over go in 1 L packs with no can. 20 L = 2 cans, 15 L = 2 cans (10 + 5), 3 L = no can.">
                <div className="input" style={{ display: 'flex', alignItems: 'center', background: 'var(--page)' }}>10 litres or 5 litres (fixed)</div>
              </Field>
              <Input label="Deposit per can (₹)" inputMode="decimal" value={f.can_deposit ?? ''} error={err('can_deposit')}
                onChange={(e) => set('can_deposit', decimalInput(e.target.value, 2))}
                hint="Taken for every full can that goes out, given back for every empty that comes back. 0 = no deposit." />
            </div>
          </Card>
          <Card title="Numbering">
            <div className="form-grid">
              {[['prefix_order', 'Order prefix'], ['prefix_invoice', 'Invoice prefix'], ['prefix_tax_invoice', 'Tax invoice prefix'], ['prefix_challan', 'Challan prefix']].map(([k, label]) => (
                <Input key={k} label={label} value={f[k]} error={err(k)} onChange={(e) => set(k, e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4))} />
              ))}
              <Select label="Financial year starts" value={String(f.fy_start_month)} onChange={(e) => set('fy_start_month', Number(e.target.value))} fieldClass="span-2"
                options={MONTHS.map((m, i) => ({ value: String(i + 1), label: `1 ${m}` }))} hint="Number series restart every financial year, e.g. INV/26-27/0001." />
            </div>
          </Card>
        </div>
      )}

      {tab === 'users' && <UsersTab />}
      {tab === 'activity' && <ActivityTab />}

      {formTabs.includes(tab) && <>
        {error && <div className="mt"><ErrorNote error={error} /></div>}
        <div className="action-bar">
          <span className="grow muted">{dirty ? 'You have unsaved changes.' : 'All changes saved.'}</span>
          {dirty && <Button size="lg" onClick={() => { setF(saved); setError(null) }} disabled={busy}>Undo</Button>}
          <Button kind="primary" size="lg" icon="check" busy={busy} disabled={!dirty} onClick={save}>Save settings</Button>
        </div>
      </>}
    </div>
  )
}
