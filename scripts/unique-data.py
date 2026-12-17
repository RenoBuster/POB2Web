# Unique items the game has and Path of Building does not, or still has as they were before a patch.
#
#   python web/scripts/unique-data.py [git ref]      default: HEAD, the version of Path of Building around web/
#
# Writes engine/game_uniques.lua, which engine/game_data.lua adds to the list of uniques at run time. Run it
# after a patch of the game and after a release of Path of Building. Three sources have to agree:
#
#   poe.ninja       which uniques are traded in the current league, and the wording players see
#   poe2db.tw       the complete item: base, requirement, lines with their full ranges
#   Path of Building src/Data/ModItemExclusive.lua and Bases, exported from the game: every line has to be there,
#                   word for word. This is what keeps invented or misread modifiers out.
#
# A unique with lines that are drawn at random, or with a line the exported data does not have, is left out and
# named at the end. BY_HAND holds the few that were looked at by a person, with the reason.
#
# POB_REF_DIR can name a checkout of the same version for the engine, see engine.py (POB_UPSTREAM_DIR).
import json
import os
import re
import subprocess
import sys
import tempfile
import time
import urllib.parse
import urllib.request
from datetime import date
from html import unescape

import engine

WEB = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
REF = sys.argv[1] if len(sys.argv) > 1 else "HEAD"
CACHE = os.environ.get("UNIQUE_CACHE") or os.path.join(tempfile.gettempdir(), "pob2-web-uniques")
NINJA = "https://poe.ninja/poe2/api/economy/"
KINDS = ["UniqueWeapons", "UniqueArmours", "UniqueAccessories", "UniqueFlasks", "UniqueCharms", "UniqueJewels"]

PATCH = "patch notes 1.0.0c, 16 December 2026 (pathofexile2.com/community/post/12865)"
BY_HAND = {
    # The exported data is older than the patch.
    "Igniferis": {
        "cut": ["Every 4 seconds, Recover 4 Life for every 0.2 Life Recovery per second from Regeneration"],
        "add": ["Every 4 seconds, Recover 4 Life for every 0.5 Life Recovery per second from Regeneration"],
        "source": PATCH,
    },
    "Atsak's Sight": {"cut": ["Critical Hits Poison the enemy"], "add": ["Ambushing Hits inflict Poison"], "source": PATCH},
    # One of five curses at random, which Path of Building has as Temporal Chains. Only the damage changed.
    "Cursecarver": {"cut": ["(80-100)% increased Spell Damage"], "add": ["(34-44)% more Spell Damage"]},
}
# Traded, but nothing to add: the lines are drawn from a list, which Path of Building has as variants.
LEAVE = {
    "Against the Darkness", "Atziri's Splendour", "Controlled Metamorphosis", "Darkness Enthroned", "Flesh Crucible", "From Nothing",
    "Glimpse of Chaos", "Grand Spectrum", "Grip of Kulemak", "Heart of the Well", "Heroic Tragedy", "Loreweave", "Mageblood", "Megalomaniac",
    "Morior Invictus", "Prism of Belief", "Rite of Passage", "Safrin's Resolve", "Split Personality", "The Unborn Lich",
    "Undying Hate", "Ventor's Gamble",
    # Only another wording of the same line, or sockets, which the engine needs as a line.
    "The Raven's Flock", "Greymake", "The Bringer of Rain",
}


def git(*args):
    done = subprocess.run(["git", "-C", os.path.dirname(WEB), *args], capture_output=True)
    if done.returncode:
        sys.exit("git: " + done.stderr.decode("utf-8", "replace").strip())
    return done.stdout.decode("utf-8", "replace")


def load(address):
    with urllib.request.urlopen(urllib.request.Request(address, headers={"User-Agent": "curl/8"}), timeout=60) as answer:
        return answer.read().decode("utf-8")


# ---------------------------------------------------------------- comparing lines

def ascii_(text):
    return re.sub(r"\s+", " ", text.replace("—", "-").replace("–", "-").replace("’", "'").replace("ö", "o")).strip()


def norm(text):
    """The same line whatever the order of its range and the place of a minus."""
    def both(match):
        low, high = sorted((float(match[1]), float(match[2])))
        return f"({low:g}-{high:g})"
    text = re.sub(r"-\((\d[\d.]*)-(\d[\d.]*)\)", lambda m: f"(-{m[1]}--{m[2]})", ascii_(text))
    return singular(re.sub(r"\((-?[\d.]+)-(-?[\d.]+)\)", both, text).replace("+(-", "(-").lower())


def singular(text):
    """Which form is used depends on the rolled number, and the sources do not agree on it for a range."""
    return re.sub(r"\b(slot|use|target|stack|time|blade)s\b", r"\1", text)


def mask(text):
    text = re.sub(r"\[([^\]|]*)\|?([^\]]*)\]", lambda m: m[2] or m[1], ascii_(text)).lower()
    text = re.sub(r"\(-?[\d.]+-+?[\d.]+\)", "#", text)
    text = re.sub(r"[+-]?\d+(\.\d+)?", "#", text).replace("+#", "#").replace("-#", "#")
    return singular(text)


# ---------------------------------------------------------------- what the exported data knows

def strings(text):
    return [part.replace('\\"', '"').replace("\\n", "\n") for part in re.findall(r'"((?:[^"\\]|\\.)*)"', text)]


def exclusive():
    """Every line of a unique modifier -> (the way it is written there, its tags)."""
    out = {}
    for match in re.finditer(r'^\t\["([^"]+)"\] = \{(.*)$', git("show", f"{REF}:src/Data/ModItemExclusive.lua"), re.M):
        head, tail = match[2].split("statOrder", 1)
        tags = strings((re.search(r"modTags = \{(.*?)\}", tail) or [None, ""])[1])
        full = "\n".join(strings(head)[1:])
        for line in full.split("\n"):
            out.setdefault(norm(line), (line.strip(), tags))
    return out


def base_implicits():
    out = {}
    for name in git("ls-tree", "--name-only", REF, "src/Data/Bases/").split("\n"):
        if name.endswith(".lua"):
            for match in re.finditer(r"itemBases\[\"[^\"]+\"\] = \{(.*?)\n\}", git("show", f"{REF}:{name}"), re.S):
                text = lambda key: (re.search(r"\n\t" + key + r' = "((?:[^"\\]|\\.)*)"', match[1]) or [None, ""])[1]
                out[text("name")] = text("implicit").replace("\\n", "\n").split("\n")
    return out


# ---------------------------------------------------------------- the pages

def page(name):
    os.makedirs(CACHE, exist_ok=True)
    path = os.path.join(CACHE, re.sub(r"[^A-Za-z]", "_", name) + ".html")
    if not os.path.exists(path):
        underscored = name.replace(" ", "_")
        for slug in dict.fromkeys([underscored.replace("'", ""), underscored, underscored.replace("jolner", "jölner")]):
            try:
                text = load("https://poe2db.tw/us/" + urllib.parse.quote(slug))
            except OSError:
                text = ""
            time.sleep(0.8)
            if "UniquePopup" in text:
                with open(path, "w", encoding="utf-8") as file:
                    file.write(text)
                break
        else:
            return []
    with open(path, encoding="utf-8") as file:
        text = file.read()
    plain = lambda part: ascii_lines(unescape(re.sub(r"<[^>]+>", "", re.sub(r"<br\s*/?>", "\n", part))))
    out = []
    for match in re.finditer(r'<div class="newItemPopup UniquePopup[^>]*>(.*?)<div class="itemboximage"', text, re.S):
        names = [plain(part) for part in re.findall(r'<span class="lc">(.*?)</span>', match[1], re.S)]
        lines = {kind: [plain(part) for part in re.findall(r'<div class="' + kind + r'"[^>]*>(.*?)</div>', match[1], re.S)] for kind in ("implicitMod", "explicitMod", "requirements")}
        level = re.search(r"Level (\d+)", " ".join(lines["requirements"]))
        # Numbers in square brackets are switches for the look of an item. Sockets are not a modifier.
        shown = lambda kind: [line for whole in lines[kind] if not re.search(r"\[-?[\d.]+\]$|\(Hidden\)$", whole) for line in whole.split("\n")]
        out.append({"base": names[1] if len(names) > 1 else "", "level": int(level[1]) if level else 0, "implicits": shown("implicitMod"), "lines": shown("explicitMod")})
    return out


def ascii_lines(text):
    return "\n".join(ascii_(line) for line in text.split("\n") if line.strip())


# ---------------------------------------------------------------- putting it together

REF = git("rev-parse", "--short", REF + "^{commit}").strip()
version = re.search(r'<Version number="([^"]+)"', git("show", REF + ":manifest.xml"))[1]
known_lines, bases = exclusive(), base_implicits()
league = json.loads(load(NINJA + "leagues"))[0]["id"]
traded = {}
for kind in KINDS:
    for line in json.loads(load(NINJA + "stash/current/item/overview?" + urllib.parse.urlencode({"league": league, "type": kind})))["lines"]:
        if not line["corrupted"] and not line["baseType"].startswith(("Runemastered", "Runeforged")):
            traded.setdefault(ascii_(line["name"]), line)
engine_uniques = {unique["title"]: unique for unique in engine.run([("build.new", {"classId": 1, "level": 90}), ("items.originalUniques", {})])[1]["uniques"]}
if len(engine_uniques) < 400:
    sys.exit(f"Only {len(engine_uniques)} uniques came from the engine.")
every_grant = set(re.findall(r"Grants Skill: [^\"\\\n}]+", git("grep", "-h", "Grants Skill", REF, "--", "src/Data/Uniques", "src/Data/Bases")))


def grant(text, base):
    """Skills have the level of the item in the engine's lists: "Level (1-20)"."""
    name = re.sub(r"^Grants Skill: (Level \d+ )?", "", text)
    for form in (f"Grants Skill: Level (1-20) {name}", f"Grants Skill: Level (1-20) {name} Minion", f"Grants Skill: {name}"):
        if form in every_grant or form in bases.get(base, []):
            return form
    return f"Grants Skill: Level (1-20) {name}"


def implicit(text, base):
    if text.startswith("Grants Skill"):
        return grant(text, base)
    for line in bases.get(base, []):
        if mask(line) == mask(text):
            return line
    found = known_lines.get(norm(text))
    return found and found[0]


def explicit(text):
    found = known_lines.get(norm(text))
    if not found:
        return None
    return ("{tags:" + ",".join(found[1]) + "}" if found[1] else "") + found[0]


def same(line, others):
    return norm(line) in {norm(other) for other in others} or norm(line) in norm(" ".join(others))


new, changed, left = [], {}, []
for name, sold in sorted(traded.items()):
    ours = engine_uniques.get(name)
    if name in LEAVE:
        continue
    if ours:
        have = [line for whole in ours["mods"] for line in whole.split("\n")]
        wording = {mask(line) for line in ours["mods"] + have}
        seen = [mask(entry["text"]) for entry in sold.get("explicitModifiers", [])]
        everything = " ".join(mask(line) for line in have)
        if name in BY_HAND:
            changed[name] = BY_HAND[name]
            continue
        if ours["base"] == sold["baseType"] and all(line in wording or line in everything for line in seen) and all(mask(line) in " ".join(seen) for line in ours["mods"]):
            continue
    item = next((one for one in page(name) if one["base"] == sold["baseType"]), None)
    if not item:
        left.append(f"{name}: no page with the base {sold['baseType']}")
        continue
    if item["base"] not in bases:
        left.append(f"{name}: the engine does not know the base {item['base']}")
        continue
    lines = [(line, explicit(line)) for line in item["lines"] if not line.startswith("Grants Skill")]
    unknown = [line for line, written in lines if not written and not (ours and same(line, have))]
    implicits = [implicit(line, item["base"]) for line in item["implicits"]]
    if unknown or None in implicits and not ours:
        left.append(f"{name}: not in the exported data: " + " / ".join(unknown or [line for line, written in zip(item["implicits"], implicits) if not written]))
        continue
    if not ours:
        requirement = [f"Requires Level {item['level']}"] if item["level"] else []
        new.append((name, "\n".join([name, item["base"], *requirement, f"Implicits: {len(implicits)}", *implicits, *[written for _, written in lines]])))
        continue
    change = {
        "cut": [line for line in have if not same(line, item["lines"])],
        "add": [written for line, written in lines if written and not same(line, have)],
    }
    if item["base"] != ours["base"]:
        change["base"], change["was"] = item["base"], ours["base"]
        change["level"] = item["level"]
    if None not in implicits and sorted(map(mask, implicits)) != sorted(mask(line) for whole in ours["implicits"] for line in whole.split("\n")):
        change["implicits"] = implicits
    if len(change) > 2 or change["cut"] or change["add"]:
        changed[name] = change
for name in BY_HAND.keys() - changed.keys():
    left.append(f"{name}: written down by hand, but not traded or not in the engine")

quote = lambda text: json.dumps(text, ensure_ascii=False)
rows = []
for name, change in sorted(changed.items()):
    parts = []
    if "base" in change:
        parts += [f"base = {quote(change['base'])}", f"was = {quote(change['was'])}", f"level = {change['level']}"]
    for key in ("implicits", "cut", "add"):
        if change.get(key):
            parts.append(key + " = { " + ", ".join(quote(line) for line in change[key]) + " }")
    if change.get("source"):
        parts.append(f"source = {quote(change['source'])}")
    rows.append(f"\t[{quote(name)}] = {{ " + ", ".join(parts) + " },")
text = f"""-- Made by scripts/unique-data.py on {date.today().isoformat()}, against Path of Building {version} ({REF}). Do not edit by hand.
--
-- Unique items the game has and Path of Building does not, and those it still has as they were before patch 1.0.
-- Which uniques exist: poe.ninja, league {league}. Their lines: poe2db.tw. Every line is checked against
-- the modifiers that Path of Building exported from the game. Item data (c) Grinding Gear Games.
--
-- engine/game_data.lua puts them in, and leaves out what the original knows by then.
return {{

version = "{version}",

-- As the original writes its uniques.
new = {{
""" + "".join(f"[[\n{raw}\n]],\n" for _, raw in new) + """},

-- What has to change in the text of the original: lines taken out, lines put in, another base.
changed = {
""" + "\n".join(rows) + "\n},\n\n}\n"
with open(os.path.join(WEB, "engine", "game_uniques.lua"), "w", encoding="utf-8", newline="\n") as file:
    file.write(text)
print(f"{len(new)} new, {len(changed)} changed. Left out:")
print("\n".join("  " + line for line in left) or "  nothing")
