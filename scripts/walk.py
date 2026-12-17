#!/usr/bin/env python3
"""Measures a build at many levels on the way to its last one, each with what a character has by then.

    python web/scripts/walk.py web/presets/raging-swarm-lich.xml
    python web/scripts/walk.py my.xml --levels 10,20,30 --json walk.json

The passives come in the order of the guide for the game (guide.make), skill sets and item sets by the
levels in their names, gems as high as the level allows, minions as the Spirit of that level allows.
Quests and supports that come later do not count. See guide.at in engine/api/guide.lua.

What the columns say:
    damage   Army DPS, Combo DPS or the DPS of the main skill, whichever the build goes by
    kills/s  that damage against the life of a normal monster of the same level in the campaign
    hits     how many hits of such a monster the effective hit pool is worth
Compare levels with each other and one version of a build with the next. A dip at a change of sets means
the change comes too early or too late. Absolute values say little: the items of a set are what its
author put there, made for the last of its levels and usually better than what people find.
A build without levels in the names of its sets has one set of gear for the whole way, the one of the
last level. There only the passives and gems of the lower levels mean something, not the damage.
A requirement that is not met is a real finding: the gem or item stays off in the game. The passives may
be one or two levels early: the guide counts quest points by the level of the area, the original by act.

The engine is the one engine.py uses, with the same settings.
"""
import argparse
import json
import re
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from engine import with_build

ITEM_LEVEL = re.compile(r"^(?!.* at gem level ).+ needs character level (\d+) \(")
LEVELS = "3,6,10,14,18,22,26,30,36,42,46,52,58,65,72,80,90"


def walk(xml, steps, level):
    """One level: where the build stands and what it can do there."""
    stand, summary, rules = with_build(xml, [("guide.at", {"level": level, "steps": steps}), ("build.summary", {}), ("build.violations", {})])
    if stand.get("code") or "output" not in (summary or {}):
        raise RuntimeError(f"Level {level}: {stand.get('message') or summary}")
    output = summary["output"]
    stat = next((name for name in ("ArmyDPS", "ComboDPS", "CombinedDPS", "TotalDPS") if output.get(name)), "TotalDPS")
    damage = output.get(stat) or 0
    return {
        **stand, "stat": stat, "damage": damage, "killsPerSecond": damage / stand["monsterLife"], "hits": output["TotalEHP"] / stand["monsterDamage"],
        "life": output.get("Life"), "mana": output.get("Mana"), "manaRegen": output.get("ManaRegenRecovery"), "spiritLeft": output.get("SpiritUnreserved"),
        "resists": [output.get(kind + "Resist") for kind in ("Fire", "Cold", "Lightning")], "attributes": [output.get(name) for name in ("Str", "Dex", "Int")],
        "violations": rules["violations"],
    }


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("build", help="the build as XML")
    parser.add_argument("--levels", default=LEVELS, help="which levels, with commas (default: %(default)s)")
    parser.add_argument("--seconds", type=int, default=120, help="how long the order of the passives may be measured, at most 180")
    parser.add_argument("--threads", type=int, default=4)
    parser.add_argument("--json", help="write everything measured to this file as well")
    options = parser.parse_args()
    xml = Path(options.build).read_text(encoding="utf-8")

    guide = with_build(xml, [("guide.make", {"seconds": options.seconds})])[0]
    if "steps" not in guide:
        sys.exit(f"No order of passives: {guide.get('message')}")
    for note in guide["notes"]:
        print(f"note: {note}")
    steps = [{key: step.get(key) for key in ("kind", "level", "step", "nodeId", "name", "attribute")} for step in guide["steps"] if step["kind"] in ("passive", "ascendancy")]

    print(f"{'level':>5} {'damage':>9} {'kills/s':>8} {'hits':>5} {'life':>6} {'mana':>10} {'Spirit left':>11} {'resists':>12} {'Str/Dex/Int':>13}  sets")
    rows = []
    with ThreadPoolExecutor(options.threads) as pool:
        for row in pool.map(lambda level: walk(xml, steps, level), [int(level) for level in options.levels.split(",")]):
            rows.append(row)
            numbers = lambda values: "/".join(str(round(value or 0)) for value in values)
            mana = f"{round(row['mana'] or 0)}+{round(row['manaRegen'] or 0)}"
            print(f"{row['level']:5} {row['damage']:9.0f} {row['killsPerSecond']:8.1f} {row['hits']:5.0f} {row['life'] or 0:6.0f} {mana:>10} {row['spiritLeft'] or 0:11.0f} {numbers(row['resists']):>12} {numbers(row['attributes']):>13}  {row['skills']} | {row['items']}", flush=True)
            if row["notYet"]:
                print(f"{'':6}not yet: {', '.join(row['notYet'])}")
            # The gear of a set is made for the end of its levels, so this is normal and only counted.
            early = [int(found[1]) for violation in row["violations"] if (found := ITEM_LEVEL.search(violation))]
            if early:
                print(f"{'':6}{len(early)} items need a higher level, up to {max(early)}: the numbers are better than a real character's")
            for violation in row["violations"]:
                if not ITEM_LEVEL.search(violation):
                    print(f"{'':6}against the rules: {violation}")
    if options.json:
        Path(options.json).write_text(json.dumps(rows, ensure_ascii=False, indent=1), encoding="utf-8", newline="\n")


if __name__ == "__main__":
    main()
