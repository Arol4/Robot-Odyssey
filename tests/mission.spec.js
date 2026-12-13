import { expect, test } from '@playwright/test'

test.use({ viewport: { width: 800, height: 500 }, deviceScaleFactor: .6 })
// A complete mission can take several minutes on Windows with software WebGL.
test.describe.configure({ timeout: 420_000 })

async function launchMission(page) {
  await page.clock.install({ time: new Date('2025-01-01T08:00:00Z') })
  await page.goto('/')
  await expect(page.locator('#play')).toBeEnabled({ timeout: 60_000 })
  await page.getByRole('button', { name: /réglages/i }).click()
  await page.locator('#quality-setting').selectOption('performance')
  await page.getByRole('button', { name: /appliquer/i }).click()
  await page.locator('#play').click()
  // This handle only observes the simulation. Movement and combat go through Chromium's keyboard.
  const read = await page.evaluateHandle(async () => {
    const entry = document.querySelector('script[type="module"][src*="/src/main.js"]').src
    return (await import(entry)).getGameState
  })
  await expect.poll(() => read.evaluate(getState => getState()?.phase)).toBe('playing')
  // Give each input the same simulation time even when Chromium uses a software GPU.
  await page.clock.pauseAt(new Date('2025-01-01T09:00:00Z'))
  return read
}

async function travel(page, read, axis, target, { jump = false } = {}) {
  const current = await read.evaluate((getState, axis) => getState().position[axis], axis)
  const direction = Math.sign(target - current)
  if (Math.abs(target - current) < .35) return
  const key = axis === 'x'
    ? (direction > 0 ? 'ArrowRight' : 'ArrowLeft')
    : (direction > 0 ? 'ArrowDown' : 'ArrowUp')
  await page.keyboard.down(key)
  try {
    if (jump) await page.keyboard.press('Space')
    for (let frame = 0; frame < 60; frame++) {
      await page.clock.fastForward(150)
      const state = await read.evaluate(getState => getState())
      if (state.phase !== 'playing' || (state.position[axis] - target) * direction >= -.35) return
    }
    const { position } = await read.evaluate(getState => getState())
    throw new Error(`Le robot est bloqué à ${JSON.stringify(position)} en direction de ${axis} = ${target}`)
  } finally {
    await page.keyboard.up(key)
  }
}

test('collecte les six cristaux, combat les sentinelles et atteint le portail', async ({ page }, info) => {
  const read = await launchMission(page)
  const collected = count => expect.poll(() => read.evaluate(getState => getState().crystals)).toBe(count)
  const move = (axis, target, options) => travel(page, read, axis, target, options)
  const pulse = () => page.keyboard.press('e')

  await test.step('Parcourir les deux premiers sites', async () => {
    await move('z', 7)
    await collected(1)
    await move('x', -4.8)
    await move('z', -1.5)
    await collected(2)
    await pulse()
  })
  await test.step('Atteindre le troisième site puis sauter sur la plateforme', async () => {
    await move('x', 3.8)
    await move('z', -9.5)
    await collected(3)
    await move('x', 8)
    await move('z', -15.8)
    await pulse()
    await move('z', -18.5, { jump: true })
    await collected(4)
    expect(await read.evaluate(getState => getState().position.y)).toBeGreaterThan(.4)
  })
  await test.step('Traverser le canyon et activer le portail', async () => {
    await move('z', -28.5)
    await move('x', -4.8)
    await collected(5)
    await pulse()
    await move('x', 1.8)
    await move('z', -38)
    await collected(6)
    await pulse()
    await move('x', 0)
    await move('z', -48)
  })
  await expect(page.locator('#state-title')).toHaveText('Victoire')
  const result = await read.evaluate(getState => getState())
  expect(result.phase).toBe('won')
  expect(result.health).toBeGreaterThan(0)
  expect(result.kills).toBeGreaterThan(0)
  expect(result.score).toBe(6 * 100 + result.kills * 75 + 400)
  await page.clock.resume()
  await page.screenshot({ path: info.outputPath('victoire.png') })
  await page.getByRole('button', { name: 'Menu principal' }).press('Enter')
  await expect(page.locator('.mission-choice[data-sector="2"]')).toBeEnabled()
})

test('subit les attaques de la première sentinelle et perd la mission', async ({ page }, info) => {
  const read = await launchMission(page)
  await travel(page, read, 'z', -2)
  await travel(page, read, 'x', -6)
  await travel(page, read, 'z', -5.8)
  for (let frame = 0; frame < 110; frame++) {
    if (await read.evaluate(getState => getState().phase === 'lost')) break
    await page.clock.fastForward(180)
  }
  await page.clock.resume()
  await expect(page.locator('#state-title')).toHaveText('Défaite')
  const result = await read.evaluate(getState => getState())
  expect(result.phase).toBe('lost')
  expect(result.health).toBe(0)
  expect(result.kills).toBe(0)
  await page.screenshot({ path: info.outputPath('defaite.png') })
})
