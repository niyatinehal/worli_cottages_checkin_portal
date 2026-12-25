import { useCallback, useEffect, useState } from 'react'
import { useToast } from '../components/Toast'
import { messageOf } from '../lib/api'
import { dateRange } from '../lib/dates'
import { CopyButton } from './CopyButton'
import { OptionForm } from './OptionForm'
import { calendarLinks, canRefund, loadWebsite, orderLabels, refundOrder, rupees, settleOrder, type Order, type StayOption } from './website'

/** Bookings paid for on the website, and what is on sale there. */
export function WebsiteTab() {
  const [data, setData] = useState<Awaited<ReturnType<typeof loadWebsite>>>()
  const [failed, setFailed] = useState(false)
  const [editing, setEditing] = useState<StayOption>()
  const [links, setLinks] = useState<Record<string, string>>()
  const toast = useToast()
  const refresh = useCallback(() => loadWebsite().then((d) => { setData(d); setFailed(false) }, () => setFailed(true)), [])
  useEffect(() => {
    void refresh()
    const onVisible = () => { if (document.visibilityState === 'visible') void refresh() }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [refresh])

  if (!data) return failed
    ? <p className="err" role="alert">Couldn't load this. <button type="button" className="linkbtn" onClick={refresh}>Try again</button></p>
    : <p className="hint">Loading…</p>
  return <>
    {failed && <p className="err" role="alert">Couldn't refresh. <button type="button" className="linkbtn" onClick={refresh}>Try again</button></p>}
    <section className="stack" aria-labelledby="orders-h">
      <h2 id="orders-h" className="h2">Bookings from the website</h2>
      {data.orders.length === 0 && <p className="hint">None yet. They appear here once a guest pays, and under Upcoming for check-in.</p>}
      <ul className="cards">{data.orders.map((o) => <OrderCard key={o.id} order={o} onDone={(m) => { toast(m); void refresh() }} />)}</ul>
    </section>

    <section className="stack" aria-labelledby="sale-h">
      <h2 id="sale-h" className="h2">Prices</h2>
      <p className="hint">What guests can book and pay for on the website.</p>
      <ul className="cards">
        {data.options.map((o) => (
          <li className="card" key={o.id} aria-label={o.name}>
            <div className="row between"><b>{o.name}</b><span className={`pill ${o.active ? 'p-ok' : 'p-mute'}`}>{o.active ? 'On sale' : 'Not on sale'}</span></div>
            <p>{o.weekday_price && o.weekend_price ? `${rupees(o.weekday_price)} a night, ${rupees(o.weekend_price)} on Fridays and Saturdays` : 'No prices yet'}</p>
            <p className="hint">Up to {o.max_guests} guests{o.cleaning_fee > 0 && ` · ${rupees(o.cleaning_fee)} cleaning fee`}{!o.listing && ' · Airbnb listing number missing'}</p>
            <div className="row">
              <button type="button" className="btn btn-line btn-sm" aria-label={`Edit ${o.name}`} onClick={() => setEditing(o)}>Edit</button>
              {links && <CopyButton text={links[o.id]} label="Copy calendar link" />}
            </div>
          </li>
        ))}
      </ul>
    </section>

    <section className="stack" aria-labelledby="cal-h">
      <h2 id="cal-h" className="h2">Block website bookings on Airbnb</h2>
      <p>Do this once for each listing you sell here, or the same dates can be booked twice.</p>
      <ol className="how-to">
        <li>Tap the button below, then copy the calendar link next to the listing's price.</li>
        <li>On Airbnb, open that listing's calendar, then <b>Availability → Connect calendars → Connect to another website</b>.</li>
        <li>Paste the link and save.</li>
      </ol>
      <p className="hint">Airbnb checks the link every few hours, so for a stay in the next day or two, block the dates on Airbnb yourself.</p>
      <div><button type="button" className="btn btn-line btn-sm" disabled={!!links}
        onClick={() => calendarLinks().then(setLinks, (e) => toast(messageOf(e)))}>{links ? 'Links are next to each price' : 'Show calendar links'}</button></div>
    </section>
    {editing && <OptionForm option={editing} onClose={() => setEditing(undefined)} onSaved={(m) => { setEditing(undefined); toast(m); void refresh() }} />}
  </>
}

type Action = { label: string; ask?: string; run: () => Promise<string> }

/** What the host can do with an order. Anything that moves money or dates asks first. */
function actionsFor(o: Order): Action[] {
  const total = rupees(o.total_amount)
  if (o.status === 'requested') return [
    { label: 'Mark as paid', ask: `Have you received ${total}? This confirms the booking.`, run: () => settleOrder(o.id, 'paid').then(() => 'Booking confirmed') },
    { label: 'Release dates', ask: 'Let other guests book these dates?', run: () => settleOrder(o.id, 'release').then(() => 'Dates released') },
  ]
  if (o.status === 'refund_due') return [o.paid_by_hand
    ? { label: "I've refunded it", ask: `Have you sent ${rupees(o.refund_amount ?? 0)} back to the guest?`, run: () => settleOrder(o.id, 'refunded').then(() => 'Marked as refunded') }
    : { label: 'Try the refund again', run: () => refund(o) }]
  if (!canRefund(o)) return []
  return [{ label: 'Cancel and refund', run: () => refund(o),
    ask: o.paid_by_hand ? `Cancel this booking? You'll need to send ${total} back yourself.` : `Cancel this booking and return ${total} to the guest?` }]
}
const refund = async (o: Order) => {
  const { status } = await refundOrder(o.id)
  if (status === 'refunded') return 'Refund sent'
  return o.paid_by_hand ? 'Booking cancelled. Now refund the guest.' : "The refund didn't go through. Try again, or refund it in Razorpay."
}
const heldUntil = (iso: string) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(iso))

function OrderCard({ order: o, onDone }: { order: Order; onDone: (message: string) => void }) {
  const [asking, setAsking] = useState<Action>()
  const [busy, setBusy] = useState(false)
  const [pill, label] = orderLabels[o.status]
  const name = o.bookings?.confirmation_code ?? o.guest_name ?? 'Website booking'
  const people = o.adults + o.children
  async function run(action: Action) {
    setBusy(true)
    onDone(await action.run().catch(messageOf))
    setBusy(false)
    setAsking(undefined)
  }
  return (
    <li className="card" aria-label={name}>
      <div className="row between"><b className="mono">{name}</b><span className={`pill ${pill}`}>{label}</span></div>
      <p>{o.stay_options.name} · {dateRange(o.check_in, o.check_out)} {o.check_out.slice(0, 4)} · {people} {people === 1 ? 'guest' : 'guests'}</p>
      <p><b>{rupees(o.total_amount)}</b>{o.coupons && ` with ${o.coupons.code} (${rupees(o.discount_amount)} off)`}{o.refund_amount ? ` · ${rupees(o.refund_amount)} back` : ''}</p>
      {o.guest_name && <p className="hint">{[o.guest_name, o.phone, o.email].filter(Boolean).join(' · ')}</p>}
      {o.status === 'requested' && <p className="hint">Dates held until {heldUntil(o.hold_until)}. Contact the guest to arrange payment.</p>}
      {asking ? (
        <div className="stack-sm">
          <p>{asking.ask}</p>
          <div className="row">
            <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => run(asking)}>{busy ? 'Saving…' : 'Yes'}</button>
            <button type="button" className="btn btn-line btn-sm" disabled={busy} onClick={() => setAsking(undefined)}>No, go back</button>
          </div>
        </div>
      ) : actionsFor(o).length > 0 && (
        <div className="row">{actionsFor(o).map((a) => (
          <button key={a.label} type="button" className="btn btn-line btn-sm" disabled={busy} onClick={() => (a.ask ? setAsking(a) : run(a))}>{busy ? 'Saving…' : a.label}</button>
        ))}</div>
      )}
    </li>
  )
}
