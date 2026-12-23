-- What a build wants to see on the ground: the facts behind an item filter made for it.
--
-- The filter itself is written by the server (server/src/filter). Here it is read off the build which
-- bases, uniques, jewels, charms, runes and lineage supports it uses, stage by stage (the item sets
-- whose names carry levels, see sets.lua), and which other bases serve the same purpose. Nothing is
-- changed or measured.
--
-- A filter goes by the names the game uses. Path of Building 0.25.0 still has those from before
-- patch 1.0, so a base is looked up by its internal id in game_items.lua. An engine that knows every
-- base of that list is at least as new, and its own names are used.
local api = require("api.init")
local listed = require("game_items")

-- Bases as good as the best one for their purpose, as a share of its defences or damage.
local AS_GOOD = 0.9
local FINAL_LEVEL = 60

local game

local function readEngine()
	local bases = { }
	for id, base in pairs(build.data.itemBases) do
		local tags = base.tags or { }
		if base.name and not base.hidden and not tags.runeforged and not tags.demigods and not id:find("Demigod") and (not tags.not_for_sale or base.type == "Jewel") then
			local armour, weapon = base.armour or { }, base.weapon
			bases[id] = {
				name = base.name, type = base.type, subType = base.subType or "", level = base.req and base.req.level or 0,
				armour = armour.Armour or 0, evasion = armour.Evasion or 0, energyShield = armour.EnergyShield or 0,
				power = weapon and ((weapon.PhysicalMin or 0) + (weapon.PhysicalMax or 0)) / 2 * (weapon.AttackRateBase or 0) or 0,
			}
		end
	end
	return bases
end

local function readList()
	local bases = { }
	for id, entry in pairs(listed.bases) do
		bases[id] = { name = entry[1], type = entry[2], subType = entry[3], level = entry[4], armour = entry[5], evasion = entry[6], energyShield = entry[7], power = entry[8] }
	end
	return bases
end

-- The bases of the game by internal id, and the id of every base object of the engine.
local function gameBases()
	if game then return game end
	local newer = true
	for id in pairs(listed.bases) do
		if not build.data.itemBases[id] then newer = false break end
	end
	game = { bases = newer and readEngine() or readList(), ids = { }, own = newer }
	for id, base in pairs(build.data.itemBases) do game.ids[base] = id end
	return game
end

local function has(value) return value > 0 and 1 or 0 end
local function profileOf(base)
	if base.armour + base.evasion + base.energyShield == 0 then return nil end
	return { armour = has(base.armour), evasion = has(base.evasion), energyShield = has(base.energyShield) }
end

local function sameProfile(a, b)
	return has(a.armour) == has(b.armour) and has(a.evasion) == has(b.evasion) and has(a.energyShield) == has(b.energyShield)
end

-- A base that was reworked (Runeforged, Runemastered) drops as the plain one.
local function gameBase(item)
	local id = item.base and gameBases().ids[item.base]
	if not id then return nil end
	return game.bases[id] or game.bases[(id:gsub("Verisium.*$", ""))]
end

-- Other bases that serve as well as the best of their kind. Without defences or weapon damage (wands,
-- sceptres, jewellery) the implicit decides, and only the base of the build itself will do.
local function equals(base)
	local rating = base.power > 0 and "power" or "defence"
	local function rate(other) return rating == "power" and other.power or other.armour + other.evasion + other.energyShield end
	local best, out, seen = 0, { }, { }
	if rate(base) == 0 then return out end
	for _, other in pairs(game.bases) do
		if other.type == base.type and other.subType == base.subType and sameProfile(other, base) then best = math.max(best, rate(other)) end
	end
	for _, other in pairs(game.bases) do
		if other.type == base.type and other.subType == base.subType and sameProfile(other, base) and other.level >= FINAL_LEVEL and rate(other) >= best * AS_GOOD and not seen[other.name] then
			seen[other.name] = true
			out[#out + 1] = other.name
		end
	end
	table.sort(out)
	return out
end

-- The item level at which every modifier of a crafted item can appear.
local function modifierLevel(item)
	local level
	for _, list in ipairs({ item.prefixes or { }, item.suffixes or { } }) do
		for _, affix in ipairs(list) do
			local mod = item.affixes and affix.modId and affix.modId ~= "None" and item.affixes[affix.modId]
			if mod then level = math.max(level or 1, mod.level or 1) end
		end
	end
	return level
end

local function describe(slot, item, notes)
	local base = gameBase(item)
	if not base then
		notes[#notes + 1] = string.format("%s: the game has no base called %s, so the filter cannot look for it.", slot, tostring(item.baseName))
		return nil
	end
	local unique = item.rarity == "UNIQUE" or item.rarity == "RELIC"
	local runes = { }
	for _, name in ipairs(item.runes or { }) do
		if name ~= "None" and (listed.runes[name] or game.own and build.data.itemMods.Runes[name]) then runes[#runes + 1] = name end
	end
	return {
		slot = slot, type = base.type, subType = base.subType, base = base.name, level = base.level,
		unique = unique and (item.title or item.name) or nil, rarity = item.rarity,
		profile = profileOf(base), equals = api.array(unique and { } or equals(base)),
		itemLevel = tonumber(item.itemLevel) or nil, modifierLevel = modifierLevel(item), runes = api.array(runes),
	}
end

api.register("filter.facts", function()
	api.requireBuild()
	gameBases()
	local notes, tab = { }, build.itemsTab
	local stages = { }
	for index, stretch in ipairs(api.stretches("items", notes, "filter")) do
		local active = stretch.id == tab.activeItemSetId
		local set = active and tab.activeItemSet or tab.itemSets[stretch.id]
		local gear = { }
		for _, slot in ipairs(tab.orderedSlots) do
			-- Sockets in the tree belong to the tree, not to a set of items.
			if not slot.nodeId then
				local worn = active and slot or set[slot.slotName]
				local item = type(worn) == "table" and worn.selItemId and worn.selItemId ~= 0 and tab.items[worn.selItemId]
				gear[#gear + 1] = item and describe(slot.slotName, item, notes) or nil
			end
		end
		stages[index] = { title = stretch.title, from = stretch.from, to = stretch.to, whole = stretch.whole, gear = api.array(gear) }
	end

	local jewels = { }
	for _, stretch in ipairs(api.stretches("tree", { }, "filter")) do
		local spec = build.treeTab.specList[stretch.id]
		for nodeId, itemId in pairs(spec.jewels) do
			local item = spec.allocNodes[nodeId] and tab.items[itemId]
			jewels[#jewels + 1] = item and describe("Jewel", item, notes) or nil
		end
	end
	table.sort(jewels, function(a, b) return a.base .. (a.unique or "") < b.base .. (b.unique or "") end)

	local supports, seen = { }, { }
	for _, stretch in ipairs(api.stretches("skills", { }, "filter")) do
		for _, group in ipairs(build.skillsTab.skillSets[stretch.id].socketGroupList) do
			local skill
			for _, gem in ipairs(group.enabled and group.gemList or { }) do
				local effect = gem.gemData and gem.gemData.grantedEffect
				if effect and not effect.support then skill = skill or gem.gemData.name end
				if effect and effect.isLineage and gem.enabled and not seen[gem.gemData.name] and (listed.lineage[gem.gemData.name] or game.own) then
					seen[gem.gemData.name] = true
					supports[#supports + 1] = { name = gem.gemData.name, skill = skill }
				end
			end
		end
	end
	-- The kind of every base, so that the filter can tell the item class of a unique by its base.
	local kinds = { }
	for _, base in pairs(game.bases) do
		kinds[base.name] = base.subType ~= "" and base.type .. "/" .. base.subType or base.type
	end
	return { stages = api.array(stages), jewels = api.array(jewels), supports = api.array(supports), notes = api.array(notes), level = build.characterLevel, kinds = api.object(kinds) }
end)
