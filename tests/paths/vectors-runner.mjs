// Runs the do-it-paths golden vectors (vectors.json) against the JS module and, when python3 exists, the
// Python port. Vendored BYTE-IDENTICAL next to each companion's copy of vectors.json; zero dependencies.
//
//   import * as js from '<lib>/do-it-paths.mjs';
//   const r = runVectors({ vectorsFile, js, pyDir: '<dir holding do_it_paths.py>' | null });
//   r.failures -> [] when every case agrees; r.python -> 'ok' | 'missing' | 'skipped'
import cp from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const GIT_VARS = ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_COMMON_DIR', 'GIT_INDEX_FILE', 'GIT_OBJECT_DIRECTORY', 'GIT_CEILING_DIRECTORIES'];
const git = (cwd, ...args) => cp.execFileSync('git', ['-c', 'init.defaultBranch=main', '-c', 'user.email=t@example.invalid', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', ...args], { cwd, stdio: 'ignore' });

export function buildFixture(root, fx = {}) {
  for (const r of fx.repos || []) {
    const d = path.join(root, r);
    fs.mkdirSync(d, { recursive: true });
    git(d, 'init', '-q');
    git(d, 'commit', '-q', '--allow-empty', '-m', 'init');
  }
  for (const w of fx.worktrees || []) git(path.join(root, w.repo), 'worktree', 'add', '-q', '-b', w.branch, path.join(root, w.path));
  for (const d of fx.dirs || []) fs.mkdirSync(path.join(root, d), { recursive: true });
  for (const [f, text] of Object.entries(fx.files || {})) {
    fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
    fs.writeFileSync(path.join(root, f), text);
  }
  for (const [link, target] of Object.entries(fx.links || {})) {
    const l = path.join(root, link);
    fs.mkdirSync(path.dirname(l), { recursive: true });
    fs.symlinkSync(path.relative(path.dirname(l), path.join(root, target)), l);
  }
}

function baseEnv() {
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (k.startsWith('DO_IT_') || GIT_VARS.includes(k)) delete env[k];
  return env;
}

function callEnv(root, call) {
  const env = baseEnv();
  for (const [k, v] of Object.entries(call.env || {})) env[k] = path.join(root, v);
  for (const [k, v] of Object.entries(call.env_raw || {})) env[k] = v;
  return env;
}

function relTo(root) {
  return (p) => {
    if (p === null || p === undefined) return null;
    if (p === root) return '.';
    if (p.startsWith(root + path.sep)) return p.slice(root.length + 1).split(path.sep).join('/');
    return 'OUTSIDE:' + p;
  };
}

function normalize(root, v) {
  const rel = relTo(root);
  if (v && v.error) return { error: true };
  if (Array.isArray(v)) return v.map(rel);
  if (v && typeof v === 'object') return { dir: rel(v.dir), legacy: v.legacy, ...(v.nested ? { nested: true } : {}), readOnly: (v.readOnly || []).map(rel) };
  return rel(v);
}

function jsCall(js, root, c) {
  const opts = { cwd: path.join(root, c.cwd || '.'), env: callEnv(root, c) };
  if (c.project) opts.project = path.join(root, c.project);
  if (c.kind) opts.kind = c.kind;
  try {
    switch (c.fn) {
      case 'doItHome': return js.doItHome(opts);
      case 'ledgerDir': return js.ledgerDir(opts);
      case 'stageDir': return js.stageDir(c.stage, opts);
      case 'legacyDirs': return js.legacyDirs(c.stage, opts);
      case 'stageDirActive': return js.stageDirActive(c.stage, opts);
      case 'heldLock': return js.heldLock(c.stage, c.file, opts);
      default: throw new Error('vectors: unknown fn ' + c.fn);
    }
  } catch (e) {
    if (String(e.message).startsWith('vectors:')) throw e;
    return { error: true };
  }
}

const PY_DRIVER = String.raw`
import json, os, sys
sys.path.insert(0, sys.argv[1])
import do_it_paths as m
req = json.load(sys.stdin)
out = []
for c in req["calls"]:
    kw = {"cwd": c["cwd"], "env": c["env"]}
    if c.get("project"): kw["project"] = c["project"]
    k = c.get("kind")
    try:
        fn = c["fn"]
        if fn == "doItHome": r = m.do_it_home(**kw)
        elif fn == "ledgerDir": r = m.ledger_dir(**kw)
        elif fn == "stageDir": r = m.stage_dir(c["stage"], kind=k, **kw)
        elif fn == "legacyDirs": r = m.legacy_dirs(c["stage"], kind=k, **kw)
        elif fn == "stageDirActive": r = m.stage_dir_active(c["stage"], kind=k, **kw)
        elif fn == "heldLock": r = m.held_lock(c["stage"], c["file"], kind=k, **kw)
        else: raise SystemExit("vectors: unknown fn " + fn)
    except (ValueError, TypeError):
        r = {"error": True}
    out.append(r)
json.dump(out, sys.stdout)
`;

function pyCalls(pyDir, python, root, calls) {
  const req = {
    calls: calls.map((c) => ({
      fn: c.fn, stage: c.stage, kind: c.kind || null, file: c.file,
      cwd: path.join(root, c.cwd || '.'),
      project: c.project ? path.join(root, c.project) : null,
      env: callEnv(root, c),
    })),
  };
  const r = cp.spawnSync(python, ['-I', '-B', '-c', PY_DRIVER, pyDir], { input: JSON.stringify(req), encoding: 'utf8', env: baseEnv() });
  if (r.status !== 0) throw new Error('python driver failed: ' + r.stderr);
  return JSON.parse(r.stdout);
}

export function pythonAvailable(python = 'python3') {
  const r = cp.spawnSync(python, ['--version'], { encoding: 'utf8' });
  return r.status === 0;
}

export function runVectors({ vectorsFile, js, pyDir = null, python = 'python3', tmp = os.tmpdir() }) {
  const vectors = JSON.parse(fs.readFileSync(vectorsFile, 'utf8'));
  const py = !pyDir ? 'skipped' : pythonAvailable(python) ? 'ok' : 'missing';
  const results = [];
  for (const kase of vectors.cases) {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(tmp, 'dip-')));
    try {
      buildFixture(root, kase.fixture);
      const pyOut = py === 'ok' ? pyCalls(pyDir, python, root, kase.calls) : null;
      kase.calls.forEach((c, i) => {
        const want = c.expect;
        const label = kase.id + ' #' + (i + 1) + ' ' + c.fn + (c.stage ? ' ' + c.stage : '') + (c.kind ? '/' + c.kind : '');
        results.push({ id: label, impl: 'js', want, got: normalize(root, jsCall(js, root, c)) });
        if (pyOut) results.push({ id: label, impl: 'py', want, got: normalize(root, pyOut[i]) });
      });
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  }
  const canon = (v) => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x));
  const failures = results.filter((r) => canon(r.got) !== canon(r.want));
  return { python: py, results, failures, cases: vectors.cases.length };
}
