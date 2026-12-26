// A transparent drawing laid over a detail of an existing illustration.
export function tracingSheet({ image, size, center, points, angle, back, alt }, urls) {
  const node = (tag, attrs) => {
    const element = document.createElementNS('http://www.w3.org/2000/svg', tag)
    for (const [name, value] of Object.entries(attrs)) element.setAttribute(name, value)
    return element
  }
  const figure = document.createElement('figure')
  const view = node('svg', { viewBox: '-164 -89 328 178', role: 'img', 'aria-label': alt })
  view.append(node('image', {
    href: urls[image], x: -center[0], y: -center[1], width: size[0], height: size[1],
  }))
  const sheet = node('g', {
    transform: 'rotate(' + angle + ') scale(' + (back ? -1 : 1) + ' 1)',
    fill: 'none', stroke: '#ffe182', 'stroke-width': 1.15,
  })
  sheet.append(
    node('circle', { r: 81, stroke: '#abe4da99', fill: '#b6f8ff12', 'stroke-width': 0.6 }),
    node('path', { d: 'M -6 -80 L 0 -74 L 6 -80', fill: '#abe4da', stroke: 'none' }),
    node('polyline', { points: points.map((p) => p.join(',')).join(' '), 'stroke-dasharray': '3 3' }),
  )
  for (const [cx, cy] of points)
    sheet.append(node('circle', { cx, cy, r: 6, 'stroke-width': 1.7 }))
  view.append(sheet)
  const status = document.createElement('figcaption')
  status.setAttribute('aria-live', 'polite')
  status.textContent = (back ? '反面' : '正面') + '　' + angle + '°'
  figure.append(view, status)
  return figure
}
