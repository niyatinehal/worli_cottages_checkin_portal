import { useCallback, useEffect, useState } from 'react'
import { callFunction } from '../lib/api'
import { todayIST } from '../lib/dates'
import { Booking } from './Booking'
import { Gift } from './Gift'
import { type Availability, codeInLink, CONTACT, useMounted } from './stay'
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
    'Pick your dates on this page, add a coupon if you have one, and pay securely with Razorpay. Your booking is confirmed straight away.'],
  ['Can I cancel?',
    "Yes. Cancel 7 days or more before check-in for a full refund. After that, the booking can't be refunded."],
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
  // The coupon on the guest's booking. One in the link (from a shared /offer page) is used straight away.
  const [code, setCode] = useState<string>()
  // The page is written into the HTML at build time, when "today" is a different day. The calendar
  // depends on today, so it only appears once the page is running in the visitor's browser.
  const mounted = useMounted()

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
          <a href="#stay">The stay</a>
          <a href="#farm">The farm</a>
          <a href="#dates">Dates</a>
          <a href="#gather">Gatherings</a>
        </nav>
        <a className="btn btn-primary btn-sm" href="#dates">Book now</a>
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
            </div>
          </div>
        </section>

        <ul className="s-facts wrap" aria-label="At a glance">
          {facts.map(([n, label]) => <li key={label}><b>{n}</b><span>{label}</span></li>)}
          <li><b>1</b><span>working dairy farm</span></li>
        </ul>

        {coupon && (
          <section className="s-section wrap" id="coupon" aria-labelledby="coupon-h">
            <div className="s-head">
              <p className="eyebrow">A gift for you</p>
              <h2 id="coupon-h" className="s-h2">Scratch to get your coupon</h2>
              <p className="lede">Reveal your discount, choose your dates and see your new price before you pay.</p>
            </div>
            <Gift heading="h3" code={coupon.code} percent={coupon.discount_percent} href="#dates" onReveal={() => setCode(coupon.code)} />
          </section>
        )}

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
            <p className="lede">Choose your days, see the full price and book here. You pay securely with Razorpay.</p>
          </div>
          {!mounted || load.state === 'loading' ? <><p className="hint" role="status">Loading availability…</p><div className="cal cal-placeholder" aria-hidden="true" /></>
            : open ? <Booking data={load.data} today={today} code={code ?? codeInLink()} onCode={setCode} onStale={loadDates} />
              : <div className="note" role="status">{load.state === 'ready' && load.data.live
                ? <><strong>Online booking opens soon.</strong><span>Please check back in a little while.</span></>
                : <><strong>We can't check our calendar right now.</strong><span>Please try again in a few minutes. <button type="button" className="linkbtn" onClick={() => { setLoad({ state: 'loading' }); void loadDates() }}>Try again</button></span></>}</div>}
        </section>

        <section className="s-section s-gather" id="gather" aria-labelledby="gather-h">
          <div className="wrap s-head">
            <p className="eyebrow">Gatherings</p>
            <h2 id="gather-h" className="s-h2">Host something at Worli</h2>
            <p className="lede">We're opening the farm to chefs, potters, yoga teachers, musicians, gardeners, photographers and small communities from in and around Bangalore. Bring an idea for a workshop, a long-table dinner, an evening or a weekend retreat. We bring the space, the stay, the food and the logistics.</p>
            <div className="s-cta">
              {CONTACT.whatsapp && <a className="btn btn-primary" href={`https://wa.me/${CONTACT.whatsapp}?text=${encodeURIComponent("Hi! I'd like to host something at Worli Cottage.")}`} target="_blank" rel="noopener">Message us on WhatsApp</a>}
              {CONTACT.email && <a className="btn btn-line" href={`mailto:${CONTACT.email}?subject=${encodeURIComponent('Hosting something at Worli Cottage')}`}>Email us</a>}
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
        <a href="/terms">Terms, refunds and privacy</a>
      </footer>
    </div>
  )
}
