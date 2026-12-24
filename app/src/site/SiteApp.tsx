import { useEffect, useMemo, useState } from 'react'
import { callFunction } from '../lib/api'
import { addDays, nightsBetween, shortDate, todayIST } from '../lib/dates'
import { Calendar } from './Calendar'
import { CouponForm } from './CouponForm'
import { Gift } from './Gift'
import { airbnbLink, type Availability, CONTACT, isFree, stayOptions, takenNights, useMounted } from './stay'
import './site.css'

// [file, caption, alt, width, height]: sizes stop the page jumping while photos load.
const gallery: [string, string, string, number, number][] = [
  ['hall', 'The main hall', 'The main hall with chandeliers and high ceilings', 501, 1100],
  ['dining', 'Long table dining', 'A long teak dining table', 1100, 500],
  ['bedroom', 'Bedrooms under a tiled roof', 'A bedroom under a sloping tiled roof', 500, 1100],
  ['courtyard', 'The courtyard', 'Courtyard wall with a motorcycle mural', 1100, 500],
  ['hut', 'The thatched hut', 'A thatched hut in the garden', 1100, 501],
  ['grounds', 'Room to roam', 'Open grounds with trees', 1100, 501],
  ['gate', 'The front gate', 'The front gate of the farm', 1100, 500],
  ['cat', 'The resident cat', 'A tabby cat lounging', 501, 1100],
]

const facts = [['5', 'bedrooms'], ['5', 'king beds'], ['6', 'bathrooms'], ['15', 'guests']]

const faqs: [string, string][] = [
  ['How far is Worli Cottage from Bangalore?',
    "About 100 km. We're in Sidlakona, Karnataka, an easy weekend drive from the city. We share exact directions after you book."],
  ['Can we book a single room, or only the whole home?',
    'Both. Book the whole 5-bedroom home for up to 15 guests, or a single room if it\'s just the two of you.'],
  ['Is it really a working farm?',
    'Yes. The cottage sits within Worli Dairy, a working dairy farm. Guests can join the morning rounds and meet the cows and calves.'],
  ['Do you serve breakfast?',
    'We serve a farm-to-table breakfast made with fresh milk, curd and butter from the farm.'],
  ['Are pets allowed?', 'Yes, pets are welcome.'],
  ['How do I book?',
    'Pick your dates on this page and continue to Airbnb, where you confirm and pay. Your dates and number of guests carry over.'],
  ['Can we host a workshop, dinner or retreat at Worli?',
    "Yes. We welcome chefs, facilitators, artists and small communities. Get in touch and tell us what you have in mind."],
]

const amenities = ['Full kitchen', 'Wi-Fi', 'Air conditioning', 'Washing machine & dryer', 'TV', 'Pets welcome',
  'Courtyard, lawns & outdoor seating', 'Farm-to-table breakfast']

type SiteCoupon = { code: string; discount_percent: number }
type Load = { state: 'loading' } | { state: 'ready'; data: Availability } | { state: 'failed' }

export default function SiteApp() {
  const today = todayIST()
  const [load, setLoad] = useState<Load>({ state: 'loading' })
  // The coupon every visitor gets, if the host has put one on the site.
  const [coupon, setCoupon] = useState<SiteCoupon | null>(null)
  const [checkIn, setCheckIn] = useState<string | null>(null)
  const [checkOut, setCheckOut] = useState<string | null>(null)
  const [adults, setAdults] = useState(2)
  const [listing, setListing] = useState<string | null>(null)
  // The page is written into the HTML at build time, when "today" is a different day. The calendar
  // depends on today, so it only appears once the page is running in the visitor's browser.
  const mounted = useMounted()

  useEffect(() => {
    callFunction<Availability>('availability', {})
      .then((data) => setLoad({ state: 'ready', data }))
      .catch(() => setLoad({ state: 'failed' }))
    // Without it the page still works, with the plain coupon form.
    callFunction<{ coupon: SiteCoupon | null }>('site-coupon', {}).then((r) => setCoupon(r.coupon), () => {})
  }, [])

  const live = load.state === 'ready' && load.data.live
  const options = useMemo(() => stayOptions(load.state === 'ready' ? load.data : null), [load])
  const option = options.find((o) => o.listing === listing) ?? options[0]
  const taken = useMemo(() => takenNights(option.blocked), [option])
  // Coupons are for the whole home, whatever is chosen above.
  const homeTaken = useMemo(() => takenNights(options[0].blocked), [options])
  const lastDay = load.state === 'ready' ? load.data.to : addDays(today, 365)
  const nights = checkIn && checkOut ? nightsBetween(checkIn, checkOut) : 0
  const ready = !!checkIn && !!checkOut && isFree(checkIn, checkOut, taken)
  const guests = Math.min(adults, option.guests)
  const bookUrl = airbnbLink(option.listing, ready ? checkIn : null, ready ? checkOut : null, guests)

  function choose(next: string) {
    setListing(next)
    const nextTaken = takenNights((options.find((o) => o.listing === next) ?? options[0]).blocked)
    // Keep the dates only if they're still free for the new choice.
    if (checkIn && (nextTaken.has(checkIn) || (checkOut && !isFree(checkIn, checkOut, nextTaken)))) {
      setCheckIn(null)
      setCheckOut(null)
    }
  }

  const couponStay = { checkIn, checkOut, guests, isTaken: (from: string, to: string) => !isFree(from, to, homeTaken) }

  return (
    <div className="site">
      <a className="skip" href="#main">Skip to content</a>
      <header className="s-top wrap">
        <a className="s-brand" href="#top">Worli Cottage</a>
        <nav aria-label="Sections">
          <a href="#stay">The stay</a>
          <a href="#farm">The farm</a>
          <a href="#dates">Dates</a>
          <a href="#gather">Gatherings</a>
        </nav>
        <a className="btn btn-primary btn-sm" href={bookUrl} target="_blank" rel="noopener">Book on Airbnb</a>
      </header>

      <main id="main">
        <section className="s-hero" id="top">
          <img src="/img/cottages.jpg" alt="Worli Cottage's tiled A-frame roofs and lawn, with palms and a thatched hut"
            width={1100} height={501} fetchPriority="high" />
          <div className="s-hero-text wrap">
            <p className="eyebrow s-eyebrow">Farm stay near Bangalore · Sidlakona, Karnataka</p>
            <h1>Wake up on a working dairy farm.</h1>
            <p className="s-hero-lede">A farm stay with five bedrooms, a courtyard, open lawns and breakfast made with milk from our own herd. Book a single room, or the whole home for up to 15.</p>
            <div className="s-cta">
              <a className="btn btn-primary" href="#dates">Check dates</a>
              {coupon && <a className="btn s-btn-light" href="#coupon">🎁 Get your coupon</a>}
              <a className="btn s-btn-light" href={airbnbLink()} target="_blank" rel="noopener">View on Airbnb</a>
            </div>
          </div>
        </section>

        <ul className="s-facts wrap" aria-label="At a glance">
          {facts.map(([n, label]) => <li key={label}><b>{n}</b><span>{label}</span></li>)}
          <li><b>1</b><span>working dairy farm</span></li>
        </ul>

        <section className="s-section wrap" id="coupon" aria-labelledby="coupon-h">
          <div className="s-head">
            <p className="eyebrow">{coupon ? 'A gift for you' : 'Coupon'}</p>
            <h2 id="coupon-h" className="s-h2">{coupon ? 'Scratch to get your coupon' : 'Have a coupon?'}</h2>
            <p className="lede">{coupon
              ? "Reveal your discount on the whole home, choose your dates and message us on Airbnb. We'll reply with your special price."
              : "Enter your code and dates. We'll give you a message to send the host on Airbnb, who replies with your special offer for the whole home."}</p>
          </div>
          {mounted && (coupon
            ? <Gift heading="h3" code={coupon.code} percent={coupon.discount_percent} {...couponStay} />
            : <CouponForm {...couponStay} />)}
          {coupon && <p className="hint">Have a different code? <a href="/offer">Enter it here</a></p>}
        </section>

        <section className="s-section wrap" id="stay" aria-labelledby="stay-h">
          <div className="s-head">
            <p className="eyebrow">The stay</p>
            <h2 id="stay-h" className="s-h2">A room for two, or the whole place</h2>
            <p className="lede">Come as a couple and take one of our five rooms, or book the whole home and have the rooms, hall, kitchen, courtyard and lawns to yourselves. The whole home suits family weekends, friends' getaways, birthdays and small team offsites.</p>
          </div>
          <div className="s-gallery">
            {gallery.map(([file, caption, alt, width, height]) => (
              <figure key={file} className={`g-${file}`}>
                <img src={`/img/${file}.jpg`} alt={alt} width={width} height={height} loading="lazy" />
                <figcaption>{caption}</figcaption>
              </figure>
            ))}
          </div>
          <ul className="s-amen" aria-label="Amenities">
            {amenities.map((a) => <li key={a}><span className="tick" aria-hidden="true">✓</span>{a}</li>)}
          </ul>
        </section>

        <section className="s-section s-farm" id="farm" aria-labelledby="farm-h">
          <div className="wrap s-split">
            <div className="s-head">
              <p className="eyebrow">The farm</p>
              <h2 id="farm-h" className="s-h2">A real dairy, right outside your door</h2>
              <p className="lede">The cottage sits within Worli Dairy, a working dairy farm. Mornings start with the herd. Join the rounds, meet the cows and calves, and sit down to a farm-to-table breakfast made with fresh milk, curd and butter from the farm.</p>
              <p className="lede">Kids love it. Grown-ups tend to love it more.</p>
            </div>
            <img className="s-farm-img" src="/img/grounds.jpg" alt="The farm's open grounds under tall trees"
              width={1100} height={501} loading="lazy" />
          </div>
        </section>

        <section className="s-section wrap" id="dates" aria-labelledby="dates-h">
          <div className="s-head">
            <p className="eyebrow">Availability</p>
            <h2 id="dates-h" className="s-h2">Pick your dates</h2>
            <p className="lede">{options.length > 1 ? 'Choose the whole home or a room, pick' : 'Pick'} your days, then confirm and pay on Airbnb. Your dates and guests carry over.</p>
          </div>
          {options.length > 1 && (
            <fieldset className="s-options">
              <legend className="sr-only">What would you like to book?</legend>
              {options.map((o) => (
                <label key={o.listing} className="s-option">
                  <input type="radio" name="stay" value={o.listing} checked={o.listing === option.listing}
                    onChange={() => choose(o.listing)} />
                  <span><b>{o.name}</b><small>Up to {o.guests} guests</small></span>
                </label>
              ))}
            </fieldset>
          )}
          <div className="s-book">
            <div className="s-cal-wrap">
              {load.state === 'loading' && <p className="hint" role="status">Loading availability…</p>}
              {load.state !== 'loading' && !live && (
                <p className="note" role="status"><strong>Live availability isn't loading right now.</strong>
                  <span>You can still pick dates; Airbnb will confirm whether they're free.</span></p>
              )}
              {mounted
                ? <Calendar today={today} lastDay={lastDay} taken={taken} checkIn={checkIn} checkOut={checkOut}
                    onChange={(a, b) => { setCheckIn(a); setCheckOut(b) }} />
                : <div className="cal cal-placeholder" aria-hidden="true" />}
            </div>
            <aside className="s-summary" aria-label="Your stay">
              <p className="s-choice">{option.name}</p>
              <dl className="booking">
                <div><dt>Check-in</dt><dd>{checkIn ? shortDate(checkIn) : 'Add date'}</dd></div>
                <div><dt>Check-out</dt><dd>{checkOut ? shortDate(checkOut) : 'Add date'}</dd></div>
                <div><dt>Nights</dt><dd>{nights || '–'}</dd></div>
              </dl>
              <div className="field">
                <label htmlFor="adults">Guests</label>
                <select id="adults" value={guests} onChange={(e) => setAdults(Number(e.target.value))}>
                  {Array.from({ length: option.guests }, (_, i) => i + 1).map((n) => (
                    <option key={n} value={n}>{n} {n === 1 ? 'guest' : 'guests'}</option>
                  ))}
                </select>
              </div>
              <p className="hint" aria-live="polite">
                {!checkIn ? 'Tap a day to choose check-in.' : !checkOut ? 'Now choose your check-out day.' : `${nights} ${nights === 1 ? 'night' : 'nights'} selected.`}
              </p>
              <a className="btn btn-primary s-book-btn" href={bookUrl} target="_blank" rel="noopener">
                {ready ? 'Continue to Airbnb' : 'Book on Airbnb'}
              </a>
              {(checkIn || checkOut) && (
                <button type="button" className="linkbtn" onClick={() => { setCheckIn(null); setCheckOut(null) }}>Clear dates</button>
              )}
              <p className="hint">Prices, minimum stay and final availability are shown on Airbnb.</p>
            </aside>
          </div>
        </section>

        <section className="s-section s-gather" id="gather" aria-labelledby="gather-h">
          <div className="wrap s-head">
            <p className="eyebrow">Gatherings</p>
            <h2 id="gather-h" className="s-h2">Host something at Worli</h2>
            <p className="lede">We're opening the farm to chefs, potters, yoga teachers, musicians, gardeners, photographers and small communities from in and around Bangalore. Bring an idea for a workshop, a long-table dinner, an evening or a weekend retreat. We bring the space, the stay, the food and the logistics.</p>
            <div className="s-cta">
              {CONTACT.whatsapp
                ? <a className="btn btn-primary" href={`https://wa.me/${CONTACT.whatsapp}?text=${encodeURIComponent("Hi! I'd like to host something at Worli Cottage.")}`} target="_blank" rel="noopener">Message us on WhatsApp</a>
                : <a className="btn btn-primary" href={airbnbLink()} target="_blank" rel="noopener">Message us on Airbnb</a>}
              {CONTACT.instagram && <a className="btn btn-line" href={`https://instagram.com/${CONTACT.instagram}`} target="_blank" rel="noopener">@{CONTACT.instagram}</a>}
            </div>
          </div>
        </section>

        <section className="s-section wrap" id="where" aria-labelledby="where-h">
          <div className="s-split">
            <div className="s-head">
              <p className="eyebrow">Getting here</p>
              <h2 id="where-h" className="s-h2">Sidlakona, about 100 km from Bangalore</h2>
              <p className="lede">An easy weekend drive. Leave early to beat the city traffic and you'll be at the farm by breakfast. We share exact directions after you book.</p>
            </div>
            <ul className="s-good">
              <li><b>Good to know</b></li>
              <li>Book a single room, or the whole home for up to 15 guests.</li>
              <li>Pets are welcome.</li>
              <li>There are security cameras on the outside of the property.</li>
              <li>Pack old shoes for the farm and a shawl for cool mornings.</li>
            </ul>
          </div>
        </section>
        <section className="s-section wrap" id="faq" aria-labelledby="faq-h">
          <div className="s-head">
            <p className="eyebrow">Questions</p>
            <h2 id="faq-h" className="s-h2">Questions guests ask</h2>
          </div>
          <div className="s-faq">
            {faqs.map(([q, a]) => (
              <details key={q}>
                <summary>{q}</summary>
                <p>{a}</p>
              </details>
            ))}
          </div>
        </section>
      </main>

      <footer className="s-foot wrap">
        <span>© Worli Cottage, Sidlakona</span>
        <a href="https://checkin.worlicottage.com">Guest check-in</a>
        <a href={airbnbLink()} target="_blank" rel="noopener">Airbnb listing</a>
      </footer>
    </div>
  )
}
