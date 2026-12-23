-- Variant "notes": the released version 0.27.0 with the numbers of patch 1.0.1, entered by hand from
-- its patch notes (23 December 2026). The developers' unreleased data is not used.
--
-- Covers values of existing skills, support gems, passives, item modifiers and item bases. It cannot
-- cover what the patch notes only describe: new gems, new items, new passives and connections, new
-- behaviour of skills, and changes without a number. Where the patch notes give an approximate
-- number ("about 33%"), that number is used and the description says so.
--
-- Every entry names the old value as it is in 0.27.0. Once a release has the new data, the entry
-- finds its old value no longer and drops out by itself.
return function(make)
	local mod = make.mod
	local list = {
		title = "Release with patch 1.0.1",
		about = "The released version 0.27.0 with the numbers of patch 1.0.1 to existing skills, support gems, passives and item modifiers, entered from the patch notes. New gems, new items and new passives are missing.",
	}
	local function add(about, what, change)
		change.about, change.what, change.source = about, what, "notes"
		list[#list + 1] = change
	end
	local function nameOf(id) return data.skills[id] and data.skills[id].name or id end

	-- ------------------------------------------------------------ skills
	for _, entry in ipairs({
		{ "FragmentationRoundsPlayer", 47, 0.10 }, { "IceShardsPlayer", 9, 0.33 }, { "RapidShotPlayer", 10, 0.50 },
		{ "GalvanicRoundsPlayer", 18, 0.62 }, { "ArmourPiercingBoltsPlayer", 17, 0.59 }, { "ShockburstShardsPlayer", 44, 0.20 },
	}) do
		add(nameOf(entry[1]), string.format("Mana cost about %d%% lower", entry[3] * 100), { skill = entry[1], level = "cost.Mana", points = { { 20, entry[2], entry[2] * (1 - entry[3]) } }, round = true })
	end
	add("Streamlined Rounds", "No longer raises the mana cost (was 120%)", { skill = "SupportStreamlinedRoundsPlayer", remove = { "manaMultiplier" } })
	for id, effect in pairs(data.skills) do
		if tostring(effect.description):find("Molten Fissure", 1, true) then
			for _, set in ipairs(effect.statSets or { }) do
				for _, pair in ipairs(set.constantStats or { }) do
					if pair[1] == "active_skill_aftershock_damage_+%_final" and pair[2] == -70 then
						add(effect.name, "Aftershocks deal 40% less damage (was 70% less)", { skill = id, set = set.label, const = "active_skill_aftershock_damage_+%_final", was = -70, value = -40 })
					end
				end
			end
		end
	end
	add("Cyclone", "About 28% more base damage", { skill = "CyclonePlayer", level = "baseMultiplier", points = { { 1, 0.18, 0.18 * 1.28 }, { 20, 0.56, 0.56 * 1.28 } } })
	add("Fire Trap", "160% to 449% of attack damage at gem levels 5 to 20 (was 158% to 398%)", { skill = "FireTrapPlayer", level = "baseMultiplier", points = { { 5, 1.58, 1.60 }, { 20, 3.98, 4.49 } } })
	add("Poison Trap", "The explosion has 100% more Flammability Magnitude", { skill = "PoisonTrapPlayer", set = "Explosion", const = "active_skill_ignite_chance_+%_final", value = 100 })
	add("Multitrap", "2 additional traps (was 1)", { skill = "SupportMultiTrapPlayer", const = "base_number_of_additional_traps_to_attempt_to_throw", was = 1, value = 2 })
	add("Multitrap", "20% less damage (was 30% less)", { skill = "SupportMultiTrapPlayer", const = "support_clustertrap_damage_+%_final", was = -30, value = -20 })
	add("Contingency Plan", "2 additional traps (was 1)", { skill = "ContingencyPlanPlayer", const = "contingency_plan_additional_traps_to_attempt_to_throw", was = 1, value = 2 })
	add("Backstab of Shadow Extraction", "197% to 374% of attack damage at gem levels 7 to 20 (was 147% to 281%)", { skill = "ShadowExtractionBackstabPlayer", level = "baseMultiplier", points = { { 7, 1.47, 1.97 }, { 20, 2.81, 3.74 } } })
	for _, id in ipairs({ "TriggeredBladePillarPlayer", "TriggeredBladePillarOnHitPlayer", "WeaponmasterTriggeredBladePillarPlayer", "TriggeredBuriedBladeFromFrenzyChargePlayer" }) do
		add(nameOf(id), "Up to 12 Buried Blades (was 10)", { skill = id, const = "base_maximum_number_of_blade_pillars_allowed", was = 10, value = 12 })
	end
	add("Intimidate", "7 shockwaves at gem level 20 (was 5 at every level; the value of level 20 is used for all levels)", { skill = "IntimidatePlayer", const = "insulting_cry_max_triggered_shockwaves_per_action", was = 5, value = 7 })
	add("Worldcutter", "15% more damage", { skill = "WorldcutterPlayer", level = "baseMultiplier", points = { { 1, 0.8, 0.92 }, { 20, 2.9, 3.335 } } })
	add("Worldcutter", "The Blood Pools of Blood-Enhanced deal 40% more damage", { skill = "WorldcutterPlayer", set = "Blood-Enhanced", stat = "base_physical_damage_to_deal_per_minute", points = { { 1, 130, 182 }, { 20, 7580, 10612 } } })
	for _, id in ipairs({ "MeleeSwordSwordPlayer", "MeleeSwordShieldPlayer" }) do
		add("Sword Slash", "Sand Disks reach 91% damage effectiveness at gem level 20 (was 78%, level 1 unchanged)", { skill = id, set = "Sand Disk", level = "baseMultiplier", points = { { 1, 0.25, 0.25 }, { 20, 0.78, 0.91 } } })
	end
	add("Living Bomb", "Quality gives 30% more Ignite Magnitude at 20% (was 20% more Flammability Magnitude)", { skill = "LivingBombPlayer", quality = { "active_skill_ignite_effect_+%_final", 1.5 }, was = { "active_skill_ignite_chance_+%_final", 1 } })
	for _, set in ipairs({ "Extraction", "Blades", "Enhanced Blades" }) do
		add("Blade Vortex", "35% less movement speed while channelling (was 70%)", { skill = "BladeVortexPlayer", set = set, const = "movement_speed_+%_final_while_performing_action", was = -70, value = -35 })
	end
	for _, set in ipairs({ "Blades", "Enhanced Blades" }) do
		add("Blade Vortex", "Blades last 85% longer against Normal and Magic enemies (was 65%)", { skill = "BladeVortexPlayer", set = set, const = "blade_vortex_blade_hits_vs_normal_and_magic_monsters_use_+%_durability", was = -65, value = -85 })
		add("Blade Vortex", "Each blade lasts one more hit", { skill = "BladeVortexPlayer", set = set, stat = "blade_vortex_maximum_number_of_hits_per_blade", points = { { 1, 5, 6 }, { 20, 8, 9 } }, whole = true })
	end

	-- ------------------------------------------------------------ passives
	add("Adaptive Skin", "+2% to Maximum Resistances (was +1%)", { passive = 43250, was = "+1% to Maximum Resistances of each Elemental Damage Type you have been Hit with Recently", value = "+2% to Maximum Resistances of each Elemental Damage Type you have been Hit with Recently" })
	add("Burnout", "Also +1 to Level of all Fire Skills", { passive = 35324, after = "Ignites you inflict deal Damage 15% faster", value = "+1 to Level of all Fire Skills" })
	add("Firestarter", "Enemies Ignited by you have -15% to Fire Resistance (was -5%)", { passive = 54911, was = "Enemies Ignited by you have -5% to Fire Resistance", value = "Enemies Ignited by you have -15% to Fire Resistance" })
	for _, entry in ipairs({ { 62963, "Flamewalker", "Fire", "40% reduced Magnitude of Ignite on you" }, { 48699, "Frostwalker", "Cold", "40% reduced Effect of Chill on you" }, { 13515, "Stormwalker", "Lightning", "40% reduced effect of Shock on you" } }) do
		add(entry[2], "Also a smaller movement speed penalty from " .. entry[3] .. " Skills", { passive = entry[1], after = entry[4], value = "5% reduced Movement Speed Penalty from using " .. entry[3] .. " Skills while moving" })
	end
	add("Potent Incantation", "25% increased Spell Damage (was 30%)", { passive = 19125, was = "30% increased Spell Damage", value = "25% increased Spell Damage" })
	add("Potent Incantation", "No longer reduces Cast Speed", { passive = 19125, was = "5% reduced Cast Speed" })
	add("Potent Incantation", "Also cheaper Spells on Low Mana", { passive = 19125, after = "25% increased Spell Damage", value = "25% increased Mana Cost Efficiency of Spells while on Low Mana" })
	local entwined = "Non-Keystone Passive Skills in Very Large Radius of allocated Keystone Passive Skills can be allocated without being connected to your tree"
	add("Entwined Realities", "Very Large radius (was Medium)", { line = "^Non%-Keystone Passive Skills in Very Large Radius of allocated Keystone Passive Skills can be allocated without being connected to your tree$", example = entwined,
		like = function() return { mod("AllocateFromNodeRadius", "LIST", { from = "Keystone", radiusIndex = 4, to = { "Notable", "Normal" } }) } end })
	add("Entwined Realities", "Very Large radius (was Medium)", { passive = 32905, was = "Non-Keystone Passive Skills in Medium Radius of allocated Keystone Passive Skills can be allocated without being connected to your tree", value = entwined })

	-- ------------------------------------------------------------ item modifiers (existing items change with a Divine Orb)
	for _, entry in ipairs({
		{ "FireDamagePercent", "Fire", { "(8-12)", "(12-14)" }, { "(13-17)", "(15-18)" }, { "(18-22)", "(19-23)" }, { "(23-28)", "(24-28)" } },
		{ "ColdDamagePercent", "Cold", { "(8-12)", "(12-14)" }, { "(13-17)", "(15-18)" }, { "(18-22)", "(19-23)" }, { "(23-28)", "(24-28)" } },
		{ "LightningDamagePercent", "Lightning", { "(8-12)", "(12-14)" }, { "(13-17)", "(15-18)" }, { "(18-22)", "(19-23)" }, { "(23-28)", "(24-28)" } },
		{ "ChaosDamagePercent", "Chaos", { "(8-12)", "(12-14)" }, { "(13-17)", "(15-18)" }, { "(18-22)", "(19-23)" }, { "(23-28)", "(24-28)" } },
	}) do
		for tier = 1, 4 do
			local was, value = entry[2 + tier][1], entry[2 + tier][2]
			add("Ring modifier " .. entry[1] .. tier, value .. "% increased " .. entry[2] .. " Damage (was " .. was .. "%)", { affix = entry[1] .. tier, was = was .. "% increased " .. entry[2] .. " Damage", value = value .. "% increased " .. entry[2] .. " Damage" })
		end
	end
	for tier, range in ipairs({ { "(9-14)", "(14-18)" }, { "(15-20)", "(19-23)" }, { "(21-26)", "(24-28)" }, { "(27-32)", "(29-34)" }, { "(33-38)", "(35-41)" }, { "(39-45)", "(42-48)" } }) do
		add("Amulet modifier SpellDamage" .. tier, range[2] .. "% increased Spell Damage (was " .. range[1] .. "%)", { affix = "SpellDamage" .. tier, was = range[1] .. "% increased Spell Damage", value = range[2] .. "% increased Spell Damage" })
	end

	-- ------------------------------------------------------------ item bases (the list is keyed by the game's ids)
	local keys = { }
	for key, base in pairs(data.itemBases) do
		if base.name == "Runeforged Exquisite Vest" then
			add(base.name, "340 Evasion (was 187)", { base = key, path = { "armour" }, field = "Evasion", was = 187, value = 340 })
			add(base.name, "No Energy Shield (was 58, a bug)", { base = key, path = { "armour" }, field = "EnergyShield", was = 58, value = nil })
		end
		if base.type == "Body Armour" and base.req and base.req.level == 54 then keys[#keys + 1] = key end
	end
	table.sort(keys)
	for _, key in ipairs(keys) do
		for _, attribute in ipairs({ "str", "dex", "int" }) do
			local was = data.itemBases[key].req[attribute]
			if was then
				add(data.itemBases[key].name, "About 8% lower attribute requirement", { base = key, path = { "req" }, field = attribute, was = was, value = math.floor(was * 0.92 + 0.5) })
			end
		end
	end
	return list
end
