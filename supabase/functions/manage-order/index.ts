// A signed-in host settles an order paid outside the website: paid, released, or refunded by hand.
import { z } from '../_shared/deps.ts'
import { later, tellHost } from '../_shared/discord.ts'
import { airbnbTaken } from '../_shared/feeds.ts'
import { HttpError, must, serve } from '../_shared/http.ts'
import { type Order, orderOrFail, release, summary } from '../_shared/orders.ts'
import { db, requireHost } from '../_shared/server.ts'

const schema = z.object({ order_id: z.uuid(), action: z.enum(['paid', 'release', 'refunded']) }).strict()

serve(schema, async ({ order_id, action }, req) => {
  await requireHost(req)
  const order = await orderOrFail(order_id)
  if (action === 'paid') await markPaid(order)
  else if (action === 'release') {
    if (order.status !== 'requested') throw new HttpError(409, 'not_waiting', "This booking isn't waiting for payment.")
    await release(order)
  } else {
    const done = must(await db.from('stay_orders').update({ status: 'refunded' })
      .eq('id', order.id).eq('status', 'refund_due').eq('paid_by_hand', true).select('id'))
    if (!done.length) throw new HttpError(409, 'no_refund', "There's no refund to record for this booking.")
  }
  return { status: (await orderOrFail(order.id)).status }
})

async function markPaid(order: Order) {
  if (order.status !== 'requested') throw new HttpError(409, 'not_waiting', "This booking isn't waiting for payment.")
  const option = must(await db.from('stay_options').select('listing, is_home').eq('id', order.stay_option_id).single())
  const taken = new HttpError(409, 'dates_taken', "These dates have been booked elsewhere, so the booking wasn't confirmed. Return the guest's money.")
  if (await airbnbTaken(option, order)) throw taken
  const { data, error } = await db.rpc('mark_order_paid', { p_order: order.id })
  if (error) throw new Error(error.message)
  if (data === 'taken') throw taken
  if (data === 'confirmed') {
    const next = await orderOrFail(order.id)
    later(tellHost(`✅ **Booking confirmed: ${next.bookings?.confirmation_code}**\n${summary(next)}\nMarked as paid by a host.`))
  }
}
