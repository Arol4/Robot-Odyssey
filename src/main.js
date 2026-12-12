import { createWorld } from './world.js'
import { createUI } from './ui.js'

const canvas = document.querySelector('#world-canvas')
const screens = { menu: 'menu', playing: 'playing', paused: 'paused', won: 'victory', lost: 'defeat' }
let world
let lastScreen

// Also used by the browser tests to observe the actual simulation after keyboard input.
export function getGameState() {
  return world?.getState()
}

const ui = createUI({
  onStart: () => world?.start(),
  onRestart: () => world?.start(),
  onPause: () => world?.pause(),
  onResume: () => world?.resume(),
  onMenu: () => world?.menu(),
  onPulse: () => world?.pulse(),
  onTouchInput: (action, pressed) => world?.setInput(action, pressed),
  onMute: muted => {
    world?.setSound(!muted)
  }
})

function reflectState(state) {
  const screen = screens[state.phase]
  if (screen && screen !== lastScreen) {
    ui.setScreen(screen)
    lastScreen = screen
  }
  ui.update({
    ...state,
    target: state.totalCrystals,
    distance: state.objectiveDistance,
    enemies: state.kills
  })
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden && world?.getState().phase === 'playing') world.pause()
})

async function boot() {
  try {
    world = await createWorld(canvas, {
      onProgress: fraction => ui.setLoading(100 * fraction),
      onChange: reflectState,
      onEvent: event => ui.notify?.(event)
    })
    world.setSound(!ui.muted)
    reflectState(world.getState())
    ui.setReady()
  } catch (error) {
    console.error('Initialisation de Robot Odyssey', error)
    ui.setError('Impossible de charger le secteur. Vérifie que WebGL 2 est activé, puis recharge la page.')
  }
}

boot()
