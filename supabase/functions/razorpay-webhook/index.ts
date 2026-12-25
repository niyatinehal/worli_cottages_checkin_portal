// Razorpay calls this when a payment goes through, so a booking is made even if the guest closes the page.
// Razorpay may call more than once; settle() makes one booking however often it's told.
import { findOrder, settle } from '../_shared/orders.ts'
import { validSignature } from '../_shared/razorpay.ts'

const reply = (status: number) => new Response(null, { status })

Deno.serve(async (req) => {
  if (req.method !== 'POST') return reply(405)
  const body = await req.text()
  if (!(await validSignature(body, req.headers.get('x-razorpay-signature') ?? ''))) return reply(401)
  try {
    const link = JSON.parse(body)?.payload?.payment_link?.entity?.id
    if (typeof link !== 'string') return reply(200) // an event we don't use
    const order = await findOrder('payment_link_id', link)
    if (order) await settle(order)
    return reply(200)
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e))
    return reply(500) // Razorpay tries again later
  }
})
