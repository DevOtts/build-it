#!/usr/bin/env node
// where: print the folders build-it writes and reads, resolved by the vendored do-it-paths module
// (one-home CONTRACT sections 2-5). Run it at Step 2 instead of hard-coding a path.
//   node where.mjs                 state, reports and lock, one per line
//   node where.mjs state|reports   only that folder (for scripts: S=$(node where.mjs state))
//   node where.mjs lock            the held RUNLOCK path, or nothing (exit 1) when no run holds one
//   node where.mjs --json          everything as JSON
//   --project DIR                  anchor (default: DO_IT_PROJECT_DIR, then the host's project dir, then cwd)
// A project that still has the old folders (.taskstate/, .build-it-reports/) keeps using them until
// `do-it migrate`; the legacy notice goes to stderr so stdout stays a plain path.
// Authored by DevOtts (https://github.com/DevOtts).
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { stageDirActive, heldLock } from '../lib/do-it-paths.mjs';

export function anchor(argv = process.argv.slice(2), env = process.env) {
  const i = argv.indexOf('--project');
  if (i > -1 && argv[i + 1]) return { project: argv[i + 1] };
  // DO_IT_PROJECT_DIR is read by the resolver itself; the host's project dir is the next anchor.
  if (!env.DO_IT_PROJECT_DIR && env.CLAUDE_PROJECT_DIR) return { project: env.CLAUDE_PROJECT_DIR, cwd: process.cwd() };
  return {};
}

export function where(opts = {}) {
  const state = stageDirActive('build', { ...opts, kind: 'state' });     // evidence.md, progress-*, dod.md, RUNLOCK, hooks.log
  const reports = stageDirActive('build', { ...opts, kind: 'reports' }); // report.md, lessons.md, credentials artifact
  const lock = heldLock('build', 'RUNLOCK', { ...opts, kind: 'state' });  // held in the new OR the old folder
  return { state, reports, lock };
}

const isMain = (() => { try { return !!process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } })();
if (isMain) {
  const argv = process.argv.slice(2);
  const r = where(anchor(argv));
  const want = argv.find((a) => ['state', 'reports', 'lock'].includes(a));
  for (const v of [r.state, r.reports]) if (v.legacy) console.error(`legacy folder ${v.dir} in use — run do-it migrate`);
  if (argv.includes('--json')) console.log(JSON.stringify(r, null, 2));
  else if (want === 'lock') { if (r.lock) console.log(r.lock); process.exitCode = r.lock ? 0 : 1; }
  else if (want) console.log(r[want].dir);
  else {
    console.log(`state: ${r.state.dir}`);
    console.log(`reports: ${r.reports.dir}${r.reports.readOnly.length ? `  (also read: ${r.reports.readOnly.join(', ')})` : ''}`);
    console.log(`lock: ${r.lock || 'none'}`);
  }
}
