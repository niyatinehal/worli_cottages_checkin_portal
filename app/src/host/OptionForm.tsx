import { useState, type FormEvent } from 'react'
import { Field } from '../components/Field'
import { Dialog } from './Dialog'
import { supabase } from './supabase'
import type { StayOption } from './website'

/** Whole rupees, or null if it isn't a sensible amount. */
const amount = (text: string, min: number) => {
  const n = Number(text.replace(/[₹,\s]/g, ''))
  return text.trim() && Number.isInteger(n) && n >= min && n <= 1_000_000 ? n : null
}

/** Name, prices and Airbnb listing of the whole home or a room. */
export function OptionForm({ option: o, onClose, onSaved }: { option: StayOption; onClose: () => void; onSaved: (message: string) => void }) {
  const [f, setF] = useState({
    name: o.name, weekday: String(o.weekday_price ?? ''), weekend: String(o.weekend_price ?? ''),
    cleaning: String(o.cleaning_fee), guests: String(o.max_guests), listing: o.listing ?? '',
  })
  const [active, setActive] = useState(o.active)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const edit = (key: keyof typeof f) => (e: { target: { value: string } }) => { setF({ ...f, [key]: e.target.value }); setErrors({ ...errors, [key]: '', form: '' }) }

  async function submit(e: FormEvent) {
    e.preventDefault()
    const weekday = amount(f.weekday, 1), weekend = amount(f.weekend, 1), cleaning = amount(f.cleaning || '0', 0)
    const guests = Number(f.guests), listing = f.listing.trim()
    const found: Record<string, string> = {}
    if (!f.name.trim()) found.name = 'Enter a name.'
    if (weekday === null && (active || f.weekday.trim())) found.weekday = 'Enter a price in whole rupees.'
    if (weekend === null && (active || f.weekend.trim())) found.weekend = 'Enter a price in whole rupees.'
    if (cleaning === null) found.cleaning = 'Enter an amount, or 0.'
    if (!Number.isInteger(guests) || guests < 1 || guests > 15) found.guests = 'Enter 1 to 15 guests.'
    if (listing ? !/^\d{5,25}$/.test(listing) : active) found.listing = 'Enter the listing number, digits only.'
    setErrors(found)
    const first = Object.keys(f).find((k) => found[k])
    if (first) return document.getElementById(`o-${first}`)?.focus()
    setBusy(true)
    const { error } = await supabase.from('stay_options').update({
      name: f.name.trim(), weekday_price: weekday, weekend_price: weekend, cleaning_fee: cleaning, max_guests: guests, listing: listing || null, active,
    }).eq('id', o.id)
    if (!error) return onSaved(active ? `${f.name.trim()} is on sale` : 'Saved')
    setBusy(false)
    setErrors(error.code === '23505' ? { listing: 'Another room already has this listing number.' } : { form: "That didn't save. Please try again." })
  }

  return (
    <Dialog title={`Edit ${o.name}`} onClose={onClose}>
      <form onSubmit={submit} noValidate>
        <Field id="o-name" label="Name on the website" error={errors.name}>
          <input type="text" value={f.name} onChange={edit('name')} autoComplete="off" maxLength={60} />
        </Field>
        <div className="grid2">
          <Field id="o-weekday" label="Sunday to Thursday, per night (₹)" error={errors.weekday}>
            <input type="text" inputMode="numeric" value={f.weekday} onChange={edit('weekday')} autoComplete="off" maxLength={12} />
          </Field>
          <Field id="o-weekend" label="Friday and Saturday, per night (₹)" error={errors.weekend}>
            <input type="text" inputMode="numeric" value={f.weekend} onChange={edit('weekend')} autoComplete="off" maxLength={12} />
          </Field>
          <Field id="o-cleaning" label="Cleaning fee per stay (₹)" error={errors.cleaning}>
            <input type="text" inputMode="numeric" value={f.cleaning} onChange={edit('cleaning')} autoComplete="off" maxLength={12} />
          </Field>
          <Field id="o-guests" label="Maximum guests" error={errors.guests}>
            <input type="number" inputMode="numeric" min={1} max={15} value={f.guests} onChange={edit('guests')} />
          </Field>
        </div>
        <Field id="o-listing" label="Airbnb listing number" error={errors.listing} hint="The number in the listing's address: airbnb.co.in/rooms/…  It's used to check the dates on Airbnb.">
          <input type="text" inputMode="numeric" className="mono" value={f.listing} onChange={edit('listing')} autoComplete="off" maxLength={25} />
        </Field>
        <label className="on-site"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
          <span>On sale on the website</span></label>
        {errors.form && <p className="err" role="alert">{errors.form}</p>}
        <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
      </form>
    </Dialog>
  )
}
