-- A step-by-step guide for the build planner inside the game.
--
-- Path of Exile 2 reads *.build files (https://www.pathofexile.com/developer/docs/game, version 1,
-- experimental). Ids, item texts and the ascendancy come from the original's own export
-- (Modules/BuildExportPoE2). It writes the finished build only. Here every entry also says from which
-- level on it counts, so that the game shows each step when the character gets there:
--   passives   in the order in which they are worth taking, with the level of each point
--   skills     from the skill sets whose names carry levels ("Level 1-21"), see sets.lua
--   items      likewise from the item sets
--
-- As far as known the game only hides entries outside of their levels. Each thing is therefore
-- listed once, with one stretch of levels, instead of several complete versions side by side.
--
-- This call changes sets and level while it measures. The server runs it on a copy of the build.
local api = require("api.init")
local steps = require("steps")
local passiveIds = require("passive_ids")

local s_format, m_max, m_min = string.format, math.max, math.min

-- Area level at which each pair of ascendancy points can be had (poe2db.tw, Ascendancy class).
local ASCENDANCY_LEVELS = { 22, 38, 60, 80 }
-- Item level from which uncut support gems of each tier drop (poe2db.tw, "Tier: 2 (Item Level 16)").
local SUPPORT_LEVELS = { 1, 16, 33, 45, 55 }
-- What survivability counts for next to damage when the order of the passives is decided.
local DEFENCE = 0.5
-- The same for how hard a hit the minions survive: an army that dies deals nothing.
local MINION_DEFENCE = 0.35
-- A passive that leaves the character without mana regeneration (Necromantic Conduit before Soulless
-- Form, for example) is worth less than nothing at that point, whatever it does for the damage.
local NO_MANA = 200
-- And what it costs when the mana that keeps an army going does not come back: so much at no
-- regeneration at all, nothing once it covers the need.
local SHORT_OF_MANA = 60
-- A passive that grants a skill the calculator does not know or cannot rate (Demon Magus, which casts
-- whatever is socketed with it) would look worthless and come last. It counts like a tenth more damage.
local UNRATED_SKILL = 10

-- ---------------------------------------------------------------- stretches of levels

local function at(list, level)
	for _, stretch in ipairs(list) do
		if level <= stretch.to then return stretch end
	end
	return list[#list]
end

-- ---------------------------------------------------------------- measuring

-- What a part of the tree is worth, with the sets that belong to a level.
local function newScale(skills, items, seconds)
	local scale = { deadline = os.clock() + seconds, measured = 0 }
	local current
	-- The build remembers one main skill, for the set that is open. In the others it is the first skill.
	local openSet, openMain = build.skillsTab.activeSkillSetId, build.mainSocketGroup

	function scale.enter(level)
		local skill, item = at(skills, level), at(items, level)
		local key = skill.id .. "/" .. item.id
		if current == key then return end
		current = key
		api.useSet("skills", skill.id)
		api.useSet("items", item.id)
		build.mainSocketGroup = skill.id == openSet and openMain or 1
		for index, group in ipairs(build.skillsTab.socketGroupList) do
			if skill.id ~= openSet and not group.source and group.enabled and group.gemList[1] then
				build.mainSocketGroup = index
				break
			end
		end
		if not skill.whole then
			api.handlers["build.setLevel"]({ level = skill.to })
		end
		api.recalc()
		scale.calc, scale.base = api.calculator()
		scale.stat = scale.base.ArmyBestDPS and "ArmyBestDPS" or scale.base.ComboDPS and "ComboDPS" or (scale.base.CombinedDPS or 0) > 0 and "CombinedDPS" or "TotalDPS"
		scale.known = { }
	end

	local unrated = { }
	for id, node in pairs(build.spec.allocNodes) do
		for _, line in ipairs(node.ascendancyName and node.sd or { }) do
			if line:match("^Grants Skill") then
				local known = false
				for _, group in ipairs(build.skillsTab.socketGroupList) do
					local gem = group.source == "Tree:" .. tostring(id) and group.gemList[1]
					local effect = gem and gem.gemData and gem.gemData.grantedEffect
					if effect and not (SkillType.Meta and effect.skillTypes[SkillType.Meta]) then known = true end
				end
				if not known then unrated[id] = true end
			end
		end
	end

	local function worth(output)
		local damage, pool = m_max(tonumber(output[scale.stat]) or 0, 1), m_max(tonumber(output.TotalEHP) or 0, 1)
		local mana, regeneration = tonumber(output.Mana) or 0, tonumber(output.ManaRegenRecovery) or 0
		local tough = scale.base.ArmyElementalMaximumHitTaken and m_max(tonumber(output.ArmyElementalMaximumHitTaken) or 0, 1) or 1
		local need = tonumber(output.ArmyManaPerSecond) or 0
		local short = need > 0 and math.min(math.max(1 - regeneration / need, 0), 1) or 0
		return { damage = damage, pool = pool, score = 100 * math.log(damage) + DEFENCE * 100 * math.log(pool) + MINION_DEFENCE * 100 * math.log(tough) - SHORT_OF_MANA * short - (regeneration < mana * 0.01 and NO_MANA or 0) }
	end

	-- The build as it stands after something in it was switched, with the passives in `taken` only.
	function scale.now(taken)
		local remove = { }
		for id, node in pairs(build.spec.allocNodes) do
			if not taken[id] and node.type ~= "ClassStart" and node.type ~= "AscendClassStart" then remove[node] = true end
		end
		local calc, output = api.calculator()
		return worth(next(remove) and calc({ removeNodes = remove }) or output)
	end

	-- What the passives in `taken` are worth together: damage, hit pool, and both as one number.
	function scale.of(taken)
		if os.clock() > scale.deadline then
			scale.late = true
			return nil
		end
		local remove, key = { }, { }
		for id, node in pairs(build.spec.allocNodes) do
			if not taken[id] and node.type ~= "ClassStart" and node.type ~= "AscendClassStart" then remove[node] = true else key[#key + 1] = id end
		end
		table.sort(key)
		key = table.concat(key, ",")
		if scale.known[key] then return scale.known[key] end
		local ok, output = pcall(scale.calc, next(remove) and { removeNodes = remove } or { })
		scale.measured = scale.measured + 1
		local found = worth(ok and output or { })
		for id in pairs(unrated) do if taken[id] then found.score = found.score + UNRATED_SKILL end end
		scale.known[key] = found
		return scale.known[key]
	end

	function scale.value(taken)
		local found = scale.of(taken)
		return found and found.score
	end
	return scale
end

-- ---------------------------------------------------------------- passives

-- The allocated passives of the active tree as a graph, the main tree and the ascendancy apart.
local function graphs()
	local spec = build.spec
	local main, ascendancy, names = { }, { }, { }
	for id, node in pairs(spec.allocNodes) do
		if type(id) == "number" and node.type ~= "ClassStart" and node.type ~= "AscendClassStart" then
			local links = { }
			for _, other in ipairs(node.linked or { }) do links[#links + 1] = other.id end
			local entry = { links = links, target = node.type == "Notable" or node.type == "Keystone" or node.type == "Socket", node = node }
			if node.ascendancyName then ascendancy[id] = entry else main[id] = entry end
			names[id] = node.dn
		end
	end
	local function starts(nodes, start)
		local out = { }
		for id, entry in pairs(nodes) do
			for _, other in ipairs(entry.links) do
				if other == start then out[#out + 1] = id end
			end
		end
		table.sort(out)
		return out
	end
	steps.targets(main)
	steps.targets(ascendancy)
	return { nodes = main, starts = starts(main, spec.curClass and spec.curClass.startNodeId) },
		{ nodes = ascendancy, starts = starts(ascendancy, spec.curAscendClass and spec.curAscendClass.startNodeId) }
end

-- The release 0.25.0 has names where the ids should be in its 1.0 tree, see web/scripts/passive-ids.py.
local function gameId(node)
	local general = build.spec.tree.nodes[node.id]
	local known = passiveIds[build.spec.treeVersion]
	if known and known[node.id] and general and general.stringId == general.name then return known[node.id] end
	return node.stringId
end

-- "+12% damage, +3% effective hit pool" for what lies between two states, or nothing if it is little.
local function gainText(before, after)
	if not before or not after then return nil end
	local out = { }
	for _, part in ipairs({ { "damage", "damage" }, { "pool", "effective hit pool" } }) do
		local percent = before[part[1]] > 1 and (after[part[1]] / before[part[1]] - 1) * 100 or 0
		if percent >= 0.5 then out[#out + 1] = s_format("+%.0f%% %s", percent, part[2]) end
	end
	return #out > 0 and table.concat(out, ", ") or nil
end

local function copy(set)
	local out = { }
	for key, value in pairs(set) do out[key] = value end
	return out
end

local function describe(node, entry)
	entry.id, entry.name, entry.type, entry.text = gameId(node), node.dn, node.type, build.spec.nodeNotes and build.spec.nodeNotes[node.id]
	entry.nodeId, entry.weaponSet, entry.attribute = node.id, node.allocMode or 0, node.isAttribute or nil
	return entry
end

local function planPassives(trees, scale, notes)
	local quests = { }
	for _, quest in ipairs(data.questRewards) do
		if quest.questPoints then quests[#quests + 1] = { level = quest.AreaLevel, points = quest.questPoints } end
	end
	local out, byId = { }, { }
	local taken, ascended = { }, 0
	local missing = 0
	-- A passive of one weapon set and one of the other cost a single point together, and that point
	-- has to be one of those that quests give.
	local spent = { [0] = 0, 0, 0, 0 }
	local function points() return spent[0] + m_max(spent[1], spent[2], spent[3]) end
	-- The game only marks passives whose level range holds the character's level. Marked point by point
	-- there is hardly anything to see, so a whole stretch of the way shows up at once: as soon as the
	-- target before it is reached. Nobody is left without a next stretch when quests give points early.
	local shown = { }
	local function place(node, tree)
		local mode = node.allocMode or 0
		spent[mode] = (spent[mode] or 0) + 1
		local level = steps.levelOfPoint(points(), quests)
		if mode > 0 then level = m_max(level, steps.levelOfQuestPoint(spent[mode], quests)) end
		return points(), m_min(m_max(level, tree.from), tree.to)
	end
	for number, tree in ipairs(trees) do
		api.useSet("tree", tree.id)
		scale.known = { }
		local main, ascendancy = graphs()
		-- What an earlier tree had and this one does not is given back.
		for id in pairs(taken) do
			if not main.nodes[id] and not ascendancy.nodes[id] then
				local entry = byId[id]
				taken[id], byId[id] = nil, nil
				entry.to = m_max(tree.from - 1, entry.level)
				out.lost = (out.lost or 0) + 1
				if entry.ascendancy then ascended = ascended - 1 else spent[entry.weaponSet] = spent[entry.weaponSet] - 1 end
			end
		end
		scale.enter(m_max(tree.from, steps.levelOfPoint(points() + 1, quests)))

		local function add(id, graph, entry)
			taken[id] = true
			entry.visible = m_min(m_max(entry.visible or entry.level, tree.from), entry.level)
			local node = graph.nodes[id].node
			describe(node, entry)
			entry.to = 100
			if not entry.id then
				missing = missing + 1
			else
				out[#out + 1] = entry
			end
			byId[id] = entry
		end

		local function ascend(level)
			while true do
				local free = 0
				for _, area in ipairs(ASCENDANCY_LEVELS) do
					if level >= area then free = free + 2 end
				end
				if ascended >= free then return end
				local path, target = steps.next(ascendancy.nodes, taken, ascendancy.starts, scale.value, { candidates = 12 })
				if not path then return end
				local before, visible = scale.of(taken), shown.ascendancy or 1
				for _, id in ipairs(path) do
					if ascended >= free then return end
					ascended = ascended + 1
					add(id, ascendancy, { ascendancy = true, visible = visible, step = ascended, level = m_max(ASCENDANCY_LEVELS[math.ceil(ascended / 2)] or 80, tree.from), towards = id ~= target and ascendancy.nodes[target].node.dn or nil })
				end
				byId[target].gain, shown.ascendancy = gainText(before, scale.of(taken)), byId[target].level
			end
		end

		local last = 1
		while true do
			local level = m_max(tree.from, steps.levelOfPoint(points() + 1, quests))
			last = level
			scale.enter(level)
			ascend(level)
			local path, target = steps.next(main.nodes, taken, main.starts, scale.value, { candidates = 8 })
			if not path then break end
			local before, visible = scale.of(taken), shown.main or 1
			for _, id in ipairs(path) do
				local step, when = place(main.nodes[id].node, tree)
				add(id, main, { step = step, level = when, visible = visible, towards = id ~= target and main.nodes[target].node.dn or nil })
			end
			local gain = gainText(before, scale.of(taken))
			byId[target].gain, byId[target].branch = gain, #path
			shown.main = byId[target].level
		end
		if number == #trees then ascend(100) end
		-- Passives the tree holds without a connection (from a jewel, for example) come last.
		for _, graph in ipairs({ main, ascendancy }) do
			for id in pairs(graph.nodes) do
				if not taken[id] then
					local step, when = place(graph.nodes[id].node, tree)
					add(id, graph, { step = step, level = m_max(last, when) })
				end
			end
		end
	end
	if missing > 0 then notes[#notes + 1] = s_format("%d passives have no name the game knows and are left out.", missing) end
	return out
end

-- ---------------------------------------------------------------- skills

-- Level of the uncut gem a skill needs at least. The data has none for gems that hold a monster: they
-- are made with Bind Spectre and Tame Beast, both level 7 (poe2db.tw, Uncut Skill Gem).
local BINDING_TIER = 7
local function tierOf(gemData)
	local id = gemData.grantedEffectId
	if id == "SummonSpectrePlayer" or id == "SummonBeastPlayer" then return BINDING_TIER end
	return tonumber(gemData.Tier) or 0
end

-- From which character level on a gem can be had.
local function gemLevel(gemData)
	local effect, tier = gemData.grantedEffect, tierOf(gemData)
	if effect.support then
		return not effect.isLineage and SUPPORT_LEVELS[tier] or 1
	end
	local line = effect.levels and effect.levels[m_max(tier, 1)]
	return line and m_max(tonumber(line.levelRequirement) or 1, 1) or 1
end

-- The highest level of a skill gem that a character of this level can use.
local function highestLevel(gemData, level)
	local lines, possible = gemData.grantedEffect.levels or { }, 1
	for number = 1, tonumber(gemData.naturalMaxLevel) or 20 do
		if lines[number] and (tonumber(lines[number].levelRequirement) or 0) <= level then possible = number end
	end
	return possible
end

-- The level a gem has on the way, in a set that is used up to level `to`, or nothing while it cannot be had.
local function gemAt(gem, level, to)
	local gemData = gem.gemData
	if gemLevel(gemData) > level then return nil end
	if gemData.grantedEffect.support then return gem.level end
	-- A gem far below what the character could use is kept low on purpose, as in cutText.
	local now = highestLevel(gemData, level)
	return gem.level < highestLevel(gemData, to) / 2 and m_min(gem.level, now) or now
end

-- Which uncut gem a skill is cut from.
local function cutText(gemData, level, to)
	local tier = tierOf(gemData)
	-- Persistent buffs come from spirit gems. Persistent minions do not, although they reserve Spirit too.
	local kind = gemData.tags and gemData.tags.persistent and gemData.gemType ~= "Minion" and "Uncut Spirit Gem" or "Uncut Skill Gem"
	if gemData.grantedEffectId == "SummonSpectrePlayer" then
		return s_format("Cut Bind Spectre from an Uncut Skill Gem (level %d or higher) and use it on the corpse. Disenchant the gem to bind another monster later.", tier)
	end
	-- A gem far below what the character could use is kept low on purpose, to save mana for example.
	local low = level and level < highestLevel(gemData, to) / 2
	return s_format("Cut it from an %s%s. %s", kind, tier > 1 and s_format(" (level %d or higher)", tier) or "", low and s_format("Keep it at level %d.", level) or "Recut it whenever you find a higher one.")
end

-- In which order the supports of the main skill are worth a socket: each one is taken out once and
-- the loss measured, with the sets of that stretch and the passives one has at its end.
local function supportOrder(list, scale, passives)
	local order = { }
	for _, stretch in ipairs(list) do
		scale.enter(stretch.to)
		local taken = { }
		for _, entry in ipairs(passives) do
			if entry.level <= stretch.to then taken[entry.nodeId] = true end
		end
		local with = scale.now(taken)
		local changed = false
		for _, group in ipairs(build.skillsTab.socketGroupList) do
			local found, best = { }, 0
			for _, gem in ipairs(group.enabled and not group.source and group.gemList or { }) do
				if gem.enabled and gem.gemData and gem.gemData.grantedEffect.support and gem.gemData.gameId and gemLevel(gem.gemData) <= stretch.to and os.clock() < scale.deadline + 30 then
					gem.enabled = false
					build.skillsTab:ProcessSocketGroup(group)
					api.recalc()
					local without = scale.now(taken)
					gem.enabled, changed = true, true
					found[#found + 1] = { key = gem.gemData.gameId, gain = (with.damage / without.damage - 1) * 100 }
					best = math.max(best, found[#found].gain)
				end
			end
			if #found > 0 then
				build.skillsTab:ProcessSocketGroup(group)
				table.sort(found, function(x, y) return x.gain > y.gain end)
				for place, entry in ipairs(found) do entry.place = place end
				-- Supports of a skill that does no damage are not told apart by damage.
				if best >= 0.5 then order[group] = found end
			end
		end
		if changed then api.recalc() end
	end
	return order
end

local function monsterText(id)
	local minion = id and build.data.minions[id]
	if not minion then return nil end
	-- The earliest place first.
	local places = { }
	for _, place in ipairs(minion.spawnLocation or { }) do places[#places + 1] = place end
	local function act(place) return tonumber(place:match("%(Act (%d+)%)")) or 99 end
	table.sort(places, function(a, b) return act(a) < act(b) or act(a) == act(b) and a < b end)
	return s_format("Bind this monster: <gold>{%s}%s", minion.name, #places > 0 and ". It lives here: " .. table.concat(places, ", ", 1, m_min(#places, 3)) or "")
end

-- Notes of one gem from several stretches: each with the levels it is for, the same text only once.
local function noteList(text, from, to) return text and text ~= "" and { { text = text, from = from, to = to } } or { } end
local function addNote(list, note)
	local last = list[#list]
	if last and last.text == note.text then last.to = note.to else list[#list + 1] = note end
end

local function planSkills(list, notes, scale, passives)
	local seen, left, old = { }, { }, { }
	local order = supportOrder(list, scale, passives)
	for _, stretch in ipairs(list) do
		local set = build.skillsTab.skillSets[stretch.id]
		for _, group in ipairs(set.socketGroupList) do
			-- Skills that come with an item or a passive are not cut from a gem.
			if group.enabled and not group.source then
				local active, supports = nil, { }
				for _, gem in ipairs(group.gemList) do
					local gemData = gem.gemData
					if gem.enabled and gemData and gemData.gameId then
						if gemData.grantedEffect.support then
							if api.cannotBeCut(gemData) then old[gemData.name] = true end
							supports[#supports + 1] = { key = gemData.gameId, name = gemData.name, level = gemLevel(gemData), text = gem.note }
						elseif not active then
							active = gem
						end
					end
				end
				if active then
					local gemData = active.gemData
					if gemData.tags and gemData.tags.meta then left[gemData.name] = true end
					local from = m_max(stretch.from, gemLevel(gemData))
					if from <= stretch.to then
						local entry = { key = gemData.gameId, name = (gemData.name:gsub("%s*:?%s*{0}", "")), from = from, to = stretch.to, supports = { }, lines = { }, notes = noteList(active.note, from, stretch.to), monster = api.summonKind(active) and active.skillMinion, cut = cutText(gemData, active.level, stretch.to), reserves = api.reservesSpirit(gemData) }
						if (active.count or 1) > 1 then entry.lines[1] = { from = from, to = stretch.to, count = active.count } end
						local places = { }
						for _, found in ipairs(order[group] or { }) do places[found.key] = found end
						for _, support in ipairs(supports) do
							local found = places[support.key]
							if found then support.orders = { { from = m_max(from, support.level), to = stretch.to, place = found.place, gain = found.gain } } end
							support.from, support.to = m_max(from, support.level), stretch.to
							support.notes = noteList(support.text, support.from, support.to)
							if support.from <= support.to then entry.supports[#entry.supports + 1] = support end
						end
						seen[#seen + 1] = entry
					end
				end
			end
		end
	end
	for name in pairs(old) do notes[#notes + 1] = s_format("No uncut gem gives %s, so a new character cannot have it.", name) end
	for name in pairs(left) do notes[#notes + 1] = s_format("%s is a meta gem. The game's planner does not show those yet.", name) end
	return steps.join(seen, function(before, entry)
		for _, support in ipairs(entry.supports) do before.supports[#before.supports + 1] = support end
		for _, line in ipairs(entry.lines) do before.lines[#before.lines + 1] = line end
		for _, note in ipairs(entry.notes) do addNote(before.notes, note) end
		before.monster = entry.monster or before.monster
	end)
end

-- ---------------------------------------------------------------- items

local function planItems(list, texts)
	local seen = { }
	local tab = build.itemsTab
	for _, stretch in ipairs(list) do
		local set = stretch.id == tab.activeItemSetId and tab.activeItemSet or tab.itemSets[stretch.id]
		for slotName, place in pairs(build.data.buildFileInventorySlotMap) do
			local slot = stretch.id == tab.activeItemSetId and tab.slots[slotName] or set[slotName]
			local item = slot and slot.selItemId and slot.selItemId ~= 0 and tab.items[slot.selItemId]
			local note = slot and slot.note and slot.note ~= "" and slot.note or nil
			if item or note then
				local text = { }
				if note then text[#text + 1] = note end
				if item then text[#text + 1] = (note and "<grey>{Goal}\n" or "") .. texts.ItemAdditionalText(item) end
				text = table.concat(text, "\n\n")
				seen[#seen + 1] = { key = slotName .. "\0" .. text, slot = slotName, place = place, name = item and item.name or nil, text = text, from = stretch.from, to = stretch.to }
			end
		end
	end
	return steps.join(seen)
end

-- Why a Spirit skill does not switch on although there is Spirit left: see api.reservesSpirit.
local function explainWeaponSets(gems, items)
	local sceptre = { }
	local tab = build.itemsTab
	for _, stretch in ipairs(items) do
		local set = stretch.id == tab.activeItemSetId and tab.activeItemSet or tab.itemSets[stretch.id]
		for _, slotName in ipairs({ "Weapon 1", "Weapon 2" }) do
			local slot = stretch.id == tab.activeItemSetId and tab.slots[slotName] or set[slotName]
			local item = slot and tab.items[slot.selItemId or 0]
			if item and item.type == "Sceptre" then sceptre[#sceptre + 1] = stretch end
		end
	end
	local function holdsSceptre(entry)
		for _, stretch in ipairs(sceptre) do if stretch.from <= entry.to and stretch.to >= entry.from then return true end end
		return false
	end
	for _, entry in ipairs(gems) do
		local others = { }
		for _, other in ipairs(gems) do
			if other ~= entry and other.reserves and other.from <= entry.to and other.to >= entry.from and (entry.reserves == "all" or other.reserves == "all") then others[#others + 1] = other.name end
		end
		if #others > 0 and entry.reserves == "all" then
			entry.weaponSets = holdsSceptre(entry) and "<orange>{Takes its Spirit in every weapon set,} but your sceptre only gives Spirit in the set it is in. If this does not switch on: in the skills panel, tick your other Spirit skills only for the set with the sceptre. Or put a sceptre into every set."
				or "<orange>{Takes its Spirit in every weapon set.} If this does not switch on: in the skills panel, tick your other Spirit skills only for the set you fight with."
		elseif #others > 0 and entry.reserves == "own" then
			entry.weaponSets = s_format("<orange>{In the skills panel, tick this only for the weapon set %s.} %s the Spirit of the other sets.", holdsSceptre(entry) and "with your sceptre" or "you fight with", table.concat(others, " and ") .. (#others > 1 and " need" or " needs"))
		end
	end
end

-- ---------------------------------------------------------------- attributes

-- The small attribute passives are all alike, so which of them gives what is only a question of when. The
-- build says how many of each there are in the end; here they are put into the order in which gems and
-- gear ask for them. And each one says what is needed at that point, because the gear a player really
-- has may bring some of it, and then another choice is better.
local function chooseAttributes(passives, skills, items, single, own)
	local LEVELS, since = { }, { }
	for _, entry in ipairs(passives) do since[entry.nodeId] = entry.level end
	local function needed(level)
		if not LEVELS[level] then
			local skill, item = at(skills, level), at(items, level)
			local need, given = api.attributesNeeded(level, skill.id, item.id, function(gem, when) return gemAt(gem, when, m_min(skill.to, own)) end, function(nodeId) return since[nodeId] or 101 end)
			LEVELS[level] = { need = need, given = given }
		end
		return LEVELS[level]
	end
	local have, pool, asked = api.attributesOfClass(), { }, { }
	for _, entry in ipairs(passives) do
		if entry.attribute and entry.weaponSet == 0 then
			asked[#asked + 1] = entry
			-- One with a note of its own was chosen on purpose, and with several trees some are given back.
			entry.open = single and not (entry.text and entry.text ~= "")
			if entry.open then pool[entry.name] = (pool[entry.name] or 0) + 1 end
		end
	end
	-- What runs short first with what one has so far.
	local function shortFirst(level, allowed)
		for later = level, own do
			local best, most
			for _, attribute in ipairs(api.attributeList) do
				local stand = needed(later)
				local short = stand.need[attribute.key] - stand.given[attribute.key] - have[attribute.key]
				if short > 0 and (not most or short > most) and allowed(attribute) then best, most = attribute, short end
			end
			if best then return best end
		end
	end
	local number = 0
	for _, entry in ipairs(passives) do
		local node = build.spec.nodes[entry.nodeId]
		if entry.attribute and entry.weaponSet == 0 then
			number = number + 1
			if entry.open then
				local wanted = shortFirst(entry.level, function(attribute) return (pool[attribute.name] or 0) > 0 end)
				local name = wanted and wanted.name or (pool[entry.name] or 0) > 0 and entry.name
				for _, attribute in ipairs(api.attributeList) do if not name and (pool[attribute.name] or 0) > 0 then name = attribute.name end end
				entry.name, pool[name] = name, pool[name] - 1
			end
			for _, attribute in ipairs(api.attributeList) do
				if attribute.name == entry.name then have[attribute.key] = have[attribute.key] + 5 end
			end
			-- Up to where this one has to last: the next of its kind that comes at a higher level.
			local last = own
			for index = number + 1, #asked do
				if asked[index].level > entry.level then
					last = m_max(asked[index].level - 1, entry.level)
					break
				end
			end
			local parts, need = { }, needed(last).need
			for _, attribute in ipairs(api.attributeList) do
				-- What the class brings anyway is not worth a word.
				if need[attribute.key] > api.attributesOfClass()[attribute.key] then parts[#parts + 1] = need[attribute.key] .. " " .. attribute.name end
			end
			local other = shortFirst(entry.level, function(attribute) return attribute.name ~= entry.name end)
			entry.needed = { from = entry.level, level = last, parts = parts, other = other and other.name, missing = { } }
		elseif node and node.modList and entry.weaponSet == 0 then
			local more = api.attributesOfMods(node.modList)
			for key, value in pairs(more) do have[key] = have[key] + value end
		end
	end
	-- Sometimes the passives are not enough, whatever one chooses. Counted with all one has by then, and said
	-- once per level.
	for index, entry in ipairs(asked) do
		if not (asked[index + 1] and asked[index + 1].level == entry.level) then
			local total, stand = api.attributesOfClass(), needed(entry.needed.level)
			for _, other in ipairs(passives) do
				local node = other.level <= entry.needed.level and other.weaponSet == 0 and build.spec.nodes[other.nodeId]
				for key, value in pairs(node and not other.attribute and node.modList and api.attributesOfMods(node.modList) or { }) do total[key] = total[key] + value end
				for _, attribute in ipairs(node and other.attribute and api.attributeList or { }) do
					if attribute.name == other.name then total[attribute.key] = total[attribute.key] + 5 end
				end
			end
			for _, attribute in ipairs(api.attributeList) do
				local short = stand.need[attribute.key] - total[attribute.key] - stand.given[attribute.key]
				if short > 0 then table.insert(entry.needed.missing, short .. " " .. attribute.name) end
			end
		end
	end
	return #asked > 0
end

local function attributeText(entry)
	local needed = entry.needed
	if not needed or #needed.parts == 0 then return nil end
	local function list(parts) return table.concat(parts, ", ", 1, m_max(#parts - 1, 1)) .. (#parts > 1 and " and " .. parts[#parts] or "") end
	return s_format("%s level %d you need about %s in total.%s Your items already give you enough %s? Then choose %s.", needed.level > needed.from and "Up to" or "At", needed.level, list(needed.parts),
		#needed.missing > 0 and s_format(" The passives leave you about %s short: look for it on an item.", list(needed.missing)) or "", entry.name, needed.other or "what you are short of")
end

local ATTRIBUTE_RULE = "Small attribute passives: the choice in this guide fits the items in it. Strength, Dexterity and Intelligence on your own items change that. Compare the totals on your character sheet with what the passive says, and take what you are short of. You can switch the choice later where passives are refunded, for gold and without giving the passive back."

-- ---------------------------------------------------------------- the file

local function braces(text) return (tostring(text):gsub("[{}]", "")) end

local function range(from, to) return to >= 100 and s_format("From level %d", from) or s_format("Level %d-%d", from, to) end

local function passiveText(entry)
	local lines = { }
	lines[1] = entry.ascendancy and s_format("<gold>{Ascendancy point %d}, trial of area level %d", entry.step, entry.level) or s_format("<gold>{Step %d}, level %d", entry.step, entry.level)
	if entry.weaponSet > 0 then lines[#lines + 1] = s_format("Only for Weapon Set %d", entry.weaponSet) end
	if entry.attribute then
		lines[#lines + 1] = "Choose " .. braces(entry.name)
		lines[#lines + 1] = attributeText(entry)
	end
	if entry.towards then lines[#lines + 1] = "On the way to " .. braces(entry.towards) end
	if entry.gain then lines[#lines + 1] = s_format("<green>{%s}%s", entry.gain, (entry.branch or 1) > 1 and s_format(" for these %d points", entry.branch) or "") end
	if entry.to < 100 then lines[#lines + 1] = s_format("<red>{Give it back at level %d}", entry.to + 1) end
	if entry.text and entry.text ~= "" then lines[#lines + 1] = entry.text end
	return table.concat(lines, "\n")
end

local function noteLines(lines, notes)
	for _, note in ipairs(notes) do
		lines[#lines + 1] = (#notes > 1 and s_format("<gold>{%s:} ", range(note.from, note.to)) or "") .. note.text
	end
end

local function skillText(entry)
	local lines = { s_format("<gold>{%s}", range(entry.from, entry.to)) }
	if entry.to < 100 then lines[1] = lines[1] .. s_format(", then take it out") end
	noteLines(lines, entry.notes)
	local monster = monsterText(entry.monster)
	if monster then lines[#lines + 1] = monster end
	-- A note that was written by hand says how many better than one number for the whole stretch.
	for _, line in ipairs(entry.lines) do
		if line.to >= 100 then
			lines[#lines + 1] = s_format("Finished build: %d of them.", line.count)
		elseif #entry.notes == 0 then
			lines[#lines + 1] = s_format("Level %d-%d: %d of them.", line.from, line.to, line.count)
		end
	end
	if entry.weaponSets then lines[#lines + 1] = entry.weaponSets end
	lines[#lines + 1] = "<grey>{" .. entry.cut .. "}"
	return table.concat(lines, "\n")
end

local function supportText(support)
	local lines = { s_format("<gold>{%s}", range(support.from, support.to)) }
	noteLines(lines, support.notes)
	for _, order in ipairs(support.orders or { }) do
		local text = s_format("socket it %s (+%.0f%% damage)", ({ "first", "second", "third", "fourth", "fifth" })[order.place] or "last", m_max(order.gain, 0))
		lines[#lines + 1] = #support.orders == 1 and text:gsub("^s", "S") or s_format("%s: %s", range(order.from, order.to), text)
	end
	return table.concat(lines, "\n")
end

-- Supports that stay from one stretch to the next are one entry; what is said about them is kept.
local function joinSupports(list)
	return steps.join(list, function(before, entry)
		for _, note in ipairs(entry.notes) do addNote(before.notes, note) end
		for _, order in ipairs(entry.orders or { }) do
			before.orders = before.orders or { }
			local last = before.orders[#before.orders]
			if last and last.place == order.place then last.to, last.gain = order.to, order.gain else before.orders[#before.orders + 1] = order end
		end
	end)
end

-- What the build is about, from its notes, and how to read the guide.
local function aboutText()
	local notes = tostring(build.notesTab and build.notesTab.lastContent or build.notesTab and build.notesTab.controls.edit.buf or ""):gsub("%^x%x%x%x%x%x%x", ""):gsub("%^%d", "")
	local about = notes:match("How it plays: ([^\n]+)")
	if about then about = about:sub(1, 1):upper() .. about:sub(2) end
	if about and #about > 600 then about = about:sub(1, 600):match("^(.*[%.!?]) ") or about:sub(1, 600) end
	return (about and about .. "\n\n" or "") .. "Point at a passive, a gem or an item slot to read what to do there and from which level on. New steps appear as you level."
end

api.register("guide.make", function(params)
	api.requireBuild()
	local export = require("Modules.BuildExportPoE2")
	local notes = { }
	local trees, skills, items = api.stretches("tree", notes, "guide"), api.stretches("skills", notes, "guide"), api.stretches("items", notes, "guide")
	local own = build.characterLevel
	local scale = newScale(skills, items, m_min(tonumber(params.seconds) or 60, 180))
	local passives = planPassives(trees, scale, notes)
	local choosing = chooseAttributes(passives, skills, items, #trees == 1, own)
	local gems, gear = planSkills(skills, notes, scale, passives), planItems(items, export)
	explainWeaponSets(gems, items)
	if scale.late then notes[#notes + 1] = "Time ran out before every passive was measured; the last ones are in the shortest order." end
	if passives.lost then notes[#notes + 1] = s_format("%d passives are given back on the way, because the trees of this build differ.", passives.lost) end

	local name = params.name and tostring(params.name):match("%S") and tostring(params.name) or build.buildName
	local root = export.BuildTable(build, { name = name, author = params.author, description = (params.description or aboutText()) .. (choosing and "\n\n" .. ATTRIBUTE_RULE or "") }, { specIndex = build.treeTab.activeSpec })
	root.passives, root.skills, root.inventory_slots = api.array({ }), api.array({ }), api.array({ })
	for index, entry in ipairs(passives) do
		root.passives[index] = { id = entry.id, weapon_set = entry.weaponSet, level_interval = api.array({ entry.visible, m_max(entry.to, entry.level) }), additional_text = passiveText(entry) }
	end
	for index, entry in ipairs(gems) do
		local supports = api.array({ })
		entry.supports = joinSupports(entry.supports)
		for position, support in ipairs(entry.supports) do
			supports[position] = { id = support.key, level_interval = api.array({ support.from, support.to }), additional_text = supportText(support) }
		end
		root.skills[index] = { id = entry.key, level_interval = api.array({ entry.from, entry.to }), additional_text = skillText(entry), support_skills = #supports > 0 and supports or nil }
	end
	for index, entry in ipairs(gear) do
		root.inventory_slots[index] = { inventory_id = entry.place.id, slot_x = entry.place.slot_x, additional_text = entry.text, level_interval = not items[1].whole and api.array({ entry.from, entry.to }) or nil }
	end
	local file, problem = api.json.encode(root, { indent = true, keyorder = { "name", "author", "link", "description", "ascendancy", "passives", "skills", "inventory_slots", "id", "inventory_id", "slot_x", "level_interval", "weapon_set", "additional_text", "support_skills" } })
	if not file then error("the guide could not be written: " .. tostring(problem)) end

	-- The same for the page: what happens at which level.
	local list = { }
	for _, entry in ipairs(passives) do
		list[#list + 1] = { kind = entry.ascendancy and "ascendancy" or "passive", level = entry.level, step = entry.step, name = entry.name, notable = entry.type ~= "Normal" or nil, attribute = entry.attribute, choice = entry.attribute and attributeText(entry) or nil, towards = entry.towards, gain = entry.gain, branch = entry.branch, choose = entry.attribute and entry.name or nil, nodeId = entry.nodeId, note = entry.text ~= "" and entry.text or nil }
	end
	for _, entry in ipairs(gems) do
		list[#list + 1] = { kind = "skill", level = entry.from, to = entry.to < 100 and entry.to or nil, name = entry.name, count = entry.lines[1] and entry.lines[1].count or nil, note = entry.notes[1] and entry.notes[1].text or nil }
		for _, support in ipairs(entry.supports) do
			list[#list + 1] = { kind = "support", level = support.from, to = support.to < 100 and support.to or nil, name = support.name, skill = entry.name, note = support.notes[1] and support.notes[1].text or nil, place = support.orders and support.orders[1].place or nil }
		end
		for index = 2, #entry.lines do list[#list + 1] = { kind = "count", level = entry.lines[index].from, name = entry.name, count = entry.lines[index].count } end
	end
	for _, entry in ipairs(gear) do
		if not items[1].whole then list[#list + 1] = { kind = "item", level = entry.from, name = entry.name or entry.slot, slot = entry.slot } end
	end
	local fileName = tostring(root.name):gsub("[\\/:%*%?\"<>|%c]", "-"):gsub("^%s+", ""):gsub("[%s%.]+$", "")
	return {
		file = file, fileName = (fileName ~= "" and fileName or "Build") .. ".build", name = root.name,
		counts = { passives = #root.passives, skills = #root.skills, items = #root.inventory_slots }, steps = api.array(list), notes = api.array(notes),
		stat = scale.stat, measured = scale.measured, complete = not scale.late, stretches = #skills,
	}
end)

-- ---------------------------------------------------------------- the way, level by level

-- The open build as it is at one level on the way: the sets of that level are open, passives that come
-- later are given back, quests that lie ahead have given nothing yet, gems are as high as the level
-- allows, and what cannot be had yet is switched off. `steps` is what guide.make returned. This changes
-- the build; it is meant for measuring (scripts/walk.py), not for a build somebody is working on.
api.register("guide.at", function(params)
	api.requireBuild()
	local own = build.characterLevel
	local level = m_max(1, m_min(math.floor(tonumber(params.level) or own), 100))
	local skill, item, tree = at(api.stretches("skills", { }, "guide"), level), at(api.stretches("items", { }, "guide"), level), at(api.stretches("tree", { }, "guide"), level)
	api.useSet("tree", tree.id)
	api.useSet("items", item.id)
	api.useSet("skills", skill.id)

	local later = { }
	for _, step in ipairs(params.steps or { }) do
		if (step.kind == "passive" or step.kind == "ascendancy") and step.level > level then later[#later + 1] = step end
	end
	table.sort(later, function(a, b) return a.step > b.step end)
	for _, step in ipairs(later) do
		local node = build.spec.nodes[step.nodeId]
		if node and node.alloc then build.spec:DeallocNode(node) end
	end
	-- The guide may take the attributes in another order than the finished tree shows.
	for _, step in ipairs(params.steps or { }) do
		local node = step.attribute and build.spec.nodes[step.nodeId]
		if node and node.alloc and node.isAttribute then
			for index, attribute in ipairs(api.attributeList) do
				if attribute.name == step.name and node.dn ~= step.name then build.spec:SwitchAttributeNode(node.id, index) end
			end
		end
	end
	build.spec:BuildAllDependsAndPaths()

	for _, quest in ipairs(data.questRewards) do
		if quest.useConfig ~= false and (quest.Stat or quest.Options) and quest.AreaLevel > level then
			local var = "quest" .. quest.Description .. quest.Area .. quest.Info
			api.handlers["config.set"]({ var = var, value = quest.Options and "None" or false })
		end
	end

	local off = { }
	for _, group in ipairs(build.skillsTab.socketGroupList) do
		for position, gem in ipairs(group.gemList) do
			local gemData = gem.gemData
			-- A granted skill is there as soon as what grants it, but its supports come like all others.
			if gemData and gem.enabled and not (group.source and position == 1) then
				local now = gemAt(gem, level, m_min(skill.to, own))
				if not now then
					off[#off + 1] = gemData.name
					if position == 1 then group.enabled = false else gem.enabled = false end
				elseif level < own then
					gem.level = now
				end
			end
		end
		build.skillsTab:ProcessSocketGroup(group)
	end
	api.handlers["build.setLevel"]({ level = level })
	-- As many of each minion as the Spirit of that level allows, not the numbers meant for the end.
	if level < own and api.handlers["army.get"]({ }).army ~= false then
		for _, unit in ipairs(api.handlers["army.plan"]({ }).units) do
			local group = unit.group and build.skillsTab.socketGroupList[unit.group]
			if group and not group.source then
				for _, gem in ipairs(group.gemList) do
					if gem.gemData and not gem.gemData.grantedEffect.support then gem.count = m_max(unit.best, 1) end
				end
				group.enabled = unit.best > 0
				build.skillsTab:ProcessSocketGroup(group)
			end
		end
		api.recalc()
	end
	-- A build without levels in its names has one set for the whole way.
	local titleOf = function(stretch) return stretch.title or "the open one" end
	return {
		level = level, skills = titleOf(skill), items = titleOf(item), tree = titleOf(tree), notYet = api.array(off),
		-- What a monster of this level has and deals, to put the numbers into proportion.
		monsterLife = data.monsterLifeTable[level], monsterDamage = data.monsterDamageTable[level],
	}
end)
