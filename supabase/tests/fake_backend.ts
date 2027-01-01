// The real Edge Functions on an in-memory Postgres with our own migrations, plus a stand-in for Razorpay, Airbnb's
// calendars and Discord. Needs no Docker or internet, and never touches the live project or real money.
//
// Used by booking_test.ts. It can also back the site for a look around (then `npm run dev` in app/ with
// VITE_SUPABASE_URL=http://127.0.0.1:54399 and any VITE_SUPABASE_ANON_KEY):
//   npx deno run -A --config supabase/functions/deno.json supabase/tests/fake_backend.ts
import { PGlite } from 'npm:@electric-sql/pglite@0.3'

const root = new URL('../', import.meta.url)
export const HOME = '1830361434294852387'
// Room 1 is on sale in the tests. FAKE_ROOMS=5 sells all five, for looking around.
const ROOMS = ['111111', '222222', '333333', '444444', '555555'].slice(0, Number(Deno.env.get('FAKE_ROOMS') ?? 1))
const HOST = '00000000-0000-4000-8000-00000000000a'
export const PORT = Number(Deno.env.get('FAKE_PORT') ?? 54399)

const db = new PGlite()
await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth; create schema storage; create schema cron; create schema vault; create schema net; create schema extensions;
  create table auth.users(id uuid primary key, email text);
  create function auth.uid() returns uuid language sql stable as $$ select (nullif(current_setting('request.jwt.claims', true),'')::json->>'sub')::uuid $$;
  create table storage.buckets(id text primary key, name text, public bool, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects(id uuid default gen_random_uuid(), bucket_id text, name text);
  create function cron.schedule(text,text,text) returns bigint language sql as 'select 1::bigint';
  create function cron.unschedule(text) returns boolean language sql as 'select true';
  create view vault.decrypted_secrets as select ''::text name, ''::text decrypted_secret;
  create function net.http_post(url text, body jsonb, headers jsonb, timeout_milliseconds int) returns bigint language sql as 'select 1::bigint';`)
for (const f of [...Deno.readDirSync(new URL('migrations', root))].map((e) => e.name).sort()) {
  await db.exec(Deno.readTextFileSync(new URL(`migrations/${f}`, root)).replace(/create extension[^;]*;/gi, ''))
}
// deno-lint-ignore no-explicit-any
export type Row = Record<string, any>
export const sql = async (text: string): Promise<Row[]> => (await db.exec(text)).at(-1)!.rows as Row[]

// ---- a small part of Supabase's REST API -----------------------------------

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const lit = (v: unknown) => (v === null || v === undefined ? 'null' : `'${(typeof v === 'object' ? JSON.stringify(v) : String(v)).replaceAll("'", "''")}'`)
const OPS: Record<string, string> = { eq: '=', neq: '<>', gt: '>', gte: '>=', lt: '<', lte: '<=' }
const links: Record<string, string> = { stay_options: 'stay_option_id', bookings: 'booking_id', coupons: 'coupon_id' }

function where(q: URLSearchParams): string {
  const parts = [...q].filter(([k]) => !['select', 'order', 'limit'].includes(k)).map(([k, v]) => {
    if (v === 'not.is.null') return `t.${k} is not null`
    if (v === 'is.null') return `t.${k} is null`
    const list = v.match(/^in\.\((.*)\)$/)?.[1]
    if (list) return `t.${k} in (${list.split(',').map((x) => lit(x.replaceAll('"', ''))).join(', ')})`
    const [op, ...rest] = v.split('.')
    if (!OPS[op]) throw new Error(`fake backend: unknown filter ${k}=${v}`)
    return `t.${k} ${OPS[op]} ${lit(rest.join('.'))}`
  })
  return parts.length ? ` where ${parts.join(' and ')}` : ''
}
const columns = (select: string) => (select.match(/\w+(\([^)]*\))?|\*/g) ?? ['*']).map((c) => {
  const [, table, inner] = c.match(/^(\w+)\((.*)\)$/) ?? []
  return table ? `(select row_to_json(x) from (select ${inner} from public.${table} where id = t.${links[table]}) x) as ${table}` : `t.${c}`
}).join(', ')

async function rest(req: Request, url: URL): Promise<Response> {
  const name = url.pathname.replace('/rest/v1/', '')
  const q = url.searchParams
  try {
    let rows: Row[]
    if (name.startsWith('rpc/')) {
      const args = Object.entries(await req.json()).map(([k, v]) => `${k} => ${lit(v)}`).join(', ')
      return json((await sql(`select to_json(public.${name.slice(4)}(${args})) as r`))[0].r)
    } else if (req.method === 'GET') {
      const order = q.get('order') ? ` order by ${q.get('order')!.split(',').map((o) => `t.${o.replace('.', ' ')}`).join(', ')}` : ''
      rows = (await sql(`select coalesce(json_agg(r), '[]') as r from (select ${columns(q.get('select') ?? '*')} from public.${name} t${where(q)}${order}) r`))[0].r
    } else if (req.method === 'PATCH') {
      const set = Object.entries(await req.json()).map(([k, v]) => `${k} = ${lit(v)}`).join(', ')
      rows = await sql(`update public.${name} t set ${set}${where(q)} returning t.id`)
    } else throw new Error(`fake backend: ${req.method} ${name}`)
    return json(req.headers.get('accept')?.includes('pgrst.object') ? rows[0] : rows)
  } catch (e) {
    const { code, message } = e as { code?: string; message: string }
    return json({ code, message }, 400)
  }
}

// ---- Razorpay, Airbnb and Discord ------------------------------------------

type Link = { id: string; short_url: string; status: string; amount: number; amount_paid: number; expire_by: number; callback_url: string; payments: Row[] | null }
export const razorpay = { links: new Map<string, Link>(), refunds: new Map<string, { payment: string; amount: number }>(), refundCalls: 0, down: false }
export const discord: string[] = []
/** Airbnb's calendar text for each listing. */
export const airbnb: { calendars: Record<string, string>; down: boolean } = { calendars: {}, down: false }
export const event = (from: string, to: string) =>
  `BEGIN:VEVENT\r\nDTSTART;VALUE=DATE:${from.replaceAll('-', '')}\r\nDTEND;VALUE=DATE:${to.replaceAll('-', '')}\r\nSUMMARY:Reserved\r\nEND:VEVENT\r\n`

/** The guest pays on Razorpay's page. */
export function pay(linkId: string): string {
  const link = razorpay.links.get(linkId)!
  if (link.status !== 'created') return link.callback_url
  Object.assign(link, { status: 'paid', amount_paid: link.amount, payments: [{ payment_id: `pay_${linkId.slice(6)}`, status: 'captured', amount: link.amount }] })
  return `${link.callback_url}&razorpay_payment_link_status=paid`
}

async function razorpayApi(req: Request, path: string): Promise<Response> {
  if (razorpay.down) return json({ error: { code: 'SERVER_ERROR' } }, 503)
  if (req.headers.get('authorization') !== `Basic ${btoa('rzp_test_fake:fake')}`) return json({ error: { code: 'BAD_REQUEST_ERROR' } }, 401)
  const body = req.method === 'POST' ? await req.json().catch(() => null) : null
  if (path === '/payment_links') {
    if (body.currency !== 'INR' || body.expire_by < Date.now() / 1000 + 900) return json({ error: { code: 'BAD_REQUEST_ERROR' } }, 400)
    const id = `plink_${crypto.randomUUID().slice(0, 8)}`
    const link = { ...body, id, short_url: `http://127.0.0.1:${PORT}/pay/${id}`, status: 'created', amount_paid: 0, payments: null }
    razorpay.links.set(id, link)
    return json(link)
  }
  const [, , id, action] = path.split('/')
  if (path.startsWith('/payment_links/')) {
    const link = razorpay.links.get(id)!
    if (action === 'cancel') {
      if (link.status !== 'created') return json({ error: { code: 'BAD_REQUEST_ERROR' } }, 400)
      link.status = 'cancelled'
    }
    return json(link)
  }
  const key = req.headers.get('x-refund-idempotency')!
  razorpay.refundCalls++
  razorpay.refunds.set(key, { payment: id, amount: body.amount })
  return json({ id: `rfnd_${key.slice(-8)}`, status: 'processed' })
}

const realFetch = globalThis.fetch
globalThis.fetch = async (input, init) => {
  const req = new Request(input, init)
  const url = new URL(req.url)
  if (url.host === 'supabase.test') {
    if (url.pathname.startsWith('/rest/')) return rest(req, url)
    // Auth: the only session is the host's.
    return req.headers.get('authorization') === 'Bearer host-session' ? json({ id: HOST, aud: 'authenticated', email: 'host@example.com' }) : json({ message: 'no session' }, 401)
  }
  if (url.host === 'razorpay.test') return razorpayApi(req, url.pathname)
  if (url.host === 'ical.test') {
    return airbnb.down ? new Response(null, { status: 500 })
      : new Response(`BEGIN:VCALENDAR\r\n${airbnb.calendars[url.pathname.slice(1)] ?? ''}END:VCALENDAR\r\n`)
  }
  if (url.host === 'discord.test') {
    discord.push((await req.json()).content)
    return new Response(null, { status: 204 })
  }
  return realFetch(input, init)
}

// ---- the functions themselves ----------------------------------------------

for (const [k, v] of Object.entries({
  SUPABASE_URL: 'http://supabase.test', SERVICE_ROLE_KEY: 'fake', GUEST_TOKEN_SECRET: 'fake-guest-secret-fake-guest-secret',
  RAZORPAY_API_URL: 'http://razorpay.test', RAZORPAY_KEY_ID: 'rzp_test_fake', RAZORPAY_KEY_SECRET: 'fake', RAZORPAY_WEBHOOK_SECRET: 'fake-webhook',
  DISCORD_WEBHOOK_URL: 'https://discord.test/hook', AIRBNB_ICAL_URL: [HOME, ...ROOMS].map((l) => `${l}=https://ical.test/${l}`).join(','),
})) Deno.env.set(k, v)

type Handler = (req: Request) => Response | Promise<Response>
const handlers: Record<string, Handler> = {}
const realServe = Deno.serve
for (const name of ['availability', 'site-coupon', 'quote', 'create-booking', 'booking-status', 'cancel-booking', 'razorpay-webhook', 'calendar-feed', 'manage-order']) {
  // Each function starts its own server when loaded. Keep the handler instead.
  Object.defineProperty(Deno, 'serve', { configurable: true, value: (h: Handler) => { handlers[name] = h } })
  await import(`../functions/${name}/index.ts`)
}
Object.defineProperty(Deno, 'serve', { configurable: true, value: realServe })
export const run = async (name: string, req: Request) => await handlers[name](req)

/** Test prices: the whole home, and each room on sale with its own calendar. */
await sql(`insert into auth.users values ('${HOST}', 'host@example.com'); insert into public.hosts (id, name, email) values ('${HOST}', 'Test Host', 'host@example.com');
  update public.stay_options set weekday_price = 1000, weekend_price = 1500, cleaning_fee = 200, active = true where is_home;
  ${ROOMS.map((l, i) => `update public.stay_options set weekday_price = 300, weekend_price = 400, listing = '${l}', active = true where name = 'Room ${i + 1}';`).join('\n  ')}
  insert into public.coupons (code, label, discount_percent, on_site) values ('TEST30', 'Test coupon', 30, true), ('TEST@20', 'Test with @', 20, false); select 1`)

/** Without its keys, guests reserve and the host arranges payment. */
export const connectRazorpay = (on: boolean) => (on ? Deno.env.set('RAZORPAY_KEY_ID', 'rzp_test_fake') : Deno.env.delete('RAZORPAY_KEY_ID'))

if (import.meta.main) {
  if (Deno.env.get('FAKE_NO_PAYMENTS')) connectRazorpay(false)
  // Three nights from today are taken on Airbnb, for two nights.
  const day = (n: number) => new Date(Date.now() + 5.5 * 3600_000 + n * 86_400_000).toISOString().slice(0, 10)
  airbnb.calendars[HOME] = event(day(3), day(5))
  realServe({ port: PORT, hostname: '127.0.0.1' }, async (req) => {
    const url = new URL(req.url)
    const link = url.pathname.match(/^\/pay\/(\w+)$/)?.[1]
    if (link && req.method === 'POST') return Response.redirect(pay(link), 303)
    if (link) {
      const { amount } = razorpay.links.get(link)!
      return new Response(`<!doctype html><meta name="viewport" content="width=device-width"><title>Pretend payment</title>
        <body style="font:18px system-ui;max-width:420px;margin:60px auto;padding:0 20px"><h1>Pretend payment page</h1>
        <p>Razorpay's own page appears here on the real site. No money moves.</p>
        <form method="post"><button style="font:inherit;padding:12px 20px">Pay ₹${(amount / 100).toLocaleString('en-IN')}</button></form>`,
      { headers: { 'Content-Type': 'text/html; charset=utf-8' } })
    }
    const name = url.pathname.replace('/functions/v1/', '')
    return handlers[name] ? run(name, req) : new Response(null, { status: 404 })
  })
}
