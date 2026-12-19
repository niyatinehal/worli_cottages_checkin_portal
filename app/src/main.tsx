import { StrictMode } from 'react'
import { createRoot, hydrateRoot } from 'react-dom/client'
import '@fontsource-variable/bricolage-grotesque/opsz.css'
import '@fontsource-variable/inter'
import '@fontsource-variable/jetbrains-mono'
import './index.css'
import App from './App.tsx'

const root = document.getElementById('root')!
const app = <StrictMode><App /></StrictMode>
// The showcase build ships its page already written into the HTML (scripts/prerender-site.mjs), so React picks it up.
if (import.meta.env.MODE === 'site' && root.hasChildNodes()) hydrateRoot(root, app)
else createRoot(root).render(app)
