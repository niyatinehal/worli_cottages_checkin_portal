/** Tells the host on Discord. Never throws: a booking must work even when Discord doesn't. No names or contact details. */
export async function tellHost(content: string): Promise<void> {
  const url = Deno.env.get('DISCORD_WEBHOOK_URL')
  if (!url) return
  try {
    const res = await fetch(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(5000),
      body: JSON.stringify({ content: content.slice(0, 1900), allowed_mentions: { parse: [] } }),
    })
    await res.body?.cancel()
    if (!res.ok) console.error(`Discord answered ${res.status}`)
  } catch (e) {
    // Not the message: it can contain the webhook address, which is a secret.
    console.error(`Discord alert failed: ${e instanceof Error ? e.name : 'unknown'}`)
  }
}

/** Runs after the reply has gone, so the guest doesn't wait. */
export function later(work: Promise<unknown>) {
  (globalThis as { EdgeRuntime?: { waitUntil(p: Promise<unknown>): void } }).EdgeRuntime?.waitUntil(work)
}
