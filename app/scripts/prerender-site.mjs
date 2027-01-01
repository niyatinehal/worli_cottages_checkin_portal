// Writes the showcase page's HTML into dist/site/index.html, so search engines and link previews
// see the full text without running JavaScript. The browser then takes it over (hydrateRoot in main.tsx).
// Run after `vite build --mode site` (npm run build:site does both).
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createElement, Suspense } from 'react'
import { renderToString } from 'react-dom/server'
import { createServer } from 'vite'

const root = join(import.meta.dirname, '..')

const notFound = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="robots" content="noindex" />
<title>Page not found | Worli Cottage</title>
</head>
<body>
<h1>We couldn't find that page</h1>
<p><a href="/">Go to Worli Cottage</a>, a farm stay on a working dairy farm in Sidlakona.</p>
</body>
</html>
`
const vite = await createServer({ root, mode: 'site', logLevel: 'error', server: { middlewareMode: true }, appType: 'custom' })
try {
  const { default: SiteApp } = await vite.ssrLoadModule('/src/site/SiteApp.tsx')
  // Same tree as App.tsx renders in site mode, so the browser's first render matches.
  const html = renderToString(createElement(Suspense, { fallback: null }, createElement(SiteApp)))
  // The headline is split into styled parts, so look at the text without its tags.
  if (!html.replace(/<[^>]*>/g, '').includes('Wake up on a working dairy farm')) throw new Error('Prerender produced no page text')

  const file = join(root, 'dist/site/index.html')
  const page = readFileSync(file, 'utf8')
  if (!page.includes('<div id="root"></div>')) throw new Error('index.html has no empty #root to fill')
  writeFileSync(file, page.replace('<div id="root"></div>', `<div id="root">${html}</div>`))

  // The other pages. Codes and booking links are private, so search engines are told to stay away from those two.
  for (const [name, component, title, mustSay, index] of [
    ['offer', 'OfferPage', 'Use your coupon', 'Use your coupon', false],
    ['booking', 'BookingPage', 'Your booking', 'Your booking', false],
    ['terms', 'TermsPage', 'Terms, refunds and privacy', 'Cancellations and refunds', true],
  ]) {
    const { default: Component } = await vite.ssrLoadModule(`/src/site/${component}.tsx`)
    const body = renderToString(createElement(Suspense, { fallback: null }, createElement(Component)))
    if (!body.includes(mustSay)) throw new Error(`Prerender produced no ${name} page`)
    let out = page
      .replace(/<title>.*<\/title>/, `<title>${title} | Worli Cottage</title>`)
      .replace(/<link rel="canonical"[^>]*>\s*/, '')
      .replace(/<meta property="og:url"[^>]*>\s*/, '')
      .replace(/<link rel="preload" as="image"[^>]*>\s*/, '')
      .replace(/<script type="application\/ld\+json">.*?<\/script>/, '')
      .replace('<div id="root"></div>', () => `<div id="root">${body}</div>`)
    if (!index) {
      out = out.replace(/<meta name="robots"[^>]*>/, '<meta name="robots" content="noindex" />')
      if (!out.includes('content="noindex"')) throw new Error(`The ${name} page must not be indexed`)
    }
    writeFileSync(join(root, `dist/site/${name}.html`), out)
  }

  // The showcase has four pages, so unknown addresses should say "not found" (404) instead of showing the
  // homepage with 200, which search engines count as soft 404s. Cloudflare Pages serves 404.html with a
  // 404 status once the catch-all rule the check-in sites need is gone.
  writeFileSync(join(root, 'dist/site/_redirects'), '# The showcase has no client-side routes, and Pages serves offer.html at /offer and so on; see scripts/prerender-site.mjs.\n')
  writeFileSync(join(root, 'dist/site/404.html'), notFound)
  console.log(`Prerendered the showcase into dist/site/index.html (${Math.round(html.length / 1024)} KB of HTML)`)
} finally {
  await vite.close()
}
