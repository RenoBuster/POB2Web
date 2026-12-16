-- Crafted items: magic and rare items put together from the game's own modifier tables.
--
-- The rules are the engine's, not ours: which modifiers exist for a base type
-- (item.affixes), whether one can appear on that base (Item:GetModSpawnWeight, which also
-- covers base-specific restrictions), how many prefixes and suffixes fit (item.affixLimit,
-- item.prefixes.limit), and that two modifiers of the same group exclude each other (as the
-- desktop affix picker does). An item is built in Path of Building's own text format
-- ("Crafted: true", "Prefix: {range:x}ModId") and the engine writes the modifier lines itself
-- (Item:Craft), so no free text ends up on the item.
local api = require("api.init")

local DEFAULT_ITEM_LEVEL = 82

-- Bases are stored under internal ids; people and models know them by name.
local function findBase(baseName)
	local wanted = tostring(baseName or ""):lower()
	for _, candidate in pairs(build.data.itemBases) do
		if candidate.name and candidate.name:lower() == wanted and not candidate.hidden then
			return candidate
		end
	end
	api.fail("\"" .. tostring(baseName) .. "\" is not a base item type. Look one up first.", "bad_base")
end

-- An empty crafted item of the given base and rarity, to ask the engine about its rules.
local function blankItem(baseName, rarity)
	local base = findBase(baseName)
	local item = new("Item"):Item("Rarity: " .. rarity .. "\nNew Item\n" .. base.name .. "\nCrafted: true")
	if not item.base or not item.affixes or not item.crafted then
		api.fail(base.name .. " cannot have crafted modifiers.", "bad_base")
	end
	return item, base.name
end

local function limits(item)
	local half = (item.affixLimit or 0) / 2
	return item.prefixes.limit or half, item.suffixes.limit or half
end

local function modText(mod)
	local lines = { }
	for index, line in ipairs(mod) do
		lines[index] = line
	end
	return table.concat(lines, " / ")
end

-- Every modifier that can appear on this base, grouped into families of tiers.
api.register("items.affixes", function(params)
	api.requireBuild()
	local item, baseName = blankItem(params.base, "RARE")
	local itemLevel = tonumber(params.itemLevel) or DEFAULT_ITEM_LEVEL
	local search = params.search and tostring(params.search):lower() or nil
	local wantKind = params.kind and tostring(params.kind):lower() or nil
	local families, order = { }, { }
	for modId, mod in pairs(item.affixes) do
		if (mod.type == "Prefix" or mod.type == "Suffix") and item:GetModSpawnWeight(mod) > 0
			and (not wantKind or mod.type:lower() == wantKind) then
			local key = mod.type .. "|" .. tostring(mod.group) .. "|" .. table.concat(mod.statOrder or { }, ",")
			local family = families[key]
			if not family then
				family = { kind = mod.type, group = mod.group, tiers = { } }
				families[key] = family
				order[#order + 1] = family
			end
			family.tiers[#family.tiers + 1] = { id = modId, level = mod.level or 1, text = modText(mod) }
		end
	end
	local out = { }
	for _, family in ipairs(order) do
		table.sort(family.tiers, function(a, b) return a.level > b.level end)
		for rank, tier in ipairs(family.tiers) do
			tier.tier = rank -- T1 is the best tier
		end
		local matches = not search or tostring(family.group):lower():find(search, 1, true) ~= nil
		if not matches then
			for _, tier in ipairs(family.tiers) do
				if tier.text:lower():find(search, 1, true) then
					matches = true
					break
				end
			end
		end
		if matches then
			local allowed = { }
			for _, tier in ipairs(family.tiers) do
				if tier.level <= itemLevel then
					allowed[#allowed + 1] = tier
				end
			end
			if allowed[1] then
				local entry = { kind = family.kind, group = family.group, best = allowed[1], tierCount = #family.tiers }
				local wantTier = tonumber(params.tier)
				if wantTier then
					-- The tier asked for, or the nearest one this family has at this item level.
					local pick = allowed[#allowed]
					for _, tier in ipairs(allowed) do
						if tier.tier >= wantTier then
							pick = tier
							break
						end
					end
					entry.pick = pick
				end
				if params.allTiers then
					entry.tiers = allowed
				end
				out[#out + 1] = entry
			end
		end
	end
	table.sort(out, function(a, b)
		if a.kind ~= b.kind then return a.kind < b.kind end
		return tostring(a.group) < tostring(b.group)
	end)
	local prefixLimit, suffixLimit = limits(item)
	return {
		base = baseName,
		type = item.type,
		itemLevel = itemLevel,
		rare = { prefixes = prefixLimit, suffixes = suffixLimit },
		families = api.array(out),
	}
end)

local function readEntry(entry)
	local modId = type(entry) == "table" and (entry.id or entry.modId) or entry
	local roll = type(entry) == "table" and tonumber(entry.roll) or nil
	return modId, roll
end

-- The checks a set of chosen modifiers has to pass. Returns a list of problems (empty = valid).
local function problemsOf(item, spec, itemLevel)
	local problems = { }
	local prefixLimit, suffixLimit = limits(item)
	local groups = { }
	local function checkList(list, kind, limit)
		local used = 0
		for _, entry in ipairs(list or { }) do
			local modId, roll = readEntry(entry)
			if modId and modId ~= "None" then
				used = used + 1
				local mod = type(modId) == "string" and item.affixes[modId] or nil
				if not mod then
					problems[#problems + 1] = "\"" .. tostring(modId) .. "\" is not a modifier that exists for " .. item.baseName .. "."
				else
					if mod.type ~= kind then
						problems[#problems + 1] = modText(mod) .. " is a " .. tostring(mod.type):lower() .. ", not a " .. kind:lower() .. "."
					end
					if item:GetModSpawnWeight(mod) <= 0 then
						problems[#problems + 1] = modText(mod) .. " cannot appear on " .. item.baseName .. "."
					end
					if (mod.level or 1) > itemLevel then
						problems[#problems + 1] = modText(mod) .. " needs item level " .. mod.level .. ", the item has " .. itemLevel .. "."
					end
					if mod.group then
						if groups[mod.group] then
							problems[#problems + 1] = modText(mod) .. " and " .. groups[mod.group] .. " are the same kind of modifier (" .. mod.group .. "); an item can have only one of them."
						else
							groups[mod.group] = modText(mod)
						end
					end
					if roll and (roll < 0 or roll > 1) then
						problems[#problems + 1] = "The roll of " .. modText(mod) .. " must be between 0 (lowest) and 1 (highest)."
					end
				end
			end
		end
		if used > limit then
			problems[#problems + 1] = "A " .. item.rarity:lower() .. " " .. item.type .. " can have at most " .. limit .. " " .. kind:lower() .. (limit == 1 and "" or "es") .. "; " .. used .. " were chosen."
		end
	end
	checkList(spec.prefixes, "Prefix", prefixLimit)
	checkList(spec.suffixes, "Suffix", suffixLimit)
	return problems
end

-- Which tier a chosen modifier is within its family on this base (T1 = best).
local function tierOf(item, modId)
	local mod = item.affixes[modId]
	if not mod then
		return nil
	end
	local rank, count = 1, 1
	for otherId, other in pairs(item.affixes) do
		if otherId ~= modId and other.type == mod.type and other.group == mod.group
			and table.concat(other.statOrder or { }, ",") == table.concat(mod.statOrder or { }, ",")
			and item:GetModSpawnWeight(other) > 0 then
			count = count + 1
			if (other.level or 1) > (mod.level or 1) then
				rank = rank + 1
			end
		end
	end
	return rank, count
end

-- How hard the item is to get, judged by the tiers of its modifiers.
local function gradeOf(item)
	local total, n, tiers = 0, 0, { }
	for _, list in ipairs({ item.prefixes, item.suffixes }) do
		for _, affix in ipairs(list) do
			if affix.modId and affix.modId ~= "None" then
				local rank, count = tierOf(item, affix.modId)
				if rank then
					total, n = total + rank, n + 1
					tiers[#tiers + 1] = "T" .. rank .. " of " .. count .. ": " .. modText(item.affixes[affix.modId])
				end
			end
		end
	end
	if n == 0 then
		return "Empty", tiers
	end
	local average = total / n
	local grade
	if average <= 1.2 then
		grade = "Top (showcase item: every modifier at its best tier. It can exist, but almost nobody owns one)"
	elseif average <= 2.5 then
		grade = "Good (mostly T2 with some T1: strong and expensive)"
	elseif average <= 3.5 then
		grade = "Mid (around T3: solid and affordable)"
	else
		grade = "Low (T4 and below: an entry-level item that is easy to find)"
	end
	return grade, tiers, average
end

local function describeCrafted(item)
	local mods = { }
	for _, modLine in ipairs(item.explicitModLines) do
		mods[#mods + 1] = (modLine.prefix and "Prefix: " or modLine.suffix and "Suffix: " or "") .. modLine.line
	end
	local grade, tiers, average = gradeOf(item)
	local implicits = { }
	for _, modLine in ipairs(item.implicitModLines) do
		implicits[#implicits + 1] = modLine.line
	end
	return {
		name = item.name,
		base = item.baseName,
		type = item.type,
		rarity = item.rarity,
		levelRequirement = item.requirements and item.requirements.level or nil,
		implicits = api.array(implicits),
		modifiers = api.array(mods),
		grade = grade,
		averageTier = average and math.floor(average * 10 + 0.5) / 10 or nil,
		tiers = api.array(tiers),
		text = item:BuildRaw(),
	}
end

-- Build the item from scratch out of a checked specification. Nothing but the base, the name,
-- the level, the quality and the chosen modifier ids goes in.
local function buildCrafted(spec)
	local rarity = tostring(spec.rarity or "RARE"):upper()
	if rarity ~= "RARE" and rarity ~= "MAGIC" then
		api.fail("Only magic and rare items are built from modifiers. Unique items come from the unique item list.", "bad_rarity")
	end
	local blank, baseName = blankItem(spec.base, rarity)
	local itemLevel = math.max(1, math.min(math.floor(tonumber(spec.itemLevel) or DEFAULT_ITEM_LEVEL), 100))
	local problems = problemsOf(blank, spec, itemLevel)
	if #problems > 0 then
		api.fail("This item is not possible: " .. table.concat(problems, " "), "impossible_item")
	end
	local name = tostring(spec.name or ""):gsub("[\r\n]", " "):sub(1, 60)
	local lines = { "Rarity: " .. rarity, (name:match("%S") and rarity == "RARE") and name or "New Item", baseName, "Item Level: " .. itemLevel }
	if tonumber(spec.quality) and blank.base.quality then
		lines[#lines + 1] = "Quality: " .. math.max(0, math.min(math.floor(tonumber(spec.quality)), 20))
	end
	lines[#lines + 1] = "Crafted: true"
	local chosen = 0
	local function addList(list, label)
		for _, entry in ipairs(list or { }) do
			local modId, roll = readEntry(entry)
			if modId and modId ~= "None" then
				chosen = chosen + 1
				lines[#lines + 1] = label .. ": {range:" .. string.format("%.3g", math.max(0, math.min(roll or 0.5, 1))) .. "}" .. modId
			end
		end
	end
	addList(spec.prefixes, "Prefix")
	addList(spec.suffixes, "Suffix")
	local item = new("Item"):Item(table.concat(lines, "\n"))
	if not item.base or not item.crafted then
		api.fail("The item could not be built.", "bad_item")
	end
	-- Let the engine write the modifier lines from the chosen ids.
	item:Craft()
	-- What the base type itself gives. The desktop app adds these lines when it creates an item
	-- (ItemsTab, "Craft item"); text without them counts as an item that has none.
	if item.base.implicit and #item.implicitModLines == 0 then
		local index = 1
		for line in item.base.implicit:gmatch("[^\n]+") do
			local modList, extra = modLib.parseMod(line)
			table.insert(item.implicitModLines, { line = line, extra = extra, modList = modList or { }, modTags = item.base.implicitModTypes and item.base.implicitModTypes[index] or { } })
			index = index + 1
		end
		item:BuildAndParseRaw()
	end
	item:BuildModList()
	local kept = 0
	for _, list in ipairs({ item.prefixes, item.suffixes }) do
		for _, affix in ipairs(list) do
			if affix.modId and affix.modId ~= "None" then
				kept = kept + 1
			end
		end
	end
	if kept ~= chosen then
		api.fail("The engine did not accept all chosen modifiers for this item.", "impossible_item")
	end
	return item
end

api.register("items.craft", function(params)
	api.requireBuild()
	return describeCrafted(buildCrafted(params))
end)

-- Read "Prefix: {range:0.5}ModId" lines back out of an item text.
local function specFromText(text, item)
	local spec = { base = item.baseName, rarity = item.rarity, name = item.title, itemLevel = item.itemLevel, quality = item.quality, prefixes = { }, suffixes = { } }
	for line in (tostring(text) .. "\n"):gmatch("([^\r\n]*)\r?\n") do
		local kind, rest = line:match("^%s*(Prefix):%s*(.*)$")
		if not kind then
			kind, rest = line:match("^%s*(Suffix):%s*(.*)$")
		end
		if kind then
			local roll = tonumber(rest:match("{range:([%d%.]+)}"))
			local modId = rest:gsub("{[^}]*}", ""):gsub("%s+", "")
			if modId ~= "" and modId ~= "None" then
				local list = kind == "Prefix" and spec.prefixes or spec.suffixes
				list[#list + 1] = { id = modId, roll = roll }
			end
		end
	end
	return spec
end

-- Is this item text something that can exist? Used for every item the assistant wants to
-- equip or preview; people pasting their own items are not restricted by this.
-- Returns the item and the text to use: for magic and rare items that is a clean rebuild from
-- the chosen modifier ids, whatever else the given text contained.
function api.possibleItem(text)
	local ok, item = pcall(function()
		return new("Item"):Item(tostring(text or ""))
	end)
	if not ok or not item or not item.base then
		api.fail("This text is not an item the engine can read.", "bad_item")
	end
	if item.rarity == "UNIQUE" or item.rarity == "RELIC" then
		local known = main.uniqueDB.list[item.name]
		if not known or known.baseName ~= item.baseName then
			api.fail("\"" .. tostring(item.name) .. "\" is not a unique item in the game data. Use the text from the unique item search unchanged.", "impossible_item")
		end
		-- Take the item as the game data defines it, not as the given text spells it.
		return known, known:BuildRaw()
	end
	if item.rarity == "NORMAL" then
		if #item.explicitModLines > 0 then
			api.fail("A normal item has no modifiers. Build a magic or rare item from a base type and its modifier list instead.", "impossible_item")
		end
		return item, tostring(text)
	end
	if not tostring(text):find("Crafted:%s*true") then
		api.fail("Magic and rare items cannot be written freely. Build the item from a base type and its modifier list, so that it follows the game's rules for modifiers.", "impossible_item")
	end
	local rebuilt = buildCrafted(specFromText(text, item))
	return rebuilt, rebuilt:BuildRaw()
end

api.register("items.checkPossible", function(params)
	api.requireBuild()
	local item, text = api.possibleItem(params.text)
	return { ok = true, name = item.name, rarity = item.rarity, text = text }
end)
