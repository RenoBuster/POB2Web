-- Checks the plant-and-trigger arithmetic against cases that can be worked out by hand.
-- Run: luajit plant_trigger_test.lua <folder of engine/model>
package.path = (arg[1] or "../../engine/model") .. "/?.lua;" .. package.path
local model = require("plant_trigger")

local failed = 0
local function near(name, got, want, tolerance)
	local ok = math.abs(got - want) <= (tolerance or 0.02) * math.max(math.abs(want), 1)
	print(string.format("%s %s: %.4f (expected %.4f)", ok and "ok  " or "FAIL", name, got, want))
	if not ok then failed = failed + 1 end
end

local function case(changes)
	local p = { plantTime = 1, triggerTime = 1, perPlant = 1, limit = 10, charges = 8, duration = 20, delay = 0.1, reach = 8, landingHits = 1, landingDamage = 100, burstDamage = 100, triggerDamage = 0 }
	for key, value in pairs(changes or { }) do p[key] = value end
	return p
end

-- One planted, one shot, forever. Each object is worth 1 landing hit and 8 bursts, and one shot
-- can set off 8, so nothing is wasted: 9 hits every 2 seconds.
near("alternating uses every charge", model.simulate(case(), 1, 1).dps, 900 / 2)

-- A single charge and unlimited reach: plant 3, set off all 3 with one shot. 3 landings + 3 bursts in 4 s.
near("clouds, three then one", model.simulate(case({ charges = 1, reach = math.huge, limit = 6 }), 3, 1).dps, 600 / 4)

-- The limit: planting 4 with room for 2 leaves 2 to set off. 4 landings + 2 bursts in 5 s.
near("limit drops the oldest", model.simulate(case({ charges = 1, reach = math.huge, limit = 2 }), 4, 1).dps, 600 / 5)

-- Duration: an object that lasts 1.5 s is gone before the second shot (2 s after planting).
near("objects expire", model.simulate(case({ duration = 1.5 }), 1, 2).burstsPerSecond, 1 / 3)

-- Delay: a busy object cannot be set off again. With 3.5 s of delay every fourth shot works.
near("busy objects wait", model.simulate(case({ delay = 3.5, charges = 1000, duration = 1000, limit = 1 }), 1, 400).burstsPerSecond, 0.25, 0.03)

-- Reach: 10 objects with plenty of charges, 4 per shot.
near("reach caps each shot", model.simulate(case({ charges = 100000, duration = 100000, reach = 4 }), 10, 200).burstsPerSecond, 4 * 200 / 210)

-- Fractions average out: 1.5 objects per use.
near("fractional objects per use", model.simulate(case({ perPlant = 1.5, charges = 1, reach = math.huge }), 2, 1).burstsPerSecond, 3 / 3)

-- Misses scale hits of the objects, not the shot itself.
local full, half = model.simulate(case({ triggerDamage = 50 }), 1, 1), model.simulate(case({ triggerDamage = 50, hitShare = 0.5 }), 1, 1)
near("half the bursts miss", half.dps - half.triggerDPS, (full.dps - full.triggerDPS) / 2)
near("the shot itself still counts", half.triggerDPS, 25)

-- The shares add up, and the search never returns less than it promises.
local p = case({ plantTime = 0.45, triggerTime = 0.33, triggerDamage = 900, burstDamage = 700, landingDamage = 700 })
local chosen, best = model.best(p)
near("shares add up", chosen.landingDPS + chosen.burstDPS + chosen.triggerDPS, chosen.dps, 1e-9)
near("chosen rotation is within 2% of the best", math.max(chosen.dps, best.dps * 0.98), chosen.dps, 1e-9)
-- No rotation can beat every charge being used: upper bound per planted object.
local bound = 0
for plants = 1, 10 do
	for triggers = 1, 12 do
		bound = math.max(bound, (plants * 700 * 9 + triggers * 900) / (plants * 0.45 + triggers * 0.33))
	end
end
near("stays below the theoretical bound", math.min(best.dps, bound), best.dps, 1e-9)

local clock = os.clock()
for _ = 1, 20 do model.best(p) end
print(string.format("one search takes %.1f ms", (os.clock() - clock) / 20 * 1000))
print(failed == 0 and "all good" or (failed .. " failed"))
os.exit(failed == 0 and 0 or 1)
