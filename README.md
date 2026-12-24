# Worli Cottage

One React app built as three websites, with Supabase behind them.

| Site | Address | Build | Cloudflare Pages project |
|---|---|---|---|
| Listing site | `www.worlicottage.com` | `npm run build:site` | `worli-site` |
| Guest check-in | `checkin.worlicottage.com` | `npm run build:guest` | `worli-checkin` |
| Host dashboard | `host.worlicottage.com` | `npm run build:host` | `worli-host` |

Decisions and the full spec are in `CLAUDE.md`.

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

**Save your prices**

Under **Your normal prices**, enter your price per night and cleaning fee. Only hosts see these. Update them when your Airbnb prices change.

**When a guest claims a coupon**

1. Discord shows the dates, guests, the offer to send and a message to paste. The same is in the **Coupons** tab under **Claims**.
2. Wait for the guest's message on Airbnb. Check that the reference, dates and guests match, and that the usual price is right.
3. On Airbnb, open their message and send a **Special Offer** with the discounted price as the subtotal.
4. Paste the message into the chat. Airbnb doesn't show guests the old price or the discount, so this tells them.

The rest is automatic. Copying the message in the Coupons tab marks the offer as sent. Airbnb's confirmation email marks the claim as booked, if the Gmail import (`gmail/README.md`) is running. Claims with no booking after 7 days expire. You can still change any of these by hand. Only booked claims count towards a coupon's booking limit.

**Set up the Discord alert (once)**

1. In a private Discord channel: **Edit Channel → Integrations → Webhooks → New Webhook → Copy Webhook URL**.
2. In Supabase: **Edge Functions → Secrets**, add `DISCORD_WEBHOOK_URL` with that address. Treat it like a password: anyone who has it can post in the channel.

## Add a booking (for hosts)

In the dashboard tap **Add booking** and enter the name, dates and number of adults. Airbnb bookings also need the confirmation code.

## Development

```bash
npm ci && (cd app && npm ci)
cp app/.env.example app/.env.local   # fill in the Supabase URL and publishable key
cd app && npm run dev                # listing site at /site, coupons at /offer, dashboard at /host
```

Edge Function secrets are set with `npx supabase secrets set` and never committed. Coupons work without any new secret; `DISCORD_WEBHOOK_URL` turns on the alerts.

## Tests

```bash
# No Docker needed
npx deno test -A --config supabase/functions/deno.json supabase/tests/claim_coupon_test.ts
cd app && npx playwright test coupons site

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
