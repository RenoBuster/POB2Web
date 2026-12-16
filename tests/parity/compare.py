# Compares the numbers of the web version with a reference run of the unmodified engine.
#   python compare.py <base url> <fixture.xml> <reference output file>
# The reference file is produced by reference.lua (see run.sh).
import json
import sys
import urllib.request

base, fixture, reference_file = sys.argv[1:4]
reference = {}
for line in open(reference_file, encoding="utf-8"):
    key, _, value = line.rstrip("\n").partition("\t")
    if value:
        reference[key] = float(value)

# A run that broke off leaves an empty or short file, which would be "identical" to anything.
if len(reference) < 300:
    sys.exit(f"{fixture}: the reference run gave only {len(reference)} values, so there is nothing to compare with")

request = urllib.request.Request(base + "/api/session", data=json.dumps({"input": open(fixture, encoding="utf-8").read()}).encode(), headers={"content-type": "application/json"})
ours = {key: value for key, value in json.loads(urllib.request.urlopen(request, timeout=120).read())["summary"]["output"].items() if isinstance(value, (int, float)) and not isinstance(value, bool)}

different = [(key, reference[key], ours.get(key)) for key in sorted(reference) if key not in ours or abs(ours[key] - reference[key]) > 1e-9 * max(1.0, abs(reference[key]))]
missing = sorted(set(ours) - set(reference))
print(f"{fixture}: {len(reference)} values in the reference, {len(reference) - len(different)} identical, {len(different)} different, {len(missing)} only in the web version")
for key, expected, got in different[:12]:
    print(f"   {key}: reference {expected!r}, web {got!r}")
sys.exit(1 if different else 0)
