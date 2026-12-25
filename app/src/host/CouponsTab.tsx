import { useCallback, useEffect, useState } from 'react'
import { useToast } from '../components/Toast'
import { shortDate } from '../lib/dates'
import { CopyButton } from './CopyButton'
import { CouponForm } from './CouponForm'
import { couponState, loadCoupons, offerLink, type Coupon } from './coupons'
import { supabase } from './supabase'

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

export function CouponsTab() {
  const [data, setData] = useState<Awaited<ReturnType<typeof loadCoupons>>>()
  const [failed, setFailed] = useState(false)
  const [form, setForm] = useState<{ coupon: Coupon | null }>()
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

  if (!data) return failed
    ? <p className="err" role="alert">Couldn't load coupons. <button type="button" className="linkbtn" onClick={refresh}>Try again</button></p>
    : <p className="hint">Loading…</p>

  return <>
    {failed && <p className="err" role="alert">Couldn't refresh. <button type="button" className="linkbtn" onClick={refresh}>Try again</button></p>}
    <section className="stack" aria-labelledby="coupons-h">
      <div className="row between"><h2 id="coupons-h" className="h2">Your coupons</h2>
        <button type="button" className="btn btn-primary btn-sm" onClick={() => setForm({ coupon: null })}>New coupon</button></div>
      {data.coupons.length === 0 && <p className="hint">No coupons yet. Create one, then share its link.</p>}
      <ul className="cards">
        {data.coupons.map((c) => {
          const booked = data.uses[c.id] ?? 0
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
              <p className="hint">{c.max_redemptions === null ? plural(booked, 'booking') : `${booked} of ${plural(c.max_redemptions, 'booking')}`}</p>
              <div className="row">
                <CopyButton text={offerLink(c.code)} label="Copy link" />
                <button type="button" className="btn btn-line btn-sm" onClick={() => setForm({ coupon: c })}>Edit</button>
                <button type="button" className="btn btn-line btn-sm" onClick={() => act(supabase.from('coupons').update({ active: !c.active }).eq('id', c.id), c.active ? 'Coupon paused' : 'Coupon active again')}>{c.active ? 'Pause' : 'Resume'}</button>
              </div>
            </li>
          )
        })}
      </ul>
    </section>
    {form && <CouponForm coupon={form.coupon} onClose={() => setForm(undefined)} onSaved={(m) => { setForm(undefined); toast(m); void refresh() }} />}
  </>
}
