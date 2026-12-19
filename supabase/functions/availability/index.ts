// Public: the showcase site (worlicottage.com) asks which nights are taken.
// Returns date ranges only. No names, codes or guest counts.
// Sources: the Airbnb calendar exports of all listings (secret AIRBNB_ICAL_URL) and direct bookings in our own table.
import { z } from '../_shared/deps.ts'
import { serve } from '../_shared/http.ts'
import { clientIp, db, rateLimit } from '../_shared/server.ts'
import { addDays, feedsOf, parseIcal, type Range, window } from './ical.ts'

const CACHE_MS = 30 * 60_000
// The whole-home listing. Every other export link is a room inside it.
const HOME_LISTING = Deno.env.get('HOME_LISTING_ID') ?? '1830361434294852387'

type Feed = { listing: string; ranges: Range[] }
let cache: { at: number; feeds: Feed[] } | null = null

/**
 * Airbnb's feeds, cached for 30 minutes. AIRBNB_ICAL_URL holds one `listing=link` entry per listing (the whole
 * home and each room), separated by commas, in the order the rooms should be shown (see feedsOf).
 * All or nothing: a missing feed could show a booked night as free, so any failure means `ok: false`
 * unless an earlier copy exists.
 */
async function airbnbFeeds(): Promise<{ feeds: Feed[]; ok: boolean }> {
  const urls = feedsOf(Deno.env.get('AIRBNB_ICAL_URL') ?? '')
  if (urls.length === 0) return { feeds: [], ok: false }
  if (cache && Date.now() - cache.at < CACHE_MS) return { feeds: cache.feeds, ok: true }
  try {
    const feeds = await Promise.all(urls.map(async ({ listing, url }, i) => {
      const res = await fetch(url, { signal: AbortSignal.timeout(8000) })
      if (!res.ok) throw new Error(`Airbnb calendar ${i + 1} answered ${res.status}`)
      return { listing: listing ?? `unknown-${i + 1}`, ranges: parseIcal(await res.text()) }
    }))
    cache = { at: Date.now(), feeds }
    return { feeds, ok: true }
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e))
    return cache ? { feeds: cache.feeds, ok: true } : { feeds: [], ok: false }
  }
}

serve(z.object({}).strict(), async (_body, req) => {
  await rateLimit(['availability', clientIp(req)], 60)
  const today = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10)
  const until = addDays(today, 365)

  const airbnb = await airbnbFeeds()
  const { data, error } = await db.from('bookings').select('check_in, check_out')
    .eq('source', 'direct').not('check_in', 'is', null).gt('check_out', today)
  if (error) throw new Error(error.message)
  // Direct bookings don't say which room, so they hold the whole place.
  const direct = (data ?? []).map((b) => ({ start: b.check_in as string, end: b.check_out as string }))

  const homeOwn = airbnb.feeds.filter((f) => f.listing === HOME_LISTING).flatMap((f) => f.ranges)
  const rooms = airbnb.feeds.filter((f) => f.listing !== HOME_LISTING)

  return {
    from: today,
    to: until,
    // false means the Airbnb calendars couldn't be read, so the site should not claim dates are free.
    live: airbnb.ok,
    home: HOME_LISTING,
    // The whole home is taken when it, or any room in it, is booked.
    blocked: window([...airbnb.feeds.flatMap((f) => f.ranges), ...direct], today, until),
    // A room is taken when it, or the whole home, is booked.
    rooms: rooms.map((r) => ({ listing: r.listing, blocked: window([...r.ranges, ...homeOwn, ...direct], today, until) })),
  }
})
