-- What the quests of the campaign give. Since version 0.27.0 the original has their rewards as passives
-- without a connection, around the middle of the tree, and no longer knows which area they come from.
-- Both lists are from its data before that (src/Data/QuestRewards.lua of version 0.26.0).

-- Passive points: the level of the area, and how many. They are the points that weapon sets can use too.
local points = { { 10, 2 }, { 12, 2 }, { 25, 2 }, { 28, 2 }, { 34, 2 }, { 44, 2 }, { 51, 2 }, { 51, 2 }, { 61, 2 }, { 62, 2 }, { 62, 2 }, { 64, 2 } }

-- Rewards by the id of their passive. `key` is the name of the option older builds have in their
-- configuration: rewards without a choice were switched on there unless the build says otherwise.
local rewards = {
	[34570] = { level = 2, from = "Act 1, Clearfell: Beira", key = "questAct 1ClearfellBeira" },
	[46213] = { level = 11, from = "Act 1, Freythorn: King In The Mists", key = "questAct 1FreythornKing In The Mists" },
	[17386] = { level = 15, from = "Act 1, Ogham Manor: Candlemass", key = "questAct 1Ogham ManorCandlemass" },
	[22820] = { level = 26, from = "Act 2, Valley of the Titans: Medallion", key = "questAct 2Valley of the TitansMedallion" },
	[49308] = { level = 30, from = "Act 2, Spires of Deshar: Sisters of Garukhan Shrine", key = "questAct 2Spires of DesharSisters of Garukhan Shrine" },
	[52660] = { level = 35, from = "Act 3, Venom Crypts: Venom Draught", key = "questAct 3Venom CryptsVenom Draught" },
	[14354] = { level = 36, from = "Act 3, Azak Bog: Ignagduk", key = "questAct 3Azak BogIgnagduk" },
	[49123] = { level = 37, from = "Act 3, Jiquani's Machinarium: Blackjaw", key = "questAct 3Jiquani's MachinariumBlackjaw" },
	[9654] = { level = 51, from = "Act 4, Eye of Hinekora: Silent Hall", key = "questAct 4Eye of HinekoraSilent Hall" },
	[61963] = { level = 51, from = "Act 4, Eye of Hinekora: Tribal Medicine", key = "questAct 4Eye of HinekoraTribal Medicine" },
	[64768] = { level = 51, from = "Act 4, Abandoned Prison: Goddess of Justice", key = "questAct 4Abandoned PrisonGoddess of Justice" },
	[30762] = { level = 52, from = "Act 4, Halls Of The Dead: Tawhoa's Test", key = "questAct 4Halls Of The DeadTawhoa's Test" },
	[61559] = { level = 52, from = "Act 4, Halls Of The Dead: Tasalio's Test", key = "questAct 4Halls Of The DeadTasalio's Test" },
	[7855] = { level = 52, from = "Act 4, Halls Of The Dead: Ngamahu's Test", key = "questAct 4Halls Of The DeadNgamahu's Test" },
	[48343] = { level = 61, from = "Interlude 2, Khari Crossing: Molten Shrine", key = "questInterlude 2Khari CrossingMolten Shrine" },
	[55625] = { level = 61, from = "Interlude 3, Kriar Village: Lythara", key = "questInterlude 3Kriar VillageLythara" },
	-- The older data did not have these. The game's own names for them speak of Logbook quests.
	[7753] = { from = "A Logbook quest in the endgame" },
	[44745] = { from = "A Logbook quest in the endgame" },
	[57906] = { from = "A Logbook quest in the endgame" },
}

return { points = points, rewards = rewards }
