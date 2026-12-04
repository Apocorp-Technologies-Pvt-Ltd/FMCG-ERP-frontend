// app/Shell.jsx — the frame around every page, in the ApoCorp Finance layout (components/AppLayout.jsx): dark side
// menu with the logo, white top bar (company · Search Ctrl K · user), and on upright tablets a slide-out menu plus a
// bottom bar with the everyday jobs.
// Laptop (≥ 1280 px): full menu. Tablet sideways (1024–1279 px): icon rail that opens over the page.
// Tablet upright / phone (< 1024 px): menu behind ☰, quick bar at the bottom.
import { useEffect, useRef, useState } from 'react'
import { Link, Outlet, useLocation, useMatches, useNavigate } from 'react-router-dom'
import logo from '../assets/apocorp-logo.png'
import { get } from '../lib/api'
import { day, initials, isoToday } from '../lib/format'
import { ChangePasswordModal } from './account'
import { useAuth } from './auth'
import CommandPalette from './CommandPalette'
import { buildMenu } from './menu'
import Icon from './icons'
import { useMedia } from './ui'

const SAVED = 'ss.sidebar'

function isActive(item, pathname) {
  if (item.exact) return pathname === item.path
  if (item.path === '/orders') return pathname === '/orders' || /^\/orders\/\d+/.test(pathname)
  return pathname === item.path || pathname.startsWith(`${item.path}/`)
}

const QUICK = [
  { label: 'Home', path: '/', icon: 'home', exact: true },
  { label: 'New order', path: '/orders/new', icon: 'plusCircle', need: 'sales.add_salesorder' },
  { label: 'Dispatch', path: '/dispatch', icon: 'truck', need: 'logistics.view_dispatch', module: 'dispatch' },
  { label: 'Orders', path: '/orders', icon: 'orders', need: 'sales.view_salesorder' },
]

/** The company's subscription (core/plans.py), when it needs saying: view only (everyone), ended but in the grace days
 *  (everyone), and to the owner a trial ending within 14 days or a renewal within 7. */
export function PlanBanner({ plan, isOwner }) {
  if (!plan || plan.state === 'unlimited') return null
  if (plan.view_only) {
    return <div className="alert alert-error plan-banner" role="alert"><Icon name="info" size={16} /><span><b>View only.</b> {plan.message}</span></div>
  }
  if (plan.state === 'grace') {
    return (
      <div className="alert alert-warn plan-banner" role="status"><Icon name="info" size={16} />
        <span><b>The subscription ended on {day(plan.ends_on)}.</b> Everything works until {day(plan.grace_until)}; after that
          the system becomes view only. {isOwner ? 'Ask ApoCorp to renew it.' : 'Please tell the owner.'}</span>
      </div>
    )
  }
  if (!isOwner || !plan.ends_on) return null
  const left = Math.round((new Date(plan.ends_on) - new Date(isoToday())) / 86400000)
  if (plan.state === 'trial' && left <= 14) {
    return (
      <div className="alert alert-info plan-banner" role="status"><Icon name="info" size={16} />
        <span><b>Trial until {day(plan.ends_on)}</b> ({left === 0 ? 'last day' : `${left} day${left === 1 ? '' : 's'} left`}). Ask ApoCorp to start the subscription.</span>
      </div>
    )
  }
  if (plan.state === 'active' && left <= 7) {
    return (
      <div className="alert alert-info plan-banner" role="status"><Icon name="info" size={16} />
        <span><b>The subscription is due for renewal on {day(plan.ends_on)}.</b> Ask ApoCorp to renew it.</span>
      </div>
    )
  }
  return null
}

function readSaved() {
  try { return JSON.parse(localStorage.getItem(SAVED)) || {} } catch { return {} }
}

export default function Shell() {
  const { user, company, plan, isOwner, can, has, logout } = useAuth()
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const matches = useMatches()
  const focusPage = matches.some((m) => m.handle?.focus)      // pages with their own save bar hide the quick bar

  const wide = useMedia('(min-width: 1280px)')
  const mid = useMedia('(min-width: 1024px)')
  const mode = wide ? 'full' : mid ? 'rail' : 'drawer'

  const [saved, setSaved] = useState(readSaved)
  const [open, setOpen] = useState(false)
  const [menu, setMenu] = useState(false)
  const [pwOpen, setPwOpen] = useState(false)
  const canChangePw = can('accounts.change_own_password')      // owners always; counter staff only if the owner allows it
  const [counts, setCounts] = useState({})
  const lastCount = useRef(0)

  useEffect(() => {
    try { localStorage.setItem(SAVED, JSON.stringify(saved)) } catch { /* fine */ }
  }, [saved])

  useEffect(() => {
    setOpen(false)
    setMenu(false)
    if (Date.now() - lastCount.current > 30000) {
      lastCount.current = Date.now()
      get('/home/').then((h) => setCounts(h.kpis)).catch(() => {})
    }
  }, [pathname])

  const collapsed = mode === 'full' ? !!saved.collapsed : mode === 'rail' ? !open : false
  const signOut = async () => { await logout(); navigate('/login') }
  const openSearch = () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }))

  return (
    <div className={`app mode-${mode}`}>
      {mode === 'rail' && <div className="sb-placeholder" />}
      {mode !== 'full' && open && <div className="scrim" onClick={() => setOpen(false)} />}

      <aside className={`sb${collapsed ? ' is-collapsed' : ''}${open ? ' is-open' : ''}`} aria-label="Main menu">
        <div className="sb-head">
          {collapsed ? (
            <button type="button" className="sb-toggle" aria-label="Open menu"
              onClick={() => (mode === 'full' ? setSaved((s) => ({ ...s, collapsed: false })) : setOpen(true))}>
              <Icon name="expand" size={17} stroke={2} />
            </button>
          ) : (
            <>
              <div className="sb-logo"><img src={logo} alt="ApoCorp" /></div>
              <button type="button" className="sb-toggle" aria-label="Close menu"
                onClick={() => (mode === 'full' ? setSaved((s) => ({ ...s, collapsed: true })) : setOpen(false))}>
                <Icon name={mode === 'drawer' ? 'x' : 'collapse'} size={17} stroke={2} />
              </button>
            </>
          )}
        </div>

        <nav className="sb-nav">
          {buildMenu(isOwner, counts, can, has).map((item, i) => (item.section ? (
            <div key={item.section}>{i > 0 && <div className="sb-gap" />}<p className="sb-section">{item.section}</p></div>
          ) : (
            <Link key={item.path} to={item.path} title={item.label} aria-current={isActive(item, pathname) ? 'page' : undefined}
              className={`sb-link${isActive(item, pathname) ? ' sb-active' : ''}`}>
              <span className="sb-icon"><Icon name={item.icon} size={17} /></span>
              <span className="sb-label">{item.label}</span>
              {item.count > 0 && <span className="sb-count">{item.count}</span>}
            </Link>
          )))}
        </nav>

        <div className="sb-foot">
          {canChangePw && (
            <button type="button" className="sb-link" onClick={() => setPwOpen(true)} title="My account">
              <span className="sb-icon"><Icon name="user" size={16} /></span><span className="sb-label">My account &amp; password</span>
            </button>
          )}
          <button type="button" className="sb-link" onClick={signOut} title="Log out">
            <span className="sb-icon"><Icon name="logout" size={16} /></span><span className="sb-label">Log out</span>
          </button>
        </div>
      </aside>

      <div className="app-main">
        <header className="topbar">
          <span className="topbar-left">
            <button type="button" className="topbar-menu" aria-label="Open menu" onClick={() => setOpen(true)}><Icon name="menu" size={20} /></button>
            <span className="topbar-company">{company?.name}</span>
            <button type="button" className="topbar-search" aria-label="Search" onClick={openSearch}>
              <Icon name="search" size={14} stroke={2} />
              <span className="label hide-phone">Search customers, orders… <span className="kbd">Ctrl K</span></span>
            </button>
          </span>
          <span className="topbar-right">
            {company?.gst_enabled && <span className="gst-pill" title="New invoices are GST tax invoices">GST ON</span>}
            <span style={{ position: 'relative' }}>
              <button type="button" className="user-btn" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((m) => !m)}>
                <span className="who"><b>{user?.name}</b><span>{isOwner ? 'Owner' : 'Counter staff'}</span></span>
                <span className="avatar" aria-hidden="true">{initials(user?.name)}</span>
              </button>
              {menu && (
                <>
                  <div style={{ position: 'fixed', inset: 0, zIndex: 1250 }} onClick={() => setMenu(false)} />
                  <div className="menu-pop" role="menu">
                    <div className="menu-head"><b>{company?.name}</b><span>{user?.username} · company code {company?.code}</span></div>
                    {canChangePw && <button type="button" role="menuitem" onClick={() => { setMenu(false); setPwOpen(true) }}><Icon name="key" size={16} />Change password</button>}
                    <button type="button" role="menuitem" className="danger" onClick={signOut}><Icon name="logout" size={16} />Log out</button>
                  </div>
                </>
              )}
            </span>
          </span>
        </header>
        <main className={`app-content${focusPage ? ' no-quickbar' : ''}`} id="main">
          <div className="page"><PlanBanner plan={plan} isOwner={isOwner} /><Outlet /></div>
        </main>
        {mode === 'drawer' && !focusPage && (
          <nav className="quickbar" aria-label="Quick">
            {QUICK.filter((q) => (!q.need || can(q.need)) && (!q.module || has(q.module))).map((q) => (
              <button key={q.path} type="button" aria-current={isActive(q, pathname) ? 'page' : undefined} onClick={() => navigate(q.path)}>
                <Icon name={q.icon} size={20} stroke={1.9} />{q.label}
              </button>
            ))}
          </nav>
        )}
      </div>
      <CommandPalette />
      {pwOpen && canChangePw && <ChangePasswordModal onClose={() => setPwOpen(false)} />}
    </div>
  )
}
