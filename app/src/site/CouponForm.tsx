import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Field } from '../components/Field'
import { ApiError, callFunction, messageOf } from '../lib/api'
import { addDays, todayIST } from '../lib/dates'
import { HOME_GUESTS } from './stay'

type Claim = { reference: string; discount_percent: number; label: string; airbnb_url: string; message_text: string }
type Key = 'code' | 'checkIn' | 'checkOut' | 'guests'

/** Which field each refusal from claim-coupon is about. Anything else is shown under the form. */
const fieldOf: Record<string, Key> = {
  invalid_code: 'code', not_started: 'code', expired: 'code', used_up: 'code',
  bad_check_in: 'checkIn', blackout: 'checkIn', bad_check_out: 'checkOut', too_short: 'checkOut', too_many_guests: 'guests',
}

/** Checks a coupon code, then shows the guest what to send the host on Airbnb. */
export function CouponForm({ code: givenCode = '', checkIn: pickedIn, checkOut: pickedOut, guests: pickedGuests = 2, isTaken, heading = 'h3', given = false }: {
  code?: string
  /** The guest already has the code from the scratch card, so don't ask for it. */
  given?: boolean
  /** Dates and guests already chosen on the page. The guest can still change them here. */
  checkIn?: string | null
  checkOut?: string | null
  guests?: number
  isTaken: (checkIn: string, checkOut: string) => boolean
  /** The level that follows the heading above the form. */
  heading?: 'h2' | 'h3'
}) {
  const [code, setCode] = useState(givenCode)
  const [ownIn, setIn] = useState<string>()
  const [ownOut, setOut] = useState<string>()
  const [ownGuests, setGuests] = useState<number>()
  const checkIn = ownIn ?? pickedIn ?? ''
  const checkOut = ownOut ?? pickedOut ?? ''
  const guests = ownGuests ?? pickedGuests
  const [errors, setErrors] = useState<Partial<Record<Key | 'form', string>>>({})
  const [busy, setBusy] = useState(false)
  const [claim, setClaim] = useState<Claim>()
  const tomorrow = addDays(todayIST(), 1)

  function show(found: Partial<Record<Key | 'form', string>>) {
    setErrors(found)
    const first = (['code', 'checkIn', 'checkOut', 'guests'] as const).find((k) => found[k])
    if (first) document.getElementById(`c-${first}`)?.focus()
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    const found: Partial<Record<Key, string>> = {}
    if (!code.trim()) found.code = 'Enter your code.'
    if (!checkIn) found.checkIn = 'Choose a check-in date.'
    else if (checkIn < tomorrow) found.checkIn = 'Choose a check-in date after today.'
    if (!checkOut) found.checkOut = 'Choose a check-out date.'
    else if (checkIn && checkOut <= checkIn) found.checkOut = 'Check-out must be after check-in.'
    if (!Object.keys(found).length && isTaken(checkIn, checkOut)) found.checkIn = 'The cottage is already booked on those dates. Try different dates.'
    if (Object.keys(found).length) return show(found)
    setErrors({})
    setBusy(true)
    try {
      setClaim(await callFunction<Claim>('claim-coupon', { code: code.trim(), check_in: checkIn, check_out: checkOut, guests }))
    } catch (error) {
      const key = error instanceof ApiError ? fieldOf[error.code] : undefined
      show({ [key ?? 'form']: messageOf(error) })
    }
    setBusy(false)
  }

  if (claim) return <Claimed claim={claim} level={heading} again={given ? 'Change dates or guests' : 'Use a different code'} onAgain={() => { setClaim(undefined); if (!given) setCode('') }} />
  return (
    <form className="s-coupon" onSubmit={submit} noValidate>
      {!given && <Field id="c-code" label="Coupon code" error={errors.code}>
        <input type="text" value={code} onChange={(e) => { setCode(e.target.value.toUpperCase()); setErrors({}) }} autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={20} />
      </Field>}
      <div className="grid2">
        <Field id="c-checkIn" label="Check-in" error={errors.checkIn}>
          <input type="date" value={checkIn} min={tomorrow} onChange={(e) => { setIn(e.target.value); setErrors({}) }} />
        </Field>
        <Field id="c-checkOut" label="Check-out" error={errors.checkOut}>
          <input type="date" value={checkOut} min={addDays(checkIn || tomorrow, 1)} onChange={(e) => { setOut(e.target.value); setErrors({}) }} />
        </Field>
      </div>
      <Field id="c-guests" label="Number of guests" error={errors.guests}>
        <select value={guests} onChange={(e) => { setGuests(Number(e.target.value)); setErrors({}) }}>
          {Array.from({ length: HOME_GUESTS }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n} {n === 1 ? 'guest' : 'guests'}</option>)}
        </select>
      </Field>
      {(errors.form || (given && errors.code)) && <p className="err" role="alert">{errors.form || errors.code}</p>}
      <button type="submit" className="btn btn-primary s-book-btn" disabled={busy}>{busy ? 'Checking…' : given ? 'Get my discount' : 'Apply code'}</button>
    </form>
  )
}

function Claimed({ claim: c, level: Heading, again, onAgain }: { claim: Claim; level: 'h2' | 'h3'; again: string; onAgain: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null)
  const [copied, setCopied] = useState('')
  useEffect(() => heading.current?.focus(), [])
  const copy = () => navigator.clipboard.writeText(c.message_text)
    .then(() => setCopied('Copied. Now paste it into the message on Airbnb.'), () => setCopied("Couldn't copy. Press and hold the message to copy it."))
  return (
    <div className="s-coupon">
      <div className="stack-sm">
        <Heading ref={heading} tabIndex={-1} className="s-applied">🎉 Code applied! You get {c.discount_percent}% off.</Heading>
        <p>Message the host on Airbnb with this code to book at this price.</p>
      </div>
      <p className="s-ref"><span>Your reference</span><b>{c.reference}</b></p>
      <div className="stack-sm">
        <p className="legend">1. Copy this message</p>
        <p className="s-message">{c.message_text}</p>
        <button type="button" className="btn btn-primary s-book-btn" onClick={copy}>Copy message</button>
        <p className="hint" role="status">{copied}</p>
      </div>
      <div className="stack-sm">
        <p className="legend">2. Paste and send it on Airbnb</p>
        <p className="note"><strong>The button below opens a message to the host.</strong><span>Log in to Airbnb if it asks, then paste and send. Don't tap Reserve first, or you'll pay the full price.</span></p>
        <a className="btn btn-line s-book-btn" href={c.airbnb_url} target="_blank" rel="noopener">Message host on Airbnb</a>
      </div>
      <button type="button" className="linkbtn" onClick={onAgain}>{again}</button>
    </div>
  )
}
