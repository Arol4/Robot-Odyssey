import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const windows = process.platform === 'win32';
const executable = windows ? 'blender.exe' : 'blender';
const candidates = [process.env.BLENDER_PATH];
for (const directory of (process.env.PATH || '').split(delimiter)) {
  if (directory) candidates.push(join(directory, executable));
}
for (const prefix of [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'Programs')]) {
  if (!prefix) continue;
  const foundation = join(prefix, 'Blender Foundation');
  if (existsSync(foundation)) {
    const versions = readdirSync(foundation).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
    candidates.push(...versions.map(name => join(foundation, name, executable)));
  }
  candidates.push(join(prefix, 'Steam', 'steamapps', 'common', 'Blender', executable));
}
candidates.push('/Applications/Blender.app/Contents/MacOS/Blender', '/snap/bin/blender');
const blender = candidates.find(file => file && existsSync(file));
if (!blender) {
  console.error('Blender introuvable. BLENDER_PATH accepte le chemin complet de son exécutable.');
  process.exit(1);
}
console.log(`Blender : ${blender}`);
// Batch generation needs no user-installed extensions or user profile writes.
const extensions = join(tmpdir(), 'robot-odyssey-blender', 'extensions');
mkdirSync(extensions, { recursive: true });
const run = spawnSync(blender, [
  '--background', '--factory-startup', '--python-exit-code', '1', '--python',
  join(root, 'scripts', 'generate_assets.py'), '--', ...process.argv.slice(2),
], { cwd: root, stdio: 'inherit', env: { ...process.env, BLENDER_USER_EXTENSIONS: extensions } });
if (run.error) console.error(run.error.message);
process.exit(run.status ?? 1);
