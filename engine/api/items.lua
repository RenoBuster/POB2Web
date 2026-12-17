-- Items: equipment slots, the item list, adding items from text, unique lookup.
local api = require("api.init")
local gameData = require("game_data")

local function itemsTab()
	api.requireBuild()
	return build.itemsTab
end

local function getItem(itemId)
	local item = itemsTab().items[tonumber(itemId) or 0]
	if not item then
		api.fail("This item does not exist.", "bad_item")
	end
	return item
end

local function getSlot(slotName)
	local tab = itemsTab()
	local slot = tab.slots[tostring(slotName or "")]
	if not slot then
		for _, candidate in pairs(tab.sockets) do
			if candidate.slotName == slotName then
				slot = candidate
				break
			end
		end
	end
	if not slot then
		api.fail("Unknown equipment slot: " .. tostring(slotName), "bad_slot")
	end
	return slot
end

local function modLines(item, key)
	local lines = { }
	for _, modLine in ipairs(item[key] or { }) do
		if item:CheckModLineVariant(modLine) then
			lines[#lines + 1] = modLine.line
		end
	end
	return lines
end

local function describeItem(item, detail)
	local entry = {
		id = item.id,
		name = item.name,
		title = item.title,
		base = item.baseName,
		type = item.type,
		rarity = item.rarity,
		quality = item.quality,
		levelReq = item.requirements and item.requirements.level or nil,
		corrupted = item.corrupted or nil,
	}
	if detail then
		entry.text = item:BuildRaw()
		entry.implicits = modLines(item, "implicitModLines")
		entry.enchants = modLines(item, "enchantModLines")
		entry.runes = modLines(item, "runeModLines")
		entry.mods = modLines(item, "explicitModLines")
	end
	return entry
end

local function listItems()
	local tab = itemsTab()
	local slots = { }
	for _, slot in ipairs(tab.orderedSlots) do
		local isSocket = slot.nodeId ~= nil
		if slot:IsShown() and (not isSocket or build.spec.allocNodes[slot.nodeId]) then
			local item = tab.items[slot.selItemId]
			slots[#slots + 1] = {
				slot = slot.slotName,
				label = api.strip(slot.label or slot.slotName),
				itemId = slot.selItemId ~= 0 and slot.selItemId or nil,
				itemName = item and item.name or nil,
				rarity = item and item.rarity or nil,
				weaponSet = slot.weaponSet,
				nodeId = slot.nodeId,
				parent = slot.parentSlot and slot.parentSlot.slotName or nil,
				active = slot.controls and slot.controls.activate and (slot.active or false) or nil,
				canToggle = (slot.controls and slot.controls.activate) and true or nil,
				note = slot.note ~= "" and slot.note or nil, canNote = build.data.buildFileInventorySlotMap[slot.slotName] and true or nil,
			}
		end
	end
	local items = { }
	local equipped = { }
	for _, slot in ipairs(tab.orderedSlots) do
		if slot.selItemId and slot.selItemId ~= 0 then
			equipped[slot.selItemId] = slot.slotName
		end
	end
	-- What the other item sets wear is not lying around unused.
	local inSets = { }
	for _, setId in ipairs(tab.itemSetOrderList) do
		local set, seen = tab.itemSets[setId], { }
		for _, entry in pairs(setId ~= tab.activeItemSetId and set or { }) do
			local itemId = type(entry) == "table" and entry.selItemId
			if itemId and itemId ~= 0 and not seen[itemId] then
				seen[itemId] = true
				inSets[itemId] = inSets[itemId] or { }
				table.insert(inSets[itemId], set.title or "Default")
			end
		end
	end
	for _, itemId in ipairs(tab.itemOrderList) do
		local item = tab.items[itemId]
		if item then
			local entry = describeItem(item, true)
			entry.equippedIn = equipped[itemId]
			entry.inSets = inSets[itemId] and api.array(inSets[itemId]) or nil
			local fits = { }
			for _, slot in ipairs(slots) do
				if tab:IsItemValidForSlot(item, slot.slot) then fits[#fits + 1] = slot.slot end
			end
			entry.fits = api.array(fits)
			items[#items + 1] = entry
		end
	end
	return {
		slots = api.array(slots),
		items = api.array(items),
		itemSet = tab.activeItemSetId,
		useSecondWeaponSet = tab.activeItemSet.useSecondWeaponSet or false,
	}
end
api.listItems = listItems

local function afterItemChange()
	local tab = build.itemsTab
	tab:PopulateSlots()
	tab:AddUndoState()
	build.modFlag = true
	api.recalc()
	return { summary = api.summary(), items = listItems() }
end

-- Build an item from the text the game puts on the clipboard (Ctrl+C on an item), or from
-- the same format written by hand.
local function parseItem(text)
	text = tostring(text or ""):gsub("\r\n", "\n")
	if not text:match("%S") then
		api.fail("The item text is empty.", "bad_item")
	end
	local ok, item = pcall(function()
		return new("Item"):Item(text)
	end)
	if not ok or not item or not item.base then
		api.fail("This text is not an item this tool can read. Copy the item in the game with Ctrl+C and paste it here.", "bad_item")
	end
	return item
end

api.register("items.list", listItems)

api.register("items.add", function(params)
	local tab = itemsTab()
	local item = parseItem(params.text)
	local slot = params.slot and getSlot(params.slot) or nil
	if slot and not tab:IsItemValidForSlot(item, slot.slotName) then
		api.fail(item.name .. " cannot be equipped in " .. api.strip(slot.label or slot.slotName) .. ".", "wrong_slot")
	end
	tab:AddItem(item, slot ~= nil or params.equip == false)
	if slot then
		slot:SetSelItemId(item.id)
	end
	local result = afterItemChange()
	result.itemId = item.id
	return result
end)

api.register("items.equip", function(params)
	local tab = itemsTab()
	local slot = getSlot(params.slot)
	if params.itemId == nil or params.itemId == 0 then
		slot:SetSelItemId(0)
		return afterItemChange()
	end
	local item = getItem(params.itemId)
	if not tab:IsItemValidForSlot(item, slot.slotName) then
		api.fail(item.name .. " cannot be equipped in " .. api.strip(slot.label or slot.slotName) .. ".", "wrong_slot")
	end
	slot:SetSelItemId(item.id)
	return afterItemChange()
end)

api.register("items.setActive", function(params)
	local tab = itemsTab()
	local slot = getSlot(params.slot)
	if not (slot.controls and slot.controls.activate) then
		api.fail("Only flasks and charms can be switched on and off.", "bad_slot")
	end
	slot.active = params.active and true or false
	tab.activeItemSet[slot.slotName].active = slot.active
	return afterItemChange()
end)

api.register("items.replace", function(params)
	local tab = itemsTab()
	local old = getItem(params.itemId)
	local item = parseItem(params.text)
	item.id = old.id
	tab:AddItem(item, true)
	return afterItemChange()
end)

-- A note at an item slot, shown in the game at that slot (see guide.lua).
api.register("items.setNote", function(params)
	local slot = itemsTab().slots[tostring(params.slot or "")]
	if not slot or not build.data.buildFileInventorySlotMap[slot.slotName] then
		api.fail("This slot cannot have a note.", "bad_slot")
	end
	slot.note = api.noteText(params.note)
	return afterItemChange()
end)

api.register("items.remove", function(params)
	local tab = itemsTab()
	tab:DeleteItem(getItem(params.itemId))
	return afterItemChange()
end)

api.register("items.setWeaponSet", function(params)
	local tab = itemsTab()
	tab.activeItemSet.useSecondWeaponSet = params.second and true or false
	return afterItemChange()
end)

-- The full item description with the stat changes equipping it would cause.
api.register("items.tooltip", function(params)
	local tab = itemsTab()
	local item, inBuild
	if params.itemId then
		item, inBuild = getItem(params.itemId), true
	else
		item = parseItem(params.text)
		item:BuildModList()
	end
	local slot = params.slot and getSlot(params.slot) or nil
	local tooltip = api.newTooltip()
	tab:AddItemTooltip(tooltip, item, slot, not inBuild)
	return { name = item.name, rarity = item.rarity, lines = api.tooltipLines(tooltip) }
end)

-- The plain values of a table: switches, numbers and words.
local function plainValues(from)
	local out = { }
	for key, value in pairs(from) do if type(value) ~= "table" then out[key] = value end end
	return out
end
local function putBack(into, values)
	for key, value in pairs(into) do if type(value) ~= "table" and values[key] == nil then into[key] = nil end end
	for key, value in pairs(values) do into[key] = value end
end

-- Puts something on for a moment, measures, and takes it off again. The engine tidies up the skills whenever an
-- item changes, and leaves them that way: an item that goes and comes back has its own skill at the end of the list,
-- so that the number of the main skill is that of another one; and skills that cannot be used with the new weapon
-- are switched off in that weapon set for good. So all of that is written down before and put back after.
function api.tryOn(put, measure, back)
	local list, main = build.skillsTab.socketGroupList, build.mainSocketGroup
	local groups, values, input = { unpack(list) }, { }, plainValues(build.calcsTab.input)
	for index, group in ipairs(groups) do values[index] = plainValues(group) end
	-- What somebody has set at the skill of an item is kept here once the item is gone.
	local set = build.skillsTab.skillSets[build.skillsTab.activeSkillSetId]
	local shelf, kept = set and set.removedSocketGroupList or { }, { }
	for key, group in pairs(shelf) do kept[key] = group end
	put()
	api.recalc()
	local ok, result = pcall(measure)
	back()
	local function restore()
		for index = #list, 1, -1 do list[index] = nil end
		for index, group in ipairs(groups) do
			list[index] = group
			putBack(group, values[index])
		end
		for key in pairs(shelf) do shelf[key] = nil end
		for key, group in pairs(kept) do shelf[key] = group end
		build.mainSocketGroup = main
		putBack(build.calcsTab.input, input)
	end
	-- Twice: the first calculation with the old items may tidy up once more.
	restore()
	api.recalc()
	restore()
	api.recalc()
	if not ok then io.stderr:write("trying something on: " .. tostring(result) .. "\n") end
	return ok, result
end

-- A new weapon for the main hand does not have to cost the Sceptre that is there: it can go into the other
-- hand, in place of the Focus or shield. Many minion builds hold a mace and a Sceptre like that. One slot
-- alone never shows it, so this is tried as well.
function api.otherHand(item, slotName)
	local tab = build.itemsTab
	local swap = slotName:match("^Weapon 1( Swap)$") or slotName == "Weapon 1" and ""
	if not swap or not item.base.tags.onehand or item.type == "Sceptre" then return nil end
	local main, other = tab.slots[slotName], tab.slots["Weapon 2" .. swap]
	local sceptre = main and tab.items[main.selItemId]
	if not sceptre or sceptre.type ~= "Sceptre" or not other then return nil end
	local _, base = api.calculator()
	local before, left = other.selItemId, tab.items[other.selItemId]
	local ok, output = api.tryOn(function() other:SetSelItemId(sceptre.id) end,
		function() return (api.calculator())({ repSlotName = slotName, repItem = item }) end,
		function() other:SetSelItemId(before or 0) end)
	if not ok then return nil end
	return { keeps = sceptre.name, instead = left and left.name or nil, changes = api.compareOutputs(base, output), breaks = api.breaks(base, output) }
end

-- The original names the kind for a Focus, a shield or a quiver, and the first flask slot for every flask. This is
-- the slot it fits into.
local function fittingSlot(item, name)
	local tab = itemsTab()
	if tab.slots[name] and tab:IsItemValidForSlot(item, name) then return name end
	for _, slot in ipairs(tab.orderedSlots) do
		if not slot.nodeId and slot:IsShown() and tab:IsItemValidForSlot(item, slot.slotName) then return slot.slotName end
	end
	return tab.slots[name] and name or "Weapon 2"
end

-- Stat changes from equipping an item in a slot, as numbers. Nothing is changed.
api.register("items.preview", function(params)
	local tab = itemsTab()
	local item
	if params.itemId then
		item = getItem(params.itemId)
	else
		item = parseItem(params.text)
		item:BuildModList()
	end
	local slotName = params.slot
	if not slotName then
		slotName = tab.GetComparisonSlotNameForItem and tab:GetComparisonSlotNameForItem(item) or item:GetPrimarySlot()
		slotName = fittingSlot(item, slotName)
	end
	local slot = getSlot(slotName)
	if not tab:IsItemValidForSlot(item, slot.slotName) then
		api.fail(item.name .. " cannot be equipped in " .. api.strip(slot.label or slot.slotName) .. ".", "wrong_slot")
	end
	local current = tab.items[slot.selItemId]
	local changes, after, before = api.whatIf({ repSlotName = slot.slotName, repItem = item })
	return { otherHand = api.otherHand(item, slot.slotName), breaks = api.breaks(before, after, item, slot.slotName), name = item.name, slot = slot.slotName, replaces = current and current.name or nil, changes = changes, unique = api.canMeasureUnique(item, slot) or nil, uncounted = api.uncounted(item) }
end)

-- What each line of a unique item does in this build, see uniques.lua. Nothing is changed.
api.register("items.effects", function(params)
	local tab = itemsTab()
	local item
	if params.itemId then
		item = getItem(params.itemId)
	else
		item = parseItem(params.text)
		item:BuildModList()
	end
	if not api.isUnique(item) then
		api.fail("Only unique items have effects of their own.", "not_unique")
	end
	local name = params.slot or (tab.GetComparisonSlotNameForItem and tab:GetComparisonSlotNameForItem(item) or item:GetPrimarySlot())
	if not params.slot then name = fittingSlot(item, name) end
	local slot = getSlot(name)
	if not tab:IsItemValidForSlot(item, slot.slotName) then
		api.fail(item.name .. " cannot be equipped in " .. api.strip(slot.label or slot.slotName) .. ".", "wrong_slot")
	end
	return api.uniqueEffects(item, slot.slotName, math.min(tonumber(params.seconds) or 30, 40))
end)

local function matchesText(item, query)
	if query == "" then
		return true
	end
	if item.name:lower():find(query, 1, true) or (item.baseName or ""):lower():find(query, 1, true) then
		return true
	end
	for _, key in ipairs({ "implicitModLines", "explicitModLines" }) do
		for _, modLine in ipairs(item[key] or { }) do
			if modLine.line:lower():find(query, 1, true) then
				return true
			end
		end
	end
	return false
end

api.register("items.searchUniques", function(params)
	local tab = itemsTab()
	local query = tostring(params.query or ""):lower()
	local limit = math.min(tonumber(params.limit) or 30, 100)
	local slot = params.slot and getSlot(params.slot) or nil
	local wantType = params.type and tostring(params.type):lower() or nil
	local found = { }
	for _, item in pairs(main.uniqueDB.list) do
		if (not wantType or (item.type or ""):lower() == wantType)
			and (not slot or tab:IsItemValidForSlot(item, slot.slotName))
			and matchesText(item, query) then
			found[#found + 1] = item
		end
	end
	table.sort(found, function(a, b) return a.name < b.name end)
	local total = #found
	local out = { }
	for index = 1, math.min(total, limit) do
		local item = found[index]
		local entry = describeItem(item, true)
		entry.id = nil
		entry.ahead = gameData.new[item.name] and "new" or gameData.changed[item.name] and "changed" or nil
		out[index] = entry
	end
	return { total = total, uniques = api.array(out) }
end)

-- The uniques of the release as they are in its files, without what game_data.lua adds. For scripts/unique-data.py.
api.register("items.originalUniques", function()
	api.requireBuild()
	local out = { }
	for index, item in ipairs(gameData.originals()) do
		out[index] = { title = item.title, base = item.baseName, level = item.requirements.naturalLevel, mods = modLines(item, "explicitModLines"), implicits = modLines(item, "implicitModLines") }
	end
	return { version = launch.versionNumber, uniques = api.array(out) }
end)

-- What game_data.lua did, for the self-check.
api.register("items.gameData", function()
	local function names(set)
		local out = { }
		for name in pairs(set) do out[#out + 1] = name end
		table.sort(out)
		return api.array(out)
	end
	return { version = gameData.version, new = names(gameData.new), changed = names(gameData.changed), known = api.array(gameData.known), failed = api.array(gameData.failed) }
end)

-- Base item types, for writing a rare item by hand.
api.register("items.searchBases", function(params)
	api.requireBuild()
	local query = tostring(params.query or ""):lower()
	local wantType = params.type and tostring(params.type):lower() or nil
	local limit = math.min(tonumber(params.limit) or 40, 200)
	local maxLevel = tonumber(params.maxLevel)
	local wantSub = params.subType and tostring(params.subType):lower() or nil
	local found = { }
	for id, base in pairs(build.data.itemBases) do
		local name = base.name or ""
		-- The golden bases of the demigods were prizes of races; nobody finds or buys one.
		if not base.hidden and not (base.tags and base.tags.demigods) and not tostring(id):find("Demigod") and name ~= "" and (not wantType or (base.type or ""):lower() == wantType)
			and (not maxLevel or ((base.req and base.req.level) or 1) <= maxLevel)
			and (not wantSub or (base.subType or ""):lower() == wantSub)
			and (query == "" or name:lower():find(query, 1, true) or (base.type or ""):lower():find(query, 1, true)) then
			found[#found + 1] = {
				name = name, type = base.type, subType = base.subType,
				levelReq = base.req and base.req.level or nil,
				reqStr = base.req and base.req.str or nil, reqDex = base.req and base.req.dex or nil, reqInt = base.req and base.req.int or nil,
				implicit = base.implicit,
				-- What the plain base brings: the numbers every modifier builds on.
				physicalDamage = base.weapon and base.weapon.PhysicalMin and (base.weapon.PhysicalMin .. "-" .. base.weapon.PhysicalMax) or nil,
				attacksPerSecond = base.weapon and base.weapon.AttackRateBase or nil,
				critChance = base.weapon and base.weapon.CritChanceBase or nil,
				armour = base.armour and base.armour.Armour or nil,
				evasion = base.armour and base.armour.Evasion or nil,
				energyShield = base.armour and base.armour.EnergyShield or nil,
			}
		end
	end
	table.sort(found, function(a, b)
		if (a.levelReq or 0) ~= (b.levelReq or 0) then return (a.levelReq or 0) > (b.levelReq or 0) end
		return a.name < b.name
	end)
	local total = #found
	for i = #found, limit + 1, -1 do found[i] = nil end
	return { total = total, bases = api.array(found) }
end)

api.register("items.types", function()
	api.requireBuild()
	local types = { }
	for _, typeName in ipairs(build.data.itemBaseTypeList or { }) do
		types[#types + 1] = typeName
	end
	return { types = api.array(types) }
end)
