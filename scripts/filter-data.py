# What the item filter needs to know about the game and cannot always get from the engine.
#
#   python web/scripts/filter-data.py [git ref]      default: HEAD, the version of Path of Building around web/
#
# 1. engine/game_items.lua: item bases, runes and lineage supports as the game names them since 1.0.
#    The game refuses a filter that names an item it does not know. Path of Building 0.25.0 still has
#    the names from before 1.0: 63 bases were renamed, some of them swapped. engine/api/filter.lua
#    uses this list by internal id, and only while the engine knows fewer bases than the list.
# 2. filters/neversink: NeverSink's filter for Path of Exile 2 (MIT), the copy that ships with the
#    app. The running server looks for newer versions itself, see server/src/filter/base.ts.
import os
import re
import subprocess
import sys
import urllib.parse
import urllib.request

WEB = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
REF = sys.argv[1] if len(sys.argv) > 1 else "HEAD"
SOURCE = "https://raw.githubusercontent.com/NeverSinkDev/NeverSink-Filter-for-PoE2/main/"
STRICTNESS = ["0-SOFT", "1-REGULAR", "2-SEMI-STRICT", "3-STRICT", "4-VERY-STRICT", "5-UBER-STRICT", "6-UBER-PLUS-STRICT"]


def git(*args):
    done = subprocess.run(["git", "-C", os.path.dirname(WEB), *args], capture_output=True)
    if done.returncode:
        sys.exit("git: " + done.stderr.decode("utf-8", "replace").strip())
    return done.stdout.decode("utf-8", "replace")


# Written down by commit, so that the file says what it was made from.
REF = git("rev-parse", "--short", REF + "^{commit}").strip()


def files(folder):
    return [name for name in git("ls-tree", "--name-only", REF, folder).split("\n") if name.endswith(".lua")]


def number(text, key):
    found = re.search(r"\b" + key + r" = ([\d.]+)", text)
    return float(found[1]) if found else 0


def bases():
    out = {}
    for name in files("src/Data/Bases/"):
        for match in re.finditer(r'itemBases\["([^"]+)"\] = \{(.*?)\n\}', git("show", f"{REF}:{name}"), re.S):
            body = match[2]
            text = lambda key: (re.search(r"\n\t" + key + r' = "([^"]*)"', body) or [None, None])[1]
            # Reworked bases do not drop, demigod items are prizes, and blades made by a skill are no
            # items at all. Of what is "not for sale" only the jewels drop.
            if "Demigod" in match[1] or re.search(r"\b(runeforged|demigods) = true", body) or "hidden = true" in body or ("not_for_sale = true" in body and text("type") != "Jewel"):
                continue
            power = (number(body, "PhysicalMin") + number(body, "PhysicalMax")) / 2 * number(body, "AttackRateBase")
            out[match[1]] = (text("name"), text("type"), text("subType") or "", int(number(body, "level")), int(number(body, "Armour")), int(number(body, "Evasion")), int(number(body, "EnergyShield")), round(power, 1))
    return out


def lineage():
    out = set()
    for name in files("src/Data/Skills/"):
        for block in git("show", f"{REF}:{name}").split('\nskills["'):
            if "isLineage = true" in block:
                out.add(re.search(r'name = "([^"]+)"', block)[1])
    return out


quote = lambda text: '"' + text.replace('"', '\\"') + '"'
found, gems = bases(), lineage()
runes = set(re.findall(r'^\t\["([^"]+)"\] = \{', git("show", f"{REF}:src/Data/ModRunes.lua"), re.M))
assert len(found) > 900 and len(gems) > 40 and len(runes) > 200, f"too little found: {len(found)} bases, {len(gems)} lineage supports, {len(runes)} runes"
with open(os.path.join(WEB, "engine", "game_items.lua"), "w", encoding="utf-8", newline="\n") as file:
    file.write(f"-- Made by web/scripts/filter-data.py from {REF}. Item data (c) Grinding Gear Games.\n")
    file.write("-- bases: id = { name, type, subType, level, armour, evasion, energy shield, damage per second }\nreturn {\n\tbases = {\n")
    for key in sorted(found):
        entry = found[key]
        file.write(f"\t\t[{quote(key)}] = {{ {', '.join(quote(value) if isinstance(value, str) else format(value, 'g') for value in entry)} }},\n")
    file.write("\t},\n\trunes = {\n" + "".join(f"\t\t[{quote(name)}] = true,\n" for name in sorted(runes)))
    file.write("\t},\n\tlineage = {\n" + "".join(f"\t\t[{quote(name)}] = true,\n" for name in sorted(gems)) + "\t},\n}\n")
print(f"{len(found)} bases, {len(runes)} runes, {len(gems)} lineage supports from {REF}")

folder = os.path.join(WEB, "filters", "neversink")
os.makedirs(folder, exist_ok=True)
for name, target in [("LICENSE", "LICENSE")] + [(f"NeverSink's filter 2 - {level}.filter", f"{level}.filter") for level in STRICTNESS]:
    with urllib.request.urlopen(SOURCE + urllib.parse.quote(name), timeout=60) as answer:
        content = answer.read().replace(b"\r\n", b"\n")
    with open(os.path.join(folder, target), "wb") as file:
        file.write(content)
version = re.search(r"# VERSION:\s*(\S+)", open(os.path.join(folder, "0-SOFT.filter"), encoding="utf-8").read())[1]
print(f"NeverSink's filter {version}")
