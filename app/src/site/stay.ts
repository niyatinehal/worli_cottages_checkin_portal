import { useSyncExternalStore } from 'react'
import { addDays } from '../lib/dates'

const noSubscribe = () => () => {}
/** False while the page is written into HTML at build time and for the first render, then true in the browser. */
export const useMounted = () => useSyncExternalStore(noSubscribe, () => true, () => false)

/** The homepage: the showcase build serves it at the root, local dev at /site. */
export const HOME_PATH = import.meta.env.MODE === 'site' ? '/' : '/site'

/** Shown only when filled in. Razorpay asks for a phone number or email on the site. */
export const CONTACT = {
  email: '',
  instagram: '', // e.g. 'worlicottage', once the handle is confirmed
  whatsapp: '', // digits with country code, e.g. '9198xxxxxxxx'
}

/** Free cancellation until this many days before check-in. The server decides; see _shared/pricing.ts. */
export const REFUND_DAYS = 7

export type Range = { start: string; end: string }
export type StayOption = {
  id: string
  name: string
  guests: number
  weekday_price: number
  weekend_price: number
  cleaning_fee: number
  /** Nights it can't be booked. */
  blocked: Range[]
}
export type Availability = { from: string; to: string; live: boolean; payments?: boolean; options?: StayOption[] }

export const rupees = (n: number) => `₹${n.toLocaleString('en-IN')}`

/** A coupon code from the address, e.g. /offer?code=... */
export function codeInLink(): string {
  const code = (new URLSearchParams(window.location.search).get('code') ?? '').trim().toUpperCase()
  return /^[A-Z0-9@]{3,20}$/.test(code) ? code : ''
}

/** Every night that is taken. A range's `end` is the check-out day, so it isn't a night. */
export function takenNights(ranges: Range[]): Set<string> {
  const nights = new Set<string>()
  for (const r of ranges) for (let d = r.start; d < r.end; d = addDays(d, 1)) nights.add(d)
  return nights
}

/** True when every night from check-in up to the day before check-out is free. */
export function isFree(checkIn: string, checkOut: string, taken: Set<string>): boolean {
  for (let d = checkIn; d < checkOut; d = addDays(d, 1)) if (taken.has(d)) return false
  return true
}
