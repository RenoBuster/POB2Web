-- Configuration: the options that describe combat conditions, the enemy and assumptions.
local api = require("api.init")

local varList -- the same option definitions the desktop Configuration tab is built from

local function options()
	if not varList then
		-- The table the Config tab itself uses, if it is shared; otherwise an equal copy.
		varList = package.loaded["Modules.ConfigOptions"]
		if type(varList) ~= "table" then varList = LoadModule("Modules/ConfigOptions") end
	end
	return varList
end

local function configTab()
	api.requireBuild()
	return build.configTab
end

local function tooltipText(varData)
	local tip = varData.tooltip
	if type(tip) == "function" then
		local ok, text = pcall(tip, build.configTab.modList, build)
		tip = ok and text or nil
	end
	return type(tip) == "string" and tip or nil
end

local function describe(varData, tab, includeHidden)
	local control = tab.varControls[varData.var]
	local shown = control and control:IsShown() or false
	if not shown and not includeHidden then
		return nil
	end
	local value = tab.input[varData.var]
	local entry = {
		var = varData.var,
		type = varData.type,
		label = api.strip(varData.label or varData.var):gsub(":$", ""),
		value = value,
		placeholder = tab.placeholder[varData.var],
		default = tab.GetDefaultState and tab:GetDefaultState(varData.var, type(value)) or nil,
		shown = shown,
		tooltip = tooltipText(varData),
	}
	if entry.default == false or entry.default == 0 or entry.default == "" then
		entry.default = nil
	end
	if varData.type == "list" then
		local list = { }
		for index, item in ipairs(varData.list or { }) do
			list[index] = { value = item.val, label = api.strip(tostring(item.label or item.val)) }
		end
		entry.options = list
	end
	return entry
end

api.register("config.schema", function(params)
	local tab = configTab()
	local includeHidden = params.all and true or false
	local sections = { }
	local current
	for _, varData in ipairs(options()) do
		if varData.section then
			current = { name = varData.section, col = varData.col, options = { } }
			sections[#sections + 1] = current
		elseif varData.var and current then
			local entry = describe(varData, tab, includeHidden)
			if entry then
				current.options[#current.options + 1] = entry
			end
		end
	end
	for i = #sections, 1, -1 do
		if #sections[i].options == 0 then
			table.remove(sections, i)
		end
	end
	return { sections = api.array(sections), customMods = tab.input.customMods or "" }
end)

-- Only the options that currently differ from their default. Small enough for a summary.
api.register("config.get", function()
	local tab = configTab()
	local set = { }
	for _, varData in ipairs(options()) do
		if varData.var then
			local value = tab.input[varData.var]
			-- "Set" means: differs from what a fresh build has, as the engine itself defines it.
			if value ~= nil and varData.var ~= "customMods" and value ~= tab:GetDefaultState(varData.var, type(value)) then
				local entry = { var = varData.var, label = api.strip(varData.label or varData.var):gsub(":$", ""), value = value }
				if varData.type == "list" then
					for _, item in ipairs(varData.list or { }) do
						if item.val == value then
							entry.valueLabel = api.strip(tostring(item.label or item.val))
						end
					end
				end
				set[#set + 1] = entry
			end
		end
	end
	return { set = api.array(set), customMods = tab.input.customMods or "" }
end)

local function findVar(name)
	for _, varData in ipairs(options()) do
		if varData.var == name then
			return varData
		end
	end
end

api.register("config.set", function(params)
	local tab = configTab()
	local varName = tostring(params.var or "")
	local value = params.value
	if varName == "customMods" then
		tab.input.customMods = tostring(value or "")
	else
		local varData = findVar(varName)
		if not varData then
			api.fail("Unknown configuration option: " .. varName, "bad_config")
		end
		if varData.type == "check" then
			value = value and true or false
			-- An option that is on by default keeps an explicit "off": nil would read as untouched and config.get would not list it.
			if value == false and tab:GetDefaultState(varName, "boolean") ~= true then value = nil end
		elseif varData.type == "list" then
			local valid = false
			for _, item in ipairs(varData.list or { }) do
				if item.val == value or tostring(item.val) == tostring(value) then
					value = item.val
					valid = true
					break
				end
			end
			if not valid then
				api.fail("This is not one of the choices for " .. api.strip(varData.label or varName) .. ".", "bad_config_value")
			end
		elseif varData.type == "text" then
			value = tostring(value or "")
		else
			if value ~= nil and value ~= "" then
				value = tonumber(value)
				if not value then
					api.fail("A number is expected for " .. api.strip(varData.label or varName) .. ".", "bad_config_value")
				end
				if varData.type == "count" then
					value = math.max(0, math.floor(value))
				elseif varData.type == "integer" or varData.type == "countAllowZero" then
					value = math.floor(value)
				end
			else
				value = nil
			end
		end
		tab.input[varName] = value
	end
	tab:UpdateControls()
	tab:AddUndoState()
	tab:BuildModList()
	tab.modFlag = true
	api.recalc()
	return { summary = api.summary() }
end)
