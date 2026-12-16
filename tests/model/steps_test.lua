-- luajit tests/model/steps_test.lua engine/model
package.path = (arg[1] or "engine/model") .. "/?.lua;" .. package.path
local steps = require("steps")
local failed = 0
local function is(what, got, expected)
	if got == expected then print("ok    " .. what) else failed = failed + 1 print("WRONG " .. what .. ": " .. tostring(got) .. " instead of " .. tostring(expected)) end
end

--  start - 1 - 2 - 3(A)      4 hangs on 1, 6 closes a ring with 5
--              1 - 4(B)
--              2 - 5 - 6 - 3
local function tree()
	local nodes = {
		[1] = { links = { 0, 2, 4 } }, [2] = { links = { 1, 3, 5 } }, [3] = { links = { 2, 6 }, target = true },
		[4] = { links = { 1 }, target = true }, [5] = { links = { 2, 6 } }, [6] = { links = { 5, 3 } },
	}
	steps.targets(nodes)
	return nodes
end
local worth = { [3] = 30, [4] = 8 }
local function value(taken)
	local sum = 0
	for id in pairs(taken) do sum = sum + (worth[id] or 0) end
	return sum
end
local function run(measure)
	local nodes, taken, order = tree(), { }, { }
	for _ = 1, 10 do
		local path = steps.next(nodes, taken, { 1 }, measure)
		if not path then break end
		for _, id in ipairs(path) do taken[id] = true order[#order + 1] = id end
	end
	return table.concat(order, " ")
end
is("the better way per point first (30 for 3 points, then 8 for 1), the ring last", run(value), "1 2 3 4 5 6")
worth = { [3] = 12, [4] = 10 }
is("a short way wins if it pays more per point", run(value), "1 4 2 3 5 6")
is("without a measure the nearest target comes first", run(nil), "1 4 2 3 5 6")
is("no way when everything is taken", steps.next(tree(), { true, true, true, true, true, true }, { 1 }, value), nil)

local quests = { { level = 10, points = 2 }, { level = 12, points = 2 } }
is("the first point comes with level 2", steps.levelOfPoint(1, quests), 2)
is("the eighth point with level 9", steps.levelOfPoint(8, quests), 9)
is("at level 10 there are three more at once", steps.levelOfPoint(11, quests), 10)
is("the twelfth with level 11", steps.levelOfPoint(12, quests), 11)
is("the last ones by level 100", steps.levelOfPoint(500, quests), 100)

is("quests have given three points at level 12", steps.levelOfQuestPoint(3, quests), 12)

local joined = steps.join({ { key = "a", from = 1, to = 13 }, { key = "b", from = 14, to = 42 }, { key = "a", from = 14, to = 42 }, { key = "a", from = 60, to = 100 } })
is("what stays is one entry", #joined, 3)
is("from its first level", joined[1].from, 1)
is("to its last", joined[1].to, 42)
is("after a gap it is a new one", joined[3].from, 60)
print(failed == 0 and "all good" or failed .. " wrong")
os.exit(failed == 0 and 0 or 1)
