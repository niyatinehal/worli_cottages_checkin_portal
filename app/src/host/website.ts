import { callFunction } from '../lib/api'
import { todayIST } from '../lib/dates'
import { supabase } from './supabase'

export type StayOption = {
  id: string; name: string; is_home: boolean; listing: string | null; max_guests: number
  weekday_price: number | null; weekend_price: number | null; cleaning_fee: number; active: boolean
}
export type OrderStatus = 'held' | 'requested' | 'expired' | 'paid' | 'refund_due' | 'refunded' | 'cancelled'
export type Order = {
  id: string; status: OrderStatus; hold_until: string; paid_by_hand: boolean; check_in: string; check_out: string; adults: number; children: number
  guest_name: string | null; phone: string | null; email: string | null
  discount_amount: number; total_amount: number; refund_amount: number | null
  stay_options: { name: string }; coupons: { code: string } | null; bookings: { confirmation_code: string } | null
}

export const rupees = (n: number) => `₹${n.toLocaleString('en-IN')}`

export async function loadWebsite(): Promise<{ options: StayOption[]; orders: Order[] }> {
  const [options, orders] = await Promise.all([
    supabase.from('stay_options').select('id, name, is_home, listing, max_guests, weekday_price, weekend_price, cleaning_fee, active').order('sort'),
    // People who left without paying aren't listed.
    supabase.from('stay_orders').select(`id, status, hold_until, paid_by_hand, check_in, check_out, adults, children, guest_name, phone, email,
      discount_amount, total_amount, refund_amount, stay_options(name), coupons(code), bookings(confirmation_code)`)
      .neq('status', 'expired').order('created_at', { ascending: false }).limit(200),
  ])
  if (options.error) throw options.error
  if (orders.error) throw orders.error
  return { options: options.data, orders: orders.data as unknown as Order[] }
}

const token = async () => (await supabase.auth.getSession()).data.session?.access_token

/** Cancels a paid booking with a full refund, or tries a refund that failed again. */
export const refundOrder = async (id: string) =>
  callFunction<{ status: OrderStatus }>('cancel-booking', { order_id: id, full_refund: true }, await token())

/** For orders paid outside the website. */
export const settleOrder = async (id: string, action: 'paid' | 'release' | 'refunded') =>
  callFunction<{ status: OrderStatus }>('manage-order', { order_id: id, action }, await token())

/** Calendar addresses to import into Airbnb, by option. They work like passwords, so they're only fetched when asked for. */
export const calendarLinks = async () =>
  (await callFunction<{ links: Record<string, string> }>('calendar-feed', {}, await token())).links

export const orderLabels: Record<OrderStatus, [pill: string, label: string]> = {
  held: ['p-wait', 'Paying now'],
  requested: ['p-wait', 'Waiting for payment'],
  expired: ['p-mute', 'Not paid'],
  paid: ['p-ok', 'Paid'],
  refund_due: ['p-bad', 'Refund due'],
  refunded: ['p-mute', 'Refunded'],
  cancelled: ['p-mute', 'Cancelled, no refund'],
}
export const canRefund = (o: Order) => o.status === 'refund_due' || (o.status === 'paid' && o.check_out >= todayIST())
