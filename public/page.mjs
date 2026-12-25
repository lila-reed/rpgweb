const $ = (id) => document.getElementById(id)
const mobile = () => navigator.userAgentData?.mobile || matchMedia('(pointer: coarse)').matches
const fullscreen = () => document.fullscreenElement || document.webkitFullscreenElement

function setupFullscreen(notify) {
  const root = document.documentElement
  const enter = root.requestFullscreen ?? root.webkitRequestFullscreen
  const exit = document.exitFullscreen ?? document.webkitExitFullscreen
  const home = $('home-fullscreen')
  const game = $('fullscreen')
  let locked = false

  function sync() {
    const active = !!fullscreen()
    if (!active && locked) {
      locked = false
      screen.orientation.unlock()
    }
    const label = active ? '退出全屏' : mobile() ? '横屏全屏' : '全屏'
    home.querySelector('span').textContent = label
    game.title = label
    game.setAttribute('aria-label', label)
    for (const button of [home, game]) button.setAttribute('aria-pressed', active)
  }

  home.onclick = game.onclick = async () => {
    try {
      if (fullscreen()) return await exit.call(document)
      if (!enter || !exit) {
        notify(mobile() ? '请横放手机。可从浏览器菜单添加到主屏幕，再从主屏幕打开。' : '请使用浏览器的全屏功能。', 4500)
        return
      }
      await enter.call(root)
    } catch {
      notify('请使用浏览器菜单切换全屏。')
      return
    }
    if (!mobile() || !fullscreen()) return
    try {
      await screen.orientation.lock('landscape')
      locked = true
      sync()
    } catch {
      if (fullscreen() && innerHeight > innerWidth) notify('请开启自动旋转并横放手机。', 3500)
    }
  }
  document.addEventListener('fullscreenchange', sync)
  document.addEventListener('webkitfullscreenchange', sync)
  sync()
}

function setupShare() {
  const panel = $('share-panel')
  const link = $('share-url')
  const status = $('share-status')
  $('share').onclick = async () => {
    const data = { title: document.title, url: location.origin + location.pathname }
    if (mobile() && navigator.share) {
      try {
        await navigator.share(data)
        return
      } catch (error) {
        if (error.name === 'AbortError') return
      }
    }
    link.value = data.url
    status.textContent = mobile() ? '复制链接，或在浏览器菜单中选择分享。' : ''
    panel.showModal()
    link.select()
  }
  $('close-share').onclick = () => panel.close()
  link.onclick = () => link.select()
  $('copy-link').onclick = async () => {
    try {
      if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(link.value)
      else {
        // The HTTP site has no asynchronous clipboard API.
        link.select()
        if (!document.execCommand('copy')) throw Error('copy')
      }
      status.textContent = '游戏链接已复制。'
    } catch {
      link.focus()
      link.select()
      status.textContent = '请手动复制上方的游戏链接。'
    }
  }
}

export function setupPageControls(notify) {
  setupFullscreen(notify)
  setupShare()
}
