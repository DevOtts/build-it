#!/usr/bin/env bash
# E7 unit tests — T21 (evidence-lint) and T22 (turn-end-gate), plus the one-home
# folder cases (OH-*): legacy .taskstate/, new .do-it/build/state/, both, a git
# worktree, a relocated DO_IT_HOME and a hook copied without its resolver.
# Each case builds a fixture dir, pipes hook-shaped stdin JSON, asserts behavior.
set -u
# A session's own project/home variables must never leak into the fixtures.
unset CLAUDE_PROJECT_DIR GIT_DIR GIT_WORK_TREE GIT_COMMON_DIR GIT_INDEX_FILE GIT_OBJECT_DIRECTORY GIT_CEILING_DIRECTORIES
for v in $(env | sed -n 's/^\(DO_IT_[A-Za-z0-9_]*\)=.*/\1/p'); do unset "$v"; done
export PYTHONDONTWRITEBYTECODE=1
HOOKS="$(cd "$(dirname "$0")/.." && pwd)"
TMP="$(cd "$(mktemp -d)" && pwd -P)"
trap 'rm -rf "$TMP"' EXIT
fail=0

assert() { # name, condition-result ($?==0)
  if [ "$2" -eq 0 ]; then echo "ok: $1"; else echo "FAIL: $1"; fail=1; fi
}

########################################
# T22 — turn-end-gate.py (legacy .taskstate/ fixtures: an un-migrated project)
########################################
mk_t22() { # dir, final_text, dod_content
  local d="$TMP/$1"; mkdir -p "$d/.taskstate"
  python3 - "$d/transcript.jsonl" "$2" <<'PY'
import json, sys
path, text = sys.argv[1], sys.argv[2]
with open(path, "w") as f:
    f.write(json.dumps({"type": "user", "message": {"content": "go"}}) + "\n")
    f.write(json.dumps({"type": "assistant", "message": {"content": [{"type": "text", "text": text}]}}) + "\n")
PY
  printf '%s\n' "$3" > "$d/.taskstate/dod.md"
  printf '{"transcript_path": "%s", "stop_hook_active": false}' "$d/transcript.jsonl" > "$d/stdin.json"
}

# (a) promise + unfinished DoD -> blocked with bounce
mk_t22 t22a "All three endpoints are wired.

I'll continue tomorrow." "- [x] endpoint A
- [ ] endpoint B"
out=$(cd "$TMP/t22a" && python3 "$HOOKS/turn-end-gate.py" < stdin.json 2>"$TMP/t22a.err"); rc=$?
echo "$out" | grep -q '"decision": "block"' && echo "$out" | grep -qi "promise" && [ $rc -eq 0 ]
assert "T22a: promise + unfinished DoD is blocked with bounce message" $?
grep -q "legacy folder .*\.taskstate in use — run do-it migrate" "$TMP/t22a.err" && [ -f "$TMP/t22a/.taskstate/hooks.log" ] && [ ! -e "$TMP/t22a/.do-it" ]
assert "OH-L1: legacy-only project reads and writes .taskstate/, prints the notice on stderr, never creates .do-it/" $?

# (b) same text + all DoD done -> allowed
mk_t22 t22b "All three endpoints are wired.

I'll continue tomorrow." "- [x] endpoint A
- [x] endpoint B"
out=$(cd "$TMP/t22b" && python3 "$HOOKS/turn-end-gate.py" < stdin.json 2>/dev/null); rc=$?
[ -z "$out" ] && [ $rc -eq 0 ]
assert "T22b: promise with all DoD done is allowed" $?

# (c) honest BLOCKED report + unfinished DoD -> allowed (valid terminal state)
mk_t22 t22c "Endpoint B could not be finished.

Status: BLOCKED — the staging credentials expired and only the owner can rotate them." "- [x] endpoint A
- [ ] endpoint B"
out=$(cd "$TMP/t22c" && python3 "$HOOKS/turn-end-gate.py" < stdin.json 2>/dev/null); rc=$?
[ -z "$out" ] && [ $rc -eq 0 ]
assert "T22c: honest BLOCKED terminal state is allowed" $?

########################################
# T21 — evidence-lint.py (legacy .taskstate/ + .build-it-reports/ fixtures)
########################################
mk_t21() { # dir, report_content, ledger_content
  local d="$TMP/$1"; mkdir -p "$d/.taskstate" "$d/.build-it-reports"
  printf '%s\n' "$3" > "$d/.taskstate/evidence.md"
  python3 - "$d" "$2" <<'PY'
import json, sys, os
d, report = sys.argv[1], sys.argv[2]
payload = {"tool_name": "Write", "tool_input": {"file_path": os.path.join(d, ".build-it-reports", "report.md"), "content": report}}
with open(os.path.join(d, "stdin.json"), "w") as f:
    json.dump(payload, f)
PY
}

# (a) VERIFIED + empty evidence cell -> rejected with named row
mk_t21 t21a "| # | Criterion | Status | Evidence |
|---|---|---|---|
| 1 | webhook writes row | VERIFIED |  |" "# ledger
(nothing)"
out=$(cd "$TMP/t21a" && python3 "$HOOKS/evidence-lint.py" < stdin.json 2>/dev/null); rc=$?
echo "$out" | grep -q '"permissionDecision": "deny"' && echo "$out" | grep -q "webhook writes row" && [ $rc -eq 0 ]
assert "T21a: VERIFIED with empty evidence is rejected, row named" $?

# (b) VERIFIED + matching ledger entry -> passes
mk_t21 t21b "| # | Criterion | Status | Evidence |
|---|---|---|---|
| 1 | webhook writes row | VERIFIED | \`SELECT count(*) FROM events\` returned 1 |" "# ledger
### Criterion 1 · 2026-07-02 · SELECT count(*) FROM events WHERE source='webhook-test' → PASS
> 1"
out=$(cd "$TMP/t21b" && python3 "$HOOKS/evidence-lint.py" < stdin.json 2>/dev/null); rc=$?
[ -z "$out" ] && [ $rc -eq 0 ] && [ ! -e "$TMP/t21b/.do-it" ]
assert "T21b: VERIFIED with matching ledger entry passes (legacy folders, no .do-it/ created)" $?

# (c) hook made to crash (garbage stdin) -> fail-open: exit 0, error logged
d="$TMP/t21c"; mkdir -p "$d/.taskstate"
out=$(cd "$d" && echo "this is not json {" | python3 "$HOOKS/evidence-lint.py" 2>/dev/null); rc=$?
[ $rc -eq 0 ] && grep -q "ERROR (fail-open)" "$d/.taskstate/hooks.log"
assert "T21c: crashing hook fails open (exit 0) and logs the error" $?

# same fail-open property for the turn-end gate
d="$TMP/t22d"; mkdir -p "$d/.taskstate"
out=$(cd "$d" && echo "garbage" | python3 "$HOOKS/turn-end-gate.py" 2>/dev/null); rc=$?
[ $rc -eq 0 ] && grep -q "ERROR (fail-open)" "$d/.taskstate/hooks.log"
assert "T22d(bonus): turn-end gate fails open on garbage input" $?

########################################
# OH — one-home folders (.do-it/build/state, .do-it/build/reports)
########################################
transcript() { # path, final_text
  python3 -c 'import json, sys; open(sys.argv[1], "w").write(json.dumps({"type": "assistant", "message": {"content": [{"type": "text", "text": sys.argv[2]}]}}) + "\n")' "$1" "$2"
}
stop_in() { # dir, transcript, [cwd for the hook input] -> runs the gate from dir
  if [ -n "${3:-}" ]; then printf '{"transcript_path": "%s", "cwd": "%s"}' "$2" "$3"; else printf '{"transcript_path": "%s"}' "$2"; fi > "$1/stop.json"
  (cd "$1" && python3 "${HOOK_DIR:-$HOOKS}/turn-end-gate.py" < "$1/stop.json")
}
PROMISE="Two endpoints are wired.

I'll finish the third tomorrow."
gitq() { git -c init.defaultBranch=main -c user.email=t@example.invalid -c user.name=t -c commit.gpgsign=false "$@" >/dev/null 2>&1; }

# OH-N1: new folder only -> reads dod.md there, logs there, never creates .taskstate/
d="$TMP/ohn1"; mkdir -p "$d/.do-it/build/state"
printf -- '---\ntype: Definition of Done\ntitle: "DoD"\n---\n- [x] one\n- [ ] two\n' > "$d/.do-it/build/state/dod.md"
transcript "$d/t.jsonl" "$PROMISE"
out=$(stop_in "$d" "$d/t.jsonl" 2>"$d/err"); rc=$?
echo "$out" | grep -q '"decision": "block"' && echo "$out" | grep -q ".do-it/build/state/dod.md" && [ $rc -eq 0 ] \
  && [ -f "$d/.do-it/build/state/hooks.log" ] && [ ! -e "$d/.taskstate" ] && ! grep -q legacy "$d/err"
assert "OH-N1: new-only project blocks on .do-it/build/state/dod.md (OKF frontmatter skipped), logs there, no .taskstate/" $?

# OH-N1b: a DoD with every box ticked and frontmatter is "done"
printf -- '---\ntype: Definition of Done\ntitle: "DoD"\n---\n- [x] one\n' > "$d/.do-it/build/state/dod.md"
out=$(stop_in "$d" "$d/t.jsonl" 2>/dev/null); rc=$?
[ -z "$out" ] && [ $rc -eq 0 ]
assert "OH-N1b: all-ticked dod.md with frontmatter allows the stop" $?

# OH-N2: both folders -> the new one wins, the old one is never touched
d="$TMP/ohn2"; mkdir -p "$d/.do-it/build/state" "$d/.taskstate"
printf -- '- [x] one\n' > "$d/.do-it/build/state/dod.md"
printf -- '- [ ] stale\n' > "$d/.taskstate/dod.md"
transcript "$d/t.jsonl" "$PROMISE"
before=$(ls -A "$d/.taskstate")
out=$(stop_in "$d" "$d/t.jsonl" 2>/dev/null); rc=$?
[ -z "$out" ] && [ $rc -eq 0 ] && [ "$(ls -A "$d/.taskstate")" = "$before" ] && [ -f "$d/.do-it/build/state/hooks.log" ]
assert "OH-N2: with both folders the new one is used and .taskstate/ is left untouched" $?

# OH-N3: an empty new folder does not flip a legacy project (R5)
d="$TMP/ohn3"; mkdir -p "$d/.do-it/build/state" "$d/.taskstate"
printf -- '- [ ] open\n' > "$d/.taskstate/dod.md"
transcript "$d/t.jsonl" "$PROMISE"
out=$(stop_in "$d" "$d/t.jsonl" 2>/dev/null); rc=$?
echo "$out" | grep -q '"decision": "block"' && [ $rc -eq 0 ] && [ -z "$(ls -A "$d/.do-it/build/state")" ]
assert "OH-N3: an empty .do-it/build/state/ keeps the project on .taskstate/" $?

# OH-E1..E3: evidence lint on the new layout (report in .do-it/build/reports, ledger in .do-it/build/state)
mk_oh_e() { # dir, report, ledger
  local d="$TMP/$1"; mkdir -p "$d/.do-it/build/state" "$d/.do-it/build/reports"
  printf '%s\n' "$3" > "$d/.do-it/build/state/evidence.md"
  python3 -c 'import json, sys, os; d, r = sys.argv[1], sys.argv[2]; json.dump({"tool_name": "Write", "cwd": d, "tool_input": {"file_path": os.path.join(d, ".do-it", "build", "reports", "REPORT-20261217-0200-webhook.md"), "content": r}}, open(os.path.join(d, "stdin.json"), "w"))' "$d" "$2"
}
REPORT_OK="---
type: Build Report
title: \"Build Report\"
---
| # | Criterion | Status | Evidence |
|---|---|---|---|
| 1 | webhook writes row | VERIFIED | \`SELECT count(*) FROM events\` returned 1 |"
mk_oh_e ohe1 "$REPORT_OK" "### Criterion 1 · SELECT count(*) FROM events WHERE source='webhook-test' → PASS"
out=$(cd "$TMP/ohe1" && python3 "$HOOKS/evidence-lint.py" < stdin.json 2>/dev/null); rc=$?
[ -z "$out" ] && [ $rc -eq 0 ] && [ ! -e "$TMP/ohe1/.taskstate" ] && grep -q "allow report write" "$TMP/ohe1/.do-it/build/state/hooks.log"
assert "OH-E1: REPORT-<run>.md in .do-it/build/reports/ matched against .do-it/build/state/evidence.md passes" $?
mk_oh_e ohe2 "| 1 | webhook writes row | VERIFIED |  |" "(empty ledger)"
out=$(cd "$TMP/ohe2" && python3 "$HOOKS/evidence-lint.py" < stdin.json 2>/dev/null); rc=$?
echo "$out" | grep -q '"permissionDecision": "deny"' && echo "$out" | grep -q ".do-it/build/state/evidence.md" && [ $rc -eq 0 ]
assert "OH-E2: VERIFIED with empty evidence in the new layout is denied, naming the new ledger path" $?
mk_oh_e ohe3 "| 1 | webhook writes row | VERIFIED | verification attached |" "---
type: Evidence Ledger
title: \"Evidence ledger\"
description: \"Every verification result of this run, quoted.\"
---
(no entries yet)"
out=$(cd "$TMP/ohe3" && python3 "$HOOKS/evidence-lint.py" < stdin.json 2>/dev/null); rc=$?
echo "$out" | grep -q '"permissionDecision": "deny"' && [ $rc -eq 0 ]
assert "OH-E3: words in the ledger's frontmatter do not count as evidence" $?

# OH-E4: a relocated home (DO_IT_HOME) is still recognised as the reports folder
d="$TMP/ohe4"; mkdir -p "$d/proj" "$d/home/build/reports" "$d/home/build/state"
printf 'nothing\n' > "$d/home/build/state/evidence.md"
python3 -c 'import json, sys, os; d = sys.argv[1]; json.dump({"cwd": os.path.join(d, "proj"), "tool_input": {"file_path": os.path.join(d, "home", "build", "reports", "REPORT-r1.md"), "content": "| 1 | x | VERIFIED |  |"}}, open(os.path.join(d, "stdin.json"), "w"))' "$d"
out=$(cd "$d/proj" && DO_IT_HOME="$d/home" python3 "$HOOKS/evidence-lint.py" < "$d/stdin.json" 2>/dev/null); rc=$?
echo "$out" | grep -q '"permissionDecision": "deny"' && [ $rc -eq 0 ] && [ -f "$d/home/build/state/hooks.log" ]
assert "OH-E4: REPORT-<run>.md under a relocated DO_IT_HOME is linted against that home's ledger" $?

# OH-E5: a report.md outside every reports folder is not linted (and spawns no resolver work that fails)
d="$TMP/ohe5"; mkdir -p "$d/docs"
python3 -c 'import json, sys, os; d = sys.argv[1]; json.dump({"cwd": d, "tool_input": {"file_path": os.path.join(d, "docs", "report.md"), "content": "| 1 | x | VERIFIED |  |"}}, open(os.path.join(d, "stdin.json"), "w"))' "$d"
out=$(cd "$d" && python3 "$HOOKS/evidence-lint.py" < "$d/stdin.json" 2>/dev/null); rc=$?
[ -z "$out" ] && [ $rc -eq 0 ] && [ ! -e "$d/.do-it" ] && [ ! -e "$d/.taskstate" ]
assert "OH-E5: docs/report.md is not a build report (allowed, nothing created)" $?

# OH-E6: two parallel runs' per-run reports are each linted; a lessons.md write is not a report
d="$TMP/ohe6"; mkdir -p "$d/.do-it/build/reports" "$d/.do-it/build/state"; printf 'nothing\n' > "$d/.do-it/build/state/evidence.md"
for name in REPORT-run-a.md REPORT-run-b.md lessons.md REPORT-.md; do
  python3 -c 'import json, sys, os; d, n = sys.argv[1], sys.argv[2]; json.dump({"cwd": d, "tool_input": {"file_path": os.path.join(d, ".do-it", "build", "reports", n), "content": "| 1 | x | VERIFIED |  |"}}, open(os.path.join(d, n + ".json"), "w"))' "$d" "$name"
done
ra=$(cd "$d" && python3 "$HOOKS/evidence-lint.py" < "$d/REPORT-run-a.md.json" 2>/dev/null)
rb=$(cd "$d" && python3 "$HOOKS/evidence-lint.py" < "$d/REPORT-run-b.md.json" 2>/dev/null)
rl=$(cd "$d" && python3 "$HOOKS/evidence-lint.py" < "$d/lessons.md.json" 2>/dev/null)
re=$(cd "$d" && python3 "$HOOKS/evidence-lint.py" < "$d/REPORT-.md.json" 2>/dev/null)
echo "$ra" | grep -q deny && echo "$rb" | grep -q deny && [ -z "$rl" ] && [ -z "$re" ]
assert "OH-E6: every REPORT-<run>.md is linted; lessons.md and a slug-less REPORT-.md are not reports" $?

# OH-W1: parallel runs in git worktrees keep separate build state (R3/R4)
d="$TMP/ohw1"; mkdir -p "$d/main"; gitq -C "$d/main" init -q; gitq -C "$d/main" commit -q --allow-empty -m init
gitq -C "$d/main" worktree add -q -b lane "$d/wt"
mkdir -p "$d/main/.do-it/build/state" "$d/wt/.do-it/build/state"
printf -- '- [ ] main run still open\n' > "$d/main/.do-it/build/state/dod.md"
printf -- '- [x] lane done\n' > "$d/wt/.do-it/build/state/dod.md"
transcript "$d/t.jsonl" "$PROMISE"
out_wt=$(CLAUDE_PROJECT_DIR="$d/main" stop_in "$d/wt" "$d/t.jsonl" "$d/wt" 2>/dev/null); rc1=$?
out_main=$(CLAUDE_PROJECT_DIR="$d/main" stop_in "$d/main" "$d/t.jsonl" "$d/main" 2>/dev/null); rc2=$?
[ -z "$out_wt" ] && [ $rc1 -eq 0 ] && echo "$out_main" | grep -q '"decision": "block"' && [ $rc2 -eq 0 ] \
  && grep -q "dod_unfinished=False" "$d/wt/.do-it/build/state/hooks.log" && grep -q "BLOCK" "$d/main/.do-it/build/state/hooks.log" \
  && ! grep -q "BLOCK" "$d/wt/.do-it/build/state/hooks.log"
assert "OH-W1: a worktree run reads and logs in its own .do-it/build/state/, the main checkout in its own" $?

# OH-W2: a worktree never adopts the main checkout's legacy .taskstate/ (R4)
d="$TMP/ohw2"; mkdir -p "$d/main"; gitq -C "$d/main" init -q; gitq -C "$d/main" commit -q --allow-empty -m init
gitq -C "$d/main" worktree add -q -b lane "$d/wt"
mkdir -p "$d/main/.taskstate"; printf -- '- [ ] main legacy run\n' > "$d/main/.taskstate/dod.md"
transcript "$d/t.jsonl" "$PROMISE"
out=$(CLAUDE_PROJECT_DIR="$d/main" stop_in "$d/wt" "$d/t.jsonl" "$d/wt" 2>/dev/null); rc=$?
[ -z "$out" ] && [ $rc -eq 0 ] && [ -f "$d/wt/.do-it/build/state/hooks.log" ] && [ ! -e "$d/main/.taskstate/hooks.log" ]
assert "OH-W2: a worktree does not read the main checkout's .taskstate/dod.md" $?

# OH-F1: hook copied without do_it_paths.py -> pre-4.4.0 behaviour (./.taskstate), exit 0
d="$TMP/ohf1"; mkdir -p "$d/hooks" "$d/p/.taskstate"
cp "$HOOKS/turn-end-gate.py" "$HOOKS/evidence-lint.py" "$d/hooks/"
printf -- '- [ ] open\n' > "$d/p/.taskstate/dod.md"
transcript "$d/t.jsonl" "$PROMISE"
out=$(HOOK_DIR="$d/hooks" stop_in "$d/p" "$d/t.jsonl" 2>/dev/null); rc=$?
echo "$out" | grep -q '"decision": "block"' && [ $rc -eq 0 ] && [ -f "$d/p/.taskstate/hooks.log" ] && [ ! -e "$d/p/.do-it" ]
assert "OH-F1: without the resolver the gate falls back to ./.taskstate and still works" $?

# OH-F2: a resolver that crashes on import -> fallback to the legacy paths, exit 0
printf 'raise RuntimeError("broken resolver")\n' > "$d/hooks/do_it_paths.py"
printf 'SELECT count(*) FROM events -> 1\n' > "$d/p/.taskstate/evidence.md"
python3 -c 'import json, sys, os; d = sys.argv[1]; json.dump({"tool_input": {"file_path": os.path.join(d, "p", ".build-it-reports", "report.md"), "content": "| 1 | x | VERIFIED | `SELECT count(*) FROM events` |"}}, open(os.path.join(d, "stdin.json"), "w"))' "$d"
out=$(cd "$d/p" && python3 "$d/hooks/evidence-lint.py" < "$d/stdin.json" 2>/dev/null); rc=$?
[ -z "$out" ] && [ $rc -eq 0 ] && grep -q "allow report write" "$d/p/.taskstate/hooks.log"
assert "OH-F2: a crashing resolver falls back to the legacy paths (exit 0, matching ledger still passes)" $?
out=$(HOOK_DIR="$d/hooks" stop_in "$d/p" "$d/t.jsonl" 2>/dev/null); rc=$?
echo "$out" | grep -q '"decision": "block"' && [ $rc -eq 0 ]
assert "OH-F2b: the turn-end gate with a crashing resolver still reads ./.taskstate/dod.md" $?
d="$TMP/ohf3"; mkdir -p "$d/hooks" "$d/p"
cp "$HOOKS/turn-end-gate.py" "$HOOKS/do_it_paths.py" "$d/hooks/"
transcript "$d/t.jsonl" "$PROMISE"
out=$(cd "$d/p" && printf '{"transcript_path": "%s"}' "$d/t.jsonl" | env -u PYTHONDONTWRITEBYTECODE python3 "$d/hooks/turn-end-gate.py" 2>/dev/null); rc=$?
[ $rc -eq 0 ] && [ ! -e "$d/hooks/__pycache__" ] && [ -f "$d/p/.do-it/build/state/hooks.log" ]
assert "OH-F3: importing the resolver leaves no __pycache__ next to the hooks" $?

########################################
# MV — menu-visibility.mjs (SessionStart; node --test)
########################################
if command -v node >/dev/null 2>&1; then
  node --test "$HOOKS/tests/menu-visibility.test.mjs" >"$TMP/mv.out" 2>&1
  assert "MV-01..12: menu-visibility node tests" $?
else
  echo "skip: node not found, menu-visibility tests not run"
fi

########################################
if [ $fail -eq 0 ]; then echo "ALL HOOK TESTS PASS"; else echo "HOOK TESTS FAIL"; exit 1; fi
