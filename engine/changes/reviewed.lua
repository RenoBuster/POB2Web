-- Variant "reviewed": the developers' unreleased version, checked against the patch notes.
--
-- The values that were checked match the patch notes almost everywhere. What is wrong is that the export
-- renamed stats and wordings the calculator does not know yet: those have no effect at all and
-- nothing warns about it. This list gives them back the meaning their game text describes.
--
-- `what` is the text of the game or patch notes in short, `source` where the meaning comes from:
--   "text"   the description of the skill itself, as the data holds it
--   "notes"  the official patch notes of 1.0.0
--   "same"   the same effect as before under a new name; the released version's formula is kept
return function(make)
	local mod, flag, skill = make.mod, make.flag, make.skill
	local list = {
		title = "Reviewed development version",
		about = "The developers' unreleased version with the game data of patch 1.0. About 330 of its values were checked against the patch notes: skills, support gems, item modifiers, passives and ascendancies. Effects that the calculator had lost were put back. Some are still missing, and so are the new unique items.",
	}
	local function stat(about, what, source, name, map, skills)
		list[#list + 1] = { about = about, what = what, source = source, stat = name, map = map, skills = skills }
	end
	local function text(about, source, line, like, example)
		list[#list + 1] = { about = about, what = example, source = source, line = line, like = like, example = example }
	end

	-- ------------------------------------------------------------ Added Attack Time
	data.skillStatMap["web_added_attack_time_ms"] = { mod("Speed", "BASE", nil, ModFlag.Attack), div = 1000 }
	for _, entry in ipairs(require("changes.attack_time")) do
		local effect = data.skills[entry[1]]
		list[#list + 1] = {
			about = effect and effect.name or entry[1], what = entry[2] .. " seconds Added Attack Time" .. (entry.assumed and " (assumed: same as the Total Attack Time it had)" or ""), source = "notes",
			skill = entry[1], const = "web_added_attack_time_ms", value = entry[2] * 1000,
		}
	end

	-- ------------------------------------------------------------ support gems
	stat("Brutality I and II", "Gain 25/30% of Damage as Extra Physical Damage", "notes", "non_skill_base_all_damage_%_to_gain_as_physical", { mod("DamageGainAsPhysical", "BASE", nil) })
	stat("Brutality I and II", "50% less Elemental Damage", "notes", "support_steel_infusion_elemental_damage_+%_final", { mod("ElementalDamage", "MORE", nil) })
	stat("Chain I to III", "Less Hit damage after Chaining (the first hit is at full damage)", "text", "support_chain_hit_damage_+%_final_after_chaining", { mod("Damage", "MORE", nil, ModFlag.Hit, 0, { type = "StatThreshold", stat = "Chain", threshold = 1 }) })
	stat("Charge Inhibitor", "15% more damage if you have a Charge", "text", "support_charge_inhibitor_damage_+%_final_if_you_have_charge", { mod("Damage", "MORE", nil, 0, 0, { type = "MultiplierThreshold", varList = { "FrenzyCharge", "PowerCharge", "EnduranceCharge" }, threshold = 1 }) })
	stat("Cold Exposure", "Exposure for 8 seconds on inflicting Freeze", "notes", "support_apply_exposure_for_X_ms_on_freeze", {
		mod("ExposureDuration", "BASE", nil, 0, 0, { type = "ActorCondition", actor = "enemy", var = "Frozen" }),
		flag("InflictExposure", { type = "ActorCondition", actor = "enemy", var = "Frozen" }),
	})
	stat("Crescendo II", "25% increased Attack Speed except for Final Strikes", "notes", "support_crescendo_non_final_strike_attack_speed_+%", { mod("Speed", "INC", nil, ModFlag.Attack, 0, { type = "Condition", var = "FinalStrike", neg = true }) })
	stat("Culling Strike I and II", "Culling Strike against Rare or Unique Enemies", "same", "culling_strike_vs_rare_or_unique_enemy", { mod("CanCull", "FLAG", nil, 0, 0, { type = "ActorCondition", actor = "enemy", var = "RareOrUnique" }) })
	stat("Derange", "30% more non-Ailment Damage over time", "notes", "support_derange_damage_over_time_+%_final", { mod("Damage", "MORE", nil, ModFlag.Dot) })
	stat("Elemental Confluence", "20% more Elemental Attack damage", "notes", "support_attack_skills_elemental_damage_+%_final", { mod("ElementalDamage", "MORE", nil, ModFlag.Attack) }, { "SupportElementalArmamentPlayerThree" })
	stat("Find Weakness", "Inflicts Critical Weakness against Enemies on Full Life", "notes", "apply_X_stacks_of_critical_weakness_on_hit_vs_enemies_on_full_life", { flag("ApplyCriticalWeakness", { type = "ActorCondition", actor = "enemy", var = "FullLife" }) })
	stat("Fresh Clip", "1% more Damage for each bolt Reloaded in the past 8 seconds", "notes", "support_damage_+%_final_per_crossbow_bolt_reloaded_in_past_8_seconds", { mod("Damage", "MORE", nil, 0, 0, { type = "Multiplier", var = "BoltsReloadedPastEightSeconds" }) }, { "SupportFreshClipPlayer" })
	stat("Rapid Clip", "2% more Damage for each bolt Reloaded in the past 4 seconds (counted as 1% per bolt in 8 seconds)", "notes", "support_damage_+%_final_per_crossbow_bolt_reloaded_in_past_4_seconds", { mod("Damage", "MORE", nil, 0, 0, { type = "Multiplier", var = "BoltsReloadedPastEightSeconds" }), div = 2 })
	stat("Heavy Projectiles I and II", "10/15% more Damage with Projectiles", "notes", "support_deceleration_projectile_damage_+%_final", { mod("Damage", "MORE", nil, ModFlag.Projectile) })
	stat("Hyrri's Draw", "20% less Skill Speed", "text", "support_scattershot_skill_speed_+%_final", { mod("Speed", "MORE", nil) }, { "SupportHyrrisDrawPlayer" })
	stat("Impale", "Impales on Hit", "same", "inflict_impale_X_times_on_hit", { mod("ImpaleChance", "BASE", nil), mult = 100 })
	stat("Loyalty, Romira's Requital", "10% of Damage from Hits is taken from your Companion first", "same", "support_loyalty_parent_damage_takes_%_from_companion_life", { mod("TakenFromCompanionBeforeYou", "BASE", nil, 0, 0, { type = "GlobalEffect", effectType = "Buff", unscalable = true }) })
	stat("Arakaali's Lust", "8% more Damage with Hits for each Poison on the Enemy, up to 40%", "same", "support_debilitate_hit_damage_+%_final_max", { mod("Multiplier:ArakaaliMaxHitDamage", "BASE", nil) })
	stat("Medved's Felling", "5% increased Attack Speed per 5 Rage", "notes", "support_medveds_felling_attack_speed_+%_per_5_rage", { mod("Speed", "INC", nil, ModFlag.Attack, 0, { type = "PerStat", stat = "Rage", div = 5 }) })
	stat("Medved's Felling", "Gain 20% of maximum Rage on Melee hit", "notes", "support_medveds_felling_gain_x%_of_maximum_rage_on_melee_hit", { flag("Condition:CanGainRage", { type = "GlobalEffect", effectType = "Buff", effectName = "Rage" }) })
	stat("Multitrap", "30% less Damage", "text", "support_clustertrap_damage_+%_final", { mod("Damage", "MORE", nil) })
	stat("Ahuana's Aid", "50% less Damage", "text", "support_ancestral_call_damage_+%_final", { mod("Damage", "MORE", nil) })
	stat("Mysticism I", "15% more Spell Damage while on full Energy Shield", "notes", "you_have_mysticism_while_on_full_energy_shield", { mod("Damage", "MORE", nil, ModFlag.Spell, 0, { type = "Condition", var = "FullEnergyShield" }, { type = "GlobalEffect", effectType = "Buff", effectName = "Mysticism" }), value = 15 }, { "SupportMysticismPlayer" })
	stat("Mysticism II", "15% more Spell Damage, 35% increased effect, while on full Energy Shield", "notes", "you_have_mysticism_while_on_full_energy_shield", { mod("Damage", "MORE", nil, ModFlag.Spell, 0, { type = "Condition", var = "FullEnergyShield" }, { type = "GlobalEffect", effectType = "Buff", effectName = "Mysticism" }), value = 20 }, { "SupportMysticismPlayerTwo" })
	stat("Pin II", "30% increased Critical Hit Chance against Pinned Enemies", "text", "pinned_enemies_have_enemy_critical_strike_chance_+%_against_self", { mod("CritChance", "INC", nil, 0, 0, { type = "ActorCondition", actor = "enemy", var = "Pinned" }) })
	stat("Pursuit III", "35% more Melee Damage after a Projectile Attack Hit Recently", "notes", "support_advancing_assault_melee_damage_+%_final_if_projectile_attack_damage_hit_in_past_4_seconds", { mod("Damage", "MORE", nil, ModFlag.Melee, 0, { type = "Condition", var = "HitProjectileRecently" }) })
	stat("Retreat III", "35% more Projectile Damage after a Melee Hit Recently", "notes", "support_retreating_assault_projectile_damage_+%_final_if_melee_hit_in_past_4_seconds", { mod("Damage", "MORE", nil, ModFlag.Projectile, 0, { type = "Condition", var = "HitMeleeRecently" }) })
	stat("Rakiata's Flow", "Treats Elemental Resistance as inverted if Empowered", "notes", "empowered_skills_treat_enemy_resistances_as_negated_on_elemental_damage_hit_%_chance", { mod("HitsInvertEleResChance", "CHANCE", nil, 0, 0, { type = "Condition", var = "Empowered" }), div = 100 })
	stat("Rearm I and II, Spearfield", "Surpassing Chance to rearm Hazards", "notes", "hazard_rearm_surpassing_%_chance", { mod("HazardRearmChance", "BASE", nil, 0, 0, { type = "SkillType", skillType = SkillType.Hazard }) })
	stat("Rising Tempest", "12% more Elemental Damage for each Elemental Type of Skills used", "notes", "support_elemental_damage_+%_final_per_different_elemental_skill_used_in_the_past_8_seconds", { mod("ElementalDamage", "MORE", nil, 0, 0, { type = "Multiplier", var = "DifferentElementalSkillUsedRecently" }) })
	stat("Searing Flame III", "40% less Damage with Hits", "text", "support_stronger_ignites_hit_damage_+%_final", { mod("Damage", "MORE", nil, ModFlag.Hit) }, { "SupportDeadlyIgnitesPlayerThree" })
	stat("Shifting Rapid Casting", "10% increased Cast Speed for each different Spell you've Cast", "same", "support_cast_speed_+%_per_num_unique_spells_cast_in_last_8_seconds", { mod("Speed", "INC", nil, ModFlag.Cast, 0, { type = "Multiplier", var = "NonInstantSpellCastRecently" }) })
	stat("Surprise Attack", "Blinds full life Enemies on Hit", "notes", "blind_on_hit_vs_enemies_on_full_life", { mod("BlindChance", "BASE", nil, 0, 0, { type = "ActorCondition", actor = "enemy", var = "FullLife" }), value = 100 })
	stat("Swift Affliction I and II", "30% more Damaging Ailment magnitude", "notes", "support_swift_affliction_damaging_ailment_effect_+%_final", { mod("AilmentMagnitude", "MORE", nil, 0, bit.bor(KeywordFlag.Poison, KeywordFlag.Bleed, KeywordFlag.Ignite)) })
	stat("Uhtred's Constellation", "+2 Cooldown Uses for Non-Instant Skills", "same", "added_cooldown_count_if_not_instant", { mod("AdditionalCooldownUses", "BASE", nil, 0, 0, { type = "SkillType", skillType = SkillType.Instant, neg = true }) })
	stat("Uhtred's Rite", "20% more Damage after using a Life Flask (counted while the flask is active)", "notes", "support_uhtreds_chalice_damage_+%_final_if_used_life_flask_in_past_8_seconds", { mod("Damage", "MORE", nil, 0, 0, { type = "Condition", var = "UsingLifeFlask" }) })
	stat("Uhtred's Rite", "20% increased Mana Cost Efficiency after using a Mana Flask (counted while the flask is active)", "notes", "base_mana_cost_efficiency_+%_if_used_mana_flask_in_past_8_seconds", { mod("ManaCostEfficiency", "INC", nil, 0, 0, { type = "Condition", var = "UsingManaFlask" }) })

	-- ------------------------------------------------------------ skills
	stat("Barrage, Unleash, Mantra of Destruction, Ice-Tipped Arrows and others", "Buff duration", "same", "base_osm_duration", { skill("duration", nil), div = 1000 })
	stat("Charge Regulation", "Increased Critical Hit Chance while you have a Power Charge", "notes", "charge_mastery_crit_chance_+%_with_power_charges", { mod("CritChance", "INC", nil, 0, 0, { type = "StatThreshold", stat = "PowerCharges", threshold = 1 }, { type = "GlobalEffect", effectType = "Buff", effectName = "Charge Infusion" }) })
	stat("Exsanguinate", "20% more Damage with Hits for each time this Skill has Chained", "text", "active_skill_damage_+%_final_per_time_chained", { mod("Damage", "MORE", nil, ModFlag.Hit, 0, { type = "PerStat", stat = "Chain" }) })
	stat("Glacial Cascade", "Consumes Freeze to deal more Damage", "notes", "active_skill_consume_enemy_freeze_to_gain_damage_+%_final", { mod("Damage", "MORE", nil, 0, 0, { type = "ActorCondition", actor = "enemy", var = "Frozen" }) })
	stat("Incendiary Shot", "Ignites deal Damage 200% more rapidly", "notes", "active_skill_faster_burn_%_final", { mod("IgniteFaster", "MORE", nil) })
	stat("Leylines", "More damage while on a Leyline, no longer only Spells", "notes", "skill_leylines_damage_+%_final", { mod("Damage", "MORE", nil, 0, 0, { type = "GlobalEffect", effectType = "Buff" }, { type = "Condition", var = "OnLeyline" }) })
	stat("Overwhelming Presence", "Less Elemental Ailment Threshold", "notes", "skill_overwhelming_pressure_aura_enemy_ailment_threshold_+%_final", { mod("EnemyAilmentThreshold", "MORE", nil, 0, 0, { type = "GlobalEffect", effectType = "AuraDebuff", effectName = "Overwhelming Presence" }) })
	stat("Parry", "Added Physical Damage per 5 Armour or Evasion Rating on Shield", "notes", "off_hand_minimum_added_physical_damage_per_5_shield_armour_and_evasion_rating", {
		mod("PhysicalMin", "BASE", nil, 0, 0, { type = "Condition", var = "OffHandAttack" }, { type = "PerStat", statList = { "ArmourOnWeapon 2", "EvasionOnWeapon 2" }, div = 5 }),
	})
	stat("Parry", "Added Physical Damage per 5 Armour or Evasion Rating on Shield", "notes", "off_hand_maximum_added_physical_damage_per_5_shield_armour_and_evasion_rating", {
		mod("PhysicalMax", "BASE", nil, 0, 0, { type = "Condition", var = "OffHandAttack" }, { type = "PerStat", statList = { "ArmourOnWeapon 2", "EvasionOnWeapon 2" }, div = 5 }),
	})
	stat("Pinnacle of Power", "Buff duration is 12 seconds", "text", "elemental_power_buff_base_duration_ms", { skill("duration", nil), div = 1000 })

	-- ------------------------------------------------------------ wordings on items
	text("Armour with defences per level", "text", "^Has %+(%d+) to Evasion Rating per (%d+) player levels$", function(value, levels) return { mod("EvasionPerLevel", "BASE", value / levels) } end, "Has +3 to Evasion Rating per 2 player levels")
	text("Armour with defences per level", "text", "^Has %+(%d+) to maximum Energy Shield per (%d+) player levels$", function(value, levels) return { mod("EnergyShieldPerLevel", "BASE", value / levels) } end, "Has +3 to maximum Energy Shield per 2 player levels")
	text("Armour with defences per level", "text", "^Has %+(%d+) to maximum Runic Ward per (%d+) player levels$", function(value, levels) return { mod("WardPerLevel", "BASE", value / levels) } end, "Has +3 to maximum Runic Ward per 2 player levels")
	text("Bows and Quivers", "same", "^Bow Attacks have %+(%d+)%% Surpassing chance to fire an additional Projectile$", "+%1%% Surpassing chance to fire an additional Arrow", "Bow Attacks have +50% Surpassing chance to fire an additional Projectile")
	text("Weapons and Quivers", "same", "^%+(%d+)%% Surpassing chance to Pierce a target$", "%1%% chance to Pierce an Enemy", "+25% Surpassing chance to Pierce a target")
	text("Weapons and Quivers", "same", "^Projectile Attacks have (%d+)%% chance to Chain$", "%1%% chance to Chain an additional time", "Projectile Attacks have 30% chance to Chain")
	text("Weapons and Quivers", "same", "^Projectiles have (%d+)%% additional chance to Chain$", "%1%% chance to Chain an additional time", "Projectiles have 30% additional chance to Chain")
	text("Crossbows", "text", "^Bolts Pierce (%d+) additional targets?$", "Projectiles Pierce %1 additional Targets", "Bolts Pierce 1 additional target")
	text("Immunities", "same", "^You are Unaffected by (%a+)$", "Unaffected by %1", "You are Unaffected by Shock")
	text("Shields", "same", "^No Movement Speed Penalty from Blocking Skills$", "No Movement Speed Penalty while Shield is Raised", "No Movement Speed Penalty from Blocking Skills")
	text("Weapons", "same", "^Inflicts Bleeding on Hit$", "Causes Bleeding on Hit", "Inflicts Bleeding on Hit")
	text("Weapons", "same", "^Hits with this Weapon Penetrate (%d+)%% (%a+) Resistance$", "Attacks with this Weapon Penetrate %1%% %2 Resistance", "Hits with this Weapon Penetrate 20% Fire Resistance")
	text("Wands and Staves", "same", "^Non%-Channelling Skills deal (%d+)%% increased Spell Damage per (%d+) maximum (%a+)$", "Non-Channelling Spells deal %1%% increased Damage per %2 maximum %3", "Non-Channelling Skills deal 6% increased Spell Damage per 100 maximum Mana")
	text("Weapons", "same", "^(%d+)%% increased Freeze Buildup inflicted on Ignited targets$", "%1%% increased Freeze Buildup against Ignited enemies", "70% increased Freeze Buildup inflicted on Ignited targets")
	text("Totems", "same", "^%+(%d+) to maximum number of Summoned Totems which use Attacks$", "Attack Skills have +%1 to maximum number of Summoned Totems", "+1 to maximum number of Summoned Totems which use Attacks")
	text("Totems", "same", "^%+(%d+) to maximum number of Summoned Totems which cast Spells$", "Spell Skills have +%1 to maximum number of Summoned Totems", "+1 to maximum number of Summoned Totems which cast Spells")

	-- ------------------------------------------------------------ general rules
	list[#list + 1] = { about = "Spectres, Tamed Beasts", what = "Damage calculated like for other minions: their level factor only counts for the base damage of attacks, added attack damage counts times the monster's damage factor", source = "notes", rule = "monster damage" }
	for _, element in ipairs({ "Fire", "Cold", "Lightning" }) do
		list[#list + 1] = { about = "Exposure", what = "Applies -30% to " .. element .. " Resistance if not otherwise specified (before: -20%)", source = "notes", option = "conditionEnemy" .. element .. "Exposure", was = 20, value = 30 }
	end

	-- ------------------------------------------------------------ passives and ascendancies
	text("Totem passives", "text", "^(%d+)%% increased Mana Cost Efficiency of Skills used by Totems$", function(value) return { mod("ManaCostEfficiency", "INC", tonumber(value), 0, KeywordFlag.Totem) } end, "30% increased Mana Cost Efficiency of Skills used by Totems")
	text("Unnamed Heartwood", "notes", "^(%d+)%% increased Cost Efficiency of Skills used by Totems$", function(value) return { mod("CostEfficiency", "INC", tonumber(value), 0, KeywordFlag.Totem) } end, "50% increased Cost Efficiency of Skills used by Totems")
	text("Fissure passives", "text", "^Skills which create Fissures deal (%d+)%% increased Damage$", function(value) return { mod("Damage", "INC", tonumber(value), 0, 0, { type = "SkillType", skillType = SkillType.CreatesFissure }) } end, "Skills which create Fissures deal 12% increased Damage")
	text("Fragment passives", "text", "^Fragment Skills deal (%d+)%% increased Damage$", function(value) return { mod("Damage", "INC", tonumber(value), 0, 0, { type = "SkillType", skillType = SkillType.Fragment }) } end, "Fragment Skills deal 10% increased Damage")
	text("Boosted Skill passives", "text", "^Boosted Skills deal (%d+)%% increased Damage$", "Ancestrally Boosted Attacks deal %1%% increased Damage", "Boosted Skills deal 15% increased Damage")
	text("Expert Planning", "text", "^Non%-Instant Skills with Cooldowns have %+(%d+) Cooldown Uses?$", function(value) return { mod("AdditionalCooldownUses", "BASE", tonumber(value), 0, 0, { type = "SkillType", skillType = SkillType.Instant, neg = true }) } end, "Non-Instant Skills with Cooldowns have +1 Cooldown Use")
	text("Pain Attunement", "notes", "^Deal (%d+)%% more Damage for 8 seconds when you are Hit by an Enemy when on Low Life$", function(value) return { mod("Damage", "MORE", tonumber(value), 0, 0, { type = "Condition", var = "LowLife" }, { type = "Condition", var = "BeenHitRecently" }) } end, "Deal 20% more Damage for 8 seconds when you are Hit by an Enemy when on Low Life")
	text("Price of Power", "notes", "^Spells which do not already consume Power Charges consume a Power Charge if able to deal (%d+)%% more Damage$", function(value) return { mod("Damage", "MORE", tonumber(value), ModFlag.Spell, 0, { type = "MultiplierThreshold", var = "RemovablePowerCharge", threshold = 1 }, { type = "SkillType", skillType = SkillType.SkillConsumesPowerChargesOnUse, neg = true }) } end, "Spells which do not already consume Power Charges consume a Power Charge if able to deal 40% more Damage")
	stat("Gemling Legionnaire: Flicker Strike", "30% more damage against Enemies on Full Life", "notes", "active_skill_damage_+%_final_against_enemies_on_full_life", { mod("Damage", "MORE", nil, 0, 0, { type = "ActorCondition", actor = "enemy", var = "FullLife" }) })
	stat("Gemling Legionnaire: Shockchain Arrow", "5% more Projectile Damage for each remaining Chain", "notes", "active_skill_projectile_damage_+%_final_for_each_remaining_chain", { mod("Damage", "MORE", nil, ModFlag.Projectile, 0, { type = "PerStat", stat = "ChainRemaining" }) }, { "ShockchainArrowPlayer" })
	return list
end
