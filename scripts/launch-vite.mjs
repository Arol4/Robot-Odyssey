import { spawn } from 'node:child_process'
import { closeSync, openSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const project = fileURLToPath(new URL('../', import.meta.url))
const port = process.argv[2]
const stdout = openSync(resolve(project, '.runtime/vite.stdout.log'), 'w')
const stderr = openSync(resolve(project, '.runtime/vite.stderr.log'), 'w')

// Give Vite its own process group and real log files so the launching shell can exit.
try {
  const server = spawn(process.execPath, [
    resolve(project, 'node_modules/vite/bin/vite.js'),
    '--host', '127.0.0.1', '--port', port, '--strictPort'
  ], { cwd: project, detached: true, windowsHide: true, stdio: ['ignore', stdout, stderr] })
  server.once('error', error => {
    console.error(error.message)
    process.exitCode = 1
  })
  server.once('spawn', () => {
    console.log(server.pid)
    server.unref()
  })
} finally {
  closeSync(stdout)
  closeSync(stderr)
}
