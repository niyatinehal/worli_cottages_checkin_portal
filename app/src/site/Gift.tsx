import { useEffect, useRef, useState } from 'react'
import { CouponForm } from './CouponForm'
import { ScratchCard } from './ScratchCard'

/** A scratch card with the guest's code, then their dates, then the message for Airbnb. */
export function Gift({ code, percent, heading: Heading, ...stay }: {
  code: string
  percent?: number
  heading: 'h2' | 'h3'
  checkIn?: string | null
  checkOut?: string | null
  guests?: number
  isTaken: (checkIn: string, checkOut: string) => boolean
}) {
  const [revealed, setRevealed] = useState(false)
  const next = useRef<HTMLHeadingElement>(null)
  useEffect(() => { if (revealed) next.current?.focus({ preventScroll: true }) }, [revealed])
  return (
    <div className="s-gift">
      <ScratchCard code={code} percent={percent} onReveal={() => setRevealed(true)} />
      {revealed && <>
        <div className="s-head">
          <Heading ref={next} tabIndex={-1} className="s-applied">{percent ? `You've got ${percent}% off.` : `Your code is ${code}.`} When would you like to stay?</Heading>
          <p className="lede">Choose your dates and we'll write the message for you to send us on Airbnb.</p>
        </div>
        <CouponForm given code={code} heading={Heading} {...stay} />
      </>}
    </div>
  )
}
