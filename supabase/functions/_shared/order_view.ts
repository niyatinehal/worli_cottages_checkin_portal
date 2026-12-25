import type { Order } from './orders.ts'
import { refundFor } from './pricing.ts'
import { todayIST } from './server.ts'

const SITE = Deno.env.get('SITE_URL') ?? 'https://checkin.worlicottage.com'

/** What a guest may see of their order. */
export const view = (o: Order) => ({
  status: ['held', 'requested'].includes(o.status) && Date.parse(o.hold_until) < Date.now() ? 'expired' : o.status,
  name: o.stay_options.name, check_in: o.check_in, check_out: o.check_out, adults: o.adults, children: o.children,
  stay: o.stay_amount, discount: o.discount_amount, total: o.total_amount, refund: o.refund_amount,
  code: o.bookings?.confirmation_code ?? null,
  checkin_url: o.status === 'paid' && o.bookings ? `${SITE}/?code=${o.bookings.confirmation_code}` : null,
  pay_url: o.status === 'held' ? o.payment_link_url : null,
  held_until: o.status === 'requested' ? o.hold_until : null,
  can_cancel: o.status === 'paid' && o.check_in > todayIST(),
  refund_if_cancelled: refundFor(o.total_amount, o.check_in, todayIST()),
})
