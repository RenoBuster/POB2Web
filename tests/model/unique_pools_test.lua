-- Gifts by chance, against cases that can be worked out by hand.
--   luajit unique_pools_test.lua <folder of web/engine>
package.path = (arg[1] or "../../engine") .. "/?.lua;" .. package.path
local pools = require("unique_pools")
local failed = 0
local function near(what, got, want, tolerance)
	local ok = math.abs(got - want) <= (tolerance or 1e-6)
	print((ok and "ok   " or "FAIL ") .. what .. (ok and "" or ": " .. tostring(got) .. " instead of " .. tostring(want)))
	if not ok then failed = failed + 1 end
end

-- One entry of four that doubles the damage, one draw: a quarter of the fights, so +25% on average.
local four = { size = 4, each = 1 }
local double = { { damage = 2, survival = 1 } }
local one = pools.play(four, double, 1, 20000)
near("one draw of four", one.damage.average, 25, 1.5)
near("nothing at the bad end", one.damage.low, 0)
near("doubled at the good end", one.damage.high, 100)
near("survival stays", one.survival.average, 0)
-- Two monsters with one each: 1 - (3/4)^2 = 43.75%. The same one twice counts once.
near("two draws do not stack", pools.play(four, double, 2, 20000).damage.average, 43.75, 1.5)
near("many draws give it for sure, once", pools.play(four, double, 60, 2000).damage.average, 100, 1)
-- One monster with two different ones: 2/4.
near("two different ones at once", pools.play({ size = 4, each = 2 }, double, 1, 20000).damage.average, 50, 1.5)
-- Two effects multiply: both of two, always.
near("effects multiply", pools.play({ size = 2, each = 2 }, { { damage = 1.5, survival = 1 }, { damage = 1.2, survival = 0.5 } }, 1, 50).damage.average, 80)
near("and may cost survival", pools.play({ size = 2, each = 2 }, { { damage = 1.5, survival = 1 }, { damage = 1.2, survival = 0.5 } }, 1, 50).survival.average, -50)
near("the same question, the same answer", pools.play(four, double, 3).damage.average, pools.play(four, double, 3).damage.average)
for name, pool in pairs({ monster = pools.monster, shrine = pools.shrine }) do
	near(name .. ": not more entries than the list has", math.max(#pool.list - pool.size, 0), 0)
end
os.exit(failed == 0 and 0 or 1)
