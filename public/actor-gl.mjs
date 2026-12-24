// One small 3D target for the entire game. The map stays a 2D canvas.
// RGB is sRGB paint, A identifies parts for the cel outline pass.
import { positionUnits, vertexStride, poseRig, expressionRGB } from '/rpgengine/actors.mjs'

const vertex = `#version 300 es
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
layout(location=2) in vec3 paint;
layout(location=3) in vec2 uv;
uniform mat4 model;
uniform vec4 rect;
out vec3 N;
out vec3 color;
out vec2 tex;
void main() {
  vec3 p = (model * vec4(position / ${positionUnits}.0, 1.)).xyz;
  vec2 pixel = rect.xy + vec2(p.x, -.5*p.y - .8660254*p.z);
  gl_Position = vec4(pixel/rect.zw*vec2(2.,-2.) + vec2(-1.,1.), (.8660254*p.y-.5*p.z)/256., 1.);
  N = mat3(model)*normal;
  color = paint;
  tex = uv;
}`

const fragment = `#version 300 es
precision highp float;
precision highp sampler2D;
in vec3 N;
in vec3 color;
in vec2 tex;
uniform sampler2D expressions;
uniform bool face;
uniform float tag;
out vec4 rgba;
void main() {
  if (face) {
    rgba = vec4(texture(expressions, tex).rgb,tag);
    return;
  }
  vec3 n = N * inversesqrt(max(dot(N,N),.001));
  float t = dot(n, normalize(vec3(-.26,-.65,.92)));
  float s = .61+.10*t+.12*smoothstep(-.29,-.23,t)+.13*smoothstep(.06,.13,t)
             +.08*smoothstep(.49,.57,t)+.024*smoothstep(.76,.81,t);
  bool skin = color.r>.92 && color.b>.61 && color.b<.91 && color.g>.69;
  if (skin) s = .57+.43*s;
  vec3 c = color*s+(1.-s)*vec3(.02,.03,.14);
  if (skin) c.gb -= (1.-s)*vec2(.30,.26);
  float rim = 1.-abs(dot(n,vec3(0.,-.8660254,.5)));
  if (color.r<.36 && color.b>color.r)
    c += smoothstep(.74,.95,rim)*smoothstep(-.1,.52,t)*vec3(.115,.14,.21);
  rgba=vec4(c,tag);
}`

const screen = `#version 300 es
void main() {
  vec2 xy = vec2(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1.);
  gl_Position = vec4(xy,0.,1.);
}`

const ink = `#version 300 es
precision highp float;
precision highp sampler2D;
uniform sampler2D source;
uniform sampler2D depth;
uniform int radius;
out vec4 result;
void main() {
  ivec2 p=ivec2(gl_FragCoord.xy);
  ivec2 hi=textureSize(source,0)-1;
  vec4 c=texelFetch(source,p,0);
  float z=texelFetch(depth,p,0).r;
  float edge=0.;
  const ivec2 offsets[4]=ivec2[4](ivec2(1,0),ivec2(0,1),ivec2(-1,0),ivec2(0,-1));
  for(int i=0;i<4;i++){
    ivec2 q=clamp(p+radius*offsets[i],ivec2(0),hi);
    vec4 other=texelFetch(source,q,0);
    float dz=z-texelFetch(depth,q,0).r;
    if(other.a>0. && dz>0.) {
      if (other.a!=c.a) edge=max(edge,.74);
      if (dz>.006) edge=max(edge,.48);
    }
  }
  vec3 line=vec3(.085,.06,.124);
  if(c.a==0.) result = edge>0. ? vec4(line,1.) : vec4(0.);
  else result=vec4(mix(c.rgb,line,edge),1.);
}`

function program(gl, vs, fs) {
  const p = gl.createProgram()
  for (const [type, text] of [
    [gl.VERTEX_SHADER, vs],
    [gl.FRAGMENT_SHADER, fs],
  ]) {
    const shader = gl.createShader(type)
    gl.shaderSource(shader, text)
    gl.compileShader(shader)
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader))
    gl.attachShader(p, shader)
    gl.deleteShader(shader)
  }
  gl.linkProgram(p)
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p))
  const locations = { program: p }
  for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) {
    const { name } = gl.getActiveUniform(p, i)
    locations[name] = gl.getUniformLocation(p, name)
  }
  return locations
}

export function createActorGL() {
  if (typeof OffscreenCanvas === 'undefined' || !OffscreenCanvas.prototype.transferToImageBitmap)
    return
  const canvas = new OffscreenCanvas(1, 1)
  const gl = canvas.getContext('webgl2', { depth: false, antialias: false, alpha: true })
  if (!gl) return
  const scene = program(gl, vertex, fragment)
  const outline = program(gl, screen, ink)
  const fbo = gl.createFramebuffer()
  const colour = gl.createTexture()
  const depth = gl.createTexture()
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
  gl.useProgram(outline.program)
  gl.uniform1i(outline.source, 0)
  gl.uniform1i(outline.depth, 1)
  gl.useProgram(scene.program)
  gl.uniform1i(scene.expressions, 2)
  // Even an untextured body draw needs a complete sampler in WebGL.
  const empty = gl.createTexture()
  gl.activeTexture(gl.TEXTURE2)
  gl.bindTexture(gl.TEXTURE_2D, empty)
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGB8, 1, 1)
  let scratch = new Uint8Array()
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo)
  gl.bindTexture(gl.TEXTURE_2D, colour)
  gl.bindTexture(gl.TEXTURE_2D, depth)
  gl.bindTexture(gl.TEXTURE_2D, null)
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, colour, 0)
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depth, 0)

  let initialized = false
  function target(w, h) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo)
    if (!initialized || canvas.width !== w || canvas.height !== h) {
      canvas.width = w
      canvas.height = h
      for (const [unit, tex, internal, fmt, type] of [
        [gl.TEXTURE0, colour, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE],
        [gl.TEXTURE1, depth, gl.DEPTH_COMPONENT24, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT],
      ]) {
        gl.activeTexture(unit)
        gl.bindTexture(gl.TEXTURE_2D, tex)
        gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, fmt, type, null)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
      }
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
        throw Error('角色绘制缓冲区不可用')
      initialized = true
    }
    gl.viewport(0, 0, w, h)
    gl.enable(gl.DEPTH_TEST)
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
    gl.useProgram(scene.program)
  }

  function upload({ nodes, surface, directions, poses }) {
    let bytes = 0
    const parts = nodes.map(({ data, triangles, transforms, face }) => {
      const vao = gl.createVertexArray()
      gl.bindVertexArray(vao)
      const buffers = []
      for (const [type, array] of [
        [gl.ARRAY_BUFFER, data],
        [gl.ELEMENT_ARRAY_BUFFER, triangles],
      ]) {
        const buffer = gl.createBuffer()
        buffers.push(buffer)
        gl.bindBuffer(type, buffer)
        gl.bufferData(type, array, gl.STATIC_DRAW)
        bytes += array.byteLength
      }
      function attribute(slot, n, type, normalized, offset) {
        gl.enableVertexAttribArray(slot)
        gl.vertexAttribPointer(slot, n, type, normalized, vertexStride, offset)
      }
      attribute(0, 3, gl.SHORT, false, 0)
      if (face) attribute(3, 2, gl.UNSIGNED_SHORT, true, 6)
      else {
        attribute(1, 3, gl.BYTE, true, 6)
        attribute(2, 3, gl.UNSIGNED_BYTE, true, 9)
      }
      gl.bindVertexArray(null)
      // Do not retain the original large ArrayBuffer via the transform view.
      bytes += transforms.byteLength
      return { vao, buffers, count: triangles.length, transforms: transforms.slice(), face }
    })
    let texture, paint
    if (surface) {
      const { width, height, rgb, layers, patches } = surface
      texture = gl.createTexture()
      gl.activeTexture(gl.TEXTURE2)
      gl.bindTexture(gl.TEXTURE_2D, texture)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB8, width, height, 0, gl.RGB, gl.UNSIGNED_BYTE, rgb)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      bytes += width * height * 4 // budget RGBA even on RGB-native drivers
      paint = { layers }
      if (patches.length) {
        // Retain only the base and small expression patches. There is one
        // current GPU texture, independent of the number of moods or outfits.
        paint = { width, height, layers, rgb: rgb.slice(), patches: patches.map((p) => p.slice()) }
        bytes += rgb.byteLength + patches.reduce((sum, p) => sum + p.byteLength, 0)
      }
    }
    return {
      nodes: parts,
      directions,
      poses,
      texture,
      bytes,
      surface: paint,
      layer: 0,
      close() {
        for (const part of parts) {
          gl.deleteVertexArray(part.vao)
          for (const b of part.buffers) gl.deleteBuffer(b)
        }
        if (texture) gl.deleteTexture(texture)
      },
    }
  }

  function draw(rigs, frame, expression, w, h) {
    target(w, h)
    const { rect: r, direction, pose, width, foot } = frame
    gl.uniform4f(
      scene.rect,
      width / 2 - r.left / r.scale,
      foot - r.top / r.scale,
      r.width / r.scale,
      r.height / r.scale,
    )
    gl.activeTexture(gl.TEXTURE2)
    let part = 0
    for (const rig of rigs) {
      const { nodes, layer } = poseRig(rig, direction, pose, expression)
      gl.bindTexture(gl.TEXTURE_2D, rig.texture ?? empty)
      if (rig.texture && rig.layer !== layer) {
        const { width, height, rgb } = rig.surface
        if (scratch.length < rgb.length) scratch = new Uint8Array(rgb.length)
        const next = expressionRGB(rig.surface, layer, scratch.subarray(0, rgb.length))
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, width, height, gl.RGB, gl.UNSIGNED_BYTE, next)
        rig.layer = layer
      }
      for (const { node, transform } of nodes) {
        gl.uniformMatrix4fv(scene.model, false, transform)
        gl.uniform1i(scene.face, node.face ? 1 : 0)
        gl.uniform1f(scene.tag, ++part / 255)
        gl.bindVertexArray(node.vao)
        gl.drawElements(gl.TRIANGLES, node.count, gl.UNSIGNED_SHORT, 0)
      }
    }
    gl.bindVertexArray(null)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.disable(gl.DEPTH_TEST)
    gl.useProgram(outline.program)
    gl.uniform1i(outline.radius, Math.max(1, Math.round((w / r.width) * r.scale * 0.17)))
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    return canvas.transferToImageBitmap()
  }
  return {
    upload,
    draw,
    backend: 'webgl2',
    trim() {
      if (gl.isContextLost()) return
      target(1, 1)
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      scratch = new Uint8Array()
    },
    get targetBytes() {
      return canvas.width * canvas.height * 12 + scratch.byteLength
    },
    get lost() {
      return gl.isContextLost()
    },
  }
}
