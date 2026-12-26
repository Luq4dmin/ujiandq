#!/usr/bin/env node
/**
 * Build-drift check: rebuilds the GitHub Pages bundle from app/ and fails if
 * the committed index.html / assets/ differ from the fresh build.
 *
 * The Pages site is served from the repo root (see app/vite.config.js), so the
 * bundle MUST match app/src — if you edit Vue/JS/CSS and forget to rebuild,
 * the site silently keeps serving the old code. This check makes CI (and you,
 * locally) catch that.
 *
 * Usage:
 *   node scripts/check-build-drift.mjs
 * (uses bun for the build if available, otherwise npm)
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const appDir = path.join(root, 'app');

function run(cmd, args, opts = {}) {
  const res = spawnSync(cmd, args, { cwd: root, stdio: 'inherit', ...opts });
  if (res.error) {
    console.error(`Failed to run "${cmd}": ${res.error.message}`);
    process.exit(2);
  }
  return res.status == null ? 1 : res.status;
}

/**
 * Find a runnable binary. On Windows some environments have a truncated
 * PATHEXT (e.g. only .EXE;.COM), so .cmd/.bat shims like npm.cmd/bun.cmd
 * cannot be spawned — prefer the real .exe when present.
 */
function findBin(name) {
  if (process.platform !== 'win32') {
    const res = spawnSync(name, ['--version'], { stdio: 'ignore' });
    return res.status === 0 ? name : null;
  }
  const exe = name + '.exe';
  const pathEntries = (process.env.PATH || '').split(path.delimiter);
  for (const dir of pathEntries) {
    try {
      if (fs.existsSync(path.join(dir, exe))) return path.join(dir, exe);
    } catch { /* ignore unreadable dirs */ }
  }
  return null;
}

function git(args) {
  return spawnSync('git', args, { cwd: root, encoding: 'utf8' });
}

// 1. Fresh build. vite.config.js emits to the repo root and wipes assets/.
// Prefer bun (matches how the bundle is normally built); otherwise run vite
// directly with the current Node — same lockfile, same output.
const bunBin = findBin('bun');
const viteBin = path.join(appDir, 'node_modules', 'vite', 'bin', 'vite.js');
let buildCmd, buildArgs, buildLabel;
if (bunBin) {
  buildCmd = bunBin;
  buildArgs = ['run', 'build'];
  buildLabel = 'bun run build';
} else if (fs.existsSync(viteBin)) {
  buildCmd = process.execPath;
  buildArgs = [viteBin, 'build'];
  buildLabel = 'node vite build (bun not found)';
} else {
  console.error('Neither bun nor app/node_modules found — run `bun install` (or `npm install`) in app/ first.');
  process.exit(2);
}
console.log(`> building (in app/) using ${buildLabel}...`);
const buildStatus = run(buildCmd, buildArgs, { cwd: appDir });
if (buildStatus !== 0) {
  console.error('\nBuild failed — fix the build before checking drift.');
  process.exit(1);
}

// 2. Compare against what is committed.
const status = git(['status', '--porcelain', '--', 'index.html', 'assets']);
if (status.status !== 0) {
  console.error('git status failed: ' + status.stderr);
  process.exit(2);
}
const dirty = status.stdout.trim();

if (!dirty) {
  console.log('\n✔ No build drift — committed index.html/assets match a fresh build.');
  process.exit(0);
}

console.error('\n✖ BUILD DRIFT DETECTED: the committed Pages bundle does not match a fresh build of app/.');
console.error('Files that differ:');
dirty.split('\n').forEach((line) => console.error('  ' + line));
const stat = git(['diff', '--stat', '--', 'index.html', 'assets']);
if (stat.stdout.trim()) {
  console.error('\nDiff summary:');
  console.error(stat.stdout.trim());
}
console.error(
  '\nHow to fix:\n' +
  '  cd app && bun run build && cd ..\n' +
  '  git add index.html assets\n' +
  '  git commit -m "Rebuild Pages bundle" && git push'
);

// Leave a clean tree even on failure so the next command is not confusing.
run('git', ['restore', '--source=HEAD', '--staged', '--worktree', '--', 'index.html', 'assets']);
run('git', ['clean', '-fdq', '--', 'assets']);
process.exit(1);
