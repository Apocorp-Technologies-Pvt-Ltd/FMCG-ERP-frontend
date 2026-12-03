import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
// Inter is served from this site (no Google Fonts call): faster on shop Wi-Fi and allowed by the strict security policy
import '@fontsource/inter/400.css'
import '@fontsource/inter/500.css'
import '@fontsource/inter/600.css'
import '@fontsource/inter/700.css'
import '@fontsource/inter/800.css'
import './styles/base.css'
import './styles/shell.css'
import './styles/pages.css'
import './styles/print.css'
import App from './App.jsx'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
