-- Skills: socket groups, gems, main skill, gem search.
local api = require("api.init")

local gemTooltip = LoadModule("Classes/GemTooltip")

local function skillsTab()
	api.requireBuild()
	return build.skillsTab
end

local function getGroup(index)
	local group = skillsTab().socketGroupList[tonumber(index) or 0]
	if not group then
		api.fail("This skill group does not exist.", "bad_group")
	end
	return group
end

local function gemKind(gemData, grantedEffect)
	local effect = grantedEffect or (gemData and gemData.grantedEffect)
	if not effect then
		return "unknown"
	end
	return effect.support and "support" or "active"
end

local function describeGem(index, gem)
	local effect = gem.grantedEffect or (gem.gemData and gem.gemData.grantedEffect)
	return {
		index = index,
		name = gem.gemData and gem.gemData.name or (effect and effect.name) or gem.nameSpec,
		gemId = gem.gemId,
		skillId = gem.skillId,
		kind = gemKind(gem.gemData, gem.grantedEffect),
		level = gem.level,
		quality = gem.quality,
		enabled = gem.enabled,
		count = gem.count or 1,
		-- Persistent minions: each one costs Spirit, the engine keeps how many there are on the gem.
		countable = (effect and not effect.support and effect.skillTypes and effect.skillTypes[SkillType.MultipleReservation]) and true or nil,
		-- Spectre and Companion gems: which monster they summon, and that one has to be chosen.
		summons = api.summonKind(gem),
		cannotBeCut = api.cannotBeCut(gem.gemData) or nil,
		everyWeaponSet = api.reservesSpirit(gem.gemData) == "all" or nil,
		note = gem.note ~= "" and gem.note or nil,
		monster = api.summonKind(gem) and gem.skillMinion and build.data.minions[gem.skillMinion] and { id = gem.skillMinion, name = build.data.minions[gem.skillMinion].name } or nil,
		corrupted = gem.corrupted or nil,
		color = gem.color,
		tags = gem.gemData and gem.gemData.tagString or nil,
		lineage = effect and effect.isLineage or nil,
		error = gem.errMsg and api.strip(gem.errMsg) or nil,
		reqLevel = gem.reqLevel,
		reqStr = gem.reqStr, reqDex = gem.reqDex, reqInt = gem.reqInt,
		maxLevel = gem.gemData and gem.gemData.naturalMaxLevel or nil,
		-- A support that is socketed but does not apply to any active skill in the group.
		notSupporting = (effect and effect.support and gem.enabled and gem.supportEffect and gem.supportEffect.isSupporting and next(gem.supportEffect.isSupporting) == nil) or nil,
	}
end

local function describeGroup(index, group)
	local tab = build.skillsTab
	local gems = { }
	for gemIndex, gem in ipairs(group.gemList) do
		gems[gemIndex] = describeGem(gemIndex, gem)
	end
	local activeSkills = { }
	for skillIndex, activeSkill in ipairs(group.displaySkillList or { }) do
		local effect = activeSkill.activeEffect.grantedEffect
		activeSkills[skillIndex] = { index = skillIndex, name = effect.name, id = effect.id }
	end
	return {
		index = index,
		label = group.label ~= "" and group.label or nil,
		displayLabel = api.strip(group.displayLabel or group.label or ""),
		enabled = group.enabled,
		includeInFullDPS = group.includeInFullDPS or false,
		source = group.source,
		slot = group.slot,
		fromItem = (group.source ~= nil) or nil,
		sets = { group.set1 ~= false, group.set2 ~= false, group.set3 ~= false },
		weaponSetLabel = tab.GetSocketGroupWeaponSetLabel and api.strip(tab:GetSocketGroupWeaponSetLabel(group) or "") or nil,
		mainActiveSkill = group.mainActiveSkill or 1,
		gems = api.array(gems),
		activeSkills = api.array(activeSkills),
	}
end

local function listSkills()
	local tab = skillsTab()
	local groups = { }
	for index, group in ipairs(tab.socketGroupList) do
		groups[index] = describeGroup(index, group)
	end
	return {
		mainSocketGroup = build.mainSocketGroup,
		groups = api.array(groups),
		skillSet = tab.activeSkillSetId,
	}
end
api.listSkills = listSkills

function api.afterSkillChange(group)
	local tab = build.skillsTab
	if group then
		tab:ProcessSocketGroup(group)
	end
	tab:AddUndoState()
	build.modFlag = true
	api.recalc()
	return { summary = api.summary(), skills = listSkills() }
end
local afterSkillChange = api.afterSkillChange

-- Supports without a tier do not come from any uncut gem. Most were taken out of the game or merged into
-- others (Fire Penetration II since patch 1.0, for example) and only still work in old characters.
function api.cannotBeCut(gemData)
	local effect = gemData and gemData.grantedEffect
	return effect and effect.support and not effect.isLineage and (tonumber(gemData.Tier) or 0) == 0 or false
end

-- A few skills (Ravenous Swarm, Convalescence, Blink ...) take their Spirit in every weapon set, also in
-- one without the sceptre that the Spirit comes from. There another Spirit skill is easily too much, and
-- the game just does not switch it on (seen in the game, December 2026). "all", "own" or nothing.
function api.reservesSpirit(gemData)
	local effect = gemData and gemData.grantedEffect
	local types = effect and not effect.support and effect.skillTypes
	if not types or not types[SkillType.HasReservation] then return nil end
	return SkillType.ReserveInAllSets and types[SkillType.ReserveInAllSets] and "all" or "own"
end

-- Resolve a gem by exact id or by name. Names are matched the way the desktop importer does.
local function findGem(params)
	local gems = build.data.gems
	if params.gemId then
		local gemData = gems[params.gemId]
		if not gemData then
			api.fail("Unknown gem.", "bad_gem")
		end
		return gemData
	end
	local name = tostring(params.name or ""):lower()
	if name == "" then
		api.fail("A gem name is required.", "bad_gem")
	end
	local exact, startsWith, contains
	for _, gemData in pairs(gems) do
		local gemName = gemData.name:lower()
		if gemName == name then
			-- Several can share a name; the one that can be had is meant.
			if not exact or api.cannotBeCut(exact) then exact = gemData end
		elseif not startsWith and gemName:sub(1, #name) == name then
			startsWith = gemData
		elseif not contains and gemName:find(name, 1, true) then
			contains = gemData
		end
	end
	local found = exact or startsWith or contains
	if not found then
		api.fail("No gem is called \"" .. tostring(params.name) .. "\".", "bad_gem")
	end
	return found
end

local function newGemInstance(gemData, params)
	local tab = build.skillsTab
	local level = tonumber(params.level)
	return {
		gemId = gemData.id,
		skillId = gemData.grantedEffectId,
		nameSpec = gemData.name,
		level = level and math.max(1, math.floor(level)) or tab:ProcessGemLevel(gemData),
		quality = math.max(0, math.min(tonumber(params.quality) or tab.defaultGemQuality or 0, 23)),
		enabled = params.enabled ~= false,
		enableGlobal1 = true,
		enableGlobal2 = true,
		count = math.max(1, math.floor(tonumber(params.count) or 1)),
		corrupted = false,
		corruptLevel = 0,
		statSet = { },
		statSetCalcs = { },
		skillMinionSkillStatSetIndexLookup = { },
		skillMinionSkillStatSetIndexLookupCalcs = { },
	}
end

api.register("skills.list", listSkills)

api.register("skills.addGroup", function(params)
	local tab = skillsTab()
	local group = { label = tostring(params.label or ""), enabled = params.enabled ~= false, gemList = { } }
	for _, gemParams in ipairs(params.gems or { }) do
		group.gemList[#group.gemList + 1] = newGemInstance(findGem(gemParams), gemParams)
	end
	if #group.gemList == 0 then
		api.fail("A skill group needs at least one gem.", "empty_group")
	end
	table.insert(tab.socketGroupList, group)
	local index = #tab.socketGroupList
	-- The first skill a person adds replaces the default attack, which weapons bring as a group of their own.
	local first = true
	for position, other in ipairs(tab.socketGroupList) do
		if position ~= index and not other.source then first = false end
	end
	if params.makeMain or first then
		build.mainSocketGroup = index
	end
	local result = afterSkillChange(group)
	result.group = index
	return result
end)

api.register("skills.updateGroup", function(params)
	local group = getGroup(params.group)
	if params.label ~= nil then group.label = tostring(params.label) end
	if params.enabled ~= nil then group.enabled = params.enabled and true or false end
	if params.includeInFullDPS ~= nil then group.includeInFullDPS = params.includeInFullDPS and true or false end
	if type(params.sets) == "table" then
		for set = 1, 3 do
			if params.sets[set] ~= nil then
				group["set" .. set] = params.sets[set] and true or false
			end
		end
	end
	if params.mainActiveSkill then
		group.mainActiveSkill = math.max(1, math.floor(tonumber(params.mainActiveSkill) or 1))
		group.mainActiveSkillCalcs = group.mainActiveSkill
	end
	return afterSkillChange(group)
end)

api.register("skills.removeGroup", function(params)
	local tab = skillsTab()
	local index = tonumber(params.group)
	local group = getGroup(index)
	if group.source then
		api.fail("This skill is granted by an item or passive and cannot be removed here.", "granted_group")
	end
	table.remove(tab.socketGroupList, index)
	if tab.displayGroup == group then
		tab:SetDisplayGroup()
	end
	if build.mainSocketGroup > index or build.mainSocketGroup > #tab.socketGroupList then
		build.mainSocketGroup = math.max(1, build.mainSocketGroup - 1)
	end
	return afterSkillChange()
end)

api.register("skills.addGem", function(params)
	local group = getGroup(params.group)
	local gem = newGemInstance(findGem(params), params)
	local position = tonumber(params.position)
	if position and position >= 1 and position <= #group.gemList then
		table.insert(group.gemList, position, gem)
	else
		table.insert(group.gemList, gem)
	end
	return afterSkillChange(group)
end)

api.register("skills.updateGem", function(params)
	local group = getGroup(params.group)
	local gem = group.gemList[tonumber(params.gem) or 0]
	if not gem then
		api.fail("This gem does not exist.", "bad_gem")
	end
	if params.gemId or params.name then
		local gemData = findGem(params)
		gem.gemId, gem.skillId, gem.nameSpec = gemData.id, gemData.grantedEffectId, gemData.name
		gem.gemData, gem.grantedEffect = nil, nil
		if not params.level then
			gem.level = build.skillsTab:ProcessGemLevel(gemData)
		end
	end
	if params.level ~= nil then gem.level = math.max(1, math.floor(tonumber(params.level) or 1)) end
	if params.quality ~= nil then gem.quality = math.max(0, math.min(math.floor(tonumber(params.quality) or 0), 23)) end
	if params.enabled ~= nil then gem.enabled = params.enabled and true or false end
	if params.count ~= nil then gem.count = math.max(1, math.floor(tonumber(params.count) or 1)) end
	-- Shown in the game at this gem, see guide.lua. The desktop app keeps it in the same place.
	if params.note ~= nil then gem.note = api.noteText(params.note) end
	return afterSkillChange(group)
end)

api.register("skills.removeGem", function(params)
	local group = getGroup(params.group)
	local index = tonumber(params.gem) or 0
	if not group.gemList[index] then
		api.fail("This gem does not exist.", "bad_gem")
	end
	table.remove(group.gemList, index)
	return afterSkillChange(group)
end)

api.register("skills.setMain", function(params)
	local tab = skillsTab()
	local index = tonumber(params.group)
	local group = getGroup(index)
	build.mainSocketGroup = index
	if params.activeSkill then
		group.mainActiveSkill = math.max(1, math.floor(tonumber(params.activeSkill) or 1))
		group.mainActiveSkillCalcs = group.mainActiveSkill
	end
	build.calcsTab.input.skill_number = index
	return afterSkillChange()
end)

local tagAliases = { active = "grants_active_skill", int = "intelligence", str = "strength", dex = "dexterity", aoe = "area" }

-- Search gems by name and tags. With `group`, supports that apply to that group's
-- active skills are marked and listed first.
api.register("skills.searchGems", function(params)
	local tab = skillsTab()
	local query = tostring(params.query or ""):lower()
	local kind = params.kind or "any"
	local limit = math.min(tonumber(params.limit) or 40, 200)
	local wantTags = { }
	for _, tag in ipairs(params.tags or { }) do
		local key = tostring(tag):lower():gsub("%s+", "")
		wantTags[#wantTags + 1] = tagAliases[key] or key
	end
	local group = params.group and tab.socketGroupList[tonumber(params.group) or 0] or nil
	local activeSkills = group and group.displaySkillList or nil
	local matches = { }
	for gemId, gemData in pairs(build.data.gems) do
		local effect = gemData.grantedEffect
		local isSupport = effect.support and true or false
		local keep = not effect.hideFromSideBar and not effect.legacy
			and (kind == "any" or (kind == "support") == isSupport)
		if keep and query ~= "" then
			keep = gemData.name:lower():find(query, 1, true) ~= nil
				or (gemData.tagString or ""):lower():find(query, 1, true) ~= nil
		end
		if keep then
			for _, tag in ipairs(wantTags) do
				if gemData.tags[tag] ~= true then
					keep = false
					break
				end
			end
		end
		if keep then
			local applies
			if isSupport and activeSkills and activeSkills[1] then
				applies = false
				for _, activeSkill in ipairs(activeSkills) do
					if calcLib.canGrantedEffectSupportActiveSkill(effect, activeSkill) then
						applies = true
						break
					end
				end
			end
			local nameLower = gemData.name:lower()
			matches[#matches + 1] = {
				gemId = gemId,
				name = gemData.name,
				kind = isSupport and "support" or "active",
				tags = gemData.tagString,
				gemType = gemData.gemType,
				tier = gemData.Tier,
				cannotBeCut = api.cannotBeCut(gemData) or nil,
				lineage = effect.isLineage or nil,
				applies = applies,
				reqStr = gemData.reqStr, reqDex = gemData.reqDex, reqInt = gemData.reqInt,
				rank = (query ~= "" and nameLower == query and 0) or (query ~= "" and nameLower:sub(1, #query) == query and 1) or 2,
			}
		end
	end
	table.sort(matches, function(a, b)
		if (a.applies == false) ~= (b.applies == false) then return b.applies == false end
		if a.rank ~= b.rank then return a.rank < b.rank end
		return a.name < b.name
	end)
	local total = #matches
	for i = #matches, limit + 1, -1 do
		matches[i] = nil
	end
	for _, match in ipairs(matches) do
		match.rank = nil
	end
	return { total = total, gems = api.array(matches) }
end)

api.register("skills.gemTooltip", function(params)
	local tab = skillsTab()
	local gemInstance
	if params.group and params.gem then
		gemInstance = getGroup(params.group).gemList[tonumber(params.gem) or 0]
	end
	if not gemInstance then
		local gemData = findGem(params)
		gemInstance = newGemInstance(gemData, params)
		gemInstance.gemData = gemData
	end
	if not gemInstance.gemData then
		api.fail("There is no description for this gem.", "bad_gem")
	end
	local tooltip = api.newTooltip()
	gemTooltip.AddGemTooltip(tooltip, build, gemInstance, { })
	return { name = gemInstance.gemData.name, kind = gemKind(gemInstance.gemData), lines = api.tooltipLines(tooltip) }
end)

-- What would change if this gem were added to (or replaced a gem in) the group.
-- Nothing is kept: the gem list is restored before returning.
api.register("skills.previewGem", function(params)
	local tab = skillsTab()
	local group = getGroup(params.group)
	local gemData = findGem(params)
	local calcFunc, baseOutput = api.calculator()
	local slot = tonumber(params.gem) or (#group.gemList + 1)
	local previous = group.gemList[slot]
	local trial = newGemInstance(gemData, params)
	trial.gemData = gemData
	group.gemList[slot] = trial
	local ok, output = pcall(function()
		tab:ProcessSocketGroup(group)
		return calcFunc()
	end)
	group.gemList[slot] = previous
	tab:ProcessSocketGroup(group)
	if not ok then
		error(output, 0)
	end
	return { name = gemData.name, changes = api.compareOutputs(baseOutput, output) }
end)

-- The numbers of every skill group side by side: each one is made the main skill in turn,
-- calculated, and the original main skill is put back.
api.register("skills.compare", function()
	local tab = skillsTab()
	local original = build.mainSocketGroup
	local rows = { }
	local ok, err = pcall(function()
		for index, group in ipairs(tab.socketGroupList) do
			if group.enabled and group.displaySkillList and group.displaySkillList[1] then
				build.mainSocketGroup = index
				api.recalc()
				local output = build.calcsTab.mainOutput
				local skill = build.calcsTab.mainEnv.player.mainSkill
				local function num(key)
					local value = output[key]
					return type(value) == "number" and value == value and math.abs(value) ~= math.huge and value or nil
				end
				rows[#rows + 1] = {
					group = index,
					skill = skill and skill.activeEffect.grantedEffect.name or api.strip(group.displayLabel or ""),
					supports = #group.gemList - 1,
					totalDPS = num("TotalDPS"),
					combinedDPS = num("CombinedDPS"),
					-- For skills that summon: what one minion does with its selected ability.
					minion = skill and skill.minion and skill.minion.minionData and skill.minion.minionData.name or nil,
					minionDPS = output.Minion and type(output.Minion.TotalDPS) == "number" and output.Minion.TotalDPS or nil,
					averageHit = num("AverageDamage") or num("AverageHit"),
					rate = num("Speed"),
					critChance = num("CritChance"),
					cooldown = num("Cooldown"),
					manaCost = num("ManaCost"),
					manaCostPerSecond = num("ManaPerSecondCost"),
					disabled = skill and skill.activeEffect.statSet.skillFlags.disable and (skill.disableReason or true) or nil,
				}
			end
		end
	end)
	build.mainSocketGroup = original
	api.recalc()
	if not ok then
		error(err, 0)
	end
	return { mainSocketGroup = original, skills = api.array(rows) }
end)

-- Try every support gem that can support the group's skills and rank them by what they add.
-- Each one is socketed in turn, calculated and taken out again.
api.register("skills.rankSupports", function(params)
	local tab = skillsTab()
	local group = getGroup(params.group)
	local stats = params.stats or { "TotalDPS" }
	if type(stats) == "string" then stats = { stats } end
	local limit = math.min(tonumber(params.limit) or 15, 40)
	local activeSkills = group.displaySkillList or { }
	if not activeSkills[1] then
		api.fail("This skill group has no active skill to support.", "bad_group")
	end
	local calcFunc, baseOutput = api.calculator()
	for _, stat in ipairs(stats) do
		if type(baseOutput[stat]) ~= "number" then
			api.fail("\"" .. tostring(stat) .. "\" is not a stat of this build.", "bad_stat")
		end
	end
	local present = { }
	for _, gem in ipairs(group.gemList) do
		if gem.gemData then present[gem.gemData.name] = true end
	end
	local slot = #group.gemList + 1
	local ranked, evaluated = { }, 0
	local budget = os.clock() + 20
	for gemId, gemData in pairs(build.data.gems) do
		local effect = gemData.grantedEffect
		if effect.support and not effect.legacy and not effect.hideFromSideBar and not present[gemData.name] and not api.cannotBeCut(gemData) and os.clock() < budget then
			local applies = false
			for _, activeSkill in ipairs(activeSkills) do
				if calcLib.canGrantedEffectSupportActiveSkill(effect, activeSkill) then
					applies = true
					break
				end
			end
			if applies then
				local trial = newGemInstance(gemData, { })
				trial.gemData = gemData
				group.gemList[slot] = trial
				local ok, output = pcall(function()
					tab:ProcessSocketGroup(group)
					return calcFunc()
				end)
				group.gemList[slot] = nil
				evaluated = evaluated + 1
				if ok then
					local score, gains = 0, { }
					for _, stat in ipairs(stats) do
						local before, after = tonumber(baseOutput[stat]) or 0, tonumber(output[stat]) or 0
						local percent = before ~= 0 and ((after - before) / math.abs(before) * 100) or 0
						gains[stat] = { before = before, after = after, percent = percent }
						score = score + percent
					end
					if score > 0.01 then
						ranked[#ranked + 1] = {
							name = gemData.name, tags = gemData.tagString, tier = gemData.Tier, lineage = effect.isLineage or nil,
							reqStr = gemData.reqStr, reqDex = gemData.reqDex, reqInt = gemData.reqInt,
							score = score, gains = api.object(gains),
							manaCost = tonumber(output.ManaCost), manaCostBefore = tonumber(baseOutput.ManaCost),
						}
					end
				end
			end
		end
	end
	tab:ProcessSocketGroup(group)
	table.sort(ranked, function(a, b) return a.score > b.score end)
	for i = #ranked, limit + 1, -1 do ranked[i] = nil end
	for _, entry in ipairs(ranked) do
		entry.notCounted = api.array(api.uncountedLines(entry.name))
	end
	return { evaluated = evaluated, ranked = api.array(ranked) }
end)

-- Screen all skill gems: each one is socketed alone as the main skill at the gem level the
-- character's level allows, calculated with the current passives and gear, and removed again.
-- Attacks only produce numbers with a weapon they can be used with.
api.register("skills.rankAll", function(params)
	local tab = skillsTab()
	local limit = math.min(tonumber(params.limit) or 20, 60)
	local maxTier = tonumber(params.maxTier)
	local wantTags = { }
	for _, tag in ipairs(params.tags or { }) do
		local key = tostring(tag):lower():gsub("%s+", "")
		wantTags[#wantTags + 1] = tagAliases[key] or key
	end
	local list = tab.socketGroupList
	local originalMain = build.mainSocketGroup
	local originalLevelMode = tab.defaultGemLevel

	-- Optionally hold a plain (normal rarity) weapon of a given type for the screening, the best
	-- base the character's level allows, so that attack skills of that weapon type can be judged.
	local itemsTab = build.itemsTab
	local trialItem, trialSlot, previousItemId, weaponBaseName
	if params.weaponType then
		local wanted = tostring(params.weaponType):lower()
		local bestBase
		for _, base in pairs(build.data.itemBases) do
			local typeName = (base.type or ""):lower()
			local fullName = base.subType and (typeName .. ": " .. base.subType:lower()) or typeName
			-- "Staff: Warstaff" selects quarterstaves; a bare type takes bases without a sub-type first.
			local matches = fullName == wanted or (typeName == wanted and not base.subType)
			if base.name and not base.hidden and matches and ((base.req and base.req.level) or 1) <= build.characterLevel then
				if not bestBase or ((base.req and base.req.level) or 1) > ((bestBase.req and bestBase.req.level) or 1) then
					bestBase = base
				end
			end
		end
		if not bestBase then
			api.fail("\"" .. tostring(params.weaponType) .. "\" is not a weapon type with a base for this level.", "bad_weapon_type")
		end
		weaponBaseName = bestBase.name
		trialItem = new("Item"):Item("Rarity: NORMAL\n" .. bestBase.name)
		itemsTab:AddItem(trialItem, true)
		trialSlot = itemsTab.slots["Weapon 1"]
		previousItemId = trialSlot.selItemId
		trialSlot:SetSelItemId(trialItem.id)
		-- A weapon can grant skills of its own; let the engine add those groups before we
		-- append ours behind them.
		itemsTab:PopulateSlots()
		api.recalc()
	end
	local index = #list + 1
	tab.defaultGemLevel = "characterLevel"
	local rows, evaluated = { }, 0
	local budget = os.clock() + 45
	local ok, err = pcall(function()
		for _, gemData in pairs(build.data.gems) do
			local effect = gemData.grantedEffect
			local keep = not effect.support and not effect.hideFromSideBar and not effect.legacy
				and (gemData.Tier or 0) > 0 and (not maxTier or gemData.Tier <= maxTier)
			if keep then
				for _, tag in ipairs(wantTags) do
					if gemData.tags[tag] ~= true then
						keep = false
						break
					end
				end
			end
			if keep and os.clock() < budget then
				local gem = newGemInstance(gemData, { level = tab:ProcessGemLevel(gemData) })
				local group = { label = "", enabled = true, gemList = { gem } }
				table.insert(list, index, group)
				tab:ProcessSocketGroup(group)
				build.mainSocketGroup = index
				local fine = pcall(api.recalc)
				evaluated = evaluated + 1
				if fine then
					local output = build.calcsTab.mainOutput
					local skill = build.calcsTab.mainEnv.player.mainSkill
					local sameSkill = skill and skill.activeEffect.grantedEffect.id == gemData.grantedEffectId
					local disabled = skill and skill.activeEffect.statSet.skillFlags.disable
					local function num(value)
						return type(value) == "number" and value == value and math.abs(value) ~= math.huge and value or 0
					end
					local hit = num(output.TotalDPS)
					local combined = num(output.CombinedDPS)
					local minion = output.Minion and num(output.Minion.CombinedDPS) or 0
					local best = math.max(hit, combined, minion)
					if sameSkill and not disabled and best > 0 then
						rows[#rows + 1] = {
							name = gemData.name, tags = gemData.tagString, gemType = gemData.gemType, tier = gemData.Tier,
							gemLevel = gem.level, reqStr = gemData.reqStr, reqDex = gemData.reqDex, reqInt = gemData.reqInt,
							hitDPS = hit, combinedDPS = combined, minionDPS = minion > 0 and minion or nil, best = best,
							averageHit = num(output.AverageDamage) > 0 and num(output.AverageDamage) or num(output.AverageHit),
							rate = num(output.Speed), cooldown = num(output.Cooldown) > 0 and num(output.Cooldown) or nil,
							manaCost = num(output.ManaCost), manaPerSecond = num(output.ManaPerSecondCost),
						}
					end
				end
				table.remove(list, index)
				build.mainSocketGroup = math.min(originalMain, math.max(#list, 1))
			end
		end
	end)
	if list[index] and list[index].gemList and #list[index].gemList == 1 and not list[index].source and list[index].label == "" and index > 0 and not ok then
		table.remove(list, index)
	end
	tab.defaultGemLevel = originalLevelMode
	build.mainSocketGroup = math.min(originalMain, math.max(#list, 1))
	if trialItem then
		trialSlot:SetSelItemId(previousItemId or 0)
		itemsTab:DeleteItem(trialItem, true)
		itemsTab:PopulateSlots()
	end
	api.recalc()
	build.mainSocketGroup = math.min(originalMain, math.max(#list, 1))
	if not ok then
		error(err, 0)
	end
	table.sort(rows, function(a, b) return a.best > b.best end)
	local total = #rows
	for i = #rows, limit + 1, -1 do rows[i] = nil end
	return { evaluated = evaluated, usable = total, weaponBase = weaponBaseName, skills = api.array(rows) }
end)
