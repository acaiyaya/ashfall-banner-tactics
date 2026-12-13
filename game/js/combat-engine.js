(function () {
  "use strict";

  const ashfall = globalThis.Ashfall ??= {};
  const Terrain = ashfall.Terrain ?? require("./terrain-and-maps.js");
  const Roster = ashfall.Heroes ?? require("./heroes-and-abilities.js");
  const directions = [[0, -1], [1, 0], [0, 1], [-1, 0]];
  const directAttackKinds = new Set(["damage", "push", "stun"]);
  const flammableTerrain = new Set(["plain", "forest", "hill", "burning", "ash", "road"]);
  const clone = value => JSON.parse(JSON.stringify(value));
  const tileKey = (x, y) => x + "," + y;
  const active = unit => unit?.alive && !unit.escaped;
  const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
  const MUTATORS = {
    "ember-storm": { name: "Ember Storm", effect: "+20 percentage points to fire spread", spreadBonus: .20 },
    "iron-host": { name: "Iron Host", effect: "Enemies gain +1 armor", enemyArmor: 1 },
    "swift-ash": { name: "Swift Ash", effect: "Enemies gain +1 movement", enemyMove: 1 },
    "thin-air": { name: "Thin Air", effect: "All attacks have −8% hit and +6% crit", hit: -8, crit: 6 },
    "generous-shrines": { name: "Generous Shrines", effect: "Shrines restore twice as much HP", shrineMultiplier: 2 },
  };
  const mutatorIds = Object.keys(MUTATORS);
  const extraSkirmishSpawns = [
    [9, 4, "ember-imp"], [12, 4, "ash-spearman"], [12, 3, "cinder-archer"],
    [9, 5, "fire-hound"], [9, 3, "ash-spearman"], [11, 2, "smoke-wraith"],
    [12, 5, "slag-brute"], [10, 6, "ember-imp"], [11, 7, "cinder-archer"],
    [9, 6, "fire-hound"],
  ];

  function createRng(seed = 0) {
    let current = Terrain.normalizeSeed(seed);
    function random() {
      current = (current + 0x6D2B79F5) >>> 0;
      let mixed = Math.imul(current ^ (current >>> 15), current | 1);
      mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
      return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
    }
    random.getState = () => current;
    return random;
  }

  function roll(state) {
    const random = createRng(state.rngState);
    const number = random();
    state.rngState = random.getState();
    return number;
  }

  function inBounds(state, x, y) {
    return Number.isInteger(x) && Number.isInteger(y) &&
      x >= 0 && y >= 0 && x < state.map.width && y < state.map.height;
  }

  function unitAt(state, x, y) {
    return state.units.find(unit => active(unit) && unit.x === x && unit.y === y) ?? null;
  }

  function manhattan(x0, y0, x1, y1) {
    return Math.abs(x0 - x1) + Math.abs(y0 - y1);
  }

  function distanceBetween(first, second) {
    return manhattan(first.x, first.y, second.x, second.y);
  }

  function isBurningTile(state, x, y) {
    return Object.hasOwn(state.burningTiles, tileKey(x, y));
  }

  function rollSkirmishMutator(seed, wave) {
    const random = createRng(Terrain.normalizeSeed(seed) + wave);
    return mutatorIds[Math.floor(random() * mutatorIds.length)];
  }

  function scaleEnemyForBattle(enemy, { difficulty = "standard", battleIndex = 1, wave, mutator }) {
    if (difficulty === "story") {
      enemy.maxHp = Math.max(6, enemy.maxHp - 2);
      enemy.damage = Math.max(2, enemy.damage - 1);
    } else if (difficulty === "iron") {
      enemy.maxHp += 3;
      enemy.damage++;
      enemy.accuracy += 5;
    }
    if (battleIndex >= 9) {
      enemy.maxHp += 2;
      if (enemy.type === "ember-captain" || enemy.type === "slag-brute") enemy.armor++;
    } else if (battleIndex >= 5) enemy.maxHp++;
    if (wave) {
      enemy.maxHp += wave - 1;
      enemy.damage += Math.floor(wave / 3);
    }
    enemy.armor += MUTATORS[mutator]?.enemyArmor ?? 0;
    enemy.move += MUTATORS[mutator]?.enemyMove ?? 0;
    enemy.hp = enemy.maxHp;
    return enemy;
  }

  function createBattle({ mapId, map, heroes, seed = 0, skirmish = false,
    difficulty = "standard", battleIndex = 1, wave = 1,
    mutator = skirmish ? rollSkirmishMutator(seed, wave) : null } = {}) {
    if (skirmish && (!Number.isSafeInteger(wave) || wave < 1)) throw new Error("Invalid skirmish wave.");
    if (mutator !== null && !Object.hasOwn(MUTATORS, mutator)) throw new Error("Unknown mutator: " + mutator);
    const source = map ?? (skirmish ? Terrain.generateSkirmishMap(seed) :
      Terrain.CAMPAIGN_MAPS.find(entry => entry.id === (mapId ?? Terrain.CAMPAIGN_MAPS[0].id)));
    if (!source) throw new Error("Unknown battle map: " + mapId);
    const board = clone(source.tiles ? source : { ...source, ...Terrain.parseMap(source.rows) });
    const selected = heroes ?? Roster.HEROES.slice(0, board.heroSpawns?.length ?? 0);
    if (selected.length > (board.heroSpawns?.length ?? 0)) throw new Error("Too many heroes for this map.");

    const units = selected.map((entry, index) => {
      const spawn = board.heroSpawns[index];
      const def = typeof entry === "string" ? entry : entry.def ?? (entry.abilities ? entry : entry.id);
      const unit = Roster.makeHeroUnit(def, spawn.x, spawn.y, entry.level ?? 1, entry.perks ?? []);
      unit.xp = entry.xp ?? 0;
      unit.scars = entry.scars ?? 0;
      if (unit.scars > 0) {
        unit.name += " (Scarred)";
        unit.maxHp = Math.max(1, unit.maxHp - 2 * unit.scars);
        unit.hp = unit.maxHp;
      }
      if (skirmish && entry.hp !== undefined) {
        unit.hp = clamp(entry.hp, 0, unit.maxHp);
        unit.alive = unit.hp > 0;
        unit.counterReady = unit.alive;
      }
      return unit;
    });
    const battleOptions = { difficulty, battleIndex, wave: skirmish ? wave : null, mutator };
    if (skirmish && wave > 1) {
      const placements = board.enemyPlacements ??= [];
      const occupied = new Set([...units, ...placements, ...(board.banner ? [board.banner] : [])]
        .map(({ x, y }) => tileKey(x, y)));
      let remaining = wave - 1;
      for (const [x, y, type] of extraSkirmishSpawns) {
        const key = tileKey(x, y);
        if (occupied.has(key) || !Terrain.isPassable(board, x, y)) continue;
        placements.push({ x, y, type });
        occupied.add(key);
        if (--remaining === 0) break;
      }
    }
    for (const [index, placement] of (board.enemyPlacements ?? []).entries()) {
      const id = placement.id ?? placement.type + "-" + (index + 1);
      units.push(scaleEnemyForBattle(Roster.makeEnemyUnit(placement.type, placement.x, placement.y, id),
        battleOptions));
    }
    if (board.banner) {
      const banner = Roster.makeHeroUnit({
        id: board.banner.id, name: board.banner.name, class: "Standard",
        hp: board.banner.hp, move: 0, range: 0, minRange: 1, damage: 0, armor: 0, crit: 0, speed: 0,
        color: "#d9954c", silhouette: "planted-standard",
      }, board.banner.x, board.banner.y);
      banner.role = "banner";
      banner.maxAp = 0;
      banner.counterReady = false;
      units.push(banner);
    }

    const state = {
      map: board, mapId: board.id ?? null, turn: 1, phase: null, units, burningTiles: {},
      raisedWalls: {}, log: [], objective: clone(board.objective ?? { type: "rout" }),
      turnLimit: board.turnLimit ?? 60, rngState: Terrain.normalizeSeed(seed), result: null, ...battleOptions,
    };
    for (let y = 0; y < board.height; y++) {
      for (let x = 0; x < board.width; x++) {
        if (board.tiles[y][x] === "burning") state.burningTiles[tileKey(x, y)] = 4;
      }
    }
    const problems = validateState(state);
    if (problems.length) throw new Error("Invalid battle setup: " + problems.join("; "));
    startSideTurn(state, "player");
    return state;
  }

  function carrySkirmishHeroes(state) {
    return state.units.filter(unit => unit.side === "player" && unit.role !== "banner")
      .map(({ id, level, xp, hp, maxHp, perks, scars }) => ({
        id, level, xp, perks: [...perks], scars,
        hp: hp > 0 ? Math.min(maxHp, hp + Math.ceil(maxHp * .30)) : 0,
      }));
  }

  function movementStepCost(state, unit, x, y) {
    if (!inBounds(state, x, y) || !Terrain.isPassable(state.map, x, y) || unitAt(state, x, y)) return Infinity;
    const inEnemyControl = directions.some(([dx, dy]) => {
      const neighbor = unitAt(state, x + dx, y + dy);
      return neighbor && neighbor.side !== unit.side && neighbor.role !== "banner";
    });
    return Terrain.moveCost(state.map, x, y) + Number(inEnemyControl);
  }

  function searchMovement(state, unit, destination, limit) {
    const start = { x: unit.x, y: unit.y, cost: 0, previous: null };
    const frontier = [start];
    const best = new Map([[tileKey(start.x, start.y), start]]);
    const estimate = node => node.cost + (destination ? distanceBetween(node, destination) : 0);

    while (frontier.length) {
      let nextIndex = 0;
      for (let index = 1; index < frontier.length; index++) {
        if (estimate(frontier[index]) < estimate(frontier[nextIndex])) nextIndex = index;
      }
      const [current] = frontier.splice(nextIndex, 1);
      if (best.get(tileKey(current.x, current.y)) !== current) continue;
      if (destination && current.x === destination.x && current.y === destination.y) break;

      for (const [dx, dy] of directions) {
        const x = current.x + dx;
        const y = current.y + dy;
        const cost = current.cost + movementStepCost(state, unit, x, y);
        const key = tileKey(x, y);
        if (!Number.isFinite(cost) || cost > limit || cost >= (best.get(key)?.cost ?? Infinity)) continue;
        const next = { x, y, cost, previous: current };
        best.set(key, next);
        frontier.push(next);
      }
    }
    return best;
  }

  function reconstructPath(node) {
    const path = [];
    for (let step = node; step?.previous; step = step.previous) path.push({ x: step.x, y: step.y });
    return path.reverse();
  }

  function findPathAStar(state, unit, tx, ty) {
    if (!active(unit) || !inBounds(state, tx, ty)) return null;
    if (unit.x === tx && unit.y === ty) return [];
    if (!Terrain.isPassable(state.map, tx, ty) || unitAt(state, tx, ty)) return null;
    const destination = { x: tx, y: ty };
    const match = searchMovement(state, unit, destination, Infinity).get(tileKey(tx, ty));
    return match ? reconstructPath(match) : null;
  }

  function computeMovementRange(state, unit) {
    const range = new Map();
    if (!canAct(state, unit) || unit.moveLeft <= 0) return range;
    const reachable = searchMovement(state, unit, null, unit.moveLeft);
    for (const [key, node] of reachable) {
      if (node.previous) range.set(key, { cost: node.cost, path: reconstructPath(node) });
    }
    return range;
  }

  function hasLineOfSight(state, x0, y0, x1, y1) {
    if (!inBounds(state, x0, y0) || !inBounds(state, x1, y1)) return false;
    if (state.map.tiles[y0][x0] === "wall" || state.map.tiles[y1][x1] === "wall") return false;
    const width = Math.abs(x1 - x0);
    const height = Math.abs(y1 - y0);
    const dx = Math.sign(x1 - x0);
    const dy = Math.sign(y1 - y0);
    let x = x0;
    let y = y0;
    let horizontal = 0;
    let vertical = 0;

    while (x !== x1 || y !== y1) {
      const nextX = (2 * horizontal + 1) * height;
      const nextY = (2 * vertical + 1) * width;
      if (nextX === nextY &&
          Terrain.blocksLineOfSight(state.map, x + dx, y) &&
          Terrain.blocksLineOfSight(state.map, x, y + dy)) return false;
      if (nextX <= nextY) { x += dx; horizontal++; }
      if (nextY <= nextX) { y += dy; vertical++; }
      if ((x !== x1 || y !== y1) && Terrain.blocksLineOfSight(state.map, x, y)) return false;
    }
    return true;
  }

  function computeAttackRange(state, unit, origin = unit) {
    const tiles = [];
    for (let y = Math.max(0, origin.y - unit.range); y <= Math.min(state.map.height - 1, origin.y + unit.range); y++) {
      const reach = unit.range - Math.abs(origin.y - y);
      for (let x = Math.max(0, origin.x - reach); x <= Math.min(state.map.width - 1, origin.x + reach); x++) {
        if (manhattan(origin.x, origin.y, x, y) >= unit.minRange && Terrain.isPassable(state.map, x, y) &&
            hasLineOfSight(state, origin.x, origin.y, x, y)) tiles.push({ x, y });
      }
    }
    return tiles;
  }

  function hasOppositeAlly(state, attacker, defender) {
    if (distanceBetween(attacker, defender) !== 1) return false;
    const ally = unitAt(state, 2 * defender.x - attacker.x, 2 * defender.y - attacker.y);
    return ally?.side === attacker.side && ally.role !== "banner";
  }

  function isFlanking(state, attacker, defender) {
    return defender.status.mark > 0 || hasOppositeAlly(state, attacker, defender);
  }

  function invalidAttack(reason, distance) {
    return {
      valid: false, reason, hitChance: 0, damageMin: 0, damageMax: 0, critChance: 0,
      counter: null, reasons: [reason], penalties: [], distance,
    };
  }

  function attackProfile(state, attacker, defender, ability, area = false) {
    const reasons = [];
    const penalties = [];
    const distance = distanceBetween(attacker, defender);
    const range = ability?.range ?? attacker.range;
    const minRange = ability ? ability.minRange ?? 0 : attacker.minRange;
    let reason = null;
    if (!active(attacker) || !active(defender) || (!area && attacker.side === defender.side)) reason = "Invalid target";
    else if (!area && (distance < minRange || distance > range)) reason = "Target is out of range";
    else if (!area && !ability?.ignoresLineOfSight &&
             !hasLineOfSight(state, attacker.x, attacker.y, defender.x, defender.y)) reason = "Line of sight is blocked";
    if (reason) return invalidAttack(reason, distance);

    let hitChance = 82;
    const adjust = (amount, label) => {
      if (amount === 0) return;
      hitChance += amount;
      const entry = label + " " + (amount > 0 ? "+" : "") + amount + "%";
      reasons.push(entry);
      if (amount < 0) penalties.push(entry);
    };
    adjust(-Terrain.coverBonus(state.map, defender.x, defender.y), "Cover");
    const height = Terrain.elevationOf(state.map, attacker.x, attacker.y) -
      Terrain.elevationOf(state.map, defender.x, defender.y);
    adjust(height > 0 ? 12 : height < 0 ? -10 : 0, height > 0 ? "High ground" : "Low ground");
    const flank = hasOppositeAlly(state, attacker, defender);
    if (flank) adjust(14, "Flank");
    const marked = defender.status.mark > 0;
    if (marked) adjust(15, "Mark");
    if (ability?.kind !== "aoe") adjust(-Math.max(0, distance - 2) * 6, "Range falloff");
    if (attacker.status.inspired > 0) adjust(8, "Inspired");
    adjust(attacker.accuracy, attacker.side === "enemy" ? "Accuracy" : "Accuracy perk");
    adjust(-defender.evasion, "Evasion perk");
    const mutator = MUTATORS[state.mutator];
    adjust(mutator?.hit ?? 0, mutator?.name);
    hitChance = clamp(hitChance, 5, 95);

    const armor = Math.max(0, defender.armor - (ability?.pierce ?? 0));
    const markedBonus = marked ? ability?.markedBonus ?? 0 : 0;
    if (markedBonus) reasons.push("Marked target +" + markedBonus + " damage");
    const power = ability ? ability.power + attacker.damage - attacker.baseDamage : attacker.damage;
    const baseDamage = power + markedBonus + (attacker.status.inspired > 0 ? 2 : 0);
    const rawMin = Math.max(1, baseDamage - armor - 1);
    const rawMax = Math.max(1, baseDamage - armor + 1);
    const shield = defender.status.shield;
    const critChance = clamp(attacker.crit + (marked ? 5 : 0) + (mutator?.crit ?? 0), 0, 50);
    return {
      valid: true, hitChance, damageMin: Math.max(0, rawMin - shield), damageMax: Math.max(0, rawMax - shield),
      critDamageMin: Math.max(0, Math.ceil(rawMin * 1.5) - shield),
      critDamageMax: Math.max(0, Math.ceil(rawMax * 1.5) - shield),
      critChance, rawMin, rawMax, shield, counter: null, reasons, penalties, distance, markedBonus, flank,
    };
  }

  function counterProfile(state, attacker, defender) {
    if (!defender.counterReady || defender.role === "banner" || defender.status.stun || defender.stunnedThisTurn) return null;
    const profile = attackProfile(state, defender, attacker);
    return profile.valid ? { ...profile, unitId: defender.id } : null;
  }

  function forecastAttack(state, attacker, defender, ability = null) {
    if (typeof ability === "string") {
      ability = attacker.abilities.find(entry => entry.id === ability);
      if (!ability) return invalidAttack("Unknown ability", distanceBetween(attacker, defender));
    }
    if (ability && !directAttackKinds.has(ability.kind) && ability.kind !== "aoe") {
      return invalidAttack("Ability does not deal attack damage", distanceBetween(attacker, defender));
    }
    const profile = attackProfile(state, attacker, defender, ability);
    if (profile.valid && (!ability || ability.counterable)) profile.counter = counterProfile(state, attacker, defender);
    return profile;
  }

  function canAct(state, unit, apCost = 1) {
    return !state.result && active(unit) && state.units.includes(unit) &&
      unit.side === state.phase && unit.ap >= apCost && unit.role !== "banner" && !unit.stunnedThisTurn;
  }

  function addEvent(events, type, unit, message, amount = 0, details = {}) {
    events.push({ type, unitId: unit.id ?? null, amount, x: unit.x, y: unit.y, text: message, whyMiss: null, ...details });
  }

  function finishAction(state, events) {
    const outcome = checkObjective(state);
    if (!state.result && outcome) {
      state.result = outcome;
      addEvent(events, "objective", { x: null, y: null }, outcome === "victory" ? "Battle won." : "Battle lost.",
        0, { outcome });
    }
    state.log.push(...events);
    return events;
  }

  function markDeath(unit, events, source) {
    if (unit.hp > 0 || !unit.alive) return;
    unit.alive = false;
    unit.ap = 0;
    unit.moveLeft = 0;
    unit.counterReady = false;
    addEvent(events, "death", unit, unit.name + " fell.");
    if (source?.side === "player" && unit.side === "enemy") {
      gainExperience(source, unit.type === "ember-captain" ? 5 : 3);
    }
  }

  function applyDamage(unit, damage, bypassShield = false) {
    let absorbed = 0;
    if (!bypassShield) {
      absorbed = Math.min(unit.status.shield, damage);
      unit.status.shield -= absorbed;
    }
    const amount = Math.min(unit.hp, damage - absorbed);
    unit.hp -= amount;
    return { amount, absorbed };
  }

  function strike(state, attacker, defender, profile, events, counter = false) {
    const hitRoll = roll(state) * 100;
    if (hitRoll >= profile.hitChance) {
      addEvent(events, "miss", defender, attacker.name + " misses " + defender.name + ".", 0, {
        sourceId: attacker.id, counter, hitRoll, whyMiss: profile.penalties.join(", ") || "Attack roll missed",
      });
      return false;
    }

    const critical = roll(state) * 100 < profile.critChance;
    const raw = profile.rawMin + Math.floor(roll(state) * (profile.rawMax - profile.rawMin + 1));
    const damage = critical ? Math.ceil(raw * 1.5) : raw;
    const { amount, absorbed } = applyDamage(defender, damage);
    const markedBonus = amount > 0 ? profile.markedBonus : 0;
    const combo = {};
    if (markedBonus) combo.markedBonus = markedBonus;
    if (profile.flank) combo.flank = true;
    addEvent(events, critical ? "crit" : "hit", defender,
      attacker.name + (critical ? " critically hits " : " hits ") + defender.name + " for " + amount + ".", amount,
      { sourceId: attacker.id, counter, hitRoll, rawDamage: damage, absorbed,
        ...(markedBonus || profile.flank ? { combo } : {}) });
    markDeath(defender, events, attacker);
    return true;
  }

  function retaliate(state, attacker, defender, events) {
    const profile = counterProfile(state, attacker, defender);
    if (!profile) return;
    defender.counterReady = false;
    addEvent(events, "counter", defender, defender.name + " counters " + attacker.name + ".", 0,
      { targetId: attacker.id });
    strike(state, defender, attacker, profile, events, true);
  }

  function resolveAttack(state, attacker, defender, opts = {}) {
    if (opts.ability || opts.abilityId) {
      return applyAbility(state, attacker, opts.abilityId ?? (opts.ability.id ?? opts.ability), defender);
    }
    if (!canAct(state, attacker) || !state.units.includes(defender)) return [];
    const forecast = forecastAttack(state, attacker, defender);
    if (!forecast.valid) return [];
    const events = [];
    attacker.ap--;
    strike(state, attacker, defender, forecast, events);
    if (forecast.counter && active(defender)) retaliate(state, attacker, defender, events);
    return finishAction(state, events);
  }

  function previewAbility(state, unit, abilityId, selection) {
    const ability = unit?.abilities.find(entry => entry.id === abilityId);
    if (!ability || !canAct(state, unit, ability.apCost) || unit.cooldowns[ability.id] > 0) return null;

    if (typeof selection === "string") selection = state.units.find(candidate => candidate.id === selection);
    const tile = selection ?? unit;
    if (!inBounds(state, tile.x, tile.y)) return null;
    const distance = distanceBetween(unit, tile);
    if (distance > ability.range || distance < (ability.minRange ?? 0)) return null;
    if (!ability.ignoresLineOfSight && !hasLineOfSight(state, unit.x, unit.y, tile.x, tile.y)) return null;
    const occupant = unitAt(state, tile.x, tile.y);
    if (selection?.id && occupant !== selection) return null;

    const friendly = occupant?.side === unit.side;
    const targets = [];
    const plan = { ability, tile: { x: tile.x, y: tile.y }, targets, forecasts: [] };
    if (directAttackKinds.has(ability.kind)) {
      if (!occupant || friendly) return null;
      const forecast = forecastAttack(state, unit, occupant, ability);
      if (!forecast.valid) return null;
      targets.push(occupant);
      plan.forecasts.push(forecast);
      return plan;
    }

    switch (ability.kind) {
      case "heal":
      case "shield":
        if (!friendly) return null;
        targets.push(occupant);
        break;
      case "mark":
        if (!occupant || friendly) return null;
        targets.push(occupant);
        break;
      case "buff":
        if (ability.radius) {
          targets.push(...state.units.filter(target => active(target) && target !== unit &&
            target.side === unit.side && target.role !== "banner" && distanceBetween(tile, target) <= ability.radius));
        } else if (friendly) {
          targets.push(occupant);
        }
        if (!targets.length) return null;
        break;
      case "heal-aoe":
      case "aoe":
        targets.push(...state.units.filter(target => active(target) &&
          (ability.kind === "aoe" || target.side === unit.side) && distanceBetween(tile, target) <= ability.radius &&
          hasLineOfSight(state, tile.x, tile.y, target.x, target.y)));
        if (ability.kind === "aoe") {
          plan.forecasts = targets.map(target => attackProfile(state, unit, target, ability, true));
        }
        break;
      case "ignite":
        if (!flammableTerrain.has(state.map.tiles[tile.y][tile.x])) return null;
        break;
      case "dash":
        if (occupant || !Terrain.isPassable(state.map, tile.x, tile.y)) return null;
        break;
      case "wall":
        if (occupant || isBurningTile(state, tile.x, tile.y) ||
            !["plain", "forest", "hill", "ash", "road"].includes(state.map.tiles[tile.y][tile.x])) return null;
        break;
      default:
        return null;
    }
    return plan;
  }

  function applyStatus(unit, status, value, message, events) {
    unit.status[status] = Math.max(unit.status[status], value);
    addEvent(events, "status", unit, message, unit.status[status], { status });
  }

  function igniteTile(state, x, y, duration, events) {
    if (!flammableTerrain.has(state.map.tiles[y][x])) return false;
    const key = tileKey(x, y);
    state.burningTiles[key] = Math.max(state.burningTiles[key] ?? 0, duration);
    addEvent(events, "status", { x, y }, "The ground catches fire.", duration, { status: "fire" });
    const occupant = unitAt(state, x, y);
    if (occupant) applyStatus(occupant, "burn", 2, occupant.name + " catches fire.", events);
    return true;
  }

  function healUnit(unit, power, events, cleanse = false) {
    const healed = Math.min(power, unit.maxHp - unit.hp);
    unit.hp += healed;
    if (healed > 0) addEvent(events, "status", unit, unit.name + " recovers " + healed + " health.", healed, { status: "heal" });
    if (cleanse && unit.status.burn > 0) {
      unit.status.burn = 0;
      addEvent(events, "status", unit, unit.name + " is no longer burning.", 0, { status: "burn" });
    }
  }

  function enterTile(state, unit, x, y, events, source = null) {
    unit.x = x;
    unit.y = y;
    addEvent(events, "move", unit, unit.name + (source ? " is pushed." : " moves."), 0, { sourceId: source?.id ?? unit.id });
    if (isBurningTile(state, x, y)) {
      applyStatus(unit, "burn", 2, unit.name + " catches fire.", events);
      if (source) hazardDamage(unit, 2, unit.name + " lands in fire.", events, { source, hazard: "fire" });
    }
  }

  function hazardDamage(unit, power, message, events, { source, bypassShield, hazard } = {}) {
    const { amount, absorbed } = applyDamage(unit, power, bypassShield);
    addEvent(events, "status", unit, message, amount, { status: "hazard", absorbed, sourceId: source?.id ?? null,
      ...(hazard ? { combo: { hazard } } : {}) });
    markDeath(unit, events, source);
  }

  function pushUnit(state, source, target, distance, events) {
    const dx = target.x - source.x;
    const dy = target.y - source.y;
    const stepX = Math.abs(dx) >= Math.abs(dy) ? Math.sign(dx) : 0;
    const stepY = stepX ? 0 : Math.sign(dy);
    for (let step = 0; step < distance && active(target); step++) {
      const x = target.x + stepX;
      const y = target.y + stepY;
      if (inBounds(state, x, y) && state.map.tiles[y][x] === "river") {
        hazardDamage(target, 4, target.name + " is battered against the riverbank.", events, { source, hazard: "river" });
        if (active(target)) applyStatus(target, "stun", 1, target.name + " reels from the current.", events);
        break;
      }
      const blocker = unitAt(state, x, y);
      if (!inBounds(state, x, y) || !Terrain.isPassable(state.map, x, y) || blocker) {
        hazardDamage(target, 2, target.name + " takes collision damage.", events, { source });
        if (blocker) hazardDamage(blocker, 1, blocker.name + " is struck by the collision.", events, { source });
        break;
      }
      enterTile(state, target, x, y, events, source);
    }
  }

  function applyAbility(state, unit, abilityId, targetTileOrUnit) {
    const plan = previewAbility(state, unit, abilityId, targetTileOrUnit);
    if (!plan) return [];
    const { ability, tile, targets, forecasts } = plan;
    const [target] = targets;
    const events = [];
    unit.ap -= ability.apCost;
    unit.cooldowns[ability.id] = ability.cooldown;
    addEvent(events, "status", unit, unit.name + " uses " + ability.name + ".", 0,
      { abilityId, targetId: target?.id ?? null, targetTile: tile });

    if (directAttackKinds.has(ability.kind)) {
      const hit = strike(state, unit, target, forecasts[0], events);
      if (hit && active(target)) {
        if (ability.kind === "push") pushUnit(state, unit, target, ability.distance, events);
        if (ability.kind === "stun") applyStatus(target, "stun", ability.duration, target.name + " is stunned.", events);
        if (ability.burn) applyStatus(target, "burn", ability.burn, target.name + " catches fire.", events);
      }
      if (forecasts[0].counter && active(target)) retaliate(state, unit, target, events);
    } else {
      switch (ability.kind) {
        case "heal":
        case "heal-aoe":
          for (const ally of targets) healUnit(ally, ability.power, events, true);
          break;
        case "shield":
          applyStatus(target, "shield", ability.power, target.name + " is shielded.", events);
          break;
        case "mark":
          applyStatus(target, "mark", ability.power, target.name + " is marked.", events);
          break;
        case "buff":
          for (const ally of targets) {
            applyStatus(ally, "inspired", ability.power, ally.name + " is inspired.", events);
            if (ability.shield) applyStatus(ally, "shield", ability.shield, ally.name + " is shielded.", events);
          }
          break;
        case "aoe":
          for (const [index, defender] of targets.entries()) strike(state, unit, defender, forecasts[index], events);
          if (ability.ignites) igniteTile(state, tile.x, tile.y, ability.ignites, events);
          break;
        case "ignite":
          igniteTile(state, tile.x, tile.y, ability.power, events);
          break;
        case "dash": {
          const departure = { x: unit.x, y: unit.y };
          enterTile(state, unit, tile.x, tile.y, events);
          if (ability.id === "fire-step") igniteTile(state, departure.x, departure.y, ability.power, events);
          extractHero(state, unit, events);
          break;
        }
        case "wall": {
          const key = tileKey(tile.x, tile.y);
          state.raisedWalls[key] = { terrain: state.map.tiles[tile.y][tile.x], duration: ability.power };
          state.map.tiles[tile.y][tile.x] = "wall";
          addEvent(events, "status", tile, "A stone bastion rises.", ability.power, { status: "wall" });
          break;
        }
      }
    }
    return finishAction(state, events);
  }

  function extractHero(state, unit, events) {
    if (state.objective.type !== "escape" || unit.side !== "player" || unit.role === "banner" ||
        state.map.tiles[unit.y][unit.x] !== "gate") return;
    unit.escaped = true;
    unit.ap = 0;
    unit.moveLeft = 0;
    unit.counterReady = false;
    addEvent(events, "status", unit, unit.name + " escapes through the gate.", 0, { status: "escaped" });
  }

  function moveUnit(state, unit, path) {
    if (!canAct(state, unit) || !Array.isArray(path) || !path.length) return [];
    let previous = unit;
    let cost = 0;
    const steps = path[0]?.x === unit.x && path[0].y === unit.y ? path.slice(1) : path;
    if (!steps.length) return [];
    for (const tile of steps) {
      if (!tile || distanceBetween(previous, tile) !== 1) return [];
      cost += movementStepCost(state, unit, tile.x, tile.y);
      if (cost > unit.moveLeft) return [];
      previous = tile;
    }

    unit.ap--;
    unit.moveLeft -= cost;
    const events = [];
    for (const tile of steps) enterTile(state, unit, tile.x, tile.y, events);
    extractHero(state, unit, events);
    return finishAction(state, events);
  }

  function endUnitTurn(state, unit) {
    if (unit.side !== state.phase || !state.units.includes(unit)) return false;
    unit.ap = 0;
    unit.moveLeft = 0;
    return true;
  }

  function spreadBurningTiles(state) {
    const events = [];
    const newFires = new Map();
    const burning = Object.entries(state.burningTiles);
    const spreadBonus = MUTATORS[state.mutator]?.spreadBonus ?? 0;
    for (const [key, duration] of burning) {
      const [x, y] = key.split(",").map(Number);
      for (const [dx, dy] of directions) {
        const nextX = x + dx;
        const nextY = y + dy;
        const nextKey = tileKey(nextX, nextY);
        if (isBurningTile(state, nextX, nextY) || newFires.has(nextKey)) continue;
        const terrain = state.map.tiles[nextY]?.[nextX];
        const chance = terrain === "forest" ? 0.38 : terrain === "plain" ? 0.13 : 0;
        if (chance && roll(state) < chance + spreadBonus) newFires.set(nextKey, { x: nextX, y: nextY });
      }
      if (duration > 1) {
        state.burningTiles[key] = duration - 1;
      }
    }
    for (const [key, duration] of burning) {
      if (duration > 1) continue;
      const [x, y] = key.split(",").map(Number);
      delete state.burningTiles[key];
      const terrain = state.map.tiles[y][x];
      if (terrain === "forest" || terrain === "plain" || terrain === "burning") state.map.tiles[y][x] = "ash";
      addEvent(events, "status", { x, y }, "The fire burns out.", 0, { status: "fire-out" });
    }
    for (const { x, y } of newFires.values()) igniteTile(state, x, y, 3, events);
    return events;
  }

  function advanceTerrain(state, events) {
    events.push(...spreadBurningTiles(state));
    for (const [key, wall] of Object.entries(state.raisedWalls)) {
      wall.duration--;
      if (wall.duration > 0) continue;
      const [x, y] = key.split(",").map(Number);
      state.map.tiles[y][x] = wall.terrain;
      delete state.raisedWalls[key];
      addEvent(events, "status", { x, y }, "The temporary bastion crumbles.", 0, { status: "wall" });
    }
  }

  function reinforcementTile(state, placement) {
    for (let distance = 0; distance <= 2; distance++) {
      for (let dy = -distance; dy <= distance; dy++) {
        const dx = distance - Math.abs(dy);
        const y = placement.y + dy;
        for (const x of dx ? [placement.x - dx, placement.x + dx] : [placement.x]) {
          if (Terrain.isPassable(state.map, x, y) && !unitAt(state, x, y)) return { x, y };
        }
      }
    }
    return null;
  }

  function spawnReinforcements(state, events) {
    for (const [waveIndex, wave] of (state.map.reinforcements ?? []).entries()) {
      if (wave.turn !== state.turn) continue;
      let arrival = null;
      for (const [index, placement] of wave.placements.entries()) {
        const tile = reinforcementTile(state, placement);
        if (!tile) continue;
        let id = "reinforcement-" + wave.turn + "-" + (waveIndex + 1) + "-" + (index + 1);
        while (state.units.some(unit => unit.id === id)) id += "-wave";
        const enemy = Roster.makeEnemyUnit(placement.type, tile.x, tile.y, id);
        state.units.push(scaleEnemyForBattle(enemy, state));
        arrival ??= tile;
      }
      if (arrival) addEvent(events, "status", arrival, "Enemy reinforcements arrive!", 0, { status: "reinforcement" });
    }
  }

  function startSideTurn(state, side) {
    if (side !== "player" && side !== "enemy") throw new Error("Unknown side: " + side);
    if (state.result || state.phase === side) return [];
    const isNewRound = state.phase === "enemy" && side === "player";
    if (isNewRound) state.turn++;
    state.phase = side;
    const events = [];
    for (const unit of state.units) {
      unit.ap = 0;
      unit.moveLeft = 0;
    }
    if (isNewRound && state.turn <= state.turnLimit) spawnReinforcements(state, events);
    if (checkObjective(state)) return finishAction(state, events);
    if (isNewRound) advanceTerrain(state, events);

    for (const unit of state.units) {
      if (!active(unit) || unit.side !== side) continue;
      unit.stunnedThisTurn = unit.status.stun > 0;
      unit.counterReady = !unit.stunnedThisTurn && unit.role !== "banner";
      for (const status of ["mark", "stun", "inspired"]) {
        unit.status[status] = Math.max(0, unit.status[status] - 1);
      }
      unit.status.shield = 0;
      if (isBurningTile(state, unit.x, unit.y)) unit.status.burn = Math.max(unit.status.burn, 2);
      if (unit.status.burn > 0) {
        unit.status.burn--;
        hazardDamage(unit, 2, unit.name + " takes burn damage.", events, { bypassShield: true });
      }
      if (!active(unit)) continue;

      const shrineHeal = Terrain.terrainAt(state.map, unit.x, unit.y).heal;
      if (shrineHeal) healUnit(unit, shrineHeal * (MUTATORS[state.mutator]?.shrineMultiplier ?? 1), events);
      for (const id of Object.keys(unit.cooldowns)) {
        unit.cooldowns[id]--;
        if (unit.cooldowns[id] <= 0) delete unit.cooldowns[id];
      }
      if (unit.stunnedThisTurn) {
        addEvent(events, "status", unit, unit.name + " loses their turn to stun.", 0, { status: "stun" });
      } else {
        unit.ap = unit.maxAp;
        unit.moveLeft = unit.move;
      }
      extractHero(state, unit, events);
    }
    return finishAction(state, events);
  }

  function checkObjective(state) {
    const heroes = state.units.filter(unit => unit.side === "player" && unit.role !== "banner");
    if (!heroes.some(unit => unit.alive)) return "defeat";

    const objective = state.objective;
    const occupyingGate = unit => active(unit) && state.map.tiles[unit.y][unit.x] === "gate" &&
      (!objective.tile || distanceBetween(unit, objective.tile) === 0);
    switch (objective.type) {
      case "rout":
        if (!state.units.some(unit => unit.side === "enemy" && active(unit)) &&
            !state.map.reinforcements?.some(wave => wave.turn > state.turn)) return "victory";
        break;
      case "hold":
        if (state.turn > objective.turns) return "victory";
        break;
      case "reach-gate":
        if (heroes.some(occupyingGate)) return "victory";
        break;
      case "protect-banner": {
        const banner = state.units.find(unit => unit.id === objective.unitId ||
          (!objective.unitId && unit.role === "banner"));
        if (!active(banner)) return "defeat";
        if (state.turn > objective.turns) return "victory";
        break;
      }
      case "kill-captain": {
        const captains = state.units.filter(unit => unit.side === "enemy" &&
          (objective.unitId ? unit.id === objective.unitId : unit.type === "ember-captain"));
        if (captains.length && captains.every(unit => !active(unit))) return "victory";
        break;
      }
      case "escape":
        if (heroes.some(unit => unit.escaped) && !heroes.some(active)) return "victory";
        break;
    }
    return state.turn > state.turnLimit ? "defeat" : null;
  }

  function computeTurnOrder(state, side = null) {
    return state.units.filter(unit => active(unit) && unit.role !== "banner" && (side === null || unit.side === side))
      .sort((first, second) => second.speed - first.speed || (first.id < second.id ? -1 : first.id !== second.id ? 1 : 0));
  }

  function gainExperience(unit, amount) {
    if (!Number.isSafeInteger(amount) || amount < 0) throw new Error("Experience must be a nonnegative integer.");
    unit.xp += amount;
    while (unit.xp >= 10 + 5 * (unit.level - 1)) {
      unit.xp -= 10 + 5 * (unit.level - 1);
      unit.level++;
      if (Number.isFinite(unit.maxHp)) {
        unit.maxHp += 2;
        if (unit.alive) unit.hp += 2;
        if (unit.level % 2 === 1) unit.damage++;
      }
    }
    return unit.level;
  }

  function levelUpChoices(unit) {
    const heroIndex = Math.max(0, Roster.HEROES.findIndex(hero => hero.id === unit.id));
    const offset = (heroIndex * 2 + (unit.level - 1) * 3) % Roster.PERKS.length;
    const ordered = [...Roster.PERKS.slice(offset), ...Roster.PERKS.slice(0, offset)];
    return ordered.filter(perk => !(unit.perks ?? []).includes(perk.id)).slice(0, 3);
  }

  function serializeBattle(state) {
    return JSON.stringify(state);
  }

  function deserializeBattle(serialized) {
    const state = JSON.parse(serialized);
    const problems = validateState(state);
    if (problems.length) throw new Error("Invalid saved battle: " + problems.join("; "));
    return state;
  }

  function snapshotState(state) {
    return clone(state);
  }

  function restoreSnapshot(state, snapshot) {
    const restored = clone(snapshot);
    for (const key of Object.keys(state)) delete state[key];
    return Object.assign(state, restored);
  }

  function validateState(state) {
    const problems = [];
    if (!state?.map || !Array.isArray(state.units)) return ["Missing battle map or roster."];
    if (!Number.isInteger(state.turn) || state.turn < 1) problems.push("Invalid turn.");
    if (!Number.isInteger(state.turnLimit) || state.turnLimit < 1) problems.push("Invalid turn limit.");
    if (![null, "player", "enemy"].includes(state.phase)) problems.push("Invalid phase.");
    if (![null, "victory", "defeat"].includes(state.result)) problems.push("Invalid battle result.");
    if (state.wave != null && (!Number.isSafeInteger(state.wave) || state.wave < 1)) problems.push("Invalid skirmish wave.");
    if (state.mutator != null && !Object.hasOwn(MUTATORS, state.mutator)) problems.push("Invalid mutator.");
    const objectiveType = state.objective?.type;
    if (!["rout", "hold", "reach-gate", "protect-banner", "kill-captain", "escape"].includes(objectiveType) ||
        (["hold", "protect-banner"].includes(objectiveType) &&
          (!Number.isInteger(state.objective.turns) || state.objective.turns < 1))) problems.push("Invalid objective.");
    if (!Number.isInteger(state.rngState) || state.rngState < 0 || state.rngState > 0xffffffff) {
      problems.push("Invalid RNG state.");
    }
    const { map } = state;
    if (!Number.isInteger(map.width) || map.width < 1 || !Number.isInteger(map.height) || map.height < 1 ||
        !Array.isArray(map.tiles) || map.tiles.length !== map.height ||
        map.tiles.some(row => !Array.isArray(row) || row.length !== map.width ||
          row.some(id => !Object.hasOwn(Terrain.TERRAIN, id)))) return [...problems, "Invalid terrain grid."];

    const occupied = new Set();
    const ids = new Set();
    for (const unit of state.units) {
      if (!unit || typeof unit.id !== "string") { problems.push("Missing unit ID."); continue; }
      const problem = message => problems.push(unit.id + ": " + message);
      if (ids.has(unit.id)) problem("duplicate unit ID");
      ids.add(unit.id);
      for (const stat of ["hp", "maxHp", "ap", "maxAp", "moveLeft", "move", "damage", "baseDamage", "range",
        "minRange", "armor", "crit", "speed", "accuracy", "evasion", "level", "xp", "scars"]) {
        if (!Number.isFinite(unit[stat])) problem("non-finite " + stat);
      }
      if (unit.hp < 0 || unit.hp > unit.maxHp || unit.maxHp < 1 || unit.alive !== (unit.hp > 0)) problem("invalid health");
      if (unit.ap < 0 || unit.ap > unit.maxAp || unit.maxAp < 0) problem("invalid action points");
      if (unit.moveLeft < 0 || unit.moveLeft > unit.move) problem("invalid movement budget");
      if (unit.level < 1 || unit.xp < 0 || unit.scars < 0) problem("invalid progression");
      if (unit.side !== "player" && unit.side !== "enemy") problem("invalid side");
      if (!inBounds(state, unit.x, unit.y)) problem("out of bounds");
      else if (active(unit) && !Terrain.isPassable(map, unit.x, unit.y)) problem("on impassable terrain");
      if (active(unit)) {
        const key = tileKey(unit.x, unit.y);
        if (occupied.has(key)) problem("overlapping alive units");
        occupied.add(key);
      } else if (unit.ap !== 0) {
        problem("inactive unit has action points");
      }
      for (const status of ["burn", "stun", "mark", "shield", "inspired"]) {
        const value = unit.status?.[status];
        if (!Number.isInteger(value) || value < 0) problem("invalid " + status + " status");
      }
      if (!unit.cooldowns || Object.values(unit.cooldowns).some(value => !Number.isInteger(value) || value < 0)) {
        problem("invalid cooldowns");
      }
    }
    if (!state.burningTiles || !state.raisedWalls || !Array.isArray(state.log)) problems.push("Missing battle effects or log.");
    for (const [key, duration] of Object.entries(state.burningTiles ?? {})) {
      const [x, y] = key.split(",").map(Number);
      if (key !== tileKey(x, y) || !inBounds(state, x, y) || !flammableTerrain.has(map.tiles[y][x]) ||
          !Number.isInteger(duration) || duration < 1) problems.push("Invalid fire at " + key);
    }
    for (const [key, wall] of Object.entries(state.raisedWalls ?? {})) {
      const [x, y] = key.split(",").map(Number);
      if (key !== tileKey(x, y) || !inBounds(state, x, y) || map.tiles[y][x] !== "wall" ||
          !Terrain.TERRAIN[wall?.terrain]?.passable || !Number.isInteger(wall?.duration) ||
          wall.duration < 1) problems.push("Invalid temporary wall at " + key);
    }
    return problems;
  }

  const namespace = Object.assign(ashfall.Combat ??= {}, {
    MUTATORS, rollSkirmishMutator, carrySkirmishHeroes,
    createRng, createBattle, unitAt, inBounds, findPathAStar, computeMovementRange, computeAttackRange, hasLineOfSight, manhattan,
    isFlanking, isBurningTile, forecastAttack, resolveAttack, previewAbility, applyAbility, moveUnit,
    snapshotState, restoreSnapshot, endUnitTurn, startSideTurn, spreadBurningTiles, checkObjective,
    gainExperience, levelUpChoices, computeTurnOrder, serializeBattle, deserializeBattle, validateState,
  });
  if (typeof module !== "undefined") module.exports = namespace;
})();
