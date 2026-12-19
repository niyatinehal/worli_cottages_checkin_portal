import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import { headTags, llmsTxt, robotsTxt, sitemapXml } from './src/site/seo.ts'

// The showcase site should be found by search engines; the check-in sites stay out of them.
// Its page text is written into index.html after the build by scripts/prerender-site.mjs.
const showcaseHtml = (): Plugin => ({
  name: 'showcase-html',
  transformIndexHtml: (html) => html
    .replace(/<title>.*<\/title>/, '')
    .replace('<meta name="robots" content="noindex" />', headTags()),
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'robots.txt', source: robotsTxt() })
    this.emitFile({ type: 'asset', fileName: 'llms.txt', source: llmsTxt() })
    this.emitFile({ type: 'asset', fileName: 'sitemap.xml', source: sitemapXml(new Date().toISOString().slice(0, 10)) })
  },
})

// https://vite.dev/config/
// `--mode guest`, `--mode host` and `--mode site` build the three sites into dist/<mode> (see App.tsx).
export default defineConfig(({ mode }) => ({
  plugins: [react(), ...(mode === 'site' ? [showcaseHtml()] : [])],
  build: ['guest', 'host', 'site'].includes(mode) ? { outDir: `dist/${mode}`, emptyOutDir: true } : {},
}))
