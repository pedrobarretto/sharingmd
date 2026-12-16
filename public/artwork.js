// Exploded views on the same isometric grid, with an orange layer for each category.
export function artwork(kind) {
  const block = (x, y, w, depth, accent = false, details = '') => {
    const h = w / 2
    return `<g transform="translate(${x} ${y})" stroke="${accent ? '#23231f' : 'currentColor'}">
      <path fill="${accent ? '#ff8555' : 'var(--well)'}" d="M-${w} 0v${depth}l${w} ${h} ${w} -${h}V0"/>
      <path fill="${accent ? 'var(--brand)' : 'var(--edge)'}" d="M0 ${h}v${depth}l${w} -${h}V0Z"/>
      <path fill="${accent ? '#ffab83' : 'var(--surface)'}" d="M0 -${h} ${w} 0 0 ${h} -${w} 0Z"/>${details}</g>`
  }
  let layers
  if (kind === 'memories') {
    layers =
      block(66, 66, 36, 4) +
      block(66, 54, 36, 4, true) +
      block(66, 42, 36, 4, false, '<path d="M-16 0l17-8.5M-10 3l20-10M-4 6l14-7" />')
  } else if (kind === 'skills') {
    layers = [
      [66, 41],
      [46, 51],
      [86, 51],
      [66, 61],
      [66, 29],
    ]
      .map(([x, y], i) => block(x, y, 17, 18, i === 4))
      .join('')
  } else {
    layers = [65, 46, 27]
      .map((y, i) =>
        block(66, y, 32, 14, i === 1, '<path d="m-26 10 1 .5m4 2 1 .5m28 6 17-8.5" stroke-width="2.4"/>'),
      )
      .join('')
  }
  return `<svg class="art" viewBox="0 0 132 108" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round" stroke-linecap="round">
    <path d="m66 54 41 21-41 21-41-21Z" stroke="none" fill="currentColor" opacity=".08"/>
    <path d="M12 47h8m-4-4v8m91 14h8m-4-4v8M92 16h5m-2.5-2.5v5" stroke="var(--brand)"/>
    ${layers}</svg>`
}
