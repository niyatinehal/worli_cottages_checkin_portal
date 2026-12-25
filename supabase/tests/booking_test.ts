// Prices, payment, confirmation, cancellation and refunds, through the real functions (see fake_backend.ts).
//
//   npx deno test -A --config supabase/functions/deno.json supabase/tests/booking_test.ts
import { airbnb, connectRazorpay, discord, event, HOME, pay, razorpay, run, type Row, sql } from './fake_backend.ts'

const day = (n: number) => new Date(Date.now() + 5.5 * 3600_000 + n * 86_400_000).toISOString().slice(0, 10)
/** The first Monday at least n days ahead, so prices are predictable. */
const monday = (n: number) => { while (new Date(day(n)).getUTCDay() !== 1) n++; return n }
const equal = (got: unknown, want: unknown, what = '') => {
  if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(`${what} wanted ${JSON.stringify(want)}, got ${JSON.stringify(got)}`)
}
let visitor = 0
async function call(name: string, body: Row, headers: Record<string, string> = {}): Promise<[number, Row]> {
  const res = await run(name, new Request(`http://x/${name}`, {
    // Each call comes from another address, so the rate limits don't get in the way.
    method: 'POST', headers: { origin: 'https://www.worlicottage.com', 'x-forwarded-for': `10.0.${visitor >> 8}.${visitor++ & 255}`, ...headers }, body: JSON.stringify(body),
  }))
  return [res.status, await res.json()]
}
const refused = async (name: string, body: Row, status: number, code: string) => {
  const [s, b] = await call(name, body)
  equal([s, b.error], [status, code], name)
}
const settled = () => new Promise((r) => setTimeout(r, 20)) // Discord messages go out after the reply

const [home, room] = await sql("select id from public.stay_options where is_home or name = 'Room 1' order by sort").then((r) => r.map((x) => x.id))
const stay = (from: number, nights: number, more: Row = {}) => ({ option_id: home, check_in: day(from), check_out: day(from + nights), adults: 2, children: 1, ...more })
const guest = { name: 'Test  Guest', phone: '+910000000001', email: 'guest@example.com', accepted: true }
async function book(body: Row, total: number) {
  const [status, b] = await call('create-booking', { ...body, ...guest, expected_total: total })
  equal(status, 200, JSON.stringify(b))
  return { id: b.order_id as string, link: (b.pay_url as string).split('/').pop()! }
}
const status = async (id: string) => (await call('booking-status', { order_id: id }))[1]
const M = monday(30)

Deno.test('prices', async () => {
  equal((await call('quote', stay(M, 2)))[1], { stay: 2200, discount: 0, total: 2200, coupon: null })
  equal((await call('quote', stay(M + 3, 3, { code: 'test30' })))[1], { stay: 4200, discount: 1260, total: 2940, coupon: { code: 'TEST30', discount_percent: 30 } }) // Thu, Fri, Sat
  equal((await call('quote', stay(M, 1, { option_id: room, children: 0 })))[1].total, 300)
  equal((await call('quote', stay(M, 2, { code: 'test@20' })))[1].total, 1760)
  await refused('quote', stay(M, 2, { code: 'NOPE' }), 404, 'invalid_code')
  await refused('quote', stay(M, 1, { option_id: room }), 400, 'too_many_guests')
  await refused('quote', stay(0, 2), 400, 'bad_check_in')
  await refused('quote', stay(364, 2), 400, 'bad_check_out')
  await refused('quote', stay(M, 2, { option_id: crypto.randomUUID() }), 404, 'not_on_sale')
})

Deno.test('book, pay, and get one booking', async () => {
  const body = stay(M, 2, { code: 'TEST30' })
  await refused('create-booking', { ...body, ...guest, expected_total: 1 }, 409, 'price_changed')
  await refused('create-booking', { ...body, ...guest, accepted: false, expected_total: 1540 }, 400, 'invalid_input')
  const { id, link } = await book(body, 1540)
  equal(razorpay.links.get(link)!.amount, 154000, 'paise')
  equal(razorpay.links.get(link)!.callback_url, `https://www.worlicottage.com/booking?id=${id}`)

  // Held for this guest: not for others, and shown as taken.
  await refused('create-booking', { ...stay(M + 1, 1), ...guest, expected_total: 1200 }, 409, 'dates_taken')
  await refused('create-booking', { ...stay(M, 1, { option_id: room, children: 0 }), ...guest, expected_total: 300 }, 409, 'dates_taken')
  const [, a] = await call('availability', {})
  equal(a.options.map((o: Row) => [o.name, o.blocked]), [['Whole home', [{ start: day(M), end: day(M + 2) }]], ['Room 1', [{ start: day(M), end: day(M + 2) }]]])

  equal((await status(id)).status, 'held')
  equal(await sql(`select 1 from public.bookings where check_in = '${day(M)}'`), [], 'booked before paying')
  pay(link)
  const paid = await status(id)
  equal([paid.status, paid.total, paid.refund_if_cancelled, paid.can_cancel], ['paid', 1540, 1540, true])
  equal(/^WC\w{8}$/.test(paid.code) && paid.checkin_url.endsWith(`/?code=${paid.code}`), true, 'code')
  equal('email' in paid || JSON.stringify(paid).includes('Guest'), false, 'contact details returned')
  await Promise.all([status(id), status(id)])
  equal(await sql(`select lead_name, adults, children, contact_phone, source from public.bookings where check_in = '${day(M)}'`),
    [{ lead_name: 'Test Guest', adults: 2, children: 1, contact_phone: '+910000000001', source: 'direct' }])
  await settled()
  equal(discord.length, 1, 'alerts')
  equal(discord[0].includes(paid.code) && discord[0].includes('₹1,540 with TEST30 (₹660 off)') && !discord[0].includes('Guest'), true, discord[0])
})

Deno.test('Razorpay reports the payment when the guest closes the page', async () => {
  const { id, link } = await book(stay(M + 7, 1), 1200)
  pay(link)
  const body = JSON.stringify({ event: 'payment_link.paid', payload: { payment_link: { entity: { id: link } } } })
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode('fake-webhook'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const good = [...new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body)))].map((b) => b.toString(16).padStart(2, '0')).join('')
  const send = async (signature: string) => (await run('razorpay-webhook', new Request('http://x', { method: 'POST', body, headers: { 'x-razorpay-signature': signature } }))).status
  equal(await send('0'.repeat(64)), 401)
  equal(await send(''), 401)
  equal(await sql(`select status from public.stay_orders where id = '${id}'`), [{ status: 'held' }])
  equal([await send(good), await send(good)], [200, 200])
  equal(await sql(`select status from public.stay_orders where id = '${id}'`), [{ status: 'paid' }])
  equal((await sql(`select id from public.bookings where check_in = '${day(M + 7)}'`)).length, 1)
})

Deno.test('Airbnb dates are checked just before payment', async () => {
  airbnb.calendars['111111'] = event(day(M + 14), day(M + 16))
  await refused('create-booking', { ...stay(M + 15, 1), ...guest, expected_total: 1200 }, 409, 'dates_taken') // a booked room closes the home
  airbnb.calendars = {}
  airbnb.calendars[HOME] = event(day(M + 14), day(M + 16))
  await refused('create-booking', { ...stay(M + 15, 1, { option_id: room, children: 0 }), ...guest, expected_total: 300 }, 409, 'dates_taken')
  airbnb.down = true
  await refused('create-booking', { ...stay(M + 21, 1), ...guest, expected_total: 1200 }, 503, 'calendar_down')
  airbnb.down = false
  airbnb.calendars = {}
})

Deno.test('going back to change something frees the first attempt', async () => {
  const first = await book(stay(M + 21, 2), 2200)
  const second = await book(stay(M + 21, 3, { replaces: first.id }), 3200)
  equal((await status(first.id)).status, 'expired')
  equal(razorpay.links.get(first.link)!.status, 'cancelled')
  // If the first one was in fact paid, it stands.
  pay(second.link)
  await refused('create-booking', { ...stay(M + 21, 2, { replaces: second.id }), ...guest, expected_total: 2200 }, 409, 'already_paid')
  equal((await status(second.id)).status, 'paid')
})

Deno.test('paying after the dates have gone is refunded, once', async () => {
  const late = await book(stay(M + 28, 1), 1200)
  await sql(`update public.stay_orders set hold_until = now() - interval '1 minute' where id = '${late.id}'; select 1`)
  const other = await book(stay(M + 28, 1), 1200)
  pay(other.link)
  equal((await status(other.id)).status, 'paid')
  pay(late.link)
  equal([(await status(late.id)).status, (await status(late.id)).status], ['refunded', 'refunded'])
  equal([...razorpay.refunds.values()], [{ payment: `pay_${late.link.slice(6)}`, amount: 120000 }])
  equal(razorpay.refundCalls, 1)
})

Deno.test('cancelling follows the 7-day rule', async () => {
  const early = await book(stay(M + 35, 1), 1200)
  await refused('cancel-booking', { order_id: early.id, expected_refund: 1200 }, 409, 'not_active')
  pay(early.link)
  await status(early.id)
  await refused('cancel-booking', { order_id: early.id, expected_refund: 0 }, 409, 'refund_changed')
  await refused('cancel-booking', { order_id: early.id, full_refund: true }, 401, 'not_signed_in')
  const before = razorpay.refundCalls
  equal((await call('cancel-booking', { order_id: early.id, expected_refund: 1200 }))[1].status, 'refunded')
  await refused('cancel-booking', { order_id: early.id, expected_refund: 1200 }, 409, 'not_active')
  equal(razorpay.refundCalls - before, 1)
  equal(await sql(`select status from public.bookings where check_in = '${day(M + 35)}'`), [{ status: 'cancelled' }])
  await book(stay(M + 35, 1), 1200) // free again

  for (const [ahead, refund] of [[7, true], [6, false]] as const) {
    const [, q] = await call('quote', stay(ahead, 1))
    const { id, link } = await book(stay(ahead, 1), q.total)
    pay(link)
    const back = refund ? q.total : 0
    equal((await status(id)).refund_if_cancelled, back, `${ahead} days ahead`)
    equal((await call('cancel-booking', { order_id: id, expected_refund: back }))[1].status, refund ? 'refunded' : 'cancelled')
  }
})

Deno.test('a refund that fails is kept and tried again', async () => {
  const { id, link } = await book(stay(M + 42, 1), 1200)
  pay(link)
  await status(id)
  razorpay.down = true
  equal((await call('cancel-booking', { order_id: id, expected_refund: 1200 }))[1].status, 'refund_due')
  await settled()
  equal(discord.at(-1)!.includes("A refund didn't go through"), true)
  razorpay.down = false
  equal((await status(id)).status, 'refunded')
})

Deno.test('no dates are held when payment cannot start', async () => {
  razorpay.down = true
  await refused('create-booking', { ...stay(M + 49, 1), ...guest, expected_total: 1200 }, 502, 'payment_down')
  razorpay.down = false
  await book(stay(M + 49, 1), 1200)
})

Deno.test('the calendar for Airbnb has dates only, and needs its key', async () => {
  const get = async (key: string) => await run('calendar-feed', new Request(`http://x/calendar-feed?option=${room}&key=${key}`))
  equal((await get('wrong')).status, 404)
  await refused('calendar-feed', {}, 401, 'not_signed_in')
  const { hash } = await import('../functions/_shared/server.ts')
  const text = await (await get(await hash(`calendar|${room}`))).text()
  equal(text.includes(`DTSTART;VALUE=DATE:${day(M).replaceAll('-', '')}\r\nDTEND;VALUE=DATE:${day(M + 2).replaceAll('-', '')}\r\nSUMMARY:Booked`), true, text)
  equal(text.includes(day(M + 35).replaceAll('-', '')) || text.includes('Guest'), false, 'cancelled stay or name in the calendar')
})

Deno.test('before Razorpay is connected, guests reserve and the host marks it paid', async () => {
  connectRazorpay(false)
  const host = { authorization: 'Bearer host-session' }
  const manage = (id: string, action: string, headers = host) => call('manage-order', { order_id: id, action }, headers)
  const reserve = async (from: number, total: number, more: Row = {}) => {
    const [s, b] = await call('create-booking', { ...stay(from, 1), ...guest, expected_total: total, ...more })
    equal([s, b.pay_url], [200, null], JSON.stringify(b))
    return b.order_id as string
  }
  equal((await call('availability', {}))[1].payments, false)
  const id = await reserve(M + 56, 840, { code: 'TEST30' })
  await settled()
  equal(discord.at(-1)!.includes('₹840 to collect, with TEST30 (₹360 off)') && !/Guest|example|0000001/.test(discord.at(-1)!), true, discord.at(-1))
  const waiting = await status(id)
  equal([waiting.status, waiting.code, waiting.checkin_url, waiting.can_cancel], ['requested', null, null, false])
  equal(Math.round((Date.parse(waiting.held_until) - Date.now()) / 3600_000), 24)
  await refused('create-booking', { ...stay(M + 56, 1), ...guest, expected_total: 1200 }, 409, 'dates_taken')
  equal(await sql(`select 1 from public.bookings where check_in = '${day(M + 56)}'`), [], 'booked before paying')

  // Only a host can settle it, and not over an Airbnb booking made meanwhile.
  equal((await manage(id, 'paid', { authorization: 'Bearer nope' }))[0], 401)
  airbnb.calendars[HOME] = event(day(M + 56), day(M + 57))
  equal((await manage(id, 'paid'))[1].error, 'dates_taken')
  airbnb.calendars = {}
  equal((await manage(id, 'paid'))[1], { status: 'paid' })
  equal((await manage(id, 'paid'))[1].error, 'not_waiting')
  equal((await sql(`select id from public.bookings where check_in = '${day(M + 56)}'`)).length, 1)
  equal(/^WC/.test((await status(id)).code), true)

  // Cancelled: Razorpay isn't asked for money it never had.
  const before = razorpay.refundCalls
  equal((await manage(id, 'refunded'))[1].error, 'no_refund')
  equal((await call('cancel-booking', { order_id: id, expected_refund: 840 }))[1].status, 'refund_due')
  equal((await status(id)).status, 'refund_due')
  equal(razorpay.refundCalls, before)
  equal((await manage(id, 'refunded'))[1], { status: 'refunded' })

  // Released, replaced and run-out reservations free the dates.
  const second = await reserve(M + 56, 1200)
  equal((await manage(second, 'release'))[1], { status: 'expired' })
  const third = await reserve(M + 56, 1200)
  const fourth = await reserve(M + 56, 1200, { replaces: third })
  await sql(`update public.stay_orders set hold_until = now() - interval '1 minute' where id = '${fourth}'; select 1`)
  equal((await status(fourth)).status, 'expired')
  const fifth = await reserve(M + 56, 1200)
  equal((await manage(fourth, 'paid'))[1].error, 'dates_taken')

  // Connecting Razorpay later leaves reservations as they are.
  connectRazorpay(true)
  equal((await status(fifth)).status, 'requested')
  equal((await manage(fifth, 'paid'))[1], { status: 'paid' })
})
