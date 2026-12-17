-- Rule check: is the build, as it stands, something that can exist and work in the game?
--
-- The verdicts come from the engine. Its own warnings are the main source (too many passive,
-- ascendancy or weapon set points, unmet attribute requirements, negative Spirit, not enough
-- Mana, too many gems in a group, lineage support and jewel limits ...). On top of that a few
-- facts the engine knows but does not warn about are read from its data: the character level
-- a gem or item needs, a gem's level and quality range, supports that support nothing, and
-- skills that are granted by something else and do not exist as a gem.
--
-- This list is what the assistant's changes are held to: a step that adds a violation is
-- undone as a whole (see web/server/src/ai/actions.ts). People editing the build themselves
-- see the same warnings as in the desktop application and are not blocked.
local api = require("api.init")

-- Hints, not violations.
local function isInformational(line)
	return line:match("passives available$") ~= nil
end

-- Two Sceptres cannot be held at the same time (poe2wiki.net, Sceptre; none of 125 builds of other players did).
-- The original lets one put them in.
function api.handsProblem(first, second)
	if first and second and first.type == "Sceptre" and second.type == "Sceptre" then return "The game does not allow two Sceptres at the same time" end
end

-- The same for an item that is only tried in a slot.
function api.handsProblemWith(item, slotName)
	local swap = slotName:match(" Swap$") or ""
	local otherName = slotName:match("^Weapon 1") and "Weapon 2" .. swap or slotName:match("^Weapon 2") and "Weapon 1" .. swap
	local other = otherName and build.itemsTab.slots[otherName]
	return other and api.handsProblem(item, build.itemsTab.items[other.selItemId]) or nil
end

function api.violations()
	api.requireBuild()
	local list = { }
	local seen = { }
	local function add(text)
		if not seen[text] then
			seen[text] = true
			list[#list + 1] = text
		end
	end

	for _, line in ipairs(build.controls.warnings.lines or { }) do
		local text = api.strip(line)
		if not isInformational(text) then
			add(text)
		end
	end

	local level = build.characterLevel

	-- A character only has the passive points its level gives. The engine works out the level
	-- the allocated passives need and shows it; with a level set by hand it does not warn.
	local hint = build.controls.pointDisplay and build.controls.pointDisplay.req or ""
	local needed = tonumber(api.strip(hint):match("Required Level:%s*(%d+)"))
	if needed and needed > level then
		add("The allocated passives need character level " .. needed .. " (the character is level " .. level .. ")")
	end

	for index, group in ipairs(build.skillsTab.socketGroupList) do
		if group.enabled and not group.source then
			for _, gem in ipairs(group.gemList) do
				local gemData = gem.gemData
				local name = gemData and gemData.name or gem.nameSpec or "?"
				if gem.errMsg then
					add(api.strip(gem.errMsg))
				elseif gemData and gem.enabled then
					local effect = gemData.grantedEffect
					-- Skills granted by an ascendancy, a weapon or a unique item carry no gem tier. The engine
					-- adds them itself, as a group with a source, when the character has what grants them.
					if effect and not effect.support and gemData.Tier == 0 and not name:find("{0}", 1, true) and not api.summonKind(gem) then
						add(name .. " is not a gem that can be socketed. It is granted by an ascendancy, a weapon or another item")
					end
					local kind = api.summonKind(gem)
					if kind then
						local minion = gem.skillMinion and build.data.minions[gem.skillMinion]
						if not minion then
							add(api.strip(name:gsub("%s*{0}%s*", "")) .. " needs a monster to be chosen")
						else
							local ok, reason = api.canSummon(minion, kind)
							if not ok then add(minion.name .. " " .. reason) end
						end
					end
					if gem.reqLevel and gem.reqLevel > level then
						add(name .. " at gem level " .. tostring(gem.level) .. " needs character level " .. gem.reqLevel .. " (the character is level " .. level .. ")")
					end
					local maxLevel = (gemData.naturalMaxLevel or 20) + (gem.corrupted and 1 or 0)
					if (gem.level or 1) > maxLevel then
						add(name .. " cannot be gem level " .. tostring(gem.level) .. "; its highest level is " .. maxLevel)
					end
					if (gem.quality or 0) > 20 and not gem.corrupted then
						add(name .. " cannot have more than 20% quality")
					end
					if effect and effect.support and gem.supportEffect and gem.supportEffect.isSupporting and next(gem.supportEffect.isSupporting) == nil then
						add(name .. " does not support any skill in skill group " .. index)
					end
				end
			end
		end
	end

	local itemsTab = build.itemsTab
	for _, hands in ipairs({ { "Weapon 1", "Weapon 2" }, { "Weapon 1 Swap", "Weapon 2 Swap" } }) do
		local first, second = itemsTab.slots[hands[1]], itemsTab.slots[hands[2]]
		local other = second and itemsTab.items[second.selItemId]
		if first and other and api.handsProblem(itemsTab.items[first.selItemId], other) then add(api.handsProblem(itemsTab.items[first.selItemId], other)) end
	end
	for _, slot in ipairs(itemsTab.orderedSlots) do
		local item = slot.selItemId and slot.selItemId ~= 0 and itemsTab.items[slot.selItemId]
		if item and slot:IsShown() and item.requirements and (item.requirements.level or 0) > level then
			add(item.name .. " needs character level " .. item.requirements.level .. " (the character is level " .. level .. ")")
		end
	end
	return list
end

api.register("build.violations", function()
	return { violations = api.array(api.violations()) }
end)
