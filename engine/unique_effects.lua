-- What the original engine leaves out of unique items, and what can be said about it honestly.
--
-- The engine reads most lines of a unique. A line counts for nothing in two cases: it does not know the
-- wording, or the line only applies in a situation that is not switched on in the Config tab. Both make
-- uniques look worse than they are. Three things are done about it here:
--
--   translate   a line the engine does not know, put into words it does know, where the meaning is clear
--   share       how much of the time a situation holds, where that follows from the build itself
--               (how often it crits, ignites, shocks)
--   released    the modifiers of a line without the situation they ask for, to see what it is worth then
--
-- Nothing is changed in the engine, and nothing here goes into Path of Building's own numbers. It is used
-- by api/uniques.lua to measure the lines of one item, and the result is always shown next to the
-- original number. What cannot be put into a number is said to be missing, not guessed.
local M = { }

-- "Recently" is the past 4 seconds (the game's own glossary; Path of Building uses the same).
local RECENTLY = 4

local function number(value) return type(value) == "number" and value == value and value or 0 end

-- How many hits land in so many seconds.
local function hitsIn(output, seconds)
	return number(output.HitSpeed or output.Speed) * number(output.HitChance or 100) / 100 * seconds
end

-- Chance that something with this chance per hit has happened at least once in that time.
local function atLeastOnce(output, chance, seconds)
	local hits = hitsIn(output, seconds)
	if hits <= 0 or chance <= 0 then return 0 end
	return 1 - (1 - math.min(chance, 100) / 100) ^ hits
end

-- Situations that follow from the build. Everything else depends on the person and the fight.
local SHARES = {
	CritRecently = { share = function(output) return atLeastOnce(output, number(output.CritChance), RECENTLY) end, text = "a critical hit in the past 4 seconds, from your critical hit chance and speed" },
}
local ENEMY_SHARES = { }
for condition, stat in pairs({ Ignited = "Ignite", Shocked = "Shock", Poisoned = "Poison", Bleeding = "Bleed" }) do
	ENEMY_SHARES[condition] = {
		share = function(output) return atLeastOnce(output, number(output[stat .. "Chance"]), number(output[stat .. "Duration"])) end,
		text = "the enemy is " .. condition .. ", from your chance, speed and duration",
	}
end

-- Ailments of the first game. The engine still has options for them, but nothing in this game inflicts them.
for _, condition in ipairs({ "Scorched", "Brittle", "Sapped" }) do
	ENEMY_SHARES[condition] = { share = function() return 0 end }
end

-- Share of the time and where it comes from, or nothing if it does not follow from the build.
-- `onEnemy` tells whether the condition is asked of the enemy.
function M.share(tag, onEnemy, output)
	local entry = (onEnemy and ENEMY_SHARES or SHARES)[tag.var or ""]
	if not entry then return nil end
	local share = entry.share(output)
	if tag.neg then share = 1 - share end
	return share, entry.text
end

-- ---------------------------------------------------------------- lines the engine does not know

local function mainSkill()
	local env = build.calcsTab.mainEnv
	local skill = env and env.player and env.player.mainSkill
	return skill and skill.activeEffect and skill.activeEffect.grantedEffect, skill
end

local INTIMIDATE = "Nearby Enemies are Intimidated"

-- Each entry: the wording, and what it becomes. `lines` are read by the engine's own parser. `share` is the
-- part of the time, 1 if there is none; `situation` says that it depends on the fight instead.
-- `exact` = false marks a translation that leaves something out, and `note` says what.
M.translations = {
	{ -- Rathpith Globe. The line before it ("3% increased Spell Critical Hit Chance per 100 maximum Life") is known.
		pattern = "^Non%-Channelling Skills deal ([%d%.]+)%% increased Spell Damage per 100 maximum Life$",
		make = function(value)
			return { lines = { value .. "% increased Spell Damage per 100 maximum Life" }, tag = { type = "SkillType", skillType = SkillType.Channel, neg = true } }
		end,
	},
	{ -- Keeper of the Arc: 5 seconds this, then 5 seconds less damage over time.
		pattern = "^Take ([%d%.]+)%% less Damage from Hits$", after = "^Alternating every",
		make = function(value)
			return { lines = { value .. "% less Damage taken from Hits" }, share = 0.5, why = "half of the time, because it alternates", note = "The other half, less Damage over time, is counted by the original all the time." }
		end,
	},
	{ -- Twisted Empyrean
		pattern = "^Convert ([%d%.]+)%% of Fire Damage with Mace Skills to Cold Damage$",
		make = function(value)
			local effect = mainSkill()
			local weapons = effect and effect.weaponTypes or { }
			if not (weapons["One Hand Mace"] or weapons["Two Hand Mace"]) then return { nothing = "Your main skill is not a Mace skill." } end
			return { lines = { value .. "% of Fire Damage Converted to Cold Damage" } }
		end,
	},
	{ -- Blackheart
		pattern = "^([%d%.]+)%% chance to Intimidate Enemies for ([%d%.]+) seconds on Hit$",
		make = function(chance, seconds, output)
			return { lines = { INTIMIDATE }, share = atLeastOnce(output, tonumber(chance), tonumber(seconds)), why = "the share of the time the enemy is Intimidated, from your speed and hit chance" }
		end,
	},
	-- Kaom's Heart, Wulfsbane
	{ pattern = "^Intimidate enemies when they Hit you$", make = function() return { lines = { INTIMIDATE }, situation = "after the enemy has hit you" } end },
	{ pattern = "^Intimidate Enemies on Block for [%d%.]+ seconds$", make = function() return { lines = { INTIMIDATE }, situation = "after you have blocked" } end },
	{ -- Veilpiercer
		pattern = "^([%d%.]+)%% increased Damage with Hits against targets in your Presence$",
		make = function(value) return { lines = { value .. "% increased Damage with Hits" }, situation = "while the enemy is in your Presence" } end,
	},
	{ -- The Dark Defiler
		pattern = "^Gain ([%d%.]+)%% of Damage as Chaos Damage per Undead Minion$",
		make = function(value, _, count)
			if count < 1 then return { nothing = "There is no Undead minion in this build." } end
			return { lines = { ("Gain %g%% of Damage as Extra Chaos Damage"):format(value * count) }, why = count .. " Undead minions in this build" }
		end,
	},
}

-- Words for a few lines that no number fits, so that nobody has to wonder.
M.remarks = {
	{ "reduced Critical Spell Damage Bonus per Critical Hit", "A drawback that grows the more often you crit. The lucky critical hits that make up for it are not calculated either." },
	{ "^Alternating every", "Belongs to the lines below it." },
	{ "^Rolls only the minimum or maximum Damage value", "The average damage stays the same." },
	{ "you gain its Modifiers for", "Very strong against groups with rare monsters, nothing against a lone boss." },
	{ "to Allies in your Presence", "Helps your allies, not you." },
	{ "Allies in your Presence", "Helps your allies and minions." },
	{ "Rarity of Items", "Loot, not power." },
	{ "Quantity of Gold", "Loot, not power." },
	{ "Experience gain", "Levels, not power." },
}

-- What a line becomes. `before` is the line above it, `undead` counts the Undead minions of the build.
function M.translate(line, before, output, undead)
	for _, entry in ipairs(M.translations) do
		local found = { line:match(entry.pattern) }
		if found[1] and (not entry.after or (before or ""):match(entry.after)) then
			-- Patterns without a capture give the whole line.
			if not entry.pattern:find("(", 1, true) then found = { } end
			local a, b = found[1], found[2]
			local made
			if b then made = entry.make(a, b, output, undead) elseif a then made = entry.make(a, output, undead) else made = entry.make(output, undead) end
			if made.lines then
				made.mods = { }
				for _, text in ipairs(made.lines) do
					local mods, extra = modLib.parseMod(text)
					if not mods or extra then return nil end -- an engine that no longer knows these words
					for _, mod in ipairs(mods) do
						mod = copyTable(mod)
						if made.tag then table.insert(mod, copyTable(made.tag)) end
						table.insert(made.mods, mod)
					end
				end
			end
			return made
		end
	end
end

function M.remark(line)
	for _, entry in ipairs(M.remarks) do if line:find(entry[1]) then return entry[2] ~= "" and entry[2] or nil end end
end

-- ---------------------------------------------------------------- modifiers

-- Modifiers with only a part of their value. A switch cannot be on for a part of the time: for Intimidated
-- its effect is put in directly, any other is on if it is on more than half of the time.
function M.scaled(mods, share)
	if share >= 1 then return mods end
	local out = { }
	for _, mod in ipairs(mods) do
		local copy = copyTable(mod)
		local inner = type(copy.value) == "table" and copy.value.mod
		if inner and inner.name == "Condition:Intimidated" then
			-- "10% increased damage taken and 10% reduced damage dealt", as in the engine's CalcSetup.
			local dealt = copyTable(copy)
			copy.value.mod = modLib.createMod("DamageTaken", "INC", 10 * share, copy.source)
			dealt.value.mod = modLib.createMod("Damage", "INC", -10 * share, copy.source)
			out[#out + 1] = copy
			out[#out + 1] = dealt
		elseif inner and type(inner.value) == "number" then
			inner.value = inner.value * share
			out[#out + 1] = copy
		elseif type(copy.value) == "number" then
			copy.value = copy.value * share
			out[#out + 1] = copy
		elseif share > 0.5 then
			out[#out + 1] = copy
		end
	end
	return out
end

-- Visits every condition of a modifier, also those of the modifier it puts on the enemy.
local function walk(mod, visit, onEnemy)
	for index = #mod, 1, -1 do
		local tag = mod[index]
		visit(mod, index, onEnemy or tag.actor == "enemy")
	end
	if type(mod.value) == "table" and type(mod.value.mod) == "table" then walk(mod.value.mod, visit, onEnemy or mod.name == "EnemyModifier") end
end

-- The situations one modifier asks for, as { tag, onEnemy }. `isSituation(tag, onEnemy)` decides what is one.
function M.situations(mod, isSituation)
	local out = { }
	walk(mod, function(owner, index, onEnemy)
		if isSituation(owner[index], onEnemy) then out[#out + 1] = { tag = owner[index], onEnemy = onEnemy } end
	end)
	return out
end

-- The same modifier without asking for a situation.
function M.released(mod, isSituation)
	local copy = copyTable(mod)
	walk(copy, function(owner, index, onEnemy) if isSituation(owner[index], onEnemy) then table.remove(owner, index) end end)
	return copy
end

return M
