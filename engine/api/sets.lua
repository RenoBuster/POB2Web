-- Passive trees, skill sets and item sets: a build can hold several of each, for example one skill
-- set per stretch of the campaign. The original's own set services do the work.
--
-- A set whose title names levels ("Level 1-21", "Lvl 43+") belongs to that stretch. That is what
-- guide.lua goes by when it makes a step-by-step guide, and filter.lua for the item filter.
local api = require("api.init")

local m_max = math.max

-- "Level 22-42" -> 22, 42; "43+" -> 43, 100; anything without a range -> nil.
function api.levelRange(title)
	title = tostring(title or "")
	local from, to = title:match("(%d+)%s*%-%s*(%d+)")
	if not from then
		from, to = title:match("(%d+)%s*%+"), 100
	end
	from, to = tonumber(from), tonumber(to)
	if not from or not to or from > to or from < 0 or to > 100 then return nil end
	return m_max(from, 1), to
end

local KINDS = { }

KINDS.skills = {
	list = function()
		local tab, out = build.skillsTab, { }
		for index, id in ipairs(tab.skillSetOrderList) do out[index] = { id = id, title = tab.skillSets[id].title or "Default", size = #tab.skillSets[id].socketGroupList } end
		return out, tab.activeSkillSetId
	end,
	use = function(id) build.skillsTab:SetActiveSkillSet(id) end,
	service = function() return new("SkillsSetService"):SkillsSetService(build.skillsTab), "SkillSet", build.skillsTab.skillSetOrderList end,
}

KINDS.items = {
	list = function()
		local tab, out = build.itemsTab, { }
		for index, id in ipairs(tab.itemSetOrderList) do out[index] = { id = id, title = tab.itemSets[id].title or "Default" } end
		return out, tab.activeItemSetId
	end,
	use = function(id) build.itemsTab:SetActiveItemSet(id) end,
	service = function() return new("ItemSetService"):ItemSetService(build.itemsTab), "ItemSet", build.itemsTab.itemSetOrderList end,
}

-- Trees have no service in the original; this is what its list of passive trees does.
KINDS.tree = {
	list = function()
		local tab, out = build.treeTab, { }
		for index, spec in ipairs(tab.specList) do out[index] = { id = index, title = spec.title or "Default", size = (spec:CountAllocNodes()), treeVersion = spec.treeVersion } end
		return out, tab.activeSpec
	end,
	use = function(id) build.treeTab:SetActiveSpec(id) end,
	copy = function(id, title)
		local tab = build.treeTab
		local from = tab.specList[id]
		local spec = new("PassiveSpec"):PassiveSpec(build, from.treeVersion)
		spec.title, spec.jewels = title, copyTable(from.jewels)
		spec:RestoreUndoState(from:CreateUndoState())
		spec:BuildClusterJewelGraphs()
		spec.title = title
		table.insert(tab.specList, spec)
		tab:SetActiveSpec(#tab.specList)
	end,
	add = function(title)
		local tab, from = build.treeTab, build.spec
		local spec = new("PassiveSpec"):PassiveSpec(build, from.treeVersion)
		api.keepQuests(from, function()
			spec:SelectClass(from.curClassId)
			spec:SelectAscendClass(from.curAscendClassId)
			return spec
		end)
		spec.title = title
		table.insert(tab.specList, spec)
		tab:SetActiveSpec(#tab.specList)
	end,
	rename = function(id, title) build.treeTab.specList[id].title = title end,
	remove = function(id)
		local tab = build.treeTab
		table.remove(tab.specList, id)
		if id == tab.activeSpec then tab:SetActiveSpec(m_max(1, id - 1)) else tab.activeSpec = isValueInArray(tab.specList, build.spec) end
	end,
}

local function describe(name)
	local sets, active = KINDS[name].list()
	local all = true
	for _, set in ipairs(sets) do
		set.from, set.to = api.levelRange(set.title)
		all = all and set.from ~= nil
	end
	-- Stretches of levels in their order; anything else stays as it was arranged.
	if all then table.sort(sets, function(a, b) return a.from < b.from end) end
	return { active = active, sets = api.array(sets) }
end

function api.setsOf(name)
	local sets, active = KINDS[name].list()
	return sets, active
end

-- The sets that make up the way, in order. Without level ranges in the names it is the active set.
function api.stretches(kind, notes, where)
	local sets, active = api.setsOf(kind)
	local out, without = { }, { }
	for _, set in ipairs(sets) do
		local from, to = api.levelRange(set.title)
		if from then
			out[#out + 1] = { id = set.id, title = set.title, from = from, to = to }
		else
			without[#without + 1] = set
		end
	end
	if #out == 0 then return { { id = active, from = 1, to = 100, whole = true } } end
	table.sort(out, function(a, b) return a.from < b.from end)
	local last = out[#out].to
	for _, set in ipairs(without) do
		if set.id == active and last < 100 then
			out[#out + 1] = { id = set.id, title = set.title, from = last + 1, to = 100 }
		else
			notes[#notes + 1] = string.format("\"%s\" has no levels in its name, so it is not in the %s.", set.title, where)
		end
	end
	-- Where two overlap, the later one takes over.
	for index = 1, #out - 1 do out[index].to = math.min(out[index].to, m_max(out[index + 1].from - 1, out[index].from)) end
	return out
end

local function all()
	api.requireBuild()
	return { tree = describe("tree"), skills = describe("skills"), items = describe("items") }
end

api.register("sets.get", all)

local function kindOf(params)
	api.requireBuild()
	local kind = KINDS[params.kind]
	if not kind then api.fail("There are sets of these kinds: tree, skills, items.", "bad_set") end
	return kind
end

local function find(kind, id)
	local sets, active = kind.list()
	for index, set in ipairs(sets) do
		if set.id == tonumber(id or active) then return set, index, #sets end
	end
	api.fail("This set does not exist.", "bad_set")
end

local function titleOf(params)
	local title = tostring(params.title or ""):gsub("%c", " "):match("^%s*(.-)%s*$")
	if title == "" then api.fail("The set needs a name.", "bad_set") end
	return title:sub(1, 100)
end

local function done()
	api.drainPopups()
	build.modFlag = true
	build.spec:AddUndoState()
	api.recalc()
	return { summary = api.summary(), sets = all(), tree = api.treeState() }
end

-- The first skill gem of a group, by name.
local function skillOf(group)
	for _, gem in ipairs(group and group.gemList or { }) do
		if gem.gemData and not gem.gemData.grantedEffect.support then return gem.gemData.name end
	end
end

-- The build only knows one main skill, by its place in the list. Another set has other skills there.
-- So it is the one this set had last, or the same skill as before, or the first one of its own.
local function chooseMain(main)
	local tab = build.skillsTab
	local set, groups = tab.skillSets[tab.activeSkillSetId], tab.socketGroupList
	local same, first
	for index, group in ipairs(groups) do
		if skillOf(group) and group.enabled then
			if not same and main and skillOf(group) == skillOf(main) and not group.source then same = index end
			if not first and not group.source then first = index end
		end
	end
	build.mainSocketGroup = groups[set.lastMain or 0] and set.lastMain or same or first or 1
end

function api.useSet(name, id)
	local tab = build.skillsTab
	local before, main = tab.activeSkillSetId, tab.socketGroupList[build.mainSocketGroup]
	if tab.skillSets[before] then tab.skillSets[before].lastMain = build.mainSocketGroup end
	KINDS[name].use(id)
	if name == "skills" and tab.activeSkillSetId ~= before then chooseMain(main) end
end

api.register("sets.use", function(params)
	local kind = kindOf(params)
	api.useSet(params.kind, find(kind, params.id).id)
	return done()
end)

-- A copy of a set (the active one unless told otherwise) becomes the active set.
api.register("sets.copy", function(params)
	local kind = kindOf(params)
	local set, title = find(kind, params.id), titleOf(params)
	if kind.copy then
		kind.copy(set.id, title)
	else
		local service, word = kind.service()
		service["Copy" .. word](service, set.id, title)
	end
	return done()
end)

-- An empty set (for a tree: the class without any passives) becomes the active one.
api.register("sets.add", function(params)
	local kind = kindOf(params)
	local title = titleOf(params)
	if kind.add then
		kind.add(title)
	else
		local service, word = kind.service()
		service["New" .. word](service, title)
	end
	return done()
end)

api.register("sets.rename", function(params)
	local kind = kindOf(params)
	local set, title = find(kind, params.id), titleOf(params)
	if kind.rename then
		kind.rename(set.id, title)
	else
		local service, word = kind.service()
		service["Rename" .. word](service, set.id, title)
	end
	return done()
end)

api.register("sets.remove", function(params)
	local kind = kindOf(params)
	local set, index, count = find(kind, params.id)
	if count < 2 then api.fail("A build keeps at least one set of each kind.", "last_set") end
	local main = build.skillsTab.socketGroupList[build.mainSocketGroup]
	if kind.remove then
		kind.remove(set.id)
	else
		local service, word = kind.service()
		service["Delete" .. word](service, set.id, index)
	end
	if params.kind == "skills" then chooseMain(main) end
	return done()
end)
