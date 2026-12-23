// app/auth.jsx — who is signed in, their company, and the shared lists (states, units …).
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { get, hasTokens, post, setTokens } from '../lib/api'

const AuthContext = createContext(null)

// Who was signed in here last, with the shared lists: the app opens on this at once and checks it with the server in
// the background. Only for showing — the server checks the token and every permission on each request. Forgotten on
// sign-out.
const SAVED = 'ss.me'

function readSaved() {
  try {
    const saved = JSON.parse(localStorage.getItem(SAVED))
    return hasTokens() && saved?.user && saved?.company ? saved : null
  } catch { return null }
}

function save(changes) {
  try { localStorage.setItem(SAVED, JSON.stringify({ ...JSON.parse(localStorage.getItem(SAVED)), ...changes })) } catch { /* fine */ }
}

function forget() {
  try { localStorage.removeItem(SAVED) } catch { /* fine */ }
}

export function AuthProvider({ children }) {
  const [saved] = useState(readSaved)
  const [state, setState] = useState(saved ? { ready: true, user: saved.user, company: saved.company }
    : { ready: !hasTokens(), user: null, company: null })
  const [meta, setMeta] = useState(saved?.meta || null)

  const loadMeta = useCallback(() => get('/meta/').then((lists) => { setMeta(lists); save({ meta: lists }) }).catch(() => {}), [])

  const refresh = useCallback(async () => {
    const me = await get('/auth/me/')
    setState({ ready: true, user: me.user, company: me.company })
    save({ user: me.user, company: me.company })
    return me
  }, [])

  useEffect(() => {
    if (hasTokens()) {
      // no answer (Wi-Fi, server restarting) is not a refusal: someone already shown as signed in stays so
      refresh().catch((error) => {
        if (!saved || error.status === 401 || error.status === 403) setState({ ready: true, user: null, company: null })
      })
      loadMeta()
    }
    const onSignedOut = () => { forget(); setState({ ready: true, user: null, company: null }) }
    window.addEventListener('ss:signed-out', onSignedOut)
    return () => window.removeEventListener('ss:signed-out', onSignedOut)
  }, [refresh, loadMeta, saved])

  const login = useCallback(async (companyCode, username, password) => {
    const data = await post('/auth/login/', { company_code: companyCode, username, password })
    setTokens(data)
    setState({ ready: true, user: data.user, company: data.company })
    save({ user: data.user, company: data.company })
    try { localStorage.setItem('ss.company', companyCode.trim().toLowerCase()) } catch { /* ignore */ }
    loadMeta()
    return data
  }, [loadMeta])

  const logout = useCallback(async () => {
    let refreshToken = null
    try { refreshToken = JSON.parse(localStorage.getItem('ss.tokens'))?.refresh } catch { /* ignore */ }
    try { if (refreshToken) await post('/auth/logout/', { refresh: refreshToken }) } catch { /* signing out anyway */ }
    setTokens(null)
    forget()
    setState({ ready: true, user: null, company: null })
  }, [])

  // can('sales.add_salesorder') … — the permissions of this login (core/permissions.py PERMISSIONS). An owner can do
  // everything the company's plan includes. The server checks every permission again; the screens only hide what it
  // would refuse.
  const plan = state.company?.plan || null
  const can = useCallback((perm) => !plan?.blocked_perms?.includes(perm)
    && (state.user?.role === 'owner' || !!state.user?.perms?.includes(perm)), [state.user, plan])
  // has('dispatch') … — a module of the company's plan (core/plans.py): 'dispatch', 'payments', 'reports', 'expenses'
  const has = useCallback((module) => !plan || !!plan.modules?.includes(module), [plan])

  const value = useMemo(() => ({
    ...state,
    meta,
    plan,
    isOwner: state.user?.role === 'owner',
    can,
    has,
    login,
    logout,
    refresh,
  }), [state, meta, plan, can, has, login, logout, refresh])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export const useAuth = () => useContext(AuthContext)

/** The label for a value in one of the shared lists, e.g. label('states', '27') → 'Maharashtra'. */
export function useLabel() {
  const { meta } = useAuth()
  return useCallback((list, value) => meta?.[list]?.find((o) => o.value === value)?.label || value || '', [meta])
}
