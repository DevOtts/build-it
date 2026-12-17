// one-home (build-it 4.4.0): evidence under the new build state folder .do-it/build/state/ is accepted exactly
// like the legacy .taskstate/ (which the existing ST-04 / D-04 / migrate tests keep covering), including the
// .taskstate link `do-it migrate` leaves behind. Node built-ins only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { mkImpl, verdictText } from './_helpers.mjs';
import { underBuildState } from '../../plugins/build-it/scripts/status/status-lib.mjs';
import { migrate } from '../../plugins/build-it/scripts/status/status-migrate.mjs';
import { allTasks } from '../../plugins/build-it/scripts/status/status-lib.mjs';

const put = (root, rel, text) => { const p = path.join(root, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text); return rel; };
const done = (s, id, ev) => s.w(['set', id, '--status', 'done', '--evidence', ev, '--by', 'build-it']);
const verify = (s, id, ev) => s.w(['set', id, '--status', 'verified', '--evidence', ev, '--by', 'review-it']);

test('OH-S1 underBuildState: .do-it/build/state and legacy .taskstate segments, nothing else', () => {
  assert.equal(underBuildState(['.do-it', 'build', 'state', 'evidence.md']), true);
  assert.equal(underBuildState(['.do-it', 'build', 'state', 'results', 'T-1.md']), true);
  assert.equal(underBuildState(['svc', '.do-it', 'build', 'state', 'x.log']), true);
  assert.equal(underBuildState(['.taskstate', 'results', 'T-1.md']), true);
  assert.equal(underBuildState(['.do-it', 'build', 'reports', 'report.md']), false);
  assert.equal(underBuildState(['.do-it', 'build', 'state']), false, 'a file named state is not inside the folder');
  assert.equal(underBuildState(['.do-it', 'review', 'state', 'v.md']), false);
  assert.equal(underBuildState(['do-it', 'build', 'state', 'x.md']), false);
});

test('OH-S2 done with evidence under .do-it/build/state/ is accepted', () => {
  const s = mkImpl();
  const ev = put(s.root, '.do-it/build/state/results/T-1.md', 'ok\n');
  const r = done(s, 'T-1', ev);
  assert.equal(r.code, 0, r.err);
  assert.equal(s.task('T-1').evidence, ev);
});

test('OH-S3 review-it verdict under .do-it/build/state/ is accepted', () => {
  const s = mkImpl();
  assert.equal(done(s, 'T-1', put(s.root, '.do-it/build/state/results/T-1.md', 'ok\n')).code, 0);
  const r = verify(s, 'T-1', put(s.root, '.do-it/build/state/v.md', verdictText('T-1')));
  assert.equal(r.code, 0, r.err);
});

test('OH-S4 evidence under .do-it/build/reports/ is refused (reports are not run state)', () => {
  const s = mkImpl(); const before = s.bytes();
  const r = done(s, 'T-1', put(s.root, '.do-it/build/reports/report.md', 'ok\n'));
  assert.equal(r.code, 1);
  assert.match(r.err, /must live under the implementation folder or a build state dir/);
  assert.deepEqual(s.bytes(), before);
});

test('OH-S5 after do-it migrate: a recorded .taskstate/ path through the left-behind link still validates', () => {
  const s = mkImpl();
  put(s.root, '.do-it/build/state/results/T-1.md', 'ok\n');
  fs.symlinkSync(path.join('.do-it', 'build', 'state'), path.join(s.root, '.taskstate'));
  const r = done(s, 'T-1', '.taskstate/results/T-1.md');
  assert.equal(r.code, 0, r.err);
  assert.equal(s.w(['validate']).code, 0);
});

test('OH-S6 status-migrate resolves evidence named under .do-it/build/state/', () => {
  const s = mkImpl();
  put(s.root, '.do-it/build/state/ok.md', 'evidence\n');
  const md = '# STATUS\n\n| Wave | Status | Evidence | Task | ID |\n|---|---|---|---|---|\n| W1 | **VERIFIED** | run: `.do-it/build/state/ok.md` | Alpha | A-1 |\n';
  const { doc } = migrate(md, { implementation: 'demo', repoRoot: s.root, implDir: s.dir });
  const t = allTasks(doc).find((x) => x.id === 'A-1');
  assert.equal(t.evidence, '.do-it/build/state/ok.md');
  assert.equal(t.status, 'verified');
});
