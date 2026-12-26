import { locale, tr } from './language.js'

// Daily columns for the reports of this device. Each day is one stop for the keyboard and shows its
// values on focus or hover. Heights arrive through data-size, so a filter moves the columns it keeps.
const ceiling = (value) => {
  const unit = 10 ** Math.floor(Math.log10(Math.max(1, value)))
  // The middle line needs a round number too.
  const steps = unit > 1 ? [1, 1.2, 1.6, 2, 2.4, 3, 4, 5, 6, 8, 10] : [1, 2, 4, 6, 8, 10]
  return steps.map((step) => Math.round(step * unit)).find((top) => top >= value)
}
const dates = (timeZone) => new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', timeZone })

export function columns({ days, series, format, timeZone, label, small = false }) {
  const date = dates(timeZone)
  const sum = (day) => series.reduce((total, { key }) => total + day[key], 0)
  const top = ceiling(Math.max(...days.map(sum)))
  const last = days.length - 1
  const named = (i) => (small ? i === 0 || i === last : last < 7 || (last - i) % 7 === 0)
  const column = (day, i) => {
    const total = sum(day)
    const name = date.format(day.at)
    const values = series.map((entry) => ({ ...entry, value: format(day[entry.key]) }))
    return `<div class="col" role="img" tabindex="${i === last ? 0 : -1}" aria-label="${name}: ${values.map(({ value, name }) => value + ' ' + name.toLowerCase()).join(', ')}">
      <div class="stack" data-size="${total / top}">${series.map(({ key, tone }) => `<i class="${tone}" data-size="${day[key]}" ${day[key] ? '' : 'hidden'}></i>`).join('')}</div>
      <small>${named(i) ? name : ''}</small>
      <div class="tip">${values.map(({ value, name, tone }) => `<span><i class="${tone}"></i><b>${value}</b> ${name.toLowerCase()}</span>`).join('')}<small>${name}</small></div></div>`
  }
  return `<div class="chart ${small ? 'small' : days.length > 10 ? 'dense' : ''}" role="group" aria-label="${label}. ${tr('Use as setas para percorrer os dias.', 'Use the arrow keys to move through the days.')}">
    <div class="scale" aria-hidden="true"><span>${format(top)}</span><span>${top % 2 ? '' : format(top / 2)}</span><span>0</span></div>
    <div class="plot">${days.map(column).join('')}</div></div>`
}

export const legend = (series) =>
  `<div class="legend">${series.map(({ name, tone, value }) => `<span><i class="${tone}"></i>${name}${value ? ` <b>${value}</b>` : ''}</span>`).join('')}</div>`

// The same numbers for anyone who would rather read them, copy them or have them read aloud.
export function table({ days, series, format, timeZone }) {
  const date = dates(timeZone)
  return `<details class="as-table"><summary>${tr('Ver como tabela', 'View as table')}</summary><div class="scroll" tabindex="0" role="region" aria-label="${tr('Valores por dia', 'Values by day')}"><table>
    <thead><tr><th scope="col">${tr('Dia', 'Day')}</th>${series.map(({ name }) => `<th scope="col">${name}</th>`).join('')}</tr></thead>
    <tbody>${[...days].reverse().map((day) => `<tr><th scope="row">${date.format(day.at)}</th>${series.map(({ key }) => `<td>${format(day[key])}</td>`).join('')}</tr>`).join('')}</tbody></table></div></details>`
}

document.addEventListener('keydown', (event) => {
  const day = event.target.closest?.('.col')
  const next = day && { ArrowLeft: day.previousElementSibling, ArrowRight: day.nextElementSibling, Home: day.parentElement.firstElementChild, End: day.parentElement.lastElementChild }[event.key]
  if (!next) return
  event.preventDefault()
  day.tabIndex = -1
  next.tabIndex = 0
  next.focus()
})

// Keep the line and the keyboard targets on the same half-column centers.
export function timeline({ days, series, format, timeZone }) {
  const date = dates(timeZone)
  const totals = days.map((day) => day.input + day.cached + day.output)
  const top = ceiling(Math.max(...totals))
  const points = totals.map((value, i) => [(i + 0.5) * 1000 / days.length, 160 - 160 * value / top])
  const path = points.slice(1).reduce((line, [x, y], i) => {
    const [a, b] = points[i]
    const dx = (x - a) * 0.38
    return line + ' C' + [a + dx, b, x - dx, y, x, y].join(' ')
  }, 'M' + points[0].join(' '))
  const stops = days.map((day, i) => {
    const label = date.format(day.at)
    const visible = days.length === 7 || (days.length - 1 - i) % 7 === 0
    const values = series.map(({ key, name }) => name + ' ' + format(day[key])).join(', ')
    return `<div class="col" role="img" data-day="${i}" tabindex="${i === days.length - 1 ? 0 : -1}" aria-label="${label}, ${values}">
      <i data-size="${totals[i] / top}"></i><small>${visible ? label : ''}</small></div>`
  })
  return `<div class="chart timeline ${days.length > 7 ? 'dense' : ''}" role="group" aria-label="${tr('Tokens por dia. Use as setas para explorar.', 'Daily tokens. Use arrow keys to explore.')}">
    <div class="scale" aria-hidden="true">${[top, top / 2, 0].map((value) => '<span>' + value.toLocaleString(locale, { notation: 'compact' }) + '</span>').join('')}</div>
    <div class="plot"><svg viewBox="0 0 1000 160" preserveAspectRatio="none" aria-hidden="true">
      <defs><linearGradient id="wash" x2="0" y2="1"><stop stop-color="currentColor" stop-opacity=".29"/><stop offset="1" stop-color="currentColor" stop-opacity=".015"/></linearGradient></defs>
      <path d="${path} V160 H${points[0][0]} Z" fill="url(#wash)"/>
      <path d="${path}" fill="none" stroke="currentColor" stroke-width="2.6" vector-effect="non-scaling-stroke"/>
    </svg>${stops.join('')}</div></div>`
}
