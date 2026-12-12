import { test, expect } from '@playwright/test'

const state = page => page.evaluate(async () => (await import('/src/main.js')).getGameState())

test('charge les GLB, joue une mission et réinitialise la partie', async ({ page }, info) => {
  const errors = []
  const modelLoads = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', msg => {
    if (msg.type() === 'error') errors.push(msg.text())
  })
  page.on('response', response => {
    if (!new URL(response.url()).pathname.endsWith('.glb')) return
    modelLoads.push((async () => {
      expect(response.status()).toBe(200)
      const bytes = await response.body()
      expect(bytes.toString('ascii', 0, 4)).toBe('glTF')
      const length = bytes.readUInt32LE(12)
      const model = JSON.parse(bytes.toString('utf8', 20, 20 + length))
      expect(model.meshes.length).toBeGreaterThan(0)
      return new URL(response.url()).pathname.split('/').pop()
    })())
  })
  await page.goto('/')
  await expect(page).toHaveTitle(/Robot Odyssey/i)
  const play = page.locator('#play')
  await expect(play).toBeEnabled({ timeout: 60_000 })
  await expect.poll(async () => (await state(page))?.phase).toBe('menu')
  const models = await Promise.all(modelLoads)
  expect(models).toEqual(expect.arrayContaining([
    'hero.glb', 'drone.glb', 'crystal.glb', 'portal.glb', 'terrain.glb',
    'platform.glb', 'obstacle.glb', 'building.glb', 'tree.glb', 'rock.glb'
  ]))
  expect(await page.locator('canvas#world-canvas').evaluate(canvas => {
    const gl = canvas.getContext('webgl2')
    return !!gl && !gl.isContextLost() && gl.drawingBufferWidth > 0
  })).toBe(true)
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: info.outputPath('menu.png') })
  await play.click()
  await expect.poll(async () => (await state(page)).phase).toBe('playing')
  const start = await state(page)
  expect(start.health).toBe(100)
  expect(start.crystals).toBe(0)
  await page.keyboard.down('ArrowUp')
  try {
    await expect.poll(async () => (await state(page)).crystals, { timeout: 35_000 }).toBeGreaterThan(0)
  } finally {
    await page.keyboard.up('ArrowUp')
  }
  const collected = await state(page)
  expect(Math.hypot(collected.position.x - start.position.x, collected.position.z - start.position.z)).toBeGreaterThan(1)
  expect(collected.score).toBeGreaterThan(start.score)
  await page.screenshot({ path: info.outputPath('mission.png') })

  await page.keyboard.press('Escape')
  await expect.poll(async () => (await state(page)).phase).toBe('paused')
  const paused = await state(page)
  await page.keyboard.down('w')
  await page.waitForTimeout(250)
  await page.keyboard.up('w')
  expect((await state(page)).position).toEqual(paused.position)
  await page.getByRole('button', { name: /reprendre/i }).click()
  await expect.poll(async () => (await state(page)).phase).toBe('playing')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: /recommencer/i }).click()
  await expect.poll(async () => (await state(page)).phase).toBe('playing')
  const restarted = await state(page)
  expect(restarted.crystals).toBe(0)
  expect(restarted.score).toBe(0)
  expect(restarted.health).toBe(100)
  expect(restarted.position.x).toBeCloseTo(start.position.x, 1)
  expect(restarted.position.z).toBeCloseTo(start.position.z, 1)
  expect(errors).toEqual([])
})
