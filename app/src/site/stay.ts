import { useSyncExternalStore } from 'react'
import { addDays } from '../lib/dates'

const noSubscribe = () => () => {}
/** False while the page is written into HTML at build time and for the first render, then true in the browser. */
export const useMounted = () => useSyncExternalStore(noSubscribe, () => true, () => false)

export const HOME_LISTING = '1830361434294852387'
export const HOME_GUESTS = 15

/**
 * Names and sizes for the room listings, by Airbnb listing number. Rooms not listed here still appear,
 * as "Room 1", "Room 2"... in the order of their links in the AIRBNB_ICAL_URL secret, for 2 guests.
 */
export const ROOM_INFO: Record<string, { name: string; guests: number }> = {
  // '1234567890': { name: 'The Mural Room', guests: 2 },
}

/** Shown only when filled in. */
export const CONTACT = {
  instagram: '', // e.g. 'worlicottage', once the handle is confirmed
  whatsapp: '', // digits with country code, e.g. '9198xxxxxxxx'
}

export type Range = { start: string; end: string }
export type Availability = {
  from: string
  to: string
  live: boolean
  /** Nights the whole home can't be booked. */
  blocked: Range[]
  /** Nights each room can't be booked, in display order. Missing from older answers. */
  rooms?: { listing: string; blocked: Range[] }[]
}

export type StayOption = { listing: string; name: string; guests: number; blocked: Range[] }

/** The whole home first, then each room. */
export function stayOptions(data: Availability | null): StayOption[] {
  const home = { listing: HOME_LISTING, name: 'Whole home', guests: HOME_GUESTS, blocked: data?.blocked ?? [] }
  // A link without a listing number can't be booked, so it isn't shown.
  const rooms = (data?.rooms ?? []).filter((r) => /^\d+$/.test(r.listing)).map((r, i) => ({
    listing: r.listing,
    name: ROOM_INFO[r.listing]?.name ?? `Room ${i + 1}`,
    guests: ROOM_INFO[r.listing]?.guests ?? 2,
    blocked: r.blocked,
  }))
  return [home, ...rooms]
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

/** An Airbnb listing (the whole home unless given), with dates and guests filled in when we have them. */
export function airbnbLink(listing = HOME_LISTING, checkIn?: string | null, checkOut?: string | null, adults?: number): string {
  const url = new URL(`https://www.airbnb.co.in/rooms/${listing}`)
  if (checkIn && checkOut) {
    url.searchParams.set('check_in', checkIn)
    url.searchParams.set('check_out', checkOut)
  }
  if (adults) url.searchParams.set('adults', String(adults))
  return url.toString()
}
