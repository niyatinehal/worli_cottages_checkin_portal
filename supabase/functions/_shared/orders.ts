import { later, tellHost } from './discord.ts'
import { HttpError, must } from './http.ts'
import { cancelLink, fetchLink, refund } from './razorpay.ts'
import { db } from './server.ts'

export type Order = {
  id: string; stay_option_id: string; paid_by_hand: boolean
  status: 'held' | 'requested' | 'expired' | 'paid' | 'refund_due' | 'refunded' | 'cancelled'
  check_in: string; check_out: string; adults: number; children: number
  stay_amount: number; discount_amount: number; total_amount: number; refund_amount: number | null; refund_id: string | null
  hold_until: string; payment_link_id: string | null; payment_link_url: string | null; payment_id: string | null
  stay_options: { name: string }; bookings: { confirmation_code: string } | null; coupons: { code: string } | null
}
const COLUMNS = `id, stay_option_id, paid_by_hand, status, check_in, check_out, adults, children, stay_amount, discount_amount, total_amount, refund_amount, refund_id,
  hold_until, payment_link_id, payment_link_url, payment_id, stay_options(name), bookings(confirmation_code), coupons(code)`

export async function findOrder(column: 'id' | 'payment_link_id', value: string): Promise<Order | null> {
  const { data, error } = await db.from('stay_orders').select(COLUMNS).eq(column, value).maybeSingle()
  if (error) throw new Error(error.message)
  return data as unknown as Order | null
}
export async function orderOrFail(id: string): Promise<Order> {
  const order = await findOrder('id', id)
  if (!order) throw new HttpError(404, 'not_found', "We couldn't find this booking.")
  return order
}

export const rupees = (n: number) => `₹${n.toLocaleString('en-IN')}`
const day = (iso: string) => new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(iso))
export const summary = (o: Order) => `${o.stay_options.name} · ${day(o.check_in)} to ${day(o.check_out)} · ${o.adults + o.children} ${o.adults + o.children === 1 ? 'guest' : 'guests'}`

/** Sends back whatever is due. If Razorpay can't do it now, the order stays "refund_due" and the next look at it tries again. */
export async function payBack(o: Order): Promise<Order> {
  if (o.status !== 'refund_due' || !o.payment_id || !o.refund_amount) return o
  try {
    const r = await refund(o.payment_id, o.refund_amount, o.id)
    if (r.status === 'failed') throw new Error('Razorpay could not make the refund')
    must(await db.from('stay_orders').update({ status: 'refunded', refund_id: r.id }).eq('id', o.id).eq('status', 'refund_due').select('id'))
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e))
    later(tellHost(`⚠️ **A refund didn't go through**\n${summary(o)}\n${rupees(o.refund_amount)} is due. Press "Try the refund again" on the host website. If it still fails, refund it in the Razorpay dashboard.`))
  }
  return orderOrFail(o.id)
}

/** Asks Razorpay whether an unfinished order has been paid, and books it if so. Safe to call at any time, any number of times. */
export async function settle(o: Order): Promise<Order> {
  if (o.status === 'refund_due') return payBack(o)
  if (!['held', 'expired'].includes(o.status) || !o.payment_link_id) return o
  const link = await fetchLink(o.payment_link_id)
  const payment = link.payments?.find((p) => p.status === 'captured')
  if (link.status !== 'paid' || !payment || link.amount_paid !== o.total_amount * 100) return o
  const { data: result, error } = await db.rpc('confirm_order', { p_order: o.id, p_payment: payment.payment_id })
  if (error) throw new Error(error.message)
  const next = await orderOrFail(o.id)
  if (result === 'confirmed') {
    later(tellHost(`✅ **New booking: ${next.bookings?.confirmation_code}**\n${summary(next)}\nPaid ${rupees(next.total_amount)}${next.coupons ? ` with ${next.coupons.code} (${rupees(next.discount_amount)} off)` : ''}`))
  } else if (result === 'refund_due') {
    later(tellHost(`↩️ **Paid too late, refunding ${rupees(next.total_amount)}**\n${summary(next)}\nSomeone else had already booked these dates.`))
  }
  return payBack(next)
}

/** Frees dates a guest was about to pay for, so they can change their mind. If they did pay, it settles instead. */
export async function release(o: Order): Promise<Order> {
  if (!['held', 'requested'].includes(o.status)) return o
  if (o.payment_link_id) {
    try { await cancelLink(o.payment_link_id) } catch { return settle(o) }
  }
  must(await db.from('stay_orders').update({ status: 'expired', hold_until: new Date().toISOString() }).eq('id', o.id).eq('status', o.status).select('id'))
  return orderOrFail(o.id)
}
