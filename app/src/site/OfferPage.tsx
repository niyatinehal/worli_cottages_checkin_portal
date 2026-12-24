import { useEffect, useMemo, useRef, useState } from 'react'
import { callFunction } from '../lib/api'
import { CouponForm } from './CouponForm'
import { ScratchCard } from './ScratchCard'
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
  const [revealed, setRevealed] = useState(!code)
  const next = useRef<HTMLHeadingElement>(null)
  useEffect(() => { if (code && revealed) next.current?.focus({ preventScroll: true }) }, [code, revealed])
  return <>
    <Heading gift={!!code} />
    {code && <ScratchCard code={code} onReveal={() => setRevealed(true)} />}
    {code && revealed && (
      <div className="s-head s-next">
        <h2 ref={next} tabIndex={-1} className="s-applied">Your code is {code}. When would you like to stay?</h2>
        <p className="lede">We'll check your dates, then give you a message to send the host on Airbnb.</p>
      </div>
    )}
    {revealed && <CouponForm heading={code ? 'h3' : 'h2'} code={code} isTaken={isTaken} />}
  </>
}
