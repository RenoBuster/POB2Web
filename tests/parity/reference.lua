-- Reference run: loads a build with nothing but upstream's own HeadlessWrapper and prints the
-- numbers it computes. tests/parity/compare.py checks that the web version reports the same.
--   cd src && luajit ../web/tests/parity/reference.lua <build.xml>
local path = arg[1]
arg = { }
local realPrint = print
print = function() end
dofile("HeadlessWrapper.lua")
local file = assert(io.open(path, "r"))
local xml = file:read("*a")
file:close()
-- The same call upstream's helper makes, plus the "convert to the current version" flag the
-- web version always sets.
__mainObject__.main:SetMode("BUILD", false, "reference", xml, true)
runCallback("OnFrame")
build.buildFlag = true
runCallback("OnFrame")
local out = { }
for key, value in pairs(build.calcsTab.mainOutput) do
	if type(value) == "number" and value == value and value ~= math.huge and value ~= -math.huge then
		out[#out + 1] = string.format("%s\t%.17g", key, value)
	end
end
table.sort(out)
realPrint(table.concat(out, "\n"))
