#!/usr/bin/env python3
"""build-it hardened mode — evidence lint (Claude Code PreToolUse hook on Write|Edit).

When the final report (REPORT-<run-slug>.md in the build reports folder; the
pre-4.4.0 single report.md is still recognised) is written,
rejects any DoD row marked VERIFIED whose evidence cell is empty or has no
matching entry in evidence.md in the build state folder. Fail-open: any script
error allows the write and logs to hooks.log in the build state folder.
One-line disable: BUILD_IT_HOOKS_DISABLED=1 (legacy FABLE_IT_HOOKS_DISABLED=1 also honored).

Folders are resolved by the vendored do_it_paths.py (one-home CONTRACT):
.do-it/build/state/ of the current checkout and .do-it/build/reports/, or the
old .taskstate/ and .build-it-reports/ while a project has not run
`do-it migrate`. If the resolver is missing or fails, the hook falls back to
./.taskstate and the ".build-it-reports" path test (the pre-4.4.0 behaviour).
"""
import json
import os
import re
import sys
from datetime import datetime, timezone

sys.dont_write_bytecode = True
_HERE = os.path.dirname(os.path.abspath(__file__))
if _HERE not in sys.path:
    sys.path.insert(0, _HERE)

LEGACY_STATE = ".taskstate"  # pre-4.4.0 location, used only when the resolver is unavailable
# Path parts that name a build reports folder: the new one and the legacy writable one.
REPORT_DIR_PARTS = [os.path.join(".do-it", "build", "reports"), ".build-it-reports"]  # new, legacy
_CTX = {"cwd": None, "state": None}


def _anchor():
    """cwd = the hook input's cwd (else the process cwd); project = the host's project dir,
    unless DO_IT_PROJECT_DIR is set (the resolver reads that one itself)."""
    cwd = _CTX["cwd"] or os.getcwd()
    project = None
    if not os.environ.get("DO_IT_PROJECT_DIR") and os.environ.get("CLAUDE_PROJECT_DIR"):
        project = os.environ["CLAUDE_PROJECT_DIR"]
    return cwd, project


def state_dir():
    """The ONE build state folder (new or legacy, never split). Memoized per invocation."""
    if _CTX["state"] is None:
        try:
            import do_it_paths
            cwd, project = _anchor()
            r = do_it_paths.stage_dir_active("build", cwd=cwd, kind="state", project=project)
            if r["legacy"]:
                sys.stderr.write("legacy folder %s in use — run do-it migrate\n" % r["dir"])
            _CTX["state"] = r["dir"]
        except Exception:
            _CTX["state"] = LEGACY_STATE
    return _CTX["state"]


def reports_dirs():
    """Every folder a build report may be written to: the active one plus the new one.
    Empty when the resolver is unavailable (the path-part test still applies)."""
    try:
        import do_it_paths
        cwd, project = _anchor()
        active = do_it_paths.stage_dir_active("build", cwd=cwd, kind="reports", project=project)["dir"]
        new = do_it_paths.stage_dir("build", cwd=cwd, kind="reports", project=project)
        return [active, new]
    except Exception:
        return []


def strip_frontmatter(text):
    """Drop a leading OKF frontmatter block so its keys never count as evidence."""
    lines = text.split("\n")
    if lines and lines[0].strip() == "---":
        for i in range(1, len(lines)):
            if lines[i].strip() == "---":
                return "\n".join(lines[i + 1:])
    return text


def log(msg):
    try:
        path = os.path.join(state_dir(), "hooks.log")
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "a") as f:
            f.write("%s [evidence-lint] %s\n" % (datetime.now(timezone.utc).isoformat(), msg))
    except Exception:
        pass


def _real(p):
    p = os.path.abspath(p)
    return os.path.realpath(p) if os.path.exists(p) else p


def is_report_name(name):
    """REPORT-<run-slug>.md (one per run, so parallel worktree runs never share a file), or report.md (pre-4.4.0)."""
    return name == "report.md" or (name.startswith("REPORT-") and name.endswith(".md") and len(name) > len("REPORT-.md"))


def is_report_write(file_path):
    # Cheap test first: most writes are not a build report, and those must not spawn git.
    if not is_report_name(os.path.basename(file_path)):
        return False
    if any(part in file_path for part in REPORT_DIR_PARTS):
        return True
    # A relocated home (DO_IT_HOME) or a path spelled another way: compare with the resolved folders.
    target = os.path.join(_CTX["cwd"] or os.getcwd(), file_path) if not os.path.isabs(file_path) else file_path
    parent = _real(os.path.dirname(target))
    return any(parent == _real(d) for d in reports_dirs())


def verified_rows(content):
    """Yield (row_label, evidence_cell) for table rows whose status cell is VERIFIED
    (exactly — IMPLEMENTED-NOT-VERIFIED does not count)."""
    for line in content.splitlines():
        if not line.strip().startswith("|"):
            continue
        cells = [c.strip() for c in line.strip().strip("|").split("|")]
        if len(cells) < 3:
            continue
        if any(c == "VERIFIED" for c in cells):
            yield (" | ".join(cells[:2]), cells[-1])


def has_matching_entry(evidence_cell, ledger_text):
    """A cell matches if some significant fragment of it appears in the ledger."""
    cell = evidence_cell.strip().strip("`").strip()
    if not cell:
        return False
    fragments = re.findall(r"[^,;`\"'()\[\]]{12,}", cell)
    for frag in fragments:
        if frag.strip() and frag.strip() in ledger_text:
            return True
    # fall back: any word of >= 8 chars shared
    return any(w in ledger_text for w in re.findall(r"\S{8,}", cell))


def main():
    if os.environ.get("BUILD_IT_HOOKS_DISABLED") == "1" or os.environ.get("FABLE_IT_HOOKS_DISABLED") == "1":
        return
    data = json.load(sys.stdin)
    if isinstance(data.get("cwd"), str) and data["cwd"]:
        _CTX["cwd"] = data["cwd"]
    tool_input = data.get("tool_input", {})
    file_path = tool_input.get("file_path", "")
    content = tool_input.get("content", "") or tool_input.get("new_string", "")
    if not is_report_write(file_path):
        return
    ledger_path = os.path.join(state_dir(), "evidence.md")
    ledger_text = ""
    if os.path.exists(ledger_path):
        with open(ledger_path) as f:
            ledger_text = strip_frontmatter(f.read())
    bad = []
    for label, cell in verified_rows(content):
        if not cell or not has_matching_entry(cell, ledger_text):
            bad.append(label)
    if bad:
        reason = (
            "Evidence lint (build-it hardened mode): report rejected — these rows "
            "are marked VERIFIED with an empty evidence cell or no matching entry "
            "in %s: %s. VERIFIED is a ledger lookup: append the "
            "real tool result to the ledger, or demote the row to "
            "IMPLEMENTED-NOT-VERIFIED." % (ledger_path, "; ".join(bad))
        )
        log("DENY report write: rows=%s" % bad)
        print(json.dumps({
            "hookSpecificOutput": {
                "hookEventName": "PreToolUse",
                "permissionDecision": "deny",
                "permissionDecisionReason": reason,
            }
        }))
        return
    log("allow report write: all VERIFIED rows matched the ledger")


if __name__ == "__main__":
    try:
        main()
        sys.exit(0)
    except Exception as e:  # fail-open: never brick a run
        log("ERROR (fail-open): %r" % e)
        sys.exit(0)
