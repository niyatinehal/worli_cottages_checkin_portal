import { useEffect, useRef, useState } from 'react'
import { Photo, type Shape } from './Photo'

export type Place = { id: string; name: string; area: 'Inside' | 'Outside'; text: string; alt: string; shape: Shape }

/** Every stop on the tour, in walking order. Ids are photo names in public/img/site. Only say what the photos show. */
export const places: Place[] = [
  { id: 'gate', name: 'The front gate', area: 'Outside', text: 'Blue gates and pink bougainvillea. This is where you arrive.', alt: 'Pink bougainvillea over the blue front gate', shape: 'wide' },
  { id: 'path', name: 'The garden path', area: 'Outside', text: 'A shaded walk between the trees to the cottage.', alt: 'A path lined with trees leading to the cottage', shape: 'tall' },
  { id: 'firepit', name: 'The fire pit', area: 'Outside', text: 'A brick fire pit on the lawn, right in front of the cottage.', alt: 'A round brick fire pit on the lawn in front of the cottage', shape: 'wide' },
  { id: 'hall', name: 'The main hall', area: 'Inside', text: 'A high tiled ceiling, warm lamps and a wall of windows.', alt: 'The main hall with chandeliers and a high tiled ceiling', shape: 'tall' },
  { id: 'living', name: 'The living room', area: 'Inside', text: 'Sofas and bookshelves, open to the breakfast counter.', alt: 'The living room, open to the breakfast counter under a pitched roof', shape: 'wide' },
  { id: 'lounge', name: 'The TV corner', area: 'Inside', text: 'Tall windows, a big rug and the TV.', alt: 'The TV corner with bookshelves and tall windows', shape: 'wide' },
  { id: 'dining', name: 'Long table dining', area: 'Inside', text: 'One long wooden table, next to the kitchen.', alt: 'A long wooden dining table next to the kitchen', shape: 'wide' },
  { id: 'bedroom', name: 'The bedrooms', area: 'Inside', text: 'A king bed under a sloping tiled roof. Book one of the five, or all of them.', alt: 'A double bed under a sloping tiled roof, with large windows', shape: 'tall' },
  { id: 'bathroom', name: 'The bathrooms', area: 'Inside', text: 'Green walls and a dark stone basin. There are six bathrooms.', alt: 'A bathroom with green walls and a dark stone basin', shape: 'tall' },
  { id: 'courtyard', name: 'The courtyard', area: 'Outside', text: 'Red floors, white walls and open sky.', alt: 'The red-floored courtyard with a motorcycle on the wall', shape: 'wide' },
  { id: 'hut', name: 'The thatched hut', area: 'Outside', text: 'A thatched hut under the trees in the garden.', alt: 'A thatched hut in the garden', shape: 'wide' },
  { id: 'cat', name: 'The resident cat', area: 'Outside', text: 'Will probably find you before you find it.', alt: 'A tabby cat walking towards the camera', shape: 'tall' },
]

/** Spots on the cover photo that can be tapped. Positions are .t-<id> in site.css. */
const spots = [['hall', 'Step inside'], ['firepit', 'Fire pit'], ['hut', 'Thatched hut']] as const

/** The cottage from outside. Tapping a spot moves the camera towards it, then opens that place. */
export function Explore({ onOpen }: { onOpen: (id: string) => void }) {
  const [going, setGoing] = useState('')
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  function go(id: string) {
    if (going) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return onOpen(id)
    setGoing(id)
    timer.current = setTimeout(() => { onOpen(id); setGoing('') }, 700)
  }
  return (
    <div className="t-stage">
      <div className={`t-scene${going ? ` go go-${going}` : ''}`}>
        <img src="/img/site/cover-2200.webp" srcSet="/img/site/cover-1100.webp 1100w, /img/site/cover-2200.webp 2200w" sizes="(max-width:900px) 800px, 1180px"
          alt="The cottage from the lawn, with the fire pit in front and the thatched hut to the right" width={2200} height={1002} loading="lazy" />
        {spots.map(([id, label]) => (
          <button key={id} type="button" className={`t-spot t-${id}`} onClick={() => go(id)}><i aria-hidden="true" />{label}</button>
        ))}
      </div>
    </div>
  )
}

/** One place at a time, full screen, with the others a tap away. */
export function Tour({ at, onMove, onClose }: { at: string | null; onMove: (id: string) => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const index = places.findIndex((p) => p.id === at)
  const place = places[index]
  const open = !!place
  useEffect(() => {
    if (open) dialog.current?.showModal()
    else dialog.current?.close()
  }, [open])
  useEffect(() => {
    dialog.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'center' })
  }, [at])
  const step = (by: number) => onMove(places[(index + by + places.length) % places.length].id)

  return (
    <dialog ref={dialog} className="t-dialog" aria-labelledby="tour-h" onClose={onClose}
      onKeyDown={(e) => { if (e.key === 'ArrowRight') step(1); if (e.key === 'ArrowLeft') step(-1) }}>
      {place && <>
        <img key={`${place.id}-bg`} className="t-blur" src={`/img/site/${place.id}-${place.shape === 'wide' ? 700 : 400}.webp`} alt="" />
        <button type="button" className="btn btn-line btn-sm t-close" onClick={onClose}>Close</button>
        <div className="t-room">
          <div key={place.id} className={`t-frame ${place.shape}`}>
            <Photo name={place.id} alt={place.alt} shape={place.shape} sizes={place.shape === 'wide' ? '(max-width:900px) 130vw, 1000px' : '(max-width:900px) 90vw, 500px'} />
          </div>
          <div className="t-card">
            <div className="t-words" aria-live="polite">
              <p className="eyebrow">{place.area}</p>
              <h2 id="tour-h">{place.name}</h2>
              <p>{place.text}</p>
            </div>
            <div className="t-go">
              <button type="button" className="btn btn-line" onClick={() => step(-1)} aria-label="Previous place">←</button>
              <button type="button" className="btn btn-line" onClick={() => step(1)} aria-label="Next place">→</button>
              <a className="btn btn-primary" href="#dates" onClick={onClose}>Check dates</a>
            </div>
            <ul className="t-chips" aria-label="Places">
              {places.map((p) => <li key={p.id}><button type="button" aria-current={p.id === at || undefined} onClick={() => onMove(p.id)}>{p.name}</button></li>)}
            </ul>
          </div>
        </div>
      </>}
    </dialog>
  )
}
