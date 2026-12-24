// Coupons on the listing site and the host dashboard. The backend is simulated, so this file needs no Docker:
//   npx playwright test coupons
// The real rules are tested in supabase/tests/claim_coupon_test.ts and access_test.sql.
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { SUPABASE_URL } from './backend'
import { inspect } from './inspect'

const day = (n: number) => new Date(Date.now() + 5.5 * 3600_000 + n * 86_400_000).toISOString().slice(0, 10)
const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }

// ---- listing site ----------------------------------------------------------

const MESSAGE = 'Hi! I have coupon code TEST30 (ref TEST30-7F2K). Dates: 19–21 Jan 2027, 6 guests. Could you send me the special offer?'
const AIRBNB = 'https://www.airbnb.co.in/contact_host/1830361434294852387/send_message?check_in=2027-01-19&check_out=2027-01-21&adults=6'

async function site(context: BrowserContext, coupon: object | null = null) {
  const claims: unknown[] = []
  const reply = { status: 200, body: { reference: 'TEST30-7F2K', discount_percent: 30, label: 'Test coupon', airbnb_url: AIRBNB, message_text: MESSAGE } as object }
  await context.route(`${SUPABASE_URL}/functions/v1/*`, (route) => {
    const req = route.request()
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    if (req.url().endsWith('/availability')) {
      return route.fulfill({ headers, json: { from: day(0), to: day(365), live: true, blocked: [{ start: day(3), end: day(5) }], rooms: [] } })
    }
    if (req.url().endsWith('/site-coupon')) return route.fulfill({ headers, json: { coupon } })
    claims.push(req.postDataJSON())
    return route.fulfill({ status: reply.status, headers, json: reply.body })
  })
  return { claims, reply }
}
const apply = (page: Page) => page.getByRole('button', { name: /^(Apply code|Get my discount)$/ })
const reveal = (page: Page) => page.getByRole('button', { name: 'Or tap to reveal your code' })

test('a guest uses a coupon link', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const { claims } = await site(context)
  await page.goto('/offer?code=test30')
  await expect(page.getByRole('heading', { name: "You've got a coupon" })).toBeVisible()
  await expect(apply(page)).toHaveCount(0)
  await inspect(page, 'offer-scratch')

  // A small scratch isn't enough; rubbing across the card is.
  const box = (await page.locator('.s-scratch canvas').boundingBox())!
  const rub = async (...rows: number[]) => {
    await page.mouse.move(box.x + 5, box.y + box.height * rows[0])
    await page.mouse.down()
    for (const row of rows) {
      await page.mouse.move(box.x + 5, box.y + box.height * row)
      await page.mouse.move(box.x + box.width - 5, box.y + box.height * row, { steps: 4 })
    }
    await page.mouse.up()
  }
  await rub(0.5)
  await expect(apply(page)).toHaveCount(0)
  await page.screenshot({ path: 'test-results/screens/offer-scratching.png' })
  await rub(0.2, 0.5, 0.8)
  await expect(page.getByRole('heading', { name: 'Your code is TEST30.' })).toBeFocused()
  await expect(page.getByLabel('Coupon code')).toHaveCount(0) // already known, so not asked
  await inspect(page, 'offer-form')
  await apply(page).click()
  await expect(page.getByText('Choose a check-in date.')).toBeVisible()
  await expect(page.getByLabel('Check-in')).toBeFocused()

  // Nights that are already taken are caught before a claim is made.
  await page.getByLabel('Check-in').fill(day(4))
  await page.getByLabel('Check-out').fill(day(6))
  await apply(page).click()
  await expect(page.getByText('The cottage is already booked on those dates.')).toBeVisible()
  expect(claims).toEqual([])

  await page.getByLabel('Check-in').fill(day(19))
  await page.getByLabel('Check-out').fill(day(21))
  await page.getByLabel('Number of guests').selectOption('6')
  await apply(page).click()
  await expect(page.getByRole('heading', { name: '🎉 Code applied! You get 30% off.' })).toBeFocused()
  expect(claims).toEqual([{ code: 'TEST30', check_in: day(19), check_out: day(21), guests: 6 }])
  await expect(page.getByText('Message the host on Airbnb with this code to book at this price.')).toBeVisible()
  await expect(page.getByText('TEST30-7F2K', { exact: true })).toBeVisible()
  await expect(page.getByText("Don't tap Reserve first, or you'll pay the full price.", { exact: false })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Message host on Airbnb' })).toHaveAttribute('href', AIRBNB)
  await page.getByRole('button', { name: 'Copy message' }).click()
  await expect(page.getByText('Copied. Now paste it into the message on Airbnb.')).toBeVisible()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(MESSAGE)
  await inspect(page, 'offer-claimed')
})

test('the scratch card also opens with the keyboard', async ({ page, context }) => {
  await site(context)
  await page.goto('/offer?code=TEST30')
  await reveal(page).press('Enter')
  await expect(apply(page)).toBeVisible()

  // A link without a usable code goes straight to the form.
  await page.goto('/offer?code=%3Cb%3E')
  await expect(page.getByLabel('Coupon code')).toHaveValue('')
  await expect(page.locator('.s-scratch')).toHaveCount(0)
})

test('refusals are shown next to the right field', async ({ page, context }) => {
  const { reply } = await site(context)
  await page.goto('/offer')
  await page.getByLabel('Coupon code').fill('test30')
  await page.getByLabel('Check-in').fill(day(19))
  await page.getByLabel('Check-out').fill(day(21))
  for (const [status, error, message, label] of [
    [404, 'invalid_code', "This code isn't valid.", 'Coupon code'],
    [400, 'expired', 'This code has expired.', 'Coupon code'],
    [400, 'blackout', "This code can't be used on those dates. Try different dates.", 'Check-in'],
    [400, 'too_many_guests', 'This code is for up to 4 guests.', 'Number of guests'],
  ] as const) {
    reply.status = status
    reply.body = { error, message }
    await apply(page).click()
    await expect(page.getByLabel(label)).toHaveAccessibleDescription(message)
    await expect(page.getByLabel(label)).toBeFocused()
  }
  await inspect(page, 'offer-refused')
  reply.status = 429
  reply.body = { error: 'too_many_requests', message: 'Too many tries. Please wait 60 minutes and try again.' }
  await apply(page).click()
  await expect(page.getByRole('alert')).toHaveText('Too many tries. Please wait 60 minutes and try again.')
})

test('every visitor to the main page gets the coupon', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const { claims, reply } = await site(context, { code: 'TEST30', discount_percent: 30 })
  await page.goto('/site')
  await page.getByRole('link', { name: 'Get your coupon' }).click()
  const section = page.getByRole('region', { name: 'Scratch to get your coupon' })
  await expect(section).toBeInViewport()
  await inspect(page, 'site-scratch')
  await reveal(page).click()
  await expect(section.getByText('30% off', { exact: true })).toBeVisible()
  await expect(section.getByText('TEST30', { exact: true })).toBeVisible()
  await expect(section.getByRole('heading', { name: "You've got 30% off." })).toBeFocused()
  await section.getByLabel('Check-in').fill(day(19))
  await section.getByLabel('Check-out').fill(day(21))
  await section.getByLabel('Number of guests').selectOption('6')

  // The host pauses the coupon while the page is open.
  const ok = { ...reply }
  Object.assign(reply, { status: 404, body: { error: 'invalid_code', message: "This code isn't valid." } })
  await apply(page).click()
  await expect(section.getByRole('alert')).toHaveText("This code isn't valid.")
  Object.assign(reply, ok)

  await apply(page).click()
  await expect(section.getByText('TEST30-7F2K', { exact: true })).toBeVisible()
  expect(claims.at(-1)).toEqual({ code: 'TEST30', check_in: day(19), check_out: day(21), guests: 6 })
  await section.getByRole('button', { name: 'Copy message' }).click()
  await expect(section.getByText('Copied.')).toBeVisible()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(MESSAGE)
  await expect(section.getByRole('link', { name: 'Message host on Airbnb' })).toHaveAttribute('href', AIRBNB)
  await inspect(page, 'site-claimed')
  await section.getByRole('button', { name: 'Change dates or guests' }).click()
  await expect(section.getByLabel('Check-in')).toBeVisible()
})

test('with no coupon on the site, the main page has the plain form and shows no codes', async ({ page, context }) => {
  const { claims } = await site(context)
  await page.goto('/site')
  const section = page.getByRole('region', { name: 'Have a coupon?' })
  await expect(section.getByLabel('Coupon code')).toHaveValue('')
  await page.getByLabel('Guests', { exact: true }).selectOption('6') // carried over from the booking box
  await section.getByLabel('Coupon code').fill('TEST30')
  await section.getByLabel('Check-in').fill(day(19))
  await section.getByLabel('Check-out').fill(day(21))
  await section.getByRole('button', { name: 'Apply code' }).click()
  await expect(section.getByText('TEST30-7F2K', { exact: true })).toBeVisible()
  expect(claims).toEqual([{ code: 'TEST30', check_in: day(19), check_out: day(21), guests: 6 }])
})

// ---- host dashboard --------------------------------------------------------

const HOST_ID = '00000000-0000-4000-8000-00000000000a'
const user = { id: HOST_ID, aud: 'authenticated', role: 'authenticated', email: 'e2e-host@example.com', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' }
const part = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url')
const exp = Math.floor(Date.now() / 1000) + 3600
const TOKEN = `${part({ alg: 'HS256', typ: 'JWT' })}.${part({ sub: HOST_ID, exp, role: 'authenticated' })}.${part({ fake: true })}`

type Row = Record<string, unknown>
const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString()
async function dashboard(page: Page) {
  const claim = (id: string, reference: string, more: Row = {}): Row => ({ id, coupon_id: 'c1', reference, check_in: '2027-01-19', check_out: '2027-01-21', guests: 6, discount_percent: 30, status: 'claimed', created_at: ago(1), ...more })
  const tables: Record<string, Row[]> = {
    stay_prices: [],
    hosts: [{ id: HOST_ID }],
    coupons: [{ id: 'c1', code: 'TEST30', label: 'Test coupon', discount_percent: 30, valid_from: day(-10), valid_until: null, min_nights: 1, max_guests: 15, max_redemptions: 5, blackout_dates: [], active: true, on_site: true }],
    coupon_claims: [claim('1', 'TEST30-7F2K'), claim('2', 'TEST30-9ABC', { created_at: ago(8) }), claim('3', 'TEST30-3XYZ', { status: 'booked', created_at: ago(20) })],
  }
  await page.route(`${SUPABASE_URL}/**`, async (route) => {
    const req = route.request()
    const url = new URL(req.url())
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    if (url.pathname === '/auth/v1/user') return route.fulfill({ headers, json: user })
    const rows = tables[url.pathname.replace('/rest/v1/', '')] ?? []
    if (url.searchParams.get('on_conflict')) {
      rows.splice(0, 1, req.postDataJSON())
      return route.fulfill({ status: 201, headers })
    }
    if (req.method() === 'POST') {
      const row = req.postDataJSON()
      if (rows.some((r) => r.code === row.code)) return route.fulfill({ status: 409, headers, json: { code: '23505', message: 'duplicate' } })
      rows.unshift({ id: crypto.randomUUID(), active: true, ...row })
      return route.fulfill({ status: 201, headers })
    }
    if (req.method() === 'PATCH') {
      Object.assign(rows.find((r) => `eq.${r.id}` === url.searchParams.get('id'))!, req.postDataJSON())
      return route.fulfill({ status: 204, headers })
    }
    return route.fulfill({ headers, json: rows })
  })
  await page.addInitScript(([user, token, exp]) => {
    localStorage.setItem('sb-127-auth-token', JSON.stringify({ access_token: token, refresh_token: 'fake', token_type: 'bearer', expires_in: 3600, expires_at: exp, user }))
  }, [user, TOKEN, exp] as const)
  await page.goto('/host')
  await page.getByRole('button', { name: 'Coupons' }).click()
  await expect(page.getByRole('heading', { name: 'Coupons', exact: true })).toBeVisible()
  return tables
}
const card = (page: Page, name: string) => page.getByRole('listitem', { name, exact: true })

test('a host checks a claim and prices the offer', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const tables = await dashboard(page)
  await inspect(page, 'host-coupons')
  await expect(card(page, 'TEST30').getByText('3 claims · 1 of 5 booked')).toBeVisible()
  await expect(card(page, 'TEST30-9ABC').getByText('Expired')).toBeVisible() // 8 days old
  await expect(card(page, 'TEST30-3XYZ').getByText('Booked', { exact: true })).toBeVisible()

  await page.getByLabel('Search by reference').fill('7f2k')
  await expect(card(page, 'TEST30-9ABC')).toHaveCount(0)
  const claim = card(page, 'TEST30-7F2K')
  await expect(claim).toContainText('19–21 Jan 2027 · 2 nights · 6 guests · 30% off')
  await claim.getByLabel('Airbnb price').fill('1,25,000')
  await expect(claim.getByText('Send a special offer at ₹87,500 (30% off)')).toBeVisible()
  await claim.getByRole('button', { name: 'Copy message' }).click()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`Hi! Your coupon TEST30 is confirmed 🎉 You're getting 30% off your stay, 19–21 Jan 2027.

Usual price: ₹1,25,000
Your price: ₹87,500 (you save ₹37,500)

These prices are before any Airbnb fees and taxes. Tap Book on the special offer in this chat to get this price. It's valid for 24 hours.`)
  await inspect(page, 'host-offer-message')
  // Copying the message counts as sending the offer.
  await expect(claim.getByText('Offer sent', { exact: true })).toBeVisible()
  await claim.getByRole('button', { name: 'Mark booked' }).click()
  await expect(claim.getByText('Booked', { exact: true })).toBeVisible()
  expect(tables.coupon_claims[0].status).toBe('booked')
  await expect(card(page, 'TEST30').getByText('3 claims · 2 of 5 booked')).toBeVisible()
  await page.getByLabel('Search by reference').fill('ZZZZ')
  await expect(page.getByText('No claim has this reference.')).toBeVisible()

  await page.getByRole('button', { name: 'Copy reply' }).click()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    "Thanks for reaching out! Your coupon is confirmed. I'm sending you a special offer for your dates now – it'll appear here with a Book button and is valid for 24 hours.")
})

test('saved prices fill in the offer', async ({ page }) => {
  const tables = await dashboard(page)
  await page.getByRole('button', { name: 'Save prices' }).click()
  await expect(page.getByLabel('Sunday to Thursday')).toHaveAccessibleDescription('Enter a price in whole rupees.')
  await page.getByLabel('Sunday to Thursday').fill('20,000')
  await page.getByLabel('Friday and Saturday').fill('25000')
  await page.getByLabel('Cleaning fee').fill('1000')
  await page.getByRole('button', { name: 'Save prices' }).click()
  const claim = card(page, 'TEST30-7F2K')
  await expect(claim.getByLabel('Airbnb price')).toHaveValue('41,000') // Tuesday and Wednesday nights, plus cleaning
  await expect(claim.getByText('Send a special offer at ₹28,700 (30% off)')).toBeVisible()
  await expect(claim.getByText('From your saved prices.')).toBeVisible()
  await expect(card(page, 'TEST30-3XYZ').getByLabel('Airbnb price')).toHaveValue('') // already booked
  expect(tables.stay_prices).toEqual([{ singleton: true, weekday_price: 20000, weekend_price: 25000, cleaning_fee: 1000 }])
  await inspect(page, 'host-prices')
})

test('a host creates, edits and pauses a coupon', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const tables = await dashboard(page)
  await page.getByRole('button', { name: 'New coupon' }).click()
  const form = page.getByRole('dialog', { name: 'New coupon' })
  await form.getByLabel('Code', { exact: true }).fill('test30')
  await form.getByLabel('Discount').fill('60')
  await form.getByRole('button', { name: 'Create coupon' }).click()
  await expect(form.getByText('Enter a discount from 1 to 50.')).toBeVisible()
  await expect(form.getByText('Enter a name for this coupon.')).toBeVisible()
  await form.getByLabel('Discount').fill('20')
  await form.getByLabel('Name').fill('New Year test')
  await form.getByLabel("Nights the code can't be used").fill('2027-12-31')
  await form.getByRole('button', { name: 'Add night' }).click()
  await expect(form.getByRole('list', { name: 'Blocked nights' })).toContainText('31 Dec 2027')
  await inspect(page, 'host-coupon-form')
  await form.getByRole('button', { name: 'Create coupon' }).click()
  await expect(form.getByText('You already have a coupon with this code.')).toBeVisible()
  await form.getByLabel('Code', { exact: true }).fill('test20')
  await form.getByLabel('Booking limit').fill('3')
  await form.getByLabel('Give this coupon to every visitor').check()
  await form.getByRole('button', { name: 'Create coupon' }).click()
  const made = card(page, 'TEST20')
  await expect(made.getByText('0 claims · 0 of 3 booked')).toBeVisible()
  expect(tables.coupons[0]).toMatchObject({ code: 'TEST20', label: 'New Year test', discount_percent: 20, valid_from: day(0), valid_until: null, min_nights: 1, max_guests: 15, max_redemptions: 3, blackout_dates: ['2027-12-31'], on_site: true })
  await expect(made.getByText('On the website')).toBeVisible()

  await made.getByRole('button', { name: 'Copy link' }).click()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('https://www.worlicottage.com/offer?code=TEST20')
  await made.getByRole('button', { name: 'Edit' }).click()
  const edit = page.getByRole('dialog', { name: 'Edit TEST20' })
  await expect(edit.getByLabel('Code', { exact: true })).not.toBeEditable()
  await edit.getByLabel('Maximum guests').fill('8')
  await edit.getByRole('button', { name: 'Save changes' }).click()
  await expect(made.getByText('up to 8 guests')).toBeVisible()
  await made.getByRole('button', { name: 'Pause' }).click()
  await expect(made.getByText('Paused', { exact: true })).toBeVisible()
  await made.getByRole('button', { name: 'Resume' }).click()
  await expect(made.getByText('Active', { exact: true })).toBeVisible()

  await page.getByRole('button', { name: 'Upcoming' }).click()
  await expect(page.getByRole('button', { name: 'Add booking' })).toBeVisible()
})
