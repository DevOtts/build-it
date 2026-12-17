// do-it-paths: where every *-it stage keeps its files in a project (one-home CONTRACT sections 2-5).
// Canonical source: do-it core/paths/do-it-paths.mjs. Companions vendor this file BYTE-IDENTICAL;
// change it only here, then re-copy. Zero dependencies, Node >= 18, no writes except ensureDir.
// Names no host: a host adapter maps its own project variable to DO_IT_PROJECT_DIR.
import cp from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export const DO_IT_PATHS_VERSION = '1.0.0';
export const DO_IT_STAGES = ['prompt', 'plan', 'build', 'review', 'deploy', 'conclude', 'reconcile'];

// stage -> kind -> { sub: path under home, legacy: old folder names (priority order), readOnly: legacy names never written }
// kind '' is the stage folder itself.
export const DO_IT_LAYOUT = {
  prompt: { '': { sub: 'prompt', legacy: [] } },
  plan: { '': { sub: 'plan', legacy: ['.plan-it'] } },
  build: {
    '': { sub: 'build', legacy: [] },
    state: { sub: 'build/state', legacy: ['.taskstate'], checkoutLocal: true },
    reports: { sub: 'build/reports', legacy: ['.build-it-reports', '.fable-it-reports'], readOnly: ['.fable-it-reports'] },
  },
  review: {
    '': { sub: 'review', legacy: [] },
    state: { sub: 'review/state', legacy: ['.review-it'] },
  },
  deploy: { '': { sub: 'deploy', legacy: ['.deploy-it'] } },
  conclude: { '': { sub: 'conclude', legacy: ['.conclude-it'] } },
  reconcile: { '': { sub: 'reconcile', legacy: [] } },
};

// Entries another writer keeps inside a stage folder. They do not make that folder "in use" for the stage owner
// (the spine writes plan/READINESS.json; an old `doctor --migrate` copied .plan-it into plan/plan-it).
export const DO_IT_FOREIGN_ENTRIES = { plan: ['READINESS.json', 'plan-it'] };

function dipRealpath(p) {
  try { return fs.realpathSync(p); } catch { return path.resolve(p); }
}

function dipEnv(opts) {
  return (opts && opts.env) || process.env;
}

function dipGit(dir, env) {
  try {
    const out = cp.execFileSync('git', ['rev-parse', '--show-toplevel', '--git-common-dir'], {
      cwd: dir,
      env: { ...process.env, ...env },
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).split('\n');
    if (!out[0] || !out[1]) return null;
    const top = dipRealpath(out[0].trim());
    const common = dipRealpath(path.resolve(dir, out[1].trim()));
    const main = path.basename(common) === '.git' ? path.dirname(common) : top;
    return { top, main: dipRealpath(main) };
  } catch {
    return null;
  }
}

// The anchor (CONTRACT 2): explicit opts.project, else DO_IT_PROJECT_DIR, else opts.cwd, else process.cwd().
// Returns { project, cwd, git: {top, main} | null, cwdGit: {top, main} | null }.
export function resolveProject(opts = {}) {
  const env = dipEnv(opts);
  const cwd = dipRealpath(opts.cwd || process.cwd());
  const raw = opts.project || env.DO_IT_PROJECT_DIR || cwd;
  const project = dipRealpath(path.resolve(cwd, raw));
  const git = dipGit(project, env);
  const cwdGit = cwd === project ? git : dipGit(cwd, env);
  return { project, cwd, git, cwdGit };
}

function dipBase(info) {
  return info.git ? info.git.main : info.project;
}

// CONTRACT 2: DO_IT_HOME (resolved against the project) is the home itself; else <main checkout>/.do-it; else <project>/.do-it.
export function doItHome(opts = {}) {
  return dipHome(resolveProject(opts), dipEnv(opts));
}

function dipHome(info, env) {
  if (env.DO_IT_HOME) return dipRealpath(path.resolve(info.project, env.DO_IT_HOME));
  return path.join(dipBase(info), '.do-it');
}

// The checkout that owns checkout-local files (build state): the checkout of the current directory when it belongs to
// the same repository as the project (a worktree of it), else the project's own checkout, else the project.
function dipCheckout(info) {
  if (info.git && info.cwdGit && info.cwdGit.main === info.git.main) return info.cwdGit.top;
  return info.git ? info.git.top : info.project;
}

function dipEntry(stage, kind) {
  const s = DO_IT_LAYOUT[stage];
  if (!s) throw new TypeError('do-it-paths: unknown stage ' + JSON.stringify(stage) + ' (one of ' + DO_IT_STAGES.join(', ') + ')');
  const e = s[kind || ''];
  if (!e) throw new TypeError('do-it-paths: stage ' + stage + ' has no kind ' + JSON.stringify(kind) + ' (kinds: ' + Object.keys(s).map((k) => k || '(none)').join(', ') + ')');
  return e;
}

function dipStageDir(info, env, stage, kind) {
  const e = dipEntry(stage, kind);
  if (e.checkoutLocal && !env.DO_IT_HOME) return path.join(dipCheckout(info), '.do-it', e.sub);
  return path.join(dipHome(info, env), e.sub);
}

function dipLegacy(info, stage, kind) {
  const e = dipEntry(stage, kind);
  const base = e.checkoutLocal ? dipCheckout(info) : dipBase(info);
  return e.legacy.map((name) => path.join(base, name));
}

// CONTRACT 4: the new location of a stage folder. kind: undefined | 'state' | 'reports' (where the stage has one).
export function stageDir(stage, opts = {}) {
  return dipStageDir(resolveProject(opts), dipEnv(opts), stage, opts.kind);
}

// CONTRACT 4: the old folders of a stage, priority order, for READ fallback. Build state is checkout-local, so its
// old folder (.taskstate) is looked up in the same checkout as the new one.
export function legacyDirs(stage, opts = {}) {
  return dipLegacy(resolveProject(opts), stage, opts.kind);
}

function dipIsDir(p) {
  try { return fs.statSync(p).isDirectory(); } catch { return false; }
}

// A stage folder is in use when it holds at least one entry the stage owner wrote (see DO_IT_FOREIGN_ENTRIES).
function dipInUse(dir, stage) {
  if (!dipIsDir(dir)) return false;
  const foreign = DO_IT_FOREIGN_ENTRIES[stage] || [];
  try { return fs.readdirSync(dir).some((n) => !foreign.includes(n)); } catch { return false; }
}

// CONTRACT 5: the ONE folder readers and writers use, decided per stage folder, never per file.
//   new folder in use                    -> { dir: new, legacy: false }
//   else first existing writable legacy  -> { dir: legacy, legacy: true }
//   else                                 -> { dir: new, legacy: false }
// A legacy name that is a link to the new folder (left by `do-it migrate`) counts as the new folder.
// readOnly lists existing legacy folders that are read but never written (.fable-it-reports).
export function stageDirActive(stage, opts = {}) {
  const info = resolveProject(opts);
  const env = dipEnv(opts);
  const e = dipEntry(stage, opts.kind);
  const dir = dipStageDir(info, env, stage, opts.kind);
  const legacy = dipLegacy(info, stage, opts.kind);
  const ro = e.readOnly || [];
  const readOnly = legacy.filter((p) => ro.includes(path.basename(p)) && dipIsDir(p) && dipRealpath(p) !== dipRealpath(dir));
  if (dipInUse(dir, stage)) return { dir, legacy: false, readOnly };
  for (const p of legacy) {
    if (ro.includes(path.basename(p)) || !dipIsDir(p)) continue;
    if (dipRealpath(p) === dipRealpath(dir)) return { dir, legacy: false, readOnly };
    return { dir: p, legacy: true, readOnly };
  }
  return { dir, legacy: false, readOnly };
}

// CONTRACT 5 locks: a lock file (RUNLOCK, router.lock) is held when it exists in the new folder OR any legacy folder.
// Returns the held path, or null.
export function heldLock(stage, file, opts = {}) {
  const info = resolveProject(opts);
  const dirs = [dipStageDir(info, dipEnv(opts), stage, opts.kind), ...dipLegacy(info, stage, opts.kind)];
  for (const d of dirs) {
    const p = path.join(d, file);
    try { fs.lstatSync(p); return p; } catch { /* not here */ }
  }
  return null;
}

// CONTRACT 4/8: the session-history ledger, <main checkout or project>/.agents/history. Ignores DO_IT_HOME.
export function ledgerDir(opts = {}) {
  return path.join(dipBase(resolveProject(opts)), '.agents', 'history');
}

// The only write: create a folder (and parents) when missing. Returns the folder.
export function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}
