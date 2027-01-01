import { useEffect, useRef, useState, type ReactNode } from 'react'

/** Wooden doors that swing open on the booking form as it scrolls into view. Only decoration: clicks go through them. */
export function Doors({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  const [state, setState] = useState<'shut' | 'opening' | 'gone'>('shut')
  useEffect(() => {
    if (!box.current) return
    const seen = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) { setState('opening'); seen.disconnect() } }, { rootMargin: '0px 0px -30% 0px' })
    seen.observe(box.current)
    return () => seen.disconnect()
  }, [])
  useEffect(() => {
    if (state !== 'opening') return
    const timer = setTimeout(() => setState('gone'), 1700)
    return () => clearTimeout(timer)
  }, [state])
  return (
    <div className="s-doorway" ref={box}>
      {children}
      {state !== 'gone' && <div className={`s-doors ${state}`} aria-hidden="true"><i /><i /></div>}
    </div>
  )
}
