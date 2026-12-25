import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Field } from '../components/Field'
import { ApiError, callFunction, messageOf } from '../lib/api'
import { addDays, nightsBetween, shortDate } from '../lib/dates'
import { cleanPhone } from '../lib/phone'
import { Calendar } from './Calendar'
import { type Availability, isFree, REFUND_DAYS, rupees, type StayOption, takenNights } from './stay'

type Quote = { stay: number; discount: number; total: number; coupon: { code: string; discount_percent: number } | null }
type Priced = { key: string; quote?: Quote; error?: string; couponError?: string }

/** Refusals that are about the coupon. The stay can still be booked without it. */
const COUPON_ERRORS = ['invalid_code', 'not_started', 'expired', 'used_up', 'blackout', 'too_short']
const isCouponError = (e: unknown) => e instanceof ApiError && COUPON_ERRORS.includes(e.code)

// An unfinished payment, so coming back to change something doesn't find the guest's own dates taken.
const UNFINISHED = 'worli-unfinished-order'

const range = (from: number, to: number) => Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i)

/** Dates, price, coupon, details and payment. */
export function Booking({ data, today, code, onCode, onStale }: {
  data: Availability
  today: string
  /** The coupon to use, from the scratch card, a link or typed here. */
  code: string
  onCode: (code: string) => void
  /** The dates have changed on the server, so load them again. */
  onStale: () => void
}) {
  const options = data.options ?? []
  const [chosen, setChosen] = useState<string>()
  const option = options.find((o) => o.id === chosen) ?? options[0]
  const [checkIn, setCheckIn] = useState<string | null>(null)
  const [checkOut, setCheckOut] = useState<string | null>(null)
  const [adultsWanted, setAdults] = useState(2)
  const [childrenWanted, setChildren] = useState(0)
  const [typed, setTyped] = useState('')
  const [priced, setPriced] = useState<Priced>()
  const [again, setAgain] = useState(0)
  const [paying, setPaying] = useState(false)
  // Why the guest has to choose again. Shown by the calendar, as the details form closes with the dates.
  const [notice, setNotice] = useState('')
  const noticeRef = useRef<HTMLParagraphElement>(null)
  useEffect(() => { if (notice) noticeRef.current?.focus() }, [notice])

  const taken = useMemo(() => takenNights(option.blocked), [option])
  const adults = Math.min(adultsWanted, option.guests)
  const children = Math.min(childrenWanted, option.guests - adults)
  const nights = checkIn && checkOut ? nightsBetween(checkIn, checkOut) : 0
  const ready = !!checkIn && !!checkOut && isFree(checkIn, checkOut, taken)
  const stay = { option_id: option.id, check_in: checkIn ?? '', check_out: checkOut ?? '', adults, children }
  const key = ready ? JSON.stringify([stay, code, again]) : ''
  const price = priced?.key === key ? priced : undefined
  const quote = price?.quote

  useEffect(() => {
    if (!key) return
    let current = true
    const [body, coupon] = JSON.parse(key) as [typeof stay, string]
    const ask = (withCode?: string) => callFunction<Quote>('quote', withCode ? { ...body, code: withCode } : body)
    const run = async (): Promise<Omit<Priced, 'key'>> => {
      try {
        return { quote: await ask(coupon) }
      } catch (e) {
        if (!coupon || !isCouponError(e)) throw e
        return { quote: await ask(), couponError: messageOf(e) }
      }
    }
    run().catch((e) => ({ error: messageOf(e) })).then((r) => { if (current) setPriced({ key, ...r }) })
    return () => { current = false }
  }, [key])

  function choose(next: StayOption) {
    setChosen(next.id)
    const nextTaken = takenNights(next.blocked)
    // Keep the dates only if they're still free for the new choice.
    if (checkIn && (nextTaken.has(checkIn) || (checkOut && !isFree(checkIn, checkOut, nextTaken)))) pick(null, null)
  }
  function pick(from: string | null, to: string | null) {
    setNotice('')
    setCheckIn(from)
    setCheckOut(to)
    if (!to) setPaying(false)
  }

  return <>
    {options.length > 1 && (
      <fieldset className="s-options">
        <legend className="sr-only">What would you like to book?</legend>
        {options.map((o) => (
          <label key={o.id} className="s-option">
            <input type="radio" name="stay" value={o.id} checked={o.id === option.id} onChange={() => choose(o)} />
            <span><b>{o.name}</b><small>Up to {o.guests} guests · from {rupees(Math.min(o.weekday_price, o.weekend_price))} a night</small></span>
          </label>
        ))}
      </fieldset>
    )}
    <div className="s-book">
      <div className="s-cal-wrap">
        {notice && <p ref={noticeRef} tabIndex={-1} className="note" role="alert"><strong>{notice}</strong></p>}
        <Calendar today={addDays(today, 1)} lastDay={data.to} taken={taken} checkIn={checkIn} checkOut={checkOut} onChange={pick} />
      </div>
      <aside className="s-summary" aria-label="Your stay">
        <div>
          <p className="s-choice">{option.name}</p>
          <p className="hint">{option.weekday_price === option.weekend_price
            ? `${rupees(option.weekday_price)} a night`
            : `${rupees(option.weekday_price)} a night, ${rupees(option.weekend_price)} on Fridays and Saturdays`}</p>
        </div>
        <dl className="booking">
          <div><dt>Check-in</dt><dd>{checkIn ? shortDate(checkIn) : 'Add date'}</dd></div>
          <div><dt>Check-out</dt><dd>{checkOut ? shortDate(checkOut) : 'Add date'}</dd></div>
        </dl>
        <div className="grid2">
          <Field id="b-adults" label="Adults">
            <select value={adults} onChange={(e) => setAdults(Number(e.target.value))}>
              {range(1, option.guests).map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </Field>
          <Field id="b-children" label="Children">
            <select value={children} onChange={(e) => setChildren(Number(e.target.value))}>
              {range(0, option.guests - adults).map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </Field>
        </div>

        {code ? (
          <div>
            <p className="s-code"><span>Coupon <b className="mono">{code}</b></span>
              <button type="button" className="linkbtn" onClick={() => { onCode(''); setTyped('') }}>Remove<span className="sr-only"> coupon {code}</span></button></p>
            {price?.couponError && <p className="err" role="alert">{price.couponError}</p>}
          </div>
        ) : (
          <form className="s-code-form" onSubmit={(e) => { e.preventDefault(); if (typed.trim()) onCode(typed.trim().toUpperCase()) }}>
            <Field id="b-coupon" label="Coupon code">
              <input type="text" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={20} />
            </Field>
            <button type="submit" className="btn btn-line">Apply</button>
          </form>
        )}

        <div aria-live="polite" className="s-price">
          {!checkIn ? <p className="hint">Tap a day to choose check-in.</p>
            : !checkOut ? <p className="hint">Now choose your check-out day.</p>
              : price?.error ? <p className="err">{price.error}</p>
                : !quote ? <p className="hint">Working out your price…</p>
                  : <dl className="s-sum">
                    <div><dt>{nights} {nights === 1 ? 'night' : 'nights'}</dt><dd>{rupees(quote.stay - option.cleaning_fee)}</dd></div>
                    {option.cleaning_fee > 0 && <div><dt>Cleaning fee</dt><dd>{rupees(option.cleaning_fee)}</dd></div>}
                    {quote.coupon && <>
                      <div><dt>Price before coupon</dt><dd><s>{rupees(quote.stay)}</s></dd></div>
                      <div className="s-off"><dt>{quote.coupon.code}, {quote.coupon.discount_percent}% off</dt><dd>−{rupees(quote.discount)}</dd></div>
                    </>}
                    <div className="s-total"><dt>Total to pay</dt><dd>{rupees(quote.total)}</dd></div>
                  </dl>}
        </div>
        {price?.error && <button type="button" className="btn btn-line" onClick={() => setAgain(again + 1)}>Try again</button>}
        {!paying && <button type="button" className="btn btn-primary s-book-btn" disabled={!quote} onClick={() => setPaying(true)}>Book now</button>}
        {(checkIn || checkOut) && <button type="button" className="linkbtn" onClick={() => pick(null, null)}>Clear dates</button>}
        <p className="hint">Free cancellation until {REFUND_DAYS} days before check-in.</p>
      </aside>
    </div>
    {paying && ready && (
      <Details stay={stay} quote={quote} online={!!data.payments} onStale={() => { setAgain(again + 1); onStale() }}
        onGone={(message) => { pick(null, null); setNotice(message); onStale() }} />
    )}
  </>
}

type Key = 'name' | 'phone' | 'email' | 'accepted'

function Details({ stay, quote, online, onStale, onGone }: {
  /** False until online payment is connected: the guest reserves and the host arranges payment. */
  online: boolean
  stay: Record<string, unknown>
  quote?: Quote
  /** The price or coupon has changed: work it out again. */
  onStale: () => void
  /** These dates can't be booked any more. */
  onGone: (message: string) => void
}) {
  const [f, setF] = useState({ name: '', phone: '', email: '', accepted: false })
  const [errors, setErrors] = useState<Partial<Record<Key | 'form', string>>>({})
  const [busy, setBusy] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => heading.current?.focus(), [])
  const edit = (key: 'name' | 'phone' | 'email') => (e: { target: { value: string } }) => { setF({ ...f, [key]: e.target.value }); setErrors({ ...errors, [key]: '', form: '' }) }

  function show(found: Partial<Record<Key | 'form', string>>) {
    setErrors(found)
    const first = (['name', 'phone', 'email', 'accepted'] as const).find((k) => found[k])
    if (first) document.getElementById(`d-${first}`)?.focus()
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!quote) return
    const phone = cleanPhone(f.phone)
    const found: Partial<Record<Key, string>> = {}
    if (f.name.trim().length < 2) found.name = 'Enter your full name.'
    if (!phone) found.phone = 'Enter a valid phone number.'
    if (!/^\S+@\S+\.\S+$/.test(f.email.trim())) found.email = 'Enter a valid email address.'
    if (!f.accepted) found.accepted = 'Please accept the terms to continue.'
    if (Object.keys(found).length) return show(found)
    setErrors({})
    setBusy(true)
    try {
      const replaces = sessionStorage.getItem(UNFINISHED)
      const order = await callFunction<{ order_id: string; pay_url: string | null }>('create-booking', {
        ...stay, name: f.name.trim(), phone, email: f.email.trim(), accepted: true, expected_total: quote.total,
        ...(quote.coupon ? { code: quote.coupon.code } : {}), ...(replaces ? { replaces } : {}),
      })
      sessionStorage.setItem(UNFINISHED, order.order_id)
      window.location.assign(order.pay_url ?? `/booking?id=${order.order_id}`)
      // Stays busy while the payment page loads.
    } catch (error) {
      setBusy(false)
      if (error instanceof ApiError && error.fields.length) {
        return show(Object.fromEntries(error.fields.map((x) => [x.field in f ? x.field : 'form', x.message])))
      }
      if (error instanceof ApiError && ['dates_taken', 'not_on_sale'].includes(error.code)) return onGone(error.message)
      show({ form: messageOf(error) })
      if (error instanceof ApiError && (error.code === 'price_changed' || isCouponError(error))) onStale()
    }
  }

  return (
    <form className="s-coupon s-details" onSubmit={submit} noValidate>
      <h3 ref={heading} tabIndex={-1} className="s-applied">Your details</h3>
      <Field id="d-name" label="Full name" hint="As on your photo ID. You'll need it to check in." error={errors.name}>
        <input type="text" value={f.name} onChange={edit('name')} autoComplete="name" maxLength={120} />
      </Field>
      <Field id="d-phone" label="Phone number" error={errors.phone}>
        <input type="tel" value={f.phone} onChange={edit('phone')} autoComplete="tel" maxLength={24} placeholder="98000 00000" />
      </Field>
      <Field id="d-email" label="Email" error={errors.email}>
        <input type="email" value={f.email} onChange={edit('email')} autoComplete="email" maxLength={200} />
      </Field>
      <div>
        <label className="s-accept"><input id="d-accepted" type="checkbox" checked={f.accepted} aria-invalid={!!errors.accepted} aria-describedby={errors.accepted ? 'd-accepted-error' : undefined}
          onChange={(e) => { setF({ ...f, accepted: e.target.checked }); setErrors({ ...errors, accepted: '' }) }} />
          <span>I accept the <a href="/terms" target="_blank" rel="noopener">terms and refund policy</a>.</span></label>
        {errors.accepted && <span className="err" id="d-accepted-error">{errors.accepted}</span>}
      </div>
      {errors.form && <p className="err" role="alert">{errors.form}</p>}
      <button type="submit" className="btn btn-primary s-book-btn" disabled={busy || !quote}>{busy ? (online ? 'Opening payment…' : 'Reserving…') : quote ? `${online ? 'Pay' : 'Reserve for'} ${rupees(quote.total)}` : 'Working out your price…'}</button>
      <p className="hint">{online
        ? "You'll pay on Razorpay's secure page. We hold your dates for 15 minutes while you do."
        : "You don't pay now. We hold your dates for 24 hours and contact you to arrange payment."}</p>
    </form>
  )
}
