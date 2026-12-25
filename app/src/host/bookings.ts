import type { Nationality, Side } from '../guest/session'
import { sidesFor } from '../guest/session'
import { dateRange, todayIST } from '../lib/dates'
import { supabase } from './supabase'

export type Document = { id: string; side: Side; doc_type: string; uploaded_at: string | null; deleted_at: string | null }
export type HostGuest = {
  id: string
  full_name: string
  is_lead: boolean
  nationality: Nationality
  country: string | null
  doc_type: string | null
  phone: string | null
  id_documents: Document[]
}
export type Status = 'link_sent' | 'in_progress' | 'checked_in' | 'unmatched' | 'visa_check' | 'cancelled'
export type HostBooking = {
  id: string
  confirmation_code: string
  source: 'airbnb' | 'direct'
  lead_name: string
  check_in: string | null
  check_out: string | null
  adults: number | null
  children: number | null
  status: Status
  arrival_window: string | null
  contact_phone: string | null
  guests: HostGuest[]
  consents: { signed_at: string } | null
}

export async function loadBookings(when: 'upcoming' | 'past'): Promise<HostBooking[]> {
  const today = todayIST()
  const query = supabase.from('bookings').select(`id, confirmation_code, source, lead_name, check_in, check_out, adults, children, status,
    arrival_window, contact_phone, consents(signed_at),
    guests(id, full_name, is_lead, nationality, country, doc_type, phone, created_at, id_documents(id, side, doc_type, uploaded_at, deleted_at))`)
    .order('created_at', { referencedTable: 'guests' })
  const { data, error } = await (when === 'upcoming'
    ? query.or(`check_out.gte.${today},check_out.is.null`).order('check_in', { nullsFirst: true })
    : query.lt('check_out', today).order('check_in', { ascending: false })).limit(500)
  if (error) throw error
  const rows = data as unknown as HostBooking[]
  for (const b of rows) b.guests.sort((x, y) => Number(y.is_lead) - Number(x.is_lead))
  return rows
}

export type ImportProblem = { id: string; subject: string; reason: string }

/** Airbnb emails that couldn't be read and that nobody has dealt with yet. */
export async function loadImportProblems(): Promise<ImportProblem[]> {
  const { data, error } = await supabase.from('import_problems').select('id, subject, reason')
    .is('dismissed_at', null).order('received_at', { ascending: false }).limit(20)
  if (error) throw error
  return data
}

export const guestCountText = (b: HostBooking) =>
  !b.adults ? 'Not given yet'
    : `${b.adults} adult${b.adults === 1 ? '' : 's'}${b.children ? `, ${b.children} child${b.children === 1 ? '' : 'ren'}` : ''}`

export const statusLabels: Record<Status, [pill: string, label: string]> = {
  link_sent: ['p-mute', 'Not started'],
  in_progress: ['p-wait', 'In progress'],
  checked_in: ['p-ok', 'Checked in'],
  visa_check: ['p-bad', 'Visa check'],
  unmatched: ['p-bad', 'To confirm'],
  cancelled: ['p-mute', 'Cancelled'],
}

const lead = (b: HostBooking) => b.guests.find((g) => g.is_lead)
export const guestName = (b: HostBooking) => lead(b)?.full_name || b.lead_name
export const phoneOf = (b: HostBooking) => lead(b)?.phone ?? b.contact_phone
export const stayText = (b: HostBooking) => (b.check_in && b.check_out ? dateRange(b.check_in, b.check_out) : 'Dates not given')

/** The pages that count: uploaded, not deleted, and of the ID type now chosen. */
export const pagesOf = (g: HostGuest) =>
  g.id_documents.filter((d) => d.uploaded_at && !d.deleted_at && d.doc_type === g.doc_type)
const isComplete = (g: HostGuest) => sidesFor(g.nationality).every((s) => pagesOf(g).some((d) => d.side === s))
export const idCount = (b: HostBooking) => `${b.guests.filter(isComplete).length}/${b.adults ?? '?'}`

/** With a code, the guest only has to enter their full name. */
export const checkinLink = (code: string) => `${import.meta.env.VITE_SITE_URL}/?code=${code}`

export function reminderLink(b: HostBooking): string | null {
  const phone = phoneOf(b)
  if (!phone) return null
  const name = lead(b)?.full_name.split(' ')[0]
  const text = `Hi${name ? ` ${name}` : ''} 👋 Thanks for booking Worli Cottage${b.check_in ? ` for ${stayText(b)}` : ''}.

Please check in online before you arrive. It takes 3 minutes and you'll need a photo ID for each adult.

${checkinLink(b.confirmation_code)}`
  return `https://wa.me/${phone.replace(/\D/g, '')}?text=${encodeURIComponent(text)}`
}
