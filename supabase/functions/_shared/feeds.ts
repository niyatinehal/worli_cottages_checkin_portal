// The Airbnb calendars of the whole home and each room (secret AIRBNB_ICAL_URL).
import { HttpError } from './http.ts'
import { feedsOf, parseIcal, type Range } from './ical.ts'

const CACHE_MS = 30 * 60_000
// The whole-home listing. Every other export link is a room inside it.
export const HOME_LISTING = Deno.env.get('HOME_LISTING_ID') ?? '1830361434294852387'

export type Feed = { listing: string; ranges: Range[] }
let cache: { at: number; feeds: Feed[] } | null = null

/**
 * Airbnb's feeds, cached for 30 minutes. AIRBNB_ICAL_URL holds one `listing=link` entry per listing (the whole
 * home and each room), separated by commas, in the order the rooms should be shown (see feedsOf).
 * All or nothing: a missing feed could show a booked night as free, so any failure means `ok: false`
 * unless an earlier copy exists. `fresh` skips the copy: used just before taking money.
 */
export async function airbnbFeeds(fresh = false): Promise<{ feeds: Feed[]; ok: boolean }> {
  const urls = feedsOf(Deno.env.get('AIRBNB_ICAL_URL') ?? '')
  if (urls.length === 0) return { feeds: [], ok: false }
  if (!fresh && cache && Date.now() - cache.at < CACHE_MS) return { feeds: cache.feeds, ok: true }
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
    return cache && !fresh ? { feeds: cache.feeds, ok: true } : { feeds: [], ok: false }
  }
}

/** Airbnb's nights that stop an option being booked. Null if its calendar isn't among the feeds. */
export function airbnbBlocks(feeds: Feed[], listing: string | null, isHome: boolean): Range[] | null {
  // The whole home is taken when it, or any room in it, is booked.
  if (isHome) return feeds.some((f) => f.listing === listing) ? feeds.flatMap((f) => f.ranges) : null
  const own = feeds.find((f) => f.listing === listing)
  return own ? [...own.ranges, ...feeds.filter((f) => f.listing === HOME_LISTING).flatMap((f) => f.ranges)] : null
}

/** Looks at Airbnb right now. Refuses if its calendars can't be read, rather than guessing. */
export async function airbnbTaken(option: { listing: string | null; is_home: boolean }, stay: { check_in: string; check_out: string }): Promise<boolean> {
  const { feeds, ok } = await airbnbFeeds(true)
  const blocks = ok ? airbnbBlocks(feeds, option.listing, option.is_home) : null
  if (!blocks) throw new HttpError(503, 'calendar_down', "We can't check the calendar right now. Please try again in a few minutes.")
  return blocks.some((r) => r.start < stay.check_out && r.end > stay.check_in)
}
