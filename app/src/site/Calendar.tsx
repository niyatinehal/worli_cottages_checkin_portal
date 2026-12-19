import { useMemo, useState } from 'react'
import { addDays } from '../lib/dates'
import { isFree } from './stay'

type Props = {
  today: string
  lastDay: string
  taken: Set<string>
  checkIn: string | null
  checkOut: string | null
  onChange: (checkIn: string | null, checkOut: string | null) => void
}

const monthName = (ym: string) =>
  new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${ym}-01T00:00:00Z`))
const longDay = (iso: string) =>
  new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${iso}T00:00:00Z`))
const nextMonth = (ym: string) => addDays(`${ym}-28`, 7).slice(0, 7)
const prevMonth = (ym: string) => addDays(`${ym}-01`, -1).slice(0, 7)

/** Days of a month, padded so weeks start on Monday. */
function monthDays(ym: string): (string | null)[] {
  const first = `${ym}-01`
  const pad = (new Date(`${first}T00:00:00Z`).getUTCDay() + 6) % 7
  const days: (string | null)[] = Array(pad).fill(null)
  for (let d = first; d.slice(0, 7) === ym; d = addDays(d, 1)) days.push(d)
  return days
}

export function Calendar({ today, lastDay, taken, checkIn, checkOut, onChange }: Props) {
  const [month, setMonth] = useState(today.slice(0, 7))
  const months = useMemo(() => [month, nextMonth(month)], [month])

  function pick(day: string) {
    if (checkIn && !checkOut && day > checkIn && isFree(checkIn, day, taken)) return onChange(checkIn, day)
    if (!taken.has(day)) onChange(day, null)
  }

  function state(day: string) {
    const past = day < today || day > lastDay
    const nightTaken = taken.has(day)
    // While choosing check-out, a taken day can still be the check-out day if the nights before it are free.
    const canEnd = !!checkIn && !checkOut && day > checkIn && isFree(checkIn, day, taken)
    const selectable = !past && (canEnd || !nightTaken)
    const inRange = !!checkIn && !!checkOut && day > checkIn && day < checkOut
    const edge = day === checkIn || day === checkOut
    return { past, nightTaken, selectable, inRange, edge }
  }

  return (
    <div className="cal">
      <div className="cal-nav">
        <button type="button" className="btn btn-line btn-sm" onClick={() => setMonth(prevMonth(month))}
          disabled={month <= today.slice(0, 7)} aria-label="Previous month">‹</button>
        <button type="button" className="btn btn-line btn-sm" onClick={() => setMonth(nextMonth(month))}
          disabled={nextMonth(month) >= lastDay.slice(0, 7)} aria-label="Next month">›</button>
      </div>
      <div className="cal-months">
        {months.map((ym) => (
          <div key={ym} className="cal-month">
            <h3 className="cal-title">{monthName(ym)}</h3>
            <div className="cal-grid" role="group" aria-label={monthName(ym)}>
              {['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map((d) => <span key={d} className="cal-dow" aria-hidden="true">{d}</span>)}
              {monthDays(ym).map((day, i) => {
                if (!day) return <span key={`pad-${i}`} />
                const s = state(day)
                const label = `${longDay(day)}, ${s.past ? 'not bookable' : s.nightTaken ? 'booked' : 'available'}`
                const cls = ['cal-day', s.nightTaken && !s.past && 'taken', s.past && 'past', s.inRange && 'in', s.edge && 'edge'].filter(Boolean).join(' ')
                return (
                  <button key={day} type="button" className={cls} disabled={!s.selectable} aria-label={label}
                    aria-pressed={s.edge} onClick={() => pick(day)}>
                    {Number(day.slice(8))}
                  </button>
                )
              })}
            </div>
          </div>
        ))}
      </div>
      <div className="cal-key" aria-hidden="true">
        <span><i className="k-free" />Available</span>
        <span><i className="k-taken" />Booked</span>
        <span><i className="k-pick" />Your stay</span>
      </div>
    </div>
  )
}
