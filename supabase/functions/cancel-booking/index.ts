// A guest cancels from their booking page and gets the refund our policy gives. A signed-in host can also give a
// full refund at any time, or retry a refund that failed.
import { z } from '../_shared/deps.ts'
import { later, tellHost } from '../_shared/discord.ts'
import { HttpError, serve } from '../_shared/http.ts'
import { orderOrFail, payBack, rupees, summary } from '../_shared/orders.ts'
import { view } from '../_shared/order_view.ts'
import { refundFor } from '../_shared/pricing.ts'
import { clientIp, db, rateLimit, requireHost, todayIST } from '../_shared/server.ts'

const schema = z.object({
  order_id: z.uuid(),
  // The refund the guest was shown, so they never get less than they agreed to.
  expected_refund: z.number().int().optional(),
  full_refund: z.boolean().optional(),
}).strict()

serve(schema, async ({ order_id, expected_refund, full_refund }, req) => {
  await rateLimit(['cancel-booking', clientIp(req)], 20)
  if (full_refund) await requireHost(req)
  const order = await orderOrFail(order_id)
  if (order.status === 'refund_due') return view(await payBack(order))
  if (order.status !== 'paid') throw new HttpError(409, 'not_active', "This booking can't be cancelled.")
  const today = todayIST()
  if (!full_refund && order.check_in <= today) throw new HttpError(409, 'started', 'The stay has started. Please contact us.')
  const refund = full_refund ? order.total_amount : refundFor(order.total_amount, order.check_in, today)
  if (!full_refund && refund !== expected_refund) {
    throw new HttpError(409, 'refund_changed', 'The refund for this booking has changed. Please check it again.')
  }
  const { data: done, error } = await db.rpc('cancel_order', { p_order: order.id, p_refund: refund })
  if (error) throw new Error(error.message)
  if (done) later(tellHost(`❌ **Booking cancelled: ${order.bookings?.confirmation_code}**\n${summary(order)}\n${refund ? (order.paid_by_hand ? `⚠️ Send ${rupees(refund)} back to the guest yourself, then press "I've refunded it" on the host website` : `Refunding ${rupees(refund)}`) : 'No refund (less than 7 days before check-in)'}`))
  return view(await payBack(await orderOrFail(order.id)))
})
