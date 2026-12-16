// Optional source export. The Mac build only needs the checked-in PNGs.
const { chromium } = require('playwright')
const { readFileSync } = require('node:fs')
const { resolve } = require('node:path')

async function render() {
  const html = readFileSync(resolve(__dirname, 'artwork.html'), 'utf8')
    .replace(/url\(([^#)]+)\)/g, (_, file) => {
      const type = file.endsWith('.svg') ? 'image/svg+xml' : 'font/woff2'
      const bytes = readFileSync(resolve(__dirname, file))
      return `url(data:${type};base64,${bytes.toString('base64')})`
    })
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
  try {
    for (const scale of [1, 2]) {
      const page = await browser.newPage({ viewport: { width: 680, height: 396 }, deviceScaleFactor: scale })
      await page.setContent(html)
      const loaded = await page.evaluate(async () => {
        await document.fonts.ready
        return [...document.fonts].every(font => font.status === 'loaded')
      })
      if (!loaded) throw Error('Verifique as fontes do site antes de exportar.')
      const output = scale === 1 ? 'background.png' : 'background@2x.png'
      await page.screenshot({ path: resolve(__dirname, output) })
    }
  } finally {
    await browser.close()
  }
}

render().catch(error => {
  console.error(error)
  process.exitCode = 1
})
