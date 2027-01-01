# Worli Cottage – Online Check-in (build spec)

You are building the production version of a guest self check-in app for **Worli Cottage**, a 5-bedroom farmstay near Bangalore listed on Airbnb.
`reference/prototype.html` is the approved clickable prototype: match its flow, copy, layout and visual style (colours, fonts, spacing). Open it and study it before writing code.

Work **phase by phase**. At the end of each phase: run the checks listed, summarise what you did, and **stop for my review** before starting the next phase. Ask me whenever you need a credential, an account action, or a decision not covered here. Never invent secrets.

---

## 0. Decisions since this spec was written (these override the text below)

- **No Form C** (decided 2026-12-16). Wherever the spec says Form C, use a visa check instead: table `visa_checks` (`booking_id`, `checked_at`, `checked_by`) replaces `form_c`, status `visa_check` replaces `formc_due` / `formc_filed`, and the host action is "Mark visas checked", which sets the booking to `checked_in`. Take the visa wording from `reference/prototype-visa-check.html`; take everything else, including multiple guests per booking, from `reference/prototype.html`.
- **API keys:** use Supabase's new publishable and secret keys; the legacy `anon` / `service_role` keys are being retired in early 2027. Env variable names stay as in section 6.
- `guests.doc_type` stores the chosen ID type before any upload.
- **Full name, exact match (decided 2026-12-18):** host and guest both enter the lead guest's full name (`bookings.lead_name`, was `lead_last_name`). It must match word for word, ignoring capitals, spacing, dots and accents. A wrong name on a known code returns "We couldn't match those details"; only a new code creates an `unmatched` booking. The Airbnb import sends `fullName`.
- **Direct bookings get a code (decided 2026-12-18):** a direct booking added without a code gets `WC` + 8 characters from the database; the host sends the link with `?code=` so the guest only types their name.
- **Unmatched bookings stay `unmatched` after the guest submits.** A `consents` row means the guest has finished. The host's "Confirm" must then set `visa_check` (an open `visa_checks` row exists), `checked_in` (submitted) or `in_progress`.
- **Submitted check-ins are locked** for the guest. Changes go through the host.
- **Uploads take two calls** to `create-upload-url`: get the URL, then `confirmDocumentId` once the file is up.
- **Function auth:** `verify_jwt` is off because the new API keys aren't JWTs; each function checks access itself. `CRON_SECRET` protects `purge-expired-ids`. Supabase injects the server key, so `SERVICE_ROLE_KEY` need not be set.
- **Retention (decided 2026-12-16):** 6 months after check-out the whole booking is deleted: ID files, guests, contact details, dates and consents. `purge-expired-ids` runs daily at 02:00 IST via `private.run_purge()`; its secret is in Vault (`supabase/set_cron_secret.sh`).
- **Guest copy differs from the prototype** where it promised automatic WhatsApp messages, since there is no WhatsApp API. Foreign guests are also asked for their passport country.
- `save-guests` accepts blank names as drafts so IDs can upload first; `submit-checkin` still requires every name.
- **HEIC:** browsers that can't decode it upload the original, so the host's ID viewer (Phase 4) needs a download fallback.
- **Dashboard extras beyond the spec:** edit a booking, see past stays, and "Let guest redo check-in" (needed because submitted check-ins are locked). `bookings.contact_phone` holds the host's number for a guest.
- **Check-in link carries the code:** `/?code=HM...` fills in the confirmation code; the last name is still required. The Airbnb message uses Airbnb's confirmation-code placeholder in the link.
- **Airbnb email import (decided 2026-12-17):** a script in the Worli Cottage Gmail (`/gmail`) sends booking details to `import-booking`, so name, dates and guest count come from Airbnb. Built on made-up samples; check with `preview` on real emails first. Guests only give dates and adults for a code that hasn't been imported or added.
- **Airbnb policy (reservations from 2026-11-20, help article 4169):** hosts may not collect contact details or keep ID copies, or require registration on another site, unless the law requires it and the listing's additional rules say so. Do not send the link to real Airbnb guests until the legal position is confirmed.
- **Hosts are invite-only:** public sign-up is off. A host needs a row in `auth.users` and a matching row in `hosts`.
- **Sign-in email:** Supabase's built-in sender is for testing only. Set up custom SMTP before launch (Phase 6).
- **Two sites (decided 2026-12-18):** guests use `checkin.worlicottage.com` (Pages project `worli-checkin`, `npm run build:guest` → `app/dist/guest`); hosts use `host.worlicottage.com` (Pages project `worli-host`, `npm run build:host` → `app/dist/host`), where `/` opens `/host`. Each build leaves out the other site's code. Local dev and tests still serve both. The functions accept both origins (`SITE_URL`, `HOST_SITE_URL`); Supabase Auth's site URL and redirect are `https://host.worlicottage.com/host`.
- **Showcase site (decided 2026-12-19):** a third build, `npm run build:site` → `app/dist/site`, for `worlicottage.com` (Pages project `worli-site`); in local dev it is at `/site`. Visitors choose the whole home or a single room, pick dates on a calendar, and go to that Airbnb listing with `check_in`, `check_out` and `adults` filled in; there is no booking or payment on our side. The public `availability` function reads the Airbnb calendar exports of all six listings (secret `AIRBNB_ICAL_URL`: `listing=link` entries separated by commas, whole home and rooms, rooms in display order, because Airbnb's newer `/calendar/ical/t/…` links don't carry the listing number; cached 30 min) and returns date ranges only. The whole home is taken when it or any room is booked; a room is taken when it or the whole home is booked; direct bookings hold everything. `HOME_LISTING_ID` (default `1830361434294852387`) marks the whole home. If any feed fails it answers `live: false` and the site says availability isn't loading. Room names and sizes are set in `ROOM_INFO` in `app/src/site/stay.ts` (default "Room N", 2 guests); contact links there are blank until confirmed.
- **Direct booking (decided 2026-12-25, replaces the Airbnb steps in the showcase and coupon decisions):** guests see prices on the listing site, apply a coupon, and book and pay in full there through Razorpay; the site has no Airbnb links. The whole home and rooms are sold (`stay_options`: weekday price, Fri/Sat price, cleaning fee, same price for any number of guests up to 15). Full refund 7 days or more before check-in, nothing after. Payment is on Razorpay's own page (Payment Links), so no outside script or card data touches our site and the CSP stays as it is. Prices, coupons and refunds are always worked out on the server (`_shared/pricing.ts`). `create-booking` re-reads Airbnb's calendars, then holds the dates for 22 minutes (`stay_orders`, `hold_stay`); the pay link lasts 17. An order is only confirmed after asking Razorpay (`settle` in `_shared/orders.ts`), from the guest's `/booking?id=` page or the `razorpay-webhook`; `confirm_order` makes one booking however often it's called, and refunds a late payment if the dates have gone. If a calendar can't be read, nothing can be booked. `calendar-feed` gives Airbnb a dates-only calendar of direct bookings, behind a key. Orders can't be changed from a browser, even by hosts. Until the Razorpay secrets are set, `create-booking` makes a `requested` order instead (dates held 24 hours, no payment) and a host settles it through `manage-order`; such orders are `paid_by_hand` and refunded by hand. Contact details are cleared a day after an unpaid attempt and 6 months after check-out; amounts stay.
- **Coupons (decided 2026-12-25):** every visitor gets the coupon the host has put on the site (`coupons.on_site`, at most one) under a scratch card, and it is added to their booking. `site-coupon` returns only that coupon; other codes are never listed. `/offer?code=...` does the same for a private code. Unknown and paused codes give the same error, and wrong guesses are limited per address. `valid_from`/`valid_until` are the days a code can be used, not the stay. `coupon_claims` holds old claims from the Airbnb version and is no longer written to. Discord messages (secret `DISCORD_WEBHOOK_URL`) carry no guest names or contact details.
- **Listing site look and tour (decided 2027-01-01):** the listing site no longer follows the prototype's layout and type. It has bold capitals and rounded cards, set on `.site` in `site.css`, but keeps the original colours (limewash, red oxide, leaf; light and dark). No blue, and no always-dark version. The page opens with an arrival (gate, path, cottage), has a tap-to-explore tour (`Tour.tsx`), and doors that open on the booking form (`Doors.tsx`). Use only real photos (`app/public/img/site`), never generated views of the property. All motion is off when the visitor's device asks for reduced motion.
- **Tests:** browser tests run on the local Supabase (`DOCKER_HOST=unix:///var/run/docker.sock npx supabase start`, ports 553xx), never the live project. If the start fails on a missing `postgrest` image, delete `supabase/.temp/rest-version`.

---

## 1. Stack (fixed – do not substitute)

| Layer | Choice |
|---|---|
| Frontend | React + TypeScript + Vite (single-page app), React Router |
| Styling | Plain CSS / CSS modules ported from the prototype (no UI framework) |
| Hosting | **Cloudflare Pages** (deploy with `wrangler`) at `checkin.worlicottage.com` |
| Database | **Supabase** Postgres – project in **Mumbai (ap-south-1)** |
| Auth | Supabase Auth – email magic link, **hosts only**. Guests never log in. |
| File storage | Supabase Storage – **private** bucket `guest-ids` |
| Server logic | Supabase **Edge Functions** (Deno) for everything guests do |
| Scheduled jobs | `pg_cron` + `pg_net` calling an Edge Function daily |
| Package manager | npm |

Tooling: `npx supabase` (Supabase CLI) and `npx wrangler` (Cloudflare). Keep the whole thing in one repo:

```
/app                 Vite React app
/supabase
  /migrations        SQL migrations (schema, RLS, cron)
  /functions         Edge Functions
/reference           prototype (do not edit)
```

---

## 2. How the real flow works

1. Guest books on Airbnb (or directly).
2. Airbnb sends a **scheduled message** (set up manually by the host, not by this app) with the link `https://checkin.worlicottage.com`. The link is the same for everyone.
3. Guest opens the link → **Find your booking** screen: enters their **Airbnb confirmation code** (e.g. `HMABC12345`) and **last name**.
   - If the host has already added that booking → load it (dates, guest count).
   - If not → let the guest continue anyway; the booking is created with status `unmatched` for the host to confirm. Ask for check-in/check-out dates and number of adults in that case.
4. Guest completes the prototype's steps: **Your details → Guests & IDs → House rules (consent + typed signature) → Done**.
5. Host signs in to `/host` (magic link) and sees the dashboard from the prototype: bookings list, status, IDs per guest, WhatsApp reminder button, Form C alert, copy link.
6. WhatsApp reminders are **manual**: the button opens `https://wa.me/<phone>?text=<prefilled message>`. No WhatsApp API.
7. ID files are **deleted automatically 6 months after check-out**.

Booking statuses: `link_sent` → `in_progress` → `checked_in`; plus `unmatched` and `formc_due` / `formc_filed` for foreign guests (Form C must be filed with FRRO within 24 h of arrival).

---

## 3. Data model (Postgres)

Create via migrations. Use `uuid` PKs (`gen_random_uuid()`), `timestamptz`, and `created_at`/`updated_at` on every table.

- **hosts** – `id` (= `auth.users.id`), `name`, `email`, `role` (`owner` | `staff`)
- **bookings** – `id`, `confirmation_code` (unique, uppercase), `source` (`airbnb` | `direct`), `lead_last_name`, `check_in` (date), `check_out` (date), `adults` (int), `status`, `arrival_window`, `purpose`, `coming_from`, `notes`
- **guests** – `id`, `booking_id` → bookings, `full_name`, `is_lead` (bool), `nationality` (`indian` | `foreign`), `country`, `phone`, `email`, `home_address`
- **id_documents** – `id`, `guest_id` → guests, `doc_type` (`masked_aadhaar` | `passport` | `driving_licence` | `voter_id` | `passport_visa` | `oci_passport`), `side` (`front` | `back` | `passport_page` | `visa_page`), `storage_path`, `uploaded_at`, `delete_after` (date = check_out + 6 months), `deleted_at`
- **consents** – `id`, `booking_id`, `rules_accepted` (bool), `data_consent` (bool), `signed_name`, `signed_at`, `ip`, `user_agent`, `consent_text_version`
- **form_c** – `id`, `booking_id`, `due_at`, `filed_at`, `filed_by` → hosts
- **access_log** – `id`, `host_id`, `id_document_id`, `action` (`view`), `at`

### Row Level Security (mandatory, on every table)
- RLS **enabled on all tables**. The `anon` role gets **no** direct table access at all.
- Authenticated users who exist in `hosts` can `select/insert/update` bookings, guests, form_c, consents; `select` id_documents.
- Guests interact **only** through Edge Functions using the service-role key server-side. The service-role key must never reach the browser.

### Storage
- Bucket `guest-ids`, **private**, max 10 MB per file, allowed types `image/jpeg, image/png, image/heic, application/pdf`.
- Path: `{booking_id}/{guest_id}/{side}-{uuid}.{ext}`.
- Guests upload with **signed upload URLs** issued by an Edge Function.
- Hosts view with **signed download URLs valid 5 minutes**, issued by an Edge Function that also writes to `access_log`.

---

## 4. Edge Functions

All validate input (use `zod`), return JSON, set CORS for `https://checkin.worlicottage.com` and `http://localhost:5173`, and rate-limit by IP + confirmation code (simple table-based counter is fine: max 10 lookups / 10 min).

| Function | Who calls | Does |
|---|---|---|
| `lookup-booking` | guest | Match `confirmation_code` + `lead_last_name` (case-insensitive). Returns a short-lived **guest session token** (signed JWT, 2 h, scoped to that booking_id) + booking summary. If no match, creates an `unmatched` booking and returns a token for it. |
| `save-details` | guest (token) | Upserts lead guest details, arrival window, purpose, coming_from. |
| `save-guests` | guest (token) | Upserts guest rows (names, nationality, doc types). |
| `create-upload-url` | guest (token) | Returns a signed upload URL for one file; records the `id_documents` row with `delete_after`. |
| `submit-checkin` | guest (token) | Validates every adult has a name + required pages, stores consent, sets status `checked_in`, creates `form_c` row (due = check-in date 13:00 + 24 h) if any foreign guest. |
| `get-id-url` | host (auth) | Returns 5-minute signed download URL + logs access. |
| `purge-expired-ids` | pg_cron daily 02:00 IST | Deletes storage objects where `delete_after < today`, sets `deleted_at`, removes personal fields older than 6 months after check-out except what the law needs. |

---

## 5. Frontend routes

- `/` → Find your booking
- `/checkin/*` → the 4 prototype steps + done (keep the progress bar and the per-step photo panel; photos in `/app/public/img/` – extract them from the prototype's data URIs)
- `/host/login` → magic-link email form
- `/host` → dashboard (protected): stats row, bookings table, detail panel, "Add booking" form (confirmation code, last name, dates, adults, source, phone), "Confirm" action for `unmatched` bookings
- File inputs must keep `accept="image/*,application/pdf"` with **no `capture` attribute** so guests can choose camera **or** gallery/PDF. Hint text: "Take a photo or upload a file".
- Compress images client-side to max 2000 px long edge before upload (browser-image-compression).
- Mobile-first; test at 375 px width. Respect dark mode as the prototype does.

---

## 6. Environment & secrets

`.env.example` (commit) and `.env.local` (git-ignored):
```
VITE_SUPABASE_URL=
VITE_SUPABASE_ANON_KEY=
VITE_SITE_URL=https://checkin.worlicottage.com
```
Edge Function secrets (set with `npx supabase secrets set`, never committed): `SERVICE_ROLE_KEY`, `GUEST_TOKEN_SECRET`, `SITE_URL`.
Cloudflare Pages env vars: the three `VITE_` values.

Never commit real keys, real guest data, or real ID images. Use only fake test data (e.g. "Test Guest", confirmation code `HMTEST0001`).

---

## 7. Phases

**Phase 0 – Setup (ask me for accounts)**
- `git init`, scaffold Vite React TS app in `/app`, `npx supabase init`.
- Ask me to: create the Supabase project in **Mumbai**, give you the project ref, URL and anon key; run `npx supabase login` and `npx wrangler login` myself.
- Check: `npm run dev` serves a blank app; `npx supabase link` works.

**Phase 1 – Database & security**
- Migrations for all tables, RLS policies, storage bucket + policies, `pg_cron`/`pg_net` extensions.
- Seed file with 3 fake bookings (one Indian group, one foreign couple, one not started).
- Check: `npx supabase db push`; write SQL tests (or a script) proving the anon key cannot read any table or file.

**Phase 2 – Edge Functions**
- All functions in section 4, with zod validation and rate limiting.
- Check: deploy with `npx supabase functions deploy`; curl each function with good and bad input and show me the results.

**Phase 3 – Guest flow**
- Port the prototype's guest screens to React, wired to the functions. Real uploads with progress, retry and validation messages from the prototype.
- Check: complete a full check-in locally on a 375 px viewport (Playwright), including a foreign guest; confirm files land in the private bucket.

**Phase 4 – Host dashboard**
- Magic-link login, dashboard from the prototype, add/confirm bookings, view IDs (signed URL), WhatsApp `wa.me` reminder, mark Form C filed, copy link.
- Check: Playwright test of login (use Supabase local inbucket for the email), viewing an ID, and that a non-host account sees nothing.

**Phase 5 – Retention & privacy**
- `purge-expired-ids` + cron schedule; privacy notice page linked from the consent box (content from the prototype's "How we handle your data").
- Check: set a test document's `delete_after` to yesterday, run the function, show the file is gone.

**Phase 6 – Deploy**
- `npx wrangler pages project create worli-checkin`, build and `npx wrangler pages deploy app/dist`.
- SPA fallback (`_redirects`: `/* /index.html 200`) and security headers (`_headers`: CSP, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, HSTS).
- Tell me the exact DNS record to add for `checkin.worlicottage.com` and the Supabase Auth redirect URL to whitelist.
- Check: production URL loads on mobile; full check-in works end to end with test data.

---

## 8. Rules

- Ask before: deleting data, changing the stack, adding paid services, or anything touching real guest data.
- Keep commits small, one per meaningful step, with clear messages.
- Accessibility: labels on every input, visible focus, works with keyboard, 4.5:1 contrast.
- No analytics, trackers or third-party scripts.
- Write a `README.md` at the end: setup, env vars, deploy, and how the host adds a booking.
