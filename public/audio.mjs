// The browser adapter only plays exported assets. Audio is optional for every mod.
const mute = document.getElementById('mute')
const music = document.getElementById('music')
const effects = document.getElementById('effects')
const cache = new Map()
let context, master, musicBus, effectsBus, current, track, loop

try {
  const saved = JSON.parse(localStorage.getItem('rpg.audio'))
  if (saved) {
    music.value = saved.music
    effects.value = saved.effects
    mute.setAttribute('aria-pressed', String(saved.muted))
  }
} catch {
  /* Private browsing may disable storage. */
}

function levels() {
  const muted = mute.getAttribute('aria-pressed') === 'true'
  mute.title = muted ? '恢复声音' : '静音'
  if (context) {
    const t = context.currentTime
    master.gain.setTargetAtTime(muted ? 0 : 1, t, 0.012)
    musicBus.gain.setTargetAtTime(music.valueAsNumber / 100, t, 0.02)
    effectsBus.gain.setTargetAtTime(effects.valueAsNumber / 100, t, 0.02)
  }
  try {
    localStorage.setItem(
      'rpg.audio',
      JSON.stringify({ muted, music: music.value, effects: effects.value }),
    )
  } catch {
    /* Volume changes still apply to this session. */
  }
}
mute.onclick = () => {
  mute.setAttribute('aria-pressed', String(mute.getAttribute('aria-pressed') !== 'true'))
  levels()
}
music.oninput = effects.oninput = levels
effects.onchange = () => play('click')
levels()

function decode(file) {
  const url = current.urls?.[file] ?? '/mods/' + current.id + '/assets/' + file
  if (!cache.has(url)) {
    cache.set(
      url,
      fetch(url)
        .then((res) => {
          if (!res.ok) throw Error(res.statusText)
          return res.arrayBuffer()
        })
        .then((bytes) => context.decodeAudioData(bytes))
        .catch((err) => {
          console.warn('Audio unavailable:', url, err)
          cache.delete(url)
          return null
        }),
    )
  }
  return cache.get(url)
}

async function switchTrack() {
  if (!context) return
  const island = current
  if (track) {
    track.gain.gain.setTargetAtTime(0, context.currentTime, 0.09)
    track.source.stop(context.currentTime + 0.48)
    track = null
  }
  if (!island?.audio) return
  for (const key of island.audio.effects ?? []) decode(key + '.wav')
  if (!island.audio.music) return
  const buffer = await decode(island.resources?.[island.audio.music]?.file || island.audio.music)
  if (!buffer || current !== island || track) return
  const source = context.createBufferSource()
  source.buffer = buffer
  source.loop = true
  const gain = context.createGain()
  gain.gain.setValueAtTime(0, context.currentTime)
  gain.gain.linearRampToValueAtTime(1, context.currentTime + 0.56)
  source.connect(gain).connect(musicBus)
  source.start()
  track = { source, gain }
}

export function selectAudio(data) {
  setLoopEffect()
  current = data
  switchTrack()
}

// Hold one effects-bus source across dialogue beats. A scene change also
// invalidates pending decodes, including a reload of the same map.
export function setLoopEffect(key) {
  if (loop?.key === key) return
  loop?.source?.stop()
  loop = undefined
  if (key && context && !document.hidden) {
    loop = { key }
    play(key, loop)
  }
}

export async function play(key, repeat) {
  const custom = current?.resources?.[key]
  if (
    !context ||
    !current ||
    (custom?.kind !== 'sound' && !current.audio?.effects?.includes(key)) ||
    document.hidden
  )
    return
  const island = current
  const buffer = await decode(custom?.file || key + '.wav')
  if (!buffer || current !== island || (repeat ? repeat !== loop : document.hidden)) return
  const source = context.createBufferSource()
  if (repeat) {
    repeat.source = source
    source.loop = true
  }
  source.buffer = buffer
  source.connect(effectsBus)
  source.start()
}

function unlock() {
  if (!window.AudioContext) return
  if (!context) {
    context = new AudioContext()
    master = context.createGain()
    master.gain.value = 0
    master.connect(context.destination)
    musicBus = context.createGain()
    effectsBus = context.createGain()
    musicBus.connect(master)
    effectsBus.connect(master)
    levels()
    switchTrack()
  }
  if (context.state === 'suspended') context.resume()
}

window.addEventListener('pointerdown', unlock)
window.addEventListener('keydown', unlock)
document.addEventListener('visibilitychange', () => {
  if (!context) return
  if (document.hidden) context.suspend()
  else context.resume()
})
document.addEventListener(
  'click',
  (e) => {
    if (e.target.closest('button:not(#mute):not(#interact):not(#story)')) play('click')
  },
  true,
)
