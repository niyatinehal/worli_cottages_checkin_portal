import { HttpError } from '../_shared/http.ts'

export type Coupon = {
  id: string
  code: string
  label: string
  discount_percent: number
  valid_from: string
  valid_until: string | null
  min_nights: number
  max_guests: number
  max_redemptions: number | null
  blackout_dates: string[]
  active: boolean
}
export type Stay = { check_in: string; check_out: string; guests: number }

const DAY = 86_400_000
const nightsOf = (s: Stay) => (Date.parse(s.check_out) - Date.parse(s.check_in)) / DAY
const refuse = (code: string, message: string) => { throw new HttpError(400, code, message) }

/** Checked before the code is looked up, so bad dates say nothing about whether a code exists. */
export function checkDates(stay: Stay, today: string) {
  if (stay.check_in <= today) refuse('bad_check_in', 'Choose a check-in date after today.')
  if (nightsOf(stay) < 1) refuse('bad_check_out', 'Check-out must be after check-in.')
  if (nightsOf(stay) > 90) refuse('bad_check_out', 'Stays can be up to 90 nights.')
}

/** Whether the code can be used at all today. `booked` is how many claims on it ended in a booking. */
export function checkOpen(coupon: Coupon | null, booked: number, today: string): asserts coupon is Coupon {
  // A paused code looks the same as one that never existed.
  if (!coupon?.active) throw new HttpError(404, 'invalid_code', "This code isn't valid.")
  if (today < coupon.valid_from) refuse('not_started', "This code can't be used yet.")
  if (coupon.valid_until && today > coupon.valid_until) refuse('expired', 'This code has expired.')
  if (coupon.max_redemptions !== null && booked >= coupon.max_redemptions) refuse('used_up', 'This code has been fully used.')
}

export function checkCoupon(coupon: Coupon | null, stay: Stay, booked: number, today: string): asserts coupon is Coupon {
  checkOpen(coupon, booked, today)
  if (nightsOf(stay) < coupon.min_nights) refuse('too_short', `This code is for stays of ${coupon.min_nights} nights or more.`)
  // The check-out day isn't a night of the stay.
  if (coupon.blackout_dates.some((d) => d >= stay.check_in && d < stay.check_out)) {
    refuse('blackout', "This code can't be used on those dates. Try different dates.")
  }
  if (stay.guests > coupon.max_guests) {
    refuse('too_many_guests', `This code is for up to ${coupon.max_guests} ${coupon.max_guests === 1 ? 'guest' : 'guests'}.`)
  }
}

// Without characters that are easy to mix up when read aloud: 0/O, 1/I/L.
const LETTERS = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'
export const newReference = (code: string) =>
  `${code}-${[...crypto.getRandomValues(new Uint32Array(4))].map((n) => LETTERS[n % LETTERS.length]).join('')}`

/** "19–21 Jan 2027", "30 Jan – 2 Feb 2027" or "30 Dec 2026 – 2 Jan 2027". */
export function dateText(from: string, to: string): string {
  const format = (iso: string, options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', ...options }).format(new Date(iso))
  const full = format(to, { month: 'short', year: 'numeric' })
  if (from.slice(0, 7) === to.slice(0, 7)) return `${Number(from.slice(8))}–${full}`
  return `${format(from, from.slice(0, 4) === to.slice(0, 4) ? { month: 'short' } : { month: 'short', year: 'numeric' })} – ${full}`
}

/** For the guest to paste into Airbnb. No links: Airbnb hides or blocks them. */
export const messageText = (code: string, reference: string, s: Stay) =>
  `Hi! I have coupon code ${code} (ref ${reference}). Dates: ${dateText(s.check_in, s.check_out)}, ${s.guests} ${s.guests === 1 ? 'guest' : 'guests'}. Could you send me the special offer?`

/** Airbnb's own "Message host" page for the listing, with the stay filled in. Guests who aren't logged in log in first. */
export const airbnbUrl = (listing: string, s: Stay) =>
  `https://www.airbnb.co.in/contact_host/${listing}/send_message?check_in=${s.check_in}&check_out=${s.check_out}&adults=${s.guests}`
