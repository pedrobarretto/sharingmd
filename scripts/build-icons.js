// Run with node scripts/build-icons.js after editing the ribbon in assets/icon.svg.
// Commit the rasters so building the native app only needs Apple's toolchain.
import sharp from 'sharp'
import { readFileSync } from 'node:fs'

const mark = readFileSync('assets/icon.svg', 'utf8')
await sharp(Buffer.from(mark)).resize(2048).png().toFile('assets/sharingmd-logo.png')

function tile(dark) {
  const shape =
    'M512 100C695 100 784 100 854 170S924 329 924 512 924 784 854 854 695 924 512 924 240 924 170 854 100 695 100 512 100 240 170 170 329 100 512 100Z'
  const color = dark
    ? ['#494a47', '#282926', '#181916', '#10100f']
    : ['#fff', '#fffdf8', '#f3f0e9', '#cbc7bd']
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
    <defs>
      <linearGradient id="face" x2="0" y2="1">
        <stop stop-color="${color[0]}"/><stop offset=".44" stop-color="${color[1]}"/>
        <stop offset=".96" stop-color="${color[2]}"/><stop offset="1" stop-color="${color[3]}"/>
      </linearGradient>
      <linearGradient id="rim" x2=".1" y2="1">
        <stop stop-color="#fff" stop-opacity="${dark ? 0.35 : 1}"/>
        <stop offset=".9" stop-color="#fff" stop-opacity=".04"/>
      </linearGradient>
      <filter id="shadow" x="-.2" y="-.2" width="1.4" height="1.5"><feGaussianBlur stdDeviation="17"/></filter>
    </defs>
    <path d="${shape}" fill="#160d05" transform="translate(0 22)" opacity=".26" filter="url(#shadow)"/>
    <path d="${shape}" fill="url(#face)" stroke="url(#rim)" stroke-width="5"/>
    <g transform="translate(226 224) scale(5.72)">
      ${mark.slice(mark.indexOf('<defs>'), mark.lastIndexOf('</svg>'))}
    </g>
  </svg>`)
}
for (const dark of [false, true]) {
  const name = dark ? 'sharingmd-dark' : 'sharingmd-avatar'
  await sharp(tile(dark))
    .png()
    .toFile('assets/' + name + '.png')
}
