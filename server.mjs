import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, basename } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { discover, idPattern, assetPattern } from './packages.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const web = join(root, 'rpgweb', 'public')
const types = {
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.rig': 'application/octet-stream',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ogg': 'audio/ogg',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
}

function resolveRoute(path, packages) {
  if (path === '/') return join(web, 'index.html')
  if (/^\/[\w-]+\.(css|mjs|svg)$/.test(path)) return join(web, path)
  if (path === '/editor' || path === '/editor/') path = '/rpgeditor/index.html'
  const [, name, file, ...rest] = path.split('/')
  const pkg = packages.get(name)
  if (!rest.length && pkg) {
    if (name === 'rpgeditor' && /^(index\.html|index\.mjs|editor\.css|map\.mjs)$/.test(file))
      return join(pkg.folder, file)
    if (['rpgengine', 'rpgview'].includes(name) && /^[\w-]+\.mjs$/.test(file))
      return join(pkg.folder, file)
  }
  const mod = packages.get(file)
  if (name === 'mods' && mod?.mod) {
    if (rest.length === 1 && ['mod.json', 'index.mjs'].includes(rest[0]))
      return join(mod.folder, rest[0])
    if (
      rest.length === 3 &&
      rest[0] === 'stories' &&
      mod.mod.stories.some((s) => s.key === rest[1]) &&
      ['story.json', 'index.mjs'].includes(rest[2])
    )
      return join(mod.folder, ...rest)
    if (rest[0] === 'assets' && mod.mod.files.includes(rest.slice(1).join('/')))
      return join(mod.folder, ...rest)
  }
}

async function body(req) {
  let size = 0
  const chunks = []
  for await (const chunk of req) {
    size += chunk.length
    if (size > 48 * 1024 * 1024) throw Error('一次导入的总大小过大，请分批保存')
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString())
}
export function createWebServer({
  workspace = root,
  runtime = process.env.LILARPG_RUNTIME ||
    join(basename(workspace) === '@lilarpg' ? process.cwd() : workspace, '.lilarpg'),
} = {}) {
  let catalog
  return createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; img-src 'self' blob: data:; media-src 'self' blob: data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
    )
    const path = req.url.split('?')[0]
    const post = req.method === 'POST' && path === '/api/project'
    if (!post && !['GET', 'HEAD'].includes(req.method)) return res.writeHead(405).end()
    const json = (obj, status = 200) =>
      res.writeHead(status, { 'Content-Type': types['.json'] }).end(JSON.stringify(obj))
    try {
      if (!catalog || path.startsWith('/api/')) catalog = await discover(workspace, runtime)
      const { packages, info } = catalog
      if (path === '/api/packages') return json(info)
      if (path === '/api/mods') return json(info.mods)
      if (info.editor && path.startsWith('/api/project')) {
        const host = req.headers.host
        if (
          !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host) ||
          (req.headers.origin && req.headers.origin !== 'http://' + host)
        )
          return json({ error: '仅限本机' }, 403)
        const editor = await import(
          pathToFileURL(join(packages.get('rpgeditor').folder, 'storage.mjs')).href
        )
        if (post) {
          if (
            req.headers['x-lilarpg-editor'] !== '1' ||
            req.headers['content-type'] !== 'application/json'
          )
            return json({ error: '需要编辑器请求' }, 403)
          const result = await editor.saveProject(await body(req), {
            root: workspace,
            runtime,
            idPattern,
            assetPattern,
            packages,
            info,
          })
          catalog = null
          return json(result)
        }
        const id = path.match(/^\/api\/project\/([\w-]+)$/)?.[1]
        const p = packages.get(id)
        if (p?.mod) {
          const revision = await editor.revision(p.folder)
          const data = JSON.parse(await readFile(join(p.folder, 'mod.json'), 'utf8'))
          data.requires ??= p.mod.requires
          return json({ data, code: await readFile(join(p.folder, 'index.mjs'), 'utf8'), revision })
        }
      }
      const file = resolveRoute(path, packages)
      if (!file) return res.writeHead(404).end()
      const data = await readFile(file)
      res
        .writeHead(200, { 'Content-Type': types[extname(file)], 'Content-Length': data.length })
        .end(data)
    } catch (e) {
      if (e.code === 'ENOENT') return res.writeHead(404).end()
      if (post) return json({ error: e.message }, 400)
      console.error(e)
      res.writeHead(500).end('Cannot load resource')
    }
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = createWebServer()
  server.listen(Number(process.env.PORT || 4173), '127.0.0.1', () => {
    console.log(`Starlight Town  http://127.0.0.1:${server.address().port}/`)
  })
}
