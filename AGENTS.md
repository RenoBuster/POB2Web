# Path of Building 2, web version: guide for coding agents

A web interface for [Path of Building 2](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2) (PoB), the build planner for Path of Exile 2, with an assistant that people connect with their own model. The original calculation engine (Lua) runs unchanged on the server. This repository is everything around it.

Read this file first. Then, depending on the job:

| Job | Read |
|---|---|
| A new version of Path of Building or a game patch is out | [docs/UPDATING.md](docs/UPDATING.md) |
| You touch a build, a model or anything the game decides | [docs/GAME-FACTS.md](docs/GAME-FACTS.md) |
| You want to know what a feature does and why | [README.md](README.md) |

## Set up

This repository is a folder named `web` **inside** a checkout of Path of Building. All paths in the code rely on it.

```bash
git clone --depth 1 --branch master https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2.git pob2
cd pob2
git clone https://github.com/RenoBuster/POB2Web.git web
docker compose -f web/compose.yml up -d --build     # http://localhost:8092
```

`master` holds the released versions; without it you get the development branch.

You need Docker with Compose, and Python 3 for the tools. Node 22 only to work on the page. The first build takes some minutes because it compiles LuaJIT.

On Windows run everything below in Git Bash. PowerShell takes the quotes out of JSON parameters, and its `bash` may be the one of the Linux subsystem.

`git` commands inside `web/` belong to this repository, outside of it to Path of Building. Check where you are before you commit.

## Check your work

```bash
bash web/scripts/check.sh          # builds, checks types, models, every feature, parity, connector
bash web/scripts/check.sh --keep   # and leaves it running on http://127.0.0.1:8099
```

It needs about three minutes after the first build and touches nothing that is already running. Run it before you say that something works. It must end with `All good.`, and `"notes"` in the self-check should be empty: notes name things that are suspicious but not broken.

The self-check is one program and cannot run a single check. To repeat only that step after `check.sh` has built the image: `docker run --rm --init pob2-web:check node dist/selfcheck.js`. It prints what failed as JSON; what the engine said goes to stderr.

## See your work

Running the page from the sources, with changes showing at once:

```bash
docker compose -f web/compose.yml -f web/compose.dev.yml up -d --build   # server on 8092, reads web/engine from disk
cd web/app && npm install && npm run dev                                  # page on http://127.0.0.1:5183
```

A change in `app/` shows at once, one in `engine/` after `docker compose -f web/compose.yml -f web/compose.dev.yml restart`, one in `server/` after building again. The page talks to `http://127.0.0.1:8092`; for another server put `POB_BACKEND=http://...` into `app/.env.local`.

For pictures without a person: `node web/tests/ui/look-views.mjs <build.xml>` clicks through with an invisible Chrome and writes screenshots (`npm install` in `web/tests/ui` first; set `POB_URL` to the address). There is one such script per larger feature. If the look of the page changed, take the pictures of the README again with `tests/ui/readme-shots.mjs`.

## Ask the engine

Measure, do not guess. This is the fastest way to learn anything about a build or the game data:

```bash
python web/scripts/engine.py --build web/presets/raging-swarm-lich.xml army.get
python web/scripts/engine.py build.new '{"classId": 1, "level": 90}' skills.searchGems '{"query": "spirit"}'
python web/scripts/engine.py --build my.xml --save changed.xml items.setNote '{"slot": "Ring 1", "note": "Cold resistance first."}' --only ok
python web/scripts/walk.py web/presets/raging-swarm-lich.xml     # the same build at 17 levels on the way to 90
```

Changes under `web/engine` count at once, no build needed. From Python, `run()` and `with_build()` take lists of calls; independent measurements go into threads. Methods are whatever `api.register("name", ...)` defines in `web/engine/api/*.lua`.

A build can hold several passive trees, skill sets and item sets, and **every method only sees the ones that are open**: `skills.list`, `build.violations` and all numbers. `sets.get` lists them, `sets.use '{"kind": "skills", "id": 2}'` opens one (`kind` is `tree`, `skills` or `items`), `build.setLevel` sets the level that fits. Before you save, open the sets again that were open before: a build is saved with them, and that is what people see first.

## What must stay as it is

The ground rules of the project. Some were set by its owner, some came from something that went wrong. Keep them unless the person you work for says otherwise.

1. **Never change Path of Building itself** (`src/`, `runtime/`, `spec/`). Corrections are made at run time, from our side: [engine/minion_damage.lua](engine/minion_damage.lua) wraps two functions while the army is measured, [engine/api/army.lua](engine/api/army.lua) adds what the engine does not know about minions, and [engine/overlay.lua](engine/overlay.lua) changes data in memory, only in a preview variant (`POB_VARIANT`). That is why a new version can be taken over without conflicts. Do not fork Path of Building and do not push there.
2. **The rules of the game come from the engine and its data only**, never from what a model remembers. Every change the assistant makes passes [engine/api/rules.lua](engine/api/rules.lua) as a whole, or is refused as a whole. No invented items, modifiers or gems: items are put together in [engine/api/crafting.lua](engine/api/crafting.lua) from the game's lists. Uniques that the release lacks come from [scripts/unique-data.py](scripts/unique-data.py), which only takes lines that are in the exported data; never write one by hand.
3. **A number that is not Path of Building's own says so.** Combo DPS and Army DPS are models. Each names its assumptions, where its values come from, and what the result becomes if an assumption is wrong. Extend that, do not drop it.
4. **The parity check must show 0 different values.** If it does not, we broke something.
5. **Everything here is in English:** interface, builds, documentation, comments and commit messages. Game terms are written exactly as the game spells them. Texts in the page go through `t()`.
6. **Nothing a person types to the assistant is stored**, API keys stay in their browser, and the connector address is a secret like a password. Never log or commit any of them.
7. **The live service follows released versions of Path of Building** (`master`), not its development branch.
8. **Only what the game offers itself is used**: build files, item filters, the search box, text copied with Ctrl+C. Nothing here reads the game's memory or sends input to it.
9. **No prose from patch notes and no names of other players** in the repository. Numbers and their source are fine.

## How it fits together

```
browser (app/)  --HTTP-->  server (server/)  --JSON lines-->  engine worker (engine/worker.lua)
                              |                                  one LuaJIT process per open build,
                              |                                  running src/ with HeadlessWrapper.lua
   chat application  --MCP----+
   model of the person's choice  <--  assistant (server/src/ai/)
```

| Where | What |
|---|---|
| `engine/worker.lua` | Starts the original engine without a window, answers one JSON document per line. |
| `server/src/icons.ts`, `app/src/tree/textures.ts` | The pictures of the passives. The original ships them as textures; the server packs the ones a tree needs, the page unpacks them. `tests/textures/compare.py` checks the decoders. |
| `engine/quests.lua`, `engine/api/quests.lua` | Rewards of quests. The original has them as passives without a connection, we add the level and the area, and carry them over from builds of before 0.27.0. |
| `engine/game_data.lua` | Adds uniques to the list to choose from that the release does not have yet (`game_uniques.lua`, made by `scripts/unique-data.py`). |
| `engine/api/*.lua` | The methods. They call the engine's own objects (`build.spec`, `skillsTab`, `itemsTab`, `configTab`, `calcsTab`) and turn results into plain tables. `init.lua` has the helpers and the list of files to load. |
| `engine/model/*.lua` | Our own models as plain functions without the engine: an army of minions, two skills used in turn, the order of passives. Tested by `tests/model`. |
| `server/src/sessions.ts` | One build per session: undo, saving, `call`, `trial` (try something, then put it back), `batch` (all or nothing). |
| `server/src/ai/` | `prompt.ts` is the briefing every model gets, `tools.ts` the tools, `actions.ts` the changes it can make, `mcp.ts` the connector, `providers.ts` the model services. |
| `server/src/filter/`, `server/src/highlight/` | Item filters and search texts for the game, written from facts the engine delivers. |
| `server/src/selfcheck.ts` | Proves every feature with real builds. Decides whether an update goes live. |
| `app/src/` | React. `store.ts` holds the state, `views/` the screens, `tree/` draws the passive tree. |
| `presets/` | Ready-made builds: `<id>.xml` is the build, `<id>.json` its card on the start page. |
| `scripts/` | Checking and measuring (`check.sh`, `engine.py`, `walk.py`), deploying and the hourly update on a server. |

## Recipes

**A new engine method.** Write it in a file under `engine/api/` with `api.register("thing.get", function(params) ... end)`. A new file also goes into the list at the end of `engine/api/init.lua`. Errors meant for people: `api.fail("text", "code")`. Empty tables need `api.array({})` or `api.object({})`, otherwise JSON cannot tell them apart. If the method only reads and its name does not match `READ_ONLY_PATTERN` in `server/src/sessions.ts`, add it to `READ_ONLY_PREFIXES`; otherwise the server saves the build after each call to see whether an undo step is due. The page reaches a method with `call("thing.get", {...})` from the store, provided the word before the dot is listed in `RPC_METHOD` in `server/src/index.ts`; a new word has to be added there, unless the method is not meant for the page. Then add a check to `selfcheck.ts`.

**Comparing "what if".** Use `api.whatIf` or `api.calculator()`, not the engine's calculator directly: ours also covers Combo DPS, Army DPS and skills that a passive grants. After changing the build itself, call `api.recalc()`.

**Something that takes longer than a few seconds.** Run it in `sessions.trial`, so that the build is untouched, and split it into calls that stay well below `POB_CALL_TIMEOUT_MS` (45 seconds). Within one trial the build keeps what the previous call changed, so put back what you changed. Keep the result by the hash of the build, as the guide in `server/src/index.ts` does.

**A new tool for the assistant.** Reading: an entry in `READ_TOOLS` in `server/src/ai/tools.ts` and a `case` with the same name in the `switch` further down. Changing: an action in `actions.ts`, which then passes the rule check by itself, and its type and fields in `ACTION_SCHEMA` in `tools.ts`, otherwise no model can send it. Explain in `prompt.ts` when to use it; models do not find tools that nobody mentions.

**A new pair of skills for Combo DPS.** An entry in `KINDS` in `engine/api/combos.lua`.

**A line of a unique item that the engine does not know.** An entry in `M.translations` in `engine/unique_effects.lua`: the wording, and the same thing in words the engine's own parser reads. Only where the meaning is clear, with the share of the time if there is one, and never only the bad or the good half of an item. The kinds are explained above the list: words for the parser, modifiers made directly, a share of the time, a situation, a list to draw from (`engine/unique_pools.lua`), or an explanation with the numbers of the build. Name the source of every number. If it also depends on the fight, it belongs into `engine/unique_estimates.lua` instead, with what it assumes in `estimate`; the span and a sum of its own come by themselves. Look first whether the engine has a name for the effect and only lacks the wording ("Inevitable", for example): then use that. Mistakes that were made here: a modifier without a condition on armour or a weapon is local to the piece (`M.global`), minions and Damage over Time are not hits of the player (`playerHits`), and an effect that is switched on already must not be added again (`ALREADY`). An empty list of modifiers without `extra` is no gap: the original handles that line elsewhere. But a line it reads can still count for nothing because it waits for a value from the Config tab: those belong into `M.silent` in `unique_estimates.lua`. If you put an item on to measure something, use `api.tryOn`: the engine switches skills off for good when a weapon changes.

**A ready-made build.** The long way, because the short one produced bad builds:

1. Look at what players actually do before optimising: passives, supports, which minions, what triggers what. Where a build differs from nearly all of them, find out why.
2. Give skill sets and item sets names with levels ("Level 14-42", "Level 43+"). They become the stages of the guide and of the item filter.
3. Walk through the levels with `scripts/walk.py`: it gives the build at each level only the gems, supports, passives, quest rewards and Spirit that exist by then. Look for dips, for requirements that are not met, and for "not yet" on something the stage depends on. Its gear is the gear you put into the item set, so make that modest: `items.affixes` with the item level shows which tiers are possible, `items.craft` builds the item, and a second item set with lower tiers shows how much the build leans on them. `build.violations` must be empty with the sets of the last levels open.
4. Check the whole passive tree at the end, not only what was added last. Take each passive out once and look for those that change nothing, and look for a shorter way between the clusters. A build here walked over three Archon passives that did nothing for it, until a player saw it; a way over attribute passives was two points shorter. Think of jewel sockets too: no ranking proposes them, because they are empty.
5. Look at what the numbers do not show, see below.
6. Write notes at gems, slots and passives for someone who is playing, in terms of what they see there: "with 130 Spirit", not "at level 14". The methods are `skills.updateGem` with `note`, `items.setNote`, `tree.setNote`, and `build.notes.set` for the page of notes; all of them replace what was there.
7. Save it with the engine version you measured with, name that version in the notes, and say what is open.

## What the numbers do not show

Every one of these has misled an earlier version of a build here.

- **Defensive skills do not move the effective hit pool.** Of about 200 skills tried one by one, none changed `TotalEHP`. Rankings will therefore never propose them. Think of them yourself.
- **Army DPS has nobody hitting back.** On its own it favours minions that die at once. Look at `ArmyElementalMaximumHitTaken` as well.
- **Conditions may never be met.** "If you have Hit Recently" is worth nothing to someone who only commands minions. `rank_supports` marks some of these, not all.
- **The sample gear is better than what players have.** At level 16 ours had 224 Spirit, a real character 145.
- **Exports from poe.ninja are incomplete.** The chosen monster of a Spectre gem and spells inside a Demon Magus are missing, and minions are often counted as 1. Use `minions.choose` and `army.plan` before you compare.
- **Gems can exist in the data and not in the game.** `api.cannotBeCut` finds supports that no gem gives any more; bases tagged `demigods` are old race prizes.
- **Passives can share a name.** There are two called Living Death. Use ids.
- **Not every passive in the data can be taken.** `tree.static` also lists about 170 that only an Oracle can reach, some of them very good for minions. `tree.path` says so.

## Traps in the code

- The engine is LuaJIT (Lua 5.1 with bit operations). Tabs for indentation everywhere, Lua and TypeScript.
- Anything the engine prints goes to stderr. Standard output belongs to the protocol.
- Path of Building saves passive notes in random order. Compare builds with `steady()` from `server/src/steady.ts`, not as text.
- A build that an older engine saved may change once when it is loaded and saved again, because the new engine fills in fields. Save presets again after an update.
- Over plain HTTP on a local network the browser has no clipboard API and no `crypto.randomUUID`. `copyText` in `app/src/format.tsx` handles the first.
- On a server set up with `scripts/install-update-task.sh`, the hourly task builds from `~/pob2-web/repo/web` as soon as there is a new version of Path of Building, and goes live on its own when the self-check passes. Never put unfinished work there. `deploy.sh --sync` and `dev-sync.sh` do exactly that, and so do `variants.sh` and `review-dev.sh`, which call the first.
- `scripts/deploy.sh`, `variants.sh`, `review-dev.sh`, `dev-*.sh` and `tests/parity/run.sh` work over ssh on a host named by `POB_DOCKER_HOST`. `check.sh`, `engine.py` and `walk.py` only need Docker where you are.
- The preview variants (`variants.json`, `engine/changes/`) come from the weeks before version 0.26.0 had the data of patch 1.0. They still work as a pattern for next time; their corrections are out of date.

## When you are done

Say what you checked and what you did not. Keep `README.md` and these files in step with the code. If you learned something about the game that is not in its data, add it to [docs/GAME-FACTS.md](docs/GAME-FACTS.md) with the date and how you know.

## Licence

The code here is under the MIT licence, see [LICENSE](LICENSE). Not ours, and under their own terms: Path of Building (MIT, not part of this repository), NeverSink's filter in `filters/neversink` (MIT, its licence lies next to it), and the game data of Grinding Gear Games, from which `engine/game_items.lua`, `engine/passive_ids.lua` and the numbers in `review/` are taken. Keep these notices when you copy something.
