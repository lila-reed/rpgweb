import { inventoryEntries, countdownText, portraitFor, signLines, taskJournal } from '/rpgview/menu.mjs'

import { translate } from '/rpgview/packages.mjs'
import { play } from './audio.mjs'
import { drawAtlas } from './sprites.mjs'
import { clockDraft } from './clock-draft.mjs'
import { tracingSheet } from './tracing-sheet.mjs'
const get = (id) => document.getElementById(id)
export const pocket = get('pocket')
const display = get('display')
let release
function close() {
  if (!pocket.open) return
  // The native close event can be deferred until the tab becomes visible again.
  release?.()
  release = null
  pocket.close()
}
pocket.oncancel = (e) => {
  e.preventDefault()
  if (pocket.classList.contains('required')) return
  close()
}
get('put-away').onclick = close
pocket.addEventListener('keydown', (e) => {
  if (pocket.classList.contains('required')) return
  if (e.code === 'KeyF' && pocket.classList.contains('feedback')) return
  if ((e.code === 'KeyF' || e.code === 'Escape') && !e.repeat) {
    e.preventDefault()
    e.stopPropagation()
    close()
  }
})
function open(kind, title, done) {
  pocket.className = kind
  pocket.setAttribute('aria-label', title)
  display.replaceChildren()
  pocket.onclose = () => {
    pocket.onclose = null
    done?.()
  }
  pocket.showModal()
}
function element(tag, text) {
  const node = document.createElement(tag)
  node.textContent = text
  return node
}
function icon(pack, key) {
  const canvas = document.createElement('canvas')
  canvas.width = 112
  canvas.height = 128
  const ctx = canvas.getContext('2d')
  const f = pack.atlas[key]
  if (!f) {
    ctx.fillStyle = '#efc67a'
    ctx.font = '42px serif'
    ctx.fillText('◆', 34, 78)
    return canvas
  }
  const scale = Math.min(1, 112 / f.width, 128 / f.height)
  const w = Math.round(f.width * scale),
    h = Math.round(f.height * scale)
  ctx.imageSmoothingEnabled = false
  drawAtlas(
    ctx,
    pack.sprites,
    f.x,
    f.y,
    f.width,
    f.height,
    Math.floor((112 - w) / 2),
    Math.floor((128 - h) / 2),
    w,
    h,
  )
  return canvas
}
export function showBag({ pack, campaign, data }, locale) {
  open('bag', '背包')
  const entries = inventoryEntries(pack.data, campaign.world, locale)
  const title = element('h1', (data.player.name ? data.player.name + '的' : '') + '背包')
  display.append(title)
  if (!entries.length) {
    display.append(element('p', '背包里暂时没有物品。'))
    return
  }
  const list = element('div', ''),
    detail = element('article', '')
  detail.setAttribute('aria-live', 'polite')
  display.append(list, detail)
  for (const item of entries) {
    const button = element('button', '')
    button.append(icon(pack, item.sprite), element('span', item.name), element('b', '× ' + item.count))
    button.onclick = () => {
      for (const other of list.children) other.setAttribute('aria-pressed', String(other === button))
      detail.replaceChildren(
        icon(pack, item.sprite),
        element('small', item.category),
        element('h2', item.name),
        element('p', item.description),
      )
    }
    list.append(button)
  }
  list.firstElementChild.click()
  list.firstElementChild.focus()
}

// Screen modules receive a content node and the active page model. A module
// can return a cleanup function for timers, gestures or subscriptions.
const screens = {
  home(root, page) {
    pocket.classList.add('smart')
    const status = element('div', page.signal ? '▂▄▆　5G' : '无信号')
    status.className = 'network'
    status.append(element('span', '87%'))
    const screen = element('section', '')
    screen.className = 'handset'
    root.append(status, screen)

    function button(label, click) {
      const b = element('button', label)
      b.onclick = click
      return b
    }
    function openPage(title, back) {
      const returnButton = button('‹ 返回', back)
      screen.className = 'handset app-page'
      screen.replaceChildren(returnButton, element('h2', title))
      screen.scrollTop = 0
      returnButton.focus()
    }
    function read(app, item) {
      openPage(item.title, () => list(app))
      screen.append(element('small', item.summary), element('p', item.body))
      if (!item.call) return
      const result = element('p', '')
      result.setAttribute('aria-live', 'polite')
      screen.append(button('拨打电话', () => {
        result.textContent = page.signal ? item.call : '无信号，无法呼出。'
        if (page.signal && item.callSound) play(item.callSound)
      }), result)
    }
    function list(app) {
      openPage(app.title, home)
      if (app.network && !page.signal) {
        screen.append(element('p', '无法连接网络。请检查信号后重试。'))
        return
      }
      for (const item of app.entries) {
        const row = button(item.title, () => read(app, item))
        row.append(element('small', item.summary))
        screen.append(row)
      }
    }
    function home() {
      screen.className = 'handset'
      screen.replaceChildren(element('time', page.time), element('b', page.date),
        element('p', page.signal ? page.weather : '无法更新天气'))
      if (page.signal && page.notification) {
        const notice = element('p', page.notification)
        notice.className = 'notification'
        screen.append(notice)
      }
      const icons = element('div', '')
      icons.className = 'app-grid'
      for (const app of page.apps) {
        const icon = element('i', '')
        icon.className = 'app-' + app.icon
        icon.style.backgroundColor = app.color
        const b = button(app.title, () => list(app))
        b.prepend(icon)
        icons.append(b)
      }
      screen.append(icons)
      screen.scrollTop = 0
      icons.firstElementChild.focus({ preventScroll: true })
    }
    home()
  },
  off(root) {
    root.style.background = '#030305'
    root.setAttribute('aria-label', '屏幕熄灭')
    return () => {
      root.style.background = ''
      root.removeAttribute('aria-label')
    }
  },
  countdown(root, page) {
    const clock = element('time', '')
    clock.setAttribute('aria-label', '剩余时间')
    root.append(clock)
    const tick = () => {
      const value = countdownText(page.deadline, Date.now(), page.base)
      if (clock.textContent !== value) clock.textContent = value
    }
    tick()
    const timer = setInterval(tick, 125)
    return () => clearInterval(timer)
  },
}
export function showPhone(campaign, done) {
  const page = campaign.openPhone()
  if (!page) return
  const render = screens[page.type]
  if (!Object.hasOwn(screens, page.type)) throw Error('未知手机内容 ' + page.type)
  let cleanup
  const visibility = () => {
    if (document.hidden) campaign.closePhone()
    else Object.assign(page, campaign.openPhone())
  }
  document.addEventListener('visibilitychange', visibility)
  release = () => {
    document.removeEventListener('visibilitychange', visibility)
    if (!document.hidden) campaign.closePhone()
    cleanup?.()
  }
  open('phone', '手机', done)
  cleanup = render(display, page)
}

export function paintPortrait(node, pack, line) {
  const face = portraitFor(pack.data, line)
  const url = face && pack.urls[face.file]
  node.hidden = !url
  if (!url) return
  node.style.backgroundImage = 'url("' + url + '")'
  node.style.backgroundSize = face.columns * 100 + '% ' + face.rows * 100 + '%'
  node.style.backgroundPosition =
    (100 * face.col) / Math.max(1, face.columns - 1) +
    '% ' +
    (100 * face.row) / Math.max(1, face.rows - 1) +
    '%'
  node.dataset.face = line.face || 'calm'
}

export function showParty({ pack, campaign }, locale) {
  const t = (k) => translate(pack.data, locale, k)
  const party = pack.data.party
  open('party', '队员状态')
  display.append(element('h1', '队员状态'))
  for (const base of party.members) {
    const state = base.states?.find((s) => campaign.world.flags[s.flag])
    const member = state ? { ...base, ...state } : base
    const row = element('article', '')
    const face = element('span', '')
    paintPortrait(face, pack, { speaker: member.name, face: member.face })
    const stats = element('div', '')
    stats.append(element('h2', t(member.name)))
    party.labels.forEach((name, i) => {
      const value = campaign.world.party?.[member.name]?.[i] ?? member.values[i]
      const label = element('label', t(name))
      const meter = element('progress', '')
      meter.max = 100
      meter.value = value
      label.append(meter, element('b', value + ' / 100'))
      stats.append(label)
    })
    stats.append(element('small', t(member.note)))
    row.append(face, stats)
    display.append(row)
  }
}

export function showTasks({ pack, campaign, task }, locale) {
  open('journal', '任务记录')
  display.append(element('h1', '任务记录'))
  const list = element('div', '')
  list.tabIndex = 0
  if (!task.done) {
    const current = element('article', '')
    current.setAttribute('aria-current', 'step')
    current.append(element('small', '当前目标'), element('h3', task.title), element('p', task.detail))
    if (task.hint) current.append(element('small', task.hint))
    list.append(current)
  }
  const groups = taskJournal(pack.data, campaign.world, locale)
  if (!groups.length) list.append(element('p', '暂无已完成的任务。'))
  for (const group of groups) {
    list.append(element('h2', group.title))
    for (const step of group.steps) {
      const row = element('article', '')
      row.append(element('h3', '✓　' + step.title), element('p', step.detail))
      list.append(row)
    }
  }
  display.append(list)
  list.focus()
}

export function showLog({ pack, campaign }, locale) {
  open('log', '对话记录')
  const t = (k) => translate(pack.data, locale, k)
  const entries = campaign.world.log ?? []
  display.append(element('h1', '对话记录'))
  if (!entries.length) {
    display.append(element('p', '还没有听过主线对话。'))
    return
  }
  const transcript = element('div', '')
  transcript.tabIndex = 0
  let chapter
  for (const line of entries) {
    if (chapter !== line.chapter) {
      chapter = line.chapter
      transcript.append(element('h2', t(chapter)))
    }
    const item = element('article', '')
    const face = element('span', '')
    paintPortrait(face, pack, line)
    const body = element('div', '')
    body.append(element('strong', t(line.speaker)), element('p', t(line.text)))
    if (line.translation?.[locale]) body.append(element('small', line.translation[locale]))
    item.append(face, body)
    transcript.append(item)
  }
  display.append(transcript)
  transcript.scrollTop = transcript.scrollHeight
  transcript.focus()
}

// A mod supplies plain question, choice, input or status data. Only the mod grades answers.
export function showActivity(campaign, urls) {
  const cue = campaign.currentCue()
  let timer,
    finished = false
  let lastTick, played
  function updateClock() {
    if (lastTick == null) return
    const now = performance.now()
    campaign.elapse(now - lastTick)
    lastTick = now
  }
  function finish() {
    finished = true
    close()
  }
  const answer = (value) => {
    updateClock()
    if (campaign.currentCue() !== cue) return finish()
    campaign.respond(value)
    if (campaign.currentCue() === cue) render()
    else finish()
  }
  function shortcuts(e) {
    if (e.repeat && (e.code === 'Enter' || e.code === 'Space')) e.preventDefault()
    if (e.repeat || e.altKey || e.metaKey || e.ctrlKey || e.target.tagName === 'INPUT') return
    if (pocket.classList.contains('timing') && ['KeyF', 'Space', 'Enter'].includes(e.code)) {
      e.preventDefault()
      display.querySelector('button').click()
      return
    }
    if (pocket.classList.contains('feedback')) {
      if (['KeyF', 'Space', 'Enter'].includes(e.code)) {
        e.preventDefault()
        answer('continue')
      }
      return
    }
    if (pocket.classList.contains('order') && e.code === 'Backspace') {
      e.preventDefault()
      answer('undo')
      return
    }
    const index = '1234'.indexOf(e.key)
    if (index >= 0) display.querySelectorAll('.options button')[index]?.click()
  }
  function order(m) {
    function strip(title, values, length) {
      const row = element('div', '')
      row.className = 'order-row'
      row.append(element('b', title))
      const slots = []
      for (let i = 0; i < length; i++) {
        const slot = element('span', m.tokens[values[i]] ?? '·')
        slot.classList.toggle('written', values[i] != null)
        row.append(slot)
        slots.push(slot)
      }
      display.append(row)
      return slots
    }
    const controls = element('div', '')
    controls.className = 'order-edit'
    if (m.sample) {
      const slots = strip(m.sampleLabel ?? '示例', m.sample, m.sample.length)
      const replay = element('button', '重听')
      replay.onclick = () => {
        clearInterval(timer)
        let index = 0
        const beat = () => {
          slots.forEach((slot, i) => slot.classList.toggle('playing', i === index))
          if (index === m.sample.length) return clearInterval(timer)
          const sound = m.sounds?.[m.sample[index++]]
          if (sound) play(sound)
        }
        timer = setInterval(beat, 520)
        beat()
      }
      controls.append(replay)
      if (!played) replay.click()
      played = true
    }
    strip(m.answerLabel ?? '先后', m.picked, m.totalSlots)
    const undo = element('button', '撤回')
    undo.onclick = () => answer('undo')
    const clear = element('button', '重来')
    clear.onclick = () => answer('clear')
    undo.disabled = clear.disabled = !m.picked.length
    controls.append(undo, clear)
    display.append(controls)
    if (m.incorrect) {
      const error = element('strong', '顺序不对。可撤回修改，或直接开始下一次。')
      error.setAttribute('role', 'status')
      display.append(error)
    }
  }
  function render() {
    clearInterval(timer)
    const m = campaign.activity()
    pocket.className = 'activity ' + m.kind
    pocket.classList.toggle('required', !!m.required)
    pocket.setAttribute('aria-label', m.title)
    const top = element('header', m.title)
    display.replaceChildren(top)
    if (m.subtitle) display.append(element('small', m.subtitle))
    if ((m.kind === 'decision' || m.kind === 'order') && m.image) {
      const image = new Image()
      image.src = urls[m.image]
      image.alt = m.alt ?? ''
      display.append(image)
    }
    if (m.total) {
      const strip = element('div', '')
      strip.className = 'ticks'
      for (let i = 0; i < m.total; i++) strip.append(element('i', ''))
      for (let i = 0; i <= m.index; i++)
        strip.children[i].className = i === m.index ? 'current' : 'filled'
      display.append(strip)
    }
    if (m.body) display.append(element('h2', m.body))
    if (m.trace) display.append(tracingSheet(m.trace, urls))
    if (m.kind === 'order') order(m)
    if (m.kind === 'search') {
      const field = element('div', '')
      field.className = 'scene-search'
      const image = element('img', '')
      image.src = urls[m.image]
      image.alt = m.title
      image.draggable = false
      field.append(image)
      for (const [i, point] of m.spots.entries()) {
        const spot = element('button', '')
        spot.setAttribute('aria-label', '观察位置 ' + (i + 1))
        spot.style.left = point.x + '%'
        spot.style.top = point.y + '%'
        spot.disabled = m.found.includes(i)
        spot.onclick = () => answer(i)
        field.append(spot)
      }
      const help = element('button', '提示')
      help.onclick = () => field.classList.toggle('reveal')
      top.append(element('span', m.found.length + ' / ' + m.spots.length), help)
      display.append(field)
    }
    if (m.kind === 'timing') {
      if (m.remainingMs != null) {
        const clock = element('span', '')
        top.append(clock)
        lastTick ??= performance.now()
        const tick = () => {
          updateClock()
          if (campaign.currentCue() !== cue) return finish()
          const seconds = Math.ceil(campaign.activity().remainingMs / 1000)
          clock.textContent = '　' + seconds + ' 秒'
          clock.style.color = seconds <= 5 ? '#ff807c' : '#ffdc77'
        }
        timer = setInterval(tick, 80)
        tick()
      }
      const track = element('div', '')
      track.className = 'gauge'
      const zone = element('span', '')
      zone.style.width = m.width * 100 + '%'
      const needle = element('i', '')
      track.append(zone, needle)
      const strike = element('button', m.action)
      display.append(track, strike)
      const motion = needle.animate([{ left: '0%' }, { left: '100%' }], {
        duration: m.duration, iterations: Infinity, direction: 'alternate',
      })
      strike.onclick = () => answer(motion.effect.getComputedTiming().progress ?? 0)
      strike.focus({ preventScroll: true })
    }
    if (m.kind === 'feedback') {
      const mark = element('strong', m.correct ? '✓  回答正确' : '✗  回答错误')
      mark.className = m.correct ? 'right' : 'wrong'
      const next = element('button', m.next + '　↵')
      next.onclick = () => answer('continue')
      display.append(
        mark,
        element('p', '你的答案　' + m.selected),
        element('p', '正确答案　' + m.solution),
        next,
      )
      next.focus({ preventScroll: true })
    }
    if (m.options) {
      const choices = element('div', '')
      choices.className = 'options'
      for (const [i, text] of m.options.entries()) {
        const button = element('button', '')
        button.append(element('kbd', String(i + 1)), element('span', text))
        button.disabled = !!m.unique && !m.incorrect && m.picked.includes(i)
        button.onclick = () => {
          if (m.sounds?.[i]) play(m.sounds[i])
          answer(i)
        }
        choices.append(button)
      }
      display.append(choices)
      choices.querySelector('button:enabled')?.focus({ preventScroll: true })
    }
    if (m.hint) display.append(element('small', m.hint))
    if (m.reference) {
      const note = element('details', '')
      note.open = !!m.reference.open
      note.append(element('summary', m.reference.title), element('p', m.reference.text))
      display.append(note)
    }
    if (m.kind === 'entry') {
      const form = element('form', '')
      const group = element('div', '')
      group.className = 'digits'
      const button = element('button', m.action ?? '落笔')
      const fields = Array.from({ length: m.digits }, () => document.createElement('input'))
      const code = () => fields.map((f) => f.value).join('')
      const draw = m.dial?.time && fields.length === 4
        ? clockDraft(display, m.dial, (i, value) => {
            const digits = String(value).padStart(2, '0')
            fields[i].value = digits[0]
            fields[i + 1].value = digits[1]
            update()
          })
        : null
      const update = () => {
        button.disabled = code().length !== fields.length
        draw?.(fields.map((f) => f.value))
      }
      const focus = (i) => {
        fields[i].focus()
        fields[i].select()
      }
      const normalize = (value) => value.normalize('NFKC').replace(/\D/g, '')
      fields.forEach((input, i) => {
        if (i === m.separator) group.append(element('span', '∶'))
        input.setAttribute('aria-label', '第 ' + (i + 1) + ' 位数字')
        input.inputMode = 'numeric'
        input.autocomplete = 'off'
        input.maxLength = 1
        input.pattern = '[0-9]'
        input.required = true
        input.onfocus = input.onclick = () => input.select()
        input.oninput = () => {
          input.value = normalize(input.value).slice(0, 1)
          update()
          if (input.value && fields[i + 1]) focus(i + 1)
        }
        input.onpaste = (event) => {
          event.preventDefault()
          const digits = normalize(event.clipboardData.getData('text')).slice(0, fields.length - i)
          for (let j = 0; j < digits.length; j++) fields[i + j].value = digits[j]
          update()
          focus(Math.min(fields.length - 1, i + digits.length))
        }
        input.onkeydown = (event) => {
          const back = event.key === 'Backspace' && !input.value
          const next = i + (event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' || back ? -1 : 0)
          if (next === i || !fields[next]) return
          event.preventDefault()
          if (back) fields[next].value = ''
          update()
          focus(next)
        }
        group.append(input)
      })
      update()
      form.onsubmit = (event) => {
        event.preventDefault()
        if (!button.disabled) answer(code())
      }
      form.append(group, button)
      display.append(form)
      focus(0)
    }
    if (m.lines) {
      const rows = m.lines.map(() => element('p', ''))
      function tick() {
        signLines(m.lines).forEach((text, i) => {
          if (rows[i].textContent !== text) rows[i].textContent = text
        })
      }
      tick()
      timer = setInterval(tick, 150)
      const button = element('button', '返回考场')
      button.onclick = close
      display.append(...rows, button)
      button.focus()
    }
    pocket.scrollTop = 0
  }
  open('activity', '互动')
  pocket.addEventListener('keydown', shortcuts)
  release = () => {
    clearInterval(timer)
    pocket.removeEventListener('keydown', shortcuts)
    if (!finished) campaign.respond(null)
  }
  render()
}
