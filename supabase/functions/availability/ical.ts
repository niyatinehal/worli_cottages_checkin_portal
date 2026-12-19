/** A stay that blocks the calendar: `start` is the first night, `end` the check-out day (not a night). */
export type Range = { start: string; end: string }

const isoDate = (value: string): string | null => {
  const m = value.match(/(\d{4})(\d{2})(\d{2})/)
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null
}

/**
 * Reads the blocked ranges out of an iCal feed (Airbnb's "Export calendar" link).
 * Airbnb lists reservations and host-blocked days as all-day events whose DTEND is the check-out day.
 * Only dates are kept: the feed's summaries and descriptions never leave this function.
 */
export function parseIcal(text: string): Range[] {
  // Long lines are folded onto the next line, which then starts with a space or tab.
  const lines = text.replace(/\r\n/g, '\n').replace(/\n[ \t]/g, '').split('\n')
  const ranges: Range[] = []
  let start: string | null = null
  let end: string | null = null
  let inEvent = false
  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') { inEvent = true; start = end = null; continue }
    if (line === 'END:VEVENT') {
      if (inEvent && start) {
        // An event without DTEND lasts one day.
        const last = end && end > start ? end : addDays(start, 1)
        ranges.push({ start, end: last })
      }
      inEvent = false
      continue
    }
    if (!inEvent) continue
    const [name, value = ''] = splitProperty(line)
    if (name === 'DTSTART') start = isoDate(value)
    else if (name === 'DTEND') end = isoDate(value)
  }
  return ranges
}

function splitProperty(line: string): [string, string] {
  const colon = line.indexOf(':')
  if (colon < 0) return [line, '']
  // "DTSTART;VALUE=DATE:20270114" -> ["DTSTART", "20270114"]
  return [line.slice(0, colon).split(';')[0].toUpperCase(), line.slice(colon + 1).trim()]
}

export const addDays = (iso: string, n: number) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)

/** Keeps ranges that still have a night between `from` and `to`, sorted and merged where they touch. */
export function window(ranges: Range[], from: string, to: string): Range[] {
  const kept = ranges
    .filter((r) => r.end > from && r.start < to)
    .map((r) => ({ start: r.start < from ? from : r.start, end: r.end > to ? to : r.end }))
    .sort((a, b) => a.start.localeCompare(b.start))
  const merged: Range[] = []
  for (const r of kept) {
    const last = merged.at(-1)
    if (last && r.start <= last.end) last.end = r.end > last.end ? r.end : last.end
    else merged.push({ ...r })
  }
  return merged
}

/**
 * Reads the AIRBNB_ICAL_URL secret: entries separated by commas or spaces, each `listing=link`, e.g.
 * `1830361434294852387=https://www.airbnb.co.in/calendar/ical/t/abc.ics`. Airbnb's newer export links don't
 * contain the listing number, so it's given in front. Older links (`.../ical/1830361434294852387.ics?s=...`)
 * may leave it out.
 */
export function feedsOf(secret: string): { listing: string | null; url: string }[] {
  return secret.split(/[\s,]+/).filter(Boolean).map((entry) => {
    const paired = entry.match(/^(\d+)=(https:\/\/.+)$/)
    if (paired) return { listing: paired[1], url: paired[2] }
    return { listing: entry.match(/\/ical\/(\d+)\.ics/)?.[1] ?? null, url: entry }
  })
}
