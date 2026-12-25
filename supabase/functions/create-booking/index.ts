// Public: holds the dates and starts the payment. The booking itself is made once Razorpay says it's paid.
// Until Razorpay's keys are set, the guest reserves instead and the host arranges payment (see manage-order).
import { z } from '../_shared/deps.ts'
import { later, tellHost } from '../_shared/discord.ts'
import { airbnbTaken } from '../_shared/feeds.ts'
import { HttpError, must, serve } from '../_shared/http.ts'
import { orderOrFail, release, rupees, summary } from '../_shared/orders.ts'
import { priceStay, stayFields } from '../_shared/pricing.ts'
import { createLink, paymentsReady } from '../_shared/razorpay.ts'
import { clientIp, db, rateLimit } from '../_shared/server.ts'

// Razorpay needs at least 15 minutes. The hold outlasts the link, so a last-minute payment still finds its dates.
const PAY_MINUTES = 17
const HOLD_MINUTES = 22
const REQUEST_MINUTES = 24 * 60

const schema = z.object({
  ...stayFields,
  name: z.string().trim().min(2, 'Enter your full name.').max(120),
  phone: z.string().regex(/^\+[1-9]\d{7,12}$/, 'Enter a valid number with its country code.'),
  email: z.email('Enter a valid email address.').max(200),
  accepted: z.literal(true, 'Please accept the terms to continue.'),
  // The total the guest saw. If prices changed meanwhile, they should see the new one before paying.
  expected_total: z.number().int(),
  // An unfinished attempt of theirs, so it doesn't block its own dates.
  replaces: z.uuid().optional(),
}).strict()

serve(schema, async (body, req) => {
  await rateLimit(['create-booking', clientIp(req)], 15, 3600)
  const online = paymentsReady()
  // Reserving costs nothing and blocks a whole day, so it's limited more tightly.
  if (!online) await rateLimit(['reserve', clientIp(req)], 5, 86_400)
  const { option, coupon, stay, discount, total } = await priceStay(body, req)
  if (total !== body.expected_total) throw new HttpError(409, 'price_changed', 'The price has just changed. Please check the new total.')

  if (body.replaces) {
    const old = await orderOrFail(body.replaces).catch(() => null)
    if (old && ['held', 'requested'].includes(old.status) && (await release(old)).status === 'paid') {
      throw new HttpError(409, 'already_paid', 'You have already paid for this booking.')
    }
  }

  const gone = new HttpError(409, 'dates_taken', 'Someone has just booked these dates. Please choose others.')
  if (await airbnbTaken(option, body)) throw gone

  const { data: id, error } = await db.rpc('hold_stay', {
    p_option: option.id, p_check_in: body.check_in, p_check_out: body.check_out, p_adults: body.adults, p_children: body.children,
    p_name: body.name.replace(/\s+/g, ' '), p_phone: body.phone, p_email: body.email, p_coupon: coupon?.id ?? null,
    p_stay_amount: stay, p_discount_amount: discount, p_minutes: online ? HOLD_MINUTES : REQUEST_MINUTES,
  })
  if (error?.code === 'WC001') throw new HttpError(400, 'used_up', 'This code has been fully used.')
  if (error) throw new Error(error.message)
  if (!id) throw gone

  if (!online) {
    must(await db.from('stay_orders').update({ status: 'requested' }).eq('id', id).select('id'))
    later(tellHost(`🛎️ **New reservation, waiting for payment**\n${summary(await orderOrFail(id))}\n${rupees(total)} to collect${coupon ? `, with ${coupon.code} (${rupees(discount)} off)` : ''}\nThe dates are held for 24 hours. Contact details and "Mark as paid": https://host.worlicottage.com (Website tab)`))
    return { order_id: id, pay_url: null }
  }

  // Back to the site the guest came from: serve() only answers sites on its list, and Razorpay needs a full address.
  const origin = req.headers.get('origin')
  const base = origin === 'http://localhost:5173' ? origin : 'https://www.worlicottage.com'
  try {
    const link = await createLink({
      orderId: id, rupees: total, description: `Worli Cottage: ${summary(await orderOrFail(id))}`,
      name: body.name, phone: body.phone, email: body.email, returnUrl: `${base}/booking?id=${id}`,
      expires: new Date(Date.now() + PAY_MINUTES * 60_000),
    })
    must(await db.from('stay_orders').update({ payment_link_id: link.id, payment_link_url: link.short_url }).eq('id', id).select('id'))
    return { order_id: id, pay_url: link.short_url }
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e))
    must(await db.from('stay_orders').update({ status: 'expired', hold_until: new Date().toISOString() }).eq('id', id).select('id'))
    throw new HttpError(502, 'payment_down', "We couldn't start the payment. You haven't been charged. Please try again.")
  }
})
