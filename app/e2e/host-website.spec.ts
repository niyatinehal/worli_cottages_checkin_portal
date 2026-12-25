// Coupons on the listing site and the host dashboard. The backend is simulated, so this file needs no Docker:
//   npx playwright test coupons
// The real rules are tested in supabase/tests/claim_coupon_test.ts and access_test.sql.
import { expect, test, type Page } from '@playwright/test'
import { SUPABASE_URL } from './backend'
import { inspect } from './inspect'

const day = (n: number) => new Date(Date.now() + 5.5 * 3600_000 + n * 86_400_000).toISOString().slice(0, 10)
const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }

// ---- host dashboard --------------------------------------------------------

const HOST_ID = '00000000-0000-4000-8000-00000000000a'
const user = { id: HOST_ID, aud: 'authenticated', role: 'authenticated', email: 'e2e-host@example.com', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' }
const part = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url')
const exp = Math.floor(Date.now() / 1000) + 3600
const TOKEN = `${part({ alg: 'HS256', typ: 'JWT' })}.${part({ sub: HOST_ID, exp, role: 'authenticated' })}.${part({ fake: true })}`

type Row = Record<string, unknown>
async function dashboard(page: Page, tab = 'Coupons') {
  const tables: Record<string, Row[]> = {
    stay_options: [
      { id: 'o1', name: 'Whole home', is_home: true, listing: '1830361434294852387', max_guests: 15, weekday_price: null, weekend_price: null, cleaning_fee: 0, active: false },
      { id: 'o2', name: 'Room 1', is_home: false, listing: null, max_guests: 2, weekday_price: null, weekend_price: null, cleaning_fee: 0, active: false }],
    stay_orders: [
      { id: 'p0', status: 'requested', hold_until: '2027-01-02T04:30:00Z', paid_by_hand: false, coupon_id: null, check_in: day(40), check_out: day(41), adults: 2, children: 0, guest_name: 'New Guest', phone: '+910000000003', email: 'new@example.com', discount_amount: 0, total_amount: 21000, refund_amount: null, stay_options: { name: 'Whole home' }, coupons: null, bookings: null },
      { id: 'p1', status: 'paid', coupon_id: 'c1', check_in: day(20), check_out: day(22), adults: 4, children: 2, guest_name: 'Test Guest', phone: '+910000000001', email: 'guest@example.com', discount_amount: 12300, total_amount: 28700, refund_amount: null, stay_options: { name: 'Whole home' }, coupons: { code: 'TEST30' }, bookings: { confirmation_code: 'WCTEST2345' } },
      { id: 'p2', status: 'refund_due', coupon_id: null, check_in: day(30), check_out: day(31), adults: 1, children: 0, guest_name: 'Other Guest', phone: '+910000000002', email: 'other@example.com', discount_amount: 0, total_amount: 5000, refund_amount: 5000, stay_options: { name: 'Room 1' }, coupons: null, bookings: { confirmation_code: 'WCTEST6789' } }],
    hosts: [{ id: HOST_ID }],
    coupons: [{ id: 'c1', code: 'TEST30', label: 'Test coupon', discount_percent: 30, valid_from: day(-10), valid_until: null, min_nights: 1, max_guests: 15, max_redemptions: 5, blackout_dates: [], active: true, on_site: true }],
    coupon_claims: [{ coupon_id: 'c1' }],
  }
  await page.route(`${SUPABASE_URL}/**`, async (route) => {
    const req = route.request()
    const url = new URL(req.url())
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    if (url.pathname === '/auth/v1/user') return route.fulfill({ headers, json: user })
    const rows = tables[url.pathname.replace('/rest/v1/', '')] ?? []
    if (url.pathname.endsWith('/cancel-booking')) {
      const order = tables.stay_orders.find((o) => o.id === req.postDataJSON().order_id)!
      expect([req.postDataJSON().full_refund, req.headers().authorization]).toEqual([true, `Bearer ${TOKEN}`])
      Object.assign(order, { status: 'refunded', refund_amount: order.total_amount })
      return route.fulfill({ headers, json: { status: 'refunded' } })
    }
    if (url.pathname.endsWith('/manage-order')) {
      const { order_id, action } = req.postDataJSON()
      expect(action).toBe('paid')
      Object.assign(tables.stay_orders.find((o) => o.id === order_id)!, { status: 'paid', paid_by_hand: true, bookings: { confirmation_code: 'WCNEW23456' } })
      return route.fulfill({ headers, json: { status: 'paid' } })
    }
    if (url.pathname.endsWith('/calendar-feed')) return route.fulfill({ headers, json: { links: { o1: 'https://example.com/home', o2: 'https://example.com/room' } } })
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
  await page.getByRole('button', { name: tab, exact: true }).click()
  await expect(page.getByRole('heading', { name: tab, exact: true })).toBeVisible()
  return tables
}
const card = (page: Page, name: string) => page.getByRole('listitem', { name, exact: true })

test('a host sets prices and puts the home on sale', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const tables = await dashboard(page, 'Website')
  await inspect(page, 'host-website')
  await page.getByRole('button', { name: 'Edit Whole home' }).click()
  const form = page.getByRole('dialog', { name: 'Edit Whole home' })
  await form.getByLabel('On sale on the website').check()
  await form.getByRole('button', { name: 'Save' }).click()
  await expect(form.getByLabel('Sunday to Thursday')).toHaveAccessibleDescription('Enter a price in whole rupees.')
  await form.getByLabel('Sunday to Thursday').fill('₹20,000')
  await form.getByLabel('Friday and Saturday').fill('25000')
  await form.getByLabel('Cleaning fee').fill('1000')
  await inspect(page, 'host-option-form')
  await form.getByRole('button', { name: 'Save' }).click()
  const home = card(page, 'Whole home')
  await expect(home.getByText('₹20,000 a night, ₹25,000 on Fridays and Saturdays')).toBeVisible()
  await expect(home.getByText('On sale', { exact: true })).toBeVisible()
  expect(tables.stay_options[0]).toMatchObject({ weekday_price: 20000, weekend_price: 25000, cleaning_fee: 1000, max_guests: 15, active: true })

  // A room can't go on sale until its Airbnb calendar can be checked.
  await page.getByRole('button', { name: 'Edit Room 1' }).click()
  const room = page.getByRole('dialog', { name: 'Edit Room 1' })
  await room.getByLabel('Sunday to Thursday').fill('5000')
  await room.getByLabel('Friday and Saturday').fill('6000')
  await room.getByLabel('On sale on the website').check()
  await room.getByRole('button', { name: 'Save' }).click()
  await expect(room.getByLabel('Airbnb listing number')).toBeFocused()
  await page.keyboard.press('Escape')

  await page.getByRole('button', { name: 'Show calendar links' }).click()
  await home.getByRole('button', { name: 'Copy calendar link' }).click()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('https://example.com/home')
})

test('a host refunds a website booking', async ({ page }) => {
  await dashboard(page, 'Website')
  const paid = card(page, 'WCTEST2345')
  await expect(paid.getByText('₹28,700 with TEST30 (₹12,300 off)')).toBeVisible()
  await paid.getByRole('button', { name: 'Cancel and refund' }).click()
  await expect(paid.getByText('Cancel this booking and return ₹28,700 to the guest?')).toBeVisible()
  await paid.getByRole('button', { name: 'Yes', exact: true }).click()
  await expect(paid.getByText('Refunded', { exact: true })).toBeVisible()
  await expect(paid.getByRole('button')).toHaveCount(0)
  await card(page, 'WCTEST6789').getByRole('button', { name: 'Try the refund again' }).click()
  await expect(card(page, 'WCTEST6789').getByText('Refunded', { exact: true })).toBeVisible()
})

test('a host marks a reservation as paid', async ({ page }) => {
  await dashboard(page, 'Website')
  const waiting = card(page, 'New Guest')
  await expect(waiting.getByText('Dates held until 2 Jan, 10:00 am')).toBeVisible()
  await waiting.getByRole('button', { name: 'Mark as paid' }).click()
  await expect(waiting.getByText('Have you received ₹21,000?')).toBeVisible()
  await waiting.getByRole('button', { name: 'Yes' }).click()
  await expect(card(page, 'WCNEW23456').getByText('Paid', { exact: true })).toBeVisible()
})

test('a host creates, edits and pauses a coupon', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const tables = await dashboard(page)
  await expect(card(page, 'TEST30').getByText('2 of 5 bookings')).toBeVisible() // one paid here, one on Airbnb before
  await inspect(page, 'host-coupons')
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
  await form.getByLabel('Code', { exact: true }).fill('test@20')
  await form.getByLabel('Booking limit').fill('3')
  await form.getByLabel('Give this coupon to every visitor').check()
  await form.getByRole('button', { name: 'Create coupon' }).click()
  const made = card(page, 'TEST@20')
  await expect(made.getByText('0 of 3 bookings')).toBeVisible()
  expect(tables.coupons[0]).toMatchObject({ code: 'TEST@20', label: 'New Year test', discount_percent: 20, valid_from: day(0), valid_until: null, min_nights: 1, max_guests: 15, max_redemptions: 3, blackout_dates: ['2027-12-31'], on_site: true })
  await expect(made.getByText('On the website')).toBeVisible()

  await made.getByRole('button', { name: 'Copy link' }).click()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('https://www.worlicottage.com/offer?code=TEST%4020')
  await made.getByRole('button', { name: 'Edit' }).click()
  const edit = page.getByRole('dialog', { name: 'Edit TEST@20' })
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
