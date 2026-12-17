> `menu-visibility.mjs` is separate from hardened mode: it is registered by `hooks.json` and runs on `SessionStart` automatically (see the root README, Slash menu).

# build-it hardened mode (optional hooks)

Prose gates are the baseline on every host. On Claude Code you can additionally
**opt in** to mechanical enforcement of the two most load-bearing gates. Both hooks
are fail-open (any script error allows the action and logs it — they never brick a
run), log every firing to `hooks.log` in the build state folder, and can be disabled with one line:
`export BUILD_IT_HOOKS_DISABLED=1` (the legacy `FABLE_IT_HOOKS_DISABLED=1` is still honored).

| Hook | Event | What it enforces |
|---|---|---|
| `turn-end-gate.py` | `Stop` | Final paragraph is a promise/plan ("I'll …", "Next I will …", "Let me know when …") while `.do-it/build/state/dod.md` shows unfinished criteria → stop is blocked with a bounce message: execute the promise or report BLOCKED. An honest BLOCKED report is a valid terminal state and always allowed. |
| `evidence-lint.py` | `PreToolUse` (Write\|Edit) | Writing a build report — `.do-it/build/reports/REPORT-<run-slug>.md` (or a pre-4.4.0 `report.md`) — with any row marked VERIFIED whose evidence cell is empty or matches nothing in `.do-it/build/state/evidence.md` (its OKF frontmatter is ignored) → the write is rejected, naming the offending rows. |

## Where the hooks look

Both hooks resolve their folders with `do_it_paths.py`, the do-it-paths resolver vendored
byte-identical next to them (one-home CONTRACT). The anchor is the hook input's `cwd`, with the
host's project dir (`CLAUDE_PROJECT_DIR`) handed on as `DO_IT_PROJECT_DIR` (only when it is a git checkout, unless `DO_IT_PROJECT_DIR` is already set; A5: it never overrides a different repository that `cwd` is in):

- Build state (`dod.md`, `evidence.md`, `hooks.log`) is `.do-it/build/state/` of the **current
  checkout**: a run in a git worktree reads its own, never the main checkout's.
- Reports are `.do-it/build/reports/` (or `$DO_IT_HOME/build/reports` when `DO_IT_HOME` is set).
- Projects not yet migrated keep their old folder (`.taskstate/`, `.build-it-reports/`) until
  `do-it migrate`; the scripts pick the right one and write `legacy folder <dir> in use — run do-it
  migrate` to stderr (never stdout, which carries the hook decision).
- If `do_it_paths.py` is missing or fails, the hooks fall back to `./.taskstate` and the
  `.build-it-reports` path test (the pre-4.4.0 behaviour) and still exit 0.

## Opt-in (add deliberately to your settings)

Add to `.claude/settings.json` (project) or `~/.claude/settings.json` (global),
replacing `<PLUGIN_ROOT>` with the absolute path to `plugins/build-it`:

```json
{
  "hooks": {
    "Stop": [
      { "hooks": [ { "type": "command", "command": "python3 <PLUGIN_ROOT>/hooks/turn-end-gate.py" } ] }
    ],
    "PreToolUse": [
      { "matcher": "Write|Edit", "hooks": [ { "type": "command", "command": "python3 <PLUGIN_ROOT>/hooks/evidence-lint.py" } ] }
    ]
  }
}
```

Remove those entries (or set `BUILD_IT_HOOKS_DISABLED=1`) to turn hardened mode off.

## The `dod.md` convention

The turn-end gate needs a machine-readable DoD state. Hardened-mode runs maintain
`.do-it/build/state/dod.md` as a checkbox list, one line per DoD criterion, after an optional
OKF frontmatter block (skipped by the gate; keep `- [ ]` out of it):

```markdown
---
type: Definition of Done
title: "DoD: <goal, one line>"
description: "The numbered acceptance criteria of this run, ticked as each is verified."
tags: [build-it, dod]
generated: { by: "build-it/4.4.0", at: "<ISO-8601>" }
---
- [x] 1. API returns 200 on /health
- [ ] 2. Backfill writes 30 days of rows
```

If the file is absent the gate cannot know the DoD state and allows the stop
(fail-open by design).

## Tests

```bash
plugins/build-it/hooks/tests/run-tests.sh
```

Covers the E7 test contract: T21 (evidence lint: empty-evidence rejection with named
row, matching-entry pass, crash → fail-open + logged) and T22 (turn-end gate:
promise + unfinished DoD blocked, all-done allowed, honest BLOCKED allowed), plus the
one-home cases OH-*: legacy-only, new-only, both folders, an empty new folder, the ledger's
frontmatter, a relocated `DO_IT_HOME`, git worktrees, and a missing or crashing resolver.

---
_Part of the build-it plugin · authored by [DevOtts](https://github.com/DevOtts)._
