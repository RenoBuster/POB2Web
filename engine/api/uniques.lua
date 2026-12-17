-- What each line of a unique item is worth in this build, and which lines its numbers leave out.
--
-- Every line is measured by taking it away, or by putting it in, and calculating again. So it says what
-- the line does for this character, not what it does in general. What the original engine does not count
-- comes from unique_effects.lua and is kept apart from its numbers.
local api = require("api.init")
local effects = require("unique_effects")
local pools = require("unique_pools")
local estimates = require("unique_estimates")

local PARTS = { "implicitModLines", "explicitModLines" }

function api.isUnique(item) return item.rarity == "UNIQUE" or item.rarity == "RELIC" end

-- Jewels sit in the tree, and what they do depends on the place: their lines are not measured here.
function api.canMeasureUnique(item, slot)
	return api.isUnique(item) and not slot.nodeId and item.type ~= "Jewel"
end

-- "(20-40)% increased ..." with the number that was rolled, or the middle. A line without a range stays as it is
-- written: the engine would round "every 0.2 seconds" away.
local function rolledLine(modLine)
	local line = modLine.line
	if line:find("%(%-?[%d%.]+%-%-?[%d%.]+%)") then line = itemLib.applyRange(line, modLine.range or main.defaultItemAffixQuality or 0.5, modLine.valueScalar) end
	return (line:gsub("\n", " "))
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
	local count, failed, open, guessed = 0, { }, { }, 0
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
							local rolled = rolledLine(modLine)
							-- Jewels are not measured here, so nobody sees a line of them.
							local shown = item.type ~= "Jewel"
							local made = effects.translate(rolled, before, output, undead)
							if not made then
								made = estimates.translate(rolled, output, undead, item)
								if made and made.estimate then guessed = guessed + 1 end
							end
							if shown and not made and not estimates.trigger(rolled, output) and not effects.remark(line) then open[#open + 1] = item.title .. ": " .. line end
						end
						before = line
					end
				end
			end
		end)
		if not ok then failed[#failed + 1] = item.name .. ": " .. tostring(problem) end
	end
	table.sort(open)
	return { count = count, failed = api.array(failed), open = api.array(open), guessed = guessed }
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
local FIRST = { ArmyBestDPS = 0, ArmyDPS = 1, ComboDPS = 1, CombinedDPS = 1, AddedDPS = 2, TotalDPS = 2, TotalEHP = 3, ["Minion.CombinedDPS"] = 4, Life = 5, EnergyShield = 6, Mana = 7, Spirit = 8 }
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

-- The same modifiers with so much more or less of them.
local function times(mods, factor)
	local out = { }
	for index, mod in ipairs(mods) do
		local copy = copyTable(mod)
		local inner = type(copy.value) == "table" and copy.value.mod or copy
		if type(inner.value) == "number" then inner.value = inner.value * factor end
		out[index] = copy
	end
	return out
end

-- Some passives raise what a piece gives ("30% increased bonuses gained from Equipped Quiver"): the numbers on it.
local function raisedBy(item, slotName)
	local env = build.calcsTab.mainEnv
	local modDB = env and env.modDB
	if not modDB then return 0 end
	local names = { "EffectOfBonusesFrom" .. slotName }
	if item.type == "Quiver" or item.type == "Focus" or item.type == "Wand" then names[2] = "EffectOfBonusesFrom" .. item.type end
	return math.max(modDB:Sum("INC", nil, unpack(names)), 0) / 100
end

local function addUp(sums, adds, factor)
	for key, amount in pairs(adds or { }) do sums[key] = (sums[key] or 0) + amount * (factor or 1) end
	return sums
end

-- What one use of a skill deals that the item brings along: the item is put on for a moment and the skill made
-- the main skill. Its level is the highest one that fits the character.
local TRIED = 900001
-- Some stay and hit again and again (a Geyser every 0.15 seconds for 6 seconds). Without a duration of their own
-- they last as long as something is Pinned, 3 seconds.
local function hitsPerUse(effect)
	local interval, lasts
	for _, set in ipairs(effect.statSets or { }) do
		for _, pair in ipairs(set.constantStats or { }) do
			if pair[1]:match("pulse_frequency_ms$") or pair[1]:match("tick_interval_ms$") then interval = interval or pair[2] end
			if pair[1] == "base_skill_effect_duration" then lasts = lasts or pair[2] end
		end
	end
	return interval and interval > 0 and math.max(math.floor((lasts or 3000) / interval), 1) or 1
end
local function plain(text) return (tostring(text):lower():gsub("[^%a]", "")) end
function api.grantedSkill(item, slotName, line)
	local tab = build.itemsTab
	local slot = tab.slots[slotName]
	if not slot or not item.grantedSkills then return nil end
	local wanted
	for _, granted in ipairs(item.grantedSkills) do
		local effect = data.skills[granted.skillId]
		if effect and (plain(line):find(plain(effect.name), 1, true) or #item.grantedSkills == 1) then wanted = effect end
	end
	if not wanted then return nil end
	local level = 1
	for number, facts in ipairs(wanted.levels) do
		if number <= 20 and (facts.levelRequirement or 0) <= build.characterLevel then level = number end
	end
	local raw = item:BuildRaw():gsub("{range:[%d%.]+}(Grants Skill: Level) %(1%-20%) ", "%1 " .. level .. " "):gsub("(Grants Skill: Level) %(1%-20%) ", "%1 " .. level .. " ")
	local copy = new("Item"):Item(raw)
	copy.id = TRIED
	copy:BuildModList()
	local before, found = slot.selItemId, nil
	api.tryOn(function()
		tab.items[TRIED] = copy
		slot:SetSelItemId(TRIED)
	end, function()
		for index, group in ipairs(build.skillsTab.socketGroupList) do
			if group.sourceItem and group.sourceItem.id == TRIED and group.gemList[1] and group.gemList[1].skillId == wanted.id then
				build.mainSocketGroup = index
				api.recalc()
				local output, skill = build.calcsTab.mainOutput, build.calcsTab.mainEnv.player.mainSkill
				found = {
					name = wanted.name, level = skill and skill.activeEffect.level or level, hits = hitsPerUse(wanted),
					damage = tonumber(output.AverageDamage) or 0, cooldown = tonumber(output.Cooldown) or 0,
				}
				break
			end
		end
	end, function()
		slot:SetSelItemId(before or 0)
		tab.items[TRIED] = nil
	end)
	return found
end

local function uniqueEffects(item, slotName, seconds)
	local raw = item:BuildRaw()
	local calc, base = api.calculator()
	local deadline = os.clock() + (seconds or 30)
	local function outputOf(change, adds) return estimates.put(calc({ repSlotName = slotName, repItem = variant(item, raw, change) }), adds or { }) end
	local compare = function(before, after) return sorted(api.compareOutputs(before, after)) end
	local full = outputOf({ })
	local undead = api.undeadMinions and api.undeadMinions() or 0

	local lines, before, complete, alternating = { }, nil, true, false
	local likely, all, averaged, better = { }, { }, false, false
	-- Estimates, and what is put on top of a result instead of being a modifier.
	local guessed, guesses = { }, 0
	local onTop = { likely = { }, all = { }, guessed = { } }
	-- The span of an estimate: the same with half of what is assumed, and with double.
	local function spanOf(entry, index, put, made)
		local first = entry.changes[1]
		if not first then return nil end
		local function at(factor)
			local adds = addUp({ }, made.adds, factor)
			for _, change in ipairs(compare(full, outputOf(put and { [index] = times(put, factor) } or { }, adds))) do
				if change.stat == first.stat then return change end
			end
		end
		return { low = at(0.5), high = at(made.upTo or 2) }
	end
	-- Measures what a line has become, and puts it where it counts.
	local raised = raisedBy(item, slotName)
	local function take(entry, index, made)
		local share = made.share or 1
		local put = made.mods and effects.scaled(made.mods, share) or nil
		-- A line without a number has nothing to raise, so what we worked out for it must not grow either.
		if put and raised > 0 and not entry.line:find("%d") then put = times(put, 1 / (1 + raised)) end
		local gain = compare(full, outputOf(put and { [index] = put } or { }, made.adds))
		if made.average or share < 1 then gain, averaged = sorted(withoutMaximum(gain)), true end
		entry.changes = top(gain, 4)
		entry.state = made.estimate and "estimate" or made.situation and "situation" or "added"
		entry.why, entry.note = made.estimate or made.situation and "Counts " .. made.situation .. "." or made.why, made.note
		entry.share = share < 1 and share or nil
		if made.estimate then
			entry.span, guesses = spanOf(entry, index, put, made), guesses + 1
			guessed[index] = put
			addUp(onTop.guessed, made.adds)
		elseif not made.situation then
			likely[index] = put
			addUp(onTop.likely, made.adds)
		end
		all[index] = put
		addUp(onTop.all, made.adds)
	end
	-- Skills the item uses by itself. Measured once, before the lines: it means putting the item on.
	local function triggered(rolled)
		local perSecond, why = estimates.trigger(rolled, full)
		if not perSecond then return nil end
		local skill = api.grantedSkill(item, slotName, rolled)
		if not skill then return nil end
		if perSecond <= 0 then return { nothing = "Your main skill does not set it off." } end
		if skill.cooldown > 0 then perSecond = math.min(perSecond, 1 / skill.cooldown) end
		if skill.damage <= 0 then return { text = ("%s is used about every %.1f seconds: %s. It deals no damage that can be calculated here."):format(skill.name, 1 / perSecond, why) } end
		local each = skill.hits > 1 and ("%d hits of %s"):format(skill.hits, formatNumSep(("%d"):format(skill.damage))) or formatNumSep(("%d"):format(skill.damage))
		return { adds = { damage = skill.damage * skill.hits * perSecond }, estimate = ("%s. %s at level %d deals %s each time"):format(why, skill.name, skill.level, each), note = skill.hits > 1 and "If the enemy stays in it." or nil }
	end
	local seen = variant(item, raw, { })
	for _, part in ipairs(PARTS) do
		for _, modLine in ipairs(seen[part] or { }) do
			if seen:CheckModLineVariant(modLine) then
				local index = #lines + 1
				local entry = { line = modLine.line:gsub("\n", " "), part = part == "implicitModLines" and "implicit" or nil }
				lines[index] = entry
				local mods = modLine.modList or { }
				local rolled = rolledLine(modLine)
				local released = os.clock() <= deadline and triggered(rolled) or nil
				if os.clock() > deadline then
					entry.state, complete = "not measured", false
				elseif modLine.extra or released then
					local made = released or effects.translate(rolled, before, full, undead) or estimates.translate(rolled, full, undead, seen)
					if made and made.nothing then
						entry.state, entry.why = "nothing", made.nothing
					elseif made and made.text then
						entry.state, entry.why, entry.note = "explained", made.text, made.note
					elseif made and made.pool then
						entry.state, entry.note = "chance", made.note
						entry.pool = measurePool(made, function(mods) return outputOf({ [index] = mods }) end, full, compare, deadline)
						complete = complete and entry.pool.complete
					elseif made then
						take(entry, index, made)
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
					local made = not entry.state and not entry.line:match("^Grants Skill") and estimates.explain(rolled, mods, full, undead, seen) or nil
					if made and made.nothing then
						entry.state, entry.why = "nothing", made.nothing
					elseif made and made.text then
						entry.state, entry.why, entry.note = "explained", made.text, made.note
					elseif made and (made.mods or made.adds) then
						take(entry, index, made)
						local counter = counterOf(mods)
						if counter and entry.state == "situation" then entry.config = api.array({ counter.label }) end
					elseif made and made.words then
						entry.state, entry.why = "unread", made.words
					elseif made and made.waits then
						entry.state, entry.why = "waiting", made.waits
					end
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
	if next(likely) or next(onTop.likely) then
		result.expected = compare(base, outputOf(likely, onTop.likely))
		if averaged then result.expected = api.array(sorted(withoutMaximum(result.expected, result.original))) end
	end
	if guesses > 0 then
		local both, adds = { }, addUp(addUp({ }, onTop.likely), onTop.guessed)
		for index, put in pairs(likely) do both[index] = put end
		for index, put in pairs(guessed) do both[index] = put end
		result.estimated = compare(base, outputOf(both, adds))
		if averaged then result.estimated = api.array(sorted(withoutMaximum(result.estimated, result.original))) end
	end
	if next(all) or next(onTop.all) then
		-- Only if a situation adds something to what is shown already.
		local more = better
		for index in pairs(all) do more = more or not likely[index] and not guessed[index] end
		for key, amount in pairs(onTop.all) do more = more or math.abs(amount - (onTop.likely[key] or 0) - (onTop.guessed[key] or 0)) > 1e-6 end
		if more then
			result.everything = compare(base, outputOf(all, onTop.all))
			if averaged then result.everything = api.array(sorted(withoutMaximum(result.everything, result.original))) end
		end
	end
	return result
end

-- A flask or a charm is measured while it is in effect, the worn one as well. `during` says for how many seconds.
function api.uniqueEffects(item, slotName, seconds)
	if not item.base.flask and not item.base.charm then return uniqueEffects(item, slotName, seconds) end
	local slot = build.itemsTab.slots[slotName]
	local active = slot.active
	slot.active = true
	api.recalc()
	local ok, result = pcall(uniqueEffects, item, slotName, seconds)
	slot.active = active
	api.recalc()
	if not ok then error(result, 0) end
	local facts = item.flaskData or item.charmData
	result.during = facts and facts.duration or 0
	return result
end
