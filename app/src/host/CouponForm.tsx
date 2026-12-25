import { useState, type FormEvent } from 'react'
import { Field } from '../components/Field'
import { shortDate, todayIST } from '../lib/dates'
import type { Coupon } from './coupons'
import { Dialog } from './Dialog'
import { supabase } from './supabase'

/** Creates a coupon, or edits one. The code is fixed once made, because guests already have it. */
export function CouponForm({ coupon, onClose, onSaved }: { coupon: Coupon | null; onClose: () => void; onSaved: (message: string) => void }) {
  const [f, setF] = useState({
    code: coupon?.code ?? '', label: coupon?.label ?? '', percent: String(coupon?.discount_percent ?? ''),
    from: coupon?.valid_from ?? todayIST(), until: coupon?.valid_until ?? '',
    nights: String(coupon?.min_nights ?? 1), guests: String(coupon?.max_guests ?? 15), limit: String(coupon?.max_redemptions ?? ''),
  })
  const [blackout, setBlackout] = useState(coupon?.blackout_dates ?? [])
  const [onSite, setOnSite] = useState(coupon?.on_site ?? false)
  const [day, setDay] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const edit = (key: keyof typeof f) => (e: { target: { value: string } }) => {
    setF({ ...f, [key]: key === 'code' ? e.target.value.toUpperCase() : e.target.value })
    setErrors({ ...errors, [key]: '', form: '' })
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    const whole = (text: string, min: number, max: number) => {
      const n = Number(text)
      return text.trim() && Number.isInteger(n) && n >= min && n <= max ? n : null
    }
    const percent = whole(f.percent, 1, 50)
    const nights = whole(f.nights, 1, 90)
    const guests = whole(f.guests, 1, 15)
    const limit = f.limit.trim() ? whole(f.limit, 1, 100_000) : null
    const code = f.code.trim()
    const found: Record<string, string> = {}
    if (!/^[A-Z0-9@]{3,20}$/.test(code)) found.code = 'Use 3 to 20 letters, numbers or @, without spaces.'
    if (!f.label.trim()) found.label = 'Enter a name for this coupon.'
    if (!percent) found.percent = 'Enter a discount from 1 to 50.'
    if (!f.from) found.from = 'Enter the first day.'
    if (f.until && f.until < f.from) found.until = "The last day can't be before the first."
    if (!nights) found.nights = 'Enter 1 to 90 nights.'
    if (!guests) found.guests = 'Enter 1 to 15 guests.'
    if (f.limit.trim() && !limit) found.limit = 'Enter a number, or leave it empty.'
    setErrors(found)
    const first = Object.keys(f).find((k) => found[k])
    if (first) return document.getElementById(`k-${first}`)?.focus()

    setBusy(true)
    const row = {
      label: f.label.trim(), discount_percent: percent, valid_from: f.from, valid_until: f.until || null,
      // A date picked but not added is still meant.
      min_nights: nights, max_guests: guests, max_redemptions: limit, blackout_dates: withDay(blackout, day), on_site: onSite,
    }
    const { error } = coupon
      ? await supabase.from('coupons').update(row).eq('id', coupon.id)
      : await supabase.from('coupons').insert({ code, ...row })
    if (!error) return onSaved(coupon ? 'Coupon updated' : 'Coupon created')
    setBusy(false)
    setErrors(error.code === '23505' ? { code: 'You already have a coupon with this code.' } : { form: "That didn't save. Please try again." })
  }

  return (
    <Dialog title={coupon ? `Edit ${coupon.code}` : 'New coupon'} onClose={onClose}>
      <form onSubmit={submit} noValidate>
        <div className="grid2">
          <Field id="k-code" label="Code" error={errors.code}>
            <input type="text" className="mono" value={f.code} onChange={edit('code')} readOnly={!!coupon} autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={20} />
          </Field>
          <Field id="k-percent" label="Discount (%)" error={errors.percent}>
            <input type="number" inputMode="numeric" min={1} max={50} value={f.percent} onChange={edit('percent')} />
          </Field>
        </div>
        <Field id="k-label" label="Name" error={errors.label} hint="For your own list, e.g. New Year friends.">
          <input type="text" value={f.label} onChange={edit('label')} autoComplete="off" maxLength={80} />
        </Field>
        <div className="grid2">
          <Field id="k-from" label="Can be used from" error={errors.from}>
            <input type="date" value={f.from} onChange={edit('from')} />
          </Field>
          <Field id="k-until" label="Until (optional)" error={errors.until}>
            <input type="date" value={f.until} min={f.from} onChange={edit('until')} />
          </Field>
          <Field id="k-nights" label="Minimum nights" error={errors.nights}>
            <input type="number" inputMode="numeric" min={1} max={90} value={f.nights} onChange={edit('nights')} />
          </Field>
          <Field id="k-guests" label="Maximum guests" error={errors.guests}>
            <input type="number" inputMode="numeric" min={1} max={15} value={f.guests} onChange={edit('guests')} />
          </Field>
        </div>
        <p className="hint">These are the days a guest can enter the code. The stay itself can be later.</p>
        <Field id="k-limit" label="Booking limit (optional)" error={errors.limit} hint="The code stops working after this many bookings.">
          <input type="number" inputMode="numeric" min={1} value={f.limit} onChange={edit('limit')} />
        </Field>
        <div className="stack-sm">
          <Field id="k-day" label="Nights the code can't be used (optional)">
            <input type="date" value={day} onChange={(e) => setDay(e.target.value)} />
          </Field>
          <div><button type="button" className="btn btn-line btn-sm" disabled={!day} onClick={() => { setBlackout(withDay(blackout, day)); setDay('') }}>Add night</button></div>
          {blackout.length > 0 && (
            <ul className="chips" aria-label="Blocked nights">
              {blackout.map((d) => <li key={d}>{shortDate(d)} {d.slice(0, 4)}
                <button type="button" aria-label={`Remove ${shortDate(d)}`} onClick={() => setBlackout(blackout.filter((x) => x !== d))}>×</button></li>)}
            </ul>
          )}
        </div>
        <label className="on-site"><input type="checkbox" checked={onSite} onChange={(e) => setOnSite(e.target.checked)} />
          <span>Give this coupon to every visitor on the website<small className="hint">It replaces the one shown there now.</small></span></label>
        {errors.form && <p className="err" role="alert">{errors.form}</p>}
        <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : coupon ? 'Save changes' : 'Create coupon'}</button>
      </form>
    </Dialog>
  )
}

const withDay = (days: string[], day: string) => (day ? [...new Set([...days, day])].sort() : days)
