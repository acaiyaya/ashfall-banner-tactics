(function () {
  "use strict";

  const ashfall = globalThis.Ashfall ??= {};
  const Combat = ashfall.Combat ?? require("./combat-engine.js");
  const Terrain = ashfall.Terrain ?? require("./terrain-and-maps.js");
  const directions = [[0, -1], [1, 0], [0, 1], [-1, 0]];
  const keyOf = tile => tile.x + "," + tile.y;
  const distance = (first, second) => Combat.manhattan(first.x, first.y, second.x, second.y);

  function opposingUnits(state, unit) {
    return state.units.filter(other => other.alive && !other.escaped && other.side !== unit.side);
  }

  function expectedDamage(profile) {
    if (!profile?.valid) return 0;
    const critical = profile.critChance / 100;
    const ordinary = (profile.damageMin + profile.damageMax) / 2;
    const criticalDamage = (profile.critDamageMin + profile.critDamageMax) / 2;
    return profile.hitChance / 100 * (ordinary * (1 - critical) + criticalDamage * critical);
  }

  function attackValue(profile, target) {
    if (!profile?.valid) return -Infinity;
    const possibleKill = profile.damageMin >= target.hp ? 18 :
      profile.damageMax >= target.hp ? 11 : profile.critChance && profile.critDamageMax >= target.hp ? 4 : 0;
    const wounded = 1 - target.hp / target.maxHp;
    return 4 + Math.min(target.hp, expectedDamage(profile)) * 1.4 + possibleKill * profile.hitChance / 100 +
      (target.status.mark ? 8 : 0) + wounded * 3 + (target.role === "banner" ? 6 : 0) -
      expectedDamage(profile.counter) * 0.65;
  }

  function distanceField(state, goals) {
    const steps = new Map(goals.map(goal => [keyOf(goal), 0]));
    const queue = [...goals];
    for (let index = 0; index < queue.length; index++) {
      const tile = queue[index];
      const nextDistance = steps.get(keyOf(tile)) + 1;
      for (const [dx, dy] of directions) {
        const next = { x: tile.x + dx, y: tile.y + dy };
        const key = keyOf(next);
        if (!steps.has(key) && Terrain.isPassable(state.map, next.x, next.y)) {
          steps.set(key, nextDistance);
          queue.push(next);
        }
      }
    }
    return steps;
  }

  function gateGoals(state, unit) {
    if (unit.side !== "player" || !["escape", "reach-gate"].includes(state.objective.type)) return [];
    const goals = [];
    for (let y = 0; y < state.map.height; y++) {
      for (let x = 0; x < state.map.width; x++) {
        if (state.map.tiles[y][x] === "gate" &&
            (!state.objective.tile || distance(state.objective.tile, { x, y }) === 0)) goals.push({ x, y });
      }
    }
    return goals;
  }

  function shootingPosition(state, unit, tile, foes) {
    let value = 0;
    for (const foe of foes) {
      const separation = distance(tile, foe);
      if (separation < unit.minRange || separation > unit.range ||
          !Combat.hasLineOfSight(state, tile.x, tile.y, foe.x, foe.y)) continue;
      const prioritization = (foe.status.mark ? 3 : 0) + (foe.hp <= unit.damage ? 2 : 0);
      value = Math.max(value, 7 + prioritization);
    }
    return value;
  }

  function movementScorer(state, unit, foes) {
    const gates = gateGoals(state, unit);
    const goals = gates.length ? gates : foes;
    const field = distanceField(state, goals);
    const nearest = tile => Math.min(...foes.map(foe => distance(tile, foe)), state.map.width + state.map.height);
    const perimeter = state.map.width + state.map.height;
    const stepsToGoal = tile => field.get(keyOf(tile)) ??
      perimeter + Math.min(...goals.map(goal => distance(tile, goal)), perimeter);
    const oldDistance = stepsToGoal(unit);
    const oldShot = shootingPosition(state, unit, unit, foes);
    const oldNearest = nearest(unit);
    const oldFire = Combat.isBurningTile(state, unit.x, unit.y);
    const ideal = unit.range >= 3 ? Math.max(unit.minRange, Math.min(4, unit.range - 1)) : 1;

    return (tile, cost) => {
      const burning = Combat.isBurningTile(state, tile.x, tile.y);
      if (gates.some(gate => distance(gate, tile) === 0)) return 95 - cost;
      let score = -2 - cost * 0.25;
      const progress = oldDistance - stepsToGoal(tile);
      score += progress * (gates.length ? 5.2 : oldShot ? 0.5 : 2.6);
      const shot = shootingPosition(state, unit, tile, foes);
      score += (shot - oldShot) * (unit.ap > 1 ? 1.45 : 0.9);
      const newNearest = nearest(tile);
      if (unit.range >= 3 && (oldShot || shot)) {
        score += (Math.abs(oldNearest - ideal) - Math.abs(newNearest - ideal)) * 2.4;
        if (newNearest < unit.minRange) score -= 4;
      }
      if (unit.status.burn && unit.hp <= 5 && newNearest > oldNearest) score += 2;
      if (burning) score -= 36;
      else if (oldFire) score += 65;

      const oldHeight = Terrain.elevationOf(state.map, unit.x, unit.y);
      const newHeight = Terrain.elevationOf(state.map, tile.x, tile.y);
      const oldCover = Terrain.coverBonus(state.map, unit.x, unit.y);
      const newCover = Terrain.coverBonus(state.map, tile.x, tile.y);
      score += (newHeight - oldHeight) * 2 + (newCover - oldCover) * 0.07;
      if (unit.hp < unit.maxHp && state.map.tiles[tile.y][tile.x] === "shrine") score += 4;
      return score;
    };
  }

  function neighborhood(centers) {
    const tiles = new Map();
    for (const center of centers) {
      for (const [dx, dy] of [[0, 0], ...directions]) {
        const tile = { x: center.x + dx, y: center.y + dy };
        tiles.set(keyOf(tile), tile);
      }
    }
    return [...tiles.values()];
  }

  function abilitySelections(unit, ability, allies, foes) {
    switch (ability.kind) {
      case "damage":
      case "push":
      case "stun":
      case "mark":
      case "ignite":
        return foes;
      case "shield":
      case "heal":
        return allies;
      case "buff":
        return ability.radius ? [unit] : allies;
      case "heal-aoe":
        return neighborhood(allies);
      case "aoe":
        return neighborhood(foes);
      case "dash": {
        const tiles = [];
        for (let dx = -ability.range; dx <= ability.range; dx++) {
          const remaining = ability.range - Math.abs(dx);
          for (let dy = -remaining; dy <= remaining; dy++) tiles.push({ x: unit.x + dx, y: unit.y + dy });
        }
        return tiles;
      }
      case "wall":
        return neighborhood(allies.filter(ally => ally.role === "banner"));
      default:
        return [];
    }
  }

  function pushValue(state, unit, target, distanceToPush) {
    const dx = target.x - unit.x;
    const dy = target.y - unit.y;
    const stepX = Math.abs(dx) >= Math.abs(dy) ? Math.sign(dx) : 0;
    const stepY = stepX ? 0 : Math.sign(dy);
    let value = 1;
    for (let step = 1; step <= distanceToPush; step++) {
      const x = target.x + stepX * step;
      const y = target.y + stepY * step;
      if (state.map.tiles[y]?.[x] === "river") return value + 10;
      const blocker = Combat.unitAt(state, x, y);
      if (blocker) return value + (blocker.side === unit.side ? -2 : 3);
      if (!Terrain.isPassable(state.map, x, y)) return value + 3;
      if (Combat.isBurningTile(state, x, y)) value += 7;
    }
    return value;
  }

  function abilityValue(state, unit, plan, scoreMovement, foes) {
    const { ability, targets, tile, forecasts } = plan;
    const [target] = targets;
    const healingValue = ally => {
      const healing = Math.min(ability.power, ally.maxHp - ally.hp);
      return healing * (ally.hp * 2 <= ally.maxHp ? 2.6 : 1.7) + (ally.status.burn ? 6 : 0);
    };
    switch (ability.kind) {
      case "damage":
        return attackValue(forecasts[0], target) + 0.5;
      case "push":
        return attackValue(forecasts[0], target) + pushValue(state, unit, target, ability.distance) *
          forecasts[0].hitChance / 100;
      case "stun":
        return attackValue(forecasts[0], target) + (target.status.stun ? 0 : 9 * forecasts[0].hitChance / 100);
      case "mark":
        return target.status.mark ? 0 : 9 + (target.hp > unit.damage ? 3 : 0);
      case "heal":
      case "heal-aoe":
        return targets.reduce((total, ally) => total + healingValue(ally), 0) - (ability.apCost - 1) * 6;
      case "shield":
        return Math.max(0, ability.power - target.status.shield) *
          (foes.some(foe => distance(foe, target) <= foe.range + 1) ? 2.4 : 0.5) *
          (target.role === "banner" ? 1.45 : 1);
      case "buff": {
        const fresh = targets.filter(ally => ally.status.inspired < ability.power && ally.role !== "banner");
        if (ability.radius) {
          const engaged = fresh.filter(ally => foes.some(foe => distance(ally, foe) <= ally.range + ally.move));
          return fresh.length * 7 + engaged.length * 2;
        }
        const shield = Math.max(0, ability.shield - target.status.shield);
        return fresh.length * 7 + shield * (foes.some(foe => distance(foe, target) <= foe.range + 1) ? 2.2 : 0.5);
      }
      case "aoe":
        return targets.reduce((total, affected, index) => total +
          (affected.side === unit.side ? -3 * expectedDamage(forecasts[index]) : attackValue(forecasts[index], affected)), 0) - 6;
      case "ignite": {
        const occupant = Combat.unitAt(state, tile.x, tile.y);
        return occupant && occupant.side !== unit.side && !Combat.isBurningTile(state, tile.x, tile.y) ?
          10 + (occupant.status.burn ? 0 : 3) : 0;
      }
      case "dash":
        return scoreMovement(tile, distance(unit, tile)) - (ability.id === "fire-step" ? 4 : 2);
      case "wall":
        return foes.some(foe => distance(foe, tile) <= 1) ? 7 : 0;
      default:
        return -Infinity;
    }
  }

  function chooseAction(state, unit) {
    const hold = { unitId: unit.id, action: "hold", targetId: null, targetTile: null, text: unit.name + " holds position." };
    if (!unit.alive || unit.escaped || unit.ap < 1 || state.result || unit.stunnedThisTurn) return hold;

    const foes = opposingUnits(state, unit);
    const allies = state.units.filter(other => other.alive && !other.escaped && other.side === unit.side);
    const scoreMovement = movementScorer(state, unit, foes);
    let best = hold;
    let bestScore = 0;
    const consider = (score, action, target, tile, text, extra = {}) => {
      if (score <= bestScore) return;
      bestScore = score;
      best = {
        unitId: unit.id, action, targetId: target?.id ?? null,
        targetTile: tile ? { x: tile.x, y: tile.y } : null, text, ...extra,
      };
    };

    for (const foe of foes) {
      const forecast = Combat.forecastAttack(state, unit, foe);
      consider(attackValue(forecast, foe), "attack", foe, foe, unit.name + " aims at " + foe.name + ".");
    }
    for (const ability of unit.abilities) {
      if (unit.ap < ability.apCost || unit.cooldowns[ability.id] > 0) continue;
      for (const selection of abilitySelections(unit, ability, allies, foes)) {
        const plan = Combat.previewAbility(state, unit, ability.id, selection);
        if (!plan) continue;
        const occupant = Combat.unitAt(state, plan.tile.x, plan.tile.y);
        consider(abilityValue(state, unit, plan, scoreMovement, foes), "ability", occupant, plan.tile,
          unit.name + " prepares " + ability.name + ".", { abilityId: ability.id });
      }
    }
    for (const { path, cost } of Combat.computeMovementRange(state, unit).values()) {
      const tile = path[path.length - 1];
      const label = Combat.isBurningTile(state, unit.x, unit.y) ? " retreats from the fire." : " advances.";
      consider(scoreMovement(tile, cost), "move", null, tile, unit.name + label, { path });
    }
    return best;
  }

  function chooseEnemyAction(state, enemy) {
    if (state.phase === enemy.side || state.result) return chooseAction(state, enemy);
    const simulated = Combat.snapshotState(state);
    Combat.startSideTurn(simulated, enemy.side);
    return chooseAction(simulated, simulated.units.find(unit => unit.id === enemy.id) ?? enemy);
  }

  function telegraphEnemyIntent(state) {
    const simulated = Combat.snapshotState(state);
    const intents = new Map();
    runPhase(simulated, "enemy", intents);
    const byId = new Map(simulated.units.map(unit => [unit.id, unit]));
    return Combat.computeTurnOrder(state, "enemy").map(enemy => intents.get(enemy.id) ??
      chooseAction(simulated, byId.get(enemy.id)));
  }

  function computeThreatRange(state) {
    const threatened = new Set();
    if (state.result) return threatened;
    const projected = state.phase === "enemy" ? state : Combat.snapshotState(state);
    if (projected !== state) Combat.startSideTurn(projected, "enemy");
    if (projected.result) return threatened;
    for (const enemy of Combat.computeTurnOrder(projected, "enemy")) {
      if (enemy.ap < 1 || enemy.stunnedThisTurn) continue;
      const origins = [enemy];
      if (enemy.ap > 1) {
        for (const { path } of Combat.computeMovementRange(projected, enemy).values()) origins.push(path.at(-1));
      }
      for (const origin of origins) {
        for (const tile of Combat.computeAttackRange(projected, enemy, origin)) threatened.add(keyOf(tile));
      }
    }
    return threatened;
  }

  function executeAction(state, unit, action) {
    switch (action.action) {
      case "attack":
        return Combat.resolveAttack(state, unit, Combat.unitAt(state, action.targetTile.x, action.targetTile.y));
      case "ability":
        return Combat.applyAbility(state, unit, action.abilityId, action.targetTile);
      case "move":
        return Combat.moveUnit(state, unit, action.path);
      default:
        Combat.endUnitTurn(state, unit);
        return [];
    }
  }

  function runPhase(state, side, intents) {
    if (state.result) return [];
    const events = Combat.startSideTurn(state, side);
    for (const unit of Combat.computeTurnOrder(state, side)) {
      let action = chooseAction(state, unit);
      intents?.set(unit.id, action);
      while (!state.result && unit.alive && !unit.escaped && unit.ap > 0) {
        const resolution = executeAction(state, unit, action);
        events.push(...resolution);
        if (!resolution.length) Combat.endUnitTurn(state, unit);
        if (unit.ap > 0) action = chooseAction(state, unit);
      }
    }
    events.push(...Combat.startSideTurn(state, side === "enemy" ? "player" : "enemy"));
    return events;
  }

  function runEnemyPhase(state) {
    return runPhase(state, "enemy");
  }

  function runHeroAutoPhase(state) {
    return runPhase(state, "player");
  }

  const namespace = Object.assign(ashfall.EnemyAI ??= {}, {
    telegraphEnemyIntent, computeThreatRange, chooseEnemyAction, runEnemyPhase, runHeroAutoPhase,
  });
  if (typeof module !== "undefined") module.exports = namespace;
})();
