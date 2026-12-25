// Public: the listing site asks what can be booked, at what price, and which nights are taken.
// Returns date ranges only. No names, codes or guest counts.
// Sources: the Airbnb calendar exports of all listings, our own direct bookings, and dates held while someone pays.
import { z } from '../_shared/deps.ts'
import { airbnbBlocks, airbnbFeeds, HOME_LISTING } from '../_shared/feeds.ts'
import { must, serve } from '../_shared/http.ts'
import { addDays, type Range, window } from '../_shared/ical.ts'
import { paymentsReady } from '../_shared/razorpay.ts'
import { clientIp, db, rateLimit, todayIST } from '../_shared/server.ts'

type Held = Range & { option: string | null }

serve(z.object({}).strict(), async (_body, req) => {
  await rateLimit(['availability', clientIp(req)], 60)
  const today = todayIST()
  const until = addDays(today, 365)

  const [airbnb, options, bookings, holds] = await Promise.all([
    airbnbFeeds(),
    db.from('stay_options').select('id, name, is_home, listing, max_guests, weekday_price, weekend_price, cleaning_fee, active').order('sort').then(must),
    db.from('bookings').select('check_in, check_out, stay_option_id')
      .eq('source', 'direct').neq('status', 'cancelled').not('check_in', 'is', null).gt('check_out', today).then(must),
    db.from('stay_orders').select('check_in, check_out, stay_option_id')
      .in('status', ['held', 'requested']).gt('hold_until', new Date().toISOString()).then(must),
  ])
  const home = options.find((o) => o.is_home)?.id
  // A direct booking without an option holds the whole place.
  const held: Held[] = [...bookings, ...holds].map((b) => ({ start: b.check_in, end: b.check_out, option: b.stay_option_id }))
  const directFor = (id: string | undefined) =>
    held.filter((h) => id === home || h.option === null || h.option === home || h.option === id).map(({ start, end }) => ({ start, end }))
  const homeOwn = airbnb.feeds.filter((f) => f.listing === HOME_LISTING).flatMap((f) => f.ranges)

  return {
    from: today,
    to: until,
    // false means the Airbnb calendars couldn't be read, so nothing can be booked safely.
    live: airbnb.ok,
    // false: guests reserve, and the host arranges payment with them.
    payments: paymentsReady(),
    options: options.filter((o) => o.active).flatMap((o) => {
      const blocks = airbnbBlocks(airbnb.feeds, o.listing, o.is_home)
      // On sale only while its Airbnb calendar can be checked.
      return airbnb.ok && !blocks ? [] : [{
        id: o.id, name: o.name, guests: o.max_guests,
        weekday_price: o.weekday_price, weekend_price: o.weekend_price, cleaning_fee: o.cleaning_fee,
        blocked: window([...(blocks ?? []), ...directFor(o.id)], today, until),
      }]
    }),
    // The site before direct booking reads these two. Remove them once it is replaced.
    blocked: window([...airbnb.feeds.flatMap((f) => f.ranges), ...directFor(home)], today, until),
    rooms: airbnb.feeds.filter((f) => f.listing !== HOME_LISTING).map((r) => ({
      listing: r.listing,
      blocked: window([...r.ranges, ...homeOwn, ...directFor(options.find((o) => o.listing === r.listing)?.id)], today, until),
    })),
  }
})
