import { type Coupon, checkCoupon, couponUses, findCoupon } from './coupon.ts'
import { HttpError } from './http.ts'
import { addDays } from './ical.ts'
import { clientIp, db, rateLimit, todayIST } from './server.ts'
import { z } from './deps.ts'

export type Option = {
  id: string; name: string; is_home: boolean; listing: string | null; max_guests: number
  weekday_price: number; weekend_price: number; cleaning_fee: number
}
type Dates = { check_in: string; check_out: string }

export const stayFields = {
  option_id: z.uuid(),
  check_in: z.iso.date('Choose a check-in date.'),
  check_out: z.iso.date('Choose a check-out date.'),
  adults: z.number().int().min(1, 'At least one adult has to stay.').max(15),
  children: z.number().int().min(0).max(14),
  code: z.string().trim().toUpperCase().max(40).optional(),
}
export type StayRequest = Dates & { option_id: string; adults: number; children: number; code?: string }

/** Friday and Saturday nights cost the weekend price. */
export function stayPrice(o: Pick<Option, 'weekday_price' | 'weekend_price' | 'cleaning_fee'>, { check_in, check_out }: Dates): number {
  let total = o.cleaning_fee
  for (let d = check_in; d < check_out; d = addDays(d, 1)) {
    total += [5, 6].includes(new Date(`${d}T00:00:00Z`).getUTCDay()) ? o.weekend_price : o.weekday_price
  }
  return total
}

/** Free cancellation up to 7 days before check-in, nothing after that. The site's terms say the same (app/src/site/stay.ts). */
export const REFUND_DAYS = 7
export const refundFor = (total: number, checkIn: string, today: string) => (addDays(today, REFUND_DAYS) <= checkIn ? total : 0)

/** Everything about the price is worked out here, from our own data, never from what the browser says. */
export async function priceStay(s: StayRequest, req: Request) {
  const today = todayIST()
  if (s.check_in <= today) throw new HttpError(400, 'bad_check_in', 'Choose a check-in date after today.')
  if (s.check_out <= s.check_in) throw new HttpError(400, 'bad_check_out', 'Check-out must be after check-in.')
  if (s.check_out > addDays(s.check_in, 90)) throw new HttpError(400, 'bad_check_out', 'Stays can be up to 90 nights.')
  if (s.check_out > addDays(today, 365)) throw new HttpError(400, 'bad_check_out', 'You can book up to a year ahead.')
  const { data, error } = await db.from('stay_options')
    .select('id, name, is_home, listing, max_guests, weekday_price, weekend_price, cleaning_fee').eq('id', s.option_id).eq('active', true).maybeSingle()
  if (error) throw new Error(error.message)
  if (!data) throw new HttpError(404, 'not_on_sale', "This can't be booked right now.")
  const option = data as Option
  const guests = s.adults + s.children
  if (guests > option.max_guests) {
    throw new HttpError(400, 'too_many_guests', `${option.name} sleeps up to ${option.max_guests} guests.`)
  }
  let coupon: Coupon | null = null
  if (s.code) {
    coupon = await findCoupon('code', s.code)
    if (!coupon?.active) await rateLimit(['coupon-miss', clientIp(req)], 10, 3600) // or codes could be guessed
    checkCoupon(coupon, { check_in: s.check_in, check_out: s.check_out, guests }, coupon ? await couponUses(coupon) : 0, today)
  }
  const stay = stayPrice(option, s)
  const discount = coupon ? Math.round((stay * coupon.discount_percent) / 100) : 0
  return { option, coupon, stay, discount, total: stay - discount }
}
