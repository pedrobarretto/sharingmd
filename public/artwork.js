// Exploded views on the same isometric grid, with an orange layer for each category.
// Each .layer can move on its own, so a page may take the drawing apart.
export function artwork(kind) {
  const block = (x, y, w, depth, accent = false, details = '') => {
    const h = w / 2
    return `<g transform="translate(${x} ${y})" stroke="${accent ? '#23231f' : 'currentColor'}">
      <path fill="${accent ? '#ff8555' : 'var(--well)'}" d="M-${w} 0v${depth}l${w} ${h} ${w} -${h}V0"/>
      <path fill="${accent ? 'var(--brand)' : 'var(--edge)'}" d="M0 ${h}v${depth}l${w} -${h}V0Z"/>
      <path fill="${accent ? '#ffab83' : 'var(--surface)'}" d="M0 -${h} ${w} 0 0 ${h} -${w} 0Z"/>${details}</g>`
  }
  const text = '<path d="M-16 0l17-8.5M-10 3l20-10M-4 6l14-7" />'
  const lights = '<path d="m-26 10 1 .5m4 2 1 .5m28 6 17-8.5" stroke-width="2.4"/>'
  let layers
  if (kind === 'library') {
    layers = [
      block(66, 70, 42, 13, false, '<path d="m-34 11.5 1 .5m4 2 1 .5m40 6 17-8.5" stroke-width="2.4"/>'),
      block(66, 50, 42, 8, true, '<path d="m-21 -10.5 42 21M-21 10.5l42-21"/>'),
      block(66, 31, 42, 4, false, '<path d="M-20 1l22-11M-13 4.500l24-12M-6 8l18-9"/>'),
    ]
  } else if (kind === 'memories') {
    layers = [block(66, 66, 36, 4), block(66, 54, 36, 4, true), block(66, 42, 36, 4, false, text)]
  } else if (kind === 'skills') {
    const base = [
      [66, 41],
      [46, 51],
      [86, 51],
      [66, 61],
    ]
    layers = [base.map(([x, y]) => block(x, y, 17, 18)).join(''), block(66, 29, 17, 18, true)]
  } else layers = [65, 46, 27].map((y, i) => block(66, y, 32, 14, i === 1, lights))
  return `<svg class="art" viewBox="0 0 132 108" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round" stroke-linecap="round">
    <path d="m66 54 41 21-41 21-41-21Z" stroke="none" fill="currentColor" opacity=".08"/>
    <path d="M12 47h8m-4-4v8m91 14h8m-4-4v8M92 16h5m-2.5-2.5v5" stroke="var(--brand)"/>
    ${layers.map((layer) => `<g class="layer">${layer}</g>`).join('')}</svg>`
}

// Mirrors the native connection indicator. The bars stay still with reduced motion.
export const signal = () => `<svg class="signal" aria-hidden="true" viewBox="0 0 44 32" fill="currentColor">
  ${[10, 18, 12, 30, 21, 10, 16].map((h, i) =>
    `<rect x="${i * 6 + 2}" y="${16 - h / 2}" width="3.5" height="${h}" rx="1.75"/>`,
  ).join('')}</svg>`
