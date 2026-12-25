import { z } from './deps.ts'

/** An error whose message is safe to show to the guest or host. */
export class HttpError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message)
  }
}

// Guest site, host site, showcase site, and local dev.
const allowedOrigins = [
  Deno.env.get('MAIN_SITE_URL') ?? 'https://worlicottage.com',
  'https://www.worlicottage.com',
  Deno.env.get('SITE_URL') ?? 'https://checkin.worlicottage.com',
  Deno.env.get('HOST_SITE_URL') ?? 'https://host.worlicottage.com',
  'http://localhost:5173',
]

function headers(req: Request): Record<string, string> {
  const origin = req.headers.get('origin') ?? ''
  return {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
    'Vary': 'Origin',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
    ...(allowedOrigins.includes(origin) ? { 'Access-Control-Allow-Origin': origin } : {}),
  }
}

type Handler<T> = (body: T, req: Request) => Promise<unknown>

/** Serves one JSON POST endpoint. */
export const serve = <T>(schema: z.ZodType<T>, handler: Handler<T>) => Deno.serve(answer(schema, handler))

/** Answers one JSON POST request: CORS, body validation and error replies. */
export function answer<T>(schema: z.ZodType<T>, handler: Handler<T>) {
  return async (req: Request): Promise<Response> => {
    const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: headers(req) })
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: headers(req) })
    try {
      if (req.method !== 'POST') throw new HttpError(405, 'method_not_allowed', 'Use POST.')
      const raw = await req.text()
      if (raw.length > 50_000) throw new HttpError(413, 'too_large', 'That request is too large.')
      let json: unknown
      try {
        json = JSON.parse(raw || '{}')
      } catch {
        throw new HttpError(400, 'invalid_json', 'The request is not valid JSON.')
      }
      const parsed = schema.safeParse(json)
      if (!parsed.success) {
        return reply(400, {
          error: 'invalid_input',
          message: 'Check the highlighted fields.',
          fields: parsed.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message })),
        })
      }
      return reply(200, await handler(parsed.data, req))
    } catch (e) {
      if (e instanceof HttpError) return reply(e.status, { error: e.code, message: e.message })
      // Logged for us; details never go to the caller.
      console.error(e instanceof Error ? e.message : JSON.stringify(e))
      return reply(500, { error: 'server_error', message: 'Something went wrong. Please try again.' })
    }
  }
}

/** Unwraps a Supabase result, turning a database error into a 500. */
export function must<T>(result: { data: T; error: { message: string } | null }): NonNullable<T> {
  if (result.error) throw new Error(result.error.message)
  return result.data as NonNullable<T>
}
