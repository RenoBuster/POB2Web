#!/usr/bin/env python3
"""Asks the calculation engine directly, without server or page. The quickest way to measure something.

On the command line, a method and its parameters, as many as you like. They share one build:

    python web/scripts/engine.py build.new '{"classId": 1, "level": 90}' build.summary
    python web/scripts/engine.py --build web/presets/raging-swarm-lich.xml army.get
    python web/scripts/engine.py --build my.xml tree.dealloc '{"nodeId": 47420}' build.summary --only output.TotalEHP,output.ArmyDPS
    python web/scripts/engine.py --build my.xml --save changed.xml skills.updateGem '{"group": 1, "gem": 1, "note": "Cast this first."}' --only ok

From Python:

    import sys; sys.path.insert(0, "web/scripts")
    from engine import run, with_build
    results = run([("build.new", {"classId": 1, "level": 90}), ("build.summary", {})])
    summary = with_build(open("my.xml", encoding="utf-8").read(), [("build.summary", {})])[0]

Every call of run() starts a fresh engine (about three seconds) and forgets everything afterwards. So
run calls that belong together in one go, and independent ones in parallel threads.

The Lua files under web/engine are read from disk, so a change there counts at once. The engine itself
comes from the image: pob2-web:check (whatever check.sh built last), otherwise pob2-web:latest. `sys.info`
says which version answers. To be sure of it, set POB_UPSTREAM_DIR.

On Windows use Git Bash: PowerShell takes the quotes out of the parameters.

Settings (environment):
    POB_IMAGE          image to use
    POB_UPSTREAM_DIR   a checkout of PathOfBuilding-PoE2 to use instead of the one in the image
    POB_ENGINE_CMD     a whole command that starts a worker somewhere else, over ssh for example
"""
import json
import os
import subprocess
import sys
from pathlib import Path

WEB = Path(__file__).resolve().parent.parent


def _image():
    if os.environ.get("POB_IMAGE"):
        return os.environ["POB_IMAGE"]
    for name in ("pob2-web:check", "pob2-web:latest"):
        if subprocess.run(["docker", "image", "inspect", name], capture_output=True).returncode == 0:
            return name
    sys.exit("No image yet. Build one first: bash web/scripts/check.sh")


def _command():
    if os.environ.get("POB_ENGINE_CMD"):
        return os.environ["POB_ENGINE_CMD"], True
    command = ["docker", "run", "--rm", "-i", "-e", "HOME=/tmp", "-e", "LUA_PATH=../runtime/lua/?.lua;../runtime/lua/?/init.lua;;", "-e", "POB_ENGINE_PATH=../web/engine", "-e", f"POB_VARIANT={os.environ.get('POB_VARIANT', '')}", "-v", f"{WEB / 'engine'}:/app/web/engine:ro"]
    if os.environ.get("POB_UPSTREAM_DIR"):
        upstream = Path(os.environ["POB_UPSTREAM_DIR"]).resolve()
        for part in ("src", "runtime/lua", "manifest.xml"):
            command += ["-v", f"{upstream / part}:/app/{part}:ro"]
    return command + ["-w", "/app/src", _image(), "luajit", "../web/engine/worker.lua"], False


def run(calls):
    """Runs [(method, params), ...] one after another on one engine and returns their results.
    A call that failed returns {"message": ..., "code": ...} in its place."""
    lines = [json.dumps({"id": number, "method": method, "params": params or {}}) for number, (method, params) in enumerate(calls, 1)]
    command, shell = _command()
    done = subprocess.run(command, shell=shell, input="\n".join(lines) + "\n", capture_output=True, text=True, encoding="utf-8")
    answers = {}
    for line in done.stdout.splitlines():
        answer = json.loads(line)
        if answer.get("id"):
            answers[answer["id"]] = answer.get("result", answer.get("error"))
    if not answers:
        # What it printed while starting is not the reason.
        reason = done.stderr[done.stderr.rfind("luajit:"):] if "luajit:" in done.stderr else done.stderr
        raise RuntimeError("The engine did not answer. " + reason[-1500:].strip())
    return [answers.get(number) for number in range(1, len(calls) + 1)]


def with_build(xml, calls):
    """The same for a build that is loaded first. Its own result is left out."""
    return run([("build.loadXml", {"xml": xml, "name": "engine.py"}), *calls])[1:]


def _pick(value, path):
    for key in path.split("."):
        value = value.get(key) if isinstance(value, dict) else value[int(key)] if isinstance(value, list) else None
    return value


def main(arguments):
    sys.stdout.reconfigure(encoding="utf-8")
    if not arguments or arguments[0] in ("-h", "--help"):
        return print(__doc__)
    xml, only, save, calls = None, None, None, []
    while arguments:
        word = arguments.pop(0)
        if word == "--build":
            xml = Path(arguments.pop(0)).read_text(encoding="utf-8")
        elif word == "--only":
            only = arguments.pop(0).split(",")
        elif word == "--save":
            save = arguments.pop(0)
        elif word.startswith("{"):
            calls[-1] = (calls[-1][0], json.loads(word))
        else:
            calls.append((word, {}))
    if save:
        calls.append(("build.saveXml", {}))
    results = with_build(xml, calls) if xml else run(calls)
    if save:
        calls.pop()
        failed = [f"{method}: {result['message']}" for (method, _), result in zip(calls, results) if isinstance(result, dict) and result.get("message") and result.get("code")]
        saved = results.pop()
        if failed or "xml" not in saved:
            sys.exit("Nothing was saved. " + "; ".join(failed or [saved.get("message", "")]))
        Path(save).write_text(saved["xml"], encoding="utf-8", newline="\n")
    for (method, _), result in zip(calls, results):
        if only and isinstance(result, dict) and not result.get("message"):
            result = {path: _pick(result, path) for path in only if _pick(result, path) is not None}
            if not result:
                continue
        print(f"# {method}")
        print(json.dumps(result, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main(sys.argv[1:])
