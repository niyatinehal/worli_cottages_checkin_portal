import { createClient, jwtVerify, SignJWT } from './deps.ts'
import { HttpError, must } from './http.ts'

function env(name: string): string {
  const value = Deno.env.get(name)
  if (!value) throw new Error(`Missing secret ${name}`)
  return value
}

/** Supabase injects its keys into functions; SERVICE_ROLE_KEY can override them. */
function serverKey(): string {
  const own = Deno.env.get('SERVICE_ROLE_KEY')
  if (own) return own
  const injected = Deno.env.get('SUPABASE_SECRET_KEYS')
  if (injected) {
    const keys = Object.values(JSON.parse(injected) as Record<string, string>)
    if (keys[0]) return keys[0]
  }
  return env('SUPABASE_SERVICE_ROLE_KEY')
}

/** Full-access client. Server only. */
export const db = createClient(env('SUPABASE_URL'), serverKey(), {
  auth: { persistSession: false, autoRefreshToken: false },
})

export const BUCKET = 'guest-ids'

// ---- rate limiting ---------------------------------------------------------

export function clientIp(req: Request): string | null {
  return req.headers.get('cf-connecting-ip') ?? req.headers.get('x-forwarded-for')?.split(',')[0].trim() ?? null
}

/** Keyed, so a hash can't be matched to an address without our secret. */
export async function hash(text: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(env('GUEST_TOKEN_SECRET')), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text))
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

export async function rateLimit(parts: (string | null)[], max: number, windowSeconds = 600) {
  const ok = must(await db.rpc('hit_rate_limit', {
    p_key: await hash(parts.join('|')), p_max: max, p_window_seconds: windowSeconds,
  }).then((r) => ({ data: r.data === null ? null : { ok: r.data as boolean }, error: r.error })))
  if (!ok.ok) throw new HttpError(429, 'too_many_requests', `Too many tries. Please wait ${windowSeconds / 60} minutes and try again.`)
}

// ---- guest session ---------------------------------------------------------

const tokenKey = () => new TextEncoder().encode(env('GUEST_TOKEN_SECRET'))
const AUDIENCE = 'guest-checkin'

export function createGuestToken(bookingId: string): Promise<string> {
  return new SignJWT({}).setProtectedHeader({ alg: 'HS256' })
    .setSubject(bookingId).setAudience(AUDIENCE).setIssuedAt().setExpirationTime('2h').sign(tokenKey())
}

function bearer(req: Request): string {
  return req.headers.get('authorization')?.match(/^Bearer (.+)$/i)?.[1] ?? ''
}

export type Booking = {
  id: string
  status: string
  check_in: string | null
  check_out: string | null
  adults: number | null
  arrival_window: string | null
}

/** The booking this guest's token is for, provided it can still be edited. */
export async function guestBooking(req: Request, action: string): Promise<Booking> {
  let bookingId: string
  try {
    const { payload } = await jwtVerify(bearer(req), tokenKey(), { audience: AUDIENCE, algorithms: ['HS256'] })
    bookingId = payload.sub!
  } catch {
    throw new HttpError(401, 'session_expired', 'Your session has expired. Find your booking again to continue.')
  }
  await rateLimit([action, clientIp(req), bookingId], 60)
  const booking = must(await db.from('bookings')
    .select('id, status, check_in, check_out, adults, arrival_window, consents(id)').eq('id', bookingId).maybeSingle())
  if (!booking) throw new HttpError(401, 'session_expired', 'Find your booking again to continue.')
  const { consents, ...rest } = booking
  if (rest.status === 'cancelled') throw new HttpError(410, 'cancelled', 'This booking has been cancelled.')
  if (isSubmitted(rest.status, consents)) {
    throw new HttpError(409, 'already_checked_in', 'This check-in is already complete. Message your host to change anything.')
  }
  return rest
}

/** PostgREST returns a one-to-one relation as an object, or null when absent. */
export function isSubmitted(status: string, consents: unknown): boolean {
  const signed = Array.isArray(consents) ? consents.length > 0 : consents != null
  return signed || status === 'checked_in' || status === 'visa_check'
}

// ---- automated callers -----------------------------------------------------

/** Compares without giving away, by timing, how much matched. */
export async function sameSecret(a: string, b: string): Promise<boolean> {
  const digest = async (s: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))
  const [x, y] = await Promise.all([digest(a), digest(b)])
  return x.reduce((diff, byte, i) => diff | (byte ^ y[i]), 0) === 0
}

// ---- host session ----------------------------------------------------------

export async function requireHost(req: Request): Promise<string> {
  const { data } = await db.auth.getUser(bearer(req))
  if (!data.user) throw new HttpError(401, 'not_signed_in', 'Sign in to continue.')
  const host = must(await db.from('hosts').select('id').eq('id', data.user.id).maybeSingle())
  if (!host) throw new HttpError(403, 'not_a_host', 'This account does not have host access.')
  return host.id
}

// ---- documents -------------------------------------------------------------

export const INDIAN_IDS = ['masked_aadhaar', 'passport', 'driving_licence', 'voter_id'] as const
export const FOREIGN_IDS = ['passport_visa', 'oci_passport'] as const
export const requiredSides = (nationality: string) =>
  nationality === 'foreign' ? ['passport_page', 'visa_page'] : ['front', 'back']

/** Deletes the files, then marks the rows. In that order, so a failure is retried rather than lost. */
export async function removeDocuments(docs: { id: string; storage_path: string }[]) {
  if (docs.length === 0) return
  must(await db.storage.from(BUCKET).remove(docs.map((d) => d.storage_path)))
  must(await db.from('id_documents').update({ deleted_at: new Date().toISOString() })
    .in('id', docs.map((d) => d.id)).is('deleted_at', null).select('id'))
}

/** Today's date in India, as YYYY-MM-DD. */
export const todayIST = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10)
