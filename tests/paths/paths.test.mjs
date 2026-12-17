// one-home (build-it 4.4.0): the vendored do-it-paths resolver (JS + the Python port the hooks import) and
// build-it's where.mjs CLI. Node built-ins only; python3 is optional (reported IMPLEMENTED-NOT-VERIFIED if missing).
import test from 'node:test';
import assert from 'node:assert/strict';
import cp from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as js from '../../plugins/build-it/lib/do-it-paths.mjs';
import { runVectors, buildFixture } from './vectors-runner.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..', '..');
const PLUGIN = path.join(REPO, 'plugins', 'build-it');
const HOOKS = path.join(PLUGIN, 'hooks');
const WHERE = path.join(PLUGIN, 'scripts', 'where.mjs');
const TMP = fs.realpathSync(os.tmpdir());

// Canonical do-it core/paths at commit e83e1c5 (do-it-paths 1.0.0). Re-vendor byte-identical, then update these pins.
const PINS = {
  'plugins/build-it/lib/do-it-paths.mjs': 'a3d6e0edf04e7bf5f3725eab5a7571d5c1500c7e75076bc106009320e907446e',
  'plugins/build-it/hooks/do_it_paths.py': 'a612c50e7a3a48b08aa37513ed5f471286af88f9d982b965d21b0799647e7b13',
  'tests/paths/vectors.json': '7eb8da3fbb96d49d1d2ada87bddd0d4e08e3312f6f56f8b4f3f8f02dfc36c1cc',
  'tests/paths/vectors-runner.mjs': 'b562a851c633dad168c97811689806f873f4213541ef465ae5e5b5f4bdc5d4d2',
};

// A clean environment: no DO_IT_*, no host project dir, no git redirection from the session running the tests.
function cleanEnv(extra = {}) {
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (k.startsWith('DO_IT_') || k.startsWith('GIT_') || k === 'CLAUDE_PROJECT_DIR') delete env[k];
  return { ...env, ...extra };
}
const where = (cwd, args = [], env = {}) => {
  const r = cp.spawnSync(process.execPath, [WHERE, ...args], { cwd, encoding: 'utf8', env: cleanEnv(env) });
  return { code: r.status, out: r.stdout.trim(), err: r.stderr };
};
function fixture(fx) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(TMP, 'bi-oh-')));
  buildFixture(root, fx);
  return root;
}

test('OH-P1 vendored files are byte-identical to the canonical do-it-paths 1.0.0 (sha256 pins)', () => {
  for (const [rel, sha] of Object.entries(PINS)) {
    const got = crypto.createHash('sha256').update(fs.readFileSync(path.join(REPO, rel))).digest('hex');
    assert.equal(got, sha, `${rel} drifted from the canonical copy`);
  }
  assert.equal(js.DO_IT_PATHS_VERSION, '1.0.0');
});

test('OH-P2 golden vectors pass on the JS module and on the Python port the hooks import', (t) => {
  const r = runVectors({ vectorsFile: path.join(HERE, 'vectors.json'), js, pyDir: HOOKS, tmp: TMP });
  assert.ok(r.cases >= 14, 'cases: ' + r.cases);
  assert.deepEqual(r.failures, []);
  if (r.python === 'missing') t.diagnostic('IMPLEMENTED-NOT-VERIFIED: python3 missing, Python port not run');
  else assert.ok(r.results.filter((x) => x.impl === 'py').length > 50);
  assert.equal(fs.existsSync(path.join(HOOKS, '__pycache__')), false, 'the vectors run must not leave bytecode next to the hooks');
});

test('OH-P3 where.mjs: new project -> .do-it/build/state and .do-it/build/reports, creates nothing', () => {
  const root = fixture({ repos: ['p'] });
  const p = path.join(root, 'p');
  assert.equal(where(p, ['state']).out, path.join(p, '.do-it', 'build', 'state'));
  assert.equal(where(p, ['reports']).out, path.join(p, '.do-it', 'build', 'reports'));
  const lock = where(p, ['lock']);
  assert.equal(lock.code, 1); assert.equal(lock.out, '');
  assert.deepEqual(fs.readdirSync(p).sort(), ['.git']);
});

test('OH-P4 where.mjs: legacy-only project keeps .taskstate/ and .build-it-reports/, notice on stderr only', () => {
  const root = fixture({ repos: ['p'], files: { 'p/.taskstate/evidence.md': 'x\n', 'p/.build-it-reports/lessons.md': 'x\n' } });
  const p = path.join(root, 'p');
  const s = where(p, ['state']);
  assert.equal(s.out, path.join(p, '.taskstate'));
  assert.match(s.err, /legacy folder .*\.taskstate in use — run do-it migrate/);
  assert.equal(where(p, ['reports']).out, path.join(p, '.build-it-reports'));
  assert.equal(fs.existsSync(path.join(p, '.do-it')), false);
});

test('OH-P5 where.mjs: with both folders only the new one is used', () => {
  const root = fixture({ repos: ['p'], files: { 'p/.taskstate/evidence.md': 'old\n', 'p/.do-it/build/state/evidence.md': 'new\n' } });
  const p = path.join(root, 'p');
  const s = where(p, ['state']);
  assert.equal(s.out, path.join(p, '.do-it', 'build', 'state'));
  assert.equal(s.err, '');
});

test('OH-P6 .fable-it-reports is read-only legacy: never the write folder, listed as also-read', () => {
  const root = fixture({ repos: ['p'], files: { 'p/.fable-it-reports/lessons.md': 'old lessons\n' } });
  const p = path.join(root, 'p');
  assert.equal(where(p, ['reports']).out, path.join(p, '.do-it', 'build', 'reports'));
  const j = JSON.parse(where(p, ['--json']).out);
  assert.deepEqual(j.reports.readOnly, [path.join(p, '.fable-it-reports')]);
});

test('OH-P7 RUNLOCK held in either location blocks (heldLock semantics)', () => {
  for (const loc of ['.taskstate/RUNLOCK', '.do-it/build/state/RUNLOCK']) {
    const root = fixture({ repos: ['p'], files: { ['p/' + loc]: '{"owner":"other"}\n' } });
    const p = path.join(root, 'p');
    const r = where(p, ['lock']);
    assert.equal(r.code, 0, loc);
    assert.equal(r.out, path.join(p, ...loc.split('/')), loc);
  }
  // a new-folder run is still blocked by a lock an old-layout run left in .taskstate/
  const root = fixture({ repos: ['p'], files: { 'p/.do-it/build/state/evidence.md': 'x\n', 'p/.taskstate/RUNLOCK': '{}\n' } });
  assert.equal(where(path.join(root, 'p'), ['lock']).out, path.join(root, 'p', '.taskstate', 'RUNLOCK'));
});

test('OH-P8 parallel runs in worktrees keep separate state; reports are shared through the main checkout', () => {
  const root = fixture({
    repos: ['main'],
    worktrees: [{ repo: 'main', branch: 'lane', path: 'wt' }],
    files: { 'main/.do-it/build/state/RUNLOCK': '{"owner":"main run"}\n' },
  });
  const main = path.join(root, 'main');
  const wt = path.join(root, 'wt');
  // The host's project dir is the main checkout; the run works in the worktree.
  const env = { CLAUDE_PROJECT_DIR: main };
  assert.equal(where(wt, ['state'], env).out, path.join(wt, '.do-it', 'build', 'state'));
  assert.equal(where(wt, ['lock'], env).code, 1, "the main checkout's RUNLOCK does not lock the worktree's run");
  assert.equal(where(main, ['lock'], env).code, 0);
  assert.equal(where(wt, ['reports'], env).out, path.join(main, '.do-it', 'build', 'reports'));
  // DO_IT_PROJECT_DIR wins over the host's project dir
  assert.equal(where(wt, ['state'], { CLAUDE_PROJECT_DIR: wt, DO_IT_PROJECT_DIR: main }).out, path.join(wt, '.do-it', 'build', 'state'));
});

test('OH-P9 the Python hooks import the vendored port from their own folder', () => {
  for (const f of ['turn-end-gate.py', 'evidence-lint.py']) {
    const src = fs.readFileSync(path.join(HOOKS, f), 'utf8');
    assert.match(src, /import do_it_paths/, f);
    assert.match(src, /stage_dir_active\("build", cwd=cwd, kind="state"/, f);
    assert.match(src, /sys\.dont_write_bytecode = True/, f);
    assert.match(src, /except Exception:\n\s+_CTX\["state"\] = LEGACY_STATE/, f + ' falls back to the legacy folder');
  }
});

// The hooks anchor on (project = host project dir, cwd = hook input cwd); where.mjs run from the working directory
// with --project <session project dir> must name the very folder the hooks read, or the gate checks the wrong DoD.
function hookReads(stateDir, { cwd, project }) {
  fs.mkdirSync(stateDir, { recursive: true });
  fs.writeFileSync(path.join(stateDir, 'dod.md'), '- [ ] still open\n');
  const t = path.join(TMP, `bi-oh-t-${process.pid}-${Math.random().toString(36).slice(2)}.jsonl`);
  fs.writeFileSync(t, JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: "I'll finish it tomorrow." }] } }) + '\n');
  const r = cp.spawnSync('python3', [path.join(HOOKS, 'turn-end-gate.py')], {
    cwd, encoding: 'utf8', input: JSON.stringify({ transcript_path: t, cwd }),
    env: cleanEnv({ CLAUDE_PROJECT_DIR: project, PYTHONDONTWRITEBYTECODE: '1' }),
  });
  fs.rmSync(t, { force: true });
  return { blocked: /"decision": "block"/.test(r.stdout), logged: fs.existsSync(path.join(stateDir, 'hooks.log')), code: r.status };
}

test('OH-P10 where.mjs --project and the hooks resolve the same build state folder', (t) => {
  if (cp.spawnSync('python3', ['--version']).status !== 0) { t.diagnostic('IMPLEMENTED-NOT-VERIFIED: python3 missing'); return; }
  const root = fixture({ repos: ['ws/svc', 'main', 'plain'], worktrees: [{ repo: 'main', branch: 'lane', path: 'wt' }] });
  const cases = [
    { name: 'non-git workspace, cd into a nested repo', project: path.join(root, 'ws'), cwd: path.join(root, 'ws', 'svc') },
    { name: 'worktree run, session opened in the main checkout', project: path.join(root, 'main'), cwd: path.join(root, 'wt') },
    { name: 'plain repo', project: path.join(root, 'plain'), cwd: path.join(root, 'plain') },
  ];
  for (const c of cases) {
    const s = where(c.cwd, ['state', '--project', c.project]).out;
    assert.ok(s, c.name);
    const h = hookReads(s, c);
    assert.equal(h.code, 0, c.name);
    assert.ok(h.blocked && h.logged, `${c.name}: the hook did not read ${s}`);
  }
});

test('OH-P11 RUNLOCK held in either location: the Python port agrees (held_lock)', (t) => {
  if (cp.spawnSync('python3', ['--version']).status !== 0) { t.diagnostic('IMPLEMENTED-NOT-VERIFIED: python3 missing'); return; }
  const py = (cwd) => cp.spawnSync('python3', ['-I', '-B', '-c',
    'import sys, json; sys.path.insert(0, sys.argv[1]); import do_it_paths as m; print(json.dumps(m.held_lock("build", "RUNLOCK", cwd=sys.argv[2], env={}, kind="state")))',
    HOOKS, cwd], { encoding: 'utf8', env: cleanEnv() });
  for (const loc of [null, '.taskstate/RUNLOCK', '.do-it/build/state/RUNLOCK']) {
    const root = fixture({ repos: ['p'], files: loc ? { ['p/' + loc]: '{}\n' } : {} });
    const p = path.join(root, 'p');
    const r = py(p);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(JSON.parse(r.stdout), loc ? path.join(p, ...loc.split('/')) : null, String(loc));
    assert.equal(js.heldLock('build', 'RUNLOCK', { cwd: p, env: {}, kind: 'state' }), loc ? path.join(p, ...loc.split('/')) : null);
  }
});

test('OH-P12 reports --create: makes the folder once and prints the .gitignore line only when git would track it', () => {
  const root = fixture({ repos: ['p', 'q'], files: { 'q/.gitignore': '# do-it one-home (migrate)\n.do-it/build/reports/\n' } });
  const p = path.join(root, 'p');
  const a = where(p, ['reports', '--create']);
  assert.equal(a.code, 0);
  assert.equal(a.out, path.join(p, '.do-it', 'build', 'reports'));
  assert.ok(fs.statSync(a.out).isDirectory());
  assert.match(a.err, /add this line to \.gitignore: \.do-it\/build\/reports\/$/m);
  assert.equal(fs.existsSync(path.join(p, '.gitignore')), false, '.gitignore is never edited');
  assert.doesNotMatch(where(p, ['reports', '--create']).err, /gitignore/, 'only on first creation');
  const q = path.join(root, 'q');
  assert.doesNotMatch(where(q, ['reports', '--create']).err, /gitignore/, 'already ignored: no hint');
  // a legacy-only project keeps its old folder and gets no new one
  const l = fixture({ repos: ['l'], files: { 'l/.build-it-reports/lessons.md': 'x\n' } });
  const lr = where(path.join(l, 'l'), ['reports', '--create']);
  assert.equal(lr.out, path.join(l, 'l', '.build-it-reports'));
  assert.equal(fs.existsSync(path.join(l, 'l', '.do-it')), false);
});
