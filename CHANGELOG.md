# Changelog

All notable changes to build-it (formerly fable-it) are documented here. The
format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/);
versions follow [Semantic Versioning](https://semver.org/).

## [4.4.0] — 2026-12-17

Minor release. build-it adopts the do-it "one home" layout: run state and reports move under the project's
`.do-it/` folder, and the Markdown it generates carries OKF v0.3 frontmatter.

### Changed
- Vendored resolver is do-it-paths 1.3.0 (JS and Python, re-copied byte-identical, sha256 pins updated). A5: `DO_IT_PROJECT_DIR`
  yields to the repository `cwd` is in. The hooks and `where.mjs` no longer pass the host's project dir as the explicit
  `project`; they hand it on as `DO_IT_PROJECT_DIR`, and only when it is a git checkout. The skills run `where.mjs` with
  `DO_IT_PROJECT_DIR=<session dir>` instead of `--project`; `--project` stays for a repo the user named. Notices use
  `stageNotice()`.
- Run state moves from `.taskstate/` to `.do-it/build/state/` (`evidence.md`, `progress-*`, `features-*`, `dod.md`,
  `decisions.md`, `grounding.md`, `run-memory.md`, `RUNLOCK`, `hooks.log`, `results/`, `ok.md`). It is per checkout:
  a run in a git worktree keeps its own folder, so parallel runs never mix evidence or contend for one RUNLOCK.
- Reports move from `.build-it-reports/` to `.do-it/build/reports/`, shared through the main checkout, so they are
  named per run: `REPORT-<run-slug>.md` and `CREDENTIALS-<run-slug>.md` (run slug = the do-it run id, else
  `<UTC YYYYMMDD-HHMM>-<goal words>`), and `lessons.md` gets one `## <date> · <run-slug>` section per run. Parallel
  runs in separate worktrees never write the same file. evidence-lint lints every `REPORT-<run-slug>.md` (and a
  pre-4.4.0 `report.md`). `.fable-it-reports/` stays read-only legacy.
- `where.mjs reports --create` creates the reports folder; on first creation in a project whose `.gitignore` does not
  cover it, it prints the one line to add. build-it never edits `.gitignore`. The credentials artifact is still checked
  with `git check-ignore`; when not ignored it is written but never staged, and the line leads the report's next actions.
- Projects not yet migrated keep their old folder until `do-it migrate`: the folder is chosen per directory, never per
  file, so nothing is split; a `legacy folder <dir> in use — run do-it migrate` notice is printed (stderr). A RUNLOCK
  in either the old or the new folder counts as held.
- `turn-end-gate.py` and `evidence-lint.py` resolve their folders with the vendored resolver, anchored on the hook
  input's `cwd` and the host's project dir. On any resolver error they fall back to `./.taskstate` and the
  `.build-it-reports` path test and still exit 0. They skip OKF frontmatter in `dod.md` and `evidence.md` (frontmatter
  words never count as evidence), never write bytecode next to themselves, and keep the legacy notice off stdout.
- `status-write` / `status-migrate` accept evidence under `.do-it/build/state/` as well as `.taskstate/` (path
  segments of the real path, so the `.taskstate` link `do-it migrate` leaves behind still validates).
- SKILL.md prose (conductor, launch, iterate, full-qa, root SKILL.md, `parallel-safety.md`, `cdp-core.md`) names the
  new folders, resolves them once at Step 2 with `where.mjs`, and fills the launch hook templates with `[STATE_DIR]`.
  The credentials artifact is written only after `git check-ignore` confirms the reports folder is ignored.
- `checkpoints.mjs` is unchanged: it reads `plan/READINESS.json`, which is not an old prefix.

### Added
- `plugins/build-it/lib/do-it-paths.mjs` and `plugins/build-it/hooks/do_it_paths.py`: the do-it-paths 1.0.0 resolver
  (JS and Python port), vendored byte-identical from do-it `core/paths` (commit e83e1c5); `tests/paths/vectors.json`
  and `tests/paths/vectors-runner.mjs` with it.
- `plugins/build-it/scripts/where.mjs`: prints the active state and reports folders and the held RUNLOCK. The
  conductor runs it once at run start with `--project <session project dir>` from the directory the run works in, which
  is the anchor the hooks use, and hands the absolute `$S`/`$R` to subagents and the bundled skills.
- OKF v0.3 frontmatter for the Markdown build-it generates: `Build Report`, `Lessons`, `Evidence Ledger`,
  `Decision Log`, `Definition of Done`, `Credentials Notice`; run facts as `x-build-it-*` keys, `x-do-it-run` inside a
  do-it run, `status` lifecycle only.
- Public-repo hygiene: tests no longer name a person, an absolute home path or a private project. The real-board
  migration cases in `tests/status/migrate.test.mjs` run only when `BUILD_IT_REAL_ROOT` points at a do-it checkout
  (skipped otherwise); the private second-board case is removed; `tests/status/real/real-verify.mjs` takes
  `--board2 <STATUS.md>` for its second real board instead of a named private project.
- Tests: `tests/paths/paths.test.mjs` (sha256 pins of the vendored files, golden vectors on JS and on the Python port
  the hooks import, where.mjs legacy/new/both/read-only/lock/worktree cases, where.mjs-vs-hook parity, `held_lock` in
  Python), `tests/paths/one-home-gate.test.mjs`
  (grep gate on old folders, OKF template checks), `tests/status/one-home.test.mjs`, and hook cases OH-* in
  `hooks/tests/run-tests.sh`. `tests/lints/run-all.sh` now also runs the node suites.

## [4.3.1] — 2026-12-17

Patch release. The helper skills are now also hidden from the `/` menu while the do-it conductor is installed.

### Changed
- `menu-visibility.mjs` now toggles every skill of the plugin (iterate, launch, full-qa, chrome-cdp-control), not only the lifecycle skill.
  With do-it installed and enabled they get `user-invocable: false`; without it, or when disabled, they
  are restored. They stay callable by the lifecycle skill and by the model (the Skill tool).
  `IT_COMPANION_MENU=show` brings them back. Directories under `skills/` without a `SKILL.md` are ignored.
- Added test MV-12 (multi-skill plugin: all hidden with do-it, all restored without).

## [4.3.0] — 2026-12-17

Minor release. build-it hides its `/build-it` slash command when the do-it conductor is installed.

### Added
- `SessionStart` hook `plugins/build-it/hooks/menu-visibility.mjs` (registered in
  `plugins/build-it/hooks/hooks.json`). While the do-it conductor plugin is installed and enabled,
  do-it already offers this stage as `/do-it:build-it`, so the hook sets `user-invocable: false` on the
  installed `build-it` skill to keep the `/` menu free of a duplicate. Without do-it it keeps or restores
  `user-invocable: true`, so standalone installs keep their command. It edits only the installed copy
  under `<config>/plugins/cache/`, never a dev checkout, never fails the session, and toggles only the
  `build-it` skill (iterate, launch, full-qa and chrome-cdp-control are untouched). Override with
  `IT_COMPANION_MENU=show|hide`.
- `hooks/tests/menu-visibility.test.mjs` (MV-01..MV-10), run by `hooks/tests/run-tests.sh`.
- **Whole-repo installs.** When a marketplace installs the whole repo (the do-it `devotts` marketplace does), the plugin root is the repo root and the loaded skill is the root `SKILL.md`. A repo-root `hooks/hooks.json` now registers the same script, and the hook also toggles the root `SKILL.md` when its `name` matches. Checked in real sessions: hidden while do-it is enabled, restored after it is disabled.

## [4.2.0] — 2026-11-07

Minor release. `status-write close` gets two behaviours from the do-it 1.1 epic A1 (A1-05, T-A1-06;
the status-write change is A1-02/A1-05).

### Added
- `status-write close` closes a board in place without `--move`, also when the package already sits
  in `0-done/`.

### Changed
- `status-write close --move` is crash-safe: it freezes the board, then does one rename. A re-run
  completes a PARTIAL_FAILED move and writes one history entry.

### Fixed
- **A1-H1** (CP-03, G-2) a hand-set `closed: true` was taken as a PARTIAL_FAILED resume and moved
  unchecked. `close` now records `board_sha256` (digest of the frozen board) in its close entry, and a
  re-run of `close --move` resumes only a freeze status-write recorded (entry by conclude-it, digest
  matches, board validates, close rule held). Anything else is refused as tampered, nothing moved.
  `validate` flags a board edited after its close.
- **A1-H2** (CP-03, G-2) `status-write close` closed an empty board (0 tasks) with no owner note;
  only the conclude-it wrapper refused it. The writer now refuses it itself: an empty board needs
  `--owner-note`.
- **A1-L1** (CP-03) `close --move` through a symlinked package dir moved only the link. It is now
  refused, nothing moved.
- **R2-L3** (CP-03 round 2) `board_sha256` now also covers the close entry itself (without its
  digest field), so the owner note, author and time of a freeze cannot be rewritten after the close.
  doc-it computes the same digest. Boards frozen before this change report a digest mismatch; none
  were released (4.2.0 is not tagged).

### Docs
- The first worker brief carries the stop conditions (drain1031 W1b, #28).

## [4.1.3] — 2026-10-18

Patch release. Two defects in the checkpoint gate found when the real READINESS of the first real run
was put through it. IDs are that run's findings.

### Fixed
- **H-22** a program that merges slice by slice could never merge: `gate --action merge` named the
  adversarial and pre-merge checkpoints, which cover every wave and can only run after the last one.
  plan-it 5.2.0 now writes no pre-merge when the plan's `merge_model` is `incremental`, and the
  closing reviews gate the release instead. The reader accepts such a block: the "no pre-merge
  checkpoint" check asks for a pre-release one when `inputs.merge_model` is `incremental`.
- **H-27** `due --at merge` returned only the pre-merge checkpoint while `gate --action merge` also
  needed the adversarial one. `due --at merge` and `due --at release` now list every checkpoint whose
  gates the matching `gate --action` checks (`release` includes the promotion ones, as the gate does).

### Note
- The 4.1.2 entry below labels the `due --at merge|release` prefix-match fix as **H-22**. The run's id
  for that finding is **H-25**; H-22 is the merge lock fixed here. The test names
  `H-22: due --at ...` cover the H-25 fix.

## [4.1.2] — 2026-10-18

Patch release. Two defects in the 4.1.1 checkpoint gate, found when the real READINESS of the first
real run was put through it.

### Fixed
- A checkpoint no longer holds the start of the work it covers (finding H-21). A wave checkpoint
  covering W0 held a W0 slice that depends on another W0 slice, but the review only runs after W0 has
  ended, so the wave could never finish. It now holds only the slices outside the covered work that
  depend on it, and the promotion of the covered work. On that real plan, with no verdict at all,
  all 17 W0 slices may start and every held slice is one that sits outside W0 and needs W0 work.
- `due --at merge` returned the pre-release checkpoint, whose text starts "after merge,", and
  `due --at release` returned nothing (finding H-22). `merge` and `release` are now aliases of the
  `pre-merge` and `pre-release` kinds. Wave ids and kind names behave as before.

### Changed
- `gate` messages say "slices outside <wave> that depend on it".

## [4.1.1] — 2026-10-18

Patch release. The first real run of the harness on a 23-epic, 5-wave program showed that review
checkpoints serialized the waves, and a review of the checkpoint reader found a way to pass a
checkpoint with a contradictory verdict file.

### Added
- `checkpoints.mjs gate --action start|promote|merge|release [--slice <id>]`: asks whether an action
  may go ahead now. A checkpoint holds only what its `gates` name, for the work it `covers`: a wave
  checkpoint holds the slices that depend (directly or through other slices) on the reviewed wave and
  the promotion of that wave's work, and never holds independent work. Exit 0 allowed, 2 blocked
  with every unmet checkpoint named, 1 cannot evaluate.
- Older READINESS files (no `gates` or `covers`) are read with the corrected meaning, so a plan
  written by plan-it 5.1.0 stops locking the next wave without being regenerated.

### Changed
- `check` and `plan` describe what a checkpoint holds instead of "start of the next wave".
- The build-it skill no longer says a missing verdict stops the whole next wave. A run keeps working
  on every slice that is ready; `status` still exits 0 only when every checkpoint is PASS, so the run
  still closes only then.

### Fixed
- Verdict reader: 4.1.0 took the first `verdict:` line anywhere in the file, so a file with `PASS`
  and later `FAIL` passed a checkpoint. It now ignores fenced and indented code and HTML comments,
  needs exactly one overall verdict (a repeated PASS is fine), and treats PASS together with FAIL,
  an overall PASS over a task that is not PASS, a lowercase `pass`, or any value other than
  PASS/FAIL as not a pass. A verdict naming another checkpoint is not a pass either.
- `depends_on`, `covers` and `gates` must be lists of strings, and a cycle in `depends_on` is
  reported as a plan error (exit 1, with the cycle printed) instead of blocking quietly.

### Known limits
- To resolve a wave id in `covers`, `gate` needs each slice to carry its `wave`. plan-it 5.1.1 writes
  it; a READINESS without it makes `gate` exit 1 and say so for any slice that has dependencies.

## [4.1.0] — 2026-10-18

Minor release. build-it now keeps a machine-readable `status.json` per implementation, through
one shared writer, and gates run boundaries on review-it checkpoints.

### Added
- `plugins/build-it/scripts/status/`: `status-write`, the single zero-dependency writer for
  `status.json` (schema 1), with `status-lib` (validator, percent), `status-render` (STATUS.md from
  the JSON), `status-migrate` (STATUS.md to `status.json`, marked approximate) and the JSON Schema.
  Roles are enforced: build-it writes `in-progress`, `blocked` and `done` (with evidence);
  `verified` only from review-it or conclude-it with a verdict file that names the task.
- Status boundary gate in the build-it skill: the writer is called at every task start, block and
  finish, not only at the end.
- `status-write recheck`: re-runs a task's Test Contract command on demand. The command comes from
  the committed plan, never from `status.json`; results are cached per git sha.
- `scripts/checkpoints/checkpoints.mjs`: reads the `review_checkpoints` plan-it decided and refuses
  to cross a boundary without a PASS verdict from review-it.
- init-it support: `status-write session add|end`, `init --create`, and session registration at run
  start.
- A `created` history entry for every task plan-it creates.

### Changed
- `set --status done|verified` now requires an explicit `--evidence`. Stored evidence is no longer
  reused, so a task sent back to `in-progress` cannot return to `done` or `verified` on its old
  evidence. Scripts that relied on the reuse must pass `--evidence`.
- `verified` is shown as a claim: `verified N (claims)`, with each verdict path, time and the sha256
  of the verdict file as it reads now.

### Fixed
- 21 findings of an adversarial pass (F-01 to F-21), each with a regression test. Among them: a
  hand-edited board could print 100% in `view` and `render`, a forged `migration` history entry
  was accepted, a symlinked evidence file was accepted, and a newline in `--blocked-on` could
  forge a "100%" line.

### Known limits
- `--by` cannot authenticate the caller. Anyone who can run the writer as review-it, or write a
  verdict-shaped file plus a matching history entry, can still fake `verified`. There are no signing
  keys on purpose: any key on the same machine is readable by the same agent. Treat `verified` as a
  claim, as the output labels it.
- Real-artifact verification covers 41 of the 42 binding cases; the stale half of T-B-20 needs a
  commit more than 24 hours after the board was written.

## [4.0.0] — 2026-10-14

Major release: build-it moves to 4.0.0 together with the rest of the *-it lifecycle
family (prompt-it 1.0.0, plan-it 5.0.0, review-it 2.0.0, conclude-it 2.0.0,
parallel-lifecycle 1.0.0). No behavior change beyond 3.2.0.

### Changed
- Version bump in `plugin.json`, `marketplace.json` (metadata and plugin entry) and
  root `SKILL.md` frontmatter.
- Marketplace pin for `prompt-it` 0.3.0 -> 1.0.0 (exact).

## [3.2.0] — 2026-10-14

do-it integration (companion-change catalog, `build-it` section).

### Changed
- `.build-it-reports/` stays the only report folder; `.fable-it-reports/` is
  declared legacy read-only (read for lessons, never created or written) in
  both `SKILL.md` and the plugin copy (catalog id `report-dir-build-it`).
- Plugin-copy skill now states that "reach every DoD item" never overrides a
  conductor ceiling: a `CEILING_BLOCKED` step waits for a handoff.
- Marketplace pin for `prompt-it` 0.2.1 -> 0.3.0 (catalog id `pin-build-it`).
- Root `SKILL.md` frontmatter version synced to 3.2.0.

## [3.1.1] — 2026-07-25

Brand-asset follow-up to the v3.1.0 rename: the files were renamed then; now
the pixels match.

### Changed
- Regenerated `assets/build-it-header.png`, `.gif` and `build-it-animation.mp4`
  with the build-it wordmark, the "plan-it plans it, build-it builds it."
  tagline, and /plan-it → /build-it → /review-it lifecycle chips replacing the
  retired Opus→Fable tiles (GIF 26MB→12.6MB, mp4 3.8MB→0.7MB).
- Regenerated `assets/build-it-flow.png` with the /build-it pill (same layout).
- Marketplace now self-hosts as `build-it` (was still named `devotts`, a
  leftover from the fable-it era that collided with the review-it-hosted
  devotts hub and made `build-it@devotts` unresolvable). Install is now
  `/plugin install build-it@build-it`; README and SKILL.md updated.

### Removed
- `build-it-field-guide.pdf` — orphaned (no README references) and written
  entirely around the retired v1 positioning. Git history keeps it.

## [3.1.0] — 2026-07-24

**fable-it is now build-it.** What started as a single plugin ("make your model
behave like Fable") grew into the build stage of the *-it lifecycle family —
plan-it plans it, build-it builds it, review-it reviews it. The name now says
what it does. Gates, run-state contract, and verifier protocol are unchanged.

### Changed
- Renamed the plugin, skill, marketplace entry, and repository from
  `fable-it` to `build-it` (`plugins/fable-it/` → `plugins/build-it/`,
  `skills/fable-it/` → `skills/build-it/`). GitHub redirects from
  `DevOtts/fable-it` remain in place.
- Retired the "Make your model behave like Fable" tagline for the lifecycle
  positioning; the Fable-behavioral-contract research and sources are
  unchanged and still linked from the README.
- Report folder convention is now `.build-it-reports/`; a legacy
  `.fable-it-reports/lessons.md` is still read for cross-run memory.
- Hardened-mode hooks disable switch is now `BUILD_IT_HOOKS_DISABLED=1`; the
  legacy `FABLE_IT_HOOKS_DISABLED=1` is still honored.

### Kept for back-compat
- `/fable-it`, "fable it" and "fable-it" remain trigger phrases on the skill,
  and `fable-it` stays in the keywords, so existing prompts and muscle memory
  keep routing here.
- Historical artifacts (past reports, research docs, delivery/ planning docs,
  earlier CHANGELOG entries) keep the old name — they are records, not docs.

## [3.0.1] — 2026-07-08

**Interlock hardening** — fixes two protocol races found in the post-release
Fable 5 review (CONTRACT v1.1 amendment); gates unchanged. Validated by two
A/B rounds against v2.1.0: identical deliverable quality on a single-lane
run, and a 60/46 rubric win on an adversarial parallel run where v2 reported
confident false completion with leftover worktrees.

### Fixed
- **Atomic RUNLOCK acquisition**: the lock is created with exclusive-create
  semantics (`set -C` noclobber / `O_EXCL`), never read-then-check-then-write —
  two runs starting simultaneously can no longer both believe they own the tree
  (TOCTOU race).
- **Time-based heartbeat**: the heartbeat is refreshed on a timer (2–3 min) as
  well as at phase boundaries — a single long phase (big build, slow agent wave)
  can no longer make a live run look stale and get "reclaimed" mid-work.
- **Reclaim requires a dead owner**: same-host pid liveness overrides an aged
  heartbeat; a lock whose owner is provably alive is never reclaimed.

### Added
- **Stale lane-branch cleanup** (worktree gate): leftover `agent/<lane>` branches
  from a crashed run are detected before dispatch and salvaged/deleted with a
  logged note (or the lane is suffixed) — `git worktree add -b` no longer fails
  on crash leftovers.
- **Scope note**: the RUNLOCK protects one working tree; separate clones of the
  same repo coordinate at the remote (protected branches/PRs), not via the lock.

## [3.0.0] — 2026-07-08

**Safe parallel execution** — a fable-it run that fans out parallel *mutating*
agents, or that shares a repo with another session, was previously unprotected at
the level of the working tree itself: the delegation gate checked that a worker's
output *existed*, not that two workers weren't writing the same `.git`, nor that a
merged slice actually integrated. This release adds three gates that make parallel
and multi-session execution safe by construction. Grounded in the v3-research
dogfood findings (EC-B8 parallel-program interlock, EC-C8 workspace quiesce, EC-G5
per-slice integration) and a firsthand incident where two coordinators co-mutating
one repo's `.git` corrupted the tree.

### Added
- **Interlock gate (G-INTERLOCK)**: a run acquires a `.taskstate/RUNLOCK` (owner ·
  host · pid · startedAt · heartbeat) at start and before any mutating fan-out; a
  live lock held by another run makes this run BLOCK or wait rather than co-mutate;
  a stale lock (dead owner / expired heartbeat) is reclaimed with a logged note;
  released on the stop-hook. Treat the working tree like a database — serialize or
  isolate concurrent writers, never hope.
- **Worktree gate (G-WORKTREE)**: each parallel *mutating* agent runs in its own
  `git worktree` on an `agent/<lane>` branch; the coordinator alone merges lanes
  back, sequentially. Read-only fan-out may share the tree. No subagent runs
  `git merge`/`checkout`/`reset` in a shared tree.
- **Integration gate (G-INTEGRATE)**: after a slice merges back, acceptance requires
  the *merged* tree to pass the project's integration shape (build, lockfile present
  + consistent, declared tests/lints) — not merely "the worker's output exists." A
  slice green in isolation but integration-broken (canonical: a `package.json` added
  with no lockfile) is reopened, not accepted.
- New reference `plugins/fable-it/skills/references/parallel-safety.md` — the
  operational protocol (RUNLOCK schema, worktree fan-out/merge-back recipe,
  stale-lock reclaim, integration check) that the three gates and `/launch`,
  `/iterate` point at. Optional fail-open Claude Code preflight/stop hook noted.
- Six binding tabletop goldens (T30–T35) exercising each gate, including an incident
  replay proving the 2026-07-08 shared-`.git` collision is structurally prevented.

## [2.1.0] — 2026-07-05

**Tiering that actually ships** — closes the three gaps that forced users to keep
pasting a "use lower models for lower tasks" paragraph into every prompt.

### Added
- **Escalate-on-struggle routing gate**: a lower-tier packet that fails its
  contract (RED tests, delegation-gate output check, or a verifier challenge)
  after one corrected re-dispatch — or thrashes — is re-run one tier up, straight
  to the session model when it turns out judgment-shaped. Escalations are logged
  to `run-memory.md` and disclosed in the report's cost table (new `Escalated?`
  column); "zero escalations needed" is itself a reportable fact. The inverse
  discipline is explicit too: don't pre-pay top tier for struggle that hasn't
  happened.
- **`/iterate` model tiering**: its Subagent Strategy now routes by task shape
  (Explore reads and parallel test runs → cheap; spec'd multi-file fixes → mid;
  skeptic/adversarial-verify and Plan → session model, never downgraded), with
  the same escalation rule — standalone `/iterate` runs no longer default
  everything to the session model.

### Fixed
- **The canonical tier + posture tables now ship with the plugin** at
  [`plugins/fable-it/skills/references/model-tiers.md`](plugins/fable-it/skills/references/model-tiers.md).
  v2.0 skills referenced `docs/03-enhancement-spec.md` §4/§4.1, which lives at the
  repo root and is **not packaged** — on installed hosts the reference resolved
  nothing, exactly where tiering matters most. All skills now point at the
  shipped file; the spec keeps the design rationale and points forward.

### Changed
- **Model-agnostic conductor wording**: "top tier" is defined as *the session
  model — whatever the user chose to run* (Fable 5, Opus 4.8, Sonnet 5, …), never
  a hardcoded model name; the escalation target follows the same rule.
- `tests/lints/t24-launch-routing.sh` now checks the shipped canonical table
  (existence + escalation gate), rejects stale spec references, and requires the
  escalate-on-struggle rule in `/launch`.

## [2.0.0] — 2026-07-02

**"Make your model behave like Fable"** — v2 rebuilds the plugin from postures into
checkable gates, built from firsthand Fable 5 research (live harness introspection +
Anthropic's "Prompting Claude Fable 5" guide) instead of secondhand descriptions.
Evidence for every design decision: [`docs/research/01-fable5-vs-opus.md`](docs/research/01-fable5-vs-opus.md)
and [`docs/research/02-gap-analysis.md`](docs/research/02-gap-analysis.md).
Shipped against a 26-case binding test contract ([`delivery/STATUS.md`](delivery/STATUS.md)).

### Added
- **5-gate catalog** in the conductor, replacing posture prose: turn-end, claim,
  state-change, phase-boundary, and delegation gates — each a trigger + test + action
  checked at a decision point (PR #5).
- **Run-state contract**: four compaction-proof files in `.taskstate/`
  (`grounding.md`, `decisions.md`, `evidence.md`, `run-memory.md`) re-read at every
  phase boundary, plus cross-run memory in `.fable-it-reports/lessons.md` (PR #5).
- **Evidence ledger — VERIFIED is a lookup, not a vibe**: a criterion may only be
  reported VERIFIED if `evidence.md` holds a passing tool result from the session
  (the Anthropic-measured claim-grounding rule) (PR #5).
- **Fresh-context verifier step**: before delivery, a verifier that reads ONLY the
  DoD, the draft report, and the evidence ledger challenges every under-evidenced
  VERIFIED row; challenged rows get real evidence or a demotion. Degraded self-audit
  protocol for hosts without subagents (PR #7).
- **Model-adaptive posture** applied at Step 0 for Sonnet 5, Opus 4.8, and Fable 5
  (re-grounding cadence, gate verbosity, over-engineering suppressors) (PR #5).
- **Cost-aware delegation routing**: work packets routed to model tiers by task shape
  (cheap/mid/top), default-inherit when unsure, the verifier never downgraded, every
  choice logged and disclosed in a per-agent cost table (PRs #5, #8).
- **`/launch` unattended mode**: conductor-invoked runs recommend, log to
  `decisions.md`, and proceed — zero interactive stalls; direct human runs keep their
  approval gates (PR #8).
- **Loop upgrades**: delegation gate (idle ≠ delivered), adversarial verify before
  trusting a root cause, loop-until-dry exploratory QA (2 consecutive dry rounds),
  no-silent-caps sections in every report (PR #9).
- **Hardened mode (opt-in, fail-open)**: Claude Code hooks that mechanically block
  promise-endings (`turn-end-gate.py`) and evidence-free VERIFIED rows
  (`evidence-lint.py`), with unit tests and a documented settings snippet
  ([`plugins/fable-it/hooks/README.md`](plugins/fable-it/hooks/README.md)) (PR #10).
- **Shared CDP core** (`plugins/fable-it/skills/references/cdp-core.md`): connection
  template, tab selection, selector ladder, waits, and failure protocol in exactly one
  file; endpoints parameterized (`CDP_URL`/`APP_URL`) so parallel runs can't collide (PR #6).
- **Test infrastructure**: registered tabletop goldens (`delivery/goldens/`), scripted
  lints (`tests/lints/run-all.sh`), hook unit tests.

### Changed
- **Rebrand**: "Make Opus behave like Fable" → **"Make your model behave like Fable"**;
  badges and descriptions now name Sonnet 5 + Opus 4.8.
- **One report verdict**: `/iterate` and `/full-qa` reports are feeders into the
  conductor's unified report (Evidence column, per-agent cost table, no-silent-caps);
  full-qa's Go-Live verdict maps onto the DoD table instead of standing alone (PRs #5, #9).
- **Root `SKILL.md` (portable mode)** upgraded from descriptions to operational,
  host-agnostic mechanics: the full gates catalog, run-state files, claim rule, and
  degraded verifier protocol — what Cursor/Codex/Copilot users actually run (PR #11).
- **Honest claim narrowed and sourced**: evidence-grounded status reporting suppresses
  the failure modes that bite overnight runs — it does not make a model "more honest"
  in general; the ports/stays table now cites the research and corrects one row
  (honest reporting is prompt-induced on Fable too) (PR #11).
- **Route guard hardened**: authenticated real-Chrome work goes only to
  `/chrome-cdp-control` per-write gates; `/full-qa` autonomous mode is for test
  environments only (PR #6).
- State-location rule stated once: run state lives in `.taskstate/`; `.claude/` is
  reserved for hooks/evals (PR #8).

### Security
- No autonomous write path on authenticated browser sessions, ever (route guard, PR #6).
- Hardened-mode hooks are opt-in, fail-open, logged, and one-line disableable (PR #10).

## [0.1.0] — 2026-06-22

Initial release: the fable-it conductor (autonomous posture, pre-grounding gate,
three coherence guardrails, honest per-criterion report) bundled with `/launch`,
`/iterate`, `/full-qa` and `/chrome-cdp-control`; multi-platform install via the
root `SKILL.md`.

[3.0.1]: https://github.com/DevOtts/fable-it/releases/tag/v3.0.1
[3.0.0]: https://github.com/DevOtts/fable-it/releases/tag/v3.0.0
[2.1.0]: https://github.com/DevOtts/fable-it/releases/tag/v2.1.0
[2.0.0]: https://github.com/DevOtts/fable-it/releases/tag/v2.0.0
[0.1.0]: https://github.com/DevOtts/fable-it/commits/cb1b17a
