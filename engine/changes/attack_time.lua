-- Added Attack Time, patch 1.0.0. The patch notes replace "Total Attack Time" and the attack speed
-- penalties of many skills with a time that is added before attack speed is applied. The data
-- export does not contain the new values, so they are listed here as the patch notes give them.
-- Seconds. `was` is what the release before 1.0 had (nil: none).
return {
	{ "EscapeShotPlayer", 0.4 }, { "SpiralVolleyPlayer", 0.4 }, { "PlasmaBlastPlayer", 2 },
	{ "ArmourBreakerPlayer", 0.15 }, { "BoneshatterPlayer", 0.45 }, { "EarthquakePlayer", 0.2 }, { "EarthshatterPlayer", 0.1 },
	{ "ForgeHammerPlayer", 0.3 }, { "LeapSlamPlayer", 0.65 }, { "MoltenBlastPlayer", 0.2 }, { "SunderPlayer", 0.7 }, { "VolcanicFissurePlayer", 0.15 },
	{ "WolfPouncePlayer", 0.35 }, { "WingBlastPlayer", 0.3 },
	{ "BloodHuntPlayer", 0.15 }, { "DisengagePlayer", 0.2 }, { "RakePlayer", 0.4 }, { "SpearOfSolarisPlayer", 1.4 }, { "ThunderousLeapPlayer", 1.1 },
	{ "HandOfChayulaPlayer", 0.5 }, { "GatheringStormPlayer", 0.8 }, { "VaultingImpactPlayer", 1 }, { "WhirlingAssaultPlayer", 1.5 },
	{ "ShatteringSpitePlayer", 0.45 }, { "MoltenCrashPlayer", 0.65 }, { "RighteousDescentPlayer", 2.5 }, { "StarbornOnslaughtPlayer", 1.5 },
	-- Not mentioned by name, only by the general rule that every such time was converted.
	{ "RollingSlamPlayer", 1, assumed = true },
}
