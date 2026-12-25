// Public: the page a guest returns to after paying, and keeps as their booking page. The order id is a random
// UUID that only they have. Contact details are never returned.
import { z } from '../_shared/deps.ts'
import { serve } from '../_shared/http.ts'
import { orderOrFail, settle } from '../_shared/orders.ts'
import { view } from '../_shared/order_view.ts'
import { clientIp, rateLimit } from '../_shared/server.ts'

serve(z.object({ order_id: z.uuid() }).strict(), async ({ order_id }, req) => {
  await rateLimit(['booking-status', clientIp(req)], 90)
  const order = await orderOrFail(order_id)
  // If Razorpay can't be reached, show what we know; the page asks again.
  return view(await settle(order).catch((e) => { console.error(e instanceof Error ? e.message : String(e)); return order }))
})
