// app/auth.jsx — who is signed in, their company, and the shared lists (states, units …).
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { get, hasTokens, post, setTokens } from '../lib/api'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [state, setState] = useState({ ready: !hasTokens(), user: null, company: null })
  const [meta, setMeta] = useState(null)

  const loadMeta = useCallback(() => get('/meta/').then(setMeta).catch(() => {}), [])

  const refresh = useCallback(async () => {
    const me = await get('/auth/me/')
    setState({ ready: true, user: me.user, company: me.company })
    return me
  }, [])

  useEffect(() => {
    if (hasTokens()) {
      refresh().then(loadMeta).catch(() => setState({ ready: true, user: null, company: null }))
    }
    const onSignedOut = () => setState({ ready: true, user: null, company: null })
    window.addEventListener('ss:signed-out', onSignedOut)
    return () => window.removeEventListener('ss:signed-out', onSignedOut)
  }, [refresh, loadMeta])

  const login = useCallback(async (companyCode, username, password) => {
    const data = await post('/auth/login/', { company_code: companyCode, username, password })
    setTokens(data)
    setState({ ready: true, user: data.user, company: data.company })
    try { localStorage.setItem('ss.company', companyCode.trim().toLowerCase()) } catch { /* ignore */ }
    loadMeta()
    return data
  }, [loadMeta])

  const logout = useCallback(async () => {
    let refreshToken = null
    try { refreshToken = JSON.parse(localStorage.getItem('ss.tokens'))?.refresh } catch { /* ignore */ }
    try { if (refreshToken) await post('/auth/logout/', { refresh: refreshToken }) } catch { /* signing out anyway */ }
    setTokens(null)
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
