import { spawnSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

export const root = fileURLToPath(new URL('../', import.meta.url));
export const json = file => JSON.parse(readFileSync(file, 'utf8'));
export const save = (file, data) => writeFileSync(file, JSON.stringify(data, null, 2) + '\n', { flag: 'wx' });
export const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const bins = { box: 'knolo-box', mcp: 'knolo-mcp', cli: 'knolo' };
const modules = join(root, 'node_modules');
const guard = new URL('./offline.mjs', import.meta.url).href;

export function versions() {
  for (const [name, expected] of Object.entries(json(join(root, 'package.json')).dependencies)) {
    assert.equal(json(join(modules, name, 'package.json')).version, expected, name);
  }
}

// Knolo gets read access to dependencies, the guard and a clean scratch directory.
export function workspace() {
  const dir = mkdtempSync(join(tmpdir(), 'tab-'));
  const env = { HOME: dir, USERPROFILE: dir, GROK_HOME: join(dir, 'grok'),
    KNOLO_HOME: join(dir, '.knolo'), TMP: dir, TEMP: dir, TMPDIR: dir };
  if (process.env.SystemRoot) env.SystemRoot = process.env.SystemRoot;
  const options = { cwd: dir, env, windowsHide: true };
  const args = (name, argv) => [
    '--permission', '--allow-fs-read=' + modules, '--allow-fs-read=' + dir,
    '--allow-fs-read=' + join(root, 'src', 'offline.mjs'), '--allow-fs-write=' + dir,
    '--import', guard, join(modules, '@knolo', name, 'bin', bins[name] + '.mjs'), ...argv
  ];
  function run(name, ...argv) {
    const p = spawnSync(process.execPath, args(name, argv), { ...options, encoding: 'utf8', timeout: 60000 });
    if (p.error) throw p.error;
    if (p.status !== 0) throw Error([name, ...argv, p.stderr, p.stdout].join(' '));
    return p.stdout || p.stderr;
  }
  return { dir, run,
    mcp: config => spawn(process.execPath, args('mcp', ['--config', config]), options),
    cleanup: () => rmSync(dir, { recursive: true, force: true, maxRetries: 3 }) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href && process.argv[2] === '--compat') {
  versions();
  const w = workspace();
  try {
    for (const name of ['box', 'mcp', 'cli']) console.log(w.run(name, '--help').slice(0, 900));
    console.log(w.run('cli', 'receipt', '--help'));
  } finally { w.cleanup(); }
}
