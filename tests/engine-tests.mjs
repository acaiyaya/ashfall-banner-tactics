import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createContext, runInContext } from "node:vm";

const require = createRequire(import.meta.url);
const Terrain = require("../game/js/terrain-and-maps.js");
const Roster = require("../game/js/heroes-and-abilities.js");
const Combat = require("../game/js/combat-engine.js");
const AI = require("../game/js/enemy-ai.js");
const Campaign = require("../game/js/campaign.js");

let passed = 0;
let failed = 0;
let suites = 0;
const started = performance.now();

function check(assertion, ...args) {
  try {
    assertion(...args);
    passed++;
  } catch (error) {
    failed++;
    throw error;
  }
}

const equals = (actual, expected, message) => check(assert.equal, actual, expected, message);
const deep = (actual, expected, message) => check(assert.deepEqual, actual, expected, message);
const ok = (condition, message) => check(assert.ok, condition, message);
const throws = (fn, expected) => check(assert.throws, fn, expected);

function test(name, body) {
  const before = failed;
  try {
    body();
    suites++;
  } catch (error) {
    if (failed === before) failed++;
    console.error("FAIL " + name + "\n" + error.stack);
  }
}

const point = (x, y) => ({ x, y });
const blankRows = Array.from({ length: 6 }, () => "........");
const heroes = {
  knight: "rhoswen-vale", archer: "ilyan-reed", fire: "mara-flint",
  healer: "tamsin-weir", duelist: "sable-nox", engineer: "orin-cairn",
};

function fixture({
  rows = blankRows, roster = [heroes.knight], spawns = [point(1, 2), point(1, 3)],
  enemies = [{ type: "ember-imp", x: 2, y: 2 }], seed = 1,
  objective = { type: "rout" }, banner, turnLimit = 24,
} = {}) {
  return Combat.createBattle({
    map: { rows, heroSpawns: spawns.slice(0, roster.length), enemyPlacements: enemies, objective, banner, turnLimit },
    heroes: roster, seed,
  });
}

function player(state, index = 0) {
  return state.units.filter(unit => unit.side === "player" && !unit.role)[index];
}

function enemy(state, index = 0) {
  return state.units.filter(unit => unit.side === "enemy")[index];
}

function defeat(unit) {
  unit.alive = false;
  unit.hp = 0;
  unit.ap = 0;
  unit.moveLeft = 0;
}

function nextRound(state) {
  Combat.startSideTurn(state, "enemy");
  return Combat.startSideTurn(state, "player");
}

function reason(profile, label) {
  return profile.reasons.some(value => value.startsWith(label));
}

test("classic browser scripts and CommonJS share the API and deterministic state", () => {
  const context = createContext({});
  for (const filename of ["terrain-and-maps", "heroes-and-abilities", "combat-engine", "enemy-ai", "campaign"]) {
    const filenameInGame = new URL("../game/js/" + filename + ".js", import.meta.url);
    const script = readFileSync(filenameInGame, "utf8");
    runInContext(script, context, { filename: filenameInGame.pathname });
  }
  deep(Object.keys(context.Ashfall), ["Terrain", "Heroes", "Combat", "EnemyAI", "Campaign"]);
  equals(globalThis.Ashfall.Combat, Combat);
  equals(globalThis.Ashfall.EnemyAI, AI);
  const browserState = runInContext("Ashfall.Combat.createBattle({ seed: 413, skirmish: true })", context);
  const nodeState = Combat.createBattle({ seed: 413, skirmish: true });
  equals(JSON.stringify(browserState), Combat.serializeBattle(nodeState));
  const browserIntent = runInContext("Ashfall.EnemyAI.telegraphEnemyIntent(Ashfall.Combat.createBattle({ seed: 413, skirmish: true }))", context);
  equals(JSON.stringify(browserIntent), JSON.stringify(AI.telegraphEnemyIntent(nodeState)));
});

test("terrain tables, strict rows, weighted A* and impassable routes", () => {
  const terrain = Terrain.parseMap([".fh~=#*args"]);
  equals(terrain.width, 11);
  equals(terrain.height, 1);
  equals(Terrain.moveCost(terrain, 1, 0), 2);
  equals(Terrain.coverBonus(terrain, 1, 0), 20);
  equals(Terrain.elevationOf(terrain, 2, 0), 1);
  equals(Terrain.isPassable(terrain, 3, 0), false);
  equals(Terrain.moveCost(terrain, 3, 0), Infinity);
  equals(Terrain.isPassable(terrain, 4, 0), true);
  equals(Terrain.blocksLineOfSight(terrain, 5, 0), true);
  equals(Terrain.terrainAt(terrain, 10, 0).heal, 2);
  equals(Terrain.terrainAt(terrain, -1, 0), null);
  throws(() => Terrain.parseMap([]), /nonempty/);
  throws(() => Terrain.parseMap(["...", ".."]), /Uneven/);
  throws(() => Terrain.parseMap([".?"]), /Unknown terrain/);

  const state = fixture({
    rows: ["...#~...", "...#~...", "....=...", "...#~...", "....~...", "....~..."],
    spawns: [point(1, 0)], enemies: [{ type: "ember-imp", x: 7, y: 5 }],
  });
  const unit = player(state);
  const path = Combat.findPathAStar(state, unit, 6, 0);
  equals(path.length, 9);
  ok(path.some(tile => tile.x === 4 && tile.y === 2));
  let from = unit;
  for (const tile of path) {
    equals(Combat.manhattan(from.x, from.y, tile.x, tile.y), 1);
    ok(Terrain.isPassable(state.map, tile.x, tile.y));
    from = tile;
  }
  deep(path.at(-1), point(6, 0));
  deep(Combat.findPathAStar(state, unit, 1, 0), []);
  for (const tile of [point(3, 0), point(4, 1), point(7, 5), point(99, 1)]) {
    equals(Combat.findPathAStar(state, unit, tile.x, tile.y), null);
  }
  const isolated = fixture({
    rows: ["...#~...", "...#~...", "...#~..."], spawns: [point(1, 0)],
    enemies: [{ type: "ember-imp", x: 7, y: 2 }],
  });
  equals(Combat.findPathAStar(isolated, player(isolated), 6, 0), null);
  const costly = fixture({ rows: ["........", ".fff....", "........"], spawns: [point(0, 1)],
    enemies: [{ type: "ember-imp", x: 7, y: 2 }] });
  const detour = Combat.findPathAStar(costly, player(costly), 4, 1);
  equals(detour.length, 6);
  ok(detour.every(tile => Terrain.moveCost(costly.map, tile.x, tile.y) === 1));
});

test("movement range, enemy control, path validation, and exact undo", () => {
  const state = fixture({
    rows: ["........", "..f.....", "........"], spawns: [point(1, 1)],
    enemies: [{ type: "ember-imp", x: 4, y: 1 }],
  });
  let unit = player(state);
  const range = Combat.computeMovementRange(state, unit);
  equals(range.get("2,1").cost, 2);
  equals(range.get("3,1").cost, 4);
  deep(range.get("3,1").path, [point(2, 1), point(3, 1)]);
  equals(range.has("4,1"), false);
  equals(range.has("5,1"), false);

  const before = Combat.snapshotState(state);
  deep(Combat.moveUnit(state, unit, [point(3, 1)]), []);
  deep(Combat.moveUnit(state, unit, [point(2, 1), point(4, 1)]), []);
  deep(state, before);
  const events = Combat.moveUnit(state, unit, range.get("3,1").path);
  equals(events.filter(event => event.type === "move").length, 2);
  equals(unit.ap, 1);
  equals(unit.moveLeft, 0);
  equals(Combat.unitAt(state, 3, 1), unit);
  equals(Combat.computeMovementRange(state, unit).size, 0);
  const result = Combat.resolveAttack(state, unit, enemy(state));
  ok(result.length >= 1);
  ok(state.rngState !== before.rngState);
  Combat.restoreSnapshot(state, before);
  deep(state, before);
  unit = player(state);
  equals(unit.ap, 2);
  equals(Combat.isBurningTile(state, 1, 1), false);
  deep(Combat.validateState(state), []);
});

test("line of sight through wall, forest, river, and diagonal corners", () => {
  const state = fixture({
    rows: ["........", "...#....", "...f....", "...~....", ".#......", "#......."],
    spawns: [point(1, 0)], enemies: [{ type: "ember-imp", x: 6, y: 4 }],
  });
  equals(Combat.hasLineOfSight(state, 1, 1, 6, 1), false);
  equals(Combat.hasLineOfSight(state, 1, 2, 6, 2), false);
  equals(Combat.hasLineOfSight(state, 1, 2, 3, 2), true);
  equals(Combat.hasLineOfSight(state, 3, 2, 1, 2), true);
  equals(Combat.hasLineOfSight(state, 1, 3, 6, 3), true);
  equals(Combat.hasLineOfSight(state, 0, 4, 1, 5), false);
  equals(Combat.hasLineOfSight(state, 0, 0, 1, 1), true);
  equals(Combat.hasLineOfSight(state, -1, 0, 1, 1), false);
  for (let y = 0; y < state.map.height; y++) {
    for (let x = 0; x < state.map.width; x++) {
      equals(Combat.hasLineOfSight(state, 2, 0, x, y), Combat.hasLineOfSight(state, x, y, 2, 0));
    }
  }
});

test("forecast cover, hill, flank, mark, falloff, and hit clamps", () => {
  const state = fixture({ roster: [heroes.knight, heroes.duelist] });
  const attacker = player(state);
  const defender = enemy(state);
  const ally = player(state, 1);
  const forecast = ability => Combat.forecastAttack(state, attacker, defender, ability);
  equals(forecast().hitChance, 82);
  state.map.tiles[2][2] = "forest";
  equals(forecast().hitChance, 62);
  ok(reason(forecast(), "Cover"));
  state.map.tiles[2][1] = "hill";
  equals(forecast().hitChance, 74);
  ok(reason(forecast(), "High ground"));
  Object.assign(ally, point(3, 2));
  equals(Combat.isFlanking(state, attacker, defender), true);
  equals(forecast().hitChance, 88);
  ok(reason(forecast(), "Flank"));
  defender.status.mark = 2;
  equals(forecast().hitChance, 95);
  ok(reason(forecast(), "Mark"));
  Object.assign(ally, point(1, 3));
  equals(Combat.isFlanking(state, attacker, defender), true);
  const marked = forecast("banner-lance");
  defender.status.mark = 0;
  equals(Combat.isFlanking(state, attacker, defender), false);
  equals(marked.damageMin - forecast("banner-lance").damageMin, 3);
  attacker.accuracy = -300;
  equals(forecast().hitChance, 5);
  attacker.accuracy = 300;
  equals(forecast().hitChance, 95);
  equals(forecast("unknown").valid, false);
  equals(forecast("standard-guard").valid, false);
  state.map.tiles[2][2] = "hill";
  state.map.tiles[2][1] = "plain";
  ok(reason(forecast(), "Low ground"));

  const ranged = fixture({ roster: [heroes.archer], enemies: [{ type: "ember-imp", x: 6, y: 2 }] });
  const bow = player(ranged);
  const target = enemy(ranged);
  equals(Combat.forecastAttack(ranged, bow, target).hitChance, 64);
  ok(reason(Combat.forecastAttack(ranged, bow, target), "Range falloff"));
  target.x = 2;
  equals(Combat.forecastAttack(ranged, bow, target).valid, false);
  deep(Combat.resolveAttack(ranged, bow, target), []);
  equals(bow.ap, 2);
  target.x = 4;
  ranged.map.tiles[2][3] = "forest";
  equals(Combat.forecastAttack(ranged, bow, target).reason, "Line of sight is blocked");
});

function verifyStrike(events, offset, profile, defender, rng, counter) {
  const event = events[offset];
  const hitRoll = rng() * 100;
  equals(event.hitRoll, hitRoll);
  equals(event.counter, counter);
  if (hitRoll >= profile.hitChance) {
    equals(event.type, "miss");
    equals(event.amount, 0);
    ok(event.whyMiss.length > 0);
    return 0;
  }
  const crit = rng() * 100 < profile.critChance;
  const variation = Math.floor(rng() * (profile.rawMax - profile.rawMin + 1));
  const raw = crit ? Math.ceil((profile.rawMin + variation) * 1.5) : profile.rawMin + variation;
  const amount = Math.min(defender.hp, Math.max(0, raw - profile.shield));
  equals(event.type, crit ? "crit" : "hit");
  equals(event.rawDamage, raw);
  equals(event.amount, amount);
  equals(event.absorbed, Math.min(profile.shield, raw));
  const lower = crit ? profile.critDamageMin : profile.damageMin;
  const upper = crit ? profile.critDamageMax : profile.damageMax;
  ok(event.amount >= Math.min(defender.hp, lower) && event.amount <= upper);
  return amount;
}

test("seeded forecast recomputation for hits, misses, criticals, shield, and counterattacks", () => {
  const known = Combat.createRng(1);
  equals(known(), 0.6270739405881613);
  equals(known(), 0.002735721180215478);
  const hist = { hit: 0, crit: 0, miss: 0, counter: 0 };
  for (let seed = 0; seed < 150; seed++) {
    const state = fixture({ seed, enemies: [{ type: "slag-brute", x: 2, y: 2 }] });
    const attacker = player(state);
    const defender = enemy(state);
    state.map.tiles[2][2] = "forest";
    attacker.crit = 28;
    defender.status.shield = seed % 4;
    const serialized = Combat.serializeBattle(state);
    const forecast = Combat.forecastAttack(state, attacker, defender);
    equals(Combat.serializeBattle(state), serialized);
    ok(forecast.counter?.valid);
    const replay = Combat.deserializeBattle(serialized);
    const rng = Combat.createRng(seed);
    const events = Combat.resolveAttack(state, attacker, defender);
    const startingAttacker = player(replay);
    const startingDefender = enemy(replay);
    const damage = verifyStrike(events, 0, forecast, startingDefender, rng, false);
    equals(defender.hp, startingDefender.hp - damage);
    hist[events[0].type]++;
    const counterIndex = events.findIndex(event => event.type === "counter");
    equals(counterIndex, 1);
    hist.counter++;
    const counterDamage = verifyStrike(events, counterIndex + 1, forecast.counter, startingAttacker, rng, true);
    equals(attacker.hp, startingAttacker.hp - counterDamage);
    equals(attacker.ap, 1);
    equals(defender.counterReady, false);
    equals(state.rngState, rng.getState());
    deep(events, Combat.resolveAttack(replay, startingAttacker, startingDefender));
    deep(state, replay);
  }
  ok(hist.hit > 0 && hist.crit > 0 && hist.miss > 0 && hist.counter === 150);

  const lethal = fixture();
  enemy(lethal).hp = 1;
  const killed = Combat.resolveAttack(lethal, player(lethal), enemy(lethal));
  ok(killed.some(event => event.type === "death"));
  ok(killed.every(event => event.type !== "counter"));
  equals(lethal.result, "victory");
  equals(player(lethal).xp, 3);
});

test("status lifecycle, burn bypass, shrine healing, fire spread, and turn advancement", () => {
  const state = fixture({
    rows: ["........", "........", ".s......", "........"],
    enemies: [{ type: "ember-imp", x: 5, y: 2 }],
  });
  const unit = player(state);
  unit.hp -= 6;
  Object.assign(unit.status, { burn: 2, stun: 1, mark: 2, shield: 4, inspired: 2 });
  unit.cooldowns["banner-lance"] = 2;
  deep(Combat.startSideTurn(state, "player"), []);
  const events = nextRound(state);
  equals(state.turn, 2);
  equals(state.phase, "player");
  equals(unit.hp, unit.maxHp - 6);
  equals(unit.ap, 0);
  equals(unit.stunnedThisTurn, true);
  equals(unit.counterReady, false);
  deep(unit.status, { burn: 1, stun: 0, mark: 1, shield: 0, inspired: 1 });
  equals(unit.cooldowns["banner-lance"], 1);
  ok(events.some(event => event.text.includes("burn damage") && event.amount === 2));
  ok(events.some(event => event.status === "heal" && event.amount === 2));
  nextRound(state);
  equals(unit.ap, 2);
  equals(unit.stunnedThisTurn, false);
  equals(unit.status.mark, 0);
  equals(unit.status.burn, 0);
  equals(unit.status.inspired, 0);
  equals(unit.cooldowns["banner-lance"], undefined);

  const fireRows = ["........", "...f....", "..f*f...", "...f....", "........"];
  const make = seed => fixture({ rows: fireRows, spawns: [point(0, 0)],
    enemies: [{ type: "ember-imp", x: 7, y: 4 }], seed });
  const fire = make(2);
  const replay = make(2);
  let newFire = false;
  for (let round = 0; round < 5; round++) {
    const spread = Combat.spreadBurningTiles(fire);
    newFire ||= spread.some(event => event.status === "fire");
    deep(spread, Combat.spreadBurningTiles(replay));
    deep(fire, replay);
  }
  ok(newFire);
  equals(fire.map.tiles[2][3], "ash");
  equals(Combat.isBurningTile(fire, 3, 2), false);
  const patterns = new Set();
  for (let seed = 0; seed < 30; seed++) {
    const trial = make(seed);
    Combat.spreadBurningTiles(trial);
    patterns.add(JSON.stringify(trial.burningTiles));
  }
  ok(patterns.size > 5);
});

test("two AP allow move then attack or attack then move, never a third action", () => {
  for (const attackFirst of [false, true]) {
    const state = fixture({ enemies: [{ type: "slag-brute", x: 3, y: 2 }] });
    const unit = player(state);
    const foe = enemy(state);
    const step = [point(2, 2)];
    const move = () => Combat.moveUnit(state, unit, step);
    const strike = () => Combat.resolveAttack(state, unit, foe, { abilityId: "banner-lance" });
    const first = attackFirst ? strike : move;
    const second = attackFirst ? move : strike;
    ok(first().length > 0);
    equals(unit.ap, 1);
    ok(second().length > 0);
    equals(unit.ap, 0);
    equals(unit.moveLeft, 2);
    equals(unit.x, 2);
    const spent = Combat.snapshotState(state);
    deep(Combat.resolveAttack(state, unit, foe), []);
    deep(Combat.moveUnit(state, unit, [point(2, 1)]), []);
    deep(Combat.applyAbility(state, unit, "standard-guard", unit), []);
    deep(state, spent);
    equals(Combat.computeMovementRange(state, unit).size, 0);
  }
  const state = fixture({ enemies: [{ type: "slag-brute", x: 6, y: 4 }] });
  const unit = player(state);
  ok(Combat.moveUnit(state, unit, [point(2, 2), point(3, 2), point(4, 2)]).length);
  equals(unit.ap, 1);
  equals(unit.moveLeft, 1);
  deep(Combat.moveUnit(state, unit, [point(5, 2), point(6, 2)]), []);
  ok(Combat.moveUnit(state, unit, [point(5, 2)]).length);
  equals(unit.ap, 0);
  equals(unit.moveLeft, 0);
  const defended = fixture();
  const victim = player(defended);
  Combat.applyAbility(defended, victim, "standard-guard", victim);
  const rival = enemy(defended);
  Combat.startSideTurn(defended, "enemy");
  const hit = Combat.resolveAttack(defended, rival, victim).find(event => event.type === "hit" || event.type === "crit");
  ok(hit.absorbed > 0);
  equals(hit.amount, 0);
  equals(victim.hp, victim.maxHp);
});

const abilityCases = [
  [heroes.knight, "banner-lance", {}, (state, unit, foe) => {
    foe.status.mark = 2;
    const forecast = Combat.forecastAttack(state, unit, foe, "banner-lance");
    return [foe, events => {
      ok(foe.hp < foe.maxHp);
      ok(events[1].amount >= Math.min(foe.maxHp, forecast.damageMin));
    }];
  }],
  [heroes.knight, "standard-guard", {}, (state, unit, foe, ally) => [ally, () => equals(ally.status.shield, 6)]],
  [heroes.knight, "shield-drive", { rows: ["........", "........", "...*....", "........"] },
    (state, unit, foe) => [foe, events => {
      equals(foe.x, 3);
      equals(foe.status.burn, 2);
      ok(events.some(event => event.text.includes("lands in fire") && event.amount === 2));
    }]],
  [heroes.archer, "ash-mark", {}, (state, unit, foe) => [foe, () => equals(foe.status.mark, 2)]],
  [heroes.archer, "needle-shot", { enemies: [{ type: "slag-brute", x: 3, y: 2 }] },
    (state, unit, foe) => {
      const ordinary = Combat.forecastAttack(state, unit, foe, "needle-shot");
      foe.status.mark = 2;
      const marked = Combat.forecastAttack(state, unit, foe, "needle-shot");
      equals(marked.damageMin - ordinary.damageMin, 4);
      return [foe, () => ok(foe.hp < foe.maxHp)];
    }],
  [heroes.archer, "ember-arrow", {}, (state, unit, foe) => [point(2, 2), () => {
    equals(state.burningTiles["2,2"], 3);
    equals(foe.status.burn, 2);
  }]],
  [heroes.fire, "cinder-burst", { seed: 7, enemies: [{ type: "ash-spearman", x: 3, y: 2 },
    { type: "ember-imp", x: 4, y: 2 }] }, (state, unit, foe) => [point(3, 2), events => {
    ok(foe.hp < foe.maxHp || enemy(state, 1).hp < enemy(state, 1).maxHp);
    equals(events.filter(event => ["hit", "crit", "miss"].includes(event.type)).length, 2);
    equals(state.burningTiles["3,2"], 3);
  }]],
  [heroes.fire, "ash-bind", {}, (state, unit, foe) => [foe, events => {
    equals(foe.status.stun, 1);
    equals(foe.status.burn, 2);
    ok(events.every(event => event.type !== "counter"));
  }]],
  [heroes.fire, "fire-step", {}, (state, unit) => [point(3, 2), () => {
    deep(point(unit.x, unit.y), point(3, 2));
    equals(state.burningTiles["1,2"], 3);
    equals(unit.status.burn, 0);
    equals(unit.moveLeft, unit.move);
  }]],
  [heroes.healer, "river-mend", {}, (state, unit, foe, ally) => {
    ally.hp -= 8;
    ally.status.burn = 2;
    return [ally, () => {
      equals(ally.hp, ally.maxHp - 1);
      equals(ally.status.burn, 0);
    }];
  }],
  [heroes.healer, "undertow", { rows: ["........", "........", "...~....", "........"],
    enemies: [{ type: "slag-brute", x: 2, y: 2 }] },
    (state, unit, foe) => [foe, events => {
      equals(foe.x, 2);
      equals(foe.status.stun, 1);
      ok(events.some(event => event.text.includes("riverbank") && event.amount > 0));
    }]],
  [heroes.healer, "spring-circle", {}, (state, unit, foe, ally) => {
    unit.hp -= 6;
    ally.hp -= 7;
    ally.status.burn = 1;
    return [point(1, 2), () => {
      equals(unit.hp, unit.maxHp - 2);
      equals(ally.hp, ally.maxHp - 3);
      equals(ally.status.burn, 0);
    }];
  }],
  [heroes.duelist, "shadow-step", { rows: ["........", "........", "..#.....", "........"],
    enemies: [{ type: "ember-imp", x: 5, y: 2 }] }, (state, unit) => [point(4, 2), () => {
    deep(point(unit.x, unit.y), point(4, 2));
    equals(state.map.tiles[2][2], "wall");
  }]],
  [heroes.duelist, "sever-thread", {}, (state, unit, foe) => {
    foe.status.mark = 2;
    return [foe, events => ok(events.some(event => event.sourceId === unit.id && event.amount > 5))];
  }],
  [heroes.duelist, "hush-strike", {}, (state, unit, foe) => [foe, events => {
    equals(foe.status.stun, 1);
    ok(events.every(event => event.type !== "counter"));
  }]],
  [heroes.engineer, "raise-bastion", { enemies: [{ type: "ember-imp", x: 4, y: 2 }] },
    (state, unit) => [point(2, 2), () => {
      equals(state.map.tiles[2][2], "wall");
      equals(Combat.hasLineOfSight(state, 1, 2, 4, 2), false);
      equals(Combat.unitAt(state, 2, 2), null);
    }]],
  [heroes.engineer, "rivet-charge", {}, (state, unit, foe) => [point(3, 2), () => ok(foe.hp < foe.maxHp)]],
  [heroes.engineer, "brace-line", {}, (state, unit, foe, ally) => [ally, () => {
    equals(ally.status.inspired, 2);
    equals(ally.status.shield, 3);
  }]],
];

for (const [heroId, abilityId, options, prepare] of abilityCases) {
  test("ability " + abilityId, () => {
    const state = fixture({ roster: [heroId, heroId === heroes.knight ? heroes.duelist : heroes.knight], ...options });
    const unit = player(state);
    const foe = enemy(state);
    const ally = player(state, 1);
    const [target, verify] = prepare(state, unit, foe, ally);
    const snapshot = Combat.snapshotState(state);
    const plan = Combat.previewAbility(state, unit, abilityId, target);
    ok(plan);
    deep(state, snapshot);
    const events = Combat.applyAbility(state, unit, abilityId, target);
    ok(events.length > 1);
    equals(events[0].abilityId, abilityId);
    equals(unit.ap, 2 - plan.ability.apCost);
    equals(unit.cooldowns[abilityId], plan.ability.cooldown);
    verify(events);
    deep(Combat.validateState(state), []);
    const spent = Combat.snapshotState(state);
    deep(Combat.applyAbility(state, unit, abilityId, target), []);
    deep(state, spent);
  });
}

test("combo setup, shove collisions, friendly splash, and wall expiry", () => {
  const combo = fixture({ roster: [heroes.archer, heroes.duelist], spawns: [point(1, 1), point(1, 2)] });
  const first = player(combo);
  const finisher = player(combo, 1);
  const target = enemy(combo);
  const prior = Combat.forecastAttack(combo, finisher, target, "sever-thread");
  Combat.applyAbility(combo, first, "ash-mark", target);
  const after = Combat.forecastAttack(combo, finisher, target, "sever-thread");
  equals(after.damageMax - prior.damageMax, 4);
  ok(after.hitChance > prior.hitChance);
  const expectedDamage = Math.min(target.hp, after.damageMin);
  ok(Combat.applyAbility(combo, finisher, "sever-thread", target).some(event =>
    event.sourceId === finisher.id && event.amount >= expectedDamage));

  const collision = fixture({ enemies: [{ type: "ember-imp", x: 2, y: 2 }, { type: "ash-spearman", x: 3, y: 2 }] });
  const blocked = Combat.applyAbility(collision, player(collision), "shield-drive", enemy(collision));
  equals(enemy(collision).x, 2);
  equals(enemy(collision, 1).hp, enemy(collision, 1).maxHp - 1);
  ok(blocked.some(event => event.text.includes("collision damage") && event.amount === 2));
  const wall = fixture({ rows: ["........", "........", "...#....", "........"] });
  const stopped = Combat.applyAbility(wall, player(wall), "shield-drive", enemy(wall));
  equals(enemy(wall).x, 2);
  ok(stopped.some(event => event.text.includes("collision damage")));

  const blast = fixture({ roster: [heroes.engineer, heroes.knight], spawns: [point(1, 2), point(3, 1)],
    enemies: [{ type: "ember-imp", x: 3, y: 2 }], seed: 7 });
  const engineer = player(blast);
  const ally = player(blast, 1);
  const foe = enemy(blast);
  const profile = Combat.forecastAttack(blast, engineer, foe, "rivet-charge");
  const plan = Combat.previewAbility(blast, engineer, "rivet-charge", foe);
  deep(plan.forecasts[plan.targets.indexOf(foe)], profile);
  const splash = Combat.applyAbility(blast, engineer, "rivet-charge", foe);
  ok(splash.some(event => event.unitId === ally.id && ["hit", "crit", "miss"].includes(event.type)));
  equals(engineer.ap, 0);
  const built = fixture({ roster: [heroes.engineer], enemies: [{ type: "ember-imp", x: 4, y: 2 }] });
  Combat.applyAbility(built, player(built), "raise-bastion", point(2, 2));
  nextRound(built);
  equals(built.map.tiles[2][2], "wall");
  nextRound(built);
  equals(built.map.tiles[2][2], "plain");
  deep(built.raisedWalls, {});
  deep(Combat.validateState(built), []);
});

test("enemy target priority, ranged spacing, fire retreat, rally, and read-only telegraphing", () => {
  const marked = fixture({ roster: [heroes.knight, heroes.duelist], spawns: [point(1, 2), point(3, 2)] });
  player(marked, 1).status.mark = 2;
  const before = Combat.snapshotState(marked);
  const chosen = AI.chooseEnemyAction(marked, enemy(marked));
  equals(chosen.action, "attack");
  equals(chosen.targetId, player(marked, 1).id);
  deep(AI.telegraphEnemyIntent(marked), [chosen]);
  deep(AI.telegraphEnemyIntent(marked), [chosen]);
  deep(marked, before);
  const events = AI.runEnemyPhase(marked);
  ok(events.some(event => event.sourceId === enemy(marked).id && event.unitId === chosen.targetId));
  equals(marked.phase, "player");
  equals(marked.turn, 2);

  const fire = fixture({
    rows: ["........", "........", "..**....", "........"],
    enemies: [{ type: "ember-imp", x: 2, y: 2 }],
  });
  const escaping = AI.chooseEnemyAction(fire, enemy(fire));
  equals(escaping.action, "move");
  equals(Combat.isBurningTile(fire, escaping.targetTile.x, escaping.targetTile.y), false);
  AI.runEnemyPhase(fire);
  equals(Combat.isBurningTile(fire, enemy(fire).x, enemy(fire).y), false);

  const ranged = fixture({ enemies: [{ type: "cinder-archer", x: 2, y: 2 }] });
  const spacing = AI.chooseEnemyAction(ranged, enemy(ranged));
  equals(spacing.action, "move");
  ok(Combat.manhattan(spacing.targetTile.x, spacing.targetTile.y, 1, 2) >= 2);

  const rally = fixture({
    enemies: [{ type: "ember-captain", x: 3, y: 2 }, { type: "ash-spearman", x: 3, y: 3 },
      { type: "fire-hound", x: 4, y: 2 }],
  });
  const preview = AI.telegraphEnemyIntent(rally);
  equals(preview.length, 3);
  equals(preview.find(intent => intent.unitId === enemy(rally).id).abilityId, "rally-embers");
  const rallyEvents = AI.runEnemyPhase(rally);
  ok(rallyEvents.some(event => event.abilityId === "rally-embers"));
  for (const ally of [enemy(rally, 1), enemy(rally, 2)]) equals(ally.status.inspired, 2);
  equals(enemy(rally).status.inspired, 0);
  deep(Combat.validateState(rally), []);
});

test("authored map validity, all objective endings, and battle timeouts", () => {
  equals(Terrain.CAMPAIGN_MAPS.length, 12);
  equals(Campaign.CAMPAIGN.length, 12);
  const types = new Set();
  for (const map of Terrain.CAMPAIGN_MAPS) {
    const board = Terrain.parseMap(map.rows);
    ok([[12, 9], [13, 10]].some(([width, height]) => board.width === width && board.height === height));
    deep(board.tiles, map.tiles);
    ok(map.name.length > 5 && map.intro.length > 25);
    const state = Combat.createBattle({ mapId: map.id, seed: 224 });
    deep(Combat.validateState(state), []);
    equals(state.result, null);
    types.add(state.objective.type);
    const locations = new Set();
    const connected = Terrain.reachableTiles(map, map.heroSpawns[0]);
    for (const coord of [...map.heroSpawns, ...map.enemyPlacements, ...(map.banner ? [map.banner] : [])]) {
      const key = coord.x + "," + coord.y;
      ok(connected.has(key));
      ok(!locations.has(key));
      locations.add(key);
      ok(Terrain.isPassable(map, coord.x, coord.y));
      equals(map.tiles[coord.y][coord.x] === "burning", false);
    }
    const queue = Combat.computeTurnOrder(state);
    equals(queue.length, state.units.length - Number(Boolean(map.banner)));
    ok(queue.every((unit, index) => index === 0 || queue[index - 1].speed >= unit.speed));

    const lost = Combat.snapshotState(state);
    const party = state.units.filter(unit => unit.side === "player" && !unit.role);
    const foe = enemy(state);
    switch (state.objective.type) {
      case "rout":
        for (const unit of state.units.filter(unit => unit.side === "enemy")) defeat(unit);
        equals(foe.alive, false);
        break;
      case "hold":
        state.turn = state.objective.turns;
        equals(Combat.checkObjective(state), null);
        nextRound(state);
        equals(state.result, "victory");
        break;
      case "protect-banner": {
        const bannerOnLoss = lost.units.find(unit => unit.id === state.objective.unitId);
        defeat(bannerOnLoss);
        equals(Combat.checkObjective(lost), "defeat");
        state.turn = state.objective.turns + 1;
        break;
      }
      case "kill-captain":
        defeat(state.units.find(unit => unit.id === state.objective.unitId));
        ok(state.units.some(unit => unit.side === "enemy" && unit.alive));
        break;
      case "reach-gate": {
        const gateRow = map.tiles.findIndex(row => row.includes("gate"));
        party[0].y = gateRow;
        party[0].x = map.tiles[gateRow].indexOf("gate");
        break;
      }
      case "escape":
        party[0].escaped = true;
        equals(Combat.checkObjective(state), null);
        for (const unit of party.slice(1)) unit.escaped = true;
        break;
    }
    equals(Combat.checkObjective(state), "victory", map.id + " should be winnable");
    for (const unit of lost.units.filter(unit => unit.side === "player" && !unit.role)) defeat(unit);
    equals(Combat.checkObjective(lost), "defeat", map.id + " should be losable");
  }
  equals(types.size, 6);

  const time = fixture({ turnLimit: 1 });
  const timed = nextRound(time);
  equals(time.turn, 2);
  equals(time.result, "defeat");
  ok(timed.some(event => event.outcome === "defeat"));

  const escape = fixture({
    roster: [heroes.knight, heroes.duelist], spawns: [point(1, 1), point(1, 2)],
    rows: ["........", "..g.....", "..g.....", "........"], objective: { type: "escape" },
    enemies: [{ type: "ember-imp", x: 7, y: 3 }],
  });
  ok(Combat.moveUnit(escape, player(escape), [point(2, 1)]).some(event => event.status === "escaped"));
  equals(Combat.unitAt(escape, 2, 1), null);
  equals(Combat.checkObjective(escape), null);
  ok(Combat.applyAbility(escape, player(escape, 1), "shadow-step", point(2, 2)).some(event => event.status === "escaped"));
  equals(escape.result, "victory");
  deep(Combat.validateState(escape), []);

  const gate = fixture({ rows: ["........", "..g.....", "........"], spawns: [point(1, 1)],
    objective: { type: "reach-gate" }, enemies: [{ type: "ember-imp", x: 7, y: 2 }] });
  ok(Combat.moveUnit(gate, player(gate), [point(2, 1)]).some(event => event.outcome === "victory"));
});

test("two hundred seeded skirmishes have fully connected terrain and reachable spawns", () => {
  const layouts = new Set();
  const riverColumns = new Set();
  let retries = 0;
  for (let seed = 0; seed < 200; seed++) {
    const map = Terrain.generateSkirmishMap(seed);
    deep(Terrain.generateSkirmishMap(seed), map);
    const passable = map.tiles.flat().filter(tile => Terrain.TERRAIN[tile].passable).length;
    const reachable = Terrain.reachableTiles(map, map.heroSpawns[0]);
    equals(reachable.size, passable, "Disconnected skirmish for seed " + seed);
    const placements = [...map.heroSpawns, ...map.enemyPlacements];
    const keys = placements.map(tile => tile.x + "," + tile.y);
    equals(new Set(keys).size, keys.length);
    ok(keys.every(key => reachable.has(key)));
    for (const { x, y } of placements) equals(map.tiles[y][x] === "burning", false);
    layouts.add(map.rows.join("\n"));
    riverColumns.add(map.tiles[0].indexOf("river"));
    if (map.layoutSeed !== seed) retries++;
  }
  equals(layouts.size, 200);
  equals(riverColumns.size, 3);
  ok(retries > 0);
  deep(Terrain.generateSkirmishMap("ember winds"), Terrain.generateSkirmishMap("ember winds"));
  deep(Terrain.generateSkirmishMap(-1), Terrain.generateSkirmishMap(0xffffffff));
});

test("roster and perk data, battle save replay, and corrupt-state detection", () => {
  equals(Roster.HEROES.length, 6);
  equals(new Set(Roster.HEROES.map(hero => hero.class)).size, 6);
  const abilityIds = Roster.HEROES.flatMap(hero => hero.abilities.map(ability => ability.id));
  equals(new Set(abilityIds).size, 18);
  deep(abilityIds.slice().sort(), abilityCases.map(entry => entry[1]).sort());
  ok(Object.keys(Roster.ENEMY_TYPES).length >= 7);
  ok(Object.values(Roster.ENEMY_TYPES).every(def => def.abilityNote && def.minRange <= def.range));
  ok(Roster.PERKS.length >= 12);
  const base = Roster.makeHeroUnit(heroes.knight, 1, 2, 3);
  for (const perk of Roster.PERKS) {
    const adjusted = Roster.makeHeroUnit(heroes.knight, 1, 2, 3, [perk.id, perk.id]);
    for (const [stat, value] of Object.entries(perk.mods)) equals(adjusted[stat], base[stat] + value);
    equals(adjusted.hp, adjusted.maxHp);
    deep(adjusted.perks, [perk.id]);
  }
  const promoted = Roster.makeHeroUnit(heroes.knight, 1, 2);
  equals(Combat.gainExperience(promoted, 27), 3);
  equals(promoted.xp, 2);
  equals(promoted.maxHp, base.maxHp);
  equals(promoted.damage, base.damage);
  const choices = Combat.levelUpChoices(promoted);
  equals(choices.length, 3);
  equals(new Set(choices.map(perk => perk.id)).size, 3);
  promoted.perks.push(choices[0].id);
  ok(Combat.levelUpChoices(promoted).every(perk => perk.id !== choices[0].id));

  const battle = Combat.createBattle({ seed: "salt road", skirmish: true });
  AI.runHeroAutoPhase(battle);
  AI.runEnemyPhase(battle);
  const saved = Combat.serializeBattle(battle);
  const loading = Combat.deserializeBattle(saved);
  deep(loading, battle);
  equals(Combat.serializeBattle(loading), saved);
  deep(AI.runHeroAutoPhase(loading), AI.runHeroAutoPhase(battle));
  deep(loading, battle);

  const corrupt = Combat.snapshotState(battle);
  corrupt.units[0].hp = -1;
  corrupt.units[0].ap = NaN;
  corrupt.units[1].x = -1;
  Object.assign(corrupt.units[2], point(corrupt.units[3].x, corrupt.units[3].y));
  corrupt.units[2].alive = true;
  corrupt.units[3].alive = true;
  corrupt.burningTiles["99,99"] = 1;
  const bad = Combat.validateState(corrupt);
  for (const expected of ["invalid health", "non-finite ap", "out of bounds", "overlapping alive units", "Invalid fire"]) {
    ok(bad.some(problem => problem.includes(expected)), expected);
  }
  throws(() => Combat.deserializeBattle(Combat.serializeBattle(corrupt)), /Invalid saved battle/);
});

test("campaign unlocks, progression, scars, lost battles, completed campaign, and save round-trip", () => {
  const save = Campaign.createCampaignSave();
  const first = Campaign.CAMPAIGN[0];
  const second = Campaign.CAMPAIGN[1];
  equals(Campaign.nextBattle(save), first);
  throws(() => Campaign.applyBattleResult(save, second.id, "victory"), /not unlocked/);
  Campaign.applyBattleResult(save, first.id, "defeat", [heroes.knight, heroes.knight]);
  equals(save.heroes[0].scars, 1);
  equals(save.records[first.id].attempts, 1);
  equals(Campaign.nextBattle(save), first);
  const prior = Combat.createBattle({ mapId: first.mapId, heroes: save.heroes });
  const unit = player(prior);
  equals(unit.name, Roster.HEROES[0].name + " (Scarred)");
  equals(unit.maxHp, Roster.HEROES[0].hp - 2);
  Combat.gainExperience(unit, 6);
  prior.result = "victory";
  Campaign.applyBattleResult(save, first.id, prior);
  equals(save.records[first.id].attempts, 2);
  equals(save.records[first.id].victories, 1);
  equals(Campaign.nextBattle(save), second);
  equals(save.heroes[0].level, 2);
  equals(save.heroes[0].xp, 6);
  equals(save.heroes[0].pendingPerks, 1);
  const perk = Combat.levelUpChoices(save.heroes[0])[0];
  equals(Campaign.chooseHeroPerk(save, heroes.knight, perk.id), true);
  equals(Campaign.chooseHeroPerk(save, heroes.knight, perk.id), false);
  equals(save.heroes[0].pendingPerks, 0);
  const rematch = Combat.createBattle({ mapId: first.mapId, heroes: save.heroes });
  deep(player(rematch).perks, [perk.id]);
  equals(player(rematch).level, 2);
  Campaign.applyBattleResult(save, first.id, "victory");
  equals(save.heroes[0].xp, 6);
  for (const battle of Campaign.CAMPAIGN.slice(1)) {
    equals(Campaign.nextBattle(save), battle);
    Campaign.applyBattleResult(save, battle.id, "victory");
  }
  equals(Campaign.nextBattle(save), null);
  equals(save.completed.length, 12);
  const serialized = Campaign.serializeCampaignSave(save);
  const resumed = Campaign.deserializeCampaignSave(serialized);
  deep(resumed, save);
  equals(Campaign.serializeCampaignSave(resumed), serialized);
  throws(() => Campaign.deserializeCampaignSave("{}"), /Invalid campaign save/);
});

let completedAutoBattles = 0;
test("AI vs AI yields a winner within 60 rounds across the campaign and skirmishes", () => {
  const outcomes = new Set();
  for (let seed = 0; seed < 42; seed++) {
    const mapId = Terrain.CAMPAIGN_MAPS[seed % 12].id;
    const options = seed < 36 ? { mapId, seed } : { skirmish: true, seed };
    if (seed % 11 === 0) options.heroes = [heroes.knight, heroes.healer];
    const state = Combat.createBattle(options);
    for (let round = 0; round < 60 && !state.result; round++) {
      AI.runHeroAutoPhase(state);
      AI.runEnemyPhase(state);
      deep(Combat.validateState(state), []);
    }
    ok(["victory", "defeat"].includes(state.result), "No winner for map " + state.mapId + ", seed " + seed);
    ok(state.turn <= 60);
    equals(Combat.checkObjective(state), state.result);
    ok(state.log.some(event => event.type === "hit" || event.type === "crit"));
    outcomes.add(state.result);
    completedAutoBattles++;
  }
  equals(outcomes.size, 2);
});

function legalActions(state, unit) {
  const actions = [];
  for (const entry of Combat.computeMovementRange(state, unit).values()) {
    actions.push({ kind: "move", execute: () => Combat.moveUnit(state, unit, entry.path) });
  }
  for (const foe of state.units) {
    if (Combat.forecastAttack(state, unit, foe).valid) {
      actions.push({ kind: "attack", execute: () => Combat.resolveAttack(state, unit, foe) });
    }
  }
  for (const ability of unit.abilities) {
    if (unit.ap < ability.apCost || unit.cooldowns[ability.id] > 0) continue;
    for (let y = unit.y - ability.range; y <= unit.y + ability.range; y++) {
      for (let x = unit.x - ability.range; x <= unit.x + ability.range; x++) {
        const tile = point(x, y);
        if (Combat.previewAbility(state, unit, ability.id, tile)) {
          actions.push({ kind: "ability", execute: () => Combat.applyAbility(state, unit, ability.id, tile) });
        }
      }
    }
  }
  return actions;
}

let fuzzActions = 0;
test("randomized legal-action fuzz keeps battle state and event values valid", () => {
  const choose = Combat.createRng(743912);
  const kinds = { move: 0, attack: 0, ability: 0 };
  for (let seed = 0; seed < 160 && fuzzActions < 3200; seed++) {
    const state = Combat.createBattle(seed % 3 === 0 ? { skirmish: true, seed } :
      { mapId: Terrain.CAMPAIGN_MAPS[seed % 12].id, seed });
    while (!state.result && fuzzActions < 3200) {
      const side = state.phase;
      const available = Combat.computeTurnOrder(state, side).filter(unit => unit.ap > 0);
      if (!available.length) {
        Combat.startSideTurn(state, side === "player" ? "enemy" : "player");
        deep(Combat.validateState(state), []);
        continue;
      }
      const unit = available[Math.floor(choose() * available.length)];
      const actions = legalActions(state, unit);
      if (!actions.length) {
        equals(Combat.endUnitTurn(state, unit), true);
        continue;
      }
      const choice = actions[Math.floor(choose() * actions.length)];
      const events = choice.execute();
      ok(events.length > 0, "Previewed " + choice.kind + " was rejected.");
      ok(events.every(event => Number.isFinite(event.amount) &&
        (event.x === null || Number.isInteger(event.x)) && (event.y === null || Number.isInteger(event.y))));
      deep(Combat.validateState(state), [], "Invalid state at random action " + fuzzActions);
      fuzzActions++;
      kinds[choice.kind]++;
      if (fuzzActions % 100 === 0) {
        deep(Combat.deserializeBattle(Combat.serializeBattle(state)), state);
        const before = Combat.snapshotState(state);
        const intents = AI.telegraphEnemyIntent(state);
        deep(state, before);
        deep(AI.telegraphEnemyIntent(state), intents);
      }
    }
  }
  equals(fuzzActions, 3200);
  ok(Object.values(kinds).every(count => count > 100), JSON.stringify(kinds));
});

const seconds = ((performance.now() - started) / 1000).toFixed(2);
console.log("PASS " + passed + "  FAIL " + failed + "  (" + suites + " suites, " + seconds + "s)");
console.log("Skirmish seeds checked: 200 | Completed AI battles: " + completedAutoBattles + " | Fuzz actions: " + fuzzActions);
if (failed) process.exitCode = 1;
