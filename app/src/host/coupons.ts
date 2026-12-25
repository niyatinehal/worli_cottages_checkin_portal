import { todayIST } from '../lib/dates'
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
export async function loadCoupons(): Promise<{ coupons: Coupon[]; uses: Record<string, number> }> {
  const [coupons, orders, claims] = await Promise.all([
    supabase.from('coupons').select('id, code, label, discount_percent, valid_from, valid_until, min_nights, max_guests, max_redemptions, blackout_dates, active, on_site')
      .order('created_at', { ascending: false }),
    supabase.from('stay_orders').select('coupon_id').eq('status', 'paid').not('coupon_id', 'is', null),
    // Bookings made on Airbnb, before guests could pay on the website.
    supabase.from('coupon_claims').select('coupon_id').eq('status', 'booked'),
  ])
  if (coupons.error) throw coupons.error
  if (orders.error) throw orders.error
  if (claims.error) throw claims.error
  const uses: Record<string, number> = {}
  for (const { coupon_id: id } of [...orders.data, ...claims.data]) uses[id] = (uses[id] ?? 0) + 1
  return { coupons: coupons.data, uses }
}

export function couponState(c: Coupon, booked: number): [pill: string, label: string] {
  const today = todayIST()
  if (!c.active) return ['p-mute', 'Paused']
  if (c.valid_until && today > c.valid_until) return ['p-mute', 'Ended']
  if (c.max_redemptions !== null && booked >= c.max_redemptions) return ['p-mute', 'Fully used']
  if (today < c.valid_from) return ['p-wait', 'Not started']
  return ['p-ok', 'Active']
}

export const offerLink = (code: string) => `https://www.worlicottage.com/offer?code=${encodeURIComponent(code)}`
