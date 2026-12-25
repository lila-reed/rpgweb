import { alphaMask, drawSprite } from './sprites.mjs'
// Canvas is only a consumer of view commands. All hit coordinates are logical pixels.
export function terrain(ctx, c) {
  const { x, y, variant: v } = c
  function diamond(dy, w, h, color) {
    ctx.beginPath()
    ctx.moveTo(x - w, y + dy)
    ctx.lineTo(x, y + dy - h)
    ctx.lineTo(x + w, y + dy)
    ctx.lineTo(x, y + dy + h)
    ctx.closePath()
    ctx.fillStyle = color
    ctx.fill()
  }
  if (c.op === 'portal') {
    diamond(0, 26, 13, '#166385')
    diamond(-2, 24, 12, '#8ffff3')
    diamond(-2, 19, 9, '#3876ac')
    diamond(-5, 10, 5, '#fff5b5')
    return
  }
  const water = c.tile === '~',
    road = c.tile === '='
  for (const side of [-1, 1]) {
    const depth = 22 + v * 3
    function ledge(h, color) {
      ctx.beginPath()
      ctx.moveTo(x - side * 0.5, y + 16)
      ctx.lineTo(x + 32.5 * side, y)
      ctx.lineTo(x + 32.5 * side, y + h)
      ctx.lineTo(x - side * 0.5, y + h + 16)
      ctx.closePath()
      ctx.fillStyle = color
      ctx.fill()
    }
    ledge(depth, side > 0 ? '#493b66' : '#604976')
    ledge(depth * 0.6, side > 0 ? '#76506b' : '#93647b')
    ledge(6, water ? '#266599' : road ? '#ad7655' : side > 0 ? '#477953' : '#639654')
  }
  diamond(
    0,
    32.6,
    16.6,
    c.color ||
      (water
        ? '#4cbac6'
        : road
          ? '#e9b979'
          : ['#85bd60', '#95c462', '#8cc668', '#92c665', '#8bc264'][v]),
  )
  ctx.fillStyle = water ? '#99f3e4' : road ? '#d99d69' : '#6da754'
  for (let i = 0; i < 4; i++)
    ctx.fillRect(
      x - 17 + ((v * 7 + i * 13) % 29),
      y - 6 + ((v * 11 + i * 7) % 12),
      water ? 9 : road ? 6 : 3,
      2,
    )
  ctx.fillStyle = water ? '#e0ffff' : road ? '#ffda93' : '#cbdf74'
  ctx.fillRect(x - 7 + v * 3, y + 3, water ? 10 : 4, 2)
}

export function renderer(canvas, atlas, sky, map) {
  const ctx = canvas.getContext('2d', { alpha: false })
  const opaque = alphaMask(atlas)

  let ox = 0,
    oy = 0,
    scale = 1
  const toWorld = ({ x, y }) => ({ x: (x - ox) / scale, y: (y - oy) / scale })

  function diamond(x, y, w, h, color) {
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.moveTo(x - w, y)
    ctx.lineTo(x, y - h)
    ctx.lineTo(x + w, y)
    ctx.lineTo(x, y + h)
    ctx.closePath()
    ctx.fill()
  }

  function sparkle(x, y, r, color) {
    ctx.fillStyle = color
    ctx.fillRect(Math.round(x - r), Math.round(y), Math.round(r * 2 + 1), 1)
    ctx.fillRect(Math.round(x), Math.round(y - r), 1, Math.round(r * 2 + 1))
  }

  function badge({ x, y, text, selected }) {
    x = Math.round(x)
    y = Math.round(y)
    ctx.save()
    ctx.translate(x, y)
    if (text === 'player' || text === '•') {
      for (let i = 0; i < 5; i++) {
        ctx.fillStyle = '#54333d'
        ctx.fillRect(-10 + i * 2, -4 + i * 2, 20 - i * 4, 4)
        ctx.fillStyle = '#ffdb57'
        ctx.fillRect(-8 + i * 2, -4 + i * 2, 16 - i * 4, 2)
      }
    } else {
      ctx.fillStyle = '#28203d'
      ctx.beginPath()
      ctx.roundRect(-12, -14, 24, 25, 6)
      ctx.fill()
      diamond(0, 10, 5, 6, '#28203d')
      ctx.fillStyle = selected ? '#fff6c5' : text === '✓' ? '#90ffbc' : '#ffdc62'
      ctx.beginPath()
      ctx.roundRect(-10, -12, 20, 21, 4)
      ctx.fill()
      diamond(0, 9, 4, 4, ctx.fillStyle)
      ctx.fillStyle = '#472640'
      ctx.font = 'bold 18px sans-serif'
      ctx.textAlign = 'center'
      ctx.fillText(text, 0, 5)
    }
    ctx.restore()
  }

  function reaction({ x, y, symbol, fraction: t }) {
    // Keep the tip by the hair and the glyph legible even on a fitted map.
    const size = Math.max(0.86, Math.min(1.45, scale))
    const enter = Math.min(1, t / 0.13)
    const exit = Math.min(1, (1 - t) / 0.17)
    const pop = 1 - (1 - enter) ** 3 + 0.12 * Math.sin(enter * Math.PI)
    ctx.save()
    ctx.translate(x, y - (5 + 2 * Math.sin(t * Math.PI * 2)) / scale)
    ctx.scale((size * pop) / scale, (size * pop) / scale)
    ctx.globalAlpha = Math.min(enter, exit)
    ctx.translate(3, -24 - (1 - exit) * 6)
    ctx.lineJoin = ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(-6, 16)
    ctx.bezierCurveTo(-28, 12, -25, -18, 0, -18)
    ctx.bezierCurveTo(26, -18, 27, 13, 3, 16)
    ctx.lineTo(-4, 22)
    ctx.closePath()
    ctx.lineWidth = 2
    ctx.strokeStyle = '#271f39'
    ctx.fillStyle = '#fff9e8'
    ctx.shadowColor = '#0b102883'
    ctx.shadowBlur = 4
    ctx.shadowOffsetY = 3
    ctx.fill()
    ctx.shadowColor = 'transparent'
    ctx.stroke()
    if (symbol === '💦') {
      ctx.rotate(0.35)
      for (const [dx, dy, r] of [[-5, 2, 1], [6, -4, 0.65]]) {
        ctx.save()
        ctx.translate(dx, dy + Math.sin(t * Math.PI * 3 + r) * 2)
        ctx.scale(r, r)
        ctx.beginPath()
        ctx.moveTo(0, -10)
        ctx.bezierCurveTo(2, -4, 10, 1, 4, 7)
        ctx.bezierCurveTo(-3, 13, -11, 5, 0, -10)
        ctx.fillStyle = '#44b9ea'
        ctx.fill()
        ctx.strokeStyle = '#25598c'
        ctx.lineWidth = 1.6
        ctx.stroke()
        ctx.fillStyle = 'white'
        ctx.beginPath()
        ctx.arc(-2, 3, 1.6, 0, Math.PI * 2)
        ctx.fill()
        ctx.restore()
      }
    } else if (symbol === '…') {
      ctx.fillStyle = '#454161'
      for (const i of [-1, 0, 1]) {
        ctx.beginPath()
        ctx.arc(i * 8, -Math.max(0, Math.sin(t * 10 - i)) * 3, 2.4, 0, Math.PI * 2)
        ctx.fill()
      }
    } else {
      const mark = symbol === '❗' ? '!' : symbol === '❓' ? '?' : symbol
      ctx.rotate(mark === '?' ? -0.14 : 0.07)
      ctx.fillStyle = mark === '!' ? '#ce3544' : '#403964'
      ctx.font = '900 28px Arial, "Segoe UI Emoji", sans-serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(mark, 0, 0, 29)
    }
    ctx.restore()
  }

  function aura({ x, y, color, phase }) {
    ctx.save()
    ctx.translate(x, y)
    ctx.scale(0.91, 1)
    ctx.globalCompositeOperation = 'lighter'
    const r = 52 + 1.5 * Math.cos(phase)
    const light = ctx.createRadialGradient(0, 0, r * 0.48, 0, 0, r)
    light.addColorStop(0, 'transparent')
    light.addColorStop(1, color)
    ctx.fillStyle = light
    ctx.globalAlpha = 0.27
    ctx.beginPath()
    ctx.arc(0, 0, r, 0, Math.PI * 2)
    ctx.fill()
    ctx.strokeStyle = color
    ctx.globalAlpha = 0.8
    ctx.lineWidth = 1.3
    ctx.stroke()
    ctx.strokeStyle = '#ffd5bf'
    ctx.beginPath()
    ctx.arc(0, 0, r - 2, 3.56, 4.21)
    ctx.stroke()
    for (let i = 0; i < 9; i++) {
      const t = phase * 0.31 + i * 2.4
      sparkle(Math.cos(t) * r, Math.sin(t) * r, 1.2, color)
    }
    ctx.restore()
  }

  function trail({ x, y, dx, dy, color, spread, fraction, length }) {
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(Math.atan2(dy, dx))
    ctx.globalCompositeOperation = 'lighter'
    const reach = Math.hypot(dx, dy)
    const distance = (length ?? reach + 42) * (1 - (1 - fraction) ** 3)
    const span = spread * Math.min(1, fraction * 3)
    ctx.lineCap = 'round'
    ctx.beginPath()
    if (spread) {
      ctx.moveTo(distance - span * 0.54, -span)
      ctx.quadraticCurveTo(distance + span * 0.54, 0, distance - span * 0.54, span)
    } else {
      ctx.moveTo(Math.max(0, distance * fraction - 42), 0)
      ctx.lineTo(distance, 0)
    }
    for (const [width, opacity] of [[26, 0.12], [12, 0.32], [6, 0.7], [2, 1]]) {
      ctx.strokeStyle = width === 2 ? '#ffe4c0' : color
      ctx.globalAlpha = opacity * Math.min(1, 3 * (1 - fraction))
      ctx.lineWidth = width
      ctx.stroke()
    }
    const impact = Math.max(0, distance - reach)
    for (let i = 0; i < 16 && impact; i++) {
      const a = i * 2.4, r = impact * (1 + (i % 4) / 3)
      sparkle(reach + r * Math.cos(a), r * Math.sin(a), 1 + i % 3, i % 2 ? color : '#ffead1')
    }
    ctx.restore()
  }

  function atmosphere({ x, y, lighting, effect, fraction, display }, w, h, dpr) {
    ctx.save()
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    const px = ox + x * scale,
      py = oy + (y - 44) * scale
    // Use uniform ambient light. Only scripted effects track the actor.
    ctx.fillStyle = lighting?.ambient ?? (lighting?.dark ? '#08133483' : '#0b194017')
    ctx.fillRect(0, 0, w, h)
    if (lighting?.visibility) {
      const fog = ctx.createRadialGradient(px, py, 0, px, py, scale * lighting.visibility)
      fog.addColorStop(0, '#03041700')
      fog.addColorStop(0.36, '#03041720')
      fog.addColorStop(1, '#02030cfa')
      ctx.fillStyle = fog
      ctx.fillRect(0, 0, w, h)
    }
    if (effect === 'black') {
      ctx.fillStyle = '#02040a'
      ctx.fillRect(0, 0, w, h)
    }
    if (effect === 'crimson' || effect === 'ember') {
      const burst = effect === 'ember' ? 0.23 : Math.sin(fraction * Math.PI) * 0.75 + 0.25
      const red = ctx.createRadialGradient(px, py, 1, px, py, scale * 355 * burst)
      red.addColorStop(0, '#fff9da')
      red.addColorStop(0.075, '#ff907d')
      red.addColorStop(0.23, '#ff184ae6')
      red.addColorStop(1, '#ef003400')
      ctx.globalCompositeOperation = 'screen'
      ctx.fillStyle = red
      ctx.fillRect(0, 0, w, h)
      ctx.fillStyle = '#ff5861'
      ctx.fillRect(px - 140 * scale * burst, py, 280 * scale * burst, 2)
      ctx.fillRect(px, py - 90 * scale * burst, 2, 180 * scale * burst)
    }
    if (display != null) {
      const cx = w / 2,
        top = Math.max(32, h * 0.122)
      ctx.fillStyle = '#080c18'
      ctx.fillRect(cx - 55, top - 6, 110, 62)
      ctx.strokeStyle = '#5f657a'
      ctx.strokeRect(cx - 55, top - 6, 110, 62)
      ctx.fillStyle = display === '0' ? '#ff475d' : '#ffbe78'
      ctx.shadowColor = ctx.fillStyle
      ctx.shadowBlur = 9
      ctx.textAlign = 'center'
      ctx.font = 'bold 38px Arial, sans-serif'
      ctx.fillText('▼ ' + display, cx, top + 38)
    }
    ctx.restore()
  }
  function draw({ commands, hero, camera = hero, interactive }, now, zoom, title = false) {
    const w = canvas.clientWidth,
      h = canvas.clientHeight
    const dpr = Math.min(2, devicePixelRatio)
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr)
      canvas.height = Math.round(h * dpr)
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.imageSmoothingEnabled = false
    if (map?.indoor) {
      const bg = ctx.createRadialGradient(
        w * 0.48,
        h * 0.48,
        0,
        w * 0.48,
        h * 0.48,
        Math.max(w, h) * 0.62,
      )
      bg.addColorStop(0, '#324163')
      bg.addColorStop(0.65, '#10192f')
      bg.addColorStop(1, '#060a16')
      ctx.fillStyle = bg
      ctx.fillRect(0, 0, w, h)
    } else {
      const cover = Math.max(w / sky.width, h / sky.height)
      ctx.drawImage(
        sky,
        (w - sky.width * cover) * 0.82,
        (h - sky.height * cover) * 0.18,
        sky.width * cover,
        sky.height * cover,
      )
      for (let i = 0; i < 66; i++) {
        const x = (((i * 371) % 997) / 997) * w
        const y = (((i * 733) % 337) / 997) * h
        const pulse = Math.sin(i * 57 + now * 0.0018)
        if (pulse > 0.3) sparkle(x, y, pulse * 2.4, '#fff4cd')
      }
    }
    const span = map?.dynamic ? map.tiles[0].length + map.tiles.length : 0
    const sideMenu = title && (w > 740 || (w > h && h <= 540))
    const fit = Math.min(
      (sideMenu ? w * 0.64 : w) / (span ? span * 32 + 100 : 788),
      Math.max(h * 0.71, h - 126) / (span ? span * 16 + 180 : 532),
    )
    scale = zoom
      ? Math.max(fit * 1.55, Math.min(w, h) / 275)
      : fit * (title || map?.dynamic ? 1 : 1.09)
    ox = w * (sideMenu ? 0.665 : 0.5) - (zoom ? camera.x * scale : 0)
    oy = h / 2 - (zoom ? (camera.y - 15) * scale : Math.min(20, h * 0.025))
    if (map?.follow && !zoom) {
      scale = Math.max(fit * 1.13, Math.min(1.32, w / 385, h / 390))
      ox = w / 2 - camera.x * scale
      oy = h * 0.48 - (camera.y - 35) * scale
    } else if (map?.indoor && !zoom)
      oy = h / 2 + scale * (map.groundSprite && map.tiles.length <= 5 ? 46 : 57)
    ctx.translate(ox, oy)
    ctx.scale(scale, scale)
    const targets = []
    for (const c of commands) {
      switch (c.op) {
        case 'aura':
          aura(c)
          break
        case 'trail':
          trail(c)
          break
        case 'atmosphere':
          atmosphere(c, w, h, dpr)
          break
        case 'reaction':
          if (!title) reaction(c)
          break
        case 'cell':
        case 'portal':
          terrain(ctx, c)
          break
        case 'sign': {
          ctx.save()
          ctx.translate(c.x + (c.dx || 0), c.y + (c.dy || 0))
          ctx.transform(1, c.slope || 0, 0, 1, 0, 0)
          ctx.textBaseline = 'middle'
          ctx.textAlign = 'center'
          ctx.font = `bold ${c.size || 12}px "Microsoft YaHei", sans-serif`
          c.lines.forEach((line, i) => {
            ctx.fillStyle = c.colors?.[i] || '#b9ffea'
            ctx.fillText(
              line,
              0,
              (i - (c.lines.length - 1) / 2) * (c.spacing || 20),
              c.width || 180,
            )
          })
          ctx.restore()
          break
        }
        case 'sprite':
          // Skip projection for characters beyond the camera, including the
          // rest of a crowd following the same route around a corner.
          if (
            c.alpha === 0 ||
            ox + c.x * scale >= w ||
            oy + c.y * scale >= h ||
            ox + (c.x + c.w) * scale <= 0 ||
            oy + (c.y + c.h) * scale <= 0
          )
            break
          ctx.globalAlpha = c.alpha
          drawSprite(ctx, atlas, c.sx, c.sy, c.w, c.h, c.x, c.y, c.expression)
          ctx.globalAlpha = 1
          break
        case 'shadow':
          ctx.fillStyle = '#29214b52'
          ctx.beginPath()
          ctx.ellipse(c.x + 2, c.y, c.radius, c.radius * 0.47, 0, 0, Math.PI * 2)
          ctx.fill()
          break
        case 'tile':
          diamond(c.x, c.y, 32, 16, c.color + '70')
          ctx.strokeStyle = c.color
          ctx.lineWidth = 1.5
          ctx.stroke()
          break
        case 'halo': {
          const r = c.radius
          const light = ctx.createRadialGradient(c.x, c.y, 0, c.x, c.y, r)
          light.addColorStop(0, c.color + 'd9')
          light.addColorStop(1, c.color + '00')
          ctx.fillStyle = light
          ctx.globalCompositeOperation = 'screen'
          ctx.fillRect(c.x - r, c.y - r, 2 * r, 2 * r)
          ctx.globalCompositeOperation = 'source-over'
          break
        }
        case 'spark':
          sparkle(c.x, c.y, c.radius, c.color)
          break
        case 'streak':
          ctx.globalAlpha = c.alpha
          ctx.fillStyle = '#d0ffff'
          ctx.fillRect(Math.round(c.x), Math.round(c.y), 1, c.length)
          ctx.globalAlpha = 1
          break
        case 'badge':
          if (c.action) {
            // Keep distant objectives reachable even when the camera follows the player.
            const x = ox + c.x * scale,
              y = oy + c.y * scale
            const margin = w <= 550 ? 125 : 85
            const left = Math.max(85, Math.min(w - margin, x)),
              top = Math.max(132, Math.min(h - 116, y))
            targets.push({
              ...c,
              left,
              top,
              direction:
                y > h - 116 ? '↓' : y < 132 ? '↑' : x < 85 ? '←' : x > w - margin ? '→' : '',
            })
          } else badge(c)
          break
      }
    }
    canvas.classList.toggle('interactive', interactive)
    return targets
  }

  return { draw, toWorld, opaque }
}
