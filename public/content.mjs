import { loadDetails } from './sprites.mjs'
import { orderMods, compose } from '/rpgview/packages.mjs'

export async function json(url) {
  const res = await fetch(url)
  if (!res.ok) throw Error(url + ' · ' + res.status)
  return res.json()
}
export async function image(url) {
  const img = new Image()
  img.src = url
  await img.decode()
  return img
}

export async function content(
  catalog,
  id,
  draft,
  imports = {},
  story,
  { deferActors = false, models = true } = {},
) {
  const mods = draft
    ? [
        ...catalog.filter((m) => m.id !== id),
        { ...draft, files: catalog.find((m) => m.id === id)?.files ?? [] },
      ]
    : catalog
  const layers = orderMods(mods, id)
  const urls = {}
  const sheetsToLoad = []
  const manifests = await Promise.all(
    layers.map((m) => {
      const dir = '/mods/' + m.id + '/'
      if (m.id === id && story) return json(dir + 'stories/' + story + '/story.json')
      return m.id === id && draft ? draft : json(dir + 'mod.json')
    }),
  )
  for (const [i, m] of layers.entries()) {
    const dir = '/mods/' + m.id + '/assets/'
    for (const f of m.files) urls[f] = dir + f
    for (const folder of [...(manifests[i].assetFolders ?? []), '']) {
      const prefix = folder ? folder + '/' : ''
      for (const f of m.files) {
        const name = f.slice(prefix.length)
        if (f.startsWith(prefix) && !name.includes('/')) urls[name] = dir + f
      }
      if (m.files.includes(prefix + 'atlas.json')) sheetsToLoad.push(dir + prefix)
    }
  }
  Object.assign(urls, imports)
  const data = compose(manifests)
  const atlas = {}
  // Keep the existing vertical coordinates, but never allocate the giant
  // intermediate canvas. Each logical sprite still belongs to just one page.
  const sprites = { pages: [], width: 1, height: 0 }
  function append(img) {
    sprites.pages.push({ img, y: sprites.height })
    sprites.width = Math.max(sprites.width, img.width)
    sprites.height += img.height
  }
  // Request independent sheets together. Source order determines replacement
  // priority and the logical y offset, regardless of which image decoded first.
  const pages = await Promise.all(sheetsToLoad.map((dir) =>
    Promise.all([json(dir + 'atlas.json'), image(dir + 'atlas.png')]),
  ))
  for (const [metadata, img] of pages) {
    for (const [key, f] of Object.entries(metadata)) atlas[key] = { ...f, y: f.y + sprites.height }
    append(img)
  }
  for (const [key, r] of Object.entries(data.resources ?? {})) {
    if (r.kind !== 'image') continue
    const img = await image(urls[r.file])
    const width = Math.max(1, Math.round(Number(r.width) || Math.min(128, img.width)))
    const height = Math.max(1, Math.round((img.height * width) / img.width))
    atlas[key] = { x: 0, y: sprites.height, width, height, top: 0, foot: height - 4, directions: 1, poses: 1 }
    if (img.width === width) append(img)
    else {
      const scaled = document.createElement('canvas')
      scaled.width = width
      scaled.height = height
      const ctx = scaled.getContext('2d')
      ctx.imageSmoothingEnabled = false
      ctx.drawImage(img, 0, 0, width, height)
      append(scaled)
    }
  }
  // The editor can still display logical atlas frames if rpgengine is absent.
  const details = models
    ? atlas
    : Object.fromEntries(Object.entries(atlas).filter(([, f]) => f.detail?.format !== 'rig-v1'))
  const prepareActors = await loadDetails(sprites, details, urls, image, deferActors)
  return { layers, data, atlas, sprites, urls, prepareActors, bases: manifests.slice(0, -1) }
}
