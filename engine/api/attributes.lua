-- Strength, Dexterity and Intelligence: what is needed, where it comes from, and which of the small
-- "+5 to any Attribute" passives should give something else.
--
-- Those passives are a free choice, and the right choice depends on the gear: an amulet with Strength
-- makes two or three Strength passives superfluous, a new helmet can need more Intelligence. So the
-- choice is never finished, and whoever changes an item has to look at it again.
--
--   api.attributes()         the totals of the open build and what to switch (part of every summary)
--   api.attributesNeeded()   what gems and gear need at a level on the way, for the guide
--   tree.balance             switches the passives so that every requirement is met
local api = require("api.init")

local s_format, m_floor, m_max, m_min = string.format, math.floor, math.max, math.min

local ATTRIBUTES = { { key = "Str", name = "Strength" }, { key = "Dex", name = "Dexterity" }, { key = "Int", name = "Intelligence" } }
api.attributeList = ATTRIBUTES

-- The passives of that kind that count in every weapon set, by what they give now.
local function choices()
	local found = { Strength = { }, Dexterity = { }, Intelligence = { } }
	for id, node in pairs(build.spec.allocNodes) do
		if node.isAttribute and (node.allocMode or 0) == 0 and found[node.dn] then table.insert(found[node.dn], id) end
	end
	for _, list in pairs(found) do table.sort(list) end
	return found
end

-- What needs the most of an attribute, in words.
local function sourceName(source, attribute)
	if not source then return nil end
	if source.source == "Item" and source.sourceItem then return api.strip(source.sourceItem.name or "") end
	if source.source == "Gem" and source.sourceGem then
		local gem = source.sourceGem
		return s_format("%s (gem level %d)", api.strip((gem.gemData and gem.gemData.name or gem.nameSpec or ""):gsub("%s*{0}%s*", "")), gem.level or 1)
	end
	if source.source == "Support Gems" then return "your " .. attribute .. " support gems, 5 for each" end
end

function api.attributes()
	local env, output = build.calcsTab and build.calcsTab.mainEnv, build.calcsTab and build.calcsTab.mainOutput
	local modDB = env and (env.modDB or env.player and env.player.modDB)
	if not modDB or not output then return nil end
	local passives, rows = choices(), { }
	for index, attribute in ipairs(ATTRIBUTES) do
		local key = attribute.key
		local more = calcLib.mod(modDB, nil, key)
		local gear = modDB:Sum("BASE", { source = "Item" }, key)
		local have, need = output[key] or 0, tonumber(output["Req" .. key]) or 0
		local each = m_max(5 * more, 1)
		rows[index] = {
			key = key, name = attribute.name, have = have, need = need, needFor = need > 0 and sourceName(output["Req" .. key .. "Item"], attribute.name) or nil,
			gear = m_floor(gear * more + 0.5), passives = #passives[attribute.name], each = each,
			-- So many of its passives could give something else without a requirement being missed.
			free = m_max(m_min(#passives[attribute.name], m_floor((have - need) / each + 1e-9)), 0),
			short = m_max(need - have, 0),
		}
	end
	-- Cover what is short with passives that are not needed where they are.
	local switches, spare = { }, { }
	for index, row in ipairs(rows) do spare[index] = row.free end
	for _, row in ipairs(rows) do
		local wanted = math.ceil(row.short / row.each - 1e-9)
		while wanted > 0 do
			local from
			for index in ipairs(rows) do if spare[index] > 0 and (not from or spare[index] > spare[from]) then from = index end end
			if not from then break end
			local count = m_min(spare[from], wanted)
			switches[#switches + 1] = { from = rows[from].name, to = row.name, count = count }
			spare[from], wanted = spare[from] - count, wanted - count
		end
		-- The rest has to come from items, or from passives that are still to be taken.
		if wanted > 0 then row.missing = m_min(row.short, math.ceil(wanted * row.each)) end
	end
	return { rows = api.array(rows), switches = api.array(switches) }
end

api.register("tree.balance", function()
	api.requireBuild()
	-- More than once only because increases to attributes are rounded.
	for _ = 1, 3 do
		local plan = api.attributes()
		if not plan or #plan.switches == 0 then break end
		local passives = choices()
		for _, switch in ipairs(plan.switches) do
			local list = passives[switch.from]
			-- One with a note was chosen on purpose: those come last.
			local notes = build.spec.nodeNotes or { }
			table.sort(list, function(a, b)
				local x, y = (notes[a] or "") ~= "", (notes[b] or "") ~= ""
				if x ~= y then return y end
				return a < b
			end)
			for _ = 1, switch.count do
				local id = table.remove(list, 1)
				for index, attribute in ipairs(ATTRIBUTES) do
					if attribute.name == switch.to then build.spec:SwitchAttributeNode(id, index) end
				end
			end
		end
		build.spec:BuildAllDependsAndPaths()
		api.recalc()
	end
	return api.afterTreeChange()
end)

-- ---------------------------------------------------------------- on the way

local function add(to, from, factor)
	for _, attribute in ipairs(ATTRIBUTES) do
		to[attribute.key] = to[attribute.key] + (from[attribute.key] or 0) * (factor or 1)
	end
end

-- What a list of modifiers gives without any condition. Items keep theirs in a plain list.
local function sumOf(modList)
	local out = { Str = 0, Dex = 0, Int = 0 }
	for _, mod in ipairs(modList or { }) do
		if mod.type == "BASE" and out[mod.name] and not mod[1] and type(mod.value) == "number" then out[mod.name] = out[mod.name] + mod.value end
	end
	return out
end
api.attributesOfMods = sumOf

local function itemsOf(itemSetId)
	local tab, out = build.itemsTab, { }
	local set = tab.itemSets[itemSetId] or { }
	for _, slot in ipairs(tab.orderedSlots or { }) do
		local entry = set[slot.slotName]
		local item = entry and type(entry) == "table" and tab.items[entry.selItemId]
		if item and item.base and item.requirements and not slot.nodeId then out[#out + 1] = { item = item, slot = slot } end
	end
	return out
end

-- What gems and gear need at one level, and what the gear of that set gives. `gemAt(gem, level)` says which
-- level a gem has by then, or nothing if it cannot be had yet; `grantedFrom(nodeId)` from when on a passive
-- that grants a skill is there (its supports count like all others). Gems are exact. An item of the set is
-- usually made for a later level; what one wears until then needs less, so its requirement is scaled.
function api.attributesNeeded(level, skillSetId, itemSetId, gemAt, grantedFrom)
	local need, given, colours = { Str = 0, Dex = 0, Int = 0 }, { Str = 0, Dex = 0, Int = 0 }, { 0, 0, 0 }
	local set = build.skillsTab.skillSets[skillSetId]
	for _, group in ipairs(set and set.socketGroupList or { }) do
		local first = group.gemList[1]
		local passive = tonumber(tostring(group.source or ""):match("^Tree:(%d+)"))
		local there = first and first.gemData and first.enabled and (group.source and (not passive or grantedFrom(passive) <= level) or not group.source and gemAt(first, level))
		if group.enabled and there then
			for _, gem in ipairs(group.gemList) do
				local gemData = gem.gemData
				local at = gem.enabled and gemData and gemAt(gem, level)
				local effect = gemData and gemData.grantedEffect
				if at and effect.support then
					if colours[effect.color] then colours[effect.color] = colours[effect.color] + 1 end
				elseif at and not group.source then
					local line = effect.levels[at]
					local required = line and line.levelRequirement or 1
					for _, attribute in ipairs(ATTRIBUTES) do
						need[attribute.key] = m_max(need[attribute.key], calcLib.getGemStatRequirement(required, gemData["req" .. attribute.key] or 0, false))
					end
				end
			end
		end
	end
	for index, attribute in ipairs(ATTRIBUTES) do need[attribute.key] = m_max(need[attribute.key], colours[index] * 5) end
	for _, entry in ipairs(itemsOf(itemSetId)) do
		local requirements = entry.item.requirements
		local from = tonumber(requirements.level) or 1
		local part = from > level and level / from or 1
		for _, attribute in ipairs(ATTRIBUTES) do
			need[attribute.key] = m_max(need[attribute.key], m_floor((requirements[attribute.key:lower() .. "Mod"] or 0) * part))
		end
		if from <= level then add(given, sumOf(entry.item.modList or entry.item.slotModList and entry.item.slotModList[1])) end
	end
	return need, given
end

-- What the class starts with.
function api.attributesOfClass()
	local tree, id = build.spec.tree, build.spec.curClassId
	local stats = tree.characterData and tree.characterData[id] or tree.classes[id] or { }
	return { Str = stats.base_str or 0, Dex = stats.base_dex or 0, Int = stats.base_int or 0 }
end
