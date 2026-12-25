// Razorpay over its REST API. Guests pay on Razorpay's own page, so no card data or outside script touches our site.
const API = Deno.env.get('RAZORPAY_API_URL') ?? 'https://api.razorpay.com/v1'

export const paymentsReady = () => !!(Deno.env.get('RAZORPAY_KEY_ID') && Deno.env.get('RAZORPAY_KEY_SECRET'))

async function call<T>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      Authorization: `Basic ${btoa(`${Deno.env.get('RAZORPAY_KEY_ID')}:${Deno.env.get('RAZORPAY_KEY_SECRET')}`)}`,
      'Content-Type': 'application/json', ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  })
  const data = await res.json().catch(() => null)
  // Only the code: descriptions can repeat what the guest typed.
  if (!res.ok) throw new Error(`Razorpay ${method} ${path.split('/')[1]} answered ${res.status} ${data?.error?.code ?? ''}`)
  return data as T
}

export type Link = {
  id: string; short_url: string; status: string; amount_paid: number
  payments: { payment_id: string; status: string }[] | null
}

export const createLink = (o: {
  orderId: string; rupees: number; description: string; name: string; phone: string; email: string; returnUrl: string; expires: Date
}) => call<Link>('POST', '/payment_links', {
  amount: o.rupees * 100, // paise
  currency: 'INR', accept_partial: false, reference_id: o.orderId, description: o.description,
  expire_by: Math.floor(o.expires.getTime() / 1000),
  customer: { name: o.name, contact: o.phone, email: o.email },
  notify: { sms: false, email: false }, reminder_enable: false,
  callback_url: o.returnUrl, callback_method: 'get',
})
export const fetchLink = (id: string) => call<Link>('GET', `/payment_links/${id}`)
export const cancelLink = (id: string) => call<Link>('POST', `/payment_links/${id}/cancel`)

/** Safe to repeat: the same order always sends the same key, so Razorpay refunds it once. */
export const refund = (paymentId: string, rupees: number, orderId: string) =>
  call<{ id: string; status: string }>('POST', `/payments/${paymentId}/refund`, { amount: rupees * 100 }, { 'X-Refund-Idempotency': `refund-${orderId}` })

export async function validSignature(body: string, signature: string): Promise<boolean> {
  const secret = Deno.env.get('RAZORPAY_WEBHOOK_SECRET')
  if (!secret || !/^[0-9a-f]{64}$/i.test(signature)) return false
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify'])
  return crypto.subtle.verify('HMAC', key, Uint8Array.from(signature.match(/../g)!, (h) => parseInt(h, 16)), new TextEncoder().encode(body))
}
