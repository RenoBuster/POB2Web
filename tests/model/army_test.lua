-- Checks the army arithmetic against cases that can be worked out by hand.
-- Run: luajit army_test.lua <folder of engine/model>
package.path = (arg[1] or "../../engine/model") .. "/?.lua;" .. package.path
local model = require("army")

local failed = 0
local function near(name, got, want)
	local ok = math.abs(got - want) <= 1e-6 * math.max(math.abs(want), 1)
	print(string.format("%s %s: %.4f (expected %.4f)", ok and "ok  " or "FAIL", name, got, want))
	if not ok then failed = failed + 1 end
end
local function rules(changes)
	local r = { perMinionCooldown = true, uses = 1, reviveTime = 8, canSacrifice = true }
	for key, value in pairs(changes or { }) do r[key] = value end
	return r
end

local archer = { basic = 10, basicRate = 0.5, cost = 30, free = 0, commands = { { kind = "cloud", label = "Gas", damage = 100, landing = 10, cooldown = 4, duration = 8 } } }
local bomber = { basic = 10, basicRate = 1, cost = 40, free = 0, sacrifice = true, commands = { { kind = "detonate", label = "Demise", damage = 40, cooldown = 3 } } }
local fighter = { basic = 20, basicRate = 1, cost = 20, free = 2, near = true }
local mage = { basic = 10, basicRate = 1, cost = 40, free = 0, commands = { { kind = "armour", label = "Armour", cooldown = 6 } } }
local brute = { basic = 50, basicRate = 0.5, cost = 50, free = 0, near = true, commands = { { kind = "roar", label = "Roar", damage = 60, cooldown = 3 } } }

-- Nothing but ordinary attacks.
near("attacks add up", model.evaluate({ fighter }, { 5 }, rules()).dps, 100)

-- Two archers, the player detonates: 2 clouds every 4 s = 0.5/s, worth 110 each, minus the attack
-- each archer skips (10). One use in 8 s goes into the detonation.
near("clouds, detonated by the player", model.evaluate({ archer }, { 2 }, rules({ playerDetonates = true })).dps, 2 * 5 + 0.5 * 110 - 0.5 * 10)

-- Without anything that detonates, clouds are worth nothing.
near("clouds without a detonator", model.evaluate({ archer }, { 2 }, rules()).dps, 10)

-- Eight archers could do 2 per second, but the player only manages 1 use per second: 0.125 for the
-- detonation, 0.875 clouds.
near("the player's time is the limit", model.evaluate({ archer }, { 8 }, rules({ playerDetonates = true })).dps, 8 * 5 + 0.875 * 100)

-- A bomber sets off the clouds: one detonation in 8 s does 40 and costs one minion for 8 s.
near("a sacrificed minion is missing", model.evaluate({ archer, bomber }, { 2, 1 }, rules()).dps, 10 + 10 + 0.5 * 100 + 0.125 * 40 - 10)

-- One cooldown for all archers together instead of one each.
near("shared cooldown", model.evaluate({ archer }, { 8 }, rules({ playerDetonates = true, perMinionCooldown = false })).dps, 40 + 0.25 * 100)

-- Armour and roar: 5 fighters + 1 brute next to the target = 6 explosions of 60. One mage armours
-- every 6 s. Each round costs the attack of the mage (10) and of the brute (50).
near("roar consumes armour", model.evaluate({ fighter, mage, brute }, { 5, 1, 1 }, rules()).dps, 100 + 10 + 25 + (6 * 60 - 60) / 6)

-- Half the explosions miss.
near("half miss", model.evaluate({ fighter, mage, brute }, { 5, 1, 1 }, rules({ share = 0.5 })).dps, 135 + (180 - 60) / 6)

-- "10% more for each different type": two kinds, one of them carries the bonus.
do
	local a = { basic = 10, basicRate = 1, cost = 10, free = 0, kindred = true, perType = 10 }
	local b = { basic = 20, basicRate = 1, cost = 10, free = 0, kindred = true }
	near("bonus per type", model.evaluate({ a, b }, { 3, 1 }, rules()).dps, 3 * 10 * 1.2 + 20)
	near("a type that is not there does not count", model.evaluate({ a, b }, { 3, 0 }, rules()).dps, 3 * 10 * 1.1)
end

-- Spirit: the first two fighters are free.
near("free minions cost nothing", model.spirit({ fighter, archer }, { 5, 2 }), 3 * 20 + 60)

-- The planner finds what trying every army by hand would find.
local units, budget = { archer, bomber, fighter, mage, brute }, 260
local plan = model.plan(units, budget, rules())
local best = 0
for a = 0, 8 do for b = 0, 6 do for c = 0, 15 do for d = 0, 6 do for e = 0, 5 do
	local counts = { a, b, c, d, e }
	if model.spirit(units, counts) <= budget then best = math.max(best, model.evaluate(units, counts, rules()).dps) end
end end end end end
near("planner matches brute force", plan.result.dps, best)
-- Adjusting an army that is already good stays within the budget and never makes it worse.
local smaller = model.plan(units, 180, rules())
local more, less = model.fill(units, smaller.counts, budget, rules()), model.fill(units, plan.counts, 180, rules())
near("more Spirit does not make it worse", math.max(more.dps, smaller.result.dps), more.dps)
near("less Spirit is respected", math.max(less.spirit, 180), 180)

-- The quick way for what-ifs is as good as the planner when there are few armies.
near("quick search finds the best of few armies", model.quick({ archer, bomber, mage }, { 1, 1, 1 }, 260, rules()).dps, model.plan({ archer, bomber, mage }, 260, rules()).result.dps)

-- Grenadiers: their own attacks set off gas clouds, and only one grenade of a throw may hit.
do
	local guard = { basic = 10, basicRate = 1, extra = 300, extraOne = 100, detonates = 0.5, cost = 50, free = 0 }
	local alone = model.evaluate({ guard }, { 2 }, rules())
	near("grenadiers alone", alone.dps, 2 * (10 + 300))
	near("only one grenade hits", model.evaluate({ guard }, { 2 }, rules({ onePiece = true })).dps, 2 * (10 + 100))
	local both = model.evaluate({ guard, archer }, { 4, 1 }, rules())
	near("they set off clouds without a command for it", both.armyDetonates and 1 or 0, 1)
end

-- A minion without a price comes only as often as it is free, also next to others that cost something.
do
	local gift = { basic = 5, basicRate = 1, cost = 0, free = 2, near = true }
	local filled = model.fill({ gift, archer }, { 0, 0 }, 300, rules({ playerDetonates = true }))
	near("free minions are not multiplied", filled.counts[1], 2)
	near("planner agrees with the quick adjustment", filled.dps, model.plan({ gift, archer }, 300, rules({ playerDetonates = true })).result.dps)
end

-- A plan never falls below the army there is, even if that one holds more of something than the search may add.
do
	local djinn = { basic = 500, basicRate = 1, cost = 0, free = 0 }
	near("plan keeps what is already better", model.plan({ djinn, archer }, 300, rules(), nil, { 1, 0 }).result.dps >= 500 and 1 or 0, 1)
end

-- One minion that Shocks is worth the Spirit of another that does more damage itself. Worked out by hand:
-- 1 hit per second for 8 seconds at 10% leaves 0.9^8 = 43% without a Shock, so 57% of the time 20% more.
do
	local mage = { basic = 10, basicRate = 1, cost = 40, free = 0, shocks = { { perSecond = 1, chance = 0.1, effect = 20, duration = 8 } } }
	local guard = { basic = 100, basicRate = 1, cost = 40, free = 0 }
	local factor = 1 + 0.2 * (1 - 0.9 ^ 8)
	local with = model.evaluate({ guard, mage }, { 9, 1 }, rules())
	near("Shock raises what everyone does", with.dps, 910 * factor)
	near("and says how often", with.shock.uptime, 1 - 0.9 ^ 8)
	near("a target that takes 50% more already gains less", model.evaluate({ guard, mage }, { 9, 1 }, rules({ taken = 50 })).dps, 910 * (1.5 + factor - 1) / 1.5)
	near("a target that is Shocked already gains nothing", model.evaluate({ guard, mage }, { 9, 1 }, rules({ noShock = true })).dps, 910)
	local strong = { basic = 0, basicRate = 1, cost = 40, free = 0, shocks = { { perSecond = 1, chance = 1, effect = 30, duration = 8 } } }
	near("only the strongest Shock counts", model.evaluate({ guard, mage, strong }, { 1, 1, 1 }, rules()).dps, 110 * 1.3)
	local plan = model.plan({ guard, mage }, 400, rules())
	near("the planner keeps room for it", plan.counts[2] >= 1 and plan.counts[1] >= 7 and 1 or 0, 1)
end

-- A large task is not tried out completely. It must still find what a complete search finds.
do
	local large = { }
	for i, unit in ipairs(units) do
		large[i] = { }
		for key, value in pairs(unit) do large[i][key] = value end
		large[i].cost = unit.cost / 3
	end
	local quick, _, complete = model.plan(large, 260, rules())
	local top = 0
	for d = 0, 12 do for e = 0, 10 do for a = 0, 12 do for b = 0, 3 do
		local counts = { a, b, 0, d, e }
		local left = 260 - model.spirit(large, counts)
		if left >= 0 then
			counts[3] = math.floor(left / large[3].cost + 1e-9) + 2
			top = math.max(top, model.evaluate(large, counts, rules()).dps)
		end
	end end end end
	print("complete search: " .. tostring(complete))
	near("large task finds the best as well", quick.result.dps, math.max(top, quick.result.dps))
end
print("plan: " .. table.concat(plan.counts, " / "))

print(failed == 0 and "all good" or (failed .. " failed"))
os.exit(failed == 0 and 0 or 1)
