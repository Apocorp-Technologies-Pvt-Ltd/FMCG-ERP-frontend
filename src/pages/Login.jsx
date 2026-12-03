// pages/Login.jsx — the sign-in page over a live space wallpaper (app/cosmos.js): the headline on one side, the form on
// a dark glass card on the other (stacked on narrow screens).
import { useEffect, useRef, useState } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import logo from '../assets/apocorp-logo.png'
import { useAuth } from '../app/auth'
import Icon from '../app/icons'
import { Button } from '../app/ui'

function savedCompany() {
  try { return localStorage.getItem('ss.company') || '' } catch { return '' }
}

export default function Login() {
  const { user, login } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [form, setForm] = useState({ company: savedCompany(), username: '', password: '' })
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const sky = useRef(null)

  useEffect(() => {                    // the wallpaper is loaded only for this page, and stopped when it closes
    let stop = null
    let gone = false
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    import('../app/cosmos').then(({ startCosmos }) => {
      if (!gone && sky.current) stop = startCosmos(sky.current, { still })
    }).catch(() => {})
    return () => { gone = true; stop?.() }
  }, [user])

  if (user) return <Navigate to={location.state?.from || '/'} replace />

  const set = (k) => (e) => { setForm((f) => ({ ...f, [k]: e.target.value })); setError('') }
  const submit = async (e) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      await login(form.company, form.username, form.password)
      navigate(location.state?.from || '/', { replace: true })
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  return (
    <div className="login cosmic">
      <canvas ref={sky} className="cosmos" aria-hidden="true" />
      <div className="login-hero">
        <img src={logo} alt="ApoCorp" />
        <div>
          <p className="eyebrow">Sales &amp; Logistics</p>
          <h1>Orders to doorstep, in two minutes.</h1>
          <p>Take the order, print the bill, send the driver with the challan, and keep count of every can and every rupee — on the counter laptop or a tablet.</p>
        </div>
        <p className="hint">Ctrl+S Save order · Ctrl+K Search · Enter Add flavour</p>
      </div>
      <div className="login-panel">
        <form className="login-form glass" onSubmit={submit} noValidate>
          <div>
            <h2>Sign in</h2>
            <p className="lead">Use the company code your administrator gave you.</p>
          </div>
          {error && <div className="alert alert-error" role="alert"><Icon name="alert" size={16} /><span>{error}</span></div>}
          <label>
            <span className="lbl">Company code</span>
            <input className="input" value={form.company} onChange={set('company')} placeholder="e.g. creamline"
              autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="organization" required />
          </label>
          <label>
            <span className="lbl">Username</span>
            <input className="input" value={form.username} onChange={set('username')} placeholder="e.g. counter"
              autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="username" required autoFocus={!!form.company} />
          </label>
          <label>
            <span className="lbl">Password</span>
            <span className="pw-wrap" style={{ display: 'block' }}>
              <input className="input" type={show ? 'text' : 'password'} value={form.password} onChange={set('password')}
                autoComplete="current-password" required />
              <button type="button" onClick={() => setShow((s) => !s)} aria-label={show ? 'Hide password' : 'Show password'}>
                <Icon name={show ? 'eyeOff' : 'eye'} size={18} />
              </button>
            </span>
          </label>
          <Button kind="primary" block type="submit" busy={busy} disabled={!form.company.trim() || !form.username.trim() || !form.password}>
            {busy ? 'Signing in…' : 'Sign in'}
          </Button>
          <p className="login-foot">Forgot your password? Ask the owner to reset it.</p>
        </form>
      </div>
    </div>
  )
}
