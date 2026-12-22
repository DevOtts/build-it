// This repo is public: no tracked file may carry the owner's home paths, email, subscription
// aliases or private project names. Names are built from fragments so this file passes its own scan.
// Run: node --test tests/private-names.test.mjs
import assert from 'node:assert/strict';
import cp from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const j = (...p) => p.join('');
const PATTERNS = [
  j('/Us', 'ers/', 'mac', 'book'), j('-Us', 'ers-', 'mac', 'book'), j('fer', 'ott', '@'),
  j('eng', 'ine', '[-_ ]?', 'core'), j('eng', 'ine', '[-_ ]?', 'hq'), j('eng', 'ine', '[-_ ]', 'workspace'),
  j('Work', 'space/', 'Eng', 'ine'),
  j('\\bbr', 'ain-(?:api|agent|apps?|docs|admin|connectors?|runner|scripts|mcp|browser|teams|handson)'),
  j('gr', 'ok-?bot'), j('docs', '-trust'), j('claude', 'code-like'), j('secrets', '-highway'),
  j('claud', 'inho'), j('claude', 'loudr'), j('clau', 'dea', 'nm'),
  j('ott', 'imus'), j('che', 'mott'), j('finan', 'ceiro-casal'),
];
const RE = new RegExp('(' + PATTERNS.join('|') + ')', 'i');
const RE_CASE = new RegExp(j('\\bA', 'NM\\b') + '|' + j('\\ban', 'm[-_]'));

test('no tracked file names private paths, email, aliases or projects', () => {
  const r = cp.spawnSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28 });
  assert.equal(r.status, 0, 'git ls-files failed');
  const hits = [];
  for (const f of r.stdout.split('\0').filter(Boolean)) {
    if (RE.test(f) || RE_CASE.test(f)) { hits.push(f + ' (file name)'); continue; }
    let buf;
    try { buf = fs.readFileSync(path.join(ROOT, f)); } catch { continue; }
    if (buf.includes(0)) continue;
    const s = buf.toString('utf8');
    const m = s.match(RE) || s.match(RE_CASE);
    if (m) hits.push(f + ': ' + m[0]);
  }
  assert.deepEqual(hits, [], 'private names found:\n' + hits.join('\n'));
});
