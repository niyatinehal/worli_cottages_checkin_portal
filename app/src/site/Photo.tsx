export type Shape = 'wide' | 'tall'
// Widths each photo is saved at in public/img/site, and the height of the larger one.
const SHAPES = { wide: { widths: [700, 1400], height: 636 }, tall: { widths: [400, 800], height: 1758 } }

/** A photo in two sizes. Width and height stop the page jumping while it loads. */
export function Photo({ name, alt, shape = 'wide', sizes, className }: { name: string; alt: string; shape?: Shape; sizes: string; className?: string }) {
  const { widths: [small, large], height } = SHAPES[shape]
  return <img className={className} src={`/img/site/${name}-${large}.webp`} alt={alt} width={large} height={height} loading="lazy"
    srcSet={`/img/site/${name}-${small}.webp ${small}w, /img/site/${name}-${large}.webp ${large}w`} sizes={sizes} />
}
