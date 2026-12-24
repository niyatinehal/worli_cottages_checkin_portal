import { must } from '../_shared/http.ts'
import { db } from '../_shared/server.ts'
import type { Coupon } from './claim.ts'

export async function findCoupon(column: 'code' | 'on_site', value: string | boolean): Promise<Coupon | null> {
  const { data, error } = await db.from('coupons')
    .select('id, code, label, discount_percent, valid_from, valid_until, min_nights, max_guests, max_redemptions, blackout_dates, active')
    .eq(column, value).maybeSingle()
  if (error) throw new Error(error.message)
  return data as Coupon | null
}

/** How many claims ended in a booking. Only counted when the coupon has a limit. */
export async function bookedCount(coupon: Coupon): Promise<number> {
  if (!coupon.max_redemptions) return 0
  return must(await db.from('coupon_claims').select('id').eq('coupon_id', coupon.id).eq('status', 'booked')
    .limit(coupon.max_redemptions)).length
}
