# Path of Building 2, web version

[Path of Building 2](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2) in the browser: the build planner for Path of Exile 2, with a guide you can follow inside the game and an assistant that runs on your own AI account.

The original calculation engine runs unchanged on the server, so the numbers are the ones you know from the desktop app. This repository is everything around it.

![The passive tree of a Deadeye. The tooltip shows what a passive would add to the damage, and what the whole way there would add.](docs/images/tree.webp)

*Point at a passive and see what it is worth, alone and with the way there.*

**On this page:** [What you can do with it](#what-you-can-do-with-it) · [Try it](#try-it) · [Features](#features) · [How it works](#how-it-works) · [Running a server](#running-a-server) · [Development](#development)

> Coding agents and anyone who wants to continue the project: start with [AGENTS.md](AGENTS.md). New versions of Path of Building: [docs/UPDATING.md](docs/UPDATING.md). What we learned about the game: [docs/GAME-FACTS.md](docs/GAME-FACTS.md).

## What you can do with it

### Ask your own AI about your build

"My minions die too fast. Which passive helps most?" The assistant reads your build, measures the options with the calculator and answers with a card that lists everything a change does. Nothing happens until you press **Apply**, and every step can be undone. It cannot propose anything the game does not allow.

You connect your own account: Claude, OpenAI, Gemini, Grok, OpenRouter, a model on your own computer, or the chat application you already use. The site provides no AI and stores nothing of the conversation.

<img src="docs/images/assistant.webp" width="800" alt="The assistant next to the passive tree. A card proposes to take Dead can Dance and lists what changes, with the buttons Apply and Dismiss.">

*The answer in this picture comes from a script that stands in for a model. The card and its numbers are calculated.*

### Know what your whole army does

Path of Building rates one minion using one ability. **Army DPS** puts all of them together: how many fit your Spirit, what your commands and buffs add, and which hit kills them. It is a model, so it names every assumption and says what the number becomes if one of them is wrong.

<img src="docs/images/army.webp" width="560" alt="The Army DPS dialog: eight Vaal Guards, an Infernal Hound, Ravenous Swarm and Skeletal Warriors with their share of the damage, and below it the assumptions.">

### Change an item and keep the build working

A new helmet wants more Intelligence, or the amulet with Strength is gone. The page tells you what is missing, finds the attribute passives that are no longer needed where they are, and switches them.

<img src="docs/images/attributes.webp" width="800" alt="The Items tab says that 38 more Strength is needed and offers to switch eight Intelligence passives.">

### Follow the build inside the game

One click turns a build into a file for the build planner in Path of Exile 2. The passives come in a measured order with the level of each point. Gems, supports and items carry the levels they are for, and a note at each of them says what to do there.

<img src="docs/images/guide.webp" width="560" alt="The dialog Follow it in the game with the download button, where to put the file, and the first steps by level.">

### See at a glance what is worth picking up

Two more things for the game, both made from your build. An **item filter** points out the bases, uniques, runes and jewels you are looking for and leaves the rest to NeverSink's filter. And short **search texts** for stash and vendors light up the items with a modifier that helps you.

<img src="docs/images/search.webp" width="560" alt="Search texts for the stash, sorted by what makes you stronger, what keeps you alive, and both on one item.">

## Try it

You need Docker with Compose. This repository belongs into a checkout of Path of Building, as a folder named `web`:

```bash
git clone --depth 1 --branch master https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2.git pob2
cd pob2
git clone https://github.com/RenoBuster/POB2Web.git web
docker compose -f web/compose.yml up -d --build     # http://localhost:8092
```

The first build takes a few minutes. Then open one of the ready-made builds on the start page, or paste a link from pobb.in, poe.ninja, Maxroll or poe2db.

## Features

- **Create, import and share builds:** links from pobb.in, poe.ninja, Maxroll (also its planners) and poe2db, build codes, or XML files. The code is the same as in the desktop app.
- **Edit everything:** Tree, Skills, Items, Config, Calcs and Notes. Every change shows beforehand what it does to the numbers, and can be undone.
- **Saved in your browser.** The server only keeps working copies.
- **An assistant on your own account**, in one of two ways:
  - *API key:* chat right on the page. Works with Anthropic (Claude) and everything that has an OpenAI-compatible interface (OpenAI, xAI/Grok, Gemini, OpenRouter, Mistral, local models through Ollama or LM Studio).
  - *MCP connector:* connect the chat application you already use (Claude, ChatGPT or another one that speaks MCP) through a personal address. No API key needed.
- **It proposes, you decide.** With "May edit the build" it may change the build itself. Each step can still be undone.
- **What the damage number does not show:** `find_interactions` reads in the texts of all gems which skills work together, because one creates something that another uses. `rank_conditions` measures every condition the build reacts to. Both give evidence, the original sentences or measured values, and no rules of their own ([engine/api/interactions.lua](engine/api/interactions.lua)).
- **Combo DPS** for pairs of skills used in turn, which the original cannot rate: Lightning Arrow setting off Lightning Rod arrows, or a Detonator skill setting off Gas Arrow clouds. The single values come unchanged from the original engine, the interplay is simulated in [engine/model/plant_trigger.lua](engine/model/plant_trigger.lua) and connected in [engine/api/combos.lua](engine/api/combos.lua). Every number says where it comes from (game data, engine, patch notes) and every assumption is listed. Another pair is another entry in `KINDS`.
- **Army DPS** for all minions together, see [below](#army-dps).
- **Monsters for Spectre and Companion gems:** search them, or sort them by damage in your own build ([engine/api/minions.lua](engine/api/minions.lua)). For about two thirds of all monster abilities the original has no data; the list says how many that are for each monster.
- **Attributes and gear:** if an item brings Strength, Dexterity or Intelligence, or needs more of it, the choice at the small attribute passives no longer fits. The Tree and Items tabs say what is missing or not needed, and "Switch" changes the passives. The assistant gets the same numbers and can do the same (`balance_attributes`).
- **What a unique is really worth:** many lines of unique items are missing in Path of Building's numbers, because it does not know the wording or because the line waits for a situation. The Items tab measures every line in your build and says which is which, see [below](#unique-items).
- **Step by step in the game:** "Follow it in the game" under Share writes a `.build` file for the build planner in Path of Exile 2 ([official description of the format](https://www.pathofexile.com/developer/docs/game#buildplanner), version 1, experimental). [More below](#the-file-for-the-build-planner-in-the-game).
- **Stages:** skill sets, item sets and passive trees can be switched, copied and named ([engine/api/sets.lua](engine/api/sets.lua)). A set named after levels, such as "Level 14-42" or "Level 43+", becomes exactly that stage in the file for the game.
- **Item filter for the build**, see [below](#the-item-filter), and **search texts** that light up useful items, see [below](#search-texts-for-the-game).
- **Notes** at gems, item slots and passives (Shift+click in the tree). They are stored where the desktop app stores them, and show up at that place in the game.

## The rules are fixed

The assistant cannot build anything that cannot exist in the game. The rules come only from the original engine and its game data, never from what the model remembers:

- **Every step is checked as a whole.** Before and after a change by the assistant, the build is held against the rules ([engine/api/rules.lua](engine/api/rules.lua)). If a violation is added, the whole step is refused: too many passive, ascendancy or weapon set points, attribute or level requirements of gems and items that are not met, not enough Spirit or mana, too many supports in a group, limits for lineage supports and jewels, supports without effect, impossible gem levels.
- **Magic and rare items** are only put together from the game's lists of bases and modifiers ([engine/api/crafting.lua](engine/api/crafting.lua)): at most 3 prefixes and 3 suffixes (jewels 2 and 2, magic items 1 and 1), only modifiers that exist for this base, one per group, tiers limited by the item level. Items written by hand are refused.
- **Unique items** are taken unchanged from the game data.
- **Custom modifiers** are out of reach for the assistant.

People using the page are warned like in the desktop app, but not blocked: they can paste items from the game and enter custom modifiers.

## Army DPS

The original always rates a single minion and does not know how commands work together. [engine/model/army.lua](engine/model/army.lua) calculates the whole army: all minions together, your commands as scarce time with cooldown and mana, gas clouds set off by an exploding minion, Ice Armour with Shattering Roar, fallen minions, Muster, Puppet Master and Archon of Undeath. `army.plan` looks for the best mix for the Spirit you have.

The single values are read by [engine/api/army.lua](engine/api/army.lua) from the original engine and the game data. The values of Puppet Master and Archon of Undeath and the mana cost of commands come from poe2db, because the original does not have them. Sources, assumptions and alternatives are always listed.

In the army, [engine/minion_damage.lua](engine/minion_damage.lua) does two things differently from the original:

- **Damage of Spectres and Companions follows the rule of patch 1.0.** The original still applies the level factor to everything and therefore shows far too much for spells and added damage (more than double at gem level 20). Checked against all five numbers in the patch notes.
- **Supports only work on abilities they fit.** The original only asks whether the gem could summon anything suitable, and so gives "Supported Spells deal more Hit Damage" to attacks as well.

Also good to know:

- Raging Spirits and Ravenous Swarm count. Raging Spirits only exist while you cast fire spells yourself: how many there are on average, what that costs in time and mana, and what is left without casting is in the dialog. Minions made from corpses (Unearth, Raise Zombie) are still missing.
- **Shock:** a minion that Shocks makes the target take more damage from all the others. How often that holds follows from the calculator's chance per hit, how often it hits and how long a Shock lasts; only the strongest one counts. It needs a target that lives for some seconds, so the number without it stands next to it.
- **Minion Elemental Max Hit** stands below Army DPS: the elemental hit that kills a minion, weighted by the Spirit each kind costs. The model knows no enemies that hit back; without this value every optimisation prefers minions that die at once. The order of the passives in the guide takes it into account as well, and so does the mana the army keeps using up.
- `ComboDPS`, `ArmyDPS`, `ArmyBestDPS` (with the number of minions fitted to the Spirit) and `ArmyElementalMaximumHitTaken` can be used as the goal in all comparisons and rankings of the assistant.

## Unique items

"What is each line worth here?" in the Items tab takes every line of a unique away, or puts it in, and calculates again ([engine/api/uniques.lua](engine/api/uniques.lua)). Each line is one of these:

- **Counted** by Path of Building, with what it does in this build. Some, such as Kalandra's Touch, are counted in a way of their own.
- **Added by us:** a line the original does not know but whose meaning is clear, or a condition that follows from the build, such as a critical hit in the past 4 seconds. Stacks are counted from how often you hit and how long they last. [engine/unique_effects.lua](engine/unique_effects.lua) says how for each line and where the numbers come from.
- **Only in a situation**, such as "while on Low Life" or "with 10 Tailwind". Measured as it would be then.
- **Depends on luck:** Headhunter, The Flesh Poppet and The Hammer of Faith hand out something from a list. Every entry of the list is measured alone in your build, then the draws are played through 2,000 times ([engine/unique_pools.lua](engine/unique_pools.lua)). You see the average and what eight of ten fights lie between, for several numbers of Rare monsters, and which modifiers are worth most to you.
- **Estimated:** what also depends on the fight: skills the item uses by itself, Life that comes back when you are hit, Aftershocks, broken Armour. There is one sample fight for all of them, written down at the top of [engine/unique_estimates.lua](engine/unique_estimates.lua): an enemy hits you every 2 seconds for a fifth of your Life and Energy Shield, one dies every second, and so on. Each estimate says what it assumes, and what becomes of it with half of that and with double. What a skill of the item deals is not guessed but measured, by putting the item on for a moment.
- **Read, but waiting:** the original knows many lines and then counts nothing, because it waits for a Rage, a charge or a Chill that nobody has written into the Config. Where the build tells how much there is, we count that; otherwise it says what is missing.
- **In words:** what protects over several hits, or gives charges, with the numbers of your build. Example: "Hits that take less than 416 from your Life never kill you."
- **No number fits:** loot, effects on allies, rules such as "Dodge Roll passes through Enemies". Each has a sentence that says what it means for you.

The most important thing about a unique is often none of its lines, but what it makes possible. Every item comparison now says what would stop working: Spirit that is in use, and requirements of gems and items. In 138 builds of other players (mostly minions), the uniques they wear beat a typical rare in 25% of the cases by damage and hit pool alone, and in about 70% once that is counted. A weapon for the main hand is also tried with the Sceptre moved into the other hand.

Put to the test with the ready-made Vaal Guard Battery: of 474 uniques that fit, three came out as clearly useful: Bones of Ullr, Prism Guardian, and Trenchtimbre with the Sceptre in the other hand. Bonemeld is worth it once its Spirit comes from elsewhere. Of 1,278 Infernalists with Vaal Guards (poe.ninja, 17 December 2026), 73%, 34%, 14% and 13% wear them. For helmet, gloves and belt it found nothing better than a good rare, and there 85 to 100% wear rares.

**Ahead of the release.** After a patch the game has uniques that Path of Building does not know yet, or still has as they were. With version 0.26.0 those were 68 and 88; version 0.27.0 has all of them, so the list is empty until the next patch. We add them to the list you choose from ([engine/game_uniques.lua](engine/game_uniques.lua)), and the search says so at each of them. Nobody typed them in: [scripts/unique-data.py](scripts/unique-data.py) takes the items that are traded in the current league (poe.ninja), their lines (poe2db.tw), and accepts a line only if it is word for word among the modifiers that Path of Building exported from the game. An item you already wear keeps its text, and the calculation itself is not touched. Once the original knows an item, ours steps aside.

From that come up to four comparisons with the item you wear: as Path of Building counts it, with what we add, with the estimates too, and in its best moments. The original number never changes, and what depends on luck stays out of all four.

What is not known: how often each monster modifier occurs, whether the same one stacks, and which Shrines The Hammer of Faith can give. All modifiers count as equally likely, and the 49 of 73 without a published number count as nothing, which makes Headhunter too low. Each Rare monster counts with four modifiers, the most it has by default, and single gains are multiplied, which makes it too high (by 0 to 8% against whole sets calculated together). Flasks and charms are measured while they are in effect, with the number of seconds next to it. Jewels are not measured.

## The file for the build planner in the game

The original only exports the finished build, without levels. [engine/api/guide.lua](engine/api/guide.lua) adds what is needed to play along:

- **Order of the passives:** from the finished tree, it always takes the branch that brings the most per point, measured with the engine and the skills of that stage (damage counts in full, survivability half). Nothing is taken that has to go later. The search for the way is in [engine/model/steps.lua](engine/model/steps.lua).
- **Levels:** points from levelling and quests by the game data of the original. Ascendancy points from area level 22, 38, 60 and 80, support gems of tiers 2 to 5 from 16, 33, 45 and 55 (both from poe2db).
- **Attributes:** the small attribute passives are interchangeable. The guide takes them in the order in which gems and gear need the attribute. Each one says how much is needed in total up to that point, and what to choose instead if your own items already bring it. The calculation is in [engine/api/attributes.lua](engine/api/attributes.lua).
- **Notes:** step, target and measured gain at each passive; level, number, monster and uncut gem at each skill; the measured order of the supports; what to look for at each item slot. Your own notes are added.

Good to know:

- The game hides passives outside their level range (seen in the game on 14 December 2026). That is why every passive and every gem is in the file once, with a range, and not in several versions side by side.
- The way to the next target is always marked as a whole: a stretch appears as soon as the target before it is reached, the first one from level 1. Unlocked point by point, there was nothing to see in the game. Step and level of the single point are still in its note.
- Version 0.25.0 of the original had names instead of ids in the tree of 1.0, since 0.26.0 they are right. [engine/passive_ids.lua](engine/passive_ids.lua) stays as a fallback for old versions (made with `python web/scripts/passive-ids.py`).
- Passives that would leave no mana regeneration (Necromantic Conduit without Soulless Form) only come when the build can bear them. Passives that grant a skill (Loyal Hellhound) count with that skill; if the engine does not know it (Demon Magus), they count like ten percent more damage.
- Supports without a tier no longer come from any uncut gem, for example Fire Penetration II since patch 1.0. They are marked, and do not show up in rankings.
- The planner in the game does not show meta gems yet.
- Some skills (Ravenous Swarm, Convalescence, Blink) take their Spirit in every weapon set, also in one without the sceptre. A second buff then does not switch on although there seems to be enough Spirit (confirmed in the game on 15 December 2026). The note at these gems explains it, and so does the Skills tab. They are recognised by `ReserveInAllSets` in the game data.
- The server works on a copy and remembers the last 40 results in memory only.

## The item filter

The filter has two parts. In the game, the first block that matches an item decides, so ours stands on top:

1. **What the build needs (pink).** [engine/api/filter.lua](engine/api/filter.lua) reads it from the build: bases per stage (item sets with levels in their names), equivalent bases with the same defences, uniques, runes, jewels, charms and lineage supports, and the item level from which all planned modifiers are possible. [server/src/filter/make.ts](server/src/filter/make.ts) writes the rules from that. In maps, the tier of unidentified items matters most; on the way there, whether the base still fits the area.
2. **Everything else:** [NeverSink's filter](https://github.com/NeverSinkDev/NeverSink-Filter-for-PoE2) (MIT licence, included in the file) in the strictness you choose, or your own filter through `Import`. It knows prices, our part does not.

Gear for other builds is hidden until maps: normal and magic weapons from the first area on, armour and normal jewellery as soon as the first slots are filled. Rare pieces stay visible in small, they bring gold and currency. If you prefer, all of it is shown small or as usual instead. Currency, uniques, charms and the first waystones are never hidden before maps, however strict the base filter is. These rules stand behind everything NeverSink lists as valuable, on purpose.

Good to know:

- **Up to date:** NeverSink's ratings follow the economy of the game. The server looks for a new version every six hours at most ([server/src/filter/base.ts](server/src/filter/base.ts)) and only takes it if it is complete. Otherwise the last good copy counts, at first the one that ships in `filters/neversink/`. Turn it off with `POB_FILTER_UPDATES=false`.
- **Names:** unknown item names can keep the game from loading the filter. Version 0.25.0 of the original still had 63 bases under their names from before patch 1.0 (fixed in 0.26.0), so [engine/game_items.lua](engine/game_items.lua) translates by internal id. Make it again, together with the copy of NeverSink's filter: `python web/scripts/filter-data.py`.
- **Limits:** of an unidentified item, a filter only sees base, level and tier, no modifiers. Uniques lie on the ground under the name of their base, and several can share one.
- **Check:** [server/src/filter/syntax.ts](server/src/filter/syntax.ts) reads every finished filter by the [official description](https://www.pathofexile.com/item-filter/about) and can send an item through it. The self-check compares thousands of items with the plain base filter this way: none may disappear or lose its sound.

## Search texts for the game

The search box of stash and vendors highlights items by their text and understands short patterns (at most 250 characters, `"a|b"` for either, two parts in quotation marks for both). There is no official description; the rules come from player guides of December 2026.

1. **What helps:** [engine/api/highlight.lua](engine/api/highlight.lua) measures every modifier the gear can have, per stage of the build. It compares the same base without modifiers, once with the modifier and once without. On finished gear, the fourth resistance would look worthless. The search starts at the lowest value of the third best tier that exists at this level.
2. **How to search for it:** [server/src/highlight/make.ts](server/src/highlight/make.ts) picks the pieces of text that say the most per letter. Each one is checked against every line an item in the game can have; what would hit something else is dropped.

Limits: only for the game in English, only identified items, and only where the game has a search box. The self-check proves that everything promised is hit and nothing else. Whether the texts really work like this in the game can only be seen there.

## How it works

| Folder | Contents |
|---|---|
| `engine/` | The Lua bridge. `worker.lua` starts the original engine without a window and answers calls as JSON lines. The handlers in `engine/api/` call the original's own functions; our own models are in `engine/model/`. |
| `server/` | Node and TypeScript. Sessions (one LuaJIT process per open build), undo, import and export, the assistant (`src/ai/`) and the MCP connector (`src/ai/mcp.ts`). |
| `app/` | The page (React, Vite, TypeScript). |
| `presets/` | Ready-made builds for the start page. |
| `tests/` | Test builds, the comparison with the original (`parity/`), checks for assistant and connector, the decoders for the pictures (`textures/`), browser tests (`ui/`). |
| `filters/` | A copy of NeverSink's item filter, the base of ours. |
| `scripts/` | Checking, measuring, deploying and automatic updates. |

Path of Building itself (`src/`, `runtime/`, `spec/`) lies around this folder and is only read. That is why new versions can be taken over without conflicts.

The briefing that every connected model gets is in [server/src/ai/prompt.ts](server/src/ai/prompt.ts). It explains what Path of Building is, what the person sees, how a build is put together and operated, and what people expect. The MCP connector delivers the same text as `instructions` and through the tool `how_to_use`.

## Running a server

For yourself, the four lines under [Try it](#try-it) are enough. The scripts below are for a separate Docker host that you reach over ssh (name it with `POB_DOCKER_HOST`) and that keeps itself up to date. There the service runs as the container `pob2-web` on port 8092, and everything lies under `~/pob2-web/`:

| Path | Meaning |
|---|---|
| `repo/web/` | Copy of this folder |
| `upstream/` | Clone of the original, looked after by the update task |
| `state/` | State and logs of the update task (`update.json`, `update.log`, `selfcheck.json`) |
| `settings.env` | Settings for this host |

**Release your own changes**, from your development machine:

```bash
bash web/scripts/deploy.sh
```

This copies `web/` to the host, builds a new image, runs the self-check in it and only then switches over.

### Automatic updates of the original

`scripts/update.sh` runs on the host every hour (minute 23) as a cron job of the user. It

1. asks the original repository for the newest version of the branch it follows,
2. builds a candidate image from it,
3. runs the self-check in it (`server/src/selfcheck.ts`: every feature with the test builds, including saving and loading again with identical numbers),
4. only switches over if that passes, and keeps the previous image as `pob2-web:previous`.

If the build or the self-check fails, the current version keeps running. The reason is in `state/update.json` and at the bottom of the start page.

Settings in `~/pob2-web/settings.env`:

| Variable | Meaning | Default |
|---|---|---|
| `POB_TRACK` | Branch of the original: `master` = released versions, `dev` = every change | `master` |
| `POB_PORT` | Port on the host | `8092` |
| `POB_MAX_WORKERS` | Builds in memory at the same time, about 300 MB each | `6` |
| `POB_DOMAIN` | Public domain name. If set, Caddy runs in front of it with a Let's Encrypt certificate | empty |
| `POB_FILTER_UPDATES` | Look for new versions of NeverSink's item filter | `true` |
| `POB_AI_ALLOW_PRIVATE` | The assistant may talk to models in your own network (Ollama, LM Studio) | `true` |

Set up or remove the task: `bash ~/pob2-web/repo/web/scripts/install-update-task.sh`, with `--remove` to remove it. Check by hand: `bash ~/pob2-web/repo/web/scripts/update.sh`.

### HTTPS with Caddy and Let's Encrypt

Needed as soon as chat services on the internet (claude.ai, ChatGPT) are to reach the MCP connector.

1. Point the domain to the public address of the host.
2. Forward ports 80 and 443 to the Docker host in your router.
3. Add the line `POB_DOMAIN=your.domain` to `~/pob2-web/settings.env`.
4. `bash ~/pob2-web/repo/web/scripts/update.sh --force`

Caddy gets and renews the certificate itself ([Caddyfile](Caddyfile), [compose.https.yml](compose.https.yml)).

Once the app can be reached from the internet, everyone who has the address can create builds. There is no personal data on the server, but computing power is limited (`POB_MAX_WORKERS`).

### Security in short

- API keys are only kept in the person's browser. The server passes them on to the chosen service with each request and neither stores nor logs them.
- The connector address is a secret: whoever knows it can read and change the build that is open.
- Only links of the known build sites are imported. Addresses of models on the internet have to use HTTPS.

## Development

You need Docker, Python 3, and Node 22 for the page.

```bash
docker compose -f web/compose.yml -f web/compose.dev.yml up -d --build   # server on 8092, reads web/engine from disk
cd web/app && npm install && npm run dev                                  # page on http://127.0.0.1:5183
```

Changes to the page show at once, to `engine/` after restarting the container, to the server after building again. Without Docker on your machine, name another server in `app/.env.local` (`POB_BACKEND=http://...`); the default is `http://127.0.0.1:8092`. Ask the engine directly: `python web/scripts/engine.py --help`. Measure a build at many levels: `python web/scripts/walk.py --help`.

`deploy.sh --sync` only copies the files to the Docker host. The hourly update builds from there as soon as there is a new version of the original, so do not copy anything unfinished.

### Checks

Run `bash web/scripts/check.sh` before you say that something works. The single parts:

| Check | Command | What it shows |
|---|---|---|
| **Everything at once** | `bash web/scripts/check.sh` | Build, models, self-check, comparison with the original and connector. Only needs Docker and Python on your machine |
| Self-check | `docker run --rm --init pob2-web:latest node dist/selfcheck.js` | Every feature works with real builds; saving and loading again changes no number |
| Comparison with the original | `bash tests/parity/run.sh <url>` | For the test builds, the web version gives exactly the numbers of a plain run of the original |
| Assistant | `python tests/assistant-check.py <url> <build> [edit]` | Tool loop, proposal, apply, undo (against `tests/mock-model.mjs`) |
| Combo model | `luajit tests/model/plant_trigger_test.lua engine/model` (in the engine image) | The simulation against cases worked out by hand |
| Army model | `luajit tests/model/army_test.lua engine/model` (in the engine image) | Army, commands and planner against cases worked out by hand |
| Order of the passives | `luajit tests/model/steps_test.lua engine/model` (in the engine image) | The search for the way, levels of the points, joining of stages |
| Data corrections | `luajit tests/model/overlay_test.lua engine` (in the engine image) | Changes of the preview variants act exactly once, and only where the old value is still there |
| MCP connector | `python tests/mcp-check.py <url> <build>` | Protocol, briefing, tools, proposal cards, modes |
| Page | `node tests/ui/look-views.mjs <build>` | Clicks through all views with an invisible Chrome and takes screenshots. There is one more script for each larger feature (`look-*.mjs`) |
| Pictures on this page | `node tests/ui/readme-shots.mjs` | Takes them again, into `docs/images` |

### Preview variants

The live site only follows released versions. Next to it, two preview sites can be run that show what is coming. Both are marked as a preview on the start page, in every build and in the assistant's briefing.

| Variant | Port | Base | What we change |
|---|---|---|---|
| `reviewed` | 8093 | Unreleased development version of the original, fixed to a reviewed commit | [engine/changes/reviewed.lua](engine/changes/reviewed.lua): effects that were lost through renamed stats and new wordings, and Added Attack Time. Made for patch 1.0, out of date since version 0.26.0 |
| `notes` | 8094 | Released version 0.27.0, out of date since 0.28.0 has the data of patch 1.0.1 | [engine/changes/notes.lua](engine/changes/notes.lua): the numbers of patch 1.0.1 for existing skills, supports, passives, item modifiers and bases. New gems, items and passives are missing. What is in and what waits is in [docs/GAME-FACTS.md](docs/GAME-FACTS.md#patch-101) |

The original stays untouched here as well: [engine/overlay.lua](engine/overlay.lua) changes the data in memory after loading, and only if `POB_VARIANT` is set. It can change values of skills, gems, minions and item bases, the quality bonus of a gem, the range of an item modifier, lines of passives and the wording the parser reads. Every change first checks whether it is still needed. If the original fixes something itself, our correction drops out and is reported as skipped.

```bash
bash web/scripts/review-dev.sh            # review the newest development version
bash web/scripts/variants.sh              # build, check and start both variants
bash web/scripts/variants.sh reviewed     # only one
bash web/scripts/variants.sh --stop       # remove both again
```

To take over a new development version: run `review-dev.sh`, go through differences and lost effects, add missing corrections to `reviewed.lua`, then put the commit into [variants.json](variants.json) and start `variants.sh reviewed`. Nothing is taken over automatically.

Known gaps of `reviewed`:

- Uniques whose lines are drawn at random (Pale Sovereign's Demand) are not in the list.
- What a game patch changes about skills comes with the next release of Path of Building. Where we stand with the latest one is in [docs/GAME-FACTS.md](docs/GAME-FACTS.md#patch-100c).
- Umbral Well (Abyssal Lich) uses the bonuses from before patch 1.0. They are fixed in the engine's code and cannot be changed through data.
- Many passives have no effect in the calculator, in the released version as well (about 1,200 of 6,600 lines, mostly conditions or utility). `review-dev.sh` only names what was lost compared with the released version.
- "Maximum Darkness" does not count on purpose: since 1.0, Darkness is a resource of the Shadow, and Nightguard is the former one.

[review/builds-1.0.0/](review/builds-1.0.0/) holds two of the ready-made builds with items by the rules of 1.0, from the time before a released version had that data.

[review/claims-1.0.0.json](review/claims-1.0.0.json) holds the numbers from the patch notes that are checked against (skills and supports with stat, old and new value and gem level, item modifiers, passives and gem quality). `disputed` means that patch notes and game data disagree, and poe2db confirms the game data.

## Licence

[MIT](LICENSE). Path of Building and NeverSink's filter are under the MIT licence of their authors, game data belongs to Grinding Gear Games.

This is a fan project. It is not affiliated with or endorsed by Grinding Gear Games or the Path of Building Community.
