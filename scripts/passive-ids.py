# The ids the game uses for passives, for trees whose ids are wrong in the released original.
#
#   python web/scripts/passive-ids.py [git ref]      default: the commit of the reviewed variant
#
# Path of Building 0.25.0 carries the names instead of the ids in its 1.0 tree, so the file its export
# writes is not understood by the game (fixed after the release by their #2730). engine/api/guide.lua
# uses this list only where a tree still has that mistake.
import json
import os
import re
import subprocess
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
REF = sys.argv[1] if len(sys.argv) > 1 else json.load(open(os.path.join(ROOT, "web", "variants.json"), encoding="utf-8"))["reviewed"]["commit"]


def ids(version):
    text = subprocess.run(["git", "-C", ROOT, "show", f"{REF}:src/TreeData/{version}/tree.lua"], capture_output=True, check=True).stdout.decode("utf-8")
    text = text[text.index("\n\tnodes={"):]
    found = {}
    for match in re.finditer(r"\n\t\t\[(\d+)\]=\{(.*?)\n\t\t\}", text, re.S):
        name = re.search(r'\n\t\t\tstringId="((?:[^"\\]|\\.)*)"', match[2])
        if name:
            found[int(match[1])] = name[1]
    return found


new, old = ids("1_0"), ids("0_5")
both = [node for node in new if node in old]
wrong = [node for node in both if new[node] != old[node]]
assert len(new) > 5000 and len(set(new.values())) == len(new), "the ids of the 1.0 tree are not unique"
assert len(both) > 4000 and not wrong, f"{len(wrong)} passives have another id than in the tree before"
with open(os.path.join(ROOT, "web", "engine", "passive_ids.lua"), "w", encoding="utf-8", newline="\n") as file:
    file.write(f"-- Made by web/scripts/passive-ids.py from {REF}. Item data (c) Grinding Gear Games.\nreturn {{\n\t[\"1_0\"] = {{\n")
    for node in sorted(new):
        file.write(f'\t\t[{node}] = "{new[node]}",\n')
    file.write("\t},\n}\n")
print(f"{len(new)} ids written; {len(both)} of them were in the tree before, all the same there")
