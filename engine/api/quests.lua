-- Rewards of quests. They are passives that cost no point and hang on nothing (see engine/quests.lua).
-- What is ours here: from which level on each can be had, taking all of them at once, and carrying the
-- choices over from builds that were saved before version 0.27.0, where they were options of the Config tab.
local api = require("api.init")
local quests = require("quests")

-- The rewards that the open tree has, in the order of the campaign.
local function rewardsOf(spec)
	local out = { }
	for id, entry in pairs(quests.rewards) do
		local node = spec.nodes[id]
		if node and node.isQuestReward then out[#out + 1] = { id = id, node = node, entry = entry, options = spec.tree.nodes[id].isMultipleChoiceVariant and spec.tree.nodes[id].options or nil } end
	end
	table.sort(out, function(a, b)
		local x, y = a.entry.level or 100, b.entry.level or 100
		if x ~= y then return x < y end
		return a.id < b.id
	end)
	return out
end

-- Which of its options a reward gives now.
function api.questOption(spec, id)
	local override = spec.hashOverrides and spec.hashOverrides[id]
	if not override or not override.variantEffectId then return nil end
	for index, option in ipairs(spec.tree.nodes[id].options or { }) do
		if option.effectId == override.variantEffectId then return index end
	end
end

-- Takes a reward, or changes its option. The original picks the first option if there is none yet.
function api.takeQuest(spec, id, option)
	local node, mode = spec.nodes[id], spec.allocMode
	local options = spec.tree.nodes[id].options
	if option and options and options[option] then
		spec:SwitchVariantNode(id, options[option].effectId)
	end
	if node.alloc then
		spec:BuildAllDependsAndPaths()
		return
	end
	spec.allocMode = 0
	spec:AllocNode(node)
	spec.allocMode = mode
end

-- Runs `change` on a tree and gives it its quest rewards back afterwards: a character keeps them, even
-- when all passives are refunded.
function api.keepQuests(from, change)
	local kept = { }
	for _, reward in ipairs(rewardsOf(from)) do
		if reward.node.alloc then kept[#kept + 1] = { id = reward.id, option = api.questOption(from, reward.id) } end
	end
	local spec = change() or from
	for _, reward in ipairs(kept) do
		local node = spec.nodes[reward.id]
		if node and node.isQuestReward and not node.alloc then api.takeQuest(spec, reward.id, reward.option) end
	end
end

-- What is missing for the level of the character: shown where the tree is, and to the assistant.
function api.questSummary()
	local rewards = rewardsOf(build.spec)
	if #rewards == 0 then return nil end
	local missing, open, taken = { }, { }, 0
	for _, reward in ipairs(rewards) do
		if reward.node.alloc then
			taken = taken + 1
		elseif reward.entry.level and reward.entry.level <= build.characterLevel then
			local list = reward.options and open or missing
			list[#list + 1] = reward.node.dn
		end
	end
	return { taken = taken, missing = api.array(missing), open = api.array(open) }
end

api.register("tree.quests.get", function()
	api.requireBuild()
	local out = { }
	for _, reward in ipairs(rewardsOf(build.spec)) do
		local options
		if reward.options then
			options = { }
			for index, option in ipairs(reward.options) do options[index] = { name = option.name, stats = api.array({ unpack(option.stats or { }) }) } end
		end
		out[#out + 1] = {
			id = reward.id, name = reward.node.dn, level = reward.entry.level, from = reward.entry.from, taken = reward.node.alloc or false,
			stats = not options and api.array({ unpack(reward.node.sd or { }) }) or nil, options = options and api.array(options) or nil,
			option = reward.node.alloc and options and api.questOption(build.spec, reward.id) or nil,
		}
	end
	return { rewards = api.array(out) }
end)

-- Takes the rewards a character of this level can have, in every tree of the build: they belong to the
-- character. Those with a choice are left alone unless `options` names one ({ [id] = number }).
local function take(level, options)
	local count = 0
	for _, spec in ipairs(build.treeTab.specList) do
		for _, reward in ipairs(rewardsOf(spec)) do
			local option = options and tonumber(options[tostring(reward.id)] or options[reward.id])
			local wanted = not reward.options or option
			if wanted and reward.entry.level and reward.entry.level <= level and (not reward.node.alloc or option) then
				api.takeQuest(spec, reward.id, option)
				if spec == build.spec then count = count + 1 end
			end
		end
	end
	return count
end

api.register("tree.quests.take", function(params)
	api.requireBuild()
	local count = take(tonumber(params.level) or build.characterLevel, params.options)
	local result = api.afterTreeChange()
	result.count = count
	return result
end)

-- A new character: as before version 0.27.0, the rewards without a choice are there.
function api.questsForNewBuild()
	take(build.characterLevel)
end

-- Takes back what a character of this level cannot have yet.
function api.questsUntil(level)
	for _, reward in ipairs(rewardsOf(build.spec)) do
		if reward.node.alloc and (reward.entry.level or 100) > level then build.spec:DeallocNode(reward.node) end
	end
end

local function plain(text) return (api.strip(tostring(text)):lower():gsub("global ", ""):gsub("%s+", "")) end

-- A build from before version 0.27.0 that had changed something about its quests still holds that in its
-- configuration. Then everything about them is known and moves to the tree. Without such an entry nobody
-- can tell an older build from a new one without rewards, so that is left to the person.
function api.questsFromConfig()
	local input, old = build.configTab.input, false
	for key in pairs(input) do
		if type(key) == "string" and key:match("^quest%u") then old = true end
	end
	if not old then return nil end
	local moved = 0
	for _, spec in ipairs(build.treeTab.specList) do
		local rewards, any = rewardsOf(spec), false
		for _, reward in ipairs(rewards) do any = any or reward.node.alloc end
		for _, reward in ipairs(any and { } or rewards) do
			local value, option = reward.entry.key and input[reward.entry.key], nil
			if reward.options and type(value) == "string" then
				for index, entry in ipairs(reward.options) do
					for _, line in ipairs(entry.stats) do
						-- Both options of the Medallion give the charm slot, so that line tells nothing.
						if not option and not line:find("Charm Slot", 1, true) and plain(value):find(plain(line), 1, true) then option = index end
					end
				end
			end
			if option or not reward.options and reward.entry.key and value ~= false then
				api.takeQuest(spec, reward.id, option)
				moved = moved + 1
			end
		end
	end
	for key in pairs(input) do
		if type(key) == "string" and key:match("^quest%u") then input[key] = nil end
	end
	return moved > 0 and "This build was saved before Path of Building 0.27.0. Its quest rewards are now passives in the middle of the tree." or nil
end
