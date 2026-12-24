import { useCallback, useEffect, useState } from 'react'
import { Field } from '../components/Field'
import { useToast } from '../components/Toast'
import { dateRange, nightsBetween, shortDate } from '../lib/dates'
import { CopyButton } from './CopyButton'
import { CouponForm } from './CouponForm'
import { PricesForm } from './PricesForm'
import { claimLabels, couponState, loadCoupons, offerLink, offerMessage, offerPrice, QUICK_REPLY, rupees, statusOf, usualPrice, type Claim, type ClaimStatus, type Coupon, type Prices } from './coupons'
import { supabase } from './supabase'

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

export function CouponsTab() {
  const [data, setData] = useState<Awaited<ReturnType<typeof loadCoupons>>>()
  const [failed, setFailed] = useState(false)
  const [form, setForm] = useState<{ coupon: Coupon | null }>()
  const [search, setSearch] = useState('')
  const [only, setOnly] = useState('')
  const toast = useToast()

  const refresh = useCallback(() => loadCoupons().then((d) => { setData(d); setFailed(false) }, () => setFailed(true)), [])
  useEffect(() => {
    void refresh()
    const onVisible = () => { if (document.visibilityState === 'visible') void refresh() }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [refresh])

  async function act(run: PromiseLike<{ error: unknown }>, done: string) {
    const { error } = await run
    toast(error ? "That didn't work. Please try again." : done)
    await refresh()
  }
  const setStatus = (c: Claim, status: ClaimStatus) =>
    act(supabase.from('coupon_claims').update({ status }).eq('id', c.id), `${c.reference}: ${claimLabels[status][1].toLowerCase()}`)

  if (!data) return failed
    ? <p className="err" role="alert">Couldn't load coupons. <button type="button" className="linkbtn" onClick={refresh}>Try again</button></p>
    : <p className="hint">Loading…</p>

  const wanted = search.trim().toUpperCase()
  const claims = data.claims.filter((c) => (!only || c.coupon_id === only) && c.reference.includes(wanted))
  return <>
    {failed && <p className="err" role="alert">Couldn't refresh. <button type="button" className="linkbtn" onClick={refresh}>Try again</button></p>}
    <section className="stack" aria-labelledby="coupons-h">
      <div className="row between"><h2 id="coupons-h" className="h2">Your coupons</h2>
        <button type="button" className="btn btn-primary btn-sm" onClick={() => setForm({ coupon: null })}>New coupon</button></div>
      {data.coupons.length === 0 && <p className="hint">No coupons yet. Create one, then share its link.</p>}
      <ul className="cards">
        {data.coupons.map((c) => {
          const own = data.claims.filter((x) => x.coupon_id === c.id)
          const booked = own.filter((x) => x.status === 'booked').length
          const [pill, label] = couponState(c, booked)
          return (
            <li className="card" key={c.id} aria-label={c.code}>
              <div className="row between"><b className="mono">{c.code}</b><span className={`pill ${pill}`}>{label}</span></div>
              <p><b>{c.discount_percent}% off</b> · {c.label}{c.on_site && ' · On the website'}</p>
              <p className="hint">
                {c.valid_until ? `Use from ${shortDate(c.valid_from)} to ${shortDate(c.valid_until)} ${c.valid_until.slice(0, 4)}` : `Use from ${shortDate(c.valid_from)}, no end date`}
                {' · '}{plural(c.min_nights, 'night')} or more · up to {plural(c.max_guests, 'guest')}
                {c.blackout_dates.length > 0 && ` · ${plural(c.blackout_dates.length, 'night')} blocked`}
              </p>
              <p className="hint">{plural(own.length, 'claim')} · {booked}{c.max_redemptions === null ? '' : ` of ${c.max_redemptions}`} booked</p>
              <div className="row">
                <CopyButton text={offerLink(c.code)} label="Copy link" />
                <button type="button" className="btn btn-line btn-sm" onClick={() => setForm({ coupon: c })}>Edit</button>
                <button type="button" className="btn btn-line btn-sm" onClick={() => act(supabase.from('coupons').update({ active: !c.active }).eq('id', c.id), c.active ? 'Coupon paused' : 'Coupon active again')}>{c.active ? 'Pause' : 'Resume'}</button>
                <button type="button" className="btn btn-line btn-sm" onClick={() => { setOnly(c.id); setSearch(''); document.getElementById('claims-h')?.scrollIntoView() }}>See claims</button>
              </div>
            </li>
          )
        })}
      </ul>
    </section>

    <section className="stack" aria-labelledby="claims-h">
      <h2 id="claims-h" className="h2">Claims</h2>
      <p className="hint">When a guest messages you on Airbnb, find their reference here, then send the special offer on Airbnb yourself. Claims are marked as booked or expired for you.</p>
      <div className="grid2">
        <Field id="claim-search" label="Search by reference">
          <input type="text" className="mono" value={search} onChange={(e) => setSearch(e.target.value)} autoComplete="off" autoCapitalize="characters" spellCheck={false} />
        </Field>
        <Field id="claim-coupon" label="Coupon">
          <select value={only} onChange={(e) => setOnly(e.target.value)}>
            <option value="">All coupons</option>
            {data.coupons.map((c) => <option key={c.id} value={c.id}>{c.code}</option>)}
          </select>
        </Field>
      </div>
      {claims.length === 0 && <p className="hint">{wanted ? 'No claim has this reference. Ask the guest to check it before you offer a discount.' : 'No claims yet.'}</p>}
      <ul className="cards">{claims.map((c) => <ClaimCard key={c.id} claim={c} prices={data.prices} onStatus={(s) => setStatus(c, s)} />)}</ul>
    </section>

    <PricesForm prices={data.prices} onSaved={() => { toast('Prices saved'); void refresh() }} />

    <section className="stack" aria-labelledby="reply-h">
      <h2 id="reply-h" className="h2">Quick reply for Airbnb</h2>
      <div className="wa"><div className="bubble">{QUICK_REPLY}</div></div>
      <div><CopyButton text={QUICK_REPLY} label="Copy reply" /></div>
    </section>
    {form && <CouponForm coupon={form.coupon} onClose={() => setForm(undefined)} onSaved={(m) => { setForm(undefined); toast(m); void refresh() }} />}
  </>
}

function ClaimCard({ claim: c, prices, onStatus }: { claim: Claim; prices: Prices | null; onStatus: (s: ClaimStatus) => void }) {
  const [typed, setPrice] = useState<string>()
  // Settled claims don't need a price, so nothing is filled in for them.
  const open = ['claimed', 'offer_sent'].includes(statusOf(c))
  const filled = open && prices ? usualPrice(prices, c.check_in, c.check_out).toLocaleString('en-IN') : ''
  const price = typed ?? filled
  const amount = Math.round(Number(price.replace(/[₹,\s]/g, '')))
  const [pill, label] = claimLabels[statusOf(c)]
  const actions: [ClaimStatus, string][] = [['offer_sent', 'Mark offer sent'], ['booked', 'Mark booked'], ['rejected', 'Reject']]
  return (
    <li className="card" aria-label={c.reference}>
      <div className="row between"><b className="mono">{c.reference}</b><span className={`pill ${pill}`}>{label}</span></div>
      <p>{dateRange(c.check_in, c.check_out)} {c.check_out.slice(0, 4)} · {plural(nightsBetween(c.check_in, c.check_out), 'night')} · {plural(c.guests, 'guest')} · <b>{c.discount_percent}% off</b></p>
      <Field id={`price-${c.id}`} label="Airbnb price for the whole stay (₹)">
        <input type="text" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} autoComplete="off" maxLength={12} />
      </Field>
      <p role="status" className={amount > 0 ? 'offer' : 'hint'}>
        {amount > 0 && price === filled && <span className="hint">From your saved prices. Check it against Airbnb.<br /></span>}
        {amount > 0 ? `Send a special offer at ${rupees(offerPrice(amount, c.discount_percent))} (${c.discount_percent}% off)` : 'Enter the price Airbnb shows for these dates, before fees.'}
      </p>
      {amount > 0 && <div className="stack-sm">
        <p className="legend">Message to send with the offer</p>
        <div className="wa"><div className="bubble offer-message">{offerMessage(c, amount)}</div></div>
        <div><CopyButton text={offerMessage(c, amount)} label="Copy message" onCopied={() => { if (c.status === 'claimed') onStatus('offer_sent') }} /></div>
      </div>}
      <div className="row">
        {actions.filter(([s]) => s !== c.status).map(([s, text], i) => (
          <button key={s} type="button" className={`btn btn-sm ${i === 0 && c.status === 'claimed' ? 'btn-primary' : 'btn-line'}`} onClick={() => onStatus(s)}>{text}</button>
        ))}
      </div>
    </li>
  )
}
