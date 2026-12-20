-- Passive tree: static geometry for the renderer, allocation state and editing.
local api = require("api.init")
local quests = require("quests")

local m_sqrt, m_atan2, m_pi, m_abs = math.sqrt, math.atan2, math.pi, math.abs

-- Lines that only make sense with the desktop app's keyboard shortcuts.
local function isDesktopHint(text)
	local plain = api.strip(text)
	return plain:match("^Tip:") ~= nil or plain:find("Shift + Right-Click", 1, true) ~= nil
		or plain:find("Press Ctrl", 1, true) ~= nil
end

function api.tooltipLines(tooltip)
	local lines = { }
	for _, line in ipairs(tooltip.lines) do
		if line.text then
			if line.text ~= "" and not isDesktopHint(line.text) then
				lines[#lines + 1] = { text = line.text, size = line.size }
			end
		elseif lines[#lines] and not lines[#lines].sep then
			lines[#lines + 1] = { sep = true }
		end
	end
	while lines[#lines] and lines[#lines].sep do
		lines[#lines] = nil
	end
	return api.array(lines)
end

local function newTooltip()
	return new("Tooltip"):Tooltip()
end
api.newTooltip = newTooltip

-- Same geometry the desktop renderer uses for its connector art, reduced to
-- "line" or "arc" so the browser can draw it with vector paths.
local function connectorShape(tree, node1, node2, connection)
	if connection.orbit ~= 0 and tree.orbitRadii[m_abs(connection.orbit) + 1] then
		local r = tree.orbitRadii[m_abs(connection.orbit) + 1] * tree.scaleImage
		local dx, dy = node2.x - node1.x, node2.y - node1.y
		local dist = m_sqrt(dx * dx + dy * dy)
		if dist < r * 2 then
			local perp = m_sqrt(r * r - (dist * dist) / 4) * (connection.orbit > 0 and 1 or -1)
			local cx = node1.x + dx / 2 + perp * (dy / dist)
			local cy = node1.y + dy / 2 - perp * (dx / dist)
			local a1 = m_atan2(node1.y - cy, node1.x - cx)
			local a2 = m_atan2(node2.y - cy, node2.x - cx)
			if a1 > a2 then a1, a2 = a2, a1 end
			if a2 - a1 >= m_pi then a1, a2 = a2, a1 + m_pi * 2 end
			return { cx, cy, r, a1, a2 }
		end
	elseif node1.g == node2.g and node1.o == node2.o and connection.orbit == 0 and node1.group then
		local r = tree.orbitRadii[node1.o + 1] * tree.scaleImage
		local cx, cy = node1.group.x * tree.scaleImage, node1.group.y * tree.scaleImage
		-- node.angle is measured clockwise from "up"; canvas angles start at "right".
		local a1, a2 = node1.angle - m_pi / 2, node2.angle - m_pi / 2
		if a1 > a2 then a1, a2 = a2, a1 end
		if a2 - a1 >= m_pi then a1, a2 = a2, a1 + m_pi * 2 end
		if a2 - a1 <= m_pi then
			return { cx, cy, r, a1, a2 }
		end
	end
	return nil
end

local function round(value, places)
	local mult = 10 ^ (places or 1)
	return math.floor(value * mult + 0.5) / mult
end

local staticCache = { }

-- Since version 0.27.0 the pictures are layers of textures: which layer of which file holds which picture.
local function textureLayers(tree)
	local files = { }
	for file, layers in pairs(tree.ddsCoords or { }) do
		if file:match("^skills_") then files[file] = api.object(layers) end
	end
	return api.object(files)
end

local function buildStatic(version)
	local tree = main:LoadTree(version)
	local nodes = { }
	local connectors = { }
	local seenLink = { }
	for id, node in pairs(tree.nodes) do
		if node.x and node.y and node.group and not node.isProxy and not node.group.isProxy then
			local entry = {
				id = id,
				name = node.dn,
				type = node.type,
				x = round(node.x), y = round(node.y),
				icon = node.icon,
				stats = (node.sd and #node.sd > 0) and node.sd or nil,
				asc = node.ascendancyName,
				attr = node.isAttribute or nil,
				socket = (node.type == "Socket" or node.containJewelSocket) and true or nil,
				free = node.isFreeAllocate or nil,
				choice = node.isMultipleChoice or nil,
				choiceOption = node.isMultipleChoiceOption or nil,
				quest = node.isQuestReward or nil,
				unknown = (node.unknown or node.extra) and true or nil,
				classStart = node.classesStart,
				reminder = node.reminderText,
				flavour = node.flavourText,
				size = node.size,
			}
			if (node.isAttribute or node.isMultipleChoiceVariant) and node.options then
				local options = { }
				for index, option in ipairs(node.options) do
					options[index] = { name = option.name, icon = option.icon, stats = option.stats }
				end
				entry.options = options
			end
			if entry.quest and quests.rewards[id] then entry.from, entry.level = quests.rewards[id].from, quests.rewards[id].level end
			nodes[#nodes + 1] = entry
		end
	end
	table.sort(nodes, function(a, b) return a.id < b.id end)

	for _, node in pairs(tree.nodes) do
		for _, connection in pairs(node.connections or { }) do
			local other = tree.nodes[connection.id]
			if other and node.id ~= other.id and node.type ~= "OnlyImage" and other.type ~= "OnlyImage"
				and node.x and other.x and node.group and other.group then
				local key = node.id < other.id and (node.id .. ":" .. other.id) or (other.id .. ":" .. node.id)
				local drawn = not node.isHideConnection and not other.isHideConnection and node.ascendancyName == other.ascendancyName and node.classesStart == nil and other.classesStart == nil
				if not seenLink[key] and drawn then
					seenLink[key] = true
					local link = { a = node.id, b = other.id, asc = node.ascendancyName }
					local arc = connectorShape(tree, node, other, connection)
					if arc then
						link.arc = { round(arc[1]), round(arc[2]), round(arc[3]), round(arc[4], 4), round(arc[5], 4) }
					end
					connectors[#connectors + 1] = link
				end
			end
		end
	end

	local classes = { }
	for classId, class in pairs(tree.classes) do
		local ascendancies = { }
		for ascendId, ascend in pairs(class.classes) do
			if ascendId > 0 then
				ascendancies[#ascendancies + 1] = {
					id = ascendId, name = ascend.name, key = ascend.id or ascend.name,
					startNodeId = ascend.startNodeId,
					background = ascend.background and { x = ascend.background.x, y = ascend.background.y, width = ascend.background.width, height = ascend.background.height } or nil,
				}
			end
		end
		table.sort(ascendancies, function(a, b) return a.id < b.id end)
		classes[#classes + 1] = { id = classId, name = class.name, startNodeId = class.startNodeId, ascendancies = api.array(ascendancies) }
	end
	table.sort(classes, function(a, b) return a.id < b.id end)

	return {
		version = version,
		versionName = treeVersions[version].display,
		bounds = { minX = tree.min_x, minY = tree.min_y, maxX = tree.max_x, maxY = tree.max_y },
		nodes = nodes,
		connectors = connectors,
		classes = classes,
		sprites = api.object(tree.spriteCoords or { }),
		textures = textureLayers(tree),
		jewelRadii = (function()
			local radii = { }
			for index, info in ipairs(data.jewelRadius) do
				radii[index] = { inner = info.inner, outer = info.outer, label = info.label }
			end
			return radii
		end)(),
	}
end

api.register("tree.static", function(params)
	local version = params.version or (build and build.spec and build.spec.treeVersion) or latestTreeVersion
	if not treeVersions[version] then
		api.fail("Unknown passive tree version.", "bad_tree_version")
	end
	if not staticCache[version] then
		staticCache[version] = buildStatic(version)
	end
	return staticCache[version]
end)

local function treeState()
	api.requireBuild()
	local spec = build.spec
	local allocated = { }
	for id, node in pairs(spec.allocNodes) do
		local entry = { id = id }
		if (node.allocMode or 0) > 0 then
			entry.set = node.allocMode
		end
		if node.isAttribute then
			-- An allocated attribute node carries the chosen option's name.
			entry.attr = node.dn
		end
		entry.option = api.questOption(spec, id)
		allocated[#allocated + 1] = entry
	end
	table.sort(allocated, function(a, b) return a.id < b.id end)
	local jewels = { }
	for nodeId, itemId in pairs(spec.jewels or { }) do
		if itemId and itemId > 0 then
			local item = build.itemsTab.items[itemId]
			jewels[#jewels + 1] = { nodeId = nodeId, itemId = itemId, name = item and item.name or nil }
		end
	end
	-- Some passives are another one for this class, with its own name and modifiers.
	local own = { }
	for id, node in pairs(spec.nodes) do
		local general = spec.tree.nodes[id]
		if general and node.dn ~= general.dn and not node.isQuestReward and not node.isAttribute and not general.isAttribute and node.type ~= "Socket" then
			own[#own + 1] = { id = id, name = node.dn, stats = api.array({ unpack(node.sd or { }) }) }
		end
	end
	table.sort(own, function(a, b) return a.id < b.id end)
	return {
		treeVersion = spec.treeVersion,
		own = api.array(own),
		classId = spec.curClassId,
		ascendClassId = spec.curAscendClassId,
		ascendKey = spec.curAscendClassBaseName,
		allocated = api.array(allocated),
		jewels = api.array(jewels),
		allocMode = spec.allocMode or 0,
		attributeIndex = spec.attributeIndex or 1,
	}
end
api.treeState = treeState

api.register("tree.state", treeState)

local function getNode(nodeId)
	api.requireBuild()
	local node = build.spec.nodes[tonumber(nodeId)]
	if not node then
		api.fail("This passive does not exist in the tree.", "bad_node")
	end
	return node
end

local function afterTreeChange()
	build.spec:AddUndoState()
	build.spec.modFlag = true
	api.recalc()
	return { summary = api.summary(), tree = treeState() }
end
api.afterTreeChange = afterTreeChange

local attributeNames = { str = 1, dex = 2, int = 3, strength = 1, dexterity = 2, intelligence = 3 }

-- The engine only notes the choice. The passive itself changes when the paths are built again, which the
-- desktop app does right after.
local function switchAttribute(node, index)
	build.spec:SwitchAttributeNode(node.id, index)
	build.spec:BuildAllDependsAndPaths()
end

-- Checks the desktop app performs before allocating, expressed as messages.
local function allocProblem(node, allocMode)
	local spec = build.spec
	if node.alloc then
		return nil
	end
	if node.type == "ClassStart" or node.type == "AscendClassStart" or node.type == "OnlyImage" then
		return "This node cannot be allocated."
	end
	if node.ascendancyName then
		if spec.curAscendClassId == 0 then
			return "Choose an ascendancy first."
		end
		local current = spec.curAscendClass and (spec.curAscendClass.replace or spec.curAscendClassBaseName)
		if node.ascendancyName ~= current then
			return "This passive belongs to a different ascendancy (" .. node.ascendancyName .. ")."
		end
	end
	if node.isOnlyWeaponSet then
		if allocMode == 0 then return "This passive only works for one weapon set. Choose Weapon Set 1 or 2 first." end
	elseif allocMode > 0 and (node.ascendancyName or node.type == "Keystone" or node.type == "Socket" or node.containJewelSocket) then
		return "Keystones, jewel sockets and ascendancy passives cannot be weapon-set passives."
	end
	if not node.path then
		return "This passive cannot be reached from your tree."
	end
	return nil
end

local function pathIds(path)
	local ids = { }
	for _, pathNode in ipairs(path or { }) do
		ids[#ids + 1] = pathNode.id
	end
	return api.array(ids)
end

api.register("tree.alloc", function(params)
	local node = getNode(params.nodeId)
	local spec = build.spec
	local allocMode = tonumber(params.weaponSet) or 0
	if allocMode < 0 or allocMode > 3 then
		api.fail("Unknown weapon set.", "bad_weapon_set")
	end
	if params.attribute then
		local index = attributeNames[tostring(params.attribute):lower()]
		if not index then
			api.fail("Attribute must be str, dex or int.", "bad_attribute")
		end
		spec.attributeIndex = index
	end
	if node.isMultipleChoiceVariant or node.isQuestReward then
		local option = tonumber(params.option)
		if node.alloc and (not option or option == api.questOption(spec, node.id)) then
			api.fail("This passive is already allocated.", "already_allocated")
		end
		if option and not (spec.tree.nodes[node.id].options or { })[option] then
			api.fail("This passive has no such option.", "bad_option")
		end
		if node.alloc or node.isQuestReward then
			api.takeQuest(spec, node.id, option)
			return afterTreeChange()
		end
		if option then spec:SwitchVariantNode(node.id, spec.tree.nodes[node.id].options[option].effectId) end
	end
	if node.alloc then
		if node.isAttribute and params.attribute then
			switchAttribute(node, spec.attributeIndex)
			return afterTreeChange()
		end
		api.fail("This passive is already allocated.", "already_allocated")
	end
	local previousMode = spec.allocMode
	spec.allocMode = allocMode
	local problem = allocProblem(node, allocMode)
	if problem then
		spec.allocMode = previousMode
		api.fail(problem, "cannot_allocate")
	end
	local before = spec:CountAllocNodes()
	local ok, err = pcall(spec.AllocNode, spec, node)
	spec.allocMode = previousMode
	if not ok then
		error(err, 0)
	end
	if not node.alloc then
		api.fail("This passive cannot be reached from your tree.", "cannot_allocate")
	end
	local result = afterTreeChange()
	result.pointsSpent = spec:CountAllocNodes() - before
	return result
end)

api.register("tree.dealloc", function(params)
	local node = getNode(params.nodeId)
	if not node.alloc then
		api.fail("This passive is not allocated.", "not_allocated")
	end
	if node.type == "ClassStart" or node.type == "AscendClassStart" then
		api.fail("The starting node cannot be removed.", "cannot_deallocate")
	end
	local before = build.spec:CountAllocNodes()
	build.spec:DeallocNode(node)
	local result = afterTreeChange()
	result.pointsRefunded = before - build.spec:CountAllocNodes()
	return result
end)

api.register("tree.setAttribute", function(params)
	local node = getNode(params.nodeId)
	local index = attributeNames[tostring(params.attribute):lower()]
	if not node.isAttribute or not index then
		api.fail("Only attribute passives can switch between Strength, Dexterity and Intelligence.", "bad_attribute")
	end
	build.spec.attributeIndex = index
	if node.alloc then
		switchAttribute(node, index)
		return afterTreeChange()
	end
	return { summary = api.summary({ output = false }), tree = treeState() }
end)

api.register("tree.reset", function()
	api.requireBuild()
	api.keepQuests(build.spec, function()
		build.spec:ResetNodes()
		build.spec:BuildAllDependsAndPaths()
	end)
	return afterTreeChange()
end)

-- What clicking the node would do: the path that would be taken, or the nodes that
-- would be removed with it.
api.register("tree.path", function(params)
	local node = getNode(params.nodeId)
	local spec = build.spec
	if node.alloc then
		return { allocated = true, removes = pathIds(node.depends) }
	end
	local allocMode = tonumber(params.weaponSet) or 0
	local previousMode = spec.allocMode
	spec.allocMode = allocMode
	local problem = allocProblem(node, allocMode)
	local path = not problem and spec:GetEffectiveAllocationPath(node) or nil
	spec.allocMode = previousMode
	return { allocated = false, path = pathIds(path), cost = path and #path or nil, problem = problem }
end)

-- A note at a passive, shown in the game at that passive (see guide.lua).
api.register("tree.setNote", function(params)
	local node = getNode(params.nodeId)
	if not node.alloc then api.fail("Allocate the passive first.", "not_allocated") end
	build.spec.nodeNotes = build.spec.nodeNotes or { }
	build.spec.nodeNotes[node.id] = api.noteText(params.note)
	return afterTreeChange()
end)

api.register("tree.tooltip", function(params)
	local node = getNode(params.nodeId)
	local viewer = build.treeTab.viewer
	local tooltip = newTooltip()
	local previous = viewer.showStatDifferences
	viewer.showStatDifferences = params.compare ~= false
	-- The desktop view passes the summed "small passive effect" of the allocated nodes.
	local incSmallPassiveSkillEffect = 0
	for _, allocNode in pairs(build.spec.allocNodes) do
		incSmallPassiveSkillEffect = incSmallPassiveSkillEffect + allocNode.modList:Sum("INC", nil, "SmallPassiveSkillEffect")
	end
	local ok, err = pcall(viewer.AddNodeTooltip, viewer, tooltip, node, build, incSmallPassiveSkillEffect)
	viewer.showStatDifferences = previous
	if not ok then
		error(err, 0)
	end
	local lines = api.tooltipLines(tooltip)
	if node.isQuestReward then
		-- It costs no point and no way leads to it, so that line would only confuse.
		for index = #lines, 1, -1 do
			local text = api.strip(lines[index].text or "")
			if text:match("^%d+ points? to node") or text:find("Gold required", 1, true) or not lines[index].sep and text:match("^%s*$") then table.remove(lines, index) end
		end
		while lines[#lines] and lines[#lines].sep do lines[#lines] = nil end
		lines[#lines + 1] = { sep = true }
		lines[#lines + 1] = { text = "^7Quest reward, costs no point. " .. (quests.rewards[node.id] or { from = "" }).from, size = 14 }
	end
	return {
		nodeId = node.id,
		name = node.dn,
		type = node.type,
		allocated = node.alloc or false,
		note = build.spec.nodeNotes and build.spec.nodeNotes[node.id] or nil,
		pathDist = node.pathDist,
		lines = lines,
	}
end)

-- Find passives by name or stat text.
api.register("tree.search", function(params)
	api.requireBuild()
	local query = tostring(params.query or ""):lower()
	local ascendancyOnly = params.ascendancyOnly and true or false
	if #query < 2 and not ascendancyOnly then
		api.fail("Search needs at least two characters.", "bad_query")
	end
	local limit = math.min(tonumber(params.limit) or 40, 200)
	local wantTypes = params.types and { } or nil
	for _, kind in ipairs(params.types or { }) do
		wantTypes[kind] = true
	end
	local spec = build.spec
	local currentAsc = spec.curAscendClass and (spec.curAscendClass.replace or spec.curAscendClassBaseName)
	local matches = { }
	for id, node in pairs(spec.nodes) do
		if node.type ~= "OnlyImage" and node.type ~= "ClassStart" and node.type ~= "AscendClassStart" and node.group
			and (not wantTypes or wantTypes[node.type])
			and (not node.ascendancyName or node.ascendancyName == currentAsc)
			and (not ascendancyOnly or node.ascendancyName ~= nil) then
			local haystack = (node.dn or ""):lower()
			local inName = haystack:find(query, 1, true) ~= nil
			local inStats = false
			if not inName and node.sd then
				for _, line in ipairs(node.sd) do
					if line:lower():find(query, 1, true) then
						inStats = true
						break
					end
				end
			end
			if inName or inStats then
				matches[#matches + 1] = {
					id = id, name = node.dn, type = node.type, stats = node.sd,
					allocated = node.alloc or false,
					pathDist = (not node.alloc and node.path) and node.pathDist or nil,
					asc = node.ascendancyName,
					quest = node.isQuestReward and (quests.rewards[id] or { }).from or nil,
					rank = (inName and 0 or 1),
				}
			end
		end
	end
	table.sort(matches, function(a, b)
		if a.rank ~= b.rank then return a.rank < b.rank end
		local da, db = a.pathDist or (a.allocated and 0 or 9999), b.pathDist or (b.allocated and 0 or 9999)
		if da ~= db then return da < db end
		return a.id < b.id
	end)
	local total = #matches
	for i = #matches, limit + 1, -1 do
		matches[i] = nil
	end
	for _, match in ipairs(matches) do
		match.rank = nil
	end
	return { total = total, nodes = api.array(matches) }
end)

api.register("tree.importUrl", function(params)
	api.requireBuild()
	local url = tostring(params.url or "")
	local err = build.spec:DecodeURL(url)
	if err then
		api.fail(api.strip(err), "bad_tree_url")
	end
	return afterTreeChange()
end)
