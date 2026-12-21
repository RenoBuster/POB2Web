-- A build from a planner of maxroll.gg. The planner is no Path of Building build: it lists the ids the game uses
-- for passives, gems, item bases and modifiers, with the values each modifier rolled. Those are looked up in the
-- engine's own data, and the item lines are written by its own describer of stats, as the import of a character
-- from the game does it (src/Classes/ImportTab.lua). Every stage of the planner becomes a passive tree, a skill set
-- and an item set, named by the levels it is meant for, so that the guide and the item filter follow them.
local api = require("api.init")

local s_format, m_max = string.format, math.max

-- Slots of the planner and of the engine.
local SLOTS = {
	Weapon = "Weapon 1", Offhand = "Weapon 2", Weapon2 = "Weapon 1 Swap", Offhand2 = "Weapon 2 Swap", Helm = "Helmet", BodyArmour = "Body Armour",
	Gloves = "Gloves", Boots = "Boots", Amulet = "Amulet", Ring = "Ring 1", Ring2 = "Ring 2", Belt = "Belt",
	Flask1 = "Flask 1", Flask2 = "Flask 2", Charm1 = "Charm 1", Charm2 = "Charm 2", Charm3 = "Charm 3",
}
-- How the planner marks the kinds of modifiers, and how an item text does.
local KINDS = { { "enchant", "{enchant}" }, { "explicit", "" }, { "fractured", "{fractured}" }, { "crafted", "{crafted}" }, { "desecrated", "{desecrated}" } }
-- The order of the small attribute passives in the planner.
local ATTRIBUTES = { [0] = 1, [1] = 2, [2] = 3 }
-- From which level on an act is played, from the original (src/Modules/Build.lua, version 0.27.0).
local ACTS = { 1, 16, 33, 46, 54, 61, 65 }

-- The text of a note of the planner (a tree of paragraphs and pieces of text).
local function plainText(node, out)
	out = out or { }
	if type(node) ~= "table" then return out end
	if node.text then out[#out + 1] = node.text end
	for _, child in ipairs(node.children or { }) do plainText(child, out) end
	if node.type == "paragraph" or node.type == "listitem" or node.type == "heading" then out[#out + 1] = "\n" end
	return out
end
local function noteOf(note)
	local text = table.concat(plainText(note and note.root or note)):gsub("\n%s*\n+", "\n"):gsub("^%s+", ""):gsub("%s+$", "")
	return text
end

local function reason(err)
	return api.strip(tostring(type(err) == "table" and (err.message or err.msg) or err))
end

local function gemOf(gameId)
	local variants = data.gemsByGameId[gameId] or data.gemsByGameId[gameId:gsub("/Gem/", "/Gems/")] or data.gemsByGameId[gameId:gsub("/Gems/", "/Gem/")]
	if not variants then return nil end
	local first
	for _, gem in pairs(variants) do
		if gem.variantId == gem.gameId:match("[^/]+$"):gsub("^SkillGem", ""):gsub("^SupportGem", "") then return gem end
		first = first or gem
	end
	return first
end

local function uniqueName(id)
	for _, entry in ipairs(data.flavourText or { }) do
		if entry.id == id then return entry.name end
	end
end

-- The lines of one item, as the game would show them.
local function itemText(item, left)
	local base = data.itemBases[item.base]
	if not base then
		left[#left + 1] = "an item whose base the engine does not know (" .. tostring(item.base) .. ")"
		return nil
	end
	local lines = { "Rarity: " .. string.upper(item.rarity or "normal") }
	if item.rarity == "unique" then
		local name = item.unique and uniqueName(item.unique) or "Unknown Unique"
		lines[#lines + 1] = name
	elseif item.rarity == "rare" then
		lines[#lines + 1] = item.name or "Imported Item"
	end
	lines[#lines + 1] = base.name
	if (item.quality or 0) > 0 then lines[#lines + 1] = "Quality: " .. item.quality end
	if item.ilvl then lines[#lines + 1] = "Item Level: " .. item.ilvl end
	if item.sockets and #item.sockets > 0 then lines[#lines + 1] = "Sockets: " .. string.rep("S ", #item.sockets):gsub(" $", "") end
	local implicit = { }
	for _, stats in pairs(item.mods and item.mods.implicit or { }) do
		for _, line in ipairs(data.describeStats(stats, "stat_descriptions")) do implicit[#implicit + 1] = line end
	end
	local explicit = { }
	for _, kind in ipairs(KINDS) do
		for _, stats in pairs(item.mods and item.mods[kind[1]] or { }) do
			for _, line in ipairs(data.describeStats(stats, "stat_descriptions")) do explicit[#explicit + 1] = kind[2] .. line end
		end
	end
	-- Runes and soul cores only come with what they add together.
	for _, line in ipairs(next(item.stats and item.stats.rune or { }) and data.describeStats(item.stats.rune, "stat_descriptions") or { }) do
		explicit[#explicit + 1] = "{rune}" .. line
	end
	-- An implicit the planner does not list is the one of the base.
	if #implicit == 0 and base.implicit then
		for line in base.implicit:gmatch("[^\n]+") do implicit[#implicit + 1] = line end
	end
	lines[#lines + 1] = "Implicits: " .. #implicit
	for _, line in ipairs(implicit) do lines[#lines + 1] = line end
	for _, line in ipairs(explicit) do lines[#lines + 1] = line end
	if item.flags and item.flags % 2 == 1 then lines[#lines + 1] = "Corrupted" end
	return table.concat(lines, "\n")
end

-- Prism of Belief and the like name a skill by a number of the game. The engine has a variant for each skill
-- instead: the one for a skill of the build is taken.
local function skillByNumber(text, gems)
	if not text:find("Level of all %d+ Skills") then return text end
	for _, name in ipairs(gems) do
		local unique = main.uniqueDB.list["Prism of Belief, Diamond"] or main.uniqueDB.list["Prism of Belief"]
		if not unique or (unique.raw or ""):find("Level of all " .. name .. " Skills", 1, true) then
			return (text:gsub("Level of all %d+ Skills", "Level of all " .. name .. " Skills"))
		end
	end
	return text
end

-- The stretch of levels of each stage: from its own first level to the one before the next stage.
local function stretches(profiles)
	local out = { }
	for index, profile in ipairs(profiles) do
		local from = m_max(tonumber(profile.buildMetadata and profile.buildMetadata.minLevel) or 1, 1)
		out[index] = { from = from }
		if index > 1 then out[index - 1].to = from - 1 end
	end
	return out
end

local function title(name, from, to)
	return s_format("%s (Level %d%s)", name, from, to and to < 100 and s_format("-%d", to) or "+")
end

-- Steps of skills inside one stage: by act if their names say so, the last one up to the end of the stage.
local function skillSteps(steps, from, to)
	local out = { }
	for index, step in ipairs(steps) do
		local act = tonumber((step.name or ""):match("^Act (%d)"))
		-- A step without an act after one with an act begins with the next act.
		local before = index > 1 and tonumber((steps[index - 1].name or ""):match("^Act (%d)"))
		out[index] = { step = step, from = act and ACTS[act] or before and ACTS[before + 1] or nil }
	end
	out[1].from = from
	for index, entry in ipairs(out) do
		entry.from = m_max(entry.from or from, from)
		local nextOne = out[index + 1]
		entry.to = nextOne and m_max((nextOne.from or entry.from + 1) - 1, entry.from) or to
		if nextOne and not nextOne.from then nextOne.from = entry.to + 1 end
	end
	return out
end

api.register("build.fromPlanner", function(params)
	local plan = params.plan
	if type(plan) ~= "table" or type(plan.profiles) ~= "table" or #plan.profiles == 0 then
		api.fail("This planner has no build in it.", "bad_build")
	end
	local profiles, left = plan.profiles, { }
	local first = profiles[1]
	local spec
	params.name = params.name and params.name:gsub("^%s+", ""):gsub("%s+$", "") or "Imported planner"
	api.handlers["build.new"]({ name = params.name, level = 1 })
	local found = build.spec.tree.internalAscendNameMap[first.ascendancy]
	if not found then api.fail("This planner is for a class the engine does not know (" .. tostring(first.ascendancy) .. ").", "bad_build") end
	local levels = stretches(profiles)
	local gemNames, balance, unnamed = { }, { }, false
	for number, profile in ipairs(profiles) do
		local stretch = levels[number]
		local name = title(profile.name or ("Stage " .. number), stretch.from, stretch.to)
		-- The passive tree.
		if number > 1 then api.handlers["sets.add"]({ kind = "tree", title = name }) else api.handlers["sets.rename"]({ kind = "tree", id = 1, title = name }) end
		spec = build.spec
		api.handlers["build.setClass"]({ classId = found.classId, ascendClassId = found.ascendClassId, force = true })
		local variant = profile.passives and profile.passives.variants and profile.passives.variants[(profile.passives.active or 0) + 1]
		if variant then
			local wanted, order = { }, { }
			for _, entry in ipairs(variant.history or { }) do
				if type(entry) == "table" then
					for _, id in ipairs(entry.remove or { }) do wanted[id] = nil end
					for _, id in ipairs(entry.add or { }) do wanted[id], order[#order + 1] = true, id end
				else
					wanted[entry], order[#order + 1] = true, entry
				end
			end
			-- In the order of the planner, again and again until nothing more connects.
			local missing = 0
			for _ = 1, 20 do
				local progress, waiting = false, 0
				for _, id in ipairs(order) do
					local node = spec.nodes[id]
					if wanted[id] and node and not node.alloc then
						spec:BuildAllDependsAndPaths()
						if node.path and #node.path <= 1 or node.isFreeAllocate then
							spec.attributeIndex = ATTRIBUTES[(variant.attributes or { })[tostring(id)] or 0] or 1
							spec:AllocNode(node)
							progress = progress or node.alloc
						end
						if not node.alloc then waiting = waiting + 1 end
					end
				end
				missing = waiting
				if not progress then break end
			end
			if missing > 0 then left[#left + 1] = s_format("%d passives of %s, which connect to nothing", missing, profile.name or number) end
			for id, attribute in pairs(variant.attributes or { }) do
				local node = spec.nodes[tonumber(id)]
				if node and node.alloc and node.isAttribute then spec:SwitchAttributeNode(node.id, ATTRIBUTES[attribute] or 1) end
			end
			spec:BuildAllDependsAndPaths()
			-- The planner names the attribute of some passives only. If the others leave a requirement open,
			-- they are switched where nothing needs them, as on the page.
			unnamed = false
			for id, node in pairs(spec.allocNodes) do
				if node.isAttribute and (variant.attributes or { })[tostring(id)] == nil then unnamed = true end
			end
		end
		-- Quest rewards: those with a choice by the planner, all others as a character of that level has them.
		local options = { }
		for key, option in pairs(profile.questMods or { }) do
			for id, node in pairs(spec.nodes) do
				if node.isQuestReward and node.stringId == key and type(option) == "number" then options[tostring(id)] = option + 1 end
			end
		end
		build.characterLevel = stretch.to or 100
		api.handlers["tree.quests.take"]({ level = stretch.to or 100, options = options })
		balance[number] = unnamed

		-- Skills: one set for each step of the stage.
		for index, entry in ipairs(skillSteps(profile.skills and profile.skills.steps or { }, stretch.from, stretch.to)) do
			local skillTitle = title((profile.name or "") .. (#profile.skills.steps > 1 and ": " .. (entry.step.name or index) or ""), entry.from, entry.to)
			if number == 1 and index == 1 then api.handlers["sets.rename"]({ kind = "skills", id = 1, title = skillTitle }) else api.handlers["sets.add"]({ kind = "skills", title = skillTitle }) end
			for _, group in ipairs(entry.step.skills or { }) do
				local gems = { }
				for _, gem in ipairs(group.gems or { }) do
					local known = gemOf(gem.id)
					if known then
						gems[#gems + 1] = { name = known.name, level = gem.level or 20, quality = gem.quality or 0, monster = gem.minion }
						if not known.grantedEffect.support then gemNames[#gemNames + 1] = known.name end
					else
						left[#left + 1] = "the gem " .. tostring(gem.id):match("[^/]+$")
					end
				end
				-- A skill of the ascendancy is there already, granted by its passive: its supports go to it.
				local granted
				for groupIndex, existing in ipairs(build.skillsTab.socketGroupList) do
					local head = existing.gemList[1]
					if gems[1] and existing.source and head and head.gemData and head.gemData.name == gems[1].name then granted = groupIndex end
				end
				if #gems > 0 then
					local ok, err = pcall(function()
						local index
						if granted then
							index = granted
							for position = 2, #gems do api.handlers["skills.addGem"]({ group = index, name = gems[position].name, level = gems[position].level, quality = gems[position].quality }) end
						else
							index = api.handlers["skills.addGroup"]({ gems = gems }).group
							if gems[1].monster then pcall(api.handlers["minions.choose"], { group = index, gem = 1, name = gems[1].monster }) end
						end
						if group.weaponSet then api.handlers["skills.updateGroup"]({ group = index, sets = { group.weaponSet == 1, group.weaponSet == 2 } }) end
					end)
					if not ok then left[#left + 1] = s_format("a skill group with %s (%s)", gems[1].name, reason(err)) end
				end
			end
		end

		-- Items.
		if number > 1 then api.handlers["sets.add"]({ kind = "items", title = name }) else api.handlers["sets.rename"]({ kind = "items", id = 1, title = name }) end
		local equipment = profile.equipment and profile.equipment.variants and profile.equipment.variants[(profile.equipment.active or 0) + 1]
		local function put(index, slot)
			local item = plan.items and plan.items[tostring(index)]
			local text = item and itemText(item, left)
			if not text then return end
			text = skillByNumber(text, gemNames)
			local ok, err = pcall(api.handlers["items.add"], { text = text, slot = slot })
			if not ok then left[#left + 1] = s_format("the item in %s (%s)", slot, reason(err)) end
		end
		-- The weapons first: what goes into the other hand depends on them.
		local order = { }
		for slot in pairs(equipment and equipment.items or { }) do order[#order + 1] = slot end
		table.sort(order, function(a, b)
			local x, y = a:match("^Weapon") and 0 or 1, b:match("^Weapon") and 0 or 1
			if x ~= y then return x < y end
			return a < b
		end)
		for _, slot in ipairs(order) do
			if SLOTS[slot] then put(equipment.items[slot], SLOTS[slot]) else left[#left + 1] = "an item in the slot " .. slot end
		end
		for socket, index in pairs(variant and variant.jewels or { }) do put(index, "Jewel " .. socket) end
	end

	-- Attribute passives the planner did not name, now that gems and items are there.
	for number in ipairs(profiles) do
		if balance[number] then
			api.useSet("tree", number)
			api.useSet("items", number)
			api.recalc()
			api.handlers["tree.balance"]({ })
		end
	end
	-- What the planner says in words.
	local notes = { s_format("Imported from the planner \"%s\" on maxroll.gg%s.", params.name or "", params.date and (" as of " .. params.date) or ""), "" }
	for number, profile in ipairs(profiles) do
		notes[#notes + 1] = title(profile.name or ("Stage " .. number), levels[number].from, levels[number].to)
	end
	if #left > 0 then
		notes[#notes + 1] = ""
		notes[#notes + 1] = "Left out: " .. table.concat(left, "; ") .. "."
	end
	local text = noteOf(plan.globalNotes)
	if text ~= "" then
		notes[#notes + 1] = ""
		notes[#notes + 1] = text
	end
	api.handlers["build.notes.set"]({ text = table.concat(notes, "\n") })
	-- Open the last stage, at the level its passives need.
	api.useSet("tree", #build.treeTab.specList)
	build.characterLevelAutoMode = true
	api.recalc()
	local summary = api.summary()
	summary.notices = api.array(#left > 0 and { "Some things of the planner could not be taken over: " .. table.concat(left, "; ") .. "." } or { })
	return summary
end)
