import { defineConfig } from '@playwright/test'

const port = Number(process.env.ROBOT_TEST_PORT || 5189)
const baseURL = 'http://127.0.0.1:' + port

export default defineConfig({
  testDir: './tests',
  timeout: 150_000,
  workers: 1,
  reporter: 'list',
  use: {
    browserName: 'chromium',
    baseURL,
    viewport: { width: 1440, height: 900 },
    screenshot: 'only-on-failure',
    launchOptions: {
      args: ['--enable-unsafe-swiftshader'],
      ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
        ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH } : {})
    }
  },
  webServer: {
    command: `node node_modules/vite/bin/vite.js --host 127.0.0.1 --port ${port} --strictPort --bypass-lock`,
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 45_000
  }
})
