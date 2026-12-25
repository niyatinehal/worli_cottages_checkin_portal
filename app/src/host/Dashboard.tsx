import { useCallback, useEffect, useRef, useState } from 'react'
import { useToast } from '../components/Toast'
import { addDays, nightsBetween, todayIST } from '../lib/dates'
import { docTypeLabel } from '../lib/idTypes'
import { BookingForm } from './BookingForm'
import {
  checkinLink, guestCountText, guestName, idCount, loadBookings, loadImportProblems, pagesOf, phoneOf, reminderLink, statusLabels, stayText, type HostBooking, type HostGuest, type ImportProblem,
} from './bookings'
import { CopyButton } from './CopyButton'
import { CouponsTab } from './CouponsTab'
import { IdViewer } from './IdViewer'
import { supabase } from './supabase'
import { WebsiteTab } from './WebsiteTab'

type Form = { booking: HostBooking | null }

export function Dashboard({ email }: { email: string }) {
  const [when, setWhen] = useState<'upcoming' | 'past'>('upcoming')
  const [section, setSection] = useState<'stays' | 'website' | 'coupons'>('stays')
  const [bookings, setBookings] = useState<HostBooking[]>()
  const [problems, setProblems] = useState<ImportProblem[]>([])
  const [failed, setFailed] = useState(false)
  const [selectedId, setSelectedId] = useState<string>()
  const [form, setForm] = useState<Form | null>(null)
  const [viewing, setViewing] = useState<HostGuest | null>(null)
  const detail = useRef<HTMLElement>(null)
  const request = useRef(0)
  const toast = useToast()

  const refresh = useCallback(async () => {
    const mine = ++request.current
    try {
      const [rows, unread] = await Promise.all([loadBookings(when), loadImportProblems()])
      if (mine !== request.current) return // a newer request has taken over
      setBookings(rows)
      setProblems(unread)
      setFailed(false)
    } catch {
      if (mine === request.current) setFailed(true)
    }
  }, [when])

  useEffect(() => {
    document.title = 'Host dashboard · Worli Cottage'
    void Promise.resolve().then(refresh)
    // Guests check in while this is open, so catch up whenever the host comes back to it.
    const onVisible = () => { if (document.visibilityState === 'visible') void refresh() }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [refresh])

  const selected = bookings?.find((b) => b.id === selectedId) ?? bookings?.[0]

  function select(id: string) {
    setSelectedId(id)
    // On a phone the details sit below the table.
    if (window.matchMedia('(max-width: 860px)').matches) {
      requestAnimationFrame(() => detail.current?.scrollIntoView({ block: 'start' }))
    }
  }

  async function act(run: PromiseLike<{ error: unknown }>, done: string) {
    const { error } = await run
    toast(error ? "That didn't work. Please try again." : done)
    await refresh()
  }

  const count = (test: (b: HostBooking) => boolean) => bookings?.filter(test).length ?? 0
  const soon = addDays(todayIST(), 14)
  const stats: [number, string][] = [
    [count((b) => b.status !== 'cancelled' && (!b.check_in || b.check_in <= soon)), 'Bookings in the next 14 days'],
    [count((b) => b.status === 'checked_in' || b.status === 'visa_check'), 'Checked in online'],
    [count((b) => b.status === 'link_sent' || b.status === 'in_progress'), 'Waiting on the guest'],
    [count((b) => b.status === 'visa_check'), 'Visas to check'],
  ]
  const toConfirm = count((b) => b.status === 'unmatched')

  return (
    <main className="host wrap">
      <div className="host-bar">
        <b>Worli Cottage</b>
        <span className="row"><span className="hint">{email}</span>
          <button type="button" className="btn btn-line btn-sm" onClick={() => supabase.auth.signOut()}>Sign out</button></span>
      </div>
      <div className="host-head">
        <div className="stack-sm"><span className="eyebrow">Host dashboard</span><h1 className="h1">{section === 'coupons' ? 'Coupons' : section === 'website' ? 'Website' : when === 'upcoming' ? 'Upcoming check-ins' : 'Past stays'}</h1></div>
        {section === 'stays' && <button type="button" className="btn btn-primary" onClick={() => setForm({ booking: null })}>Add booking</button>}
      </div>

      {section === 'stays' && when === 'upcoming' && <div className="stats">{stats.map(([n, label]) => <div className="stat" key={label}><b>{bookings ? n : '–'}</b><span>{label}</span></div>)}</div>}
      {section === 'stays' && when === 'upcoming' && toConfirm > 0 && (
        <div className="note"><strong>{toConfirm === 1 ? '1 booking to confirm' : `${toConfirm} bookings to confirm`}</strong>
          <span>A guest started check-in with a code that isn't on your list. Open it, compare it with Airbnb, then confirm.</span></div>
      )}

      {section === 'stays' && problems.map((p) => (
        <div className="note" key={p.id}><strong>Couldn't read an Airbnb email</strong><span>{p.reason}</span><span className="hint">"{p.subject}"</span>
          <button type="button" className="btn btn-line btn-sm" style={{ alignSelf: 'flex-start', marginTop: 6 }}
            onClick={() => act(supabase.from('import_problems').update({ dismissed_at: new Date().toISOString() }).eq('id', p.id), 'Dismissed')}>Dismiss</button></div>
      ))}

      <div className="tabs" role="group" aria-label="Sections">
        {(['upcoming', 'past'] as const).map((w) => (
          <button key={w} type="button" aria-pressed={section === 'stays' && when === w} onClick={() => { setSection('stays'); if (w !== when) { setBookings(undefined); setWhen(w) } }}>{w === 'upcoming' ? 'Upcoming' : 'Past'}</button>
        ))}
        <button type="button" aria-pressed={section === 'website'} onClick={() => setSection('website')}>Website</button>
        <button type="button" aria-pressed={section === 'coupons'} onClick={() => setSection('coupons')}>Coupons</button>
      </div>

      {section === 'coupons' ? <CouponsTab /> : section === 'website' ? <WebsiteTab /> : <>
      {failed && <p className="err" role="alert">Couldn't load bookings. <button type="button" className="linkbtn" onClick={refresh}>Try again</button></p>}
      <div className="host-body">
        <div className="tablebox" tabIndex={0} role="region" aria-label="Bookings">
          {bookings?.length === 0 ? <p className="empty">{when === 'upcoming' ? 'No upcoming bookings. Add one to get started.' : 'No past stays.'}</p> : (
            <table>
              <thead><tr><th scope="col">Guest</th><th scope="col">Dates</th><th scope="col">Adults</th><th scope="col">IDs</th><th scope="col">Status</th></tr></thead>
              <tbody>
                {bookings?.map((b) => (
                  <tr key={b.id} className={b === selected ? 'selected' : undefined} onClick={() => select(b.id)}>
                    <td><button type="button" className="rowbtn" aria-current={b === selected || undefined}>{guestName(b)}</button><span className="sub mono">{b.confirmation_code}</span></td>
                    <td>{stayText(b)}{b.check_in && b.check_out && <span className="sub">{nightsText(b.check_in, b.check_out)}</span>}</td>
                    <td>{b.adults ?? '–'}<span className="sub">{b.source === 'airbnb' ? 'Airbnb' : 'Direct'}</span></td>
                    <td>{idCount(b)}</td>
                    <td><span className={`pill ${statusLabels[b.status][0]}`}>{statusLabels[b.status][1]}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {!bookings && !failed && <p className="empty">Loading…</p>}
        </div>
        {selected && (
          <aside className="detail" ref={detail} aria-label="Booking details">
            <Details booking={selected} onEdit={() => setForm({ booking: selected })} onView={setViewing} act={act} />
          </aside>
        )}
      </div>
      <GuestMessage />
      </>}
      {form && <BookingForm booking={form.booking} onClose={() => setForm(null)}
        onSaved={(id, message) => { setForm(null); setSelectedId(id); toast(message); void refresh() }} />}
      {viewing && <IdViewer guest={viewing} onClose={() => setViewing(null)} />}
    </main>
  )
}

const nightsText = (from: string, to: string) => {
  const n = nightsBetween(from, to)
  return `${n} night${n === 1 ? '' : 's'}`
}

function Details({ booking: b, onEdit, onView, act }: {
  booking: HostBooking
  onEdit: () => void
  onView: (g: HostGuest) => void
  act: (run: PromiseLike<{ error: unknown }>, done: string) => void
}) {
  const [pill, label] = statusLabels[b.status]
  const submitted = !!b.consents || b.status === 'checked_in' || b.status === 'visa_check'
  const reminder = reminderLink(b)
  const reopen = () => {
    if (window.confirm(`Let ${guestName(b)} redo this check-in? They'll need to open the link again, re-upload the IDs and sign again.`)) {
      act(supabase.rpc('reopen_checkin', { p_booking_id: b.id }), 'The guest can now check in again')
    }
  }
  return <>
    <div className="row between" style={{ alignItems: 'flex-start', flexWrap: 'nowrap' }}>
      <div><h2>{guestName(b)}</h2><span className="hint mono">{b.confirmation_code}</span></div>
      <span className={`pill ${pill}`}>{label}</span>
    </div>
    <dl className="dl">
      <dt>Stay</dt><dd>{stayText(b)}{b.check_in && b.check_out && ` · ${nightsText(b.check_in, b.check_out)}`}</dd>
      <dt>Guests</dt><dd>{guestCountText(b)}</dd>
      <dt>Phone</dt><dd>{phoneOf(b) ?? 'Not given yet'}</dd>
      <dt>Arriving</dt><dd>{b.arrival_window ?? 'Not given yet'}</dd>
      <dt>Source</dt><dd>{b.source === 'airbnb' ? 'Airbnb' : 'Direct'}</dd>
    </dl>
    {b.status === 'unmatched' && (
      <div className="note"><strong>Confirm this booking</strong>
        <span>{submitted ? 'The guest has finished checking in, but' : 'The guest has started checking in, but'} this code isn't on your list yet.</span></div>
    )}
    {b.status === 'visa_check' && (
      <div className="note"><strong>Check visas before arrival</strong>
        <span>Make sure each foreign guest's visa is valid for the full stay and the name matches the passport.</span></div>
    )}
    {submitted && b.adults !== b.guests.length && b.guests.length > 0 && (
      <div className="note"><strong>Guest count doesn't match</strong>
        <span>The booking is for {b.adults}, but {b.guests.length} checked in. Let the guest redo the check-in if someone is missing.</span></div>
    )}
    <div className="stack-sm">
      <p className="legend">IDs ({idCount(b)})</p>
      {b.guests.length === 0 && <p className="hint">The guest hasn't started checking in yet.</p>}
      <div className="ids">
        {b.guests.map((g) => (
          <div className="idrow" key={g.id}>
            <span className="idthumb" aria-hidden="true" />
            <span className="grow"><b>{g.full_name || 'Name not added'}</b>
              <span className="sub">{pagesOf(g).length ? docTypeLabel(g.doc_type) : 'Not uploaded'} · {g.nationality === 'foreign' ? g.country || 'Foreign' : 'Indian'}</span></span>
            {pagesOf(g).length > 0 && <button type="button" className="btn btn-line btn-sm" aria-label={`View ID for ${g.full_name || 'guest'}`} onClick={() => onView(g)}>View</button>}
          </div>
        ))}
      </div>
    </div>
    <div className="row">
      {b.status === 'unmatched' && <button type="button" className="btn btn-primary btn-sm" onClick={onEdit}>Confirm booking</button>}
      {b.status === 'visa_check' && <button type="button" className="btn btn-primary btn-sm" onClick={() => act(supabase.rpc('mark_visas_checked', { p_booking_id: b.id }), 'Visas marked as checked')}>Mark visas checked</button>}
      {!submitted && b.status !== 'cancelled' && (reminder
        ? <a className={`btn btn-sm ${b.status === 'unmatched' ? 'btn-line' : 'btn-primary'}`} href={reminder} target="_blank" rel="noopener noreferrer">Send WhatsApp reminder</a>
        : <span className="hint">Add a phone number to send a WhatsApp reminder.</span>)}
      {b.status !== 'unmatched' && b.status !== 'cancelled' && <button type="button" className="btn btn-line btn-sm" onClick={onEdit}>Edit booking</button>}
      <CopyButton text={checkinLink(b.confirmation_code)} label="Copy check-in link" />
      {submitted && b.status !== 'cancelled' && <button type="button" className="btn btn-line btn-sm" onClick={reopen}>Let guest redo check-in</button>}
    </div>
  </>
}

function GuestMessage() {
  const text = `Thanks for booking Worli Cottage 👋 Please check in online before you arrive. It takes 3 minutes and you'll need a photo ID for each adult.

${checkinLink('[Confirmation code]')}`
  return (
    <section className="stack">
      <div className="stack-sm"><h2 className="h2">The message guests get</h2>
        <p className="hint">Paste this into a scheduled message on Airbnb, then replace [Confirmation code] with Airbnb's own confirmation code placeholder. Airbnb fills it in for each guest.</p></div>
      <div className="wa"><div className="bubble" style={{ whiteSpace: 'pre-line' }}>{text}</div></div>
      <div><CopyButton text={text} label="Copy message" /></div>
    </section>
  )
}
