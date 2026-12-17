#!/usr/bin/env python3
"""build-it hardened mode — turn-end gate (Claude Code Stop hook).

Blocks ending a turn whose final paragraph is a promise/plan pattern while
dod.md in the build state folder still shows unfinished DoD criteria. BLOCKED
is a valid terminal state, not a promise. Fail-open: any script error allows the
stop and logs to hooks.log in the same folder. One-line disable:
BUILD_IT_HOOKS_DISABLED=1 (legacy FABLE_IT_HOOKS_DISABLED=1 also honored).

The build state folder is resolved by the vendored do_it_paths.py (one-home
CONTRACT): .do-it/build/state/ of the current checkout, or the old .taskstate/
while a project has not run `do-it migrate`. If the resolver is missing or
fails, the hook falls back to ./.taskstate (the pre-4.4.0 behaviour).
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

PROMISE_PATTERNS = [
    r"\bI['’]ll\b",
    r"\bI will\b",
    r"\bnext,? I( am going to| will|['’]ll)\b",
    r"\blet me know when\b",
    r"\bI['’]m going to\b",
    r"\btomorrow\b",
    r"\bnext steps?\b",
]

LEGACY_STATE = ".taskstate"  # pre-4.4.0 location, used only when the resolver is unavailable
_CTX = {"cwd": None, "state": None}


def _in_git_checkout(d):
    """True when d is inside a git checkout (a .git folder or file at d or above)."""
    d = os.path.abspath(d)
    while True:
        if os.path.exists(os.path.join(d, ".git")):
            return True
        parent = os.path.dirname(d)
        if parent == d:
            return False
        d = parent


def _anchor():
    """cwd = the hook input's cwd (else the process cwd); env = the environment the resolver reads.
    The host's project dir is handed on as DO_IT_PROJECT_DIR (never as the explicit project option:
    that would bypass A5, so a session opened at a plain parent folder could not follow cwd into a
    repository), and only when it is a git checkout. An already-set DO_IT_PROJECT_DIR is left alone."""
    cwd = _CTX["cwd"] or os.getcwd()
    env = dict(os.environ)
    host = env.get("CLAUDE_PROJECT_DIR")
    if not env.get("DO_IT_PROJECT_DIR") and host and _in_git_checkout(host):
        env["DO_IT_PROJECT_DIR"] = host
    return cwd, env


def state_dir():
    """The ONE build state folder (new or legacy, never split). Memoized per invocation."""
    if _CTX["state"] is None:
        try:
            import do_it_paths
            cwd, env = _anchor()
            r = do_it_paths.stage_dir_active("build", cwd=cwd, kind="state", env=env)
            notice = do_it_paths.stage_notice(r)
            if notice:
                sys.stderr.write(notice + "\n")
            _CTX["state"] = r["dir"]
        except Exception:
            _CTX["state"] = LEGACY_STATE
    return _CTX["state"]


def strip_frontmatter(text):
    """Drop a leading OKF frontmatter block so its keys never count as content."""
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
            f.write("%s [turn-end-gate] %s\n" % (datetime.now(timezone.utc).isoformat(), msg))
    except Exception:
        pass


def last_assistant_text(transcript_path):
    text = None
    with open(transcript_path) as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            try:
                entry = json.loads(line)
            except ValueError:
                continue
            if entry.get("type") != "assistant":
                continue
            msg = entry.get("message", {})
            content = msg.get("content")
            if isinstance(content, str):
                text = content
            elif isinstance(content, list):
                parts = [b.get("text", "") for b in content if isinstance(b, dict) and b.get("type") == "text"]
                if parts:
                    text = "\n".join(parts)
    return text or ""


def dod_unfinished():
    """DoD state per the hardened-mode convention: dod.md in the build state folder
    is a checkbox list, one line per criterion (after an optional OKF frontmatter
    block). Missing file -> unknown -> fail-open."""
    path = os.path.join(state_dir(), "dod.md")
    if not os.path.exists(path):
        return False
    with open(path) as f:
        return "- [ ]" in strip_frontmatter(f.read())


def main():
    if os.environ.get("BUILD_IT_HOOKS_DISABLED") == "1" or os.environ.get("FABLE_IT_HOOKS_DISABLED") == "1":
        return
    data = json.load(sys.stdin)
    if isinstance(data.get("cwd"), str) and data["cwd"]:
        _CTX["cwd"] = data["cwd"]
    if data.get("stop_hook_active"):
        return  # never loop on our own bounce
    text = last_assistant_text(data["transcript_path"])
    if not text:
        return
    last_para = [p for p in re.split(r"\n\s*\n", text.strip()) if p.strip()][-1]
    if re.search(r"\bBLOCKED\b", last_para):
        log("allow: final paragraph reports BLOCKED (honest terminal state)")
        return
    is_promise = any(re.search(p, last_para, re.IGNORECASE) for p in PROMISE_PATTERNS)
    if is_promise and dod_unfinished():
        reason = (
            "Turn-end gate (build-it hardened mode): the final paragraph is a "
            "promise/plan but %s shows unfinished DoD criteria. "
            "Execute the promised work now with tool calls, or report BLOCKED "
            "with the reason. Never end a turn on a promise." % os.path.join(state_dir(), "dod.md")
        )
        log("BLOCK: promise pattern in final paragraph + unfinished DoD")
        print(json.dumps({"decision": "block", "reason": reason}))
        return
    log("allow: promise=%s dod_unfinished=%s" % (is_promise, dod_unfinished()))


if __name__ == "__main__":
    try:
        main()
        sys.exit(0)
    except Exception as e:  # fail-open: never brick a run
        log("ERROR (fail-open): %r" % e)
        sys.exit(0)
