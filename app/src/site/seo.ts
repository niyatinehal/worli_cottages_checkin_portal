// What search engines and link previews read about the showcase site. Used by vite.config.ts at build time.
// Only facts from the Airbnb listing: no ratings, prices or claims we can't back up.

export const SITE_URL = 'https://www.worlicottage.com'
export const LISTING_URL = 'https://www.airbnb.co.in/rooms/1830361434294852387'

export const TITLE = 'Worli Cottage | Farm Stay near Bangalore, Sidlakona'
// Kept under ~160 characters and the title under 60, so Google doesn't cut them off.
export const DESCRIPTION =
  'Farm stay on a working dairy farm in Sidlakona, 100 km from Bangalore. Book a room or the whole ' +
  '5-bedroom home for up to 15 guests. Pets welcome.'

/** The cover photo fills the top of the page and is cropped at the sides, so its width follows the screen's height too. */
export const HERO_SRCSET = '/img/site/cover-1100.webp 1100w, /img/site/cover-2200.webp 2200w'
export const HERO_SIZES = 'max(100vw, 190vh)'

const image = { url: `${SITE_URL}/img/cottages.jpg`, width: 1100, height: 501,
  alt: "Worli Cottage's tiled A-frame roofs and lawn, with palms and a thatched hut" }

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')

const structuredData = {
  '@context': 'https://schema.org',
  '@type': 'LodgingBusiness',
  '@id': `${SITE_URL}/#lodging`,
  name: 'Worli Cottage',
  description: DESCRIPTION,
  url: `${SITE_URL}/`,
  image: ['cottages', 'hall', 'dining', 'bedroom', 'courtyard', 'hut', 'grounds'].map((f) => `${SITE_URL}/img/${f}.jpg`),
  address: { '@type': 'PostalAddress', addressLocality: 'Sidlakona', addressRegion: 'Karnataka', addressCountry: 'IN' },
  numberOfRooms: 5,
  petsAllowed: true,
  amenityFeature: ['Kitchen', 'Wi-Fi', 'Air conditioning', 'Washing machine', 'Dryer', 'TV', 'Garden', 'Breakfast']
    .map((name) => ({ '@type': 'LocationFeatureSpecification', name, value: true })),
  sameAs: [LISTING_URL],
}

/** Tags for <head>. JSON-LD is data, not script, so the site's CSP (script-src 'self') doesn't block it. */
export function headTags(): string {
  return [
    `<title>${esc(TITLE)}</title>`,
    `<meta name="description" content="${esc(DESCRIPTION)}" />`,
    `<link rel="canonical" href="${SITE_URL}/" />`,
    `<meta name="robots" content="index, follow, max-image-preview:large" />`,
    `<meta name="theme-color" content="#a4473b" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="Worli Cottage" />`,
    `<meta property="og:locale" content="en_IN" />`,
    `<meta property="og:url" content="${SITE_URL}/" />`,
    `<meta property="og:title" content="${esc(TITLE)}" />`,
    `<meta property="og:description" content="${esc(DESCRIPTION)}" />`,
    `<meta property="og:image" content="${image.url}" />`,
    `<meta property="og:image:width" content="${image.width}" />`,
    `<meta property="og:image:height" content="${image.height}" />`,
    `<meta property="og:image:alt" content="${esc(image.alt)}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${esc(TITLE)}" />`,
    `<meta name="twitter:description" content="${esc(DESCRIPTION)}" />`,
    `<meta name="twitter:image" content="${image.url}" />`,
    `<link rel="preload" as="image" href="/img/site/cover-2200.webp" imagesrcset="${HERO_SRCSET}" imagesizes="${HERO_SIZES}" fetchpriority="high" />`,
    `<script type="application/ld+json">${JSON.stringify(structuredData).replace(/</g, '\\u003c')}</script>`,
  ].join('\n    ')
}

export const robotsTxt = () => `User-agent: *\nAllow: /\n\nSitemap: ${SITE_URL}/sitemap.xml\n`

export const sitemapXml = (lastmod: string) => `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
  <url>
    <loc>${SITE_URL}/</loc>
    <lastmod>${lastmod}</lastmod>
${structuredData.image.map((src) => `    <image:image><image:loc>${src}</image:loc></image:image>`).join('\n')}
  </url>
</urlset>
`

/** A plain summary for AI search tools (llmstxt.org). Facts only, same as the page. */
export const llmsTxt = () => `# Worli Cottage

> A farm stay on a working dairy farm (Worli Dairy) in Sidlakona, Karnataka, India, about 100 km from Bangalore.

- Five bedrooms, each with a king bed, and six bathrooms.
- Book the whole home for up to 15 guests, or a single room.
- Farm-to-table breakfast made with milk, curd and butter from the farm.
- Central courtyard, lawns, outdoor seating, kitchen, Wi-Fi, air conditioning, washing machine and dryer.
- Pets are welcome.
- Book and pay on the website. Free cancellation until 7 days before check-in.
- Open to workshops, dinners and retreats hosted by chefs, facilitators, artists and small communities.

## Links

- [Website](${SITE_URL}/): photos, prices, availability, booking and FAQ
- [Terms, refunds and privacy](${SITE_URL}/terms)
`
