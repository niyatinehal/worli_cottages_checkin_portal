// A calendar of direct bookings for each Airbnb listing to import, so the same dates close there too.
// GET with a key: the calendar, dates only. POST by a host: the addresses to paste into Airbnb.
import { z } from '../_shared/deps.ts'
import { answer, must } from '../_shared/http.ts'
import { addDays } from '../_shared/ical.ts'
import { db, hash, requireHost, sameSecret, todayIST } from '../_shared/server.ts'

const keyFor = (option: string) => hash(`calendar|${option}`)
const compact = (iso: string) => iso.replaceAll('-', '')

async function calendar(url: URL): Promise<Response> {
  const id = url.searchParams.get('option') ?? ''
  if (!z.uuid().safeParse(id).success || !(await sameSecret(url.searchParams.get('key') ?? '', await keyFor(id)))) {
    return new Response(null, { status: 404 })
  }
  const options = must(await db.from('stay_options').select('id, is_home'))
  const home = options.find((o) => o.is_home)?.id
  const bookings = must(await db.from('bookings').select('id, check_in, check_out, stay_option_id')
    .eq('source', 'direct').neq('status', 'cancelled').not('check_in', 'is', null).gt('check_out', addDays(todayIST(), -1)))
  const mine = bookings.filter((b) => id === home || !b.stay_option_id || b.stay_option_id === home || b.stay_option_id === id)
  const stamp = `${new Date().toISOString().slice(0, 19).replace(/[-:]/g, '')}Z`
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Worli Cottage//Direct bookings//EN',
    ...mine.flatMap((b) => ['BEGIN:VEVENT', `UID:${b.id}@worlicottage.com`, `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${compact(b.check_in!)}`, `DTEND;VALUE=DATE:${compact(b.check_out!)}`, 'SUMMARY:Booked', 'END:VEVENT']),
    'END:VCALENDAR', '']
  return new Response(lines.join('\r\n'), { headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Cache-Control': 'no-store' } })
}

const links = async (_body: unknown, req: Request) => {
  await requireHost(req)
  const options = must(await db.from('stay_options').select('id').order('sort'))
  return {
    links: Object.fromEntries(await Promise.all(options.map(async (o) =>
      [o.id, `${Deno.env.get('SUPABASE_URL')}/functions/v1/calendar-feed?option=${o.id}&key=${await keyFor(o.id)}`]))),
  }
}

Deno.serve((req) => {
  if (req.method !== 'GET') return answer(z.object({}).strict(), links)(req)
  return calendar(new URL(req.url)).catch((e) => {
    // An error, not an empty calendar: Airbnb would open the dates again.
    console.error(e instanceof Error ? e.message : String(e))
    return new Response(null, { status: 500 })
  })
})
