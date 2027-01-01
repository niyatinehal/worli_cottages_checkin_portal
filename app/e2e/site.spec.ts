import { spawn, type ChildProcess } from 'node:child_process'
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { SUPABASE_URL } from './backend'
import { inspect } from './inspect'

// The site against the real functions, on an in-memory database with a pretend Razorpay (supabase/tests/fake_backend.ts).
// No Docker needed. Test prices: whole home ₹1,000 a night, ₹1,500 on Fridays and Saturdays, ₹200 cleaning.
// Each worker has its own, so tests can run side by side.
const PORT = 54400 + Number(process.env.TEST_PARALLEL_INDEX ?? 0)
const FAKE = `http://127.0.0.1:${PORT}`
const NO_PAY = `http://127.0.0.1:${PORT + 50}`
let backends: ChildProcess[]
const start = (port: number, env: object = {}) => spawn('npx', ['deno@2', 'run', '-A', '--no-lock', '--config', 'supabase/functions/deno.json', 'supabase/tests/fake_backend.ts'], { cwd: '..', stdio: 'ignore', detached: true, env: { ...process.env, FAKE_PORT: String(port), ...env } })
test.beforeAll(async () => {
  // The second one has no Razorpay keys.
  backends = [start(PORT), start(PORT + 50, { FAKE_NO_PAYMENTS: '1' })]
  for (const url of [FAKE, NO_PAY]) await expect.poll(() => fetch(url).then((r) => r.status, () => 0), { timeout: 60_000 }).toBe(404)
})
test.afterAll(() => { for (const b of backends) process.kill(-b.pid!) })

const day = (n: number) => new Date(Date.now() + 5.5 * 3600_000 + n * 86_400_000).toISOString().slice(0, 10)
const monday = (n: number) => { while (new Date(day(n)).getUTCDay() !== 1) n++; return n }
const label = (iso: string) =>
  new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${iso}T00:00:00Z`))

let visitor = 0
/** Sends the site's calls to the fake backend, each test from its own address. */
async function connect(context: BrowserContext, answers: Record<string, object> = {}, to = FAKE) {
  const ip = `10.1.0.${++visitor}`
  await context.route(`${SUPABASE_URL}/functions/v1/*`, async (route) => {
    const name = route.request().url().split('/').pop()!
    if (answers[name]) return route.fulfill({ headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, json: answers[name] })
    const response = await route.fetch({ url: `${to}/functions/v1/${name}`, headers: { ...route.request().headers(), 'x-forwarded-for': ip } })
    return route.fulfill({ response })
  })
}

async function pick(page: Page, from: number, to: number) {
  const next = page.getByRole('button', { name: 'Next month' })
  for (const d of [day(from), day(to)]) {
    const button = page.getByRole('button', { name: new RegExp(`^${label(d)}, `) })
    const month = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(d))
    const shown = page.getByRole('group', { name: month })
    while (!(await shown.isVisible())) await next.click()
    await button.click()
  }
}
async function fillDetails(page: Page) {
  await page.getByLabel('Full name').fill('Test Guest')
  await page.getByLabel('Phone number').fill('90000 00001')
  await page.getByLabel('Email').fill('guest@example.com')
  await page.getByLabel('I accept the').check()
}
const summary = (page: Page) => page.getByRole('complementary', { name: 'Your stay' })

test('scratch the card, see both prices, pay, then cancel for a refund', async ({ page, context }) => {
  await connect(context)
  await page.goto('/site')
  await expect(page.getByRole('link', { name: /airbnb/i })).toHaveCount(0)
  await page.getByRole('link', { name: 'Get your coupon' }).click()
  const box = (await page.locator('.s-scratch canvas').boundingBox())!
  await page.mouse.move(box.x + 5, box.y + 10)
  await page.mouse.down()
  for (const row of [0.2, 0.5, 0.8]) {
    await page.mouse.move(box.x + 5, box.y + box.height * row)
    await page.mouse.move(box.x + box.width - 5, box.y + box.height * row, { steps: 4 })
  }
  await page.mouse.up()
  await expect(page.getByRole('heading', { name: "You've got 30% off." })).toBeFocused()
  await page.getByRole('link', { name: 'Choose your dates' }).click()

  const M = monday(30)
  await pick(page, M, M + 2)
  const stay = summary(page)
  await expect(stay.getByText('₹2,000')).toBeVisible()
  await expect(stay.locator('s')).toHaveText('₹2,200')
  await expect(stay.getByText('−₹660')).toBeVisible()
  await expect(stay.locator('.s-total')).toHaveText('Total to pay₹1,540')
  await inspect(page, 'site-price')

  await stay.getByRole('button', { name: 'Book now' }).click()
  await expect(page.getByRole('heading', { name: 'Your details' })).toBeFocused()
  await page.getByRole('button', { name: 'Pay ₹1,540' }).click()
  await expect(page.getByText('Enter your full name.')).toBeVisible()
  await expect(page.getByText('Please accept the terms to continue.')).toBeVisible()
  await inspect(page, 'site-details')
  await fillDetails(page)
  await page.getByRole('button', { name: 'Pay ₹1,540' }).click()

  await expect(page.getByRole('heading', { name: 'Pretend payment page' })).toBeVisible()
  await page.getByRole('button', { name: 'Pay ₹1,540' }).click()
  await expect(page.getByRole('heading', { name: 'Your booking is confirmed' })).toBeVisible()
  await expect(page).toHaveURL(/\/booking\?id=[0-9a-f-]{36}$/)
  await expect(page.getByText(/^WC\w{8}$/)).toBeVisible()
  await expect(page.getByRole('link', { name: 'Check in online' })).toHaveAttribute('href', /^https:\/\/checkin\.worlicottage\.com\/\?code=WC\w{8}$/)
  await inspect(page, 'booking-paid')

  await page.getByRole('button', { name: 'Cancel booking' }).click()
  await expect(page.getByText("You'll get ₹1,540 back.")).toBeVisible()
  await page.getByRole('button', { name: 'Yes, cancel it' }).click()
  await expect(page.getByRole('heading', { name: 'Your booking is refunded' })).toBeVisible()
  await inspect(page, 'booking-refunded')
})

test('taken nights, guest limits and codes that do not work', async ({ page, context }) => {
  await connect(context)
  await page.goto('/site')
  const booked = page.getByRole('button', { name: `${label(day(3))}, booked` })
  await expect(page.locator('.cal-day').first()).toBeVisible()
  if (await booked.isVisible()) await expect(booked).toBeDisabled()

  const M = monday(37)
  await pick(page, M, M + 1)
  const stay = summary(page)
  await expect(stay.locator('.s-total')).toHaveText('Total to pay₹1,200')
  await stay.getByLabel('Coupon code').fill('nope')
  await stay.getByRole('button', { name: 'Apply' }).click()
  await expect(stay.getByRole('alert')).toHaveText("This code isn't valid.")
  await expect(stay.locator('.s-total')).toHaveText('Total to pay₹1,200') // still bookable without it
  await stay.getByRole('button', { name: 'Remove coupon NOPE' }).click()
  await stay.getByLabel('Coupon code').fill('test30')
  await stay.getByRole('button', { name: 'Apply' }).click()
  await expect(stay.locator('.s-total')).toHaveText('Total to pay₹840')

  await stay.getByLabel('Adults').selectOption('14')
  await expect(stay.getByLabel('Children').locator('option')).toHaveCount(2)
  await page.getByLabel('Room 1').check()
  await expect(stay.getByLabel('Adults').locator('option')).toHaveCount(2)
  await expect(stay.locator('.s-total')).toHaveText('Total to pay₹210')
})

test('someone else takes the dates first', async ({ page, context, browser }) => {
  await connect(context)
  await page.goto('/site')
  const M = monday(44)
  await pick(page, M, M + 1)
  await page.getByRole('button', { name: 'Book now' }).click()
  await fillDetails(page)

  const other = await browser.newContext({ baseURL: 'http://localhost:5173' })
  await connect(other)
  const rival = await other.newPage()
  await rival.goto('/site')
  await pick(rival, M, M + 1)
  await rival.getByRole('button', { name: 'Book now' }).click()
  await fillDetails(rival)
  await rival.getByRole('button', { name: 'Pay ₹1,200' }).click()
  await expect(rival.getByRole('heading', { name: 'Pretend payment page' })).toBeVisible()

  await page.getByRole('button', { name: 'Pay ₹1,200' }).click()
  await expect(page.getByText('Someone has just booked these dates. Please choose others.')).toBeVisible()

  await expect(page.getByText('Tap a day to choose check-in.')).toBeVisible()
  await other.close()
})

test('a private coupon link opens on the booking', async ({ page, context }) => {
  await connect(context, { 'site-coupon': { coupon: null } })
  await page.goto('/offer?code=TEST%4020')
  await expect(page.getByRole('heading', { name: "You've got a coupon" })).toBeVisible()
  await inspect(page, 'offer')
  await page.getByRole('button', { name: 'Or tap to reveal your code' }).press('Enter')
  await expect(page.getByRole('heading', { name: 'Your code is TEST@20.' })).toBeFocused()
  await page.getByRole('link', { name: 'Choose your dates' }).click()
  await expect(page.getByRole('button', { name: 'Remove coupon TEST@20' })).toBeVisible()
  await pick(page, monday(51), monday(51) + 1)
  await expect(summary(page).locator('.s-total')).toHaveText('Total to pay₹960')
  await expect(page.locator('.s-scratch')).toHaveCount(0)
})

test('says so when booking is closed or the calendar is down', async ({ page, context }) => {
  const empty = { from: day(0), to: day(365), options: [] }
  await connect(context, { availability: { ...empty, live: true } })
  await page.goto('/site')
  await expect(page.getByText('Online booking opens soon.')).toBeVisible()
  await connect(context, { availability: { ...empty, live: false } })
  await page.reload()
  await expect(page.getByText("We can't check our calendar right now.")).toBeVisible()
})

test('the terms page, and a booking link that is wrong', async ({ page, context }) => {
  await connect(context)
  await page.goto('/terms')
  await expect(page.getByRole('heading', { name: 'Cancellations and refunds' })).toBeVisible()
  await inspect(page, 'terms')
  await page.goto('/booking?id=nope')
  await expect(page.getByText("We couldn't find this booking. Check the link.")).toBeVisible()
})

test('without online payment, a guest reserves and is told what happens next', async ({ page, context }) => {
  await connect(context, {}, NO_PAY)
  await page.goto('/site')
  const M = monday(30)
  await pick(page, M, M + 1)
  await page.getByRole('button', { name: 'Book now' }).click()
  await expect(page.getByText("You don't pay now.")).toBeVisible()
  await fillDetails(page)
  await page.getByRole('button', { name: 'Reserve for ₹1,200' }).click()
  await expect(page.getByRole('heading', { name: 'Your dates are reserved' })).toBeVisible()
  await expect(page.getByText("we'll contact you by phone or email", { exact: false })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Check in online' })).toHaveCount(0)
  await inspect(page, 'booking-reserved')
})

test('walk around the cottage, then go to the dates', async ({ page, context }) => {
  await connect(context)
  await page.goto('/site')
  await page.getByRole('button', { name: 'Fire pit', exact: true }).click()
  const tour = page.getByRole('dialog')
  await expect(tour.getByRole('heading', { name: 'The fire pit' })).toBeVisible()
  await inspect(page, 'tour')
  await tour.getByRole('button', { name: 'Next place' }).click()
  await expect(tour.getByRole('heading', { name: 'The main hall' })).toBeVisible()
  await tour.getByRole('button', { name: 'The courtyard' }).click()
  await expect(tour.getByRole('heading', { name: 'The courtyard' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(tour).toBeHidden()
  await page.getByRole('button', { name: 'Look at The resident cat' }).click()
  await expect(tour.getByRole('heading', { name: 'The resident cat' })).toBeVisible()
  await tour.getByRole('link', { name: 'Check dates' }).click()
  await expect(tour).toBeHidden()
  await expect(page.getByRole('heading', { name: 'Pick your dates', level: 2 })).toBeInViewport()
})
