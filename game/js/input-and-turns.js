(function () {
  "use strict";

  const ashfall = globalThis.Ashfall;
  const { Terrain, Combat, Campaign, EnemyAI, Audio, Render } = ashfall;
  const saveKey = "ashfall-banner.campaign.v1";
  const muteKey = "ashfall-banner.muted";
  const difficultyKey = "ashfall-banner.difficulty";
  const bestWaveKey = "ashfall-banner.best-wave";
  const speedKey = "ashfall-banner.enemy-speed";
  const enemySpeeds = [1, 2, 4];
  const difficulties = Object.keys(Campaign.DIFFICULTIES);
  const active = unit => unit?.alive && !unit.escaped;
  const tileKey = ({ x, y }) => x + "," + y;
  const sameTile = (first, second) => first && second && first.x === second.x && first.y === second.y;
  const heroesIn = battle => battle.units.filter(unit => unit.side === "player" && unit.role !== "banner");
  const point = unit => ({ x: unit.x, y: unit.y });

  function loadSave() {
    try {
      const data = localStorage.getItem(saveKey);
      if (data) return Campaign.deserializeCampaignSave(data);
    } catch {}
    return Campaign.createCampaignSave();
  }

  function loadBestWave() {
    try {
      const wave = Number(localStorage.getItem(bestWaveKey));
      if (Number.isSafeInteger(wave) && wave > 0) return wave;
    } catch {}
    return 0;
  }

  function pendingHero(save) {
    return save.heroes.find(hero => hero.pendingPerks && Combat.levelUpChoices(hero).length);
  }

  function totalXp(hero) {
    return hero.xp + (hero.level - 1) * (10 + 2.5 * (hero.level - 2));
  }

  function start({ shot = null, seed = null, setup } = {}) {
    const canvas = document.getElementById("battlefield");
    const ctx = canvas?.getContext("2d");
    if (!ctx || globalThis.__ashfall) return;
    const status = document.getElementById("game-status");
    const threatChoices = new Map();
    const state = {
      screen: "title", returnScreen: "title", overlay: null, save: shot ? Campaign.createCampaignSave() : loadSave(),
      shot, frozen: Boolean(shot), seed, skirmishSeed: seed ?? 44791, battle: null, mode: null, result: null,
      selectedId: null, inspectId: null, armed: null, ability: null, cursor: null, hover: null,
      pointer: null, keyboard: false, buttons: [], focus: null, view: null, undo: null,
      difficulty: "standard", threatOn: false, threatTiles: new Set(),
      enemySpeed: 1, bestWave: shot ? 0 : loadBestWave(),
      intents: [], actingId: null, enemy: null, motions: new Map(), flashes: new Map(), floats: [],
      shake: null, busyUntil: 0, time: shot ? 5400 : performance.now(), muted: Boolean(shot),
      rosterId: ashfall.Heroes.HEROES[0].id, mapId: null,
    };
    let lastFrameTime = state.time;

    function announce(message) {
      if (status) status.textContent = message;
    }

    function storeSave() {
      if (state.shot) return;
      try { localStorage.setItem(saveKey, Campaign.serializeCampaignSave(state.save)); } catch {}
    }

    function show(screen) {
      state.screen = screen;
      state.overlay = null;
      state.focus = null;
      state.buttons.length = 0;
      if (screen === "campaign") {
        state.mapId = Campaign.nextBattle(state.save)?.id ?? Campaign.CAMPAIGN.at(-1).id;
      }
      announce({
        title: "Ashfall Banner. Press Enter for campaign, D for difficulty, or H for help.",
        campaign: "Campaign map. " + Campaign.DIFFICULTIES[state.difficulty] + " difficulty. " +
          state.save.completed.length + " of 12 battles complete.",
        roster: "The Ashfall company. Choose a hero to inspect.",
        battle: (state.mode === "skirmish" ? "Skirmish wave " + state.battle.wave + ". " +
          Combat.MUTATORS[state.battle.mutator].name + ". " : state.battle?.map.name + ". ") + "Your company moves first.",
        victory: state.mode === "skirmish" ? "Wave " + state.battle.wave + " cleared. Press Enter for the next wave." :
          "Victory. Review spoils and choose any earned perks.",
        defeat: state.mode === "skirmish" ? "Skirmish ended on wave " + state.battle.wave + ". Best wave " + state.bestWave + "." :
          "Defeat. You can retry the battle.",
      }[screen]);
    }

    function openRoster(id) {
      state.returnScreen = state.screen;
      if (id) state.rosterId = id;
      show("roster");
    }

    function toggleOverlay(name) {
      state.overlay = state.overlay === name ? null : name;
      state.focus = null;
      state.buttons.length = 0;
      if (state.overlay) announce({ help: "Field manual.", pause: "Battle paused.", perks: "Choose a company perk." }[name]);
    }

    function toggleMute() {
      state.muted = Audio.setMuted(!state.muted);
      if (!state.shot) {
        try { localStorage.setItem(muteKey, String(state.muted)); } catch {}
      }
      announce(state.muted ? "Sound muted." : "Sound enabled.");
    }

    function cycleDifficulty() {
      state.difficulty = difficulties[(difficulties.indexOf(state.difficulty) + 1) % difficulties.length];
      if (!state.shot) {
        try { localStorage.setItem(difficultyKey, state.difficulty); } catch {}
      }
      announce(Campaign.DIFFICULTIES[state.difficulty] + " difficulty.");
    }

    function cycleEnemySpeed() {
      state.enemySpeed = enemySpeeds[(enemySpeeds.indexOf(state.enemySpeed) + 1) % enemySpeeds.length];
      if (!state.shot) {
        try { localStorage.setItem(speedKey, String(state.enemySpeed)); } catch {}
      }
      announce("Enemy phase speed " + state.enemySpeed + "x.");
    }

    function findUnit(id) {
      return state.battle?.units.find(unit => unit.id === id);
    }

    function refreshView() {
      const battle = state.battle;
      const unit = findUnit(state.selectedId);
      const moves = new Map();
      const attacks = [];
      const targets = new Map();
      state.view = { unit, moves, attacks, targets };
      if (battle?.phase !== "player" || battle.result || !active(unit) || unit.ap < 1) return;
      if (state.ability === null) {
        state.view.moves = Combat.computeMovementRange(battle, unit);
      }
      const ability = unit.abilities.find(entry => entry.id === state.ability);
      if (ability) {
        for (let y = 0; y < battle.map.height; y++) {
          for (let x = 0; x < battle.map.width; x++) {
            const tile = { x, y };
            const plan = Combat.previewAbility(battle, unit, ability.id, tile);
            if (plan) targets.set(tileKey(tile), plan);
          }
        }
        return;
      }
      for (const tile of Combat.computeAttackRange(battle, unit)) {
        const occupant = Combat.unitAt(battle, tile.x, tile.y);
        if (occupant?.side === unit.side) continue;
        attacks.push(tile);
        if (occupant) targets.set(tileKey(tile), Combat.forecastAttack(battle, unit, occupant));
      }
    }

    function selectHero(unit, { quiet = false } = {}) {
      if (!active(unit) || unit.side !== "player" || unit.role === "banner") return;
      state.selectedId = unit.id;
      state.inspectId = null;
      state.armed = null;
      state.ability = null;
      state.cursor = point(unit);
      refreshView();
      if (!quiet) {
        Audio.playSfx("select");
        announce(unit.name + " selected. " + unit.ap + " action points, " + unit.hp + " health.");
      }
    }

    function refreshIntent() {
      state.intents = state.battle.result ? [] : EnemyAI.telegraphEnemyIntent(state.battle);
      refreshThreat();
    }

    function refreshThreat() {
      state.threatTiles = state.threatOn ? EnemyAI.computeThreatRange(state.battle) : new Set();
    }

    function toggleThreat() {
      state.threatOn = !state.threatOn;
      threatChoices.set(state.battle.mapId, state.threatOn);
      refreshThreat();
      announce(state.threatOn ? "Enemy threat range shown." : "Enemy threat range hidden.");
    }

    function beginBattle(mode, mapId = state.mapId, seedOverride, { showThreat = false, wave = 1, heroes } = {}) {
      const mission = Campaign.CAMPAIGN.find(entry => entry.id === mapId);
      if (mode === "campaign" && (!mission || !state.save.unlocked.includes(mapId))) return;
      const seedForBattle = seedOverride ?? (mode === "skirmish" ? state.skirmishSeed :
        state.seed ?? Terrain.normalizeSeed(mapId));
      state.mode = mode;
      state.battleSeed = seedForBattle;
      state.battle = Combat.createBattle({
        mapId, seed: seedForBattle, skirmish: mode === "skirmish", wave,
        difficulty: state.difficulty, battleIndex: mode === "campaign" ? Campaign.CAMPAIGN.indexOf(mission) + 1 : 6,
        heroes: mode === "campaign" ? state.save.heroes : heroes,
      });
      state.threatOn = threatChoices.get(state.battle.mapId) ?? showThreat;
      threatChoices.set(state.battle.mapId, state.threatOn);
      state.objectiveTitle = null;
      state.result = null;
      state.undo = null;
      state.enemy = null;
      state.actingId = null;
      state.busyUntil = 0;
      state.hover = null;
      state.floats = [];
      state.motions.clear();
      state.flashes.clear();
      state.shake = null;
      state.mission = mission;
      state.before = heroesIn(state.battle).map(unit => ({ id: unit.id, xp: unit.xp, level: unit.level, scars: unit.scars }));
      show("battle");
      selectHero(heroesIn(state.battle).find(active), { quiet: true });
      refreshIntent();
      state.battle.log.push({ type: "note", text: "The company takes the field." });
    }

    function reroll() {
      state.skirmishSeed = (state.skirmishSeed + 1) >>> 0;
      beginBattle("skirmish");
    }

    function nextWave() {
      const battle = state.battle;
      const seed = Terrain.normalizeSeed(state.battleSeed + battle.wave);
      beginBattle("skirmish", undefined, seed, { wave: battle.wave + 1, heroes: Combat.carrySkirmishHeroes(battle) });
    }

    function canInput() {
      return state.battle?.phase === "player" && !state.battle.result && state.time >= state.busyUntil;
    }

    function preview() {
      const battle = state.battle;
      const unit = state.view?.unit;
      const probe = state.keyboard ? state.cursor : state.hover;
      const probed = probe && Combat.unitAt(battle, probe.x, probe.y);
      const target = findUnit(state.armed) ?? (probed?.side === "enemy" ? probed : findUnit(state.inspectId));
      const candidate = probe && state.ability && state.ability !== "basic" ?
        state.view.targets.get(tileKey(probe)) : null;
      if (candidate) {
        const index = candidate.targets.indexOf(probed);
        const forecastIndex = index >= 0 ? index : candidate.forecasts.findIndex(entry => entry.valid);
        return {
          target: candidate.targets[forecastIndex] ?? probed, plan: candidate,
          profile: candidate.forecasts[forecastIndex], ability: candidate.ability,
        };
      }
      if (!active(target) || !active(unit)) return null;
      const ability = unit.abilities.find(entry => entry.id === state.ability);
      return { target, ability, profile: Combat.forecastAttack(battle, unit, target, ability) };
    }

    function chooseAbility(index) {
      if (!canInput()) return;
      const unit = state.view?.unit;
      if (!active(unit) || unit.ap < 1) return;
      const ability = unit.abilities[index - 1];
      if (index > 0 && (!ability || unit.ap < ability.apCost || unit.cooldowns[ability.id])) return;
      const id = ability?.id ?? "basic";
      state.ability = state.ability === id ? null : id;
      state.armed = null;
      state.inspectId = null;
      refreshView();
      Audio.playSfx("select");
      announce(state.ability ? (ability?.name ?? "Basic attack") + ". Choose a highlighted target." : "Targeting cleared.");
    }

    function applyEvents(events, origins) {
      const now = state.time;
      const paths = new Map();
      const stepsPerTarget = new Map();
      let duration = 0;
      function floatText(event, target, start, label, color, { large, combo } = {}) {
        const stack = stepsPerTarget.get(target.id) ?? 0;
        stepsPerTarget.set(target.id, stack + 1);
        state.floats.push({ x: event.x, y: event.y, label, color, large, combo, stack, start,
          aboveIntent: target.side === "enemy" });
      }
      for (const event of events) {
        if (event.type === "move") {
          const path = paths.get(event.unitId) ?? [origins.get(event.unitId)];
          path.push(event);
          paths.set(event.unitId, path);
          continue;
        }
        const target = findUnit(event.unitId);
        const source = origins.get(event.sourceId);
        const stamp = now + (event.counter ? 200 : 0);
        let label, color, large;
        if (["hit", "miss", "crit"].includes(event.type)) {
          const forest = state.battle.map.tiles[event.y][event.x] === "forest";
          const why = forest ? "forest cover" : event.whyMiss?.split(",")[0].replace(/ [-+]\d+%$/, "").toLowerCase();
          label = event.type === "miss" ? "MISS — " + (why || "attack roll") :
            (event.type === "crit" ? "CRIT!  " : "") + (event.absorbed && !event.amount ? "BLOCK" : "−" + event.amount);
          color = event.type === "miss" ? "#e1eadf" : event.type === "crit" ? "#ffd273" : "#ff9164";
          large = event.type === "crit";
          if (event.type !== "miss") state.flashes.set(event.unitId, { start: stamp, color });
          if (source && !paths.has(event.sourceId)) {
            state.motions.set(event.sourceId, { start: stamp, duration: 250, lunge: true, path: [source, event] });
          }
          Audio.playSfx(event.type);
          duration = Math.max(duration, event.counter ? 475 : 315);
        } else if (event.type === "death") {
          label = "FALLEN"; color = "#ffb387";
          Audio.playSfx("death");
          large = true;
          duration = Math.max(duration, 440);
        } else if (event.status === "reinforcement") {
          state.floats.push({ label: "REINFORCEMENTS!", color: "#ffd69a", banner: true, start: stamp });
          Audio.playSfx("horn");
          duration = Math.max(duration, 720);
        } else if (event.abilityId) {
          Audio.playSfx("ability");
        } else if (event.type === "status") {
          const marks = {
            heal: ["+" + event.amount, "#9df2bd"], burn: ["BURN", "#ffac66"],
            hazard: ["−" + event.amount, "#ff9a63"], mark: ["MARKED", "#ffd685"],
            stun: ["STUN", "#f9d073"], shield: ["+" + event.amount + " SHIELD", "#a9dbff"],
            inspired: ["INSPIRED", "#e8d4ff"], escaped: ["SAFE", "#9df2bd"],
          };
          if (event.amount || ["stun", "escaped"].includes(event.status)) [label, color] = marks[event.status] ?? [];
          if (event.status === "heal") Audio.playSfx("heal");
          if (label) duration = Math.max(duration, 250);
        }
        if (large) state.shake = { start: stamp, power: event.type === "death" ? 4 : 6 };
        if (!target) continue;
        if (label) floatText(event, target, stamp, label, color, { large });
        if (event.combo) {
          const { markedBonus, flank, hazard } = event.combo;
          if (markedBonus) floatText(event, target, stamp, "MARKED +" + markedBonus, "#ffdb87", { combo: true });
          if (flank) floatText(event, target, stamp, "FLANK!", "#ffdb87", { combo: true });
          if (hazard === "fire") floatText(event, target, stamp, "INTO THE FIRE!", "#ffac66", { combo: true });
          if (hazard === "river") floatText(event, target, stamp, "INTO THE RIVER!", "#a9dbff", { combo: true });
        }
      }
      if (paths.size) Audio.playSfx("move");
      for (const [id, path] of paths) {
        const travel = Math.min(460, 110 * (path.length - 1));
        state.motions.set(id, { path, start: now, duration: travel });
        duration = Math.max(duration, travel + 40);
      }
      if (events.length) {
        const speech = events.find(event => event.status === "reinforcement") ??
          events.findLast(event => event.type !== "move") ?? events.at(-1);
        announce(speech.text);
      }
      state.busyUntil = now + (state.battle.result ? Math.max(730, duration) : duration);
    }

    function act(execute, undoMove = false) {
      const battle = state.battle;
      const unit = state.view.unit;
      const snapshot = undoMove ? Combat.snapshotState(battle) : null;
      const origins = new Map(battle.units.map(entry => [entry.id, point(entry)]));
      const events = execute();
      if (!events.length) return;
      if (undoMove) state.undo = { snapshot, selectedId: unit.id };
      else state.undo = null;
      state.armed = null;
      state.inspectId = null;
      state.ability = null;
      if (active(unit) && !sameTile(origins.get(unit.id), unit)) state.cursor = point(unit);
      if (!active(unit) && !battle.result) {
        selectHero(Combat.computeTurnOrder(battle, "player").find(hero => hero.ap > 0), { quiet: true });
      }
      refreshView();
      applyEvents(events, origins);
      refreshIntent();
    }

    function chooseTile(tile) {
      if (!tile || !canInput()) return;
      const battle = state.battle;
      const { unit, moves, targets } = state.view;
      const occupant = Combat.unitAt(battle, tile.x, tile.y);
      const key = tileKey(tile);
      if (state.ability && state.ability !== "basic") {
        const plan = targets.get(key);
        if (!plan) {
          announce("Choose a violet target for this ability.");
          return;
        }
        act(() => Combat.applyAbility(battle, unit, plan.ability.id, tile));
      } else if (occupant?.side === "player" && !occupant.role) {
        selectHero(occupant);
      } else if (occupant?.side === "enemy") {
        state.inspectId = occupant.id;
        if (targets.get(key)?.valid && occupant.id === state.armed) {
          act(() => Combat.resolveAttack(battle, unit, occupant));
        } else if (targets.get(key)?.valid) {
          state.armed = occupant.id;
          Audio.playSfx("select");
          announce(occupant.name + " targeted. Click again or press Enter to attack.");
        } else {
          state.armed = null;
          announce(occupant.name + ". " + (unit?.ap ? Combat.forecastAttack(battle, unit, occupant).reason : "Select a hero with AP."));
        }
      } else if (moves.has(key)) {
        act(() => Combat.moveUnit(battle, unit, moves.get(key).path), true);
      } else {
        state.inspectId = null;
        state.armed = null;
      }
    }

    function undoMove() {
      if (!canInput() || !state.undo) return;
      Combat.restoreSnapshot(state.battle, state.undo.snapshot);
      selectHero(findUnit(state.undo.selectedId), { quiet: true });
      state.undo = null;
      state.motions.clear();
      state.flashes.clear();
      state.floats = [];
      state.shake = null;
      refreshIntent();
      Audio.playSfx("ui");
      announce("Movement undone.");
    }

    function cycleHero(reverse = false) {
      if (!canInput()) return;
      const party = Combat.computeTurnOrder(state.battle, "player").filter(unit => unit.ap > 0);
      if (!party.length) {
        announce("All action points spent. Press Space to end your turn.");
        return;
      }
      const current = party.findIndex(unit => unit.id === state.selectedId);
      const index = current < 0 ? (reverse ? party.length - 1 : 0) :
        (current + (reverse ? -1 : 1) + party.length) % party.length;
      selectHero(party[index]);
    }

    function endTurn() {
      if (!canInput()) return;
      const battle = state.battle;
      const remaining = heroesIn(battle).reduce((total, unit) => total + unit.ap, 0);
      battle.log.push({ type: "note", text: remaining ? "Turn ended with " + remaining + " AP unused." : "The company yields the field." });
      const origins = new Map(battle.units.map(unit => [unit.id, point(unit)]));
      state.undo = null;
      state.armed = null;
      state.inspectId = null;
      state.ability = null;
      Audio.playSfx("endturn");
      applyEvents(Combat.startSideTurn(battle, "enemy"), origins);
      state.enemy = { order: Combat.computeTurnOrder(battle, "enemy").map(unit => unit.id),
        action: null, due: Math.max(state.busyUntil, state.time + 280) };
      refreshView();
      refreshIntent();
      announce("Enemy phase. Watch their marked intentions.");
    }

    function enemyStep() {
      const flow = state.enemy;
      const battle = state.battle;
      if (!flow || state.time < flow.due || battle.result) return;
      const enemy = findUnit(flow.order[0]);
      if (!active(enemy) || enemy.ap <= 0) {
        state.actingId = null;
        if (!flow.order.length) {
          const origins = new Map(battle.units.map(unit => [unit.id, point(unit)]));
          state.enemy = null;
          const events = Combat.startSideTurn(battle, "player");
          applyEvents(events, origins);
          const selection = findUnit(state.selectedId);
          if (!active(selection) || selection.ap === 0) {
            selectHero(Combat.computeTurnOrder(battle, "player").find(unit => unit.ap > 0), { quiet: true });
          }
          refreshView();
          refreshIntent();
          if (!battle.result && !events.some(event => event.status === "reinforcement")) {
            announce("Turn " + battle.turn + ". Your company acts.");
          }
        } else {
          flow.order.shift();
        }
        return;
      }
      if (!flow.action) {
        flow.action = EnemyAI.chooseEnemyAction(battle, enemy);
        state.actingId = enemy.id;
        state.intents = state.intents.map(intent => intent.unitId === enemy.id ? flow.action : intent);
        flow.due = state.time + (flow.action.action === "hold" ? 115 : 255);
        return;
      }
      const action = flow.action;
      const origins = new Map(battle.units.map(unit => [unit.id, point(unit)]));
      let events = [];
      if (action.action === "attack") {
        events = Combat.resolveAttack(battle, enemy, Combat.unitAt(battle, action.targetTile.x, action.targetTile.y));
      } else if (action.action === "ability") {
        events = Combat.applyAbility(battle, enemy, action.abilityId, action.targetTile);
      } else if (action.action === "move") {
        events = Combat.moveUnit(battle, enemy, action.path);
      }
      if (!events.length) Combat.endUnitTurn(battle, enemy);
      applyEvents(events, origins);
      refreshIntent();
      flow.action = null;
      flow.due = Math.max(state.busyUntil, state.time + 100) + 65;
    }

    function finishBattle() {
      const battle = state.battle;
      const isCampaign = state.mode === "campaign";
      const firstVictory = isCampaign && battle.result === "victory" && !state.save.completed.includes(battle.mapId);
      if (isCampaign) {
        Campaign.applyBattleResult(state.save, battle.mapId, battle);
        storeSave();
      } else {
        state.bestWave = Math.max(state.bestWave, battle.wave, state.shot ? 0 : loadBestWave());
        if (!state.shot) {
          try { localStorage.setItem(bestWaveKey, String(state.bestWave)); } catch {}
        }
      }
      const party = heroesIn(battle);
      const after = isCampaign ? state.save.heroes : party;
      state.result = {
        turns: Math.min(battle.turn, battle.turnLimit),
        defeated: battle.units.filter(unit => unit.side === "enemy" && !unit.alive).length,
        survivors: party.filter(unit => unit.alive).length,
        reward: firstVictory ? state.mission.reward.xp : 0,
        reason: party.every(unit => !unit.alive) ? "The company fell." :
          battle.objective.type === "protect-banner" && battle.units.some(unit => unit.role === "banner" && !unit.alive) ?
            "The standard fell." : "The company ran out of time.",
        rows: state.before.map(before => {
          const current = after.find(hero => hero.id === before.id);
          const fought = party.find(hero => hero.id === before.id);
          return { ...current, fell: !fought.alive, gained: totalXp(current) - totalXp(before), promoted: current.level > before.level };
        }),
      };
      show(battle.result);
      Audio.playSfx(battle.result);
    }

    function takePerk(id) {
      const hero = pendingHero(state.save);
      if (!hero || !Campaign.chooseHeroPerk(state.save, hero.id, id)) return;
      storeSave();
      Audio.playSfx("ability");
      announce(ashfall.Heroes.PERK_BY_ID[id].name + " earned.");
      state.focus = null;
      if (!pendingHero(state.save) && state.overlay === "perks") toggleOverlay("perks");
    }

    function leaveResult() {
      if (state.mode === "campaign") show("campaign");
      else show("title");
    }

    function back() {
      if (state.overlay) toggleOverlay(state.overlay);
      else if (state.screen === "battle") {
        if (state.ability || state.armed || state.inspectId) {
          state.ability = null; state.armed = null; state.inspectId = null;
          refreshView();
        } else toggleOverlay("pause");
      } else if (state.screen === "roster") show(state.returnScreen);
      else if (state.screen === "campaign") show("title");
      else if (state.screen === "victory" && state.mode === "campaign" && pendingHero(state.save)) {
        announce("Choose the earned perks before continuing.");
      } else if (state.screen !== "title") leaveResult();
    }

    function selectMission(id) {
      if (!Campaign.CAMPAIGN.some(entry => entry.id === id)) return;
      if (state.mapId === id && state.save.unlocked.includes(id)) beginBattle("campaign", id);
      else state.mapId = id;
    }

    const commands = {
      campaign: () => show("campaign"), title: () => show("title"),
      roster: openRoster, portrait: id => { state.rosterId = id; }, mission: selectMission,
      deploy: () => beginBattle("campaign"), skirmish: () => beginBattle("skirmish"), reroll,
      help: () => toggleOverlay("help"), perks: () => toggleOverlay("perks"), mute: toggleMute,
      difficulty: cycleDifficulty, threat: toggleThreat, speed: cycleEnemySpeed, nextWave,
      ability: chooseAbility, end: endTurn, undo: undoMove, back,
      resume: () => toggleOverlay(state.overlay), leave: leaveResult,
      finish: () => { if (state.mode !== "campaign" || !pendingHero(state.save)) leaveResult(); },
      retry: () => beginBattle(state.mode, state.battle.mapId, state.battleSeed),
      perk: takePerk,
      queue: id => {
        if (!canInput()) return;
        const unit = findUnit(id);
        if (!active(unit)) return;
        if (unit.side === "player") selectHero(unit);
        else {
          state.cursor = point(unit);
          state.inspectId = id;
          state.armed = null;
        }
      },
    };

    function invoke(button) {
      if (!button?.enabled) return;
      Audio.playSfx("ui");
      commands[button.action]?.(button.value);
    }

    function gesture() {
      if (!state.shot) Audio.ensureAudio();
      if (!state.frozen) return;
      const next = performance.now();
      for (const floater of state.floats) floater.start += next - state.time;
      state.shake = null;
      state.pathOverride = null;
      state.frozen = false;
      state.time = next;
      lastFrameTime = next;
    }

    function canvasPoint(event) {
      const rect = canvas.getBoundingClientRect();
      return { x: (event.clientX - rect.left) * 1280 / rect.width, y: (event.clientY - rect.top) * 800 / rect.height };
    }

    function hitButton(where) {
      return state.buttons.findLast(({ x, y, w, h }) => where.x >= x && where.x < x + w && where.y >= y && where.y < y + h);
    }

    function followPointer(event) {
      state.keyboard = false;
      state.focus = null;
      state.pointer = canvasPoint(event);
      const target = hitButton(state.pointer);
      state.hover = state.screen === "battle" && !state.overlay && !target ?
        Render.tileAt(state.battle.map, state.pointer) : null;
      canvas.style.cursor = target?.enabled || state.hover ? "pointer" : "default";
    }

    canvas.addEventListener("pointermove", event => { if (!state.frozen) followPointer(event); });
    canvas.addEventListener("pointerleave", () => {
      state.pointer = null;
      if (!state.frozen) state.hover = null;
    });
    canvas.addEventListener("pointerdown", event => {
      if (event.button !== 0) return;
      event.preventDefault();
      canvas.focus({ preventScroll: true });
      gesture();
      followPointer(event);
      const target = hitButton(state.pointer);
      if (target) invoke(target);
      else if (state.screen === "battle" && !state.overlay && canInput()) {
        if (state.hover) state.cursor = state.hover;
        chooseTile(state.hover);
      }
      draw();
    });
    canvas.addEventListener("contextmenu", event => event.preventDefault());

    function focusButton(direction) {
      const buttons = state.buttons.filter(entry => entry.enabled);
      const index = buttons.findIndex(entry => entry.key === state.focus);
      if (!buttons.length) return;
      const next = index < 0 ? (direction > 0 ? 0 : buttons.length - 1) :
        (index + direction + buttons.length) % buttons.length;
      state.focus = buttons[next].key;
      announce(buttons[next].label);
    }

    const cursorKeys = {
      arrowleft: [-1, 0], a: [-1, 0], arrowright: [1, 0], d: [1, 0],
      arrowup: [0, -1], w: [0, -1], arrowdown: [0, 1], s: [0, 1],
    };

    function keyDown(event) {
      if (event.altKey || event.metaKey || event.ctrlKey) return;
      const key = event.key.toLowerCase();
      const boardOpen = state.screen === "battle" && !state.overlay;
      if (!["enter", "escape", "tab", " ", "f", "h", "m", "r", "t", "u", "1", "2", "3", "4", ...Object.keys(cursorKeys)].includes(key)) return;
      event.preventDefault();
      if (event.repeat && !(boardOpen && cursorKeys[key])) return;
      gesture();
      if (boardOpen && canInput() && !state.keyboard && key === "enter") {
        const armed = findUnit(state.armed);
        if (armed) state.cursor = point(armed);
        else if (state.hover) state.cursor = state.hover;
      }
      state.keyboard = true;
      state.pointer = null;
      if (key === "h") toggleOverlay("help");
      else if (key === "m") toggleMute();
      else if (key === "escape") back();
      else if (boardOpen) {
        if (cursorKeys[key] && canInput()) {
          const [dx, dy] = cursorKeys[key];
          const { width, height } = state.battle.map;
          const tile = state.cursor ?? { x: 0, y: 0 };
          state.cursor = { x: Math.max(0, Math.min(width - 1, tile.x + dx)),
            y: Math.max(0, Math.min(height - 1, tile.y + dy)) };
          if (!sameTile(tile, state.cursor)) {
            state.inspectId = null;
            state.armed = null;
          }
        } else if (key === "tab") cycleHero(event.shiftKey);
        else if (key === "enter") chooseTile(state.cursor);
        else if (key === " ") endTurn();
        else if (key === "t") toggleThreat();
        else if (key === "f") cycleEnemySpeed();
        else if (key === "u") undoMove();
        else if (key === "r" && state.mode === "skirmish" && canInput()) reroll();
        else if (/^[1-4]$/.test(key)) chooseAbility(Number(key) - 1);
      } else if (key === "d" && !state.overlay && state.screen === "title") cycleDifficulty();
      else if (key === "tab") focusButton(event.shiftKey ? -1 : 1);
      else if (key === "enter") {
        const focused = state.buttons.find(entry => entry.key === state.focus);
        if (focused) invoke(focused);
        else if (state.overlay === "help" || state.overlay === "pause") back();
        else if (!state.overlay && state.screen === "title") show("campaign");
        else if (!state.overlay && state.screen === "campaign") beginBattle("campaign");
        else if (!state.overlay && state.screen === "defeat") {
          if (state.mode === "campaign") commands.retry();
          else leaveResult();
        } else if (!state.overlay && state.screen === "victory") {
          if (state.mode === "skirmish") nextWave();
          else commands.finish();
        }
      } else if (key === "r" && state.mode === "skirmish" && !state.overlay &&
          (state.screen === "victory" || state.screen === "defeat")) reroll();
      else if (/^[1-3]$/.test(key) && (state.overlay === "perks" ||
          (!state.overlay && state.screen === "victory" && state.mode === "campaign"))) {
        const hero = pendingHero(state.save);
        const choice = hero && Combat.levelUpChoices(hero)[Number(key) - 1];
        if (choice) takePerk(choice.id);
      }
      draw();
    }
    document.addEventListener("keydown", keyDown);

    function draw() {
      const { width, height } = canvas.getBoundingClientRect();
      const scale = globalThis.devicePixelRatio || 1;
      const w = Math.max(1, Math.round(width * scale));
      const h = Math.max(1, Math.round(height * scale));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      ctx.setTransform(w / 1280, 0, 0, h / 800, 0, 0);
      state.buttons.length = 0;
      Render.draw(ctx, state, { preview: state.screen === "battle" ? preview() : null, pendingHero: pendingHero(state.save) });
    }

    function frame(frameTime) {
      if (!state.frozen) {
        const speed = state.screen === "battle" && state.battle.phase === "enemy" ? state.enemySpeed : 1;
        state.time += Math.max(0, frameTime - lastFrameTime) * speed;
        lastFrameTime = frameTime;
        const time = state.time;
        for (const [id, motion] of state.motions) if (time > motion.start + motion.duration) state.motions.delete(id);
        for (const [id, flash] of state.flashes) if (time > flash.start + 320) state.flashes.delete(id);
        state.floats = state.floats.filter(floater => time - floater.start < 1270);
        if (state.screen === "battle" && !state.overlay) {
          if (state.battle.result && time >= state.busyUntil) finishBattle();
          else if (state.battle.phase === "enemy") enemyStep();
        }
      }
      if (!state.frozen) draw();
      requestAnimationFrame(frame);
    }
    globalThis.addEventListener("resize", draw);

    if (!shot) {
      try {
        state.muted = localStorage.getItem(muteKey) === "true";
        const savedDifficulty = localStorage.getItem(difficultyKey);
        if (Object.hasOwn(Campaign.DIFFICULTIES, savedDifficulty)) state.difficulty = savedDifficulty;
        const speed = Number(localStorage.getItem(speedKey));
        if (enemySpeeds.includes(speed)) state.enemySpeed = speed;
      } catch {}
    }
    Audio.setSilent(Boolean(shot));
    Audio.setMuted(state.muted);
    if (!shot) Audio.startMusic();
    globalThis.__ashfall = { state };
    setup?.({ state, show, beginBattle, selectHero, refreshView, refreshIntent, finishBattle });
    draw();
    requestAnimationFrame(frame);
  }

  ashfall.UI = { start };
})();
