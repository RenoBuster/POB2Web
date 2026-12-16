-- Which modifiers on found gear are worth anything to this build, stage by stage.
--
-- The game has a search box in the stash and at vendors that highlights items by their text. What to
-- type there is put together by the server (server/src/highlight). Here every modifier the game can
-- put on the gear of this build is measured: the item in its slot is replaced by the same base without
-- any modifiers, once as it is and once with this one. Blank, because on finished gear the fourth
-- resistance looks worthless, although the item would be missing it.
local api = require("api.init")

local m_max, m_min = math.max, math.min

-- Two rings are the same, so one is enough.
local SLOTS = { "Weapon 1", "Weapon 2", "Body Armour", "Helmet", "Amulet", "Ring 1", "Belt", "Gloves", "Boots" }
-- The same words can stand for more on one slot than on another: defences on armour and on a ring.
local function slotsFor(template)
	return (template:find("Energy Shield") or template:find("Armour") or template:find("Evasion")) and 2 or 1
end
local LAST_LEVEL = 82

local function numbersOf(line)
	return (line:gsub("%d+%.?%d*", "#"))
end

-- The item as it lies on the ground before it gets modifiers.
local function blankOf(item)
	local copy = new("Item"):Item(item:BuildRaw())
	copy.crafted, copy.explicitModLines, copy.runeModLines, copy.enchantModLines = false, { }, { }, { }
	copy.prefixes, copy.suffixes, copy.runes = { }, { }, { }
	return copy:BuildRaw()
end

local function parsed(text)
	local ok, item = pcall(function()
		local made = new("Item"):Item(text)
		made:BuildModList()
		return made
	end)
	return ok and item.base and item or nil
end

-- One line per family of modifiers this item can have at that level: a typical roll of the second best
-- tier, and the lowest roll of the third best, below which a find is not worth a look.
local function familiesOf(item, level)
	local probe = new("Item"):Item("Rarity: RARE\nNew Item\n" .. item.base.name .. "\nCrafted: true")
	local families = { }
	for _, mod in pairs(probe.affixes or { }) do
		if (mod.type == "Prefix" or mod.type == "Suffix") and #mod == 1 and (mod.level or 1) <= level and probe:GetModSpawnWeight(mod) > 0 then
			local key = mod.type .. tostring(mod.group) .. table.concat(mod.statOrder or { }, ",")
			families[key] = families[key] or { }
			table.insert(families[key], mod)
		end
	end
	local out = { }
	for key, tiers in pairs(families) do
		table.sort(tiers, function(a, b) return (a.level or 1) > (b.level or 1) end)
		local typical, least = tiers[m_min(2, #tiers)], tiers[m_min(3, #tiers)]
		local line = itemLib.applyRange(typical[1], 0.5)
		out[#out + 1] = { key = key, line = line, template = numbersOf(line), least = tonumber((itemLib.applyRange(least[1], 0):match("%d+%.?%d*"))) }
	end
	table.sort(out, function(a, b) return a.key < b.key end)
	return out
end

local function percent(after, before)
	after, before = tonumber(after) or 0, tonumber(before) or 0
	return before > 0 and (after / before - 1) * 100 or 0
end

-- All stages at once, or only number `stage` of them: each takes some seconds.
api.register("highlight.facts", function(params)
	api.requireBuild()
	local notes, deadline = { }, os.clock() + m_min(tonumber(params.seconds) or 60, 180)
	local stages, skills = api.stretches("items", notes, "search"), api.stretches("skills", notes, "search")
	local own = build.characterLevel
	local openSet, openMain, openItems = build.skillsTab.activeSkillSetId, build.mainSocketGroup, build.itemsTab.activeItemSetId
	local out, measured, late = { }, 0, false
	for number, stage in ipairs(stages) do if not params.stage or params.stage == number then
		api.useSet("items", stage.id)
		-- The skills one has at the end of the stage.
		local level = stage.whole and own or m_min(stage.to, own)
		local skill = skills[#skills]
		for _, one in ipairs(skills) do if level <= one.to then skill = one break end end
		api.useSet("skills", skill.id)
		build.mainSocketGroup = skill.id == openSet and openMain or 1
		for index, group in ipairs(build.skillsTab.socketGroupList) do
			if skill.id ~= openSet and not group.source and group.enabled and group.gemList[1] then build.mainSocketGroup = index break end
		end
		if not stage.whole then api.handlers["build.setLevel"]({ level = level }) end
		api.recalc()
		local calc, base = api.calculator()
		local damage = base.ArmyBestDPS and "ArmyBestDPS" or base.ComboDPS and "ComboDPS" or (base.CombinedDPS or 0) > 0 and "CombinedDPS" or "TotalDPS"
		local found, list = { }, { }
		local tab = build.itemsTab
		for _, slotName in ipairs(SLOTS) do
			local slot = tab.slots[slotName]
			local item = slot and tab.items[slot.selItemId]
			if item and item.base and item.type and not (item.rarity == "UNIQUE" or item.rarity == "RELIC") then
				local text = blankOf(item)
				local blank = parsed(text)
				local before = blank and calc({ repSlotName = slotName, repItem = blank })
				for _, family in ipairs(before and familiesOf(item, m_min(level, LAST_LEVEL)) or { }) do
					local entry = found[family.template]
					if not entry then
						entry = { text = family.template, sample = family.line, least = family.least, damage = 0, pool = 0, minions = 0, slots = { } }
						found[family.template], list[#list + 1] = entry, entry
					end
					entry.slots[#entry.slots + 1] = slotName
					entry.least = m_min(entry.least or 0, family.least or 0)
					if #entry.slots <= slotsFor(family.template) then
						if os.clock() > deadline then
							late = true
						else
							local one = parsed(text .. "\n" .. family.line)
							if one and one.explicitModLines[1] then
								local ok, after = pcall(calc, { repSlotName = slotName, repItem = one })
								if ok and after then
									measured = measured + 1
									local more = percent(after[damage], before[damage])
									-- Minions come whole. A few points of Spirit are worth their share of the next one.
									if damage == "ArmyBestDPS" and (after.Spirit or 0) > (before.Spirit or 0) then more = m_max(more, percent(after.Spirit, before.Spirit)) end
									entry.damage = m_max(entry.damage, more)
									entry.pool = m_max(entry.pool, percent(after.TotalEHP, before.TotalEHP))
									entry.minions = m_max(entry.minions, percent(after.ArmyElementalMaximumHitTaken, before.ArmyElementalMaximumHitTaken))
								end
							end
						end
					end
				end
			end
		end
		for _, entry in ipairs(list) do entry.slots = api.array(entry.slots) end
		out[#out + 1] = { title = stage.title, from = stage.from, to = stage.to, whole = stage.whole or nil, stat = damage, modifiers = api.array(list) }
	end end
	-- The next question starts from the same character.
	api.useSet("items", openItems)
	api.useSet("skills", openSet)
	build.mainSocketGroup = openMain
	if build.characterLevel ~= own then api.handlers["build.setLevel"]({ level = own }) end
	api.recalc()
	if late then notes[#notes + 1] = "Time ran out before every modifier was measured." end

	-- Everything else an item can say, each with the highest number it comes with, so that a search does
	-- not light up the wrong ones.
	if params.stage and params.stage > 1 then return { stages = api.array(out), lines = api.array({ }), notes = api.array(notes), measured = measured, count = #stages } end
	local highest = { }
	local function add(line)
		local key, value = numbersOf(line), tonumber((line:match("%d+%.?%d*"))) or 0
		if not highest[key] or value > highest[key].value then highest[key] = { value = value, line = line } end
	end
	for _, mods in pairs(build.data.itemMods) do
		for _, mod in pairs(type(mods) == "table" and mods or { }) do
			if type(mod) == "table" then
				for _, line in ipairs(mod) do if type(line) == "string" then add(itemLib.applyRange(line, 1)) end end
			end
		end
	end
	for _, base in pairs(build.data.itemBases) do
		if base.name and not base.hidden then
			add(base.name)
			add(base.type or "")
			for line in tostring(base.implicit or ""):gmatch("[^\n]+") do add(itemLib.applyRange(line, 1)) end
		end
	end
	local lines = { }
	for _, entry in pairs(highest) do lines[#lines + 1] = entry.line end
	table.sort(lines)
	return { stages = api.array(out), lines = api.array(lines), notes = api.array(notes), measured = measured, count = #stages }
end)
