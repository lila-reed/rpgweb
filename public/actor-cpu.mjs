// The same meshes and camera remain usable when WebGL2 is unavailable.
// Only cache completed poses. The vertex and depth arrays are shared scratch.
import { expressionRGB, poseRig, positionUnits, vertexStride } from '/rpgengine/actors.mjs'

const cos30 = Math.sqrt(0.75)
const stride = 6

function project(node, m, out, frame, w, h) {
  const { data, face } = node
  const { rect: r, width, foot } = frame
  const u = (r.scale * w) / r.width,
    v = (r.scale * h) / r.height
  const dx = (width / 2 - r.left / r.scale) * u - 0.5
  const dy = (foot - r.top / r.scale) * v - 0.5
  const signed = new Int8Array(data.buffer, data.byteOffset, data.length)
  const words = new Int16Array(data.buffer, data.byteOffset, data.length / 2)
  for (let i = 0, p = 0; i < data.length; i += vertexStride, p += stride) {
    const a = words[i / 2] / positionUnits,
      b = words[i / 2 + 1] / positionUnits,
      c = words[i / 2 + 2] / positionUnits
    const x = m[0] * a + m[4] * b + m[8] * c + m[12]
    const y = m[1] * a + m[5] * b + m[9] * c + m[13]
    const z = m[2] * a + m[6] * b + m[10] * c + m[14]
    out[p] = dx + u * x
    out[p + 1] = dy - v * (0.5 * y + cos30 * z)
    out[p + 2] = cos30 * y - 0.5 * z
    if (face) {
      out[p + 3] = (words[i / 2 + 3] & 65535) / 65535
      out[p + 4] = (words[i / 2 + 4] & 65535) / 65535
      continue
    }
    const l = signed[i + 6] / 127,
      j = signed[i + 7] / 127,
      k = signed[i + 8] / 127
    const nx = m[0] * l + m[4] * j + m[8] * k
    const ny = m[1] * l + m[5] * j + m[9] * k
    const nz = m[2] * l + m[6] * j + m[10] * k
    const t = (-0.26 * nx - 0.65 * ny + 0.92 * nz) / 1.156
    let s =
      0.61 +
      0.1 * t +
      (t > -0.26 ? 0.12 : 0) +
      (t > 0.095 ? 0.13 : 0) +
      (t > 0.53 ? 0.08 : 0) +
      (t > 0.78 ? 0.024 : 0)
    const red = data[i + 9],
      green = data[i + 10],
      blue = data[i + 11]
    const skin = red > 234 && blue > 155 && blue < 232 && green > 176
    if (skin) s = 0.57 + 0.43 * s
    const rim = red < 92 && blue > red && t > 0.2 && Math.abs(0.5 * nz - cos30 * ny) < 0.16 ? 1 : 0
    out[p + 3] = red * s + (1 - s) * 5 + rim * 29
    out[p + 4] = green * s + (1 - s) * (skin ? -69 : 8) + rim * 36
    out[p + 5] = blue * s + (1 - s) * (skin ? -31 : 36) + rim * 53
  }
}

function raster(w, h, data, depth, tag, v, indices, id, surface, rgb) {
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i] * stride,
      b = indices[i + 1] * stride,
      c = indices[i + 2] * stride
    const x0 = v[a],
      x1 = v[b],
      x2 = v[c],
      y0 = v[a + 1],
      y1 = v[b + 1],
      y2 = v[c + 1]
    const left = Math.max(0, Math.ceil(Math.min(x0, x1, x2)))
    const right = Math.min(w - 1, Math.floor(Math.max(x0, x1, x2)))
    if (left > right) continue
    const top = Math.max(0, Math.ceil(Math.min(y0, y1, y2)))
    const bottom = Math.min(h - 1, Math.floor(Math.max(y0, y1, y2)))
    if (top > bottom) continue
    const area = (x1 - x0) * (y2 - y0) - (y1 - y0) * (x2 - x0)
    if (Math.abs(area) < 1e-7) continue
    const du = (y2 - y0) / area,
      dv = (y0 - y1) / area
    for (let y = top; y <= bottom; ++y) {
      let u = du * (left - x0) + ((x0 - x2) * (y - y0)) / area
      let t = dv * (left - x0) + ((x1 - x0) * (y - y0)) / area
      for (let x = left; x <= right; ++x, u += du, t += dv) {
        const s = 1 - u - t
        if (u < -1e-6 || t < -1e-6 || s < -1e-6) continue
        const p = y * w + x
        const z = s * v[a + 2] + u * v[b + 2] + t * v[c + 2]
        if (z >= depth[p]) continue
        depth[p] = z
        tag[p] = id
        const dst = p * 4
        if (surface) {
          // Match the GPU's linear sampler at texel centres. The eyelids
          // and lashes are sub-texel strokes at portrait magnification.
          const { width, height } = surface
          const tx = Math.max(
            0,
            Math.min(width - 1, (s * v[a + 3] + u * v[b + 3] + t * v[c + 3]) * width - 0.5),
          )
          const ty = Math.max(
            0,
            Math.min(height - 1, (s * v[a + 4] + u * v[b + 4] + t * v[c + 4]) * height - 0.5),
          )
          const x0 = Math.floor(tx),
            y0 = Math.floor(ty)
          const fx = tx - x0,
            fy = ty - y0
          const right = x0 + 1 < width ? 3 : 0
          const below = y0 + 1 < height ? width * 3 : 0
          const offset = 3 * (y0 * width + x0)
          for (let j = 0; j < 3; j++) {
            const i = offset + j
            const upper = rgb[i] * (1 - fx) + rgb[i + right] * fx
            const lower = rgb[i + below] * (1 - fx) + rgb[i + below + right] * fx
            data[dst + j] = upper * (1 - fy) + lower * fy
          }
        } else {
          data[dst] = s * v[a + 3] + u * v[b + 3] + t * v[c + 3]
          data[dst + 1] = s * v[a + 4] + u * v[b + 4] + t * v[c + 4]
          data[dst + 2] = s * v[a + 5] + u * v[b + 5] + t * v[c + 5]
        }
        data[dst + 3] = 255
      }
    }
  }
}

function outline(data, depth, tag, w, h, radius) {
  const offsets = [radius, -radius, w * radius, -w * radius]
  for (let p = 0; p < w * h; p++) {
    let edge = 0
    for (let i = 0; i < 4; ++i) {
      const q = p + offsets[i]
      if (i < 2 && Math.floor(q / w) !== Math.floor(p / w)) continue
      if (!tag[q] || depth[p] <= depth[q]) continue
      if (tag[p] !== tag[q]) edge = 0.74
      else if (depth[p] - depth[q] > 3.07) edge = Math.max(0.48, edge)
    }
    if (!edge) continue
    if (!tag[p]) edge = 1
    data[p * 4] = data[p * 4] * (1 - edge) + 22 * edge
    data[p * 4 + 1] = data[p * 4 + 1] * (1 - edge) + 15 * edge
    data[p * 4 + 2] = data[p * 4 + 2] * (1 - edge) + 32 * edge
    data[p * 4 + 3] = 255
  }
}

export function createActorCPU() {
  let depth = new Float32Array(),
    tag = new Uint8Array()
  let vertices = new Float32Array(),
    scratch = new Uint8Array()
  return {
    backend: 'cpu',
    trim() {
      depth = new Float32Array()
      tag = new Uint8Array()
      vertices = new Float32Array()
      scratch = new Uint8Array()
    },
    get targetBytes() {
      return depth.byteLength + tag.byteLength + vertices.byteLength + scratch.byteLength
    },
    upload(rig) {
      return { ...rig, bytes: rig.nodes[0].data.buffer.byteLength, close() {} }
    },
    draw(rigs, frame, expression, w, h) {
      const image = new ImageData(w, h)
      if (depth.length !== w * h) {
        depth = new Float32Array(w * h)
        tag = new Uint8Array(w * h)
      }
      depth.fill(Infinity)
      tag.fill(0)
      let id = 0
      for (const rig of rigs) {
        const { nodes, layer } = poseRig(rig, frame.direction, frame.pose, expression)
        const { surface } = rig
        let rgb = surface?.rgb
        if (layer) {
          if (scratch.length < rgb.length) scratch = new Uint8Array(rgb.length)
          rgb = expressionRGB(surface, layer, scratch.subarray(0, rgb.length))
        }
        for (const { node, transform } of nodes) {
          const n = (node.data.length / vertexStride) * stride
          if (n > vertices.length) vertices = new Float32Array(n)
          project(node, transform, vertices, frame, w, h)
          raster(
            w,
            h,
            image.data,
            depth,
            tag,
            vertices,
            node.triangles,
            ++id,
            node.face && surface,
            rgb,
          )
        }
      }
      outline(
        image.data,
        depth,
        tag,
        w,
        h,
        Math.max(1, Math.round((w / frame.rect.width) * frame.rect.scale * 0.17)),
      )
      const canvas = document.createElement('canvas')
      canvas.width = w
      canvas.height = h
      canvas.getContext('2d').putImageData(image, 0, 0)
      canvas.close = () => {
        canvas.width = canvas.height = 1
      }
      return canvas
    },
  }
}
