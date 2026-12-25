import { useEffect, useRef, useState } from 'react'
import { ScratchCard } from './ScratchCard'

/** A scratch card with the guest's code. Once revealed, the coupon is ready to use on their booking. */
export function Gift({ code, percent, heading: Heading, href, onReveal }: {
  code: string
  percent?: number
  heading: 'h2' | 'h3'
  /** Where the guest chooses their dates. */
  href: string
  onReveal?: () => void
}) {
  const [revealed, setRevealed] = useState(false)
  const next = useRef<HTMLHeadingElement>(null)
  useEffect(() => { if (revealed) next.current?.focus({ preventScroll: true }) }, [revealed])
  return (
    <div className="s-gift">
      <ScratchCard code={code} percent={percent} onReveal={() => { setRevealed(true); onReveal?.() }} />
      {revealed && (
        <div className="s-head">
          <Heading ref={next} tabIndex={-1} className="s-applied">{percent ? `You've got ${percent}% off.` : `Your code is ${code}.`}</Heading>
          <p className="lede">We've added it to your booking. Choose your dates to see your price.</p>
          <div><a className="btn btn-primary" href={href}>Choose your dates</a></div>
        </div>
      )}
    </div>
  )
}
