import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError, callFunction, messageOf } from '../lib/api'
import { dateRange } from '../lib/dates'
import { Page } from './Page'
import { HOME_PATH, REFUND_DAYS, rupees, useMounted } from './stay'

type Order = {
  status: 'held' | 'requested' | 'expired' | 'paid' | 'refund_due' | 'refunded' | 'cancelled'
  name: string; check_in: string; check_out: string; adults: number; children: number
  stay: number; discount: number; total: number; refund: number | null
  code: string | null; checkin_url: string | null; pay_url: string | null
  held_until: string | null; can_cancel: boolean; refund_if_cancelled: number
}

/** /booking?id=...: where guests land after paying, and their page for the booking until they arrive. */
export default function BookingPage() {
  const id = useMounted() ? new URLSearchParams(window.location.search).get('id') ?? '' : null
  return <Page>{id === null ? <Title text="Your booking" /> : <Status id={id} />}</Page>
}

const Title = ({ text }: { text: string }) => <h1 className="s-h2">{text}</h1>
const TRIES = 40
const until = (iso: string) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(iso))

function Status({ id }: { id: string }) {
  const [order, setOrder] = useState<Order>()
  const [error, setError] = useState('')
  const [tries, setTries] = useState(0)

  const load = useCallback(() => callFunction<Order>('booking-status', { order_id: id })
    .then((o) => { setOrder(o); setError('') }, (e) => setError(e instanceof ApiError && e.status === 400 ? "We couldn't find this booking. Check the link." : messageOf(e))), [id])

  useEffect(() => {
    // Razorpay adds its own details to the address. Keep only ours, so the link is short enough to save.
    window.history.replaceState(null, '', `?id=${encodeURIComponent(id)}`)
  }, [id])
  const waiting = !order || order.status === 'held'
  useEffect(() => {
    if (!waiting || tries >= TRIES || (error && !order && tries > 3)) return
    const timer = setTimeout(() => { void load().then(() => setTries((n) => n + 1)) }, tries ? 3000 : 0)
    return () => clearTimeout(timer)
  }, [waiting, tries, load, error, order])

  if (!order) return <><Title text="Your booking" />{error ? <p className="err" role="alert">{error}</p> : <p className="hint" role="status">Loading your booking…</p>}</>

  const people = `${order.adults} ${order.adults === 1 ? 'adult' : 'adults'}${order.children ? `, ${order.children} ${order.children === 1 ? 'child' : 'children'}` : ''}`
  const again = <div><a className="btn btn-primary" href={`${HOME_PATH}#dates`}>Choose dates again</a></div>
  const refund = order.refund ? rupees(order.refund) : ''
  const say = {
    held: ['Waiting for your payment', "This page updates by itself once it goes through. If you've paid, don't pay again."],
    requested: ['Your dates are reserved', `Next step: payment. Online payment isn't open yet, so we'll contact you by phone or email to arrange it.${order.held_until ? ` We're holding your dates until ${until(order.held_until)}.` : ''} Your booking is confirmed once you've paid. Save this page to check on it.`],
    paid: ['Your booking is confirmed', 'Thank you! Save or bookmark this page: it has your booking code, and you can cancel here.'],
    expired: ['This booking ran out of time', "We didn't receive the payment in time, so we've released the dates. If you did pay, reload this page in a few minutes."],
    refund_due: ['Your refund is on its way', `We're returning ${refund} to you. The booking isn't active.`],
    refunded: ['Your booking is refunded', `We've sent ${refund} back to the way you paid. It usually arrives within 5 to 7 working days.`],
    cancelled: ['Your booking is cancelled', "It was cancelled too close to check-in for a refund."],
  }[order.status]

  return <>
    <div className="s-head" role="status">
      {order.status === 'paid' && <svg className="s-seal" viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="29" pathLength="1" /><path d="M20 33l8 8 16-18" pathLength="1" /></svg>}
      <Title text={say[0]} />
      <p className="lede">{say[1]}</p>
    </div>
    <div className="s-coupon">
      {order.code && <p className="s-ref"><span>Booking code</span><b>{order.code}</b></p>}
      <dl className="s-sum">
        <div><dt>Stay</dt><dd>{order.name}</dd></div>
        <div><dt>Dates</dt><dd>{dateRange(order.check_in, order.check_out)} {order.check_out.slice(0, 4)}</dd></div>
        <div><dt>Guests</dt><dd>{people}</dd></div>
        {order.discount > 0 && <>
          <div><dt>Price before coupon</dt><dd><s>{rupees(order.stay)}</s></dd></div>
          <div className="s-off"><dt>Coupon</dt><dd>−{rupees(order.discount)}</dd></div>
        </>}
        <div className="s-total"><dt>{['held', 'requested', 'expired'].includes(order.status) ? 'Total to pay' : 'Paid'}</dt><dd>{rupees(order.total)}</dd></div>
      </dl>
      {order.checkin_url && <div className="stack-sm">
        <a className="btn btn-primary s-book-btn" href={order.checkin_url}>Check in online</a>
        <p className="hint">Do this any time before you arrive. You'll need a photo ID for each adult.</p>
      </div>}
      {order.pay_url && <a className="btn btn-primary s-book-btn" href={order.pay_url}>Go to payment</a>}
      {order.can_cancel && <Cancel id={id} order={order} onDone={setOrder} />}
    </div>
    {error && <p className="err" role="alert">{error}</p>}
    {['expired', 'refund_due', 'refunded', 'cancelled'].includes(order.status) && again}
  </>
}

function Cancel({ id, order, onDone }: { id: string; order: Order; onDone: (o: Order) => void }) {
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const question = useRef<HTMLParagraphElement>(null)
  useEffect(() => { if (asking) question.current?.focus() }, [asking])
  if (!asking) return <button type="button" className="linkbtn" onClick={() => setAsking(true)}>Cancel booking</button>
  const back = order.refund_if_cancelled
  return (
    <div className="stack-sm">
      <p ref={question} tabIndex={-1} className="note"><strong>Cancel this booking?</strong>
        <span>{back ? `You'll get ${rupees(back)} back.` : `Check-in is less than ${REFUND_DAYS} days away, so you won't get a refund.`}</span></p>
      {error && <p className="err" role="alert">{error}</p>}
      <div className="row">
        <button type="button" className="btn btn-line" disabled={busy} onClick={async () => {
          setBusy(true)
          try {
            onDone(await callFunction<Order>('cancel-booking', { order_id: id, expected_refund: back }))
          } catch (e) {
            setError(messageOf(e))
            setBusy(false)
          }
        }}>{busy ? 'Cancelling…' : 'Yes, cancel it'}</button>
        <button type="button" className="btn btn-line" disabled={busy} onClick={() => setAsking(false)}>Keep my booking</button>
      </div>
    </div>
  )
}
