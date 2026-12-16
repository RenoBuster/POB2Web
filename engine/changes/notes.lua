-- Variant "notes": the released version with the changes of patch 1.0.0 put in by hand and by script
-- from the patch notes. The developers' unreleased data is not used.
--
-- Covers existing skills, support gems and minions. It cannot cover what the patch notes only
-- announce without numbers: new gems, new item bases, new unique items, rolls of item modifiers.
return function(make)
	local mod, flag = make.mod, make.flag
	local list = {
		title = "Release with patch notes",
		about = "The released version with the changes of patch 1.0 to existing skills and support gems, entered from the patch notes. New gems and new items are missing.",
	}
	local function add(about, what, change)
		change.about, change.what, change.source = about, what, "notes"
		list[#list + 1] = change
	end

	for _, change in ipairs(require("changes.notes_data")) do
		change.source = "notes"
		change.what = change.what or (change.const or change.stat or change.level or change.field or "value") .. " changed"
		list[#list + 1] = change
	end

	-- ------------------------------------------------------------ Added Attack Time, and what it replaces
	data.skillStatMap["web_added_attack_time_ms"] = { mod("Speed", "BASE", nil, ModFlag.Attack), div = 1000 }
	for _, entry in ipairs(require("changes.attack_time")) do
		local name = data.skills[entry[1]] and data.skills[entry[1]].name or entry[1]
		for _, set in ipairs(data.skills[entry[1]] and data.skills[entry[1]].statSets or { }) do
			for _, pair in ipairs(set.constantStats or { }) do
				if pair[1] == "total_attack_time_+_ms" then
					add(name, "Total Attack Time removed", { skill = entry[1], set = set.label, drop = "total_attack_time_+_ms" })
					break
				end
			end
		end
		add(name, entry[2] .. " seconds Added Attack Time", { skill = entry[1], const = "web_added_attack_time_ms", value = entry[2] * 1000 })
	end
	for _, id in ipairs({ "WhirlingAssaultPlayer" }) do add("Whirling Assault", "Attack speed penalty removed", { skill = id, remove = { "attackSpeedMultiplier" } }) end
	for _, id in ipairs({ "CometPlayer", "LightningConduitPlayer", "SkyfallPlayer", "HisFoulEmergencePlayer" }) do
		add(data.skills[id] and data.skills[id].name or id, "No longer has +1 second to Total Cast Time", { skill = id, drop = "total_cast_time_+_ms" })
	end
	add("His Foul Emergence", "2.4 seconds Base Cast Time", { skill = "HisFoulEmergencePlayer", field = "castTime", was = 1, value = 2.4 })

	add("Spectres, Tamed Beasts", "Damage calculated like for other minions: their level factor only counts for the base damage of attacks, added attack damage counts times the monster's damage factor", { rule = "monster damage" })

	-- ------------------------------------------------------------ skills
	for _, id in ipairs({ "FlameblastPlayer", "EyeOfWinterPlayer", "SnapPlayer", "LightningConduitPlayer" }) do
		add(data.skills[id] and data.skills[id].name or id, "Cooldown removed", { skill = id, remove = { "cooldown", "storedUses" } })
	end
	add("Electrocuting Arrow", "Hits against Targets with Attached Rods gain 20% of Damage as Extra Lightning Damage by default", { skill = "ElectrocutingArrowPlayer", const = "electrocuting_arrow_%_damage_gained_as_extra_lightning_on_debuffed_target", value = 20 })
	add("Snap", "No longer 50% more damage for explosions from a Unique Enemy", { skill = "SnapPlayer", drop = "snap_damage_+%_final_if_created_from_unique" })
	add("Snipe", "No longer more damage for explosions from a Unique Enemy", { skill = "SnipePlayer", drop = "snipe_damage_+%_final_if_created_from_unique" })
	add("Rampage", "About 6% more damage", { skill = "BearRampagePlayer", level = "baseMultiplier", points = { { 1, 0.75, 0.795 }, { 20, 3.06, 3.244 } } })
	add("Wing Blast", "About 10% more damage", { skill = "WingBlastPlayer", set = "Shockwave", level = "baseMultiplier", points = { { 1, 1.75, 1.925 }, { 20, 6.34, 6.974 } } })
	-- The patch notes say 632% at gem level 20. The game's own data has 347%, as poe2db shows it.
	add("Stormblast Bolts", "Explosion damage changed (patch notes and game disagree; the game's value is used)", { skill = "StormblastBoltsPlayer", set = "Explosion", level = "baseMultiplier", points = { { 9, 2.22, 1.64 }, { 20, 4.7, 3.47 } } })
	for _, id in ipairs({ "TriggeredFanTheFlamesPlayer", "TriggeredFanTheFlamesPlayerTwo" }) do
		add("Fan the Flames", "Cooldown 0.1 seconds (patch notes and game disagree; the game's value is used)", { skill = id, level = "cooldown", points = { { 1, 0.5, 0.1 } } })
	end
	add("Glacial Cascade", "Consumes Freeze to deal 250 to 345% more Damage, also against Unique Enemies", { skill = "GlacialCascadePlayer", const = "active_skill_consume_enemy_freeze_to_gain_damage_against_unique_+%_final", was = 425, value = 345 })
	add("Glacial Cascade", "Consumes Freeze to deal 250 to 345% more Damage", { skill = "GlacialCascadePlayer", const = "active_skill_consume_enemy_freeze_to_gain_damage_against_non_unique_+%_final", was = 250, value = 345 })
	add("Incendiary Shot", "Ignites deal Damage 200% more rapidly (before: faster)", { skill = "IncendiaryShotPlayer", stat = "faster_burn_%", map = { mod("IgniteFaster", "MORE", nil) }, replace = true, skills = { "IncendiaryShotPlayer" } })
	add("Leylines", "More damage, no longer only Spells", { stat = "skill_leylines_spell_damage_+%_final", map = { mod("Damage", "MORE", nil, 0, 0, { type = "GlobalEffect", effectType = "Buff" }, { type = "Condition", var = "OnLeyline" }) }, replace = true, skills = { "LeylinesPlayer" } })
	add("Charge Regulation", "27 to 30% increased Critical Hit Chance (before: more)", { stat = "charge_mastery_crit_chance_+%_final_with_power_charges", map = { mod("CritChance", "INC", nil, 0, 0, { type = "StatThreshold", stat = "PowerCharges", threshold = 1 }, { type = "GlobalEffect", effectType = "Buff", effectName = "Charge Infusion" }), mult = 1.14 }, replace = true, skills = { "ChargeRegulationPlayer" } })
	add("Charge Regulation", "18 to 19% increased Skill Speed", { skill = "ChargeRegulationPlayer", stat = "charge_mastery_skill_speed_+%_with_frenzy_charges", points = { { 14, 24, 18 }, { 20, 25, 19 } } })
	add("Skeletal Brute", "20% more damage", { minion = "RaisedSkeletonBrute", field = "damage", was = 2, value = 2.4 })

	-- ------------------------------------------------------------ support gems
	for _, entry in ipairs({ { "SupportBrutalityPlayer", "Brutality I", 25 }, { "SupportBrutalityPlayerTwo", "Brutality II", 30 } }) do
		add(entry[2], "Gain " .. entry[3] .. "% of Damage as Extra Physical Damage, 50% less Elemental Damage", { stat = "support_brutality_physical_damage_+%_final", map = { mod("DamageGainAsPhysical", "BASE", nil) }, replace = true, skills = { entry[1] } })
		add(entry[2], "50% less Elemental Damage instead of none", { stat = "deal_no_elemental_damage", map = { mod("ElementalDamage", "MORE", nil), value = -50 }, replace = true, skills = { entry[1] } })
		add(entry[2], "Chaos Damage is allowed", { skill = entry[1], drop = "base_deal_no_chaos_damage" })
	end
	add("Crescendo II", "25% increased Attack Speed (before: 15% more)", { stat = "support_crescendo_non_final_strike_attack_speed_+%_final", map = { mod("Speed", "INC", nil, ModFlag.Attack, 0, { type = "Condition", var = "FinalStrike", neg = true }), value = 25 }, replace = true, skills = { "SupportCrescendoPlayerTwo" } })
	add("Derange", "30% more non-Ailment Damage over time, no longer by Intelligence", { stat = "support_shield_sacrifice_damage_over_time_+%_final_per_100_intelligence", map = { mod("Damage", "MORE", nil, ModFlag.Dot), value = 30 }, replace = true, skills = { "SupportDerangePlayer" } })
	add("Derange", "No Energy Shield cost by Intelligence", { skill = "SupportDerangePlayer", drop = "gain_energy_shield_cost_equal_to_intelligence" })
	add("Pursuit III", "35% more Melee Damage", { skill = "SupportPursuitPlayerThree", const = "support_advancing_assault_melee_damage_+%_final_if_projectile_attack_damage_hit_in_past_2_seconds", was = 30, value = 35 })
	add("Morgana's Tempest", "No longer 35% less Damage", { skill = "SupportMorganasTempestPlayer", drop = "support_approaching_storms_damage_+%_final" })
	add("Withering Touch", "No longer 25% less Damage", { skill = "SupportWitheringTouchPlayer", drop = "support_withering_touch_damage_+%_final" })
	add("Spectral Volley", "No longer less Damage for the other Projectiles", { skill = "SupportSpectralVolleyPlayer", drop = "support_spectral_arrows_damage_+%_final_with_non_spectral_projectiles" })
	for _, entry in ipairs({ { "SupportProjectileDecelerationPlayer", "Heavy Projectiles I", 10 }, { "SupportProjectileDecelerationPlayerTwo", "Heavy Projectiles II", 15 } }) do
		add(entry[2], entry[3] .. "% more Damage with Projectiles", { skill = entry[1], const = "web_projectile_damage_+%_final", value = entry[3] })
	end
	data.skillStatMap["web_projectile_damage_+%_final"] = { mod("Damage", "MORE", nil, ModFlag.Projectile) }
	for _, entry in ipairs({ { "SupportSwiftAfflictionPlayer", "Swift Affliction I" }, { "SupportSwiftAfflictionPlayerTwo", "Swift Affliction II" } }) do
		add(entry[2], "30% more Damaging Ailment magnitude", { skill = entry[1], const = "web_damaging_ailment_magnitude_+%_final", value = 30 })
	end
	data.skillStatMap["web_damaging_ailment_magnitude_+%_final"] = { mod("AilmentMagnitude", "MORE", nil, 0, bit.bor(KeywordFlag.Poison, KeywordFlag.Bleed, KeywordFlag.Ignite)) }
	for _, entry in ipairs({ { "SupportMysticismPlayer", "Mysticism I", 15 }, { "SupportMysticismPlayerTwo", "Mysticism II", 20 } }) do
		add(entry[2], entry[3] .. "% more Spell Damage while on full Energy Shield (before: increased)", { stat = "support_spell_damage_spirit_cost_spell_damage_+%_on_full_energy_shield", map = { mod("Damage", "MORE", nil, ModFlag.Spell, 0, { type = "Condition", var = "FullEnergyShield" }, { type = "GlobalEffect", effectType = "Buff", effectName = "Mysticism" }), value = entry[3] }, replace = true, skills = { entry[1] } })
	end
	return list
end
