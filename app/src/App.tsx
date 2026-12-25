import { lazy, Suspense } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router'
import { ToastProvider } from './components/Toast'
import { CheckinLayout } from './guest/CheckinLayout'
import { DetailsStep } from './guest/DetailsStep'
import { Done } from './guest/Done'
import { FindBooking } from './guest/FindBooking'
import { GuestsStep } from './guest/GuestsStep'
import { Privacy } from './guest/Privacy'
import { RulesStep } from './guest/RulesStep'
import { SessionProvider } from './guest/session'
import { Welcome } from './guest/Welcome'

// Three sites are built from this app (see vite.config.ts):
//   `vite build --mode guest` -> checkin.worlicottage.com, guest pages only
//   `vite build --mode host`  -> host.worlicottage.com, host pages only
//   `vite build --mode site`  -> worlicottage.com, the showcase site only
// Any other mode (local dev, tests) serves all three, with the showcase at /site.
// MODE is replaced at build time, so the other sites' code is left out of the bundle.
const showcaseOnly = import.meta.env.MODE === 'site'
const guestSite = import.meta.env.MODE !== 'host' && !showcaseOnly
const hostSite = import.meta.env.MODE !== 'guest' && !showcaseOnly

// Separate downloads, so guests don't fetch the host dashboard or the showcase.
const HostApp = hostSite ? lazy(() => import('./host/HostApp')) : () => null
const showcase = showcaseOnly || (guestSite && hostSite)
const SiteApp = showcase ? lazy(() => import('./site/SiteApp')) : () => null
const OfferPage = showcase ? lazy(() => import('./site/OfferPage')) : () => null
const BookingPage = showcase ? lazy(() => import('./site/BookingPage')) : () => null
const TermsPage = showcase ? lazy(() => import('./site/TermsPage')) : () => null
/** The showcase's pages besides the homepage. Each is also written into HTML by scripts/prerender-site.mjs. */
const sitePages = { '/offer': OfferPage, '/booking': BookingPage, '/terms': TermsPage }

export default function App() {
  if (showcaseOnly) {
    const Shown = sitePages[window.location.pathname.replace(/\/$/, '') as keyof typeof sitePages] ?? SiteApp
    return <Suspense fallback={null}><Shown /></Suspense>
  }
  return (
    <BrowserRouter>
      <ToastProvider>
        {guestSite ? (
          <SessionProvider>
            <Routes>
              <Route path="/" element={<FindBooking />} />
              <Route path="/checkin" element={<CheckinLayout />}>
                <Route index element={<Navigate to="welcome" replace />} />
                <Route path="welcome" element={<Welcome />} />
                <Route path="details" element={<DetailsStep />} />
                <Route path="guests" element={<GuestsStep />} />
                <Route path="rules" element={<RulesStep />} />
                <Route path="done" element={<Done />} />
                <Route path="*" element={null} />
              </Route>
              <Route path="/privacy" element={<Privacy />} />
              {showcase && <Route path="/site" element={<Suspense fallback={null}><SiteApp /></Suspense>} />}
              {showcase && Object.entries(sitePages).map(([path, Shown]) => <Route key={path} path={path} element={<Suspense fallback={null}><Shown /></Suspense>} />)}
              {hostSite && <Route path="/host/*" element={<Suspense fallback={null}><HostApp /></Suspense>} />}
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </SessionProvider>
        ) : (
          <Routes>
            <Route path="/host/*" element={<Suspense fallback={null}><HostApp /></Suspense>} />
            <Route path="*" element={<Navigate to="/host" replace />} />
          </Routes>
        )}
      </ToastProvider>
    </BrowserRouter>
  )
}
