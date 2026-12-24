// Public: a guest on the listing site trades a coupon code for a reference to quote to the host on Airbnb.
import { z } from '../_shared/deps.ts'
import { must, serve } from '../_shared/http.ts'
import { clientIp, db, hash, rateLimit, todayIST } from '../_shared/server.ts'
import { airbnbUrl, checkCoupon, checkDates, type Coupon, messageText, newReference } from './claim.ts'

const HOME_LISTING = Deno.env.get('HOME_LISTING_ID') ?? '1830361434294852387'

const schema = z.object({
  code: z.string().trim().toUpperCase().min(1, 'Enter your code.').max(40),
  check_in: z.iso.date('Choose a check-in date.'),
  check_out: z.iso.date('Choose a check-out date.'),
  guests: z.number().int().min(1, 'Choose the number of guests.').max(15, 'The cottage sleeps up to 15 guests.'),
}).strict()

serve(schema, async ({ code, ...stay }, req) => {
  const ip = clientIp(req)
  // Every attempt counts, or codes could be guessed.
  await rateLimit(['claim-coupon', ip], 10, 3600)
  const today = todayIST()
  checkDates(stay, today)

  const { data, error } = await db.from('coupons')
    .select('id, code, label, discount_percent, valid_from, valid_until, min_nights, max_guests, max_redemptions, blackout_dates, active')
    .eq('code', code).maybeSingle()
  if (error) throw new Error(error.message)
  const coupon = data as Coupon | null
  let booked = 0
  if (coupon?.max_redemptions) {
    booked = must(await db.from('coupon_claims').select('id').eq('coupon_id', coupon.id).eq('status', 'booked')
      .limit(coupon.max_redemptions)).length
  }
  checkCoupon(coupon, stay, booked, today)

  const ipHash = ip && await hash(`coupon-ip|${ip}`)
  for (let attempt = 1; ; attempt++) {
    const reference = newReference(coupon.code)
    const { error } = await db.from('coupon_claims')
      .insert({ coupon_id: coupon.id, reference, ...stay, discount_percent: coupon.discount_percent, ip_hash: ipHash })
    // 23505: that reference is taken, so draw another.
    if (error?.code === '23505' && attempt < 5) continue
    if (error) throw new Error(error.message)
    return {
      reference,
      discount_percent: coupon.discount_percent,
      label: coupon.label,
      airbnb_url: airbnbUrl(HOME_LISTING, stay),
      message_text: messageText(coupon.code, reference, stay),
    }
  }
})
