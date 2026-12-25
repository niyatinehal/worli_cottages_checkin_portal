# Worli Cottage

One React app built as three websites, with Supabase behind them.

| Site | Address | Build | Cloudflare Pages project |
|---|---|---|---|
| Listing site | `www.worlicottage.com` | `npm run build:site` | `worli-site` |
| Guest check-in | `checkin.worlicottage.com` | `npm run build:guest` | `worli-checkin` |
| Host dashboard | `host.worlicottage.com` | `npm run build:host` | `worli-host` |

Decisions and the full spec are in `CLAUDE.md`.

## Bookings and payments (for hosts)

Guests choose dates on `www.worlicottage.com`, see the full price, add a coupon and pay in full through Razorpay. The booking is then confirmed by itself, shows up under **Upcoming** and **Website**, and is announced on Discord. The guest gets a booking page with their code and a link to check in online.

**Set prices.** In the **Website** tab, edit the whole home or a room: price per night, cleaning fee, most guests and its Airbnb listing number. Tick **On sale on the website** when it's ready.

**Until Razorpay is connected,** guests reserve instead of paying. Discord tells you, and the dates are held for 24 hours. Find the guest's phone and email in the **Website** tab, arrange payment, then press **Mark as paid**; that confirms the booking. If it's paid this way, you also send any refund yourself and press **I've refunded it**. Adding the Razorpay secrets switches the site to online payment straight away, so add test keys only to a test project.

**Refunds.** Guests can cancel from their booking page: a full refund 7 days or more before check-in, nothing after that. To refund someone yourself, use **Cancel and refund** in the Website tab. If a refund fails, it stays there as "Refund due".

**Avoid double bookings.** The site checks Airbnb's calendars just before taking a payment. For the other direction, import each listing's calendar link into Airbnb (Website tab, **Show calendar links**). Airbnb reads it every few hours, so block a stay in the next day or two on Airbnb yourself.

**Set up Razorpay (once)**

1. In the Razorpay dashboard, make an API key (**Account & Settings → API keys**).
2. In Supabase, **Edge Functions → Secrets**, add `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET`.
3. In Razorpay, add a webhook to `https://<project>.supabase.co/functions/v1/razorpay-webhook` for the event `payment_link.paid`, with a long random secret. Add the same secret in Supabase as `RAZORPAY_WEBHOOK_SECRET`.
4. Each room on sale needs `listing=link` in the `AIRBNB_ICAL_URL` secret, with the same listing number as in the Website tab.
5. Fill in `CONTACT` in `app/src/site/stay.ts`. Razorpay asks for contact details on the site.

## Coupons (for hosts)

**Create a coupon**

1. Sign in to `host.worlicottage.com` and open the **Coupons** tab.
2. Tap **New coupon**. Enter the code, the discount (1 to 50%) and a name for your own list.
3. Set any limits: the days the code can be entered, minimum nights, maximum guests, number of bookings, and nights it can't be used.

The code can't be changed afterwards, but everything else can. **Pause** stops a code straight away; guests then see "This code isn't valid."

**Give it to every visitor**

Tick **Give this coupon to every visitor on the website**. The listing site then shows a scratch card with the discount and code. One coupon can be on the site at a time; ticking another replaces it, and pausing it takes the card away.

**Or give a code to some people only**

Leave the box unticked and tap **Copy link**. The link (`https://www.worlicottage.com/offer?code=TEST30`) opens its own scratch card. The site never shows these codes to other visitors.

The guest's price updates as soon as the coupon is on their booking. Only paid bookings count towards a coupon's booking limit.

**Set up the Discord alert (once)**

1. In a private Discord channel: **Edit Channel → Integrations → Webhooks → New Webhook → Copy Webhook URL**.
2. In Supabase: **Edge Functions → Secrets**, add `DISCORD_WEBHOOK_URL` with that address. Treat it like a password: anyone who has it can post in the channel.

## Add a booking (for hosts)

In the dashboard tap **Add booking** and enter the name, dates and number of adults. Airbnb bookings also need the confirmation code.

## Development

```bash
npm ci && (cd app && npm ci)
cp app/.env.example app/.env.local   # fill in the Supabase URL and publishable key
cd app && npm run dev                # listing site at /site, terms at /terms, dashboard at /host
```

Edge Function secrets are set with `npx supabase secrets set` and never committed. Booking needs the Razorpay secrets above; `DISCORD_WEBHOOK_URL` turns on the alerts.

## Tests

```bash
# No Docker needed
npx deno test -A --config supabase/functions/deno.json supabase/tests/booking_test.ts
cd app && npx playwright test site host-website --workers=3 --fully-parallel

# Needs the local Supabase (npx supabase start)
cd app && npx playwright test

# Against the linked project. access_test.sql rolls back; functions_test.py adds and removes fake rows
npx supabase db query --remote --yes -f supabase/tests/access_test.sql
python3 supabase/tests/functions_test.py
```

## Deploy

Database first, then functions, then sites. Log in once with `npx supabase login` and `npx wrangler login`.

```bash
npx supabase link --project-ref psllorunpifojgpblgzk
npx supabase db push --remote        # without --include-seed: the seed is test data
npx supabase functions deploy --remote --use-api
cd app && npm run build              # app/.env.local must hold the live values, not local ones
npx wrangler pages deploy dist/site --project-name worli-site --branch main
npx wrangler pages deploy dist/host --project-name worli-host --branch main
npx wrangler pages deploy dist/guest --project-name worli-checkin --branch main
```
