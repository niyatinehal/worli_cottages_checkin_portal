import { useEffect, useRef, useState, type PointerEvent } from 'react'

const COLS = 16
const ROWS = 6
/** Share of the card to scratch before the rest clears by itself. */
const ENOUGH = 0.45

/** Hides a code under a layer to scratch off. The button does the same for keyboards and screen readers. */
export function ScratchCard({ code, percent, onReveal }: { code: string; percent?: number; onReveal: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const last = useRef<{ x: number; y: number } | null>(null)
  const cleared = useRef(new Set<number>())
  const [open, setOpen] = useState(false)

  useEffect(() => {
    const el = canvas.current
    const ctx = el?.getContext('2d')
    if (!el || !ctx) return
    const ratio = Math.min(window.devicePixelRatio || 1, 2)
    const { clientWidth: w, clientHeight: h } = el
    el.width = w * ratio
    el.height = h * ratio
    ctx.scale(ratio, ratio)
    const foil = ctx.createLinearGradient(0, 0, w, h)
    for (const [at, colour] of [[0, '#8f3a30'], [0.5, '#b9584a'], [1, '#8f3a30']] as const) foil.addColorStop(at, colour)
    ctx.fillStyle = foil
    ctx.fillRect(0, 0, w, h)
    ctx.fillStyle = 'rgba(255,255,255,.14)'
    for (let y = 12; y < h; y += 24) for (let x = (y % 48 === 12 ? 12 : 24); x < w; x += 24) { ctx.beginPath(); ctx.arc(x, y, 2, 0, 7); ctx.fill() }
    ctx.fillStyle = '#fff'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = `700 22px ${getComputedStyle(el).fontFamily}`
    ctx.fillText('Scratch here', w / 2, h / 2)
    ctx.globalCompositeOperation = 'destination-out'
    ctx.lineCap = 'round'
    ctx.lineWidth = 44
  }, [])

  function reveal() {
    if (open) return
    setOpen(true)
    onReveal()
  }

  function scratch(e: PointerEvent<HTMLCanvasElement>) {
    const from = last.current
    const ctx = canvas.current?.getContext('2d')
    if (!from || !ctx || open) return
    const box = e.currentTarget.getBoundingClientRect()
    const to = { x: e.clientX - box.left, y: e.clientY - box.top }
    ctx.beginPath()
    ctx.moveTo(from.x, from.y)
    ctx.lineTo(to.x, to.y)
    ctx.stroke()
    // Walk along the stroke, so a fast swipe counts as much as a slow one.
    const steps = Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / 8) || 1
    for (let i = 0; i <= steps; i++) {
      const x = from.x + ((to.x - from.x) * i) / steps
      const y = from.y + ((to.y - from.y) * i) / steps
      for (const dy of [-14, 0, 14]) {
        const col = Math.floor((x / box.width) * COLS)
        const row = Math.floor(((y + dy) / box.height) * ROWS)
        if (col >= 0 && col < COLS && row >= 0 && row < ROWS) cleared.current.add(row * COLS + col)
      }
    }
    last.current = to
    if (cleared.current.size >= COLS * ROWS * ENOUGH) reveal()
  }

  return (
    <div className="s-scratch-wrap">
      <div className={`s-scratch${open ? ' open' : ''}`}>
        <div className="s-prize" aria-hidden={!open}>
          {percent && <strong>{percent}% off</strong>}
          <span>{open ? '🎉 Your coupon code' : 'Your coupon code'}</span>
          <b>{code}</b>
        </div>
        <canvas ref={canvas} aria-hidden="true"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId)
            const box = e.currentTarget.getBoundingClientRect()
            last.current = { x: e.clientX - box.left, y: e.clientY - box.top }
            scratch(e)
          }}
          onPointerMove={scratch} onPointerUp={() => { last.current = null }} onPointerCancel={() => { last.current = null }} />
      </div>
      {!open && <button type="button" className="linkbtn" onClick={reveal}>Or tap to reveal your code</button>}
    </div>
  )
}
