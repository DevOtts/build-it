// menu-visibility hook: hides the lifecycle skill from the slash menu only while do-it is installed and enabled.
// Run: node --test <this file>
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, symlinkSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { run, setUserInvocable, doItEnabled } from '../menu-visibility.mjs';

const HOOK = join(dirname(fileURLToPath(import.meta.url)), '..', 'menu-visibility.mjs');
const SKILL = 'demo-it';
const BODY = '---\nname: demo-it\ndescription: demo\n---\n\n# body\n';

function home({ doIt = null, enabled, project = null } = {}) {
  const config = mkdtempSync(join(tmpdir(), 'menuvis-'));
  const root = join(config, 'plugins', 'cache', 'mk', 'demo-it', '1.0.0', 'plugins', 'demo-it');
  mkdirSync(join(root, 'skills', SKILL), { recursive: true });
  writeFileSync(join(root, 'skills', SKILL, 'SKILL.md'), BODY);
  const plugins = {};
  if (doIt) plugins['do-it@devotts'] = [{ scope: doIt, ...(project ? { projectPath: project } : {}), version: '1.2.0' }];
  writeFileSync(join(config, 'plugins', 'installed_plugins.json'), JSON.stringify({ version: 2, plugins }));
  if (enabled !== undefined) writeFileSync(join(config, 'settings.json'), JSON.stringify({ enabledPlugins: { 'do-it@devotts': enabled } }));
  return { config, root, env: { CLAUDE_CONFIG_DIR: config }, skill: () => readFileSync(join(root, 'skills', SKILL, 'SKILL.md'), 'utf8') };
}

test('MV-01 do-it installed and enabled: skill is hidden from the menu', () => {
  const h = home({ doIt: 'user', enabled: true });
  assert.equal(run({ root: h.root, skill: SKILL, env: h.env, project: '/nowhere' }), 'written');
  assert.match(h.skill(), /\nuser-invocable: false\n---\n/);
  assert.equal(run({ root: h.root, skill: SKILL, env: h.env, project: '/nowhere' }), 'unchanged');
});

test('MV-02 do-it absent: standalone install keeps its command', () => {
  const h = home();
  assert.equal(run({ root: h.root, skill: SKILL, env: h.env, project: '/nowhere' }), 'unchanged');
  assert.equal(h.skill(), BODY);
});

test('MV-03 do-it uninstalled or disabled later: the skill shows again', () => {
  const h = home({ doIt: 'user', enabled: true });
  run({ root: h.root, skill: SKILL, env: h.env, project: '/nowhere' });
  writeFileSync(join(h.config, 'settings.json'), JSON.stringify({ enabledPlugins: { 'do-it@devotts': false } }));
  assert.equal(run({ root: h.root, skill: SKILL, env: h.env, project: '/nowhere' }), 'written');
  assert.match(h.skill(), /\nuser-invocable: true\n/);
  writeFileSync(join(h.config, 'plugins', 'installed_plugins.json'), JSON.stringify({ version: 2, plugins: {} }));
  assert.equal(run({ root: h.root, skill: SKILL, env: h.env, project: '/nowhere' }), 'unchanged');
});

test('MV-04 a project-scope do-it counts only in its own project; project settings can disable it', () => {
  const proj = mkdtempSync(join(tmpdir(), 'menuvis-proj-'));
  const h = home({ doIt: 'project', project: proj });
  assert.equal(doItEnabled({ config: h.config, project: '/elsewhere', env: {} }), false);
  assert.equal(doItEnabled({ config: h.config, project: proj, env: {} }), true);
  mkdirSync(join(proj, '.claude'));
  writeFileSync(join(proj, '.claude', 'settings.local.json'), JSON.stringify({ enabledPlugins: { 'do-it@devotts': false } }));
  assert.equal(doItEnabled({ config: h.config, project: proj, env: {} }), false);
});

test('MV-05 never edits a dev checkout outside the plugin cache', () => {
  const h = home({ doIt: 'user', enabled: true });
  const dev = mkdtempSync(join(tmpdir(), 'menuvis-dev-'));
  assert.equal(run({ root: dev, skill: SKILL, env: h.env }), 'skip:not-installed-copy');
});

test('MV-06 IT_COMPANION_MENU overrides detection both ways', () => {
  const h = home({ doIt: 'user', enabled: true });
  assert.equal(doItEnabled({ config: h.config, env: { IT_COMPANION_MENU: 'show' } }), false);
  const bare = home();
  assert.equal(doItEnabled({ config: bare.config, env: { IT_COMPANION_MENU: 'hide' } }), true);
});

test('MV-07 frontmatter edit keeps the body and other keys; CRLF and missing frontmatter are safe', () => {
  assert.equal(setUserInvocable('no frontmatter', false), null);
  const out = setUserInvocable('---\r\nname: x\r\n---\r\nbody', false);
  assert.match(out, /^---\nname: x\nuser-invocable: false\n---\r\nbody$/);
  assert.equal(setUserInvocable(out, false), null);
});

test('MV-08 the CLI never fails the session, even with a broken config', () => {
  const h = home({ doIt: 'user', enabled: true });
  writeFileSync(join(h.config, 'plugins', 'installed_plugins.json'), '{broken');
  const r = spawnSync(process.execPath, [HOOK, SKILL], { env: { ...process.env, CLAUDE_CONFIG_DIR: h.config, CLAUDE_PLUGIN_ROOT: h.root } });
  assert.equal(r.status, 0);
  assert.equal(h.skill(), BODY);
  const r2 = spawnSync(process.execPath, [HOOK], { env: { ...process.env, CLAUDE_PLUGIN_ROOT: '' } });
  assert.equal(r2.status, 0);
});

test('MV-09 the CLI hides the skill end to end', () => {
  const h = home({ doIt: 'user', enabled: true });
  const r = spawnSync(process.execPath, [HOOK, SKILL], { env: { ...process.env, CLAUDE_CONFIG_DIR: h.config, CLAUDE_PLUGIN_ROOT: h.root } });
  assert.equal(r.status, 0);
  assert.match(h.skill(), /user-invocable: false/);
});

test('MV-10 whole-repo install: the root SKILL.md (the loaded one) is toggled, a foreign root SKILL.md is not', () => {
  const config = mkdtempSync(join(tmpdir(), 'menuvis-'));
  const root = join(config, 'plugins', 'cache', 'mk', 'demo-it', '1.0.0');
  mkdirSync(join(root, 'plugins', SKILL, 'skills', SKILL), { recursive: true });
  writeFileSync(join(root, 'SKILL.md'), BODY);
  writeFileSync(join(root, 'plugins', SKILL, 'skills', SKILL, 'SKILL.md'), BODY);
  writeFileSync(join(config, 'plugins', 'installed_plugins.json'), JSON.stringify({ version: 2, plugins: { 'do-it@devotts': [{ scope: 'user' }] } }));
  assert.equal(run({ root, skill: SKILL, env: { CLAUDE_CONFIG_DIR: config }, project: '/nowhere' }), 'written');
  assert.match(readFileSync(join(root, 'SKILL.md'), 'utf8'), /user-invocable: false/);
  const other = join(config, 'plugins', 'cache', 'mk', 'other', '1.0.0');
  mkdirSync(other, { recursive: true });
  writeFileSync(join(other, 'SKILL.md'), BODY.replace('demo-it', 'something-else'));
  assert.equal(run({ root: other, skill: SKILL, env: { CLAUDE_CONFIG_DIR: config }, project: '/nowhere' }), 'skip:no-skill');
});

test('MV-11 a symlinked config dir still counts as the plugin cache', () => {
  const h = home({ doIt: 'user', enabled: true });
  const link = join(mkdtempSync(join(tmpdir(), 'menuvis-link-')), 'cfg');
  symlinkSync(h.config, link);
  assert.equal(run({ root: h.root, skill: SKILL, env: { CLAUDE_CONFIG_DIR: link }, project: '/nowhere' }), 'written');
});

test('MV-12 multi-skill plugin: every skill is hidden with do-it and restored without; dirs without SKILL.md are ignored', () => {
  const h = home({ doIt: 'user', enabled: true });
  const mk = (n, body) => { mkdirSync(join(h.root, 'skills', n), { recursive: true }); if (body) writeFileSync(join(h.root, 'skills', n, 'SKILL.md'), body); };
  mk('helper-a', '---\nname: helper-a\ndescription: a\n---\nbody');
  mk('helper-b', '---\nname: helper-b\ndescription: b\n---\nbody');
  mk('references');
  writeFileSync(join(h.root, 'skills', 'references', 'notes.md'), 'not a skill');
  const read = (n) => readFileSync(join(h.root, 'skills', n, 'SKILL.md'), 'utf8');
  assert.equal(run({ root: h.root, skill: SKILL, env: h.env, project: '/nowhere' }), 'written');
  for (const n of [SKILL, 'helper-a', 'helper-b']) assert.match(read(n), /\nuser-invocable: false\n---\n/);
  assert.equal(readFileSync(join(h.root, 'skills', 'references', 'notes.md'), 'utf8'), 'not a skill');
  assert.equal(run({ root: h.root, skill: SKILL, env: h.env, project: '/nowhere' }), 'unchanged');
  writeFileSync(join(h.config, 'settings.json'), JSON.stringify({ enabledPlugins: { 'do-it@devotts': false } }));
  assert.equal(run({ root: h.root, skill: SKILL, env: h.env, project: '/nowhere' }), 'written');
  for (const n of [SKILL, 'helper-a', 'helper-b']) assert.match(read(n), /\nuser-invocable: true\n/);
});
