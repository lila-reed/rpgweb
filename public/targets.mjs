// The pin belongs to a projected object. Only its label may move out of the
// way of a menu, the player, or an earlier label. A pin that would be hidden
// becomes an arrow pointing at the object itself, below the original pin.
const box = (x, y, w, h) => ({ left: x - w, right: x + w, top: y - h, bottom: y + h })
const overlaps = (a, b) =>
  a.right > b.left && a.left < b.right && a.bottom > b.top && a.top < b.bottom
const clamp = (v, min, max) => Math.min(max, Math.max(min, v))
const arrows = ['→', '↘', '↓', '↙', '←', '↖', '↑', '↗']

export function placeTarget(target, obstacles, width, height) {
  const { left, top, optional, labelWidth, labelHeight } = target
  const pin = box(left, top, 18, 20)
  const visible = pin.left >= 4 && pin.top >= 4 && pin.bottom <= height - 4 &&
    pin.right <= width - 4 && !obstacles.some((rect) => overlaps(pin, rect))
  const arrow = !visible
  const icon = visible && !optional
  const aimY = target.aimY ?? top
  if (arrow && left >= 0 && left <= width && aimY >= 0 && aimY <= height)
    obstacles.push(box(left, aimY, 15, 14))
  // The arrow has a fixed 18px advance. Reserve a small gap on every edge.
  const w = labelWidth / 2 + 5 + (arrow ? 9 : 0)
  const h = labelHeight / 2 + 5
  const x0 = clamp(left, w + 6, width - w - 6)
  const y0 = clamp(top - (icon ? h + 20 : 0), h + 6, height - h - 6)
  if (icon) obstacles.push(pin)
  let x = x0, y = y0
  if (obstacles.some((rect) => overlaps(box(x, y, w, h), rect))) {
    // Every nearest free point lies on an edge of the expanded rectangles.
    const xs = [x0], ys = [y0]
    for (const rect of obstacles) {
      xs.push(rect.left - w, rect.right + w)
      ys.push(rect.top - h, rect.bottom + h)
    }
    let best = Infinity
    for (const a of xs) for (const b of ys) {
      if (a < w + 4 || a > width - w - 4 || b < h + 4 || b > height - h - 4) continue
      const distance = (x0 - a) ** 2 + (y0 - b) ** 2
      if (distance >= best || obstacles.some((r) => overlaps(box(a, b, w, h), r))) continue
      x = a
      y = b
      best = distance
    }
  }
  obstacles.push(box(x, y, w, h))
  const direction = arrow ? arrows[(Math.round(Math.atan2(aimY - y, left - x) * 4 / Math.PI) + 8) % 8] : ''
  return { x, y, showPin: icon, direction }
}
