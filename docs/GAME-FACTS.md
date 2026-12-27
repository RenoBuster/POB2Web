# Facts about the game that its data does not tell

Path of Exile 2 at patch 1.0 (December 2026). Everything that can be read from the data files is left out; ask the engine for that. "Seen in the game" was tried by a player, "guides" was read in several player guides and not tried by us, "open" is an assumption that a number here rests on.

Add to this list when you learn something, with the date. Correct it when a patch changes it.

## The build planner in the game (`.build` files)

| Fact | How we know |
|---|---|
| Passives outside their `level_interval` are hidden. The active ones get turquoise rings and lines between them. | Seen in the game, 14 Dec 2026 |
| With a range per single point there is nothing to see. A whole stretch of the way has to become active at once. | Seen in the game, 14 Dec 2026 |
| A passive has the fields `id`, `level_interval`, `weapon_set` and `additional_text`, nothing else. Which attribute to choose can only be said in the text. | Official description of the format |
| Meta gems are not shown. Skills that an ascendancy grants are not cut from gems, so what to socket into them is said at the passive. | Official description, and our decision |
| How long a note may be before it becomes hard to read. | Open |

## Spirit and skills

| Fact | How we know |
|---|---|
| Some skills (`ReserveInAllSets`: Ravenous Swarm, Convalescence, Blink and others) take their Spirit in every weapon set. A sceptre gives its Spirit only in the set it is in. A second buff then does not switch on although there seems to be enough. Tick the others only for the set with the sceptre. | Seen in the game, 15 Dec 2026 |
| The first two Skeletal Warriors of a sceptre are free, each further one costs Spirit. | Data, and guides |
| Minions and Bind Spectre are cut from Uncut Skill Gems, buffs such as Raging Spirits from Uncut Spirit Gems. The first of those is level 4, for character level 10. | poe2db, guides |
| Support gems of tier 1 to 5 drop from item level 1, 16, 33, 45 and 55. Ascendancy points come with trials of area level 22, 38, 60 and 80. | poe2db |
| Each support of one colour needs 5 of its attribute, added up over all of them. | Data |
| How often a Demon Magus casts. He makes the player pay half the mana. | Open |

## Minions

| Fact | How we know |
|---|---|
| Raging Spirits only come when the player casts a fire spell. Flame Wall brings two per cast at any gem level. Elemental Weakness brings one, two with Spell Cascade. Ten at most. | Guides |
| Last Gasp on Raging Spirits protects them from a deadly hit. It does not make them live longer otherwise. | One player's statement, 2025 |
| Vaal Guards that throw grenades live in the Library of Kamasa and in Utzaal (Act 3) and in maps. Three different monsters have this name. | Data, and guides |
| All three grenades of a throw hit the target. | Open. The notes give the number for one of three as well. |
| Each Skeletal Sniper has its own cooldown for its command. | Open. Without it the Grave Commander does less than half. |
| Unholy Might from Necromantic Conduit only reaches allies in the Presence (4 metres at first) and stops at Low Mana (35%). | Data, and guides |
| Danse Macabre needs a second Skeleton, otherwise Pain Offering does nothing. | Data |

## Attributes

| Fact | How we know |
|---|---|
| A small attribute passive can be switched to another attribute later, for gold and without giving it back, in the same place where passives are refunded. | Wiki, forum and two guides, Dec 2026. Not tried by us |
| Support gems need 5 of their attribute each, all of them together. Skill gems and items only count with the highest requirement. | Data |
| People rarely wear the items of a plan, so a fixed choice for these passives is wrong for most of them. Every text about them has to say what is needed and what to take instead. | The project's owner, Dec 2026 |

## Terms on unique items

Numbers the game data of Path of Building does not have. Read on poe2db.tw on 17 December 2026 (the page of each term, and Keywords).

| Term | What it does |
|---|---|
| Headhunter | 73 monster modifiers can be taken over, 24 of them with a published effect for the player. Rare monsters have up to 4 by default. |
| Druidic Prowess | 10% increased Skill Speed each, 3 at most, 10 seconds |
| Dark Whisper | 4% increased Curse Magnitude each, 10 at most, 8 seconds. When they end: 3% of Life, Mana and Energy Shield lost for each |
| Unbound Potential | 20% increased Damage, 10% increased Armour and Energy Shield each, 10 at most, one lost every 5 seconds |
| Fragile Regrowth | All are lost when hit, each recovers 10% of maximum Life and Mana over 4 seconds. 10 at most |
| Critical Weakness | +1% to Critical Hit Chance against the target each, 10 at most, 8 seconds |
| Withered | 5% increased Damage over Time taken each, 10 at most |
| Finality | 100% increased Critical Hit Chance with Final Strikes |
| Fear Incarnate | 10% increased Culling Strike Threshold each, 20 at most, 10 seconds |
| Sundered Armour | 25% increased Physical Damage taken from Hits |
| Overflow | Recovery can go up to 1.5 times the maximum |
| Runic Influx | 40% less Damage taken from Hits that falls to 10% over 10 seconds and rises again; the other way round for Damage over Time. 25% of both on average |
| Leviathan Scales | 4% more Armour and +25% of Armour also applies to Lightning Damage each, 10 at most, one lost when Stunned |
| Aftershock | The damage of the initial impact again, in the same area, if nothing else is said |
| Ancestral Boost | 30% more damage and 25% increased area. Strikes get two spirits that Echo them instead; the engine counts those as two more targets |
| Corrupted Blood | Doubles the Life lost until it is used up. Up to half of the maximum Life by default |
| Aggravated Bleeding, Aggravated Ignite | 100% extra damage |
| Soul Eater | 1% increased Skill Speed for each Soul, 50 at most, one lost every 0.5 seconds after 4 seconds without a new one |
| Rage | 1% more Attack damage each, 30 at most, one lost every 0.2 seconds after 4 seconds without a new one |
| Broken Armour | Fully Broken for 15 seconds (4 on players): no Armour and 25% increased Physical damage from Hits |
| Culling Strike | Normal 35%, Magic 20%, Rare 10%, Unique 5% of Life |
| Spirit Of The Boar on a player | 20% of Damage as Extra Physical, 8% reduced damage taken, 50% increased Magnitude of Bleeding |
| Charges | Nothing by themselves, 15 seconds, 3 of each kind by default |
| Exposure | 30% by poe2db.tw, 20% in Path of Building. Open which is right |
| Lucky, Unlucky | Rolled twice, the better or the worse counts. Damage of monsters varies by 20% (game data), so Unlucky is 6.7% less on average |

## The search box of stash and vendors

| Fact | How we know |
|---|---|
| `"a\|b"` finds either, `"a" "b"` needs both, `"!a"` excludes. Upper and lower case do not matter. `^`, `$`, `\d`, `.+` and `[3-9]` work. | Guides, Dec 2026 |
| At most 250 characters. An older guide says 50. | Guides, Dec 2026. Open |
| Whether items in the inventory light up as well. | Open |

## Item filters

| Fact | How we know |
|---|---|
| The first block that matches an item decides. | Official description |
| A name the game does not know can keep the whole filter from loading. | Official description, and guides |
| Unidentified items only show base, item level and tier. | Official description |

## Hands

| Fact | How we know |
|---|---|
| Two Sceptres cannot be held at the same time. One can be in either hand, next to any other one-handed weapon, a Focus or a shield. Path of Building 0.26.0 lets one put in two. | Wiki, and none of 125 builds of other players |

## Patch 1.0.0c

Out on 16 December 2026 in the evening (US), with three hotfixes since. [Patch notes](https://pathofexile2.com/community/post/12865). Path of Building 0.26.0 is two days older. This is what changes numbers, and where we stand on 17 December.

| Change | Here |
|---|---|
| Igniferis gives 4 Life per 0.5 regenerated Life per second instead of 0.2 | Done, and in the original since 0.27.0 |
| Atsak's Sight Poisons with Ambushing Hits instead of Critical Hits | Done, same place |
| Thunderstep drops now | Done, with its current lines |
| Fire spells of a Demon Magus bring Raging Spirits | Done, `engine/api/army.lua`. How often he casts is a guess (half of the time) |
| Explosive Shot: 20% Quality gives 20% more Reload Speed instead of 30% more Ignite Magnitude | Waits for the original |
| Perfect Draw (Makoto): 20% Quality gives 20% increased Cooldown Recovery Rate | Waits for the original |
| Warmth (Igniferis): Quality raises the speed of Recoup instead of Life Regeneration | Waits for the original |
| Keeper of the Flame attacks twice as fast as before, as it was meant to | Nothing to do: that was an error of the game, not of the data |
| Volcano channels faster, Blazing Glare grows with its level | The same |
| Living Bomb, Untether and Ruzhan's Brand can be supported by Spell Cascade | Waits for the original |

Version 0.27.0 of 20 December 2026 fixed Enfeeble, which did nothing in 0.26.0 (#2853).

## Patch 1.0.1

Out on 23 December 2026. [Patch notes](https://pathofexile2.com/community/post/24252). Path of Building 0.28.0 of 24 December has its data. Until then the preview variant `notes` (port 8094) ran release 0.27.0 with its numbers, from [engine/changes/notes.lua](../engine/changes/notes.lua); the table says what that preview held. Of its changes, 0.28.1 has all but two: the line about Mana Cost Efficiency of Potent Incantation, and the lower attribute requirements of level 54 body armours ("roughly 8%" in the patch notes, unchanged in the data).

What 0.28.0 and 0.28.1 changed for minions:

- Ravenous Swarm counts as undamageable, so Feeding Frenzy no longer supports it. The two presets with it have Concentrated Area there now; the swarm survives more without Feeding Frenzy's extra damage taken.
- The data export of 1.0.1 lost the value of `active_skill_attack_speed_+%_final` for four minions: Raging Spirits lack their 40% more attack speed, three spectres their 10% less. The army model fills the values in, see `withLostAttackSpeed` in [engine/minion_damage.lua](../engine/minion_damage.lua). The engine's own minion numbers stay as they are.
- Generic Exposure is 30% now, as poe2db.tw has it. The estimates of uniques use 30% as well.

| Change | In the preview of 0.27.0 |
|---|---|
| Fire Trap, Cyclone, Worldcutter and its Blood Pools, the Sand Disks of Sword Slash, the Backstab of Shadow Extraction | Done |
| Mana cost of six Crossbow skills, Streamlined Rounds without its higher cost | Done. Four of the six reductions are given as "approximately" in the patch notes |
| Aftershocks of Molten Fissure skills, Multitrap, Contingency Plan, Buried Blades, Intimidate, Blade Vortex, Poison Trap, the quality of Living Bomb | Done. Intimidate gets the 7 shockwaves of gem level 20 at every level |
| Adaptive Skin, Burnout, Firestarter, the three Walker notables, Potent Incantation, Entwined Realities (Oracle) | Done. The new line of Potent Incantation about Mana Cost Efficiency is not read by the calculator |
| Fire, Cold, Lightning and Chaos Damage on rings, Spell Damage on amulets | Done for crafting. Existing items keep their values until a Divine Orb |
| Runeforged Exquisite Vest, attribute requirements of level 54 body armours | Done. The requirements are "roughly 8%" lower, rounded here |
| New supports, new amulets, the Bat Idol, new passive clusters, Explosives Expert, Shaper of Storms and Shaper of Winter as one node | Waits for the original: new things and new connections cannot be made from numbers |
| Breath of Fire, Ice and Lightning, and the Flammability passives of the Witch area get increased damage | Waits: the patch notes give no numbers |
| Prospero's Coin, the Killstreak of the Soul Collector, Queen's Procession, Cadigan's Forge | Waits: mods of a new item, or rules in the engine's code |
| How often modifiers appear, two Puppet Master modifiers on Sceptres | Waits: Path of Building has no weights, and the two modifiers are not in its data |
| Trap limit 7 instead of 5 | Nothing to do here: Path of Building reads a constant under another name and has no base limit |
| Demon Magus casts while moving, Ravenous Swarm counts as undamageable for support gems, other fixes | Nothing to do: behaviour the calculator does not model. Whether a support on Ravenous Swarm stops working is not in the data either |

## Quest rewards

16 rewards of campaign quests give 100 Spirit, 20 and 5% more Life, 5% more Mana and 10% to each elemental Resistance without a choice, and seven with one. The levels of the areas are from the data of Path of Building 0.26.0. Three more (Uhtred's, Vorana's and Medved's Boon) are in the data since 0.27.0; their internal names speak of Logbook quests, and from which level on they can be had is not known.

## What players did

A snapshot of poe.ninja from 13 and 14 December 2026, to judge a build by. It ages quickly.

- Of 2,258 characters with Vaal Guards 90% were Infernalists and 3% Liches. 71% had Raging Spirits, 71% Ravenous Swarm.
- 17 December 2026, 1,278 Infernalists with Vaal Guards: Bones of Ullr 73%, Prism Guardian 34%, Ventor's Gamble 16%, Enfolding Dawn 15%, Trenchtimbre 14%, Bonemeld 13%, Evergrasping Ring 12%, Darkness Enthroned 6%. Rare helmets 100%, gloves 97%, belts 85%, amulets 83%, body armours 74%.
- 23 strong Infernalists: their Vaal Guards survived an elemental hit of 7,300 to 37,100, half of them 14,000 or more. 22 had Loyal Hellhound, 22 Vassal of K'Tash, 21 a Skeletal Cleric, and all of them passives for the life or resistances of their minions.
