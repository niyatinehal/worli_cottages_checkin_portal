import { HttpError, must } from './http.ts'
import { db } from './server.ts'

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

/** Whether the code can be used at all today. `booked` is how many bookings have used it. */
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

const COLUMNS = 'id, code, label, discount_percent, valid_from, valid_until, min_nights, max_guests, max_redemptions, blackout_dates, active'
export async function findCoupon(column: 'code' | 'on_site', value: string | boolean): Promise<Coupon | null> {
  const { data, error } = await db.from('coupons').select(COLUMNS).eq(column, value).maybeSingle()
  if (error) throw new Error(error.message)
  return data as Coupon | null
}

/** Bookings made with the coupon, and people paying with it right now. Only counted when it has a limit. */
export async function couponUses(coupon: Coupon): Promise<number> {
  if (!coupon.max_redemptions) return 0
  return must(await db.rpc('coupon_uses', { p_coupon: coupon.id }).then((r) => ({ data: r.data === null ? null : { n: r.data as number }, error: r.error }))).n
}
