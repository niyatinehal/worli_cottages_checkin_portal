import { useEffect, useMemo, useState } from 'react'
import { callFunction } from '../lib/api'
import { CouponForm } from './CouponForm'
import { Gift } from './Gift'
import { type Availability, isFree, takenNights, useMounted } from './stay'
import './site.css'

const codeInLink = () => {
  const code = (new URLSearchParams(window.location.search).get('code') ?? '').trim().toUpperCase()
  return /^[A-Z0-9]{3,20}$/.test(code) ? code : ''
}

/** /offer, the page hosts share with a code in the link: /offer?code=... The code starts under a scratch card. */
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
        {mounted ? <Offer code={codeInLink()} isTaken={(from, to) => !isFree(from, to, taken)} /> : <Heading />}
      </main>
    </div>
  )
}

const Heading = ({ gift = false }: { gift?: boolean }) => (
  <div className="s-head">
    <p className="eyebrow">Coupon</p>
    <h1 className="s-h2">{gift ? "You've got a coupon" : 'Use your coupon'}</h1>
    <p className="lede">{gift
      ? 'Scratch the card to reveal your code, then choose your dates at Worli Cottage.'
      : "Enter your code and dates. We'll give you a message to send the host on Airbnb, who replies with your special offer."}</p>
  </div>
)

function Offer({ code, isTaken }: { code: string; isTaken: (checkIn: string, checkOut: string) => boolean }) {
  return <>
    <Heading gift={!!code} />
    {code ? <Gift heading="h2" code={code} isTaken={isTaken} /> : <CouponForm heading="h2" isTaken={isTaken} />}
  </>
}
