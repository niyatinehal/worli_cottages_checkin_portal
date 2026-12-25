// Public: the price of a stay, with a coupon if one is given.
import { z } from '../_shared/deps.ts'
import { serve } from '../_shared/http.ts'
import { priceStay, stayFields } from '../_shared/pricing.ts'
import { clientIp, rateLimit } from '../_shared/server.ts'

serve(z.object(stayFields).strict(), async (body, req) => {
  await rateLimit(['quote', clientIp(req)], 60)
  const { coupon, stay, discount, total } = await priceStay(body, req)
  return { stay, discount, total, coupon: coupon && { code: coupon.code, discount_percent: coupon.discount_percent } }
})
