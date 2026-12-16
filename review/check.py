"""Reviews an unreleased engine version.

    python check.py <release.json> <dev.json> <dev with corrections.json> <claims.json>

Answers three questions with numbers:
  1. Does the data say what the patch notes say?          (claims.json, numbers only)
  2. What had an effect in the release and has none now?  (renamed stats, reworded modifiers)
  3. How much of that do our corrections in engine/changes/reviewed.lua bring back?
"""
import collections
import json
import re
import sys

sys.stdout.reconfigure(encoding="utf-8")
release, dev, fixed, claims = (json.load(open(path, encoding="utf-8")) for path in sys.argv[1:5])

# Stats that only steer animation, display or targeting. They never change a number.
NOISE = re.compile(
    r"skill_cannot|quality_display|visual|variation|display|triggered_by|is_area_damage|base_is_projectile|^is_|random_angle|angle_tolerance|queue_time|override|pullback"
    r"|use_time|attack_time|maximum_action|can_perform|dash|facing|action|totem_art|console|travel|placement|turn_|wieldable|aiming|contact_|_distance|art_|pathfind|melee_range|standard_scaling|spell_m..imum_base"
)


def values(data, claim):
    skill = data["skills"].get(claim["skill"])
    if not skill:
        return None
    key = claim["key"]
    if key == "castTime":
        return {0: skill.get("castTime")}
    if "set" not in claim:
        return {row["level"]: row["values"].get(key, 0) for row in skill["levels"]}
    found = {}
    for part in sorted(skill["sets"], key=lambda part: part["label"] != claim["set"]):
        table = {level: value for stat, level, value in part["tables"] if stat == key}
        const = part["const"] if isinstance(part["const"], dict) else {}
        if key in const:
            table = {0: const[key]}
        if table and not found:
            found = table
    return found


def holds(claim, data):
    table = values(data, claim)
    if not table:
        return None
    for level, _, new in claim["points"]:
        value = table.get(level, table.get(0, table.get(1)))
        # Damage tables are rounded, and a "minimum" is derived from the ratio of the maximum.
        slack = 1.01 if "base_" in claim["key"] and "damage" in claim["key"] else 0.006
        if value is None or abs(abs(value) - abs(new)) > max(slack, abs(new) * 0.011):
            return False
    return True


print(f"== 1. Patch notes {claims['patch']} against the data")
state = collections.Counter()
for claim in claims["skills"]:
    result = holds(claim, dev)
    name = "holds" if result else "not there under this name" if result is None else "differs, known" if claim.get("disputed") else "DIFFERS"
    state[name] += 1
    if name == "DIFFERS":
        print("  ", claim["about"], claim["key"], "expected", claim["points"], "found", values(dev, claim))
print("  skills:", dict(state))
rolls = lambda line: [[float(y) for y in re.findall(r"\d+(?:\.\d+)?", x)] for x in re.findall(r"\([^)]*\)|\+?\d+", line)]
by_name = collections.defaultdict(list)
for name, lines in dev["mods"]:
    by_name[name.lower()].append([roll for line in lines for roll in rolls(line)])
missing = [mod["affix"] for mod in claims["modifiers"] if not any(all(roll in have for roll in mod["rolls"]) for have in by_name[mod["affix"].lower()])]
print(f"  item modifiers: {len(claims['modifiers']) - len(missing)} of {len(claims['modifiers'])} hold; not found: {missing}")

numbers = lambda text: [float(x) for x in re.findall(r"\d+(?:\.\d+)?", text.replace(",", ""))]
passives = collections.defaultdict(list)
for name, lines in dev["passives"]:
    passives[name].append([number for line in lines for number in numbers(line)])
wrong = [claim["name"] for claim in claims.get("passives", []) if not any(all(value in have for value in claim["values"]) for have in passives[claim["name"]])]
print(f"  passives: {len(claims.get('passives', [])) - len(wrong)} of {len(claims.get('passives', []))} hold; not found: {wrong}")
fits = lambda want, have: any(abs(abs(value) / scale - want) < 0.06 for value in have for scale in (1, 10, 1000))
state = collections.Counter()
for claim in claims.get("quality", []):
    have = dev["quality"].get(claim["skill"])
    name = "skill not there" if have is None else "holds" if all(fits(want, have) for want in claim["quality20"]) else "differs, known" if claim.get("disputed") else "DIFFERS"
    state[name] += 1
    if name == "DIFFERS":
        print("  ", claim["about"], "quality: expected", claim["quality20"], "found", have)
print("  additional gem quality:", dict(state))


def lost_stats(new):
    result = {}
    for skill, now in new["stats"].items():
        before = release["stats"].get(skill)
        if not before:
            continue
        known = set(before["known"])
        gone = [stat for stat in known if stat not in now["known"] and not NOISE.search(stat)]
        ignored = [stat for stat in now["ignored"] if stat not in before["ignored"] and not NOISE.search(stat)]
        if gone and ignored:
            result[skill] = (now["name"], gone, ignored)
    return result


def lost_lines(new):
    table = lambda data: collections.defaultdict(dict, {k: dict(v) for k, v in group(data).items()})
    def group(data):
        result = collections.defaultdict(list)
        for kind, key, line, ok in data["lines"]:
            result[(kind, key)].append((line, ok))
        return result
    old, now = table(release), table(new)
    result = collections.defaultdict(list)
    for key, lines in now.items():
        if key not in old:
            continue
        worked = [line for line, ok in old[key].items() if ok and line not in lines]
        for line, ok in lines.items():
            if not ok and ((worked and line not in old[key]) or old[key].get(line)):
                result[re.sub(r"\d+(\.\d+)?", "#", line)].append(key)
    return result


print("\n== 2. and 3. Effects that were lost")
before, after = lost_stats(dev), lost_stats(fixed)
print(f"  skills and supports: {len(before)} lose an effect, {len(after)} still do with our corrections")
for skill, (name, gone, ignored) in sorted(after.items(), key=lambda item: item[1][0]):
    print(f"   {name}: ignored {ignored[:4]}  (before: {gone[:2]})")
before, after = lost_lines(dev), lost_lines(fixed)
print(f"  modifier wordings: {len(before)} ({sum(map(len, before.values()))} modifiers) lose their effect, {len(after)} ({sum(map(len, after.values()))}) still do with our corrections")
for line, keys in sorted(after.items(), key=lambda item: -len(item[1])):
    print(f"   {len(keys)}x {line}")
