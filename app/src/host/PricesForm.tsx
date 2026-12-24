import { useState, type FormEvent } from 'react'
import { Field } from '../components/Field'
import type { Prices } from './coupons'
import { supabase } from './supabase'

const read = (text: string) => { const n = Number(text.replace(/[₹,\s]/g, '')); return text.trim() && Number.isInteger(n) ? n : NaN }

/** The normal prices used to work out offers here and in the Discord alert. */
export function PricesForm({ prices, onSaved }: { prices: Prices | null; onSaved: () => void }) {
  const [f, setF] = useState({ weekday: String(prices?.weekday_price ?? ''), weekend: String(prices?.weekend_price ?? ''), cleaning: String(prices?.cleaning_fee ?? 0) })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const edit = (key: keyof typeof f) => (e: { target: { value: string } }) => { setF({ ...f, [key]: e.target.value }); setErrors({}) }

  async function submit(e: FormEvent) {
    e.preventDefault()
    const row = { weekday_price: read(f.weekday), weekend_price: read(f.weekend), cleaning_fee: read(f.cleaning || '0') }
    const found: Record<string, string> = {}
    if (!(row.weekday_price >= 1 && row.weekday_price <= 1e7)) found.weekday = 'Enter a price in whole rupees.'
    if (!(row.weekend_price >= 1 && row.weekend_price <= 1e7)) found.weekend = 'Enter a price in whole rupees.'
    if (!(row.cleaning_fee >= 0 && row.cleaning_fee <= 1e7)) found.cleaning = 'Enter an amount, or 0.'
    setErrors(found)
    const first = Object.keys(found)[0]
    if (first) return document.getElementById(`p-${first}`)?.focus()
    setBusy(true)
    const { error } = await supabase.from('stay_prices').upsert({ singleton: true, ...row }, { onConflict: 'singleton' })
    setBusy(false)
    if (error) setErrors({ form: "That didn't save. Please try again." })
    else onSaved()
  }

  return (
    <section className="stack" aria-labelledby="prices-h">
      <h2 id="prices-h" className="h2">Your normal prices</h2>
      <p className="hint">For the whole home, before any discount. Only hosts see these. They fill in the offer for each claim and in the Discord alert, so update them when your Airbnb prices change.</p>
      <form className="stack" onSubmit={submit} noValidate>
        <div className="grid2">
          <Field id="p-weekday" label="Sunday to Thursday, per night (₹)" error={errors.weekday}>
            <input type="text" inputMode="numeric" value={f.weekday} onChange={edit('weekday')} autoComplete="off" maxLength={12} />
          </Field>
          <Field id="p-weekend" label="Friday and Saturday, per night (₹)" error={errors.weekend}>
            <input type="text" inputMode="numeric" value={f.weekend} onChange={edit('weekend')} autoComplete="off" maxLength={12} />
          </Field>
        </div>
        <Field id="p-cleaning" label="Cleaning fee per stay (₹)" error={errors.cleaning}>
          <input type="text" inputMode="numeric" value={f.cleaning} onChange={edit('cleaning')} autoComplete="off" maxLength={12} />
        </Field>
        {errors.form && <p className="err" role="alert">{errors.form}</p>}
        <div><button type="submit" className="btn btn-primary btn-sm" disabled={busy}>{busy ? 'Saving…' : 'Save prices'}</button></div>
      </form>
    </section>
  )
}
