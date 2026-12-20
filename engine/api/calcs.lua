-- Calculation details: stat comparisons, the Calcs tab sections and their breakdowns.
local api = require("api.init")

local s_format = string.format

-- Which sidebar stats differ between two outputs. Mirrors buildMode:CompareStatList
-- (same stat list, same conditions) but returns numbers instead of tooltip text.
local function compareStatList(statList, actor, baseOutput, newOutput, into, prefix)
	for _, statData in ipairs(statList) do
		if statData.stat and (not statData.flag or actor.mainSkill.activeEffect.statSet.skillFlags[statData.flag])
			and not statData.childStat and statData.stat ~= "SkillDPS" then
			local after = newOutput[statData.stat] or 0
			local before = baseOutput[statData.stat] or 0
			if type(after) == "number" and type(before) == "number" then
				local diff = after - before
				if statData.stat == "FullDPS" and not newOutput[statData.stat] then
					diff = 0
				end
				if (diff > 0.001 or diff < -0.001)
					and (not statData.condFunc or statData.condFunc(after, newOutput) or statData.condFunc(before, baseOutput)) then
					local scale = (statData.pc or statData.mod) and 100 or 1
					local better = (statData.lowerIsBetter and diff < 0) or (not statData.lowerIsBetter and diff > 0)
					local entry = {
						stat = (prefix or "") .. statData.stat,
						label = (prefix and "Minion " or "") .. api.strip(statData.label or statData.stat),
						before = before * scale,
						after = after * scale,
						diff = diff * scale,
						text = formatNumSep(s_format("%+" .. statData.fmt, diff * scale)),
						better = better,
					}
					if statData.compPercent and after ~= 0 and before ~= 0 then
						entry.percent = after / before * 100 - 100
					end
					into[#into + 1] = entry
				end
			end
		end
	end
end

-- Not part of the engine's own stats: see combos.lua. AddedDPS comes from unique_estimates.lua.
local comboStats = { { stat = "AddedDPS", label = "DPS on top of your main skill", fmt = ".1f" }, { stat = "ComboDPS", label = "Combo DPS", fmt = ".1f", compPercent = true }, { stat = "ArmyDPS", label = "Army DPS", fmt = ".1f", compPercent = true }, { stat = "ArmyBestDPS", label = "Army DPS with minions adjusted to Spirit", fmt = ".1f", compPercent = true }, { stat = "ArmyElementalMaximumHitTaken", label = "Minion Elemental Max Hit", fmt = "d", compPercent = true } }

function api.compareOutputs(baseOutput, newOutput)
	local changes = { }
	local env = build.calcsTab.mainEnv
	if env.player.mainSkill.minion and baseOutput.Minion and newOutput.Minion then
		compareStatList(build.minionDisplayStats, env.minion, baseOutput.Minion, newOutput.Minion, changes, "Minion.")
	end
	compareStatList(build.displayStats, env.player, baseOutput, newOutput, changes)
	compareStatList(comboStats, env.player, baseOutput, newOutput, changes)
	return api.array(changes)
end

-- What a change makes impossible that worked before: Spirit that skills already use, requirements of gems and
-- items. The numbers of the character sheet do not say so, they go on as if all of it still worked. This is
-- where many unique items have their worth: what they allow, not what they add. `item`
-- and `slotName` name an item that is only tried there.
function api.breaks(before, after, item, slotName)
	local out = { }
	local hands = item and api.handsProblemWith(item, slotName)
	if hands then out[1] = { kind = "rule", missing = 1, text = hands .. "." } end
	local function number(output, key) return tonumber(output[key]) or 0 end
	local left, now = number(before, "SpiritUnreserved"), number(after, "SpiritUnreserved")
	if now < 0 and now < left then
		out[#out + 1] = { kind = "spirit", missing = math.ceil(-now), text = s_format("%d Spirit would be missing for the skills and minions you use now.", math.ceil(-now)) }
	end
	for _, attribute in ipairs({ { "Str", "Strength" }, { "Dex", "Dexterity" }, { "Int", "Intelligence" } }) do
		local had = math.max(number(before, "Req" .. attribute[1]) - number(before, attribute[1]), 0)
		local short = math.max(number(after, "Req" .. attribute[1]) - number(after, attribute[1]), 0)
		if short > had then
			out[#out + 1] = { kind = "attribute", missing = short, text = s_format("You would be %d %s short for your gems and items.", short, attribute[2]) }
		end
	end
	return #out > 0 and api.array(out) or nil
end

-- Evaluate a hypothetical change without keeping it. `override` uses the engine's own
-- calculator overrides (addNodes, removeNodes, repSlotName/repItem, ...).
function api.whatIf(override)
	local calcFunc, baseOutput = api.calculator()
	local newOutput = calcFunc(override)
	return api.compareOutputs(baseOutput, newOutput), newOutput, baseOutput
end

-- The stat impact of allocating or removing passives, without touching the build.
api.register("tree.preview", function(params)
	api.requireBuild()
	local spec = build.spec
	local addNodes, removeNodes = { }, { }
	local cost, refund = 0, 0
	local problems = { }
	for _, nodeId in ipairs(params.add or { }) do
		local node = spec.nodes[tonumber(nodeId)]
		if not node then
			problems[#problems + 1] = "Passive " .. tostring(nodeId) .. " does not exist."
		elseif not node.alloc then
			if not node.path then
				problems[#problems + 1] = (node.dn or tostring(nodeId)) .. " cannot be reached from the tree."
			else
				for _, pathNode in ipairs(node.path) do
					if not pathNode.alloc and not addNodes[pathNode] then
						addNodes[pathNode] = true
						cost = cost + 1
					end
				end
			end
		end
	end
	for _, nodeId in ipairs(params.remove or { }) do
		local node = spec.nodes[tonumber(nodeId)]
		if node and node.alloc then
			for _, depNode in ipairs(node.depends) do
				if not removeNodes[depNode] then
					removeNodes[depNode] = true
					refund = refund + 1
				end
			end
		end
	end
	local override = { }
	if next(addNodes) then override.addNodes = addNodes end
	if next(removeNodes) then override.removeNodes = removeNodes end
	local changes = api.whatIf(override)
	return { changes = changes, cost = cost, refund = refund, problems = api.array(problems) }
end)

-- Rank unallocated passives by how much they would improve a stat, per point spent.
-- This is the heart of "what should I take next": every candidate is run through
-- the real calculator.
api.register("tree.rank", function(params)
	api.requireBuild()
	local spec = build.spec
	local stats = params.stats or { "FullDPS" }
	if type(stats) == "string" then stats = { stats } end
	local maxDist = math.min(tonumber(params.maxPoints) or 6, 12)
	local limit = math.min(tonumber(params.limit) or 15, 50)
	local wantTypes = { Notable = true, Keystone = true }
	if params.types then
		wantTypes = { }
		for _, kind in ipairs(params.types) do wantTypes[kind] = true end
	end
	local currentAsc = spec.curAscendClass and (spec.curAscendClass.replace or spec.curAscendClassBaseName)
	local calcFunc, baseOutput = api.calculator()
	for _, stat in ipairs(stats) do
		if type(baseOutput[stat]) ~= "number" then
			api.fail("\"" .. tostring(stat) .. "\" is not a stat of this build. Examples: TotalDPS, FullDPS, CombinedDPS, AverageHit, Speed, CritChance, Life, Mana, EnergyShield, Spirit, Armour, Evasion, TotalEHP, PhysicalMaximumHitTaken, FireResist, ColdResist, LightningResist, ChaosResist.", "bad_stat")
		end
	end
	local candidates = { }
	for id, node in pairs(spec.nodes) do
		if not node.alloc and not node.isQuestReward and node.path and node.pathDist and node.pathDist <= maxDist and wantTypes[node.type]
			and node.group and ((params.ascendancy and node.ascendancyName == currentAsc) or (not params.ascendancy and not node.ascendancyName)) then
			candidates[#candidates + 1] = node
		end
	end
	local ranked = { }
	local budget = os.clock() + (tonumber(params.seconds) or 12)
	local evaluated = 0
	table.sort(candidates, function(a, b) return a.pathDist < b.pathDist end)
	for _, node in ipairs(candidates) do
		if os.clock() > budget then break end
		local addNodes = { }
		for _, pathNode in ipairs(node.path) do
			if not pathNode.alloc then addNodes[pathNode] = true end
		end
		local ok, output = pcall(calcFunc, { addNodes = addNodes })
		evaluated = evaluated + 1
		if ok then
			local score = 0
			local gains = { }
			for _, stat in ipairs(stats) do
				local before = tonumber(baseOutput[stat]) or 0
				local after = tonumber(output[stat]) or 0
				local gain = after - before
				local percent = before ~= 0 and (gain / math.abs(before) * 100) or (gain ~= 0 and 100 or 0)
				gains[stat] = { before = before, after = after, percent = percent }
				score = score + percent
			end
			if score > 0.0001 then
				ranked[#ranked + 1] = {
					id = node.id, name = node.dn, type = node.type, stats = node.sd, points = node.pathDist,
					gains = api.object(gains), score = score, scorePerPoint = score / node.pathDist,
				}
			end
		end
	end
	table.sort(ranked, function(a, b) return a.scorePerPoint > b.scorePerPoint end)
	for i = #ranked, limit + 1, -1 do ranked[i] = nil end
	return { ranked = api.array(ranked), evaluated = evaluated, candidates = #candidates, complete = evaluated == #candidates }
end)

-- The Calcs tab, as data.
local function calcActor()
	local tab = build.calcsTab
	local env = tab.calcsEnv
	return (tab.input.showMinion and env.minion) or env.player, env
end

api.register("calcs.sections", function()
	api.requireBuild()
	local tab = build.calcsTab
	local actor = calcActor()
	local sections = { }
	for sectionIndex, section in ipairs(tab.sectionList) do
		section:UpdateSize()
		if tab:CheckFlag(section) then
			local subSections = { }
			for subIndex, subSec in ipairs(section.subSection) do
				local rows = { }
				for rowIndex, rowData in ipairs(subSec.data) do
					if tab:CheckFlag(rowData) then
						local cells = { }
						for colIndex, colData in ipairs(rowData) do
							if colData.format and tab:CheckFlag(colData) then
								local ok, text = pcall(formatCalcStr, colData.format, actor, colData)
								cells[#cells + 1] = {
									text = ok and text or "",
									ref = { sectionIndex, subIndex, rowIndex, colIndex },
									hasBreakdown = (colData[1] ~= nil) or nil,
								}
							end
						end
						if rowData.label or #cells > 0 then
							rows[#rows + 1] = { label = rowData.label, color = rowData.color, cells = api.array(cells) }
						end
					end
				end
				if #rows > 0 then
					local extra
					if subSec.data.extra then
						local ok, text = pcall(formatCalcStr, subSec.data.extra, actor)
						extra = ok and text or nil
					end
					subSections[#subSections + 1] = { label = subSec.label, extra = extra, rows = rows }
				end
			end
			if #subSections > 0 then
				sections[#sections + 1] = { id = section.id, group = section.group, colour = section.colour, subSections = subSections }
			end
		end
	end
	return {
		sections = api.array(sections),
		showMinion = tab.input.showMinion or false,
		hasMinion = tab.calcsEnv.minion ~= nil,
		skillName = actor.mainSkill and actor.mainSkill.activeEffect and actor.mainSkill.activeEffect.grantedEffect.name or nil,
	}
end)

local function cellText(value)
	if type(value) == "string" then return value end
	if type(value) == "number" then return tostring(value) end
	return nil
end

-- "How is this number made up": the same sections the desktop breakdown popup shows.
api.register("calcs.breakdown", function(params)
	api.requireBuild()
	local tab = build.calcsTab
	local ref = params.ref or { }
	local section = tab.sectionList[tonumber(ref[1]) or 0]
	local subSec = section and section.subSection[tonumber(ref[2]) or 0]
	local rowData = subSec and subSec.data[tonumber(ref[3]) or 0]
	local colData = rowData and rowData[tonumber(ref[4]) or 0]
	if not colData then
		api.fail("There is no breakdown for this value.", "bad_ref")
	end
	local breakdown = tab.controls.breakdown
	breakdown:SetBreakdownData()
	breakdown:SetBreakdownData(colData, true)
	local out = { }
	for _, part in ipairs(breakdown.shown and breakdown.sectionList or { }) do
		if part.type == "TEXT" then
			local lines = { }
			for _, line in ipairs(part.lines) do lines[#lines + 1] = line end
			out[#out + 1] = { type = "text", lines = lines }
		elseif part.type == "TABLE" then
			local columns, rows = { }, { }
			local used = { }
			for _, row in ipairs(part.rowList) do
				for _, col in ipairs(part.colList) do
					if cellText(row[col.key]) then used[col.key] = true end
				end
			end
			for _, col in ipairs(part.colList) do
				if used[col.key] then
					columns[#columns + 1] = { key = col.key, label = col.label, right = col.right or nil }
				end
			end
			for _, row in ipairs(part.rowList) do
				local cells = { }
				for index, col in ipairs(columns) do
					cells[index] = cellText(row[col.key]) or ""
				end
				rows[#rows + 1] = cells
			end
			out[#out + 1] = { type = "table", label = part.label, footer = part.footer, columns = columns, rows = rows }
		end
	end
	breakdown:SetBreakdownData()
	tab:ClearDisplayStat()
	local label = rowData.label
	return { label = label, parts = api.array(out) }
end)

api.register("calcs.setMinion", function(params)
	api.requireBuild()
	build.calcsTab.input.showMinion = params.show and true or false
	build.calcsTab:AddUndoState()
	api.recalc()
	return { ok = true }
end)
