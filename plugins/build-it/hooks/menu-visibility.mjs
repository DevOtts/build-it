#!/usr/bin/env node
// SessionStart hook (Claude Code). Keeps this plugin's lifecycle skill out of the slash menu while the
// do-it conductor is installed and enabled, because do-it then offers it as /do-it:<stage>. With
// do-it absent or disabled the skill stays user-invocable, so a standalone install keeps its
// command. Claude can call the skill either way (user-invocable: false only hides the menu entry).
//
// It edits only the installed copy under <config>/plugins/cache/, never a dev checkout, writes only
// when the value changes, and never fails the session. Override: IT_COMPANION_MENU=show|hide.
// The change shows in the menu at once if skills hot-reload, otherwise from the next session.
import { readFileSync, writeFileSync, renameSync, existsSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { homedir } from 'node:os';
import { pathToFileURL } from 'node:url';

const readJson = (p) => { try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return null; } };

export function configDir(env = process.env) {
  return resolve(env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'));
}

// do-it counts as present when an install of it applies here (user scope, or a project scope for
// this project) and the merged enabledPlugins setting does not turn it off.
export function doItEnabled({ config, project, env = process.env }) {
  const o = (env.IT_COMPANION_MENU || '').toLowerCase();
  if (o === 'show') return false;
  if (o === 'hide') return true;
  const installed = readJson(join(config, 'plugins', 'installed_plugins.json'));
  const plugins = (installed && installed.plugins) || {};
  const layers = [join(config, 'settings.json')];
  if (project) layers.push(join(project, '.claude', 'settings.json'), join(project, '.claude', 'settings.local.json'));
  const enabled = {};
  for (const f of layers) Object.assign(enabled, (readJson(f) || {}).enabledPlugins || {});
  for (const [key, list] of Object.entries(plugins)) {
    if (!/^do-it@/.test(key)) continue;
    const applies = (Array.isArray(list) ? list : [list]).some((i) => i && (i.scope !== 'project' && i.scope !== 'local' || (project && resolve(i.projectPath || '') === resolve(project))));
    if (applies && enabled[key] !== false) return true;
  }
  return false;
}

// Sets `user-invocable` in the frontmatter. Returns the new text, or null when nothing changes.
export function setUserInvocable(text, value) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---(\r?\n|$)/.exec(text);
  if (!m) return null;
  const want = `user-invocable: ${value}`;
  const lines = m[1].split(/\r?\n/);
  const i = lines.findIndex((l) => /^user-invocable\s*:/.test(l));
  if (i >= 0) { if (lines[i].trim() === want) return null; lines[i] = want; }
  else if (value) return null; // absent already means true
  else lines.push(want);
  return `---\n${lines.join('\n')}\n---${m[2]}` + text.slice(m[0].length);
}

export function run({ root, skill, env = process.env, project = env.CLAUDE_PROJECT_DIR || process.cwd() }) {
  if (!root || !skill) return 'skip:no-root';
  const config = configDir(env);
  if (!resolve(root).startsWith(join(config, 'plugins', 'cache') + sep)) return 'skip:not-installed-copy';
  const file = [join(root, 'skills', skill, 'SKILL.md'), join(root, 'plugins', skill, 'skills', skill, 'SKILL.md')].find((f) => existsSync(f));
  if (!file) return 'skip:no-skill';
  const next = setUserInvocable(readFileSync(file, 'utf8'), !doItEnabled({ config, project, env }));
  if (next === null) return 'unchanged';
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, next);
  renameSync(tmp, file);
  return 'written';
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try { run({ root: process.env.CLAUDE_PLUGIN_ROOT, skill: process.argv[2] }); } catch { /* never block a session */ }
  process.exit(0);
}
