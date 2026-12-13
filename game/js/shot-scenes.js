(function () {
  "use strict";

  const { UI, Combat, Campaign, Terrain } = globalThis.Ashfall;
  const params = new URLSearchParams(globalThis.location.search);
  const requestedSeed = params.get("seed");
  const seed = requestedSeed === null ? null :
    Terrain.normalizeSeed(/^-?\d+$/.test(requestedSeed) ? Number(requestedSeed) : requestedSeed);

  function stagedCampaign(save, count) {
    for (const mission of Campaign.CAMPAIGN.slice(0, count)) {
      Campaign.applyBattleResult(save, mission.id, "victory");
      for (const hero of save.heroes) {
        const choice = Combat.levelUpChoices(hero)[0];
        if (choice) Campaign.chooseHeroPerk(save, hero.id, choice.id);
      }
    }
  }

  function cover({ state, beginBattle, selectHero, refreshIntent }) {
    stagedCampaign(state.save, 1);
    beginBattle("campaign", "cinderford", seed ?? 7321, { showThreat: true });
    const battle = state.battle;
    const [rhoswen, ilyan, mara, tamsin, sable, orin, brute, spearman, archer, hound, imp] = battle.units;
    const positions = [[4, 1], [6, 2], [3, 5], [2, 4], [5, 6], [2, 7],
      [7, 2], [6, 4], [9, 3], [7, 6], [10, 6]];
    positions.forEach(([x, y], index) => Object.assign(battle.units[index], { x, y }));
    Object.assign(rhoswen, { hp: 16, ap: 1 });
    rhoswen.status.shield = 4;
    Object.assign(ilyan, { hp: 12, ap: 2 });
    ilyan.cooldowns["ash-mark"] = 1;
    Object.assign(mara, { hp: 11, ap: 1 });
    Object.assign(tamsin, { hp: 14, ap: 1 });
    Object.assign(sable, { hp: 13, ap: 0, moveLeft: 0 });
    Object.assign(orin, { hp: 18, ap: 2 });
    brute.hp = 13;
    spearman.hp = 8;
    archer.hp = 7;
    archer.status.mark = 2;
    hound.hp = 5;
    hound.status.burn = 2;
    imp.hp = 6;
    battle.turn = 4;
    battle.objective.turns = 6;
    battle.turnLimit = 6;
    battle.map.tiles[7][10] = "ash";
    battle.map.tiles[8][9] = "ash";
    battle.burningTiles["8,6"] = 2;
    battle.burningTiles["10,4"] = 1;
    battle.burningTiles["7,7"] = 3;
    state.objectiveTitle = "HOLD THE LAST BRIDGE";
    selectHero(ilyan, { quiet: true });
    state.inspectId = archer.id;
    state.hover = { x: archer.x, y: archer.y };
    state.pathOverride = { x: 8, y: 1 };
    refreshIntent();
    battle.log = [
      { type: "note", text: "Rhoswen braces the crossing." },
      { type: "status", text: "The Cinder Archer is marked." },
      { type: "crit", text: "Mara crits the Slag Brute for 8." },
      { type: "status", text: "The east bank catches fire." },
    ];
    state.floats = [
      { x: brute.x, y: brute.y, label: "CRIT!  -8", color: "#ffda8d", large: true, aboveIntent: true, stack: 0, start: state.time - 540 },
      { x: hound.x, y: hound.y, label: "BURN", color: "#ffb879", aboveIntent: true, stack: 0, start: state.time - 330 },
      { x: tamsin.x, y: tamsin.y, label: "+4", color: "#9cf0be", stack: 0, start: state.time - 390 },
    ];
    state.flashes.set(brute.id, { start: state.time - 125, color: "#ffd199" });
  }

  const scenes = {
    cover,
    campaign({ state, show }) {
      stagedCampaign(state.save, 5);
      state.save.heroes[0].scars = 1;
      show("campaign");
    },
    roster({ state, show }) {
      stagedCampaign(state.save, 2);
      state.save.heroes[2].scars = 1;
      state.rosterId = "mara-flint";
      show("roster");
    },
    victory({ state, beginBattle, finishBattle }) {
      stagedCampaign(state.save, 1);
      beginBattle("campaign", "cinderford", seed ?? 430);
      const battle = state.battle;
      const party = battle.units.filter(unit => unit.side === "player");
      const foes = battle.units.filter(unit => unit.side === "enemy");
      Combat.gainExperience(party[1], 9);
      Combat.gainExperience(party[2], 6);
      Combat.gainExperience(party[4], 6);
      Object.assign(party[5], { alive: false, hp: 0, ap: 0, moveLeft: 0, counterReady: false });
      for (const enemy of foes.slice(0, 4)) {
        Object.assign(enemy, { alive: false, hp: 0, ap: 0, moveLeft: 0, counterReady: false });
      }
      battle.turn = battle.objective.turns;
      Combat.startSideTurn(battle, "enemy");
      Combat.startSideTurn(battle, "player");
      finishBattle();
    },
    title({ show }) {
      show("title");
    },
  };

  const shot = params.get("shot");
  UI.start({ shot: Object.hasOwn(scenes, shot) ? shot : null, seed, setup: Object.hasOwn(scenes, shot) ? scenes[shot] : undefined });
})();
