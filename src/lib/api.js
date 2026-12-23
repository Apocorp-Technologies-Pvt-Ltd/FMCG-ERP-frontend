// lib/api.js — talks to the backend. Keeps the sign-in tokens, renews the short one silently, and turns every
// error into an ApiError with a sentence the screen can show.
const KEY = 'ss.tokens'
// On a PC this is empty and /api goes through the Vite server. In the web app built for Azure it is the backend's
// address from .env.production (VITE_API_URL), e.g. https://softserve-api.azurewebsites.net
const API = (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '')

function readTokens() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY))
    return saved && saved.access && saved.refresh ? saved : null
  } catch {
    return null
  }
}

let tokens = readTokens()
let renewing = null

export function setTokens(next) {
  tokens = next && next.access ? { access: next.access, refresh: next.refresh } : null
  try {
    if (tokens) localStorage.setItem(KEY, JSON.stringify(tokens))
    else localStorage.removeItem(KEY)
  } catch { /* private window: stays signed in until the tab closes */ }
}

export const hasTokens = () => !!tokens

export class ApiError extends Error {
  constructor(status, data) {
    super((data && data.detail) || (status === 0 ? 'No connection to the server. Check the Wi-Fi and try again.' : 'Something went wrong. Please try again.'))
    this.status = status
    this.errors = (data && data.errors) || {}
    this.problems = (data && data.problems) || []
  }
}

function signedOut() {
  setTokens(null)
  window.dispatchEvent(new Event('ss:signed-out'))
}

async function renew() {
  if (!tokens) return false
  if (!renewing) {
    renewing = fetch(`${API}/api/auth/refresh/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh: tokens.refresh }),
    })
      .then(async (res) => {
        if (res.status === 401) return false               // refused: sign in again
        if (!res.ok) throw new Error('not renewed')        // the server is restarting or busy: not a refusal, stay signed in
        setTokens(await res.json())
        return true
      })
      .finally(() => { renewing = null })
  }
  return renewing
}

async function send(path, { method = 'GET', body } = {}) {
  const headers = { Accept: 'application/json' }
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (tokens) headers.Authorization = `Bearer ${tokens.access}`
  return fetch(`${API}/api${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
}

async function call(path, options = {}) {
  let res
  try {
    res = await send(path, options)
    if (res.status === 401 && tokens && !path.startsWith('/auth/login')) {
      if (await renew()) res = await send(path, options)
      if (res.status === 401) {
        signedOut()
      }
    }
  } catch {
    throw new ApiError(0)
  }
  return res
}

export async function api(path, options = {}) {
  const res = await call(path, options)
  if (res.status === 204) return null
  let data = null
  try { data = await res.json() } catch { /* empty or not JSON */ }
  if (!res.ok) throw new ApiError(res.status, data)
  return data
}

// Two parts of the screen asking for the same thing at the same moment (Home and the menu's counts) share one request.
// Any change forgets the requests under way, so a screen that reloads after saving never gets an answer from before it.
const asking = new Map()

export function get(path) {
  if (!asking.has(path)) {
    const answer = api(path).finally(() => { if (asking.get(path) === answer) asking.delete(path) })
    asking.set(path, answer)
  }
  return asking.get(path)
}

const change = (path, options) => {
  asking.clear()
  return api(path, options).finally(() => asking.clear())
}
export const post = (path, body = {}) => change(path, { method: 'POST', body })
export const patch = (path, body) => change(path, { method: 'PATCH', body })

/** Downloads a file (Excel / PDF export) with the sign-in token. */
export async function download(path, filename) {
  const res = await call(path)
  if (!res.ok) {
    let data = null
    try { data = await res.json() } catch { /* not JSON */ }
    throw new ApiError(res.status, data)
  }
  const blob = await res.blob()
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}

/** Builds "?a=1&b=2" from an object, leaving out empty values. */
export function qs(params) {
  const search = new URLSearchParams()
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') search.set(k, v)
  })
  const text = search.toString()
  return text ? `?${text}` : ''
}
