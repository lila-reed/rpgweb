import { actorStorage, readRig } from '/rpgengine/actors.mjs'
import { createActorGL } from './actor-gl.mjs'
import { createActorCPU } from './actor-cpu.mjs'

// Shared across the menu preview, active game, wardrobe and editor instances.
// Bound both model residency and pose bitmaps. A visible crowd must never
// allocate a complete eight-direction image sheet for each student.
function pool(limit) {
  const entries = new Map()
  let bytes = 0
  function drop(key) {
    const item = entries.get(key)
    if (!item) return
    entries.delete(key)
    bytes -= item.size
    item.value.close()
  }
  return {
    get(key) {
      const item = entries.get(key)
      if (!item) return
      entries.delete(key)
      entries.set(key, item)
      return item.value
    },
    add(key, value, size) {
      if (size > limit) {
        value.close()
        throw Error('角色部件超过缓存上限')
      }
      drop(key)
      while (entries.size && bytes + size > limit) drop(entries.keys().next().value)
      entries.set(key, { value, size })
      bytes += size
      return value
    },
    clear() {
      for (const k of entries.keys()) drop(k)
    },
    stats() {
      return { count: entries.size, bytes, limit }
    },
  }
}

const models = pool(32 * 1024 * 1024)
const poseBudget = 12 * 1024 * 1024
const poses = pool(poseBudget)
const pending = new Map()
let renderer
let renders = 0
let hits = 0
let trimming = false

export function actorStats() {
  return {
    backend: renderer?.backend ?? 'atlas',
    models: models.stats(),
    poses: poses.stats(),
    targetBytes: renderer?.targetBytes ?? 0,
    renders,
    hits,
  }
}

function backend() {
  if (renderer?.lost) {
    // Do not reuse any VAOs or textures from a lost context.
    poses.clear()
    models.clear()
    renderer = createActorCPU()
  }
  if (!renderer) {
    try {
      renderer = createActorGL()
    } catch (e) {
      console.warn('WebGL 角色渲染初始化失败，切换至 CPU', e)
    }
    renderer ??= createActorCPU()
  }
  return renderer
}

// Preloading the editor must not hold the inflated copies of every actor at
// once. Waiting clients still share a single promise per model component.
const queue = []
let active = 0
async function build(url, frame) {
  if (active >= 3) await new Promise((resolve) => queue.push(resolve))
  else active++
  try {
    const rig = await download(url, frame)
    return backend().upload(rig)
  } finally {
    const next = queue.shift()
    if (next) next()
    else active--
  }
}

async function download(url, frame) {
  const response = await fetch(url)
  if (!response.ok) throw Error(url + ' · ' + response.status)
  const stream = response.body.pipeThrough(new DecompressionStream('gzip'))
  const reader = stream.getReader()
  const chunks = []
  let bytes = 0
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    bytes += value.length
    if (bytes > 16 * 1024 * 1024) {
      await reader.cancel()
      throw Error('角色部件解压后过大')
    }
    chunks.push(value)
  }
  const data = new Uint8Array(bytes)
  let i = 0
  for (const chunk of chunks) {
    data.set(chunk, i)
    i += chunk.length
  }
  return readRig(data.buffer, frame)
}

function ensure(key, url, frame) {
  const ready = models.get(key)
  if (ready) return ready.surface?.layers
  if (!pending.has(key)) {
    pending.set(
      key,
      build(url, frame)
        .then((value) => {
          models.add(key, value, value.bytes)
          return value.surface?.layers
        })
        .finally(() => pending.delete(key)),
    )
  }
  return pending.get(key)
}

export async function loadModel(frame, urls) {
  if (actorStorage(frame) !== 'rig' || typeof DecompressionStream === 'undefined') return
  const a = frame.detail
  if (
    ![a.scale, a.width, a.height].every((n) => Number.isInteger(n) && n > 0) ||
    ![a.left, a.top].every((n) => Number.isInteger(n) && n >= 0) ||
    a.width + a.left > frame.width * a.scale ||
    a.height + a.top > frame.height * a.scale
  )
    throw Error('角色投影范围错误 · ' + a.file)
  const parts = [a.file, a.head].filter(Boolean).map((path) => {
    const url = urls[path]
    if (!url) throw Error('找不到模型部件 · ' + path)
    return { url, key: [url, frame.directions, frame.poses, a.revisions?.[path]].join(':') }
  })
  const preload = () => Promise.all(parts.map(({ key, url }) => ensure(key, url, frame)))
  // Keep only the small expression names associated with the frame.
  // A cached pose can still draw after its mesh leaves the model cache.
  const layer = (await preload()).find(Boolean)
  const id = [frame.width, frame.foot, a.scale, ...parts.map((p) => p.key)].join('|')
  let reloading
  return {
    expressions: layer ?? [],
    prepare() {
      backend()
      return preload()
    },
    image(part, density, expression) {
      const context = backend()
      const face = layer?.includes(expression) ? expression : layer?.[0]
      // Draw enough samples to antialias the scene, but don't reserve a
      // portrait-sized buffer for a distant character.
      const { left, top, width, height } = part.rect
      const desired = density <= 2 ? 4 : density <= 4 ? 7 : Math.ceil(density * 1.4)
      // A cropped close-up has room to supersample the mesh silhouette,
      // even at the Blender reference zoom. Bound its two dimensions and area.
      const ratio = Math.min(
        1.5,
        desired / a.scale,
        Math.sqrt(poseBudget / (4.1 * width * height)),
        4096 / Math.max(width, height),
      )
      const w = Math.max(1, Math.ceil(width * ratio))
      const h = Math.max(1, Math.ceil(height * ratio))
      const key = [id, part.direction, part.pose, face, left, top, width, height, w, h].join('/')
      const hit = !part.preview && poses.get(key)
      if (hit) {
        hits++
        return hit
      }
      const rigs = parts.map((p) => models.get(p.key))
      if (rigs.some((rig) => !rig)) {
        // Don't issue one request per animation tick on a disconnected device.
        reloading ??= preload()
          .then(() => {
            reloading = null
          })
          .catch((error) => {
            console.warn('角色部件重新加载失败', error)
            setTimeout(() => {
              reloading = null
            }, 5000)
          })
        return
      }
      // Cropped inspector views already have their own destination canvas.
      // Share the working buffers across all cards drawn in this turn, then
      // give them back. A wardrobe rotation can't evict map poses this way.
      if (part.preview) {
        if (!trimming) {
          trimming = true
          queueMicrotask(() => {
            trimming = false
            context.trim()
          })
        }
        renders++
        return context.draw(rigs, part, face, w, h)
      }
      const bitmap = context.draw(rigs, part, face, w, h)
      renders++
      return poses.add(key, bitmap, w * h * 4)
    },
  }
}
