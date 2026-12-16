-- Writes what one engine version knows, for review/check.py:
--   skills   every stored value of every skill a player can have
--   stats    which of its stats the calculator has a meaning for
--   lines    which modifier lines of items and passives it can read
--   mods     affix names with their lines
--   passives notable passives with their lines,  quality  the additional quality of the Gemling Legionnaire
-- Run in src/:  luajit /web/review/dump.lua <output file>     (POB_VARIANT applies web/engine/changes)
local path = arg[1]; arg = { }
local out = assert(io.open(path, "w"))
print = function() end
dofile("HeadlessWrapper.lua")
package.path = "/web/engine/?.lua;" .. package.path
require("overlay").install(os.getenv("POB_VARIANT"))
local json = require("dkjson")
local result = { version = launch.versionNumber, skills = { }, stats = { }, lines = { }, mods = { }, passives = { }, quality = { } }

local gemNames = { }
for _, gem in pairs(data.gems) do
	for _, effect in ipairs({ gem.grantedEffect, gem.secondaryGrantedEffect, unpack(gem.additionalGrantedEffects or { }) }) do
		if type(effect) == "table" and effect.id then gemNames[effect.id] = gem.name end
	end
end

for id, effect in pairs(data.skills) do
	if gemNames[id] or id:find("Player") or id:find("Minion$") then
		local skill = { castTime = effect.castTime, levels = { }, sets = { } }
		for level = 1, 20 do
			local row = effect.levels and effect.levels[level]
			if row then
				local values = { }
				for key, value in pairs(row) do if type(value) == "number" and type(key) == "string" then values[key] = value end end
				for key, value in pairs(row.cost or { }) do values["cost." .. key] = value end
				skill.levels[#skill.levels + 1] = { level = level, values = values }
			end
		end
		local ignored, known, seen = { }, { }, { }
		for _, set in ipairs(effect.statSets or { }) do
			local values = { label = set.label or "", const = { }, tables = { } }
			local function look(stat)
				if seen[stat] then return end
				seen[stat] = true
				local map = set.statMap[stat]
				table.insert(map and known or ignored, stat)
			end
			for _, pair in ipairs(set.constantStats or { }) do values.const[pair[1]] = pair[2] look(pair[1]) end
			for index, stat in ipairs(set.stats or { }) do
				look(stat)
				for level = 1, 20 do
					local row = set.levels and set.levels[level]
					if row and type(row[index]) == "number" then values.tables[#values.tables + 1] = { stat, level, row[index] } end
				end
			end
			for level = 1, 20 do
				for key, value in pairs(set.levels and set.levels[level] or { }) do
					if type(key) == "string" and type(value) == "number" then values.tables[#values.tables + 1] = { key, level, value } end
				end
			end
			skill.sets[#skill.sets + 1] = values
		end
		result.skills[id] = skill
		if gemNames[id] or id:find("Player") then result.stats[id] = { name = gemNames[id] or effect.name, known = known, ignored = ignored } end
	end
end

local function read(kind, key, line)
	line = line:gsub("{[^}]*}", "")
	if line == "" then return end
	local plain = line
	pcall(function() plain = itemLib.applyRange(line, 0.5) end)
	local ok, mods, rest = pcall(modLib.parseMod, plain)
	result.lines[#result.lines + 1] = { kind, key, plain, ok and mods and #mods > 0 and not (rest and rest:match("%S")) and true or false }
end
for kind, list in pairs(data.itemMods) do
	for id, affix in pairs(list) do
		if type(affix) == "table" then
			local lines = { }
			for _, text in ipairs(affix) do
				if type(text) == "string" then
					for part in text:gmatch("[^\n]+") do read(kind, tostring(id), part) lines[#lines + 1] = part end
				end
			end
			if affix.affix and affix.affix ~= "" then result.mods[#result.mods + 1] = { affix.affix, lines } end
		end
	end
end
for name, base in pairs(data.itemBases) do
	for part in (base.implicit or ""):gmatch("[^\n]+") do read("Base", base.name or name, part) end
end
for _, list in pairs(data.uniques) do
	for _, text in ipairs(type(list) == "table" and list or { }) do
		if type(text) == "string" then
			local name, started = text:match("^%s*([^\n]+)"), false
			for line in text:gmatch("[^\n]+") do
				if started then read("Unique", name, line) elseif line:match("^Implicits") then started = true end
			end
		end
	end
end
-- The passive tree, as the engine itself has read it. Lines that continue the previous one have no effect of their own.
newBuild()
for id, node in pairs(build.spec.tree.nodes) do
	local texts = { }
	for index, line in ipairs(node.sd or { }) do
		local read = node.mods and node.mods[index]
		local works = read and (read.combined or read.list and #read.list > 0 and not (read.extra and tostring(read.extra):match("%S")))
		texts[index] = line
		result.lines[#result.lines + 1] = { "Tree", (node.dn or "") .. "#" .. tostring(id), line, works and true or false }
	end
	if node.type == "Notable" or node.type == "Keystone" or node.ascendancyName then result.passives[#result.passives + 1] = { node.dn, texts } end
end
-- What 20% quality gives in addition with the Gemling Legionnaire's Advanced Thaumaturgy.
for id, effect in pairs(data.skills) do
	if effect.altQualityStats and id:find("Player") then
		local values = { }
		for _, stat in ipairs(effect.altQualityStats) do values[#values + 1] = stat[2] * 20 end
		result.quality[id] = values
	end
end
out:write(json.encode(result))
out:close()
