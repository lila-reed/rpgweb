import { actorPreview, drawSprite } from './sprites.mjs'
import { pocket, showBag, showPhone, showLog, showTasks, showParty, paintPortrait, showActivity } from './pocket.mjs'
import { renderer } from './canvas.mjs'
import { placeTarget } from './targets.mjs'
import { play, selectAudio, setLoopEffect } from './audio.mjs'
import { content, json, image } from './content.mjs'
import { setupPageControls } from './page.mjs'
import { createView } from '/rpgview/index.mjs'
import { mapData, translate } from '/rpgview/packages.mjs'
import { mainMenu, presentCampaign, messages, taskProgress } from '/rpgview/menu.mjs'

const $ = (id) => document.getElementById(id)
const canvas = $('world'),
  controls = $('hud').querySelector('footer'),
  panel = $('panel')
const keys = new Set()
const sessions = new Map()
const read = (key, fallback) => {
  try {
    return JSON.parse(localStorage.getItem('lila.' + key)) ?? fallback
  } catch {
    return fallback
  }
}
const store = (key, v) => localStorage.setItem('lila.' + key, JSON.stringify(v))
let lang = read('lang', 'zh'),
  disabled = read('disabled', [])
const menu = () => mainMenu(info, disabled, !!active)
let info,
  preview,
  createCampaign,
  active,
  cursor,
  timer,
  busy = false,
  zoom = false

function clearInput() {
  keys.clear()
  cursor = null
  active?.view.cancel()
}

// Retain the sprint modifier when switching from steering to a click route.
function releaseDirections() {
  for (const key of keys) if (key in mappings) keys.delete(key)
}

function notify(text, delay = 2100) {
  clearTimeout(timer)
  $('message').textContent = text
  $('message').hidden = false
  if (delay)
    timer = setTimeout(() => {
      $('message').hidden = true
    }, delay)
}

function show(title, text, choices = [['继续', () => {}]]) {
  $('levels').hidden = true
  clearInput()
  $('message').hidden = true
  $('heading').textContent = title
  $('copy').textContent = text
  $('choices').replaceChildren()
  for (const [label, fn, detail] of choices) {
    const button = document.createElement('button')
    button.textContent = label
    if (detail) {
      const line = document.createElement('span')
      line.textContent = detail
      button.append(line)
    }
    button.onclick = () => {
      panel.close()
      fn()
    }
    $('choices').append(button)
  }
  if (!panel.open) panel.showModal()
  $('choices').firstElementChild?.focus()
}

function scene(pack, session, arrival) {
  const { map, game, events } = arrival
  const t = (k) => translate(pack.data, lang, k)
  for (const e of map.entities) e.prompt = t(e.prompt)
  for (const a of [map.player, ...map.entities])
    if (!pack.atlas[a.sprite]) throw Error('缺少图像 ' + a.sprite)
  session.data = { ...map, urls: pack.urls }
  session.lastFrame = null
  session.screen = renderer(canvas, pack.sprites, pack.sky, map)
  session.view = createView(
    game,
    presentCampaign(pack.data, session.campaign, map, lang, pack.atlas),
    map,
    pack.atlas,
  )
  session.actorsReady = pack
    .prepareActors([
      map.player.sprite,
      ...map.entities.map((e) => e.sprite),
      ...(session.view.wardrobe?.options ?? []).map((option) => option.sprite),
    ])
    .catch(console.warn)
  session.queue.push(...messages(pack.data, events, lang))
  session.arrival = arrival
}
async function load(id, saved, background = false, story) {
  const pack = await content(info.mods, id, undefined, {}, story, { deferActors: true })
  const sky = pack.urls[pack.data.sky || 'sky.png']
  if (sky) pack.sky = await image(sky)
  else {
    pack.sky = document.createElement('canvas')
    const context = pack.sky.getContext('2d')
    const fill = context.createLinearGradient(0, 0, 0, 150)
    fill.addColorStop(0, '#152443')
    fill.addColorStop(1, '#685186')
    context.fillStyle = fill
    context.fillRect(0, 0, 300, 150)
  }
  const scripts = background
    ? []
    : await Promise.all(
        (pack.data.assetsOnly ? pack.layers.slice(-1) : pack.layers).map(
          (m) =>
            import(
              '/mods/' + m.id + (m.id === id && story ? '/stories/' + story : '') + '/index.mjs'
            ),
        ),
      )
  const campaign = createCampaign(pack.data, scripts, (key) => mapData(pack.data, key), saved)
  const session = { pack, campaign, story, queue: [] }
  scene(pack, session, campaign.start)
  await session.actorsReady
  return session
}
function selectSceneAudio() {
  const { data, campaign } = active
  selectAudio(campaign.world.flags.quiet ? { ...data, audio: { ...data.audio, music: '' } } : data)
}
function hud() {
  const { title, subtitle, id } = active.data
  $('place').textContent = translate(active.pack.data, lang, title)
  $('subtitle').textContent = subtitle || id
  document.title = $('place').textContent + ' · ' + (subtitle || id)
  $('message').hidden = $('home').hidden = true
  $('hud').hidden = false
  $('phone').hidden = !active.campaign.phoneUnlocked
  $('bag').hidden = !!active.data.hidePockets
  $('closet').hidden = !active.view.wardrobe
  history.replaceState(null, '', '#' + id + (active.story ? '/' + active.story : ''))
  selectSceneAudio()
  active.cue = null
  $('targets').replaceChildren()
  active.historyKey = null
}
async function travel(path, restart = false, saved) {
  if (busy) return
  busy = true
  clearInput()
  try {
    let [id, story] = path.split('/')
    const games = menu().available
    let mod = games.find((m) => m.id === id)
    if (!mod && !story) {
      mod = games.find((m) => m.aliases?.includes(id) || m.stories?.some((s) => s.key === id))
      if (mod?.stories?.some((s) => s.key === id)) story = id
      id = mod?.id
    }
    const old = mod?.legacyStory
    if (!story && old && saved?.states?.main?.entities.some((e) => e.id === old.entity))
      story = old.story
    if (!mod || (story && !mod.stories?.some((s) => s.key === story)))
      throw Error('请在 MOD 管理中检查依赖和启用状态')
    const key = id + (story ? '/' + story : '')
    if (!sessions.has(key) || restart) sessions.set(key, await load(id, saved, false, story))
    active = sessions.get(key)
    hud()
    $('zoom').setAttribute('aria-pressed', (zoom = false))
  } catch (e) {
    notify('无法载入 · ' + e.message, 0)
  } finally {
    busy = false
  }
}
function islands(restart = false) {
  show(
    restart ? '开始游戏' : '选择旅程',
    restart ? '选择游戏，开始新的旅程。' : '切换时会保留本次游玩的进度。',
    menu().available.flatMap((m) => [
      [m.title, () => travel(m.id, restart), m.description],
      ...(m.stories ?? []).map((s) => [
        '番外 · ' + s.title,
        () => travel(m.id + '/' + s.key, restart),
        s.description,
      ]),
    ]),
  )
}
function slots(save) {
  const choices = menu().slots.map((n) => {
    const entry = read('slot' + n)
    const write = () => {
      try {
        store('slot' + n, {
          id: active.data.id + (active.story ? '/' + active.story : ''),
          title: active.data.title,
          time: new Date().toLocaleString(),
          state: active.campaign.snapshot(),
        })
        notify('已保存至存档 ' + n)
      } catch (e) {
        notify('保存失败 · ' + e.message)
      }
    }
    return [
      '存档 ' + n + '   ·   ' + (entry?.title ?? '空'),
      () => {
        if (save) {
          if (entry)
            show('覆盖存档 ' + n + '？', entry.title, [
              ['确认覆盖', write],
              ['取消', () => slots(true)],
            ])
          else write()
        } else if (entry) {
          // Legacy slots stored only the absolute deadline and local save date.
          const phone = entry.state?.world?.phone
          const savedAt = Date.parse(entry.time)
          if (phone?.deadline != null && phone.lastSeen == null && Number.isFinite(savedAt))
            phone.lastSeen = savedAt
          travel(entry.id, true, entry.state)
        } else slots(false)
      },
      entry?.time,
    ]
  })
  show(save ? '保存进度' : '读取存档', '存档保存在当前浏览器中。', choices)
}
function settings() {
  const codes = menu().languages
  show('游戏设置', '剧情语言 · ' + lang + '　使用 MOD 提供的翻译。', [
    ...[...codes].map((l) => [
      { zh: '简体中文', en: 'English' }[l] || l,
      () => {
        lang = l
        store('lang', lang)
        for (const s of sessions.values()) {
          const a = s.arrival
          const fresh = mapData(s.pack.data, a.map.mapId)
          a.map.entities.forEach(
            (e, i) => (e.prompt = fresh.entities[i].prompt || e.title || e.prompt),
          )
          scene(s.pack, s, { ...a, events: [] })
        }
      },
    ]),
    ['返回', () => {}],
  ])
  $('levels').hidden = false
}
function manage() {
  show('MOD 管理', '点击切换启用状态。停用基础包时，依赖它的旅程也会暂停。', [
    ...menu().games.map((m) => [
      (disabled.includes(m.id) ? '○ 已停用' : m.reason ? '△ 不可用' : '● 已启用') + '   ' + m.title,
      () => {
        disabled = disabled.includes(m.id)
          ? disabled.filter((k) => k !== m.id)
          : [...disabled, m.id]
        store('disabled', disabled)
        if (active && !menu().available.some((v) => v.id === active.data.id)) active = null
        refreshPreview()
        home()
        manage()
      },
      m.reason || [m.version, ...m.requires].join(' · '),
    ]),
    ['完成', () => {}],
  ])
}
let previewRequest = 0
async function refreshPreview() {
  const ticket = ++previewRequest
  const { available } = menu()
  const sample = available.find((m) => m.id === 'starlighttown') ?? available[0]
  if (sample?.id === preview?.data.id) return
  preview = null
  if (!sample) return
  try {
    const bg = await load(
      sample.id,
      null,
      true,
      sample.stories?.find((s) => s.key === sample.preview)?.key,
    )
    if (ticket === previewRequest) preview = bg
  } catch (e) {
    if (ticket === previewRequest) $('warning').textContent = e.message
  }
}
function home() {
  clearInput()
  selectAudio(null)
  history.replaceState(null, '', '/')
  $('hud').hidden = $('message').hidden = true
  $('story').hidden = true
  $('closeup').hidden = true
  document.body.classList.remove('directing')
  $('home').hidden = false
  document.title = '星光镇 · Starlight Town'
  $('warning').textContent =
    info.warnings.join('\n') || (!menu().available.length ? '没有可用的 MOD，请检查启用状态。' : '')
  const callbacks = {
    start: () => islands(true),
    resume: () => {
      hud()
      // Restore the gameplay transform before the first click after leaving the menu.
      if (active.lastFrame) active.screen.draw(active.lastFrame, performance.now(), zoom)
    },
    load: () => slots(false),
    mods: manage,
    settings,
    editor: () => location.assign('/editor'),
  }
  $('actions').replaceChildren(
    ...menu().actions.map(([id, label, blocked]) => {
      const el = document.createElement('button')
      el.className = 'frame'
      el.dataset.action = id
      el.textContent = label
      el.disabled = !!blocked
      el.onclick = callbacks[id]
      return el
    }),
  )
}
$('menu').onclick = home
$('log').onclick = () => {
  clearInput()
  showLog(active, lang)
}
$('save').onclick = () => slots(true)
$('party').onclick = () => {
  clearInput()
  showParty(active, lang)
}
$('bag').onclick = () => {
  clearInput()
  showBag(active, lang)
}
$('phone').onclick = () => {
  clearInput()
  showPhone(active.campaign)
}

const wardrobe = $('wardrobe')
$('close-closet').onclick = () => wardrobe.close()
function openWardrobe() {
  const model = active?.view.wardrobe
  if (!model || busy || panel.open) return
  clearInput()
  $('message').hidden = true
  $('closet-title').textContent = model.name ? model.name + '的衣橱' : '衣橱'
  const { atlas, sprites } = active.pack
  let facing = 0,
    closeup = false
  const detail = $('look-detail')
  const hasModel = () => model.options.some(({ sprite }) => actorPreview(sprites, atlas[sprite]))
  detail.hidden = !hasModel()
  const previews = []
  const cards = model.options.map(({ sprite, title }) => {
    const card = document.createElement('button')
    const equipped = sprite === model.current
    card.setAttribute('aria-pressed', String(equipped))
    const image = document.createElement('canvas')
    const f = atlas[sprite]
    if (f.detail) image.style.imageRendering = 'auto'
    previews.push(() => {
      // Size the card for the display. Zoom with the model projection instead
      // of keeping three full-resolution, mostly empty portrait canvases.
      const width = closeup ? Math.min(f.width, (f.foot - f.top) * 0.35) : f.width
      const pixels = (closeup ? 320 : 192) * Math.min(2, devicePixelRatio) * 1.5
      const density = f.detail ? Math.min(f.detail.scale, pixels / width) : 1
      image.width = Math.round(width * density)
      image.height = Math.round((image.width * f.height) / f.width)
      const ctx = image.getContext('2d')
      ctx.setTransform(density, 0, 0, density, image.width / 2, 0)
      // The canvas on each card already retains these pixels. Treat both
      // full-length and cropped cards as one-off renders outside the map LRU.
      const crop = closeup
        ? {
            x: (f.width - width) / 2,
            y: f.top - 1.25,
            w: width,
            h: image.height / density,
          }
        : { x: 0, y: 0, w: f.width, h: f.height }
      drawSprite(
        ctx,
        sprites,
        f.x + (facing % f.directions) * f.width,
        f.y,
        f.width,
        f.height,
        -f.width / 2,
        -crop.y,
        undefined,
        crop,
      )
    })
    const state = document.createElement('span')
    state.textContent = equipped ? '✓ 已穿戴' : '换上'
    card.append(image, title, state)
    card.onclick = () => {
      if (!model.equip(sprite)) return
      wardrobe.close()
      if (!equipped) notify('已换上' + title, 1300)
    }
    return card
  })
  function turn(delta) {
    detail.setAttribute('aria-pressed', String(closeup))
    detail.textContent = closeup ? '全身预览' : '面部特写'
    facing = (facing + delta + 8) % 8
    for (const draw of previews) draw()
  }
  $('looks').replaceChildren(...cards)
  const selected = cards.find((b) => b.getAttribute('aria-pressed') === 'true')
  detail.onclick = () => {
    closeup = !closeup
    turn(0)
    if (closeup && $('looks').scrollWidth > $('looks').clientWidth)
      selected?.scrollIntoView({ block: 'nearest', inline: 'center' })
  }
  wardrobe.onclose = () => {
    for (const canvas of $('looks').querySelectorAll('canvas')) canvas.width = canvas.height = 1
    $('looks').replaceChildren()
    detail.onclick = $('turn-left').onclick = $('turn-right').onclick = wardrobe.onkeydown = null
  }
  $('turn-left').onclick = () => turn(-1)
  $('turn-right').onclick = () => turn(1)
  wardrobe.onkeydown = (e) => {
    if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
      e.preventDefault()
      turn(e.code === 'ArrowLeft' ? -1 : 1)
    }
  }
  wardrobe.showModal()
  selected?.focus()
  // A map change or another MOD may have evicted an outfit. Only paint
  // the static cards once the current set of components has been checked.
  active.pack
    .prepareActors(model.options.map(({ sprite }) => sprite))
    .catch(console.warn)
    .then(() => {
      if (!wardrobe.open || !cards[0].isConnected) return
      detail.hidden = !hasModel()
      turn(0)
    })
}
$('closet').onclick = openWardrobe

function help() {
  show(
    '旅行手册',
    '方向键或 WASD 移动，按住 Shift 加速，按 F、E 或空格互动。也可以直接点击地面、物品或角色。\n\n按 C 或点击衣服图标换装。点击左上角的地点名称切换旅程，点击星标查看任务。右上角第二排可查看对话记录和保存进度。按 Esc 关闭面板或打开主菜单。',
    [
      ['继续旅行', () => {}],
      [
        '重新开始当前旅程',
        () =>
          show('重新开始？', '当前旅程的任务和位置将会重置。', [
            [
              '确认重置',
              () => travel(active.data.id + (active.story ? '/' + active.story : ''), true),
            ],
            ['取消', () => {}],
          ]),
      ],
    ],
  )
  $('levels').hidden = false
}

$('travel').onclick = () => islands()
$('help').onclick = help
function showObjective(task) {
  if (!task) return
  const body = [task.detail, task.hint].filter(Boolean).join('\n\n')
  show([task.title, taskProgress(task)].filter(Boolean).join('  ·  '), body, [
    ['继续探索', () => {}],
    ['选择旅程', () => islands()],
  ])
}
$('mission').onclick = () => {
  clearInput()
  showTasks(active, lang)
}
$('current').onclick = () => showObjective(active.task)

function renderHistory(task) {
  const history = task.history ?? []
  const key = history.map((row) => row.title + row.count).join('|')
  if (active.historyKey === key) return
  active.historyKey = key
  const list = $('history')
  list.hidden = !history.length
  list.replaceChildren(
    ...history.map((entry, i) => {
      const button = document.createElement('button')
      button.setAttribute('aria-label', '已完成 · ' + entry.title)
      const title = document.createElement('span'),
        progress = document.createElement('b')
      title.textContent = entry.title
      progress.textContent = taskProgress(entry)
      button.append(title, progress)
      button.onclick = () => showObjective(active.task.history[i])
      return button
    }),
  )
  list.scrollTop = list.scrollHeight
}

function renderTargets(targets) {
  const layer = $('targets')
  targets.sort((a, b) => Number(a.optional) - Number(b.optional))
  for (const [i, t] of targets.entries()) {
    let button = layer.children[i]
    if (!button) {
      button = document.createElement('button')
      button.className = 'target'
      button.innerHTML = '<span><kbd></kbd><b></b></span><i></i>'
      button.onclick = () => {
        if (!active || active.campaign.currentCue() || busy) return
        releaseDirections()
        active.view.navigate(button.dataset.id)
      }
      layer.append(button)
    }
    button.classList.toggle('optional', !!t.optional)
    if (button.dataset.id !== t.id) button.dataset.id = t.id
    const [label, icon] = button.children
    const [key, action] = label.children
    if (key.textContent !== t.key) key.textContent = t.key
    if (action.textContent !== t.action) action.textContent = t.action
    if (icon.textContent !== t.text) icon.textContent = t.text
  }
  while (layer.childElementCount > targets.length) layer.lastElementChild.remove()
  if (!targets.length) return
  const obstacles = Array.from(document.querySelectorAll('#hud header, #hud nav, #hud footer'),
    (el) => el.getBoundingClientRect()).filter((rect) => rect.width && rect.height)
  obstacles.push(targets[0].player)
  // Batch layout reads before positioning any of the buttons.
  const labels = targets.map((t, i) => {
    const [label, icon] = layer.children[i].children
    t.labelWidth = label.offsetWidth - (label.dataset.arrow ? 18 : 0)
    t.labelHeight = label.offsetHeight
    return { label, icon, t, ...placeTarget(t, obstacles, innerWidth, innerHeight) }
  })
  for (const { label, icon, t, x, y, showPin, direction } of labels) {
    const button = label.parentElement
    button.style.left = x + 'px'
    button.style.top = y + 'px'
    if (label.dataset.arrow !== direction) label.dataset.arrow = direction
    icon.hidden = !showPin
    if (showPin) {
      icon.style.left = `calc(50% + ${t.left - x}px)`
      icon.style.top = `calc(50% + ${t.top - y}px)`
    }
  }
}
function interact() {
  keys.clear()
  active.view.action(active.near)
}
$('interact').onclick = interact

// Campaign state owns the cursor. The browser only supplies elapsed time and input.
function advanceStory() {
  const arrival = active.campaign.advance()
  if (arrival) {
    scene(active.pack, active, arrival)
    hud()
  }
}
function nextLine() {
  if (active?.campaign.currentCue()?.text && !panel.open && $('home').hidden) {
    $('story').hidden = true
    advanceStory()
  }
}
$('story').onclick = nextLine

function paperRows(container, text, emphasis) {
  container.replaceChildren()
  for (const [index, row] of text.split('\n').entries()) {
    const line = document.createElement('span')
    if (index === emphasis) line.className = 'emphasis'
    for (const part of row.split(/(□+)/)) {
      const segment = document.createElement('span')
      if (part.startsWith('□')) segment.className = 'smear'
      segment.textContent = part
      line.append(segment)
    }
    container.append(line)
  }
}

// The insert shares the cue's lifetime. It never takes focus or pauses the sequence.
const closeup = $('closeup')
closeup.onclick = nextLine
function fitCloseup() {
  if (closeup.hidden) return
  const story = $('story')
  const bottom = story.hidden
    ? Math.min(190, innerHeight * 0.22)
    : innerHeight - story.getBoundingClientRect().top
  closeup.style.bottom = bottom + 'px'
}
new ResizeObserver(fitCloseup).observe($('story'))
window.addEventListener('resize', fitCloseup)
function showCloseup(id) {
  const shot = active.pack.data.closeups?.[id]
  closeup.hidden = !shot
  if (!shot) {
    closeup.replaceChildren()
    return
  }
  const t = (s) => translate(active.pack.data, lang, s)
  if (shot.image) {
    const url = active.pack.urls[shot.outfits?.[active.view.wardrobe?.current] ?? shot.image]
    if (!url) {
      closeup.hidden = true
      return
    }
    if (closeup.firstChild?.getAttribute('src') !== url) {
      const img = new Image()
      img.alt = t(shot.alt)
      img.onerror = () => {
        if (closeup.firstChild !== img) return
        closeup.hidden = true
        closeup.replaceChildren()
      }
      img.src = url
      closeup.replaceChildren(img)
    }
  } else if (closeup.firstChild?.dataset.paper !== id) {
    const paper = document.createElement('article')
    paper.className = 'paper'
    paper.dataset.paper = id
    const title = document.createElement('strong')
    title.textContent = t(shot.title)
    const body = document.createElement('div')
    paperRows(body, t(shot.text), shot.emphasis)
    paper.append(title, body)
    closeup.replaceChildren(paper)
  }
  fitCloseup()
}

function direct(now) {
  let cue = active.campaign.currentCue()
  if (cue && active.cue === cue && cue.ms && now - active.cueTime >= cue.ms) {
    advanceStory()
    cue = active.campaign.currentCue()
  }
  if (cue !== active.cue) {
    if (!cue?.allowMove) {
      keys.clear()
      cursor = null
      if (active.cue?.allowMove) active.view.cancel()
    }
    $('story').hidden = !cue?.text
    document.body.classList.toggle('directing', !!cue)
    active.cue = cue
    active.cueTime = now
    if (cue) {
      $('message').hidden = true
      if (cue.flags?.quiet !== undefined) selectSceneAudio()
      if (cue.sound) play(cue.sound)
      if (cue.device === 'phone') showPhone(active.campaign, advanceStory)
      if (cue.device === 'activity') showActivity(active.campaign, active.pack.urls)
      const t = (s) => translate(active.pack.data, lang, s)
      $('scene-place').textContent = t(cue.kicker || active.data.chapter || active.data.title)
      $('speaker').textContent = t(cue.speaker)
      paintPortrait($('portrait'), active.pack, cue)
      $('story').classList.toggle('paper', cue.style === 'paper')
      $('line').textContent = t(cue.text)
      if (cue.style === 'paper') paperRows($('line'), t(cue.text), cue.emphasis)
      $('translation').textContent = cue.translation?.[lang] ?? ''
    }
    showCloseup(cue?.closeup)
  }
  return cue ? now - active.cueTime : 0
}
$('close').onclick = () => panel.close()
$('zoom').onclick = () => $('zoom').setAttribute('aria-pressed', (zoom = !zoom))
setupPageControls(notify)

const mappings = {
  KeyW: 'up',
  ArrowUp: 'up',
  KeyS: 'down',
  ArrowDown: 'down',
  KeyA: 'left',
  ArrowLeft: 'left',
  KeyD: 'right',
  ArrowRight: 'right',
}
const holdDelay = 205
let repeatFrom = Infinity
function steer(held = false, redirect = false) {
  // Last pressed key wins on each axis, even during a quick reversal.
  let x = 0, y = 0
  for (const key of keys) {
    if (mappings[key] === 'right') x = 1
    if (mappings[key] === 'left') x = -1
    if (mappings[key] === 'down') y = 1
    if (mappings[key] === 'up') y = -1
  }
  active.view.steer(x, y, held, redirect)
}

window.addEventListener('keydown', (e) => {
  if (pocket.open || !active || !$('home').hidden || busy || e.ctrlKey || e.metaKey || e.altKey)
    return
  const confirmKey = ['KeyE', 'KeyF', 'Space', 'Enter'].includes(e.code)
  if (wardrobe.open) {
    if (!e.repeat && e.code === 'KeyC') wardrobe.close()
    return
  }
  if (panel.open) {
    if (!e.repeat && (e.code === 'KeyE' || e.code === 'KeyF' || e.code === 'Space')) {
      e.preventDefault()
      $('choices').firstElementChild?.click()
    }
    return
  }
  const cue = active.campaign.currentCue()
  if (cue && !(cue.allowMove && (e.code in mappings || e.key === 'Shift'))) {
    if (confirmKey) {
      e.preventDefault()
      if (!e.repeat) nextLine()
    } else if (e.code === 'Escape') home()
    return
  }
  if (controls.hidden && (confirmKey || e.code in mappings)) return
  if (e.key === 'Shift') keys.add(e.code)
  else if (e.code === 'KeyC' && !e.repeat) openWardrobe()
  else if (e.code in mappings) {
    e.preventDefault()
    if (e.repeat || keys.has(e.code)) return
    if (![...keys].some((k) => k in mappings)) repeatFrom = performance.now() + holdDelay
    keys.add(e.code)
    steer()
  } else if (!e.repeat && confirmKey) {
    e.preventDefault()
    interact()
  } else if (e.code === 'Escape') home()
})
window.addEventListener('keyup', (e) => {
  if (keys.delete(e.code) && e.code in mappings && [...keys].some((k) => k in mappings))
    steer(false, true)
})
window.addEventListener('blur', clearInput)
canvas.onpointermove = (e) => {
  if (e.pointerType === 'mouse') cursor = { x: e.clientX, y: e.clientY }
}
canvas.onpointerleave = () => {
  cursor = null
}
canvas.onclick = (e) => {
  if (!active || busy || panel.open || wardrobe.open) return
  const cue = active.campaign.currentCue()
  if (cue && !cue.allowMove) return nextLine()
  if (controls.hidden) return
  releaseDirections()
  active.view.click(active.screen.toWorld({ x: e.clientX, y: e.clientY }), active.screen.opaque)
}

function flush() {
  while (active.queue.length && !panel.open) {
    const event = active.queue.shift()
    if (event.portal) {
      clearInput()
      const arrival = active.campaign.travel(event.portal)
      scene(active.pack, active, arrival)
      hud()
    }
    if (event.music)
      selectAudio({ ...active.data, audio: { ...active.data.audio, music: event.music } })
    if (event.sound) play(event.sound)
    if (!event.text) continue
    if (event.complete)
      show(event.speaker || '任务完成', event.text, [
        ['继续探索', () => {}],
        ['选择旅程', () => islands()],
      ])
    else if (event.speaker) show(event.speaker, event.text)
    else notify(event.text)
  }
}
let lastPlayFrame
document.addEventListener('visibilitychange', () => { lastPlayFrame = undefined })
function tick(now) {
  try {
    const previous = lastPlayFrame
    lastPlayFrame = undefined
    if (!$('home').hidden) {
      const bg = active?.data.indoor ? active : preview
      if (bg && (bg !== active || active.lastFrame)) {
        const frame = bg === active ? { ...active.lastFrame } : bg.view.frame(now)
        frame.commands = frame.commands.filter((c) => c.op !== 'badge')
        bg.screen.draw(frame, now, false, true)
      } else {
        const ctx = canvas.getContext('2d')
        ctx.resetTransform()
        ctx.fillStyle = '#192851'
        ctx.fillRect(0, 0, canvas.width, canvas.height)
      }
    } else if (active && !busy && !panel.open && !wardrobe.open && !pocket.open) {
      if (!document.hidden) {
        if (previous != null) active.campaign.elapse(now - previous)
        lastPlayFrame = now
      }
      const elapsed = direct(now)
      const { view, screen } = active
      if (now >= repeatFrom && [...keys].some((k) => k in mappings)) steer(true)
      const scene = view.frame(
        now,
        cursor && screen.toWorld(cursor),
        screen.opaque,
        elapsed,
        keys.has('ShiftLeft') || keys.has('ShiftRight'),
      )
      // A click-to-walk interaction can start a sequence inside frame().
      // Hide the next objective before this same frame reaches the player.
      if (active.campaign.currentCue() !== active.cue) direct(now)
      active.lastFrame = scene
      setLoopEffect(scene.loopEffect)
      const targets = screen.draw(scene, now, zoom)
      const { task, prompt } = scene
      const party = active.pack.data.party
      $('party').hidden = !party || !!(party.unlockFlag && !active.campaign.world.flags[party.unlockFlag])
      if ($('phone').hidden === active.campaign.phoneUnlocked)
        $('phone').hidden = !active.campaign.phoneUnlocked
      active.task = task
      controls.hidden = !!active.data.scriptedMovement && !!task.done
      active.near = scene.near
      $('mission').hidden = !!task.hidden && !task.done
      $('tasks').hidden = !!task.hidden
      const chapter = task.chapter || '任务目标'
      if ($('task-chapter').textContent !== chapter) $('task-chapter').textContent = chapter
      if (task.hidden) {
        $('history').hidden = true
        active.historyKey = null
      } else renderHistory(task)
      if ($('objective').textContent !== task.title) $('objective').textContent = task.title
      const counter = taskProgress(task)
      if ($('counter').textContent !== counter) $('counter').textContent = counter
      if ($('prompt').textContent !== (prompt || '互动')) $('prompt').textContent = prompt || '互动'
      renderTargets(targets)

      active.queue.push(...messages(active.pack.data, scene.events, lang))
      flush()
    }
  } catch (e) {
    show('无法继续', e.message, [
      [
        '返回主菜单',
        () => {
          active = null
          preview = null
          home()
        },
      ],
    ])
  }
  requestAnimationFrame(tick)
}

window.addEventListener('resize', () => {
  if (wardrobe.open && active?.lastFrame)
    active.screen.draw(active.lastFrame, performance.now(), zoom)
})
window.addEventListener('hashchange', () => {
  if (location.hash) travel(location.hash.slice(1))
  else home()
})
const initialHash = location.hash.slice(1)
try {
  info = await json('/api/packages')
  if (info.engine) ({ createCampaign } = await import('/rpgengine/campaign.mjs'))
  home()
  requestAnimationFrame(tick)
  const requested = initialHash
  if (requested) await travel(requested)
  await refreshPreview()
} catch (e) {
  notify(e.message, 0)
}
