// Runs the real claim-coupon function against a stand-in for Supabase. Needs no Docker and never touches the live project.
//
//   npx deno test -A --config supabase/functions/deno.json supabase/tests/claim_coupon_test.ts
import { dateText, messageText } from '../functions/claim-coupon/claim.ts'

// These load the database client, which reads its settings straight away.
Deno.env.set('SUPABASE_URL', 'http://127.0.0.1:9')
Deno.env.set('SERVICE_ROLE_KEY', 'fake')
const { usualPrice } = await import('../functions/claim-coupon/alert.ts')

const day = (n: number) => new Date(Date.now() + 5.5 * 3600_000 + n * 86_400_000).toISOString().slice(0, 10)
const equal = (got: unknown, want: unknown) => {
  if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(`wanted ${JSON.stringify(want)}, got ${JSON.stringify(got)}`)
}

Deno.test('dates and message read naturally', () => {
  equal(dateText('2027-01-19', '2027-01-21'), '19–21 Jan 2027')
  equal(dateText('2027-01-30', '2027-02-02'), '30 Jan – 2 Feb 2027')
  equal(dateText('2026-12-30', '2027-01-02'), '30 Dec 2026 – 2 Jan 2027')
  equal(messageText('TEST30', 'TEST30-7F2K', { check_in: '2027-01-19', check_out: '2027-01-21', guests: 6 }),
    'Hi! I have coupon code TEST30 (ref TEST30-7F2K). Dates: 19–21 Jan 2027, 6 guests. Could you send me the special offer?')
})

Deno.test('usual price: weekday and weekend nights plus cleaning', () => {
  const prices = { weekday_price: 100, weekend_price: 150, cleaning_fee: 20 }
  equal(usualPrice(prices, { check_in: '2027-01-19', check_out: '2027-01-21' }), 220) // Tue, Wed
  equal(usualPrice(prices, { check_in: '2027-01-21', check_out: '2027-01-25' }), 520) // Thu, Fri, Sat, Sun
})

Deno.test('claim-coupon', async (t) => {
  const base = { label: 'Test coupon', discount_percent: 30, valid_from: day(-5), valid_until: null, min_nights: 1, max_guests: 15, max_redemptions: null, blackout_dates: [], active: true }
  // deno-lint-ignore no-explicit-any
  const coupons: any[] = [
    { ...base, id: '1', code: 'TEST30' },
    { ...base, id: '2', code: 'TESTOLD', valid_until: day(-1) },
    { ...base, id: '3', code: 'TESTLASTDAY', valid_until: day(0) },
    { ...base, id: '4', code: 'TESTSOON', valid_from: day(1) },
    { ...base, id: '5', code: 'TESTBLACK', blackout_dates: [day(20)] },
    { ...base, id: '6', code: 'TESTSMALL', max_guests: 4, min_nights: 2 },
    { ...base, id: '7', code: 'TESTLIMIT', max_redemptions: 2 },
    { ...base, id: '8', code: 'TESTPAUSED', active: false },
  ]
  // deno-lint-ignore no-explicit-any
  const claims: any[] = []
  const hits = new Map<string, number>()
  let clashes = 0
  // deno-lint-ignore no-explicit-any
  const alerts: any[] = []
  // deno-lint-ignore no-explicit-any
  let prices: any[] = []
  let discord = 204
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
  const fake = Deno.serve({ port: 0, hostname: '127.0.0.1', onListen() {} }, async (req) => {
    const { pathname, searchParams: q } = new URL(req.url)
    const eq = (k: string) => q.get(k)?.replace('eq.', '')
    if (pathname === '/rest/v1/rpc/hit_rate_limit') {
      const { p_key, p_max, p_window_seconds } = await req.json()
      if (p_window_seconds !== (p_max === 10 ? 3600 : 600)) return json({ message: 'wrong window' }, 400)
      hits.set(p_key, (hits.get(p_key) ?? 0) + 1)
      return json(hits.get(p_key)! <= p_max)
    }
    if (pathname === '/discord') {
      alerts.push(await req.json())
      return new Response(null, { status: discord })
    }
    if (pathname === '/rest/v1/stay_prices') return json(prices)
    if (pathname === '/rest/v1/coupons') return json(coupons.filter((c) => (q.has('on_site') ? c.on_site : c.code === eq('code'))))
    if (pathname === '/rest/v1/coupon_claims' && req.method === 'POST') {
      if (clashes-- > 0) return json({ code: '23505', message: 'duplicate' }, 409)
      claims.push({ status: 'claimed', ...await req.json() })
      return new Response(null, { status: 201 })
    }
    if (pathname === '/rest/v1/coupon_claims') return json(claims.filter((c) => c.coupon_id === eq('coupon_id') && c.status === eq('status')).map((_, id) => ({ id })))
    return json({ message: 'not found' }, 404)
  })
  const root = new URL('../functions/', import.meta.url).pathname
  const start = async (name: string) => {
    const probe = Deno.listen({ port: 0, hostname: '127.0.0.1' })
    const { port } = probe.addr as Deno.NetAddr
    probe.close()
    const child = new Deno.Command(Deno.execPath(), {
      args: ['run', '-A', '--config', `${root}deno.json`, `${root}${name}/index.ts`], stdout: 'null', stderr: 'null',
      env: { DENO_SERVE_ADDRESS: `tcp:127.0.0.1:${port}`, SUPABASE_URL: `http://127.0.0.1:${fake.addr.port}`, SERVICE_ROLE_KEY: 'fake', GUEST_TOKEN_SECRET: 'fake', DISCORD_WEBHOOK_URL: `http://127.0.0.1:${fake.addr.port}/discord` },
    }).spawn()
    const url = `http://127.0.0.1:${port}/`
    for (let i = 0; ; i++) {
      try { await (await fetch(url, { method: 'OPTIONS' })).body?.cancel(); return { url, child } } catch (e) {
        if (i > 100) throw e
        await new Promise((r) => setTimeout(r, 100))
      }
    }
  }
  const [main, site] = await Promise.all([start('claim-coupon'), start('site-coupon')])
  let ip = 0
  const claim = async (body: object, from = `10.0.0.${++ip}`, origin = 'https://www.worlicottage.com') => {
    const res = await fetch(main.url, {
      method: 'POST', headers: { 'x-forwarded-for': from, origin },
      body: JSON.stringify({ code: 'TEST30', check_in: day(19), check_out: day(21), guests: 6, ...body }),
    })
    return { status: res.status, allow: res.headers.get('access-control-allow-origin'), body: await res.json() }
  }
  const refused = async (body: object, error: string) => {
    const before = claims.length
    const r = await claim(body)
    equal(r.body.error, error)
    equal(r.status >= 400 && r.status < 500, true)
    equal(claims.length, before)
    return r
  }
  try {
    await t.step('valid: gives a reference, message and Airbnb link', async () => {
      const { status, body, allow } = await claim({ code: ' test30 ' }, '203.0.113.9')
      equal(status, 200)
      equal(allow, 'https://www.worlicottage.com')
      equal(/^TEST30-[2-9A-HJKMNP-Z]{4}$/.test(body.reference), true)
      equal(body, {
        reference: body.reference, discount_percent: 30, label: 'Test coupon',
        airbnb_url: `https://www.airbnb.co.in/contact_host/1830361434294852387/send_message?check_in=${day(19)}&check_out=${day(21)}&adults=6`,
        message_text: `Hi! I have coupon code TEST30 (ref ${body.reference}). Dates: ${dateText(day(19), day(21))}, 6 guests. Could you send me the special offer?`,
      })
      equal(/http|www|\.com/.test(body.message_text), false)
      const { ip_hash, ...row } = claims[0]
      equal(row, { status: 'claimed', coupon_id: '1', reference: body.reference, check_in: day(19), check_out: day(21), guests: 6, discount_percent: 30 })
      equal(/^[0-9a-f]{64}$/.test(ip_hash), true)
      equal(JSON.stringify([claims, [...hits.keys()]]).includes('203.0.113.9'), false)
    })
    await t.step('a taken reference is drawn again', async () => {
      clashes = 2
      equal((await claim({})).status, 200)
    })
    await t.step('unknown and paused codes look the same', async () => {
      const unknown = await refused({ code: 'NOPE99' }, 'invalid_code')
      const paused = await refused({ code: 'TESTPAUSED' }, 'invalid_code')
      equal(unknown, paused)
      equal(unknown.body.message, "This code isn't valid.")
    })
    await t.step('expired, last day, and not started', async () => {
      await refused({ code: 'TESTOLD' }, 'expired')
      equal((await claim({ code: 'TESTLASTDAY' })).status, 200)
      await refused({ code: 'TESTSOON' }, 'not_started')
    })
    await t.step('blackout nights, but leaving that morning is fine', async () => {
      await refused({ code: 'TESTBLACK' }, 'blackout')
      equal((await claim({ code: 'TESTBLACK', check_out: day(20) })).status, 200)
      equal((await claim({ code: 'TESTBLACK', check_in: day(21), check_out: day(22) })).status, 200)
    })
    await t.step('too many guests, too few nights', async () => {
      await refused({ code: 'TESTSMALL', guests: 5 }, 'too_many_guests')
      await refused({ code: 'TESTSMALL', guests: 4, check_out: day(20) }, 'too_short')
      equal((await claim({ code: 'TESTSMALL', guests: 4 })).status, 200)
    })
    await t.step('bad dates and bad input', async () => {
      await refused({ check_in: day(0) }, 'bad_check_in')
      await refused({ check_out: day(19) }, 'bad_check_out')
      await refused({ guests: 16 }, 'invalid_input')
      await refused({ guests: 0 }, 'invalid_input')
      await refused({ check_in: '2027-02-30' }, 'invalid_input')
      await refused({ guest_name: 'x' }, 'invalid_input')
    })
    await t.step('the limit counts bookings, not claims', async () => {
      for (let i = 0; i < 3; i++) equal((await claim({ code: 'TESTLIMIT' })).status, 200)
      const own = claims.filter((c) => c.coupon_id === '7')
      own[0].status = 'booked'
      equal((await claim({ code: 'TESTLIMIT' })).status, 200)
      own[1].status = 'booked'
      await refused({ code: 'TESTLIMIT' }, 'used_up')
    })
    await t.step('the 11th try in an hour is blocked, for that address only', async () => {
      for (let i = 0; i < 10; i++) equal((await claim({ code: `GUESS${i}` }, '198.51.100.1')).status, 404)
      const blocked = await claim({}, '198.51.100.1')
      equal([blocked.status, blocked.body.message], [429, 'Too many tries. Please wait 60 minutes and try again.'])
      equal((await claim({}, '198.51.100.2')).status, 200)
    })
    await t.step('the host is told on Discord, with the offer worked out', async () => {
      const sent = async (body: object) => {
        const { status, body: { reference } } = await claim(body)
        equal(status, 200)
        // Alerts go out after the reply, so earlier ones may still be arriving.
        const own = () => alerts.filter((a) => a.content.includes(reference))
        for (let i = 0; i < 50 && !own().length; i++) await new Promise((r) => setTimeout(r, 20))
        equal(own().length, 1)
        equal(own()[0].allowed_mentions, { parse: [] })
        return [own()[0].content as string, reference as string]
      }
      const [without] = await sent({})
      equal(without.includes('Save your prices'), true)
      prices = [{ weekday_price: 50000, weekend_price: 50000, cleaning_fee: 0 }]
      const [text, reference] = await sent({})
      for (const part of [`New coupon claim: ${reference}`, '2 nights · 6 guests · 30% off', 'Special Offer of ₹70,000', 'Usual price: ₹1,00,000\nYour price: ₹70,000 (you save ₹30,000)']) {
        if (!text.includes(part)) throw new Error(`missing ${part} in ${text}`)
      }
      equal(text.length < 2000, true) // Discord's limit
      // Refused codes send nothing, and a Discord failure doesn't reach the guest.
      await refused({ code: 'NOPE99' }, 'invalid_code')
      await new Promise((r) => setTimeout(r, 100))
      equal(alerts.some((a) => a.content.includes('NOPE99')), false)
      discord = 500
      await sent({})
    })
    await t.step('the site gets only the coupon chosen for it, and only while it can be used', async () => {
      const shown = async () => (await (await fetch(site.url, { method: 'POST', body: '{}' })).json()).coupon
      const pick = (code: string) => coupons.forEach((c) => { c.on_site = c.code === code })
      equal(await shown(), null)
      pick('TEST30')
      equal(await shown(), { code: 'TEST30', discount_percent: 30 })
      for (const code of ['TESTPAUSED', 'TESTOLD', 'TESTSOON', 'TESTLIMIT']) {
        pick(code)
        equal(await shown(), null)
      }
    })
    await t.step('other websites are not allowed to call it', async () => {
      equal((await claim({}, undefined, 'https://evil.example')).allow, null)
    })
  } finally {
    for (const { child } of [main, site]) {
      child.kill()
      await child.status
    }
    await fake.shutdown()
  }
})
