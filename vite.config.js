import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

// On a PC the browser only talks to the Vite server; /api is passed on to the Django backend (start.py sets its address).
const backend = process.env.SS_BACKEND_URL || 'http://127.0.0.1:8014'

/**
 * Production build only: writes a Content-Security-Policy into index.html so the web app may load nothing but its own
 * files and may talk to nothing but its own backend (VITE_API_URL) — on S3 + CloudFront, Amplify or any static host.
 * Stops the build when VITE_API_URL is missing or still the placeholder, so a web app that cannot sign in never ships.
 * `vite build --mode e2e` (the automated browser test, backend/e2e) is served by the test server itself: same policy,
 * but it talks only to its own address over plain http on this computer.
 */
function securityPolicy(api, e2e) {
  return {
    name: 'apocorp-security-policy',
    apply: 'build',
    configResolved() {
      if (e2e) return
      if (!/^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(api) || /replace/i.test(api)) {
        throw new Error('\n\nVITE_API_URL is not set to the backend address (https, no /api at the end).\n'
          + 'Set it in frontend/.env.production or as an environment variable, e.g. VITE_API_URL=https://api.sales.example.com\n')
      }
    },
    transformIndexHtml(html) {
      const csp = [
        "default-src 'self'",
        "script-src 'self'",
        "style-src 'self'",
        "img-src 'self' data: blob:",
        "font-src 'self'",
        e2e ? "connect-src 'self'" : `connect-src 'self' ${api}`,
        "manifest-src 'self'",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
        ...(e2e ? [] : ['upgrade-insecure-requests']),
      ].join('; ')
      return html.replace('<head>', `<head>\n    <meta http-equiv="Content-Security-Policy" content="${csp}" />`)
    },
  }
}

export default defineConfig(({ mode }) => {
  const e2e = mode === 'e2e'
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  const api = e2e ? '' : String(env.VITE_API_URL || '').trim().replace(/\/+$/, '')
  return {
    plugins: [react(), securityPolicy(api, e2e)],
    server: {
      proxy: { '/api': { target: backend, changeOrigin: false } },
    },
    preview: {
      proxy: { '/api': { target: backend, changeOrigin: false } },
    },
    build: {
      chunkSizeWarningLimit: 700,
    },
  }
})
