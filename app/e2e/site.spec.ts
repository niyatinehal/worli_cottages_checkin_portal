import { expect, test, type Page } from '@playwright/test'
import { inspect } from './inspect'

// The showcase needs no database: the availability answer is faked here.
const day = (n: number) => new Date(Date.now() + 5.5 * 3600_000 + n * 86_400_000).toISOString().slice(0, 10)
const label = (iso: string) =>
  new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${iso}T00:00:00Z`))

async function fakeAvailability(page: Page, live = true) {
  await page.route('**/functions/v1/availability', (route) => route.fulfill({
    contentType: 'application/json',
    headers: { 'Access-Control-Allow-Origin': '*' },
    body: JSON.stringify(live
      ? { from: day(0), to: day(365), live, home: '1830361434294852387', blocked: [{ start: day(3), end: day(5) }],
          // Room 1 is free on day 3; room 2 is booked on days 3 and 4, like the whole home.
          rooms: [{ listing: '111', blocked: [] }, { listing: '222', blocked: [{ start: day(3), end: day(5) }] }] }
      : { from: day(0), to: day(365), live, blocked: [] }),
  }))
}

test('pick free dates and continue to Airbnb with them', async ({ page }) => {
  await fakeAvailability(page)
  await page.goto('/site')
  await expect(page.getByRole('heading', { name: 'Wake up on a working dairy farm.' })).toBeVisible()

  // Booked nights can't start a stay. Dates near month ends may sit in the hidden next month on a phone.
  const booked = page.getByRole('button', { name: `${label(day(3))}, booked` })
  if (await booked.isVisible()) await expect(booked).toBeDisabled()

  // A stay can't run across booked nights.
  const start = day(1)
  if (start.slice(0, 7) !== day(0).slice(0, 7)) await page.getByRole('button', { name: 'Next month' }).click()
  await page.getByRole('button', { name: `${label(start)}, available` }).click()
  await expect(page.getByText('Now choose your check-out day.')).toBeVisible()

  // Checking out on the day the booked stay arrives is fine.
  const end = day(3)
  if (end.slice(0, 7) !== start.slice(0, 7)) await page.getByRole('button', { name: 'Next month' }).click()
  await page.getByRole('button', { name: new RegExp(`^${label(end)},`) }).click()
  await page.getByLabel('Guests', { exact: true }).selectOption('6')

  const link = page.getByRole('link', { name: 'Continue to Airbnb' })
  await expect(page.getByLabel('Whole home')).toBeChecked()
  await expect(link).toHaveAttribute('href',
    `https://www.airbnb.co.in/rooms/1830361434294852387?check_in=${start}&check_out=${end}&adults=6`)
  await inspect(page, 'site')
})

test('says so when live availability is missing', async ({ page }) => {
  await fakeAvailability(page, false)
  await page.goto('/site')
  await expect(page.getByText("Live availability isn't loading right now.")).toBeVisible()
  await expect(page.getByRole('link', { name: 'Book on Airbnb' }).first()).toHaveAttribute('href', /rooms\/1830361434294852387/)
})

test('book a single room, which has its own calendar and listing', async ({ page }) => {
  await fakeAvailability(page)
  await page.goto('/site')
  await page.getByLabel('Room 1').check()

  const nextMonth = page.getByRole('button', { name: 'Next month' })
  const start = day(3)
  if (start.slice(0, 7) !== day(0).slice(0, 7)) await nextMonth.click()
  // Booked for the whole home, but free for room 1.
  await page.getByRole('button', { name: `${label(start)}, available` }).click()
  const end = day(4)
  if (end.slice(0, 7) !== start.slice(0, 7)) await nextMonth.click()
  await page.getByRole('button', { name: new RegExp(`^${label(end)},`) }).click()

  // A room holds 2, so the guest list stops there.
  await expect(page.getByLabel('Guests', { exact: true }).locator('option')).toHaveCount(2)
  await expect(page.getByRole('link', { name: 'Continue to Airbnb' })).toHaveAttribute('href',
    `https://www.airbnb.co.in/rooms/111?check_in=${start}&check_out=${end}&adults=2`)

  // Switching to a room that's booked on those nights clears the dates.
  await page.getByLabel('Room 2').check()
  await expect(page.getByText('Tap a day to choose check-in.')).toBeVisible()
})
