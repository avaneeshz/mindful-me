import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import { installClickLogging } from '@/lib/clickLogging'
import { initDeviceCache } from '@/lib/deviceCache'
import './styles/index.css'

installClickLogging()

const container = document.getElementById('root')
if (!container) throw new Error('Root container #root not found')

// The large caches are read into memory before the first render, so every
// screen can keep reading them synchronously. Resolves within a couple of
// seconds whatever happens (falling back to localStorage), so it never blocks.
void initDeviceCache().then(() => {
  createRoot(container).render(
    <StrictMode>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </StrictMode>,
  )
})
