// one-home (build-it 4.4.0) gates:
//   OH-G1 grep gate: no shipped file names an old folder (.taskstate, .build-it-reports, .fable-it-reports) except in
//         legacy-compat code, the vendored resolver, and prose that explains the migration.
//   OH-G2 OKF: every frontmatter template build-it ships for the Markdown it generates is an OKF v0.3 concept stamped
//         with the current version; every required type is named.
// Node built-ins only.
import test from 'node:test';
import assert from 'node:assert/strict';
import cp from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const OLD = /\.taskstate|\.build-it-reports|\.fable-it-reports/;
// Historical record and tests are out of scope; the vendored resolver carries the legacy table by design.
const SKIP = [/^CHANGELOG\.md$/, /^delivery\//, /^docs\//, /^\.agents\/history\//, /^tests\//, /\/tests\//, /^assets\//, /^\.gitignore$/,
  /^plugins\/build-it\/lib\/do-it-paths\.mjs$/, /^plugins\/build-it\/hooks\/do_it_paths\.py$/];
// A line may name an old folder only to explain the migration or in the legacy fallback itself.
const LEGACY_CONTEXT = /legacy|migrat|\bold(er)?\b|pre-4\.4\.0|pre-v3\.1\.0|falls? back|fallback|read-only|LEGACY_STATE|REPORT_DIR_PARTS/i;
// Files allowed to mention an old folder at all (each line still needs LEGACY_CONTEXT). Anything else must be clean.
// Pinned count of old-folder mentions per file: a new mention (even inside an existing paragraph that already says
// "legacy") fails the gate until it is reviewed and the pin is raised on purpose.
const ALLOWED_FILES = new Map([
  ['README.md', 5],
  ['SKILL.md', 5],
  ['plugins/build-it/hooks/README.md', 4],
  ['plugins/build-it/hooks/evidence-lint.py', 6],
  ['plugins/build-it/hooks/turn-end-gate.py', 3],
  ['plugins/build-it/scripts/where.mjs', 2],
  ['plugins/build-it/scripts/status/README.md', 3],
  ['plugins/build-it/scripts/status/status-lib.mjs', 5],
  ['plugins/build-it/skills/build-it/SKILL.md', 6],
  ['plugins/build-it/skills/launch/SKILL.md', 1],
  ['plugins/build-it/skills/iterate/SKILL.md', 1],
  ['plugins/build-it/skills/full-qa/SKILL.md', 1],
  ['plugins/build-it/skills/references/parallel-safety.md', 2],
]);

function shippedFiles() {
  const out = cp.execFileSync('git', ['ls-files', '-co', '--exclude-standard'], { cwd: REPO, encoding: 'utf8' });
  return out.split('\n').filter(Boolean).filter((f) => !SKIP.some((re) => re.test(f)) && fs.existsSync(path.join(REPO, f)));
}

test('OH-G1 grep gate: old folders appear only in legacy-compat code and migration prose', () => {
  const bad = [];
  for (const f of shippedFiles()) {
    let text;
    try { text = fs.readFileSync(path.join(REPO, f), 'utf8'); } catch { continue; }
    if (text.includes('\u0000')) continue; // binary
    text.split('\n').forEach((line, i) => {
      if (!OLD.test(line)) return;
      if (!ALLOWED_FILES.has(f)) bad.push(`${f}:${i + 1} (file not allowed to name an old folder): ${line.trim().slice(0, 120)}`);
      else if (!LEGACY_CONTEXT.test(line)) bad.push(`${f}:${i + 1} (no legacy/migration context): ${line.trim().slice(0, 120)}`);
    });
  }
  assert.deepEqual(bad, []);
  const counts = {};
  for (const f of ALLOWED_FILES.keys()) counts[f] = (fs.readFileSync(path.join(REPO, f), 'utf8').match(new RegExp(OLD.source, 'g')) || []).length;
  assert.deepEqual(counts, Object.fromEntries(ALLOWED_FILES));
});

test('OH-G1b the scripts write state only through the resolver (no hard-coded old folder in a path join)', () => {
  const code = shippedFiles().filter((f) => /\.(mjs|js|py|sh)$/.test(f));
  const bad = [];
  for (const f of code) {
    const text = fs.readFileSync(path.join(REPO, f), 'utf8');
    text.split('\n').forEach((line, i) => {
      if (/(path\.join\(|os\.path\.join\(|mkdir[A-Za-z]*\(|writeFile[A-Za-z]*\(|appendFile[A-Za-z]*\(|open\()[^)\n]*['"]\.(taskstate|build-it-reports|fable-it-reports)['"]/.test(line)) bad.push(`${f}:${i + 1}: ${line.trim()}`);
    });
  }
  assert.deepEqual(bad, []);
});

// ---------- OKF ----------
const STD_KEYS = new Set(['type', 'title', 'description', 'resource', 'tags', 'generated', 'sources', 'usage_window', 'verified', 'status', 'superseded_by', 'stale_after']);
const PLUGIN_VERSION = JSON.parse(fs.readFileSync(path.join(REPO, 'plugins/build-it/.claude-plugin/plugin.json'), 'utf8')).version;

// The frontmatter blocks inside fenced code in a Markdown file: a fence whose first line is `---` and that has a `type:` key.
function templates(file) {
  const text = fs.readFileSync(path.join(REPO, file), 'utf8');
  const out = [];
  const re = /^```[a-z]*\n(---\n[\s\S]*?\n---)\n/gm;
  let m;
  while ((m = re.exec(text))) if (/^type:/m.test(m[1])) out.push({ file, block: m[1] });
  return out;
}

// Minimal OKF profile check (CONTRACT section 7): frontmatter at line 1, closed, a non-empty type, known or x- keys,
// lifecycle-only status, generated.by = build-it/<current version>, plain scalars that stay valid YAML.
function okfProblems(block) {
  const lines = block.split('\n');
  const p = [];
  if (lines[0] !== '---') p.push('line 1 is not ---');
  const end = lines.indexOf('---', 1);
  if (end < 0) return [...p, 'frontmatter not closed'];
  const keys = new Map();
  for (const l of lines.slice(1, end)) {
    if (/^\s/.test(l) || l.trim() === '' || l.startsWith('#')) continue;
    const m = l.match(/^([A-Za-z_][\w-]*):(?:\s(.*))?$/);
    if (!m) { p.push(`not a key line: ${l}`); continue; }
    if (keys.has(m[1])) p.push(`duplicate key ${m[1]}`);
    keys.set(m[1], (m[2] || '').trim());
    const v = (m[2] || '').trim();
    if (v && !/^["'[{]/.test(v) && /(: | #)/.test(v)) p.push(`plain scalar would not parse: ${l}`);
  }
  if (!keys.get('type') || keys.get('type') === '""') p.push('type missing or empty');
  for (const k of keys.keys()) if (!STD_KEYS.has(k) && !/^x-(build-it|do-it)-[a-z0-9-]+$/.test(k)) p.push(`key ${k} is neither OKF nor x-build-it-*/x-do-it-*`);
  if (keys.has('status') && !/^(draft|stable|deprecated)$/.test(keys.get('status'))) p.push(`status ${keys.get('status')} is not a lifecycle value`);
  const g = keys.get('generated') || '';
  if (!g.includes(`by: "build-it/${PLUGIN_VERSION}"`)) p.push(`generated.by is not "build-it/${PLUGIN_VERSION}": ${g}`);
  if (!/at: "/.test(g)) p.push('generated.at missing');
  if (!keys.has('title') || !keys.has('description') || !keys.has('tags')) p.push('title, description and tags are required by the family profile');
  return p;
}

const TEMPLATE_FILES = ['plugins/build-it/skills/build-it/SKILL.md', 'plugins/build-it/hooks/README.md'];

test('OH-G2 every shipped OKF template is a valid concept stamped build-it/<current version>', () => {
  const all = TEMPLATE_FILES.flatMap(templates);
  const types = all.map((t) => t.block.match(/^type: (.+)$/m)[1].trim());
  for (const want of ['Build Report', 'Evidence Ledger', 'Definition of Done']) assert.ok(types.includes(want), `no ${want} template (found ${types.join(', ')})`);
  for (const t of all) assert.deepEqual(okfProblems(t.block), [], `${t.file}: ${t.block.split('\n')[1]}`);
});

test('OH-G3 the conductor names every OKF type build-it generates', () => {
  const s = fs.readFileSync(path.join(REPO, 'plugins/build-it/skills/build-it/SKILL.md'), 'utf8');
  const root = fs.readFileSync(path.join(REPO, 'SKILL.md'), 'utf8');
  for (const t of ['Build Report', 'Lessons', 'Evidence Ledger', 'Decision Log', 'Definition of Done', 'Credentials Notice']) {
    assert.ok(s.includes(`type: ${t}`), `conductor does not name type: ${t}`);
    assert.ok(root.includes(t), `root SKILL.md does not name ${t}`);
  }
  assert.ok(root.includes(`build-it/${PLUGIN_VERSION}`), 'root SKILL.md generated.by is stale');
});

test('OH-G4 the OKF checker itself rejects what it should', () => {
  assert.ok(okfProblems('---\ntitle: "x"\n---').some((x) => x.includes('type')));
  assert.ok(okfProblems('---\ntype: Build Report\ntitle: "t"\ndescription: "d"\ntags: []\ngenerated: { by: "build-it/0.0.1", at: "x" }\n---').some((x) => x.includes('generated.by')));
  assert.ok(okfProblems(`---\ntype: Build Report\ntitle: "t"\ndescription: "d"\ntags: []\nstatus: VERIFIED\ngenerated: { by: "build-it/${PLUGIN_VERSION}", at: "x" }\n---`).some((x) => x.includes('lifecycle')));
  assert.ok(okfProblems(`---\ntype: Build Report\ntitle: "t"\ndescription: "d"\ntags: []\nverdict: PASS\ngenerated: { by: "build-it/${PLUGIN_VERSION}", at: "x" }\n---`).some((x) => x.includes('neither OKF')));
  assert.deepEqual(okfProblems(`---\ntype: Lessons\ntitle: "t"\ndescription: "d"\ntags: [a]\ngenerated: { by: "build-it/${PLUGIN_VERSION}", at: "2026-12-17T00:00:00Z" }\nx-do-it-run: "r1"\n---`), []);
});
