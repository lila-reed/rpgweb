import { join, dirname, basename, resolve } from 'node:path'
import { readFile, readdir, access } from 'node:fs/promises'

export const idPattern = /^[a-z0-9][a-z0-9_-]{0,63}$/
export const assetPattern = /^[a-zA-Z0-9_-]+\.(png|webp|jpg|jpeg|mp3|ogg|wav|json|rig)$/
export async function entries(dir) {
  try {
    return await readdir(dir, { withFileTypes: true })
  } catch (error) {
    if (error.code === 'ENOENT') return []
    throw error
  }
}
export async function discover(root, runtime) {
  const installed = basename(root) === '@lilarpg' && basename(dirname(root)) === 'node_modules'
  const packages = new Map(),
    warnings = []
  async function scan(dir, source) {
    for (const entry of await entries(dir)) {
      if (!(entry.isDirectory() || entry.isSymbolicLink()) || entry.name.startsWith('.')) continue
      const folder = join(dir, entry.name)
      try {
        const pkg = JSON.parse(await readFile(join(folder, 'package.json'), 'utf8'))
        if (!pkg.name?.startsWith('@lilarpg/')) continue
        const id = pkg.name.slice(9)
        if (!idPattern.test(id)) continue
        if (['rpgweb', 'rpgeditor', 'rpgengine', 'rpgview'].includes(id)) {
          if (source !== 'runtime') packages.set(id, { folder, source })
          continue
        }
        await access(join(folder, 'index.mjs'))
        const data = JSON.parse(await readFile(join(folder, 'mod.json'), 'utf8'))
        if (data.id !== id) throw Error('package.json 和 mod.json 标识不匹配')
        const assets = join(folder, 'assets')
        const files = []
        for (const f of await entries(assets)) {
          if (f.isFile() && assetPattern.test(f.name)) files.push(f.name)
          if (f.isDirectory() && idPattern.test(f.name)) {
            for (const asset of await entries(join(assets, f.name)))
              if (asset.isFile() && assetPattern.test(asset.name)) files.push(f.name + '/' + asset.name)
          }
        }
        const stories = []
        for (const entry of await entries(join(folder, 'stories'))) {
          const key = entry.name
          if (!entry.isDirectory() || !idPattern.test(key) || !data.stories?.includes(key)) continue
          const storyDir = join(folder, 'stories', key)
          const files = await entries(storyDir)
          if (
            !['story.json', 'index.mjs'].every((name) =>
              files.some((f) => f.name === name && f.isFile()),
            )
          )
            continue
          const story = JSON.parse(await readFile(join(storyDir, 'story.json'), 'utf8'))
          stories.push({ key, title: story.title, description: story.description })
        }
        stories.sort((a, b) => data.stories.indexOf(a.key) - data.stories.indexOf(b.key))
        const requires =
          data.requires ??
          Object.keys(pkg.dependencies ?? {})
            .filter(
              (n) =>
                n.startsWith('@lilarpg/') &&
                !['rpgengine', 'rpgview', 'rpgeditor', 'rpgweb'].includes(n.slice(9)),
            )
            .map((n) => n.slice(9))
        if (
          !Array.isArray(requires) ||
          !requires.every((x) => typeof x === 'string' && idPattern.test(x))
        )
          throw Error('依赖格式错误')
        packages.set(id, {
          folder,
          source,
          mod: {
            id,
            title: data.title || id,
            locales: [
              ...new Set(
                Object.values(data.strings ?? {}).flatMap((values) => Object.keys(values ?? {})),
              ),
            ],
            stories,
            aliases: data.aliases,
            legacyStory: data.legacyStory,
            preview: data.preview,
            subtitle: data.subtitle,
            description: data.description,
            requires,
            files,
            source,
            version: pkg.version,
          },
        })
      } catch (e) {
        if (e.code !== 'ENOENT') warnings.push(entry.name + ' · ' + e.message)
      }
    }
  }
  const scopes = []
  for (let p = resolve(root); ; p = dirname(p)) {
    scopes.unshift(join(p, 'node_modules', '@lilarpg'))
    if (p === dirname(p)) break
  }
  for (const scope of new Set([
    ...scopes,
    ...['rpgweb', 'rpgview', 'rpgeditor'].map((n) => join(root, n, 'node_modules', '@lilarpg')),
  ]))
    await scan(scope, 'npm')
  if (!installed) {
    await scan(root, 'local')
    await scan(join(root, 'mods'), 'local')
  }
  const development = [...packages].some(([name, p]) => name !== 'rpgweb' && p.source === 'local')
  if (!development) await scan(join(runtime, 'mods'), 'runtime')
  const engine = packages.has('rpgengine'),
    editor = packages.has('rpgeditor'),
    view = packages.has('rpgview')
  if (!engine) warnings.push('缺少 @lilarpg/rpgengine，无法运行游戏。')
  if (!view) warnings.push('缺少 @lilarpg/rpgview。')
  const mods = [...packages.values()].filter((x) => x.mod).map((x) => x.mod)
  return { packages, info: { development, engine, editor, view, warnings, mods } }
}
