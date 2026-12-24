// Tells the host on Discord that someone claimed a coupon, with the offer worked out. No guest names or contact details.
import { db } from '../_shared/server.ts'
import { dateText, type Stay } from './claim.ts'

type Prices = { weekday_price: number; weekend_price: number; cleaning_fee: number }
const rupees = (n: number) => `₹${n.toLocaleString('en-IN')}`

/** Friday and Saturday nights cost the weekend price. Same rule as usualPrice in app/src/host/coupons.ts. */
export function usualPrice(p: Prices, s: Pick<Stay, 'check_in' | 'check_out'>): number {
  let total = p.cleaning_fee
  for (let t = Date.parse(s.check_in); t < Date.parse(s.check_out); t += 86_400_000) {
    total += [5, 6].includes(new Date(t).getUTCDay()) ? p.weekend_price : p.weekday_price
  }
  return total
}

export function alertText(reference: string, percent: number, s: Stay, prices: Prices | null): string {
  const nights = (Date.parse(s.check_out) - Date.parse(s.check_in)) / 86_400_000
  const dates = dateText(s.check_in, s.check_out)
  const head = `🎁 **New coupon claim: ${reference}**\n${dates} · ${nights} ${nights === 1 ? 'night' : 'nights'} · ${s.guests} ${s.guests === 1 ? 'guest' : 'guests'} · ${percent}% off`
  if (!prices) return `${head}\n\nSave your prices in the Coupons tab on the host website, and the offer will be worked out here.`
  const usual = usualPrice(prices, s)
  const offer = Math.round((usual * (100 - percent)) / 100)
  // Same wording as offerMessage in app/src/host/coupons.ts.
  return `${head}

**Send a Special Offer of ${rupees(offer)}** (usual price ${rupees(usual)})
Wait for their message on Airbnb, and check the usual price there first.

Then paste this into the chat:
\`\`\`
Hi! Your coupon ${reference.split('-')[0]} is confirmed 🎉 You're getting ${percent}% off your stay, ${dates}.

Usual price: ${rupees(usual)}
Your price: ${rupees(offer)} (you save ${rupees(usual - offer)})

These prices are before any Airbnb fees and taxes. Tap Book on the special offer in this chat to get this price. It's valid for 24 hours.
\`\`\``
}

/** Never throws: the guest's coupon must work even when Discord doesn't. */
export async function alertHost(reference: string, percent: number, stay: Stay): Promise<void> {
  const url = Deno.env.get('DISCORD_WEBHOOK_URL')
  if (!url) return
  try {
    const { data } = await db.from('stay_prices').select('weekday_price, weekend_price, cleaning_fee').maybeSingle()
    const res = await fetch(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(5000),
      body: JSON.stringify({ content: alertText(reference, percent, stay, data), allowed_mentions: { parse: [] } }),
    })
    await res.body?.cancel()
    if (!res.ok) console.error(`Discord answered ${res.status}`)
  } catch (e) {
    // Not the message: it can contain the webhook address, which is a secret.
    console.error(`Discord alert failed: ${e instanceof Error ? e.name : 'unknown'}`)
  }
}
