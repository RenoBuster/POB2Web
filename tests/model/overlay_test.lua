-- The corrections of a preview variant, tried on small made-up data.
--   luajit overlay_test.lua <folder of web/engine>
package.path = (arg[1] or "../../engine") .. "/?.lua;" .. package.path
local failed = 0
local function equal(what, got, want)
	local ok = got == want or type(got) == "number" and type(want) == "number" and math.abs(got - want) < 1e-6
	print((ok and "ok   " or "FAIL ") .. what .. (ok and "" or ": " .. tostring(got) .. " instead of " .. tostring(want)))
	if not ok then failed = failed + 1 end
end

function copyTable(value)
	if type(value) ~= "table" then return value end
	local copy = { }
	for key, entry in pairs(value) do copy[key] = copyTable(entry) end
	return copy
end
local function world()
	data = {
		skillStatMap = { known = { { name = "Known" } } },
		minions = { Brute = { damage = 2 } }, itemBases = { },
		skills = {
			Fire = { modSource = "Skill:Fire", castTime = 1, levels = { }, statSets = { { label = "Hit", statMap = { }, constantStats = { { "radius", 20 }, { "old_time", 400 } }, stats = { "min", "max", "flag" }, levels = { } } } },
			Help = { modSource = "Skill:Help", levels = { { manaMultiplier = 10 } }, statSets = { { label = "Help", statMap = { }, constantStats = { { "renamed", 30 } }, stats = { } } } },
		},
	}
	for level = 1, 20 do
		data.skills.Fire.levels[level] = { cooldown = 4, storedUses = 3, baseMultiplier = level, cost = { Mana = level } }
		data.skills.Fire.statSets[1].levels[level] = { level * 10, level * 20 }
	end
	data.skills.Fire.qualityStats = { { "old_quality", 1, { } } }
	data.itemMods = { Item = { Ring1 = { "(8-12)% increased Fire Damage" } } }
	local tree = { nodes = { [7] = { sd = { "10% Old", "5% Older" } } } }
	function tree:ProcessStats(node) node.read = (node.read or 0) + 1 end
	__mainObject__ = { main = { tree = { ["1_0"] = tree } } }
	modLib = { parseMod = function(line)
		local value = line:match("^%+(%d+)%% to Old$")
		if value then return { { name = "Old", value = tonumber(value) } } end
		return { }, line
	end }
end
local function install(changes)
	world()
	changes.title, changes.about = "Test", "Test"
	package.loaded["overlay"], package.loaded["changes.test"] = nil, function() return changes end
	return require("overlay").install("test")
end

local result = install({ { about = "a", skill = "Fire", field = "castTime", was = 1, value = 2 }, { about = "b", skill = "Fire", field = "castTime", was = 1, value = 3 }, { about = "c", minion = "Brute", field = "damage", was = 2, value = 2.4 } })
equal("a field is changed", data.skills.Fire.castTime, 2)
equal("a change whose old value is gone is left out", #result.skipped, 1)
equal("minions can be changed", data.minions.Brute.damage, 2.4)

result = install({ { about = "a", skill = "Fire", level = "baseMultiplier", points = { { 10, 10, 20 }, { 20, 20, 60 } } } })
equal("known level", data.skills.Fire.levels[20].baseMultiplier, 60)
equal("between two known levels the relation is interpolated", data.skills.Fire.levels[15].baseMultiplier, 15 * 2.5)
equal("below the first known level its relation holds", data.skills.Fire.levels[1].baseMultiplier, 2)

result = install({ { about = "a", skill = "Fire", level = "storedUses", points = { { 1, 3, 3 }, { 20, 3, 6 } }, whole = true } })
equal("uses stay whole numbers", data.skills.Fire.levels[10].storedUses, 4)

result = install({ { about = "a", skill = "Fire", level = "baseMultiplier", points = { { 20, 25, 50 } } } })
equal("nothing happens if the old value does not match", data.skills.Fire.levels[20].baseMultiplier, 20)
equal("and it is reported", result.skipped[1].reason, "the old value is not there")

result = install({ { about = "a", skill = "Fire", level = "baseMultiplier", points = { { 20, 10, 20 } } } })
equal("data that already has the new value is not changed again", data.skills.Fire.levels[20].baseMultiplier, 20)
equal("and is reported as such", result.skipped[1].reason, "the data already has the new value")

result = install({ { about = "a", skill = "Fire", set = "Hit", stat = "max", points = { { 20, 400, 800 } } } })
equal("damage table of one stat", data.skills.Fire.statSets[1].levels[10][2], 400)
equal("the other stat stays", data.skills.Fire.statSets[1].levels[10][1], 100)

result = install({ { about = "a", skill = "Fire", remove = { "cooldown", "storedUses" } }, { about = "b", skill = "Fire", drop = "old_time" }, { about = "c", skill = "Fire", const = "new_time", value = 400 }, { about = "d", skill = "Fire", const = "radius", was = 20, value = 30 } })
equal("a cooldown is removed", data.skills.Fire.levels[5].cooldown, nil)
local const = { }
for _, pair in ipairs(data.skills.Fire.statSets[1].constantStats) do const[pair[1]] = pair[2] end
equal("a dropped stat is gone", const.old_time, nil)
equal("a new stat is there", const.new_time, 400)
equal("a fixed value is changed", const.radius, 30)

result = install({ { about = "a", skill = "Fire", level = "cost.Mana", points = { { 20, 20, 10 } }, round = true } })
equal("a cost inside a level is changed", data.skills.Fire.levels[20].cost.Mana, 10)
equal("and rounded to the nearest whole number", data.skills.Fire.levels[5].cost.Mana, 3)

result = install({ { about = "a", skill = "Fire", quality = { "new_quality", 1.5 }, was = { "old_quality", 1 } }, { about = "b", skill = "Fire", quality = { "new_quality", 1.5 }, was = { "old_quality", 1 } } })
equal("the quality of a gem gives something else", data.skills.Fire.qualityStats[1][1], "new_quality")
equal("as much as asked", data.skills.Fire.qualityStats[1][2], 1.5)
equal("and only once", result.skipped[1] and result.skipped[1].reason, "the data already has the new value")

result = install({ { about = "a", affix = "Ring1", was = "(8-12)% increased Fire Damage", value = "(12-14)% increased Fire Damage" }, { about = "b", affix = "Ring1", was = "(1-2)% increased Fire Damage", value = "(3-4)% increased Fire Damage" } })
equal("an item modifier gets its new range", data.itemMods.Item.Ring1[1], "(12-14)% increased Fire Damage")
equal("a modifier whose old range is gone is left out", result.skipped[1] and result.skipped[1].reason, "the old value is not there")

result = install({ { about = "a", passive = 7, was = "10% Old", value = "20% Old" }, { about = "b", passive = 7, was = "5% Older" }, { about = "c", passive = 7, after = "20% Old", value = "1 New" }, { about = "d", passive = 7, was = "10% Old", value = "20% Old" }, { about = "e", passive = 8, was = "x", value = "y" } })
local node = __mainObject__.main.tree["1_0"].nodes[7]
equal("a line of a passive is changed", node.sd[1], "20% Old")
equal("a line is added after another one", node.sd[2], "1 New")
equal("a line is taken out", #node.sd, 2)
equal("the passive is read again after each change", node.read, 3)
equal("a change that is there already is left out", result.skipped[1] and result.skipped[1].reason, "the passive already has the new line")
equal("so is a passive that does not exist", result.skipped[2] and result.skipped[2].reason, "the passive does not exist in this data")

local map = { { name = "Damage" } }
result = install({ { about = "a", stat = "renamed", map = map }, { about = "b", stat = "known", map = map }, { about = "c", stat = "renamed", map = map, skills = { "Help" } }, { about = "d", stat = "absent", map = map, skills = { "Help" } } })
equal("an unknown stat gets a meaning", data.skillStatMap.renamed, map)
equal("a known stat keeps its own", data.skillStatMap.known[1].name, "Known")
equal("a single skill can be addressed", data.skills.Help.statSets[1].statMap.renamed[1].source, "Skill:Help")
equal("a skill without the stat is left alone", data.skills.Help.statSets[1].statMap.absent, nil)

result = install({ { about = "a", line = "^Grants %+(%d+)%% of Old$", like = "+%1%% to Old", example = "Grants +5% of Old" }, { about = "b", line = "^Old per (%d+)$", like = function(value) return { { name = "Per", value = tonumber(value) } } end, example = "Old per 2" }, { about = "c", line = "^x$", like = "y", example = "+5% to Old" } })
equal("a new wording is read like the old one", modLib.parseMod("Grants +7% of Old")[1].value, 7)
equal("or by its own rule", modLib.parseMod("Old per 4")[1].value, 4)
equal("known wordings are untouched", modLib.parseMod("+9% to Old")[1].value, 9)
equal("unknown wordings stay unknown", #modLib.parseMod("Something else"), 0)
equal("a wording the engine reads itself is left out", #result.skipped, 1)

world()
local added = { }
package.loaded["Modules.ConfigOptions"] = { { var = "exposed", tooltip = "This applies -20% to it", apply = function(_, list) list[#list + 1] = { value = 20 } end } }
local function again(changes)
	changes.title, changes.about = "Test", "Test"
	package.loaded["overlay"], package.loaded["changes.test"] = nil, function() return changes end
	return require("overlay").install("test")
end
again({ { about = "a", option = "exposed", was = 20, value = 30 } })
package.loaded["Modules.ConfigOptions"][1].apply(true, added, { })
equal("a switch on the Config tab gets another amount", added[1].value, 30)
result = again({ { about = "a", option = "exposed", was = 20, value = 30 } })
equal("but only once", #result.skipped, 1)
package.loaded["Modules.ConfigOptions"] = nil

package.loaded["overlay"] = nil
world()
equal("without a variant nothing is loaded", require("overlay").install("").name, nil)
print(failed == 0 and "all good" or failed .. " failed")
os.exit(failed == 0 and 0 or 1)
