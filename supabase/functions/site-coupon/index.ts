// Public: the one coupon the host has chosen to show on the listing site, or none. Never lists other codes.
import { z } from '../_shared/deps.ts'
import { serve } from '../_shared/http.ts'
import { clientIp, rateLimit, todayIST } from '../_shared/server.ts'
import { checkOpen, couponUses, findCoupon } from '../_shared/coupon.ts'

serve(z.object({}).strict(), async (_body, req) => {
  await rateLimit(['site-coupon', clientIp(req)], 60)
  const coupon = await findCoupon('on_site', true)
  try {
    checkOpen(coupon, coupon ? await couponUses(coupon) : 0, todayIST())
  } catch {
    return { coupon: null } // paused, not started, expired or fully used
  }
  return { coupon: { code: coupon.code, discount_percent: coupon.discount_percent } }
})
