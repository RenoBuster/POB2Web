-- What each line of a unique item is worth in this build, and which lines its numbers leave out.
--
-- Every line is measured by taking it away, or by putting it in, and calculating again. So it says what
-- the line does for this character, not what it does in general. What the original engine does not count
-- comes from unique_effects.lua and is kept apart from its numbers.
local api = require("api.init")
local effects = require("unique_effects")
local pools = require("unique_pools")

local PARTS = { "implicitModLines", "explicitModLines" }

function api.isUnique(item) return item.rarity == "UNIQUE" or item.rarity == "RELIC" end

-- Jewels sit in the tree, flasks and charms are only there now and then: their lines are not measured here.
function api.canMeasureUnique(item, slot)
	return api.isUnique(item) and not slot.nodeId and not item.base.flask and not item.base.charm
end

-- ---------------------------------------------------------------- situations

-- A condition is a situation if the original offers it as a choice in the Config tab: then it depends on
-- the fight and the person, and counts for nothing until it is switched on. Any other condition is a fact
-- about the build ("while holding a Focus").
local options
local function readOptions()
	if options then return options end
	options = { own = { }, enemy = { }, counters = { } }
	local function note(list, names, varData)
		for _, name in ipairs(type(names) == "table" and names or names and { names } or { }) do
			list[name] = list[name] or { var = varData.var, label = api.strip(varData.label):gsub("[:?]%s*$", ""):gsub("%s+", " ") }
		end
	end
	for _, varData in ipairs(LoadModule("Modules/ConfigOptions")) do
		if varData.var and type(varData.label) == "string" then
			-- Some carry the condition only in their name: conditionEnemyShocked, conditionReloadedRecently.
			local onEnemy = varData.var:match("^conditionEnemy(%a+)$")
			if onEnemy then note(options.enemy, onEnemy, varData) else note(options.own, varData.var:match("^condition(%a+)$"), varData) end
			if varData.type == "check" or varData.var:match("^condition") then
				note(options.own, varData.ifCond, varData)
				note(options.enemy, varData.ifEnemyCond, varData)
			else
				note(options.counters, varData.ifMult, varData)
				note(options.counters, varData.ifEnemyMult, varData)
			end
		end
	end
	return options
end

local function optionOf(tag, onEnemy)
	if tag.type ~= "Condition" and tag.type ~= "ActorCondition" or not tag.var then return nil end
	return readOptions()[onEnemy and "enemy" or "own"][tag.var]
end

local function isSituation(tag, onEnemy) return optionOf(tag, onEnemy) ~= nil end

local function counterOf(mods)
	for _, mod in ipairs(mods) do
		for _, tag in ipairs(mod) do
			local option = tag.type == "Multiplier" and readOptions().counters[tag.var or ""]
			if option then return option end
		end
	end
end

-- Lines that the numbers of this item leave out, without measuring anything. Shown with every comparison.
function api.uncounted(item)
	if not api.isUnique(item) then return nil end
	local input = build.configTab.input
	local unread, situations = { }, { }
	for _, part in ipairs(PARTS) do
		for _, modLine in ipairs(item[part] or { }) do
			if item:CheckModLineVariant(modLine) then
				if modLine.extra then
					unread[#unread + 1] = modLine.line
				else
					local waiting = false
					for _, mod in ipairs(modLine.modList or { }) do
						for _, asked in ipairs(effects.situations(mod, isSituation)) do
							waiting = waiting or not asked.tag.neg and not input[optionOf(asked.tag, asked.onEnemy).var]
						end
					end
					if waiting then situations[#situations + 1] = modLine.line end
				end
			end
		end
	end
	if #unread + #situations == 0 then return nil end
	return { unread = api.array(unread), situations = api.array(situations) }
end

-- Looks at every unique once, for the self-check: the parser has surprises in store. `open` are the lines that
-- neither the engine nor unique_effects.lua can say anything about.
api.register("items.checkUniques", function()
	api.requireBuild()
	local count, failed, open = 0, { }, { }
	local output, undead = build.calcsTab.mainOutput, api.undeadMinions and api.undeadMinions() or 0
	for _, item in pairs(main.uniqueDB.list) do
		count = count + 1
		local ok, problem = pcall(function()
			api.uncounted(item)
			local before
			for _, part in ipairs(PARTS) do
				for _, modLine in ipairs(item[part] or { }) do
					if item:CheckModLineVariant(modLine) then
						local line = modLine.line:gsub("\n", " ")
						if modLine.extra then
							local rolled = itemLib.applyRange(modLine.line, modLine.range or 0.5, modLine.valueScalar):gsub("\n", " ")
							if not effects.translate(rolled, before, output, undead) and not effects.remark(line) then open[#open + 1] = item.title .. ": " .. line end
						end
						before = line
					end
				end
			end
		end)
		if not ok then failed[#failed + 1] = item.name .. ": " .. tostring(problem) end
	end
	table.sort(open)
	return { count = count, failed = api.array(failed), open = api.array(open) }
end)

-- ---------------------------------------------------------------- measuring

-- A copy of the item with some of its lines changed. `change[index]` is false for a line taken away, or the
-- modifiers it has instead.
local function variant(item, raw, change)
	local copy = new("Item"):Item(raw)
	copy.id = item.id
	copy:BuildModList()
	local index = 0
	for _, part in ipairs(PARTS) do
		for _, modLine in ipairs(copy[part] or { }) do
			if copy:CheckModLineVariant(modLine) then
				index = index + 1
				local wanted = change[index]
				if wanted == false then
					modLine.disabled = true
				elseif wanted then
					-- Without a range the engine takes the modifiers as they are.
					modLine.modList, modLine.extra, modLine.range = wanted, nil, nil
				end
			end
		end
	end
	copy:BuildModList()
	return copy
end

local function top(changes, count)
	local out = { }
	for index, change in ipairs(changes) do
		if index > count then break end
		out[index] = change
	end
	return api.array(out)
end

-- Effects that are there for a part of the time change what one survives on average, not the hardest single
-- hit: in the other part it is as hard as before.
local function withoutMaximum(changes, original)
	local out, known = { }, { }
	for _, change in ipairs(original or { }) do if change.stat:match("MaximumHitTaken$") then known[change.stat] = change end end
	for _, change in ipairs(changes) do
		if not change.stat:match("MaximumHitTaken$") then out[#out + 1] = change end
	end
	for _, change in pairs(known) do out[#out + 1] = change end
	return out
end

-- Damage and survivability first, the rest in the order of the character sheet. For minions the army that
-- fits the Spirit counts most: more Spirit is more minions, and less is fewer.
local FIRST = { ArmyBestDPS = 0, ArmyDPS = 1, ComboDPS = 1, CombinedDPS = 1, TotalDPS = 2, TotalEHP = 3, ["Minion.CombinedDPS"] = 4, Life = 5, EnergyShield = 6, Mana = 7, Spirit = 8 }
local function sorted(changes)
	local place = { }
	for index, change in ipairs(changes) do place[change] = (FIRST[change.stat] or 20) + index / 1000 end
	table.sort(changes, function(a, b) return place[a] < place[b] end)
	return changes
end

-- The number a build goes by.
local function damageOf(output)
	for _, stat in ipairs({ "ArmyBestDPS", "ArmyDPS", "ComboDPS", "CombinedDPS", "TotalDPS" }) do
		if (tonumber(output[stat]) or 0) > 0 then return output[stat] end
	end
	return 0
end

-- Something handed out by chance: every entry measured alone, then drawn many times.
local function measurePool(made, outputWith, full, compare, deadline)
	local pool = pools[made.pool]
	if made.each then pool = { size = pool.size, each = made.each, counts = pool.counts, list = pool.list } end
	local gains, found, complete = { }, { }, true
	local damage, survival = damageOf(full), full.TotalEHP or 0
	for index, entry in ipairs(pool.list) do
		if os.clock() > deadline then complete = false break end
		local mods = { }
		for position = 2, #entry do
			local parsed, extra = modLib.parseMod(entry[position])
			if parsed and not extra then for _, mod in ipairs(parsed) do mods[#mods + 1] = effects.global(copyTable(mod)) end end
		end
		local output = outputWith(mods)
		gains[index] = { damage = damage > 0 and damageOf(output) / damage or 1, survival = survival > 0 and (output.TotalEHP or 0) / survival or 1 }
		local worth = (gains[index].damage - 1) + (gains[index].survival - 1) / 2
		if worth > 0.005 then found[#found + 1] = { worth = worth, name = entry[1], text = table.concat(entry, ", ", 2), changes = top(compare(full, output), 2) } end
	end
	table.sort(found, function(a, b) return a.worth > b.worth end)
	local rows = { }
	for index, count in ipairs(pool.counts) do rows[index] = pools.play(pool, gains, count) end
	for index = #found, 6, -1 do found[index] = nil end
	return { unit = made.unit, each = pool.each, size = pool.size, known = #pool.list, rows = api.array(rows), best = api.array(found), complete = complete }
end

function api.uniqueEffects(item, slotName, seconds)
	local raw = item:BuildRaw()
	local calc, base = api.calculator()
	local deadline = os.clock() + (seconds or 30)
	local function outputOf(change) return calc({ repSlotName = slotName, repItem = variant(item, raw, change) }) end
	local compare = function(before, after) return sorted(api.compareOutputs(before, after)) end
	local full = outputOf({ })
	local undead = api.undeadMinions and api.undeadMinions() or 0

	local lines, before, complete, alternating = { }, nil, true, false
	local likely, all, averaged, better = { }, { }, false, false
	local seen = variant(item, raw, { })
	for _, part in ipairs(PARTS) do
		for _, modLine in ipairs(seen[part] or { }) do
			if seen:CheckModLineVariant(modLine) then
				local index = #lines + 1
				local entry = { line = modLine.line:gsub("\n", " "), part = part == "implicitModLines" and "implicit" or nil }
				lines[index] = entry
				local mods = modLine.modList or { }
				if os.clock() > deadline then
					entry.state, complete = "not measured", false
				elseif modLine.extra then
					-- "(20-40)% increased ..." with the number that was rolled, or the middle.
					local rolled = itemLib.applyRange(modLine.line, modLine.range or main.defaultItemAffixQuality or 0.5, modLine.valueScalar):gsub("\n", " ")
					local made = effects.translate(rolled, before, full, undead)
					if made and made.nothing then
						entry.state, entry.why = "nothing", made.nothing
					elseif made and made.text then
						entry.state, entry.why, entry.note = "explained", made.text, made.note
					elseif made and made.pool then
						entry.state, entry.note = "chance", made.note
						entry.pool = measurePool(made, function(mods) return outputOf({ [index] = mods }) end, full, compare, deadline)
						complete = complete and entry.pool.complete
					elseif made then
						local share = made.share or 1
						local put = effects.scaled(made.mods, share)
						local gain = compare(full, outputOf({ [index] = put }))
						if made.average or share < 1 then gain, averaged = sorted(withoutMaximum(gain)), true end
						entry.changes = top(gain, 4)
						entry.state = made.situation and "situation" or "added"
						entry.why, entry.note = made.situation and "Counts " .. made.situation .. "." or made.why, made.note
						entry.share = share < 1 and share or nil
						if not made.situation then likely[index] = put end
						all[index] = put
					else
						local text, partOf = effects.remark(entry.line)
						entry.state, entry.why = partOf and "explained" or "unread", text
					end
				elseif #mods == 0 then
					entry.state = "elsewhere"
				else
					-- Modifier by modifier: what always counts stays, what follows from the build gets its share,
					-- and the rest depends on the situation.
					local without = outputOf({ [index] = false })
					local changes = compare(without, full)
					local now, best, why, labels, shares = { }, { }, { }, { }, { }
					local turns = effects.takesTurns(entry.line, alternating)
					if turns then why[1] = "half of the time, because it alternates" end
					for _, mod in ipairs(mods) do
						local share, open = turns and 0.5 or 1, false
						for _, asked in ipairs(effects.situations(mod, isSituation)) do
							local option = optionOf(asked.tag, asked.onEnemy)
							local set = build.configTab.input[option.var]
							local part_, text = effects.share(asked.tag, asked.onEnemy, full)
							if set then
								-- Switched on by hand: the original counts it, and the person knows better.
							elseif part_ then
								share = share * part_
								if part_ > 0 and text then why[text], why[#why + 1] = true, not why[text] and text or nil end
							elseif not asked.tag.neg then
								open = true
								if not labels[option.label] then labels[option.label], labels[#labels + 1] = true, option.label end
							end
						end
						local free = effects.released(mod, isSituation)
						-- What takes turns is a buff of the character, not a property of the piece.
						if turns then
							local ofThePiece = table.maxn(free) == 0 and (free.name == "Armour" or free.name == "Evasion")
							free = effects.global(free == mod and copyTable(mod) or free)
							if ofThePiece then entry.note = "The original counts it all of the time, but only for this piece." end
						end
						if share < 1 then shares[#shares + 1] = share end
						local parts, left = effects.scaled({ free }, share)
						if left then entry.note = ("It holds %d%% of the time, but is all or nothing, so it is left out here."):format(share * 100) end
						for _, scaled in ipairs(parts) do
							if not open then now[#now + 1] = scaled end
							best[#best + 1] = scaled
						end
					end
					if #shares > 0 and #changes + #now > 0 then
						local gain = sorted(withoutMaximum(compare(without, outputOf({ [index] = now })), changes))
						averaged = true
						if #gain > 0 or #changes > 0 then
							entry.state, entry.why, entry.changes = "added", table.concat(why, "; "), top(gain, 4)
							entry.share = #shares == 1 and #mods == 1 and shares[1] or nil
							if #changes > 0 and not entry.note then entry.note = "The original counts it all of the time." end
							likely[index], all[index] = now, now
						end
					end
					if #labels > 0 then
						local gain = compare(without, outputOf({ [index] = best }))
						if #gain > 0 then
							all[index], better = best, true
							if not entry.state and #changes == 0 then
								entry.state, entry.changes = "situation", top(gain, 4)
							else
								entry.more = top(gain, 4)
							end
							entry.config = { }
							for number = 1, #labels do entry.config[number] = labels[number] end
							api.array(entry.config)
						end
					end
					if not entry.state and #changes > 0 then entry.state, entry.changes = "counted", top(changes, 4) end
					if not entry.state then
						local counter = counterOf(mods)
						entry.state = counter and "counter" or "nothing"
						if entry.line:match("^Grants Skill") then entry.state, entry.why = "explained", "A skill of its own. It is in the Skills tab once you wear the item." end
						entry.config = counter and api.array({ counter.label }) or nil
					end
				end
				before = entry.line
				alternating = entry.line:match("^Alternating every") and true or alternating and effects.takesTurns(entry.line, true)
			end
		end
	end

	local slot = build.itemsTab.slots[slotName]
	local worn = slot and build.itemsTab.items[slot.selItemId]
	local result = {
		name = item.name, slot = slotName, replaces = worn and worn.name or nil, lines = api.array(lines), complete = complete,
		original = compare(base, full), breaks = api.breaks(base, full, item, slotName),
		otherHand = api.otherHand(item, slotName),
	}
	-- Worn already: what would go with it, against an empty slot.
	if worn and worn.name == item.name then
		local without = calc({ repSlotName = slotName })
		result.without, result.holds = compare(full, without), api.breaks(full, without)
	end
	if next(likely) then
		result.expected = compare(base, outputOf(likely))
		if averaged then result.expected = api.array(sorted(withoutMaximum(result.expected, result.original))) end
	end
	if next(all) then
		local more = better
		for index in pairs(all) do more = more or not likely[index] end
		if more then
			result.everything = compare(base, outputOf(all))
			if averaged then result.everything = api.array(sorted(withoutMaximum(result.everything, result.original))) end
		end
	end
	return result
end
