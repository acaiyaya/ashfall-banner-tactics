(function () {
  "use strict";

  const ashfall = globalThis.Ashfall ??= {};
  const Terrain = ashfall.Terrain ?? require("./terrain-and-maps.js");
  const Roster = ashfall.Heroes ?? require("./heroes-and-abilities.js");
  const Combat = ashfall.Combat ?? require("./combat-engine.js");
  const DIFFICULTIES = { story: "Story", standard: "Standard", iron: "Iron" };

  const campaignBriefings = [
    ["Rout the raiders on the Emberwake road.", 10],
    ["Keep a hero standing through five enemy phases.", 8],
    ["Get one hero through the gate within eleven turns.", 10],
    ["Keep the Ashfall Standard alive through six enemy phases.", 10],
    ["Defeat Captain Varrak before the fifteenth round begins.", 12],
    ["Move every surviving hero through either signal gate.", 10],
    ["Rout the wraiths and their company in the orchard.", 12],
    ["Hold the shrine grounds through seven enemy phases.", 10],
    ["Reach the clifftop gate within fourteen turns.", 12],
    ["Protect the Widow's Standard through seven enemy phases.", 12],
    ["Defeat the Kiln Regent within seventeen turns.", 15],
    ["Send every surviving hero through a gate before the ash closes in.", 16],
  ];

  const CAMPAIGN = Terrain.CAMPAIGN_MAPS.map((map, index, maps) => ({
    id: map.id, mapId: map.id, title: map.name,
    objectiveText: campaignBriefings[index][0] + (map.reinforcements ?
      " Enemy reinforcements arrive on turn " + map.reinforcements[0].turn + "." : ""),
    reward: { xp: campaignBriefings[index][1] },
    unlocks: maps[index + 1] ? [maps[index + 1].id] : [],
  }));

  function createCampaignSave() {
    return {
      version: 1,
      unlocked: [CAMPAIGN[0].id],
      completed: [],
      records: {},
      heroes: Roster.HEROES.map(hero => ({
        id: hero.id, level: 1, xp: 0, perks: [], pendingPerks: 0, scars: 0,
      })),
    };
  }

  function applyBattleResult(save, battleId, result, fallenHeroIds = []) {
    const battle = CAMPAIGN.find(entry => entry.id === battleId);
    if (!battle || !save.unlocked.includes(battleId)) throw new Error("Battle is not unlocked: " + battleId);
    const outcome = typeof result === "string" ? result : result?.outcome ?? result?.result;
    if (outcome !== "victory" && outcome !== "defeat") throw new Error("A concluded battle is required.");

    const fought = result?.units ?? result?.heroes ?? [];
    const byId = new Map(fought.filter(unit => unit.side !== "enemy").map(unit => [unit.id, unit]));
    const fallen = new Set(fallenHeroIds);
    for (const unit of byId.values()) if (unit.alive === false) fallen.add(unit.id);
    const firstVictory = outcome === "victory" && !save.completed.includes(battleId);

    for (const hero of save.heroes) {
      const previousLevel = hero.level;
      const combatHero = byId.get(hero.id);
      if (combatHero && Number.isSafeInteger(combatHero.level) && Number.isSafeInteger(combatHero.xp) &&
          combatHero.xp >= 0 && (combatHero.level > hero.level ||
            (combatHero.level === hero.level && combatHero.xp > hero.xp))) {
        hero.level = combatHero.level;
        hero.xp = combatHero.xp;
      }
      if (fallen.has(hero.id)) hero.scars++;
      if (firstVictory && (!byId.size || combatHero)) Combat.gainExperience(hero, battle.reward.xp);
      hero.pendingPerks += hero.level - previousLevel;
    }

    const record = save.records[battleId] ??= { attempts: 0, victories: 0, lastResult: null };
    record.attempts++;
    record.lastResult = outcome;
    if (outcome === "victory") record.victories++;
    if (firstVictory) {
      save.completed.push(battleId);
      for (const id of battle.unlocks) if (!save.unlocked.includes(id)) save.unlocked.push(id);
    }
    return save;
  }

  function chooseHeroPerk(save, heroId, perkId) {
    const hero = save.heroes.find(entry => entry.id === heroId);
    if (!hero || hero.pendingPerks < 1 || !Combat.levelUpChoices(hero).some(perk => perk.id === perkId)) return false;
    hero.perks.push(perkId);
    hero.pendingPerks--;
    return true;
  }

  function nextBattle(save) {
    return CAMPAIGN.find(entry => save.unlocked.includes(entry.id) && !save.completed.includes(entry.id)) ?? null;
  }

  function serializeCampaignSave(save) {
    return JSON.stringify(save);
  }

  function deserializeCampaignSave(serialized) {
    const save = JSON.parse(serialized);
    const validId = id => CAMPAIGN.some(battle => battle.id === id);
    if (save?.version !== 1 || !Array.isArray(save.unlocked) || !save.unlocked.every(validId) ||
        !Array.isArray(save.completed) || !save.completed.every(id => save.unlocked.includes(id)) ||
        !save.records || !Array.isArray(save.heroes) || save.heroes.length !== Roster.HEROES.length ||
        new Set(save.heroes.map(hero => hero?.id)).size !== Roster.HEROES.length ||
        !save.heroes.every(hero => hero && Object.hasOwn(Roster.HERO_BY_ID, hero.id) &&
          Number.isSafeInteger(hero.level) && hero.level >= 1 &&
          [hero.xp, hero.pendingPerks, hero.scars].every(value => Number.isSafeInteger(value) && value >= 0) &&
          Array.isArray(hero.perks) && hero.perks.every(id => Object.hasOwn(Roster.PERK_BY_ID, id)))) {
      throw new Error("Invalid campaign save.");
    }
    return save;
  }

  const namespace = Object.assign(ashfall.Campaign ??= {}, {
    CAMPAIGN, DIFFICULTIES, createCampaignSave, applyBattleResult, chooseHeroPerk, serializeCampaignSave, deserializeCampaignSave, nextBattle,
  });
  if (typeof module !== "undefined") module.exports = namespace;
})();
