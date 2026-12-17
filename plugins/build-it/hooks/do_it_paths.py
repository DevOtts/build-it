"""do-it-paths (Python port): where every *-it stage keeps its files in a project.

One-home CONTRACT sections 2-5. Canonical source: do-it core/paths/do_it_paths.py, port of
do-it-paths.mjs; both pass core/paths/vectors.json. Companions vendor this file BYTE-IDENTICAL.
Python >= 3.9, standard library only, no writes except ensure_dir. Names no host.
"""
import os
import subprocess

DO_IT_PATHS_VERSION = "1.3.0"
DO_IT_STAGES = ["prompt", "plan", "build", "review", "deploy", "conclude", "reconcile"]

DO_IT_LAYOUT = {
    "prompt": {"": {"sub": "prompt", "legacy": []}},
    "plan": {"": {"sub": "plan", "legacy": [".plan-it"]}},
    "build": {
        "": {"sub": "build", "legacy": []},
        "state": {"sub": "build/state", "legacy": [".taskstate"], "checkoutLocal": True},
        "reports": {"sub": "build/reports", "legacy": [".build-it-reports", ".fable-it-reports"], "readOnly": [".fable-it-reports"]},
    },
    "review": {
        "": {"sub": "review", "legacy": []},
        "state": {"sub": "review/state", "legacy": [".review-it"]},
    },
    "deploy": {"": {"sub": "deploy", "legacy": [".deploy-it"]}},
    "conclude": {"": {"sub": "conclude", "legacy": [".conclude-it"]}},
    "reconcile": {"": {"sub": "reconcile", "legacy": []}},
}

DO_IT_OWNED_ENTRIES = {
    "plan": {"names": ["state.json", "SHARED-CONTEXT.md", "SQUAD-BRIEF.md", "brand.json", "archive", "done", "steps"], "suffixes": [".state.json"]},
}


def _realpath(p):
    # Same as the JS port: resolve links when the path exists, else only make it absolute.
    p = os.path.abspath(p)
    if os.path.exists(p):
        return os.path.realpath(p)
    return p


def _env(env):
    return os.environ if env is None else env


def _git(d, env):
    full = dict(os.environ)
    full.update(env)
    try:
        r = subprocess.run(
            ["git", "rev-parse", "--show-toplevel", "--git-common-dir"],
            cwd=d, env=full, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL, universal_newlines=True,
        )
    except Exception:
        return None
    if r.returncode != 0:
        return None
    out = r.stdout.split("\n")
    if len(out) < 2 or not out[0] or not out[1]:
        return None
    top = _realpath(out[0].strip())
    common = _realpath(os.path.join(d, out[1].strip()))
    main = os.path.dirname(common) if os.path.basename(common) == ".git" else top
    return {"top": top, "main": _realpath(main)}


def resolve_project(cwd=None, env=None, project=None):
    """Anchor: explicit project, else DO_IT_PROJECT_DIR, else cwd, else os.getcwd()."""
    env = _env(env)
    c = _realpath(cwd or os.getcwd())
    raw = project or env.get("DO_IT_PROJECT_DIR") or c
    proj = _realpath(os.path.join(c, raw))
    git = _git(proj, env)
    cwd_git = git if c == proj else _git(c, env)
    # Amendment A5: DO_IT_PROJECT_DIR anchors only when cwd is outside git or in the same repository.
    if not project and proj != c and cwd_git and (not git or git["main"] != cwd_git["main"]):
        proj = c
        git = cwd_git
    return {"project": proj, "cwd": c, "git": git, "cwdGit": cwd_git}


def _base(info):
    return info["git"]["main"] if info["git"] else info["project"]


def _home(info, env):
    if env.get("DO_IT_HOME"):
        return _realpath(os.path.join(info["project"], env["DO_IT_HOME"]))
    return os.path.join(_base(info), ".do-it")


def do_it_home(cwd=None, env=None, project=None):
    return _home(resolve_project(cwd, env, project), _env(env))


def _checkout(info):
    if info["git"] and info["cwdGit"] and info["cwdGit"]["main"] == info["git"]["main"]:
        return info["cwdGit"]["top"]
    return info["git"]["top"] if info["git"] else info["project"]


def _entry(stage, kind):
    s = DO_IT_LAYOUT.get(stage)
    if s is None:
        raise ValueError("do-it-paths: unknown stage %r (one of %s)" % (stage, ", ".join(DO_IT_STAGES)))
    e = s.get(kind or "")
    if e is None:
        raise ValueError("do-it-paths: stage %s has no kind %r" % (stage, kind))
    return e


def _join(base, sub):
    return os.path.join(base, *sub.split("/"))


def _stage_dir(info, env, stage, kind):
    e = _entry(stage, kind)
    if e.get("checkoutLocal") and not env.get("DO_IT_HOME"):
        return _join(_checkout(info), ".do-it/" + e["sub"])
    return _join(_home(info, env), e["sub"])


DO_IT_NOTICE_LEGACY = "legacy folder <dir> in use \u2014 run do-it migrate"
DO_IT_NOTICE_NESTED = "sub-project plan folder <dir> in use (do-it migrate leaves nested plan folders in place)"


def _inside(child, parent):
    return child.startswith(parent + os.sep)


def _nested_plan(info):
    """Amendment A4: the nearest .plan-it walking up from cwd, below the project base (or cwd's checkout top)."""
    base = _base(info)
    if _inside(info["cwd"], base):
        stop = base
    else:
        stop = info["cwdGit"]["top"] if info["cwdGit"] else None
    if not stop or not _inside(info["cwd"], stop):
        return None
    d = info["cwd"]
    while _inside(d, stop):
        p = os.path.join(d, ".plan-it")
        if os.path.isdir(p):
            return p
        d = os.path.dirname(d)
    return None


def _legacy(info, stage, kind):
    e = _entry(stage, kind)
    base = _checkout(info) if e.get("checkoutLocal") else _base(info)
    out = [os.path.join(base, n) for n in e["legacy"]]
    if stage == "plan" and not kind:
        nested = _nested_plan(info)
        if nested:
            out.insert(0, nested)
    return out


def stage_dir(stage, cwd=None, env=None, kind=None, project=None):
    return _stage_dir(resolve_project(cwd, env, project), _env(env), stage, kind)


def legacy_dirs(stage, cwd=None, env=None, kind=None, project=None):
    return _legacy(resolve_project(cwd, env, project), stage, kind)


def _in_use(d, stage):
    if not os.path.isdir(d):
        return False
    own = DO_IT_OWNED_ENTRIES.get(stage)

    def mine(n):
        return own is None or n in own["names"] or any(n.endswith(s) for s in own["suffixes"])

    try:
        return any(mine(n) for n in os.listdir(d))
    except OSError:
        return False


def stage_dir_active(stage, cwd=None, env=None, kind=None, project=None):
    """Returns {"dir", "legacy", "readOnly"}; same rule as stageDirActive in the JS port."""
    info = resolve_project(cwd, env, project)
    env = _env(env)
    e = _entry(stage, kind)
    d = _stage_dir(info, env, stage, kind)
    if stage == "plan" and not kind:
        nested = _nested_plan(info)
        if nested:
            return {"dir": nested, "legacy": True, "nested": True, "readOnly": []}
    legacy = _legacy(info, stage, kind)
    ro = e.get("readOnly", [])
    read_only = [p for p in legacy if os.path.basename(p) in ro and os.path.isdir(p) and _realpath(p) != _realpath(d)]
    if _in_use(d, stage):
        return {"dir": d, "legacy": False, "readOnly": read_only}
    for p in legacy:
        if os.path.basename(p) in ro or not os.path.isdir(p):
            continue
        if _realpath(p) == _realpath(d):
            return {"dir": d, "legacy": False, "readOnly": read_only}
        return {"dir": p, "legacy": True, "readOnly": read_only}
    return {"dir": d, "legacy": False, "readOnly": read_only}


def stage_notice(active):
    if not active or not active.get("legacy"):
        return None
    return (DO_IT_NOTICE_NESTED if active.get("nested") else DO_IT_NOTICE_LEGACY).replace("<dir>", active["dir"])


def held_lock(stage, file, cwd=None, env=None, kind=None, project=None):
    info = resolve_project(cwd, env, project)
    dirs = [_stage_dir(info, _env(env), stage, kind)] + _legacy(info, stage, kind)
    for d in dirs:
        p = os.path.join(d, file)
        if os.path.lexists(p):
            return p
    return None


def ledger_dir(cwd=None, env=None, project=None):
    return os.path.join(_base(resolve_project(cwd, env, project)), ".agents", "history")


def ensure_dir(d):
    os.makedirs(d, exist_ok=True)
    return d
