import { addDays, dateRange, todayIST } from '../lib/dates'
import { supabase } from './supabase'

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
  on_site: boolean
}
export type ClaimStatus = 'claimed' | 'offer_sent' | 'booked' | 'expired' | 'rejected'
export type Claim = {
  id: string
  coupon_id: string
  reference: string
  check_in: string
  check_out: string
  guests: number
  discount_percent: number
  status: ClaimStatus
  created_at: string
}

/** The host's normal prices per night, in rupees. Never shown on the listing site. */
export type Prices = { weekday_price: number; weekend_price: number; cleaning_fee: number }

/** Friday and Saturday nights cost the weekend price. Same rule as claim-coupon/alert.ts. */
export function usualPrice(p: Prices, checkIn: string, checkOut: string): number {
  let total = p.cleaning_fee
  for (let night = checkIn; night < checkOut; night = addDays(night, 1)) {
    total += [5, 6].includes(new Date(`${night}T00:00:00Z`).getUTCDay()) ? p.weekend_price : p.weekday_price
  }
  return total
}

export async function loadCoupons(): Promise<{ coupons: Coupon[]; claims: Claim[]; prices: Prices | null }> {
  const [coupons, claims, prices] = await Promise.all([
    supabase.from('coupons').select('id, code, label, discount_percent, valid_from, valid_until, min_nights, max_guests, max_redemptions, blackout_dates, active, on_site')
      .order('created_at', { ascending: false }),
    supabase.from('coupon_claims').select('id, coupon_id, reference, check_in, check_out, guests, discount_percent, status, created_at')
      .order('created_at', { ascending: false }).limit(1000),
    supabase.from('stay_prices').select('weekday_price, weekend_price, cleaning_fee').maybeSingle(),
  ])
  if (coupons.error) throw coupons.error
  if (claims.error) throw claims.error
  if (prices.error) throw prices.error
  return { coupons: coupons.data, claims: claims.data, prices: prices.data }
}

const WEEK = 7 * 86_400_000
/** A claim nobody followed up for 7 days counts as expired. The host can still act on it. */
export const statusOf = (c: Claim): ClaimStatus =>
  c.status === 'claimed' && Date.now() - Date.parse(c.created_at) > WEEK ? 'expired' : c.status

export const claimLabels: Record<ClaimStatus, [pill: string, label: string]> = {
  claimed: ['p-wait', 'Claimed'],
  offer_sent: ['p-wait', 'Offer sent'],
  booked: ['p-ok', 'Booked'],
  expired: ['p-mute', 'Expired'],
  rejected: ['p-mute', 'Rejected'],
}

export function couponState(c: Coupon, booked: number): [pill: string, label: string] {
  const today = todayIST()
  if (!c.active) return ['p-mute', 'Paused']
  if (c.valid_until && today > c.valid_until) return ['p-mute', 'Ended']
  if (c.max_redemptions !== null && booked >= c.max_redemptions) return ['p-mute', 'Fully used']
  if (today < c.valid_from) return ['p-wait', 'Not started']
  return ['p-ok', 'Active']
}

export const offerLink = (code: string) => `https://www.worlicottage.com/offer?code=${code}`

export const rupees = (n: number) => `₹${n.toLocaleString('en-IN')}`
export const offerPrice = (price: number, percent: number) => Math.round((price * (100 - percent)) / 100)

/** Same wording as the Discord alert (claim-coupon/alert.ts). Airbnb shows the guest only the new price, so this tells them what they saved. */
export function offerMessage(c: Claim, price: number): string {
  const offer = offerPrice(price, c.discount_percent)
  return `Hi! Your coupon ${c.reference.split('-')[0]} is confirmed 🎉 You're getting ${c.discount_percent}% off your stay, ${dateRange(c.check_in, c.check_out)} ${c.check_out.slice(0, 4)}.

Usual price: ${rupees(price)}
Your price: ${rupees(offer)} (you save ${rupees(price - offer)})

These prices are before any Airbnb fees and taxes. Tap Book on the special offer in this chat to get this price. It's valid for 24 hours.`
}

export const QUICK_REPLY = "Thanks for reaching out! Your coupon is confirmed. I'm sending you a special offer for your dates now – it'll appear here with a Book button and is valid for 24 hours."
