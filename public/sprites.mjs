// Keep 3D assets and high-density sheets out of the atlas and its hit mask.
// Key by logical source coordinates so view commands stay renderer-independent.
const sheets = new WeakMap()
const masks = new WeakMap()

// All source rectangles are page-local, including fallback actors and icons.
// A plain canvas is also supported for previews and single-sheet projects.
function pageAt(sprites, y) {
  return sprites.pages.find((page) => y >= page.y && y < page.y + page.img.height)
}

export function drawAtlas(ctx, sprites, sx, sy, w, h, x, y, width = w, height = h) {
  if (sprites.pages) {
    const page = pageAt(sprites, sy)
    if (!page) return
    sprites = page.img
    sy -= page.y
  }
  ctx.drawImage(sprites, sx, sy, w, h, x, y, width, height)
}

// One bit per tested logical pixel. Read a small tile only on demand, never
// duplicate an entire atlas (or its high-resolution actor components) per map.
export function alphaMask(sprites, threshold = 63) {
  let variants = masks.get(sprites)
  if (!variants) masks.set(sprites, (variants = new Map()))
  if (variants.has(threshold)) return variants.get(threshold)
  if (sprites.pages) {
    const opaque = (x, y) => {
      const page = pageAt(sprites, y)
      return !!page && alphaMask(page.img, threshold)(x, y - page.y)
    }
    variants.set(threshold, opaque)
    return opaque
  }
  const tiles = new Map()
  const ctx = sprites.getContext?.('2d')
  const size = 128
  let scratch
  function pixels(x, y) {
    if (ctx) return ctx.getImageData(x, y, size, size).data
    if (!scratch) {
      const tile = document.createElement('canvas')
      tile.width = tile.height = size
      scratch = tile.getContext('2d', { willReadFrequently: true })
    }
    // The final tile may extend beyond a short or narrow page.
    scratch.clearRect(0, 0, size, size)
    scratch.drawImage(sprites, x, y, size, size, 0, 0, size, size)
    return scratch.getImageData(0, 0, size, size).data
  }
  const columns = Math.ceil(sprites.width / size)
  const opaque = (x, y) => {
    if (x < 0 || y < 0 || x >= sprites.width || y >= sprites.height) return false
    const i = Math.floor(x / size),
      j = Math.floor(y / size)
    const key = j * columns + i
    let bits = tiles.get(key)
    if (!bits) {
      const data = pixels(i * size, j * size)
      bits = new Uint8Array((size * size) / 8)
      for (let p = 0; p < size * size; ++p)
        if (data[p * 4 + 3] > threshold) bits[p >> 3] |= 1 << (p & 7)
      tiles.set(key, bits)
    }
    const p = (Math.floor(y) % size) * size + (Math.floor(x) % size)
    return !!(bits[p >> 3] & (1 << (p & 7)))
  }
  variants.set(threshold, opaque)
  return opaque
}

export async function loadDetails(sprites, atlas, urls, loadImage, defer = false) {
  const frames = new Map()
  const sheetsByName = new Map()
  sheets.set(sprites, frames)
  for (const [name, f] of Object.entries(atlas)) {
    const a = f.detail
    if (!a || !urls[a.file] || (a.format && a.format !== 'rig-v1')) continue
    const sheet = {
      load() {
        if (a.format === 'rig-v1') {
          if (this.model) return this.model.prepare()
          return (this.pending ??= import('./models.mjs')
            .then(({ loadModel }) => loadModel(f, urls))
            .then((model) => {
              this.model = model
            })
            .catch((error) => console.warn('无法加载角色模型，继续使用逻辑帧', error)))
        }
        return (this.pending ??= loadImage(urls[a.file]).then((img) => {
          if (img.width !== a.width * f.directions || img.height !== a.height * f.poses)
            throw Error('角色图集与帧尺寸不匹配 · ' + a.file)
          this.img = img
        }))
      },
    }
    sheetsByName.set(name, sheet)
    for (let p = 0; p < f.poses; ++p) {
      for (let d = 0; d < f.directions; ++d) {
        const key = (f.y + p * f.height) * sprites.width + f.x + d * f.width
        frames.set(key, {
          sheet,
          rect: a,
          x: d * a.width,
          y: p * a.height,
          direction: d,
          pose: p,
          width: f.width,
          foot: f.foot,
        })
      }
    }
  }
  const prepare = (names) =>
    Promise.all(Array.from(new Set(names), (name) => sheetsByName.get(name)?.load()))
  // The editor also paints static thumbnails, so preload there. The game's
  // continuous render loop can stream assets as characters enter the story.
  if (!defer) await prepare(sheetsByName.keys())
  return prepare
}

// Expose only the metadata needed for a static inspector. Models can be
// evicted between opening the editor and choosing a character.
export function actorPreview(sprites, frame) {
  const model = sheets.get(sprites)?.get(frame.y * sprites.width + frame.x)?.sheet.model
  if (model) return { expressions: model.expressions, prepare: model.prepare }
}

export function drawSprite(ctx, sprites, sx, sy, w, h, x, y, expression, crop) {
  const frame = sheets.get(sprites)?.get(sy * sprites.width + sx)
  // A script may change a sprite mid-scene. Keep the logical frame usable
  // during the first decode, including when an optional file fails to load.
  if (frame && !frame.sheet.pending) frame.sheet.load().catch(console.warn)
  if (!frame?.sheet.img && !frame?.sheet.model) {
    drawAtlas(ctx, sprites, sx, sy, w, h, x, y)
    return
  }
  let part = frame
  if (crop && frame.sheet.model) {
    // The wardrobe and model inspector only need the visible portion.
    // Crop in source coordinates before allocating depth or colour buffers.
    const r = frame.rect
    const left = Math.max(r.left, Math.floor(crop.x * r.scale))
    const top = Math.max(r.top, Math.floor(crop.y * r.scale))
    const width = Math.min(r.left + r.width, Math.ceil((crop.x + crop.w) * r.scale)) - left
    const height = Math.min(r.top + r.height, Math.ceil((crop.y + crop.h) * r.scale)) - top
    if (width < 1 || height < 1) return
    part = { ...frame, preview: true, rect: { left, top, width, height, scale: r.scale } }
  }
  const { width, height, left, top, scale } = part.rect
  // The scene uses nearest sampling. Smooth only the projected model or
  // a minified legacy character sheet, then restore the original filter.
  const transform = ctx.getTransform()
  const density = Math.hypot(transform.a, transform.b)
  const bitmap = frame.sheet.model?.image(part, density, expression)
  if (!bitmap && !frame.sheet.img) {
    drawAtlas(ctx, sprites, sx, sy, w, h, x, y)
    return
  }
  ctx.save()
  try {
    ctx.imageSmoothingEnabled = !!bitmap || density < scale
    ctx.imageSmoothingQuality = 'medium'
    ctx.drawImage(
      bitmap ?? frame.sheet.img,
      bitmap ? 0 : frame.x,
      bitmap ? 0 : frame.y,
      bitmap?.width ?? width,
      bitmap?.height ?? height,
      x + left / scale,
      y + top / scale,
      width / scale,
      height / scale,
    )
  } finally {
    ctx.restore()
    if (part.preview) bitmap.close()
  }
}
