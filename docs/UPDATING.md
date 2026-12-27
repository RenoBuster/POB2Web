# Taking over a new version

Two things change on their own schedule: Path of Building (the engine and its data) and the game. Read [../AGENTS.md](../AGENTS.md) first.

## A new release of Path of Building

On a server with the update task this happens by itself within an hour: it builds a candidate, runs the self-check, and switches over only if that passes. It does not run the other steps of `check.sh` (models, parity, connector), so do that yourself after each release. If the self-check does not pass, the old version keeps running and the reason is in `state/update.json` and at the bottom of the start page. So there are two jobs left: repairing what the self-check stops, and the things below that no check can decide.

### 1. See what is coming

```bash
# in the Path of Building checkout, not in web/
git fetch --depth 1 https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2.git master && git checkout FETCH_HEAD
bash web/scripts/check.sh
```

Read `CHANGELOG.md` of the new version. Interesting are new rules for minions, items, gem requirements, curses and anything under "Fixed Calculations".

To compare both versions, keep each in a folder of its own and name the one you mean every time:

```bash
git clone --depth 1 --branch v0.25.0 https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2.git ../pob-old
POB_UPSTREAM_DIR=../pob-old python web/scripts/engine.py --build web/presets/raging-swarm-lich.xml sys.info army.get
POB_UPSTREAM_DIR=.          python web/scripts/engine.py --build web/presets/raging-swarm-lich.xml sys.info army.get
```

`check.sh` and `walk.py` take the same variable. Without it `engine.py` uses the version that `check.sh` built last, whichever that was; `sys.info` tells.

### 2. If a check fails

The message says which promise is broken, the code around it in `server/src/selfcheck.ts` says how it is tested. Find the cause before you change a check. Loosen one only when you can show that the build itself is unchanged.

What it was so far:

| Version | Failed | Cause | Answer |
|---|---|---|---|
| 0.26.0 | "making a guide leaves the build untouched" | The engine now knows the Demon Magus and adds his skill group when a build is loaded. Fields it fills in only after the first switch of sets made two exports differ. | Saved the presets again with the new version. |
| 0.26.0 | Note "the item filter names things that are in no list" | An old test build has a skill where a rune belongs. With the newer engine we trusted its names unchecked. | The name is now looked up in the list of runes. |
| 0.27.0 | The guide, and Spirit below zero in four presets | Quest rewards moved from the Config tab to passives in the middle of the tree, and `data.questRewards` is gone. A build that was saved before has none of them, which is 100 Spirit less. | `engine/quests.lua` keeps the levels, `tree.quests.take` takes them, the page and the assistant point at what is missing. Presets saved again. |
| 0.27.0 | Checks of two uniques | The original writes them another way (`{version:2}` for `{variant:2}`) and reads "Minions Revive slower" itself. | The check accepts both, the explanation moved to `M.silent`. |
| 0.27.0 | Nothing failed, but the passives had no pictures | The tree comes with textures for graphics cards (DDS) instead of one image. | `server/src/icons.ts` packs the ones that are needed, `app/src/tree/textures.ts` unpacks them, and the self-check now counts the pictures. So look at the page as well, not only at the checks. |
| 0.27.0 | A support that lowers the damage | Pure Brutality was corrected, which took 24% from the Wyvern build. | Found by comparing the numbers of the presets with their cards. Brutality II took its place. |
| 0.28.1 | "5-UBER-STRICT: items are worse off than with the base filter" (unique rings) | Not the engine: NeverSink's filter 1.0.3 shows every unique ring by its class. Our filter judged unique bases without a class, took them for hidden and put a plain label without sound in front. | The engine hands over the kind of every base (`kinds` in `filter.facts`), and the filter judges uniques with their class. |
| 0.28.0 | Note "Feeding Frenzy II does not support any skill" in two presets | Ravenous Swarm counts as undamageable since patch 1.0.1. | Concentrated Area in its place, measured best of the supports that work there. |
| 0.28.0 | Nothing failed, but Raging Spirits lost 28% | The export of patch 1.0.1 turned their 40% more attack speed into a `SkillData` entry without a value, and three spectres' 10% less too. Found by comparing the parts of an army between two versions. | `withLostAttackSpeed` in `engine/minion_damage.lua`, only while the army is calculated. |
| 0.28.0 | Note about a unique line with neither a number nor a word | A new unique (Cradle of Blood). | Words for it in `engine/unique_estimates.lua`. |

If the parity check shows differences, ignore everything else until it is clean. Our code changes what it must not.

### 3. Are our corrections still right?

We correct a few things the engine gets wrong. When the original fixes one of them, ours would count twice.

| Correction | Where | How to see whether it is still needed |
|---|---|---|
| Damage of spectres and tamed beasts follows the rule of patch 1.0 | `engine/minion_damage.lua` | The file's head lists the numbers to expect. Search the new version for changes to `monsterDamageTable` and `monsterAllyDamageTable` in `src/Modules/CalcActiveSkill.lua`. Still needed in 0.28.1. |
| Attack speed that the export of 1.0.1 lost for four minions | same file, `withLostAttackSpeed` | Search `src/Data/Minions.lua` and `src/Data/Spectres.lua` for `key = "attackSpeedFinal" }`. Once the entries have a value again, ours fills in nothing. |
| Supports only work on abilities of a minion that they fit | same file, `withFittingSupports` | Give a spectre that attacks the support Controlled Destruction. Its damage must not rise in the engine's own number either. |
| More damage per kind of Undead minion (Muster) | `engine/api/army.lua`, `perType` | 0.26.0 does this itself. Our part then finds nothing to add; the sentence about Muster disappears from the assumptions of `army.get`. |
| Puppet Master, Archon of Undeath, more damage with two different active Offerings | `engine/api/army.lua`, `readTexts`, `buffsFor` | Take the passive out (`tree.dealloc`) and compare the engine's own number for one minion. It must not move. |
| Fire damage that Flame Wall adds to the projectiles of minions | same place, `texts.wall` | The same with a Flame Wall added and not added, for a minion that shoots. |
| Infernal Hounds that Loyal Pack adds | `engine/api/army.lua`, `houndsOf` | Search `src/Data/ModCache.lua` for `additional Infernal Hounds`. As long as the entry holds no modifier (`{nil,...}`), the engine does not know the line. |
| Abilities with one usage level and a damage table by monster level (a warcry of a level 40 minion hit for 4) | `engine/api/army.lua`, `withRightLevel` | It acts only where a skill has one level and more than ten lines. Compare with and without the call: no difference means it is no longer needed. |
| A Sceptre tried in the main hand keeps the off-hand | `engine/api/combos.lua`, `oneHanded` | Search `src/Data/Global.lua` or `src/Modules/Data.lua` for `weaponTypeInfo`: once it has `Sceptre`, ours does nothing any more. |
| Lines of unique items in other words | `engine/unique_effects.lua`, `M.translations` | If the original reads a line by now, ours is not used any more, and a note of the self-check says which one can go. The numbers of terms and the list of monster modifiers come from poe2db.tw: look again after a patch. |
| Passive ids for the game's build planner | `engine/passive_ids.lua` | Only used where the tree has names instead of ids, which was 0.25.0. |
| Base names from before patch 1.0 | `engine/game_items.lua` | Used only if the engine lacks a base of that list. |

The engine's own number for one minion is `Hit DPS` under `Minion:` in the `stats` of `build.summary`. It belongs to the main skill; `skills.setMain` chooses which. `output.ArmyDPS` is ours and moves in any case. If the engine's number moves as well, the effect is counted twice: take our part out.

### 4. The ready-made builds

1. Read the `"notes"` of the self-check. They name supports that no uncut gem gives any more, in every skill set of every preset, and rules that a preset breaks with the sets it opens with. Example: Fire, Cold and Lightning Penetration became Elemental Penetration.
2. `walk.py` for each preset, with the old and with the new version. Where a level got much worse, find out why.
3. Measure again and correct the numbers in the notes and in `<id>.json`. Each note names the version its numbers come from. Where you did not measure, say so next to the number.
4. Save them with the new version: `engine.py --build presets/x.xml --save presets/x.xml build.summary`.
5. If the order of passives in the guide changed, people who are following the old file should know from which level on.

### 5. Lists made from outside sources

```bash
python web/scripts/filter-data.py     # base names for the item filter, and a fresh copy of NeverSink's filter
python web/scripts/unique-data.py     # uniques the original lacks or has as they were before a patch
```

The second one asks the engine what it knows, so `engine.py` has to work. Read what it prints: uniques that were left out, and why. Most have lines that are drawn at random. If the original has caught up with an item, the self-check says so in a note and ours is not used any more; run the script again to shorten the list. Its `BY_HAND` holds lines that a patch changed after the data was exported. Take an entry out once the exported data has it.

It reads the version of Path of Building that is checked out around `web/`, so do step 1 first. Run it after a patch that brought new items. The server also looks for newer versions of NeverSink's filter itself.

## A game patch that Path of Building does not have yet

Wait for its release. Their data is exported from the game and checked by many people, and it usually comes within days: version 0.25.0 brought the passive tree of patch 1.0 on 11 December 2026, version 0.26.0 the rest on 14 December.

If someone needs the new numbers earlier, there is the pattern of the preview variants: a second service, marked as a preview everywhere, that builds from a chosen commit of the development branch and corrects data in memory (`variants.json`, `engine/changes/`, `scripts/variants.sh`, `scripts/review-dev.sh`). Two rules made it trustworthy:

- Every correction names the old value and only acts where it still finds it. So it switches itself off once the original has caught up.
- `review/claims-*.json` holds the numbers of the patch notes, and `review/check.py` compares them with the data. Where they disagree, a second source decides, and the entry is marked `disputed`.

Do not point the live service at the development branch to save that work.

What does not need the release of Path of Building can be taken over at once, because it is ours: the list of uniques (above) and the model of an army (`engine/api/army.lua`). Read the patch notes for both, and write into [GAME-FACTS.md](GAME-FACTS.md) what is done and what waits, as for patch 1.0.0c.

## A new league

Nothing in the code depends on it. The notes of the presets quote what players did on a certain day. Look again and change the date, or take the paragraph out.

## Releasing

With the scripts of this repository, on a server that was set up as described in the README under [Running a server](../README.md#running-a-server):

```bash
bash web/scripts/deploy.sh     # copies, builds, self-check, and only then switches over
```

It puts the previous image aside as `pob2-web:previous`. It also takes over the newest version of Path of Building from the branch that is followed (`POB_TRACK`), even if you only meant to release your own change. With plain Docker it is `docker compose -f web/compose.yml up -d --build`; run `check.sh` first, because nothing else stops a broken version there.
