import { useCallback, useEffect, useState } from 'react'
import { callFunction } from '../lib/api'
import { todayIST } from '../lib/dates'
import { Booking } from './Booking'
import { Doors } from './Doors'
import { Gift } from './Gift'
import { Photo } from './Photo'
import { HERO_SIZES, HERO_SRCSET } from './seo'
import { type Availability, codeInLink, CONTACT, useMounted } from './stay'
import { Explore, places, Tour } from './Tour'
import './site.css'

// Where each photo sits is set by .g-<id> in site.css.
const gallery = ['hall', 'dining', 'bedroom', 'living', 'bathroom', 'courtyard', 'path', 'firepit', 'cat', 'hut', 'gate', 'lounge']
  .map((id) => places.find((p) => p.id === id)!)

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
    'Pick your dates on this page, add a coupon if you have one, and enter your details. Your booking is confirmed once you have paid.'],
  ['Can I cancel?',
    "Yes. Cancel 7 days or more before check-in for a full refund. After that, the booking can't be refunded."],
  ['Can we host a workshop, dinner or retreat at Worli?',
    "Yes. We welcome chefs, facilitators, artists and small communities. Get in touch and tell us what you have in mind."],
]

const amenities: [string, string][] = [['🍳', 'Full kitchen'], ['📶', 'Wi-Fi'], ['❄️', 'Air conditioning'], ['🧺', 'Washing machine & dryer'],
  ['📺', 'TV'], ['🐾', 'Pets welcome'], ['🌳', 'Courtyard, lawns & outdoor seating'], ['🥛', 'Farm-to-table breakfast']]

const steps: [string, string][] = [
  ['Pick your dates', 'Choose the whole home or a single room, then tap your days on the calendar.'],
  ['See your full price', 'Add a coupon if you have one. The total updates before you book.'],
  ['Book your stay', "Enter your details here. Your booking is confirmed once you've paid."],
]

type SiteCoupon = { code: string; discount_percent: number }
type Load = { state: 'loading' } | { state: 'ready'; data: Availability } | { state: 'failed' }

export default function SiteApp() {
  const today = todayIST()
  const [load, setLoad] = useState<Load>({ state: 'loading' })
  // The coupon every visitor gets, if the host has put one on the site.
  const [coupon, setCoupon] = useState<SiteCoupon | null>(null)
  // The coupon on the guest's booking. One in the link (from a shared /offer page) is used straight away.
  const [code, setCode] = useState<string>()
  // The page is written into the HTML at build time, when "today" is a different day. The calendar
  // depends on today, so it only appears once the page is running in the visitor's browser.
  const mounted = useMounted()
  // The place open in the tour.
  const [place, setPlace] = useState<string | null>(null)

  const loadDates = useCallback(() => callFunction<Availability>('availability', {})
    .then((data) => setLoad({ state: 'ready', data }))
    .catch(() => setLoad({ state: 'failed' })), [])
  useEffect(() => {
    void loadDates()
    callFunction<{ coupon: SiteCoupon | null }>('site-coupon', {}).then((r) => setCoupon(r.coupon), () => {})
  }, [loadDates])

  const open = load.state === 'ready' && load.data.live && !!load.data.options?.length

  return (
    <div className="site">
      <a className="skip" href="#main">Skip to content</a>
      <header className="s-top wrap">
        <a className="s-brand" href="#top">Worli Cottage</a>
        <nav aria-label="Sections">
          <a href="#explore">Look around</a>
          <a href="#stay">The stay</a>
          <a href="#farm">The farm</a>
          <a href="#dates">Dates</a>
          <a href="#gather">Gatherings</a>
        </nav>
        <a className="btn btn-primary btn-sm" href="#dates">Book now</a>
      </header>

      <main id="main">
        <section className="s-hero" id="top">
          <img src="/img/site/cover-2200.webp" srcSet={HERO_SRCSET} sizes={HERO_SIZES}
            alt="Worli Cottage's tiled A-frame roofs and lawn, with palms and a fire pit" width={2200} height={1002} fetchPriority="high" />
          {/* The arrival: through the gate and up the path, then the cottage. Plays once and is skipped for reduced motion. */}
          <img className="s-arrive s-arrive-path" src="/img/site/arrive-path-1600.webp" alt="" width={1600} height={996} />
          <img className="s-arrive s-arrive-gate" src="/img/site/gate-1400.webp" alt="" width={1400} height={636} />
          <div className="s-hero-text wrap">
            <p className="eyebrow s-eyebrow">Farm stay near Bangalore · Sidlakona, Karnataka</p>
            <h1><small>Wake up on a</small> <b>working</b> <span>dairy farm.</span></h1>
            <p className="s-hero-lede">A farm stay with five bedrooms, a courtyard, open lawns and breakfast made with milk from our own herd. Book a single room, or the whole home for up to 15.</p>
            <div className="s-cta">
              <a className="btn btn-primary" href="#dates">Check dates</a>
              <a className="btn s-btn-light" href="#explore">Look around</a>
              {coupon && <a className="btn s-btn-light" href="#coupon">🎁 Get your coupon</a>}
            </div>
          </div>
        </section>

        <ul className="s-facts wrap" aria-label="At a glance">
          {facts.map(([n, label]) => <li key={label}><b>{n}</b><span>{label}</span></li>)}
          <li><b>1</b><span>working dairy farm</span></li>
        </ul>

        <section className="s-section wrap" id="explore" aria-labelledby="explore-h">
          <div className="s-head">
            <p className="eyebrow">Look around</p>
            <h2 id="explore-h" className="s-h2">Walk around <span>before you book</span></h2>
            <p className="lede">Tap a spot to go there, then wander from place to place.<span className="t-drag"> Drag the photo sideways to see more.</span></p>
          </div>
          <Explore onOpen={setPlace} />
        </section>

        {coupon && (
          <section className="s-section wrap" id="coupon" aria-labelledby="coupon-h">
            <div className="s-head">
              <p className="eyebrow">A gift for you</p>
              <h2 id="coupon-h" className="s-h2">Scratch to get <span>your coupon</span></h2>
              <p className="lede">Reveal your discount, choose your dates and see your new price before you pay.</p>
            </div>
            <Gift heading="h3" code={coupon.code} percent={coupon.discount_percent} href="#dates" onReveal={() => setCode(coupon.code)} />
          </section>
        )}

        <section className="s-section wrap" id="stay" aria-labelledby="stay-h">
          <div className="s-head">
            <p className="eyebrow">The stay</p>
            <h2 id="stay-h" className="s-h2">A room for two, <span>or the whole place</span></h2>
            <p className="lede">Come as a couple and take one of our five rooms, or book the whole home and have the rooms, hall, kitchen, courtyard and lawns to yourselves. The whole home suits family weekends, friends' getaways, birthdays and small team offsites.</p>
          </div>
          <div className="s-gallery">
            {gallery.map(({ id, name, alt, shape }) => (
              <figure key={id} className={`g-${id}`}>
                <Photo name={id} alt={alt} shape={shape} sizes={shape === 'wide' ? '(max-width:900px) 100vw, 600px' : '(max-width:900px) 50vw, 300px'} />
                <figcaption><button type="button" onClick={() => setPlace(id)}><span className="sr-only">Look at </span>{name}</button></figcaption>
              </figure>
            ))}
          </div>
          <ul className="s-amen" aria-label="Amenities">
            {amenities.map(([icon, a]) => <li key={a}><span className="s-icon" aria-hidden="true">{icon}</span>{a}</li>)}
          </ul>
        </section>

        <section className="s-section s-farm" id="farm" aria-labelledby="farm-h">
          <div className="wrap s-split">
            <div className="s-head">
              <p className="eyebrow">The farm</p>
              <h2 id="farm-h" className="s-h2">A real dairy, <span>right outside your door</span></h2>
              <p className="lede">The cottage sits within Worli Dairy, a working dairy farm. Mornings start with the herd. Join the rounds, meet the cows and calves, and sit down to a farm-to-table breakfast made with fresh milk, curd and butter from the farm.</p>
              <p className="lede">Kids love it. Grown-ups tend to love it more.</p>
            </div>
            <Photo className="s-farm-img" name="grounds" alt="The farm's open grounds under tall trees" sizes="(max-width:900px) 180vw, 900px" />
          </div>
        </section>

        <section className="s-section wrap" id="how" aria-labelledby="how-h">
          <div className="s-head">
            <p className="eyebrow">How it works</p>
            <h2 id="how-h" className="s-h2">3 steps. <span>That's it.</span></h2>
          </div>
          <ol className="s-steps">
            {steps.map(([title, text]) => <li key={title}><div><h3>{title}</h3><p>{text}</p></div></li>)}
          </ol>
        </section>

        <section className="s-section wrap" id="dates" aria-labelledby="dates-h">
          <div className="s-head">
            <p className="eyebrow">Availability</p>
            <h2 id="dates-h" className="s-h2">Pick <span>your dates</span></h2>
            <p className="lede">Choose your days, see the full price and book here.</p>
          </div>
          {!mounted || load.state === 'loading' ? <><p className="hint" role="status">Loading availability…</p><div className="cal cal-placeholder" aria-hidden="true" /></>
            : open ? <Doors><Booking data={load.data} today={today} code={code ?? codeInLink()} onCode={setCode} onStale={loadDates} /></Doors>
              : <div className="note" role="status">{load.state === 'ready' && load.data.live
                ? <><strong>Online booking opens soon.</strong><span>Please check back in a little while.</span></>
                : <><strong>We can't check our calendar right now.</strong><span>Please try again in a few minutes. <button type="button" className="linkbtn" onClick={() => { setLoad({ state: 'loading' }); void loadDates() }}>Try again</button></span></>}</div>}
        </section>

        <section className="s-section s-gather" id="gather" aria-labelledby="gather-h">
          <div className="wrap s-split">
            <div className="s-head">
            <p className="eyebrow">Gatherings</p>
            <h2 id="gather-h" className="s-h2">Host something <span>at Worli</span></h2>
            <p className="lede">We're opening the farm to chefs, potters, yoga teachers, musicians, gardeners, photographers and small communities from in and around Bangalore. Bring an idea for a workshop, a long-table dinner, an evening or a weekend retreat. We bring the space, the stay, the food and the logistics.</p>
            <div className="s-cta">
              {CONTACT.whatsapp && <a className="btn btn-primary" href={`https://wa.me/${CONTACT.whatsapp}?text=${encodeURIComponent("Hi! I'd like to host something at Worli Cottage.")}`} target="_blank" rel="noopener">Message us on WhatsApp</a>}
              {CONTACT.email && <a className="btn btn-line" href={`mailto:${CONTACT.email}?subject=${encodeURIComponent('Hosting something at Worli Cottage')}`}>Email us</a>}
              {CONTACT.instagram && <a className="btn btn-line" href={`https://instagram.com/${CONTACT.instagram}`} target="_blank" rel="noopener">@{CONTACT.instagram}</a>}
            </div>
          </div>
            <Photo className="s-farm-img" name="exterior" alt="The cottage and its lawn on a bright day" sizes="(max-width:900px) 180vw, 900px" />
          </div>
        </section>

        <section className="s-section wrap" id="where" aria-labelledby="where-h">
          <div className="s-split">
            <div className="s-head">
              <p className="eyebrow">Getting here</p>
              <h2 id="where-h" className="s-h2">Sidlakona, <span>about 100 km from Bangalore</span></h2>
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
            <h2 id="faq-h" className="s-h2">Questions <span>guests ask</span></h2>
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
      <Tour at={place} onMove={setPlace} onClose={() => setPlace(null)} />

      <footer className="s-foot wrap">
        <span>© Worli Cottage, Sidlakona</span>
        <a href="https://checkin.worlicottage.com">Guest check-in</a>
        <a href="/terms">Terms, refunds and privacy</a>
      </footer>
    </div>
  )
}
