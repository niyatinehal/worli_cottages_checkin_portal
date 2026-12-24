import { useEffect, useMemo, useState } from 'react'
import { callFunction } from '../lib/api'
import { CouponForm } from './CouponForm'
import { type Availability, isFree, takenNights, useMounted } from './stay'
import './site.css'

/** /offer, the page hosts share with a code in the link: /offer?code=... */
export default function OfferPage() {
  const [blocked, setBlocked] = useState<Availability['blocked']>([])
  // The link's code isn't known when this page is written into HTML at build time.
  const mounted = useMounted()
  useEffect(() => {
    // Without it the form still works; the host sees clashes on Airbnb.
    callFunction<Availability>('availability', {}).then((a) => setBlocked(a.blocked), () => {})
  }, [])
  const taken = useMemo(() => takenNights(blocked), [blocked])
  return (
    <div className="site s-offer-page">
      <header className="s-top wrap"><a className="s-brand" href={import.meta.env.MODE === 'site' ? '/' : '/site'}>Worli Cottage</a></header>
      <main className="wrap s-section">
        <div className="s-head">
          <p className="eyebrow">Coupon</p>
          <h1 className="s-h2">Use your coupon</h1>
          <p className="lede">Enter your code and dates. We'll give you a message to send the host on Airbnb, who replies with your special offer.</p>
        </div>
        {mounted && <CouponForm heading="h2" code={(new URLSearchParams(window.location.search).get('code') ?? '').trim().toUpperCase().slice(0, 20)}
          isTaken={(from, to) => !isFree(from, to, taken)} />}
      </main>
    </div>
  )
}
