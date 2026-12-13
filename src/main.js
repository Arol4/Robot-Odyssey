import { createWorld } from './world.js'
import { createUI } from './ui.js'
import { loadProgress, saveProgress, completeSector } from './progression.js'

const canvas = document.querySelector('#world-canvas')
const screens = { menu: 'menu', playing: 'playing', paused: 'paused', won: 'victory', lost: 'defeat' }
let world
let lastScreen
let progress = loadProgress()
let lastCompletedPhase

// Also used by the browser tests to observe the actual simulation after keyboard input.
export function getGameState() {
  return world?.getState()
}

const ui = createUI({
  onStart: () => { lastCompletedPhase = undefined; world?.start(ui.selectedSector) },
  onRestart: () => { lastCompletedPhase = undefined; world?.start(ui.selectedSector) },
  onPause: () => world?.pause(),
  onResume: () => world?.resume(),
  onMenu: () => world?.menu(),
  onPulse: () => world?.pulse(),
  onTouchInput: (action, pressed) => world?.setInput(action, pressed),
  onMute: muted => {
    progress.muted = muted
    saveProgress(progress)
    world?.setSound(!muted)
  },
  onSector: sector => world?.selectSector(sector),
  onDifficulty: difficulty => {
    progress.difficulty = difficulty
    saveProgress(progress)
    world?.setDifficulty(difficulty)
  },
  onSettings: settings => {
    progress.settings = { ...progress.settings, ...settings }
    saveProgress(progress)
    world?.setSettings(settings)
  },
})

function reflectState(state) {
  if (state.phase === 'won' && state.sector && state.phase !== lastCompletedPhase) {
    lastCompletedPhase = 'won'
    const stars = completeSector(progress, state.sector, state)
    ui.setProgress(progress, stars)
  }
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
    world.setDifficulty(progress.difficulty)
    world.setSettings(progress.settings)
    world.setSound(!ui.muted)
    ui.setProgress(progress)
    reflectState(world.getState())
    ui.setReady()
  } catch (error) {
    console.error('Initialisation de Robot Odyssey', error)
    ui.setError('Impossible de charger le secteur. Vérifie que WebGL 2 est activé, puis recharge la page.')
  }
}

boot()
