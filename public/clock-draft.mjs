// The mod supplies the reading and grades the answer. These two unnumbered
// dials only convert between the input boxes and the hands on the paper.
export function clockDraft(parent, { time, guide }, setPair) {
  const [hours, minutes] = time.split(':').map(Number)
  const page = document.createElement('div')
  page.className = 'clock-draft'
  parent.append(page)
  function dial(title) {
    const fig = document.createElement('figure')
    const face = document.createElement('canvas')
    face.width = face.height = 384
    const caption = document.createElement('figcaption')
    caption.textContent = title
    fig.append(face, caption)
    page.append(fig)
    return face
  }
  const source = dial('镜　中')
  const copy = dial('草　稿')
  source.setAttribute('aria-label', '镜中时间 ' + time)
  const tau = Math.PI * 2
  function draw(face, h, m) {
    const g = face.getContext('2d')
    g.setTransform(2, 0, 0, 2, 192, 192)
    g.lineCap = 'butt'
    g.clearRect(-96, -96, 192, 192)
    const ink = '#253c51', red = '#a64238'
    function circle(radius, fill, stroke, width = 1) {
      g.beginPath()
      g.arc(0, 0, radius, 0, tau)
      g.fillStyle = fill
      g.fill()
      g.lineWidth = width
      g.strokeStyle = stroke
      g.stroke()
    }
    function stroke(turns, from, to, color, width) {
      g.save()
      g.rotate(tau * turns)
      g.strokeStyle = color
      g.lineWidth = width
      g.beginPath()
      g.moveTo(0, -from)
      g.lineTo(0, -to)
      g.stroke()
      g.restore()
    }
    const mirror = face === source
    circle(91, mirror ? '#c6d7d4' : '#fffae877', ink, 2.5)
    circle(86, mirror ? '#e5eee8' : '#fff8e4', '#876f50')
    for (let i = 0; i < 60; i++) {
      const strong = i % 5 === 0
      stroke(i / 60, strong ? 69 : 77, 83, i % 15 === 0 ? red : ink, strong ? 3 : 1)
    }
    g.setLineDash([3, 4])
    circle(51, '#ffffff22', '#7c6b5277')
    if (guide && !mirror) {
      stroke(-(hours + minutes / 60) / 12, 0, 45, '#253c5188', 6)
      stroke(-minutes / 60, 0, 68, '#a6423888', 4)
    }
    g.setLineDash([])
    g.lineCap = 'round'
    if (h != null) stroke((h + (m ?? 0) / 60) / 12, -9, 45, ink, 6)
    if (m != null) stroke(m / 60, -13, 68, red, 3.5)
    circle(5, '#d0a454', ink, 2)
  }
  draw(source, hours, minutes)
  // Tap inside the dotted circle for the hour, outside for minutes. Lock
  // the selected hand while dragging, even when crossing the guide circle.
  let hand
  function point(event) {
    const box = copy.getBoundingClientRect()
    const x = ((event.clientX - box.left) / box.width - 0.5) * 192
    const y = ((event.clientY - box.top) / box.height - 0.5) * 192
    const r = Math.hypot(x, y)
    if (r < 5) return
    hand ??= r < 51 ? 12 : 60
    const tick = Math.round((Math.atan2(x, -y) / tau + 1) * hand) % hand
    if (hand === 12) setPair(0, tick || 12)
    else setPair(2, tick)
  }
  copy.onpointerdown = (event) => {
    if (!event.isPrimary || event.button !== 0) return
    hand = null
    copy.setPointerCapture(event.pointerId)
    point(event)
  }
  copy.onpointermove = (event) => {
    if (copy.hasPointerCapture(event.pointerId)) point(event)
  }
  copy.title = '内圈拨时针，外圈拨分针'
  const note = document.createElement('small')
  note.textContent = '内圈拨时针　·　外圈拨分针'
  page.append(note)
  return (digits) => {
    const pair = (i) => digits[i] && digits[i + 1] ? Number(digits[i] + digits[i + 1]) : null
    const h = pair(0), m = pair(2)
    copy.setAttribute('aria-label', '草稿 ' + (h ?? '待填') + ' 时 ' + (m ?? '待填') + ' 分')
    draw(copy, h > 0 && h <= 12 ? h : null, m < 60 ? m : null)
  }
}
