#!/usr/bin/env node
// where: print the folders build-it writes and reads, resolved by the vendored do-it-paths module
// (one-home CONTRACT sections 2-5). Run it at Step 2 instead of hard-coding a path.
//   node where.mjs                 state, reports and lock, one per line
//   node where.mjs state|reports   only that folder (for scripts: S=$(node where.mjs state))
//   node where.mjs reports --create  create the reports folder if missing; when it was just created and git does not
//                                    ignore it, print the one .gitignore line to add (stderr; .gitignore is never edited)
//   node where.mjs lock            the held RUNLOCK path, or nothing (exit 1) when no run holds one
//   node where.mjs --json          everything as JSON
//   --project DIR                  an explicit repo the user named (wins over everything). Default anchor: DO_IT_PROJECT_DIR
//                                  (A5: ignored when cwd is in a different repo), then cwd. To anchor on the session's
//                                  project directory run: DO_IT_PROJECT_DIR=<session dir> node where.mjs ...
// A project that still has the old folders (.taskstate/, .build-it-reports/) keeps using them until
// `do-it migrate`; the legacy notice goes to stderr so stdout stays a plain path.
// Authored by DevOtts (https://github.com/DevOtts).
import cp from 'node:child_process';
import fs, { realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { stageDirActive, stageNotice, heldLock, ensureDir } from '../lib/do-it-paths.mjs';

// True when dir is inside a git checkout (a .git folder or file at dir or above).
function inGitCheckout(dir) {
  let d = path.resolve(dir);
  for (;;) {
    if (fs.existsSync(path.join(d, '.git'))) return true;
    const up = path.dirname(d);
    if (up === d) return false;
    d = up;
  }
}

// --project is for a folder the user named explicitly and always wins. The host's project dir is never passed as
// `project` (that would bypass A5): it is handed to the resolver as DO_IT_PROJECT_DIR, and only when it is a git
// checkout, exactly as the hooks do, so where.mjs and the hooks name the same folder.
export function anchor(argv = process.argv.slice(2), env = process.env) {
  const i = argv.indexOf('--project');
  if (i > -1 && argv[i + 1]) return { project: argv[i + 1] };
  if (!env.DO_IT_PROJECT_DIR && env.CLAUDE_PROJECT_DIR && inGitCheckout(env.CLAUDE_PROJECT_DIR)) {
    return { env: { ...env, DO_IT_PROJECT_DIR: env.CLAUDE_PROJECT_DIR } };
  }
  return {};
}

export function where(opts = {}) {
  const state = stageDirActive('build', { ...opts, kind: 'state' });     // evidence.md, progress-*, dod.md, RUNLOCK, hooks.log
  const reports = stageDirActive('build', { ...opts, kind: 'reports' }); // REPORT-<run-slug>.md, lessons.md, CREDENTIALS-<run-slug>.md
  const lock = heldLock('build', 'RUNLOCK', { ...opts, kind: 'state' });  // held in the new OR the old folder
  return { state, reports, lock };
}

// The .gitignore line a project needs when git would track files in dir, or null (ignored, or not in a git checkout).
export function ignoreHint(dir) {
  const git = (...a) => cp.spawnSync('git', ['-C', dir, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  const top = git('rev-parse', '--show-toplevel');
  if (top.status !== 0) return null;
  if (git('check-ignore', '-q', 'REPORT-probe.md').status === 0) return null;
  const rel = path.relative(realpathSync(top.stdout.trim()), realpathSync(dir)).split(path.sep).join('/');
  return rel && !rel.startsWith('..') ? `${rel}/` : null;
}

// Create the build reports folder on first use. Never creates a legacy folder; never edits .gitignore.
export function createReports(opts = {}) {
  const r = stageDirActive('build', { ...opts, kind: 'reports' });
  const existed = fs.existsSync(r.dir);
  if (!existed) ensureDir(r.dir);
  return { ...r, created: !existed, hint: !existed && !r.legacy ? ignoreHint(r.dir) : null };
}

const isMain = (() => { try { return !!process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } })();
if (isMain) {
  const argv = process.argv.slice(2);
  if (argv.includes('--create') && argv.includes('reports')) {
    const c = createReports(anchor(argv));
    if (c.legacy) console.error(stageNotice(c));
    if (c.hint) console.error(`git does not ignore ${c.dir}: add this line to .gitignore: ${c.hint}`);
    console.log(c.dir);
    process.exit(0);
  }
  const r = where(anchor(argv));
  const want = argv.find((a) => ['state', 'reports', 'lock'].includes(a));
  for (const v of [r.state, r.reports]) { const n = stageNotice(v); if (n) console.error(n); };
  if (argv.includes('--json')) console.log(JSON.stringify(r, null, 2));
  else if (want === 'lock') { if (r.lock) console.log(r.lock); process.exitCode = r.lock ? 0 : 1; }
  else if (want) console.log(r[want].dir);
  else {
    console.log(`state: ${r.state.dir}`);
    console.log(`reports: ${r.reports.dir}${r.reports.readOnly.length ? `  (also read: ${r.reports.readOnly.join(', ')})` : ''}`);
    console.log(`lock: ${r.lock || 'none'}`);
  }
}
