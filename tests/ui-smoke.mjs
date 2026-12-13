import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { dirname, extname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createContext, Script } from "node:vm";

const root = realpathSync(fileURLToPath(new URL("../game", import.meta.url)));
const indexPath = join(root, "index.html");
const markup = readFileSync(indexPath, "utf8");
const scripts = ["terrain-and-maps", "heroes-and-abilities", "combat-engine", "enemy-ai", "campaign",
  "audio-synth", "render-board", "input-and-turns", "shot-scenes"];
const scenes = { cover: "battle", campaign: "campaign", roster: "roster", victory: "victory", title: "title" };
let assertions = 0;

function check(condition, message) {
  assert.ok(condition, message);
  assertions++;
}

function gameFiles(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const filename = join(directory, entry.name);
    return entry.isDirectory() ? gameFiles(filename) : [filename];
  });
}

function insideGame(filename) {
  const path = relative(root, filename);
  return path !== ".." && !path.startsWith("../") && !isAbsolute(path);
}

const references = [...markup.matchAll(/\b(?:href|src)=["']([^"']+)["']/gi)].map(match => match[1]);
for (const reference of references) {
  check(!/^(?:[a-z][\w+.-]*:|\/)/i.test(reference), "Non-relative asset: " + reference);
  const target = resolve(dirname(indexPath), reference);
  check(insideGame(target) && existsSync(target) && insideGame(realpathSync(target)) && statSync(target).isFile(),
    "Missing or escaping asset: " + reference);
}
const ordered = [...markup.matchAll(/<script\s+src="js\/([a-z-]+)\.js"><\/script>/g)].map(match => match[1]);
assert.deepEqual(ordered, scripts, "Classic scripts must load in dependency order.");
assertions++;
check(references.includes("css/board.css") && references.includes("css/panels.css"), "Both stylesheets are required.");
check(/<title>ASHFALL BANNER<\/title>/.test(markup) && /<canvas\b/.test(markup) && /aria-live="polite"/.test(markup),
  "The page needs its title, canvas, and live status.");

const files = gameFiles(root);
const compiled = new Map();
let bytes = 0;
for (const filename of files) {
  const extension = extname(filename);
  const source = readFileSync(filename, "utf8");
  const size = statSync(filename).size;
  bytes += size;
  check(size > 100 && size < 160_000, "Unexpected file size: " + filename + " (" + size + ")");
  check(!/https?:\/\//i.test(source), "External web URL in " + filename);
  if (extension === ".js") compiled.set(relative(root, filename), new Script(source, { filename }));
}
check(compiled.size >= scripts.length, "All classic scripts should compile.");
check(bytes < 260_000, "Unexpected total game size.");

function runPage(query, devicePixelRatio = 1, storage = new Map()) {
  const noop = () => {};
  const gradient = { addColorStop: noop };
  const labels = [];
  const labelPaint = [];
  const listeners = new Map();
  const boardPaint = [];
  let callback, now = 1;
  const context = new Proxy({
    createLinearGradient: () => gradient,
    createRadialGradient: () => gradient,
    getTransform: () => ({ a: devicePixelRatio }),
    measureText: text => ({ width: text.length * 8 }),
    fillText(text) {
      labels.push(text);
      if (/^(Mark|Flank)/.test(text)) labelPaint.push([text, this.fillStyle]);
    },
    fillRect() {
      if (["#af382d24", "#52bca34a"].includes(this.fillStyle)) boardPaint.push(this.fillStyle);
    },
    stroke() {
      if (["#e06c6099", "#ff957e", "#ffa381", "#ffd48b"].includes(this.strokeStyle)) boardPaint.push(this.strokeStyle);
    },
  }, {
    get: (target, key) => target[key] ?? noop,
  });
  const canvas = {
    addEventListener: (name, listen) => listeners.set(name, listen),
    focus: noop,
    style: {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 768, height: 480 }),
    getContext: () => context,
  };
  const status = { textContent: "" };
  const sandbox = createContext({
    URLSearchParams, devicePixelRatio,
    addEventListener: noop,
    location: { search: query },
    document: {
      addEventListener: (name, listen) => listeners.set(name, listen),
      createElement: () => ({ getContext: () => context }),
      getElementById: id => id === "battlefield" ? canvas : status,
    },
    requestAnimationFrame: next => { callback = next; },
    performance: { now: () => now },
    localStorage: {
      getItem: key => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
    },
  });
  for (const name of scripts) compiled.get("js/" + name + ".js").runInContext(sandbox);
  return {
    ...sandbox.__ashfall, sandbox, canvas, labels, labelPaint, storage, boardPaint, status,
    step(ms = 750) {
      now += ms;
      labels.length = 0;
      labelPaint.length = 0;
      boardPaint.length = 0;
      callback(now);
    },
    key(key) {
      listeners.get("keydown")({ key, preventDefault: noop });
    },
    click(x, y) {
      listeners.get("pointerdown")({ clientX: x * .6, clientY: y * .6, button: 0, preventDefault: noop });
    },
  };
}

for (const [shot, screen] of Object.entries(scenes)) {
  const { state, sandbox, canvas, labels, boardPaint } = runPage("?shot=" + shot + "&seed=42", 2);
  check(state.screen === screen && state.frozen && state.muted, "Shot did not open frozen and silent: " + shot);
  check(canvas.width === 1536 && canvas.height === 960, "Canvas backing dimensions must track device pixel ratio.");
  check(labels.length > 20 && state.buttons.some(button => button.enabled), "Shot did not draw its screen: " + shot);
  if (state.battle) {
    check(sandbox.Ashfall.Combat.validateState(state.battle).length === 0, "Invalid staged battle: " + shot);
    check(state.battleSeed === 42, "Seed override did not reach the battle.");
  }
  if (shot === "cover") {
    const target = state.battle.units.find(unit => unit.id === state.inspectId);
    check(state.battle.turn === 4 && state.view.moves.has("8,1"), "Cover needs turn four and a legal path preview.");
    check(sandbox.Ashfall.Combat.forecastAttack(state.battle, state.view.unit, target).valid, "Cover forecast must be valid.");
    check(state.intents.some(intent => intent.action === "attack") && state.floats.length >= 3, "Cover needs intent and combat text.");
    check(labels.includes("HOLD THE LAST BRIDGE") && labels.includes("COMBAT FORECAST"), "Cover header and forecast must render.");
    const badges = labels.filter(label => ["ATK", "MOVE", "CAST", "HOLD"].includes(label));
    check(badges.length === state.battle.units.filter(unit => unit.side === "enemy" && unit.alive).length,
      "Every cover enemy should display an intent badge.");
    check(state.threatOn && state.threatTiles.size > 0 && labels.includes("Threat"), "Cover stages threat by default.");
    check(boardPaint.lastIndexOf("#af382d24") < boardPaint.indexOf("#52bca34a") && boardPaint[0] === "#af382d24" &&
      ["#e06c6099", "#ff957e", "#ffa381", "#ffd48b"].every(color => boardPaint.includes(color)),
      "The cover draws threat below movement, independent attack corners, and attack and movement intents.");
  }
  if (shot === "campaign") check(state.save.completed.length === 5 && state.mapId === "last-light-causeway", "Campaign scene progress.");
  if (shot === "roster") check(state.rosterId === "mara-flint" && labels.includes("Cinder Burst"), "Roster scene detail.");
  if (shot === "victory") check(state.buttons.filter(button => button.action === "perk").length === 3, "Victory needs perk choices.");
}
const start = runPage("?seed=17");
check(start.state.screen === "title" && start.state.skirmishSeed === 17 && !start.state.frozen, "Regular seeded title boot.");
const { state, sandbox, key, step, storage } = start;
const { Combat, EnemyAI } = sandbox.Ashfall;
function clickButton(page, action, value) {
  const match = page.state.buttons.find(entry => entry.action === action && (value === undefined || entry.value === value));
  assert.ok(match?.enabled, "Expected an enabled " + action + " button.");
  page.click(match.x + match.w / 2, match.y + match.h / 2);
}

function clickBoardTile(page, { x, y }) {
  const { width, height } = page.state.battle.map;
  const size = Math.floor(Math.min(819 / width, 600 / height));
  page.click(Math.round(468 - width * size / 2) + (x + .5) * size,
    Math.round(445 - height * size / 2) + (y + .5) * size);
}

const button = (action, value) => clickButton(start, action, value);
const clickTile = tile => clickBoardTile(start, tile);

key("h");
check(state.overlay === "help", "H should open the field manual.");
button("resume");
button("campaign");
key("Enter");
check(state.screen === "battle" && state.battle.mapId === "emberwake-verge", "Campaign deployment.");
check(!state.threatOn && state.threatTiles.size === 0, "Threat starts off in normal battles.");
key("t");
check(state.threatOn && state.threatTiles.size > 0, "T shows the current enemy threat range.");
button("threat");
check(!state.threatOn && state.threatTiles.size === 0, "The Threat button toggles the overlay off.");
button("threat");
const knight = state.battle.units[0];
const before = Combat.serializeBattle(state.battle);
clickTile(knight);
key("ArrowRight");
key("Enter");
step();
check(knight.x === 2 && knight.ap === 1, "Keyboard movement should spend one AP.");
check(state.threatOn, "The threat toggle stays on after movement.");
key("u");
check(Combat.serializeBattle(state.battle) === before, "Undo should restore the battle exactly.");
key("Tab");
check(state.selectedId !== knight.id, "Tab should select another hero with AP.");
key("Escape");
check(state.overlay === "pause", "Esc should pause the battle.");
button("resume");

const exercised = new Set();
for (let rounds = 0; rounds < 24 && state.screen === "battle"; rounds++) {
  for (const unit of Combat.computeTurnOrder(state.battle, "player")) {
    while (!state.battle.result && unit.alive && unit.ap > 0) {
      const action = EnemyAI.chooseEnemyAction(state.battle, unit);
      if (action.action === "hold") break;
      clickTile(unit);
      const ap = unit.ap;
      if (action.action === "move") clickTile(action.targetTile);
      else if (action.action === "attack") {
        clickTile(action.targetTile);
        check(state.armed === action.targetId && unit.ap === ap, "Attack should preview before confirmation.");
        key("Enter");
      } else {
        const index = unit.abilities.findIndex(entry => entry.id === action.abilityId);
        key(String(index + 2));
        clickTile(action.targetTile);
      }
      check(unit.ap < ap, "The UI should execute a previewed " + action.action + ".");
      exercised.add(action.action);
      step();
    }
  }
  if (state.screen !== "battle") break;
  key(" ");
  check(state.battle.phase === "enemy", "Space should begin the telegraphed enemy phase.");
  const initialTurn = state.battle.turn;
  for (let delay = 0; delay < 100 && state.screen === "battle" && state.battle.turn === initialTurn; delay++) step();
  step();
  check(state.battle.turn > initialTurn || state.screen !== "battle", "The enemy phase should finish on its own.");
}
check(["attack", "move", "ability"].every(action => exercised.has(action)), "Complete battle should exercise all action types.");
check(state.screen === "victory" && state.save.completed.includes("emberwake-verge"), "Battle won and recorded.");
check(JSON.parse(storage.get("ashfall-banner.campaign.v1")).unlocked.includes("cinderford"), "Campaign progress persisted.");
let perks = 0;
while (state.buttons.some(entry => entry.action === "perk") && perks++ < 20) key("1");
check(perks >= 1 && state.save.heroes.every(hero => hero.pendingPerks === 0), "Victory perk choices applied.");
button("finish");
check(state.screen === "campaign" && state.mapId === "cinderford", "Campaign returns to the newly unlocked battle.");

const wave = runPage("?seed=17", 1, storage);
wave.key("Enter");
wave.key("Enter");
check(wave.state.battle.mapId === "cinderford" && !wave.state.threatOn, "A new battle starts with its own threat toggle.");
wave.key("t");
wave.state.battle.turn = 2;
const sounds = [];
wave.sandbox.Ashfall.Audio.playSfx = name => sounds.push(name);
wave.key(" ");
for (let frame = 0; frame < 100 && wave.state.battle.phase === "enemy" && !wave.state.battle.result; frame++) wave.step(300);
const arrivals = wave.state.battle.units.filter(unit => unit.id.startsWith("reinforcement-"));
check(wave.state.battle.turn === 3 && arrivals.length === 2, "The player phase begins with the Cinderford wave.");
check(wave.labels.includes("REINFORCEMENTS!") && sounds.filter(sound => sound === "horn").length === 1,
  "The wave displays a floating banner and triggers one horn.");
check(wave.status.textContent === "Enemy reinforcements arrive!", "The reinforcement announcement reaches the live status.");
check(arrivals.every(unit => wave.state.intents.some(intent => intent.unitId === unit.id)), "New enemies immediately have intents.");
check(wave.state.threatOn && wave.state.threatTiles.size === wave.sandbox.Ashfall.EnemyAI.computeThreatRange(wave.state.battle).size,
  "The overlay refreshes after the wave arrives.");
wave.key("Escape");
const leave = wave.state.buttons.find(entry => entry.action === "leave");
wave.click(leave.x + leave.w / 2, leave.y + leave.h / 2);
wave.key("Enter");
check(wave.state.battle.turn === 1 && wave.state.threatOn, "Replaying the same battle remembers its threat toggle.");

key("Escape");
button("skirmish");
check(state.battleSeed === 17 && state.battle.wave === 1 && state.battle.battleIndex === 6 && !state.threatOn,
  "Skirmish starts at wave one and uses the URL seed and middle scaling tier.");
key("r");
check(state.battleSeed === 18 && state.battle.mapId === "skirmish-18", "Reroll starts a new seeded skirmish.");
key("m");
check(state.muted && storage.get("ashfall-banner.muted") === "true", "Mute shortcut persists the preference.");

const ladder = runPage("?seed=17");
const otherTab = runPage("?seed=17", 1, ladder.storage);
const ladderCombat = ladder.sandbox.Ashfall.Combat;
clickButton(ladder, "skirmish");
const initialMutator = ladderCombat.MUTATORS[ladder.state.battle.mutator];
check(ladder.labels.includes("SKIRMISH WAVE 1") &&
  ladder.labels.includes(initialMutator.name + "  ·  " + initialMutator.effect), "The objective banner shows wave one and its mutator.");

function resolveSkirmish(page, result) {
  const { battle } = page.state;
  const defeatedSide = result === "victory" ? "enemy" : "player";
  for (const unit of battle.units.filter(entry => entry.side === defeatedSide)) {
    Object.assign(unit, { hp: 0, alive: false, ap: 0, moveLeft: 0, counterReady: false });
  }
  page.sandbox.Ashfall.Combat.startSideTurn(battle, "enemy");
  page.step();
  check(page.state.screen === result, "The skirmish wave should resolve as " + result + ".");
}

const firstParty = ladder.state.battle.units.filter(unit => unit.side === "player");
Object.assign(firstParty[0], { hp: 0, alive: false, ap: 0, moveLeft: 0, counterReady: false });
ladderCombat.gainExperience(firstParty[1], 16);
firstParty[1].hp = 5;
resolveSkirmish(ladder, "victory");
check(ladder.labels.includes("Wave 1 cleared — Next Wave") && ladder.labels.includes("Retreat to Title") &&
  ladder.labels.includes(initialMutator.name) && ladder.labels.includes(initialMutator.effect),
  "Victory shows the wave, both run choices, and the mutator.");
clickButton(ladder, "nextWave");
const secondParty = ladder.state.battle.units.filter(unit => unit.side === "player");
check(ladder.state.battle.wave === 2 && ladder.state.battleSeed === 18 &&
  ladder.state.battle.mutator === ladderCombat.rollSkirmishMutator(18, 2), "Next Wave advances the seed and rolls the new mutator.");
check(!secondParty[0].alive && ladder.state.selectedId === secondParty[1].id &&
  secondParty[1].hp === 5 + Math.ceil(firstParty[1].maxHp * .30) && secondParty[1].xp === firstParty[1].xp &&
  secondParty[1].level === firstParty[1].level, "The roster carries forward and selects a surviving hero.");
resolveSkirmish(ladder, "victory");
ladder.key("Enter");
check(ladder.state.battle.wave === 3 && ladder.state.battleSeed === 20 && ladder.labels.includes("SKIRMISH WAVE 3"),
  "Enter opens wave three and the wave is visible in the top bar.");
resolveSkirmish(ladder, "defeat");
check(ladder.storage.get("ashfall-banner.best-wave") === "3" && ladder.labels.includes("Best wave 3") &&
  ladder.state.buttons.every(entry => !["nextWave", "retry"].includes(entry.action)), "Defeat records the best wave and ends the run.");
ladder.key("Enter");
check(ladder.state.screen === "title" && ladder.labels.includes("Skirmish · Best Wave 3"), "The title button shows the recorded wave.");
const savedLadder = runPage("?seed=17", 1, ladder.storage);
check(savedLadder.labels.includes("Skirmish · Best Wave 3"), "The best wave survives a fresh page load.");
clickButton(savedLadder, "skirmish");
check(savedLadder.state.battle.wave === 1 && savedLadder.state.battle.units[0].alive, "A new run starts with a fresh roster.");
resolveSkirmish(savedLadder, "victory");
clickButton(savedLadder, "leave");
check(savedLadder.state.screen === "title" && savedLadder.state.bestWave === 3, "Retreat returns to the title and keeps the higher record.");
clickButton(otherTab, "skirmish");
resolveSkirmish(otherTab, "defeat");
check(otherTab.state.bestWave === 3 && otherTab.storage.get("ashfall-banner.best-wave") === "3",
  "A tab that was open earlier preserves a higher record written by another tab.");

const slowPhase = runPage("?seed=17");
const fastPhase = runPage("?seed=17");
clickButton(slowPhase, "skirmish");
clickButton(fastPhase, "skirmish");
check(fastPhase.labels.includes("1x"), "The top bar shows the default enemy speed.");
fastPhase.key("f");
check(fastPhase.state.enemySpeed === 2 && fastPhase.labels.includes("2x"), "F cycles enemy speed to 2x.");
clickButton(fastPhase, "speed");
check(fastPhase.state.enemySpeed === 4 && fastPhase.labels.includes("4x") &&
  fastPhase.storage.get("ashfall-banner.enemy-speed") === "4", "The speed button cycles to 4x and saves it.");
const savedSpeed = runPage("?seed=17", 1, fastPhase.storage);
check(savedSpeed.state.enemySpeed === 4, "Enemy speed survives a fresh page load.");
slowPhase.key(" ");
fastPhase.key(" ");
fastPhase.key("f");
check(fastPhase.state.enemySpeed === 1, "F wraps 4x back to 1x during the enemy phase.");
fastPhase.key("f");
clickButton(fastPhase, "speed");
const locked = JSON.stringify(fastPhase.state.battle);
const lockedCursor = fastPhase.state.cursor;
for (const command of ["ArrowRight", "Enter", "2", "Tab", " ", "r"]) fastPhase.key(command);
clickBoardTile(fastPhase, { x: 0, y: 0 });
check(JSON.stringify(fastPhase.state.battle) === locked && fastPhase.state.cursor === lockedCursor &&
  !fastPhase.state.buttons.find(entry => entry.action === "end").enabled, "Battle inputs remain locked during the fast enemy phase.");

function phaseDuration(page) {
  for (let elapsed = 40; elapsed <= 10_000; elapsed += 40) {
    page.step(40);
    if (page.state.battle.phase === "player") return elapsed;
  }
  assert.fail("Enemy phase did not complete.");
}

const fastDuration = phaseDuration(fastPhase);
const slowDuration = phaseDuration(slowPhase);
check(fastDuration < slowDuration / 2 && fastPhase.state.enemy === null && fastPhase.state.motions.size === 0,
  "The 4x phase completes its animations in substantially less time.");
check(JSON.stringify(fastPhase.state.battle) === JSON.stringify(slowPhase.state.battle),
  "The phase has the same combat outcome at both speeds.");

const callout = runPage("?seed=1");
callout.key("Enter");
callout.key("Enter");
const calloutBattle = callout.state.battle;
const [striker, flanker] = calloutBattle.units;
const marked = calloutBattle.units.find(unit => unit.side === "enemy");
Object.assign(marked, { x: 2, y: 3, hp: 28, maxHp: 28 });
marked.status.mark = 2;
Object.assign(flanker, { x: 3, y: 3 });
clickBoardTile(callout, striker);
callout.key("2");
callout.key("ArrowRight");
check(["Mark +15%", "Flank +14%", "Marked target +3 damage"].every(reason =>
  callout.labelPaint.some(([label, color]) => label === reason && color === "#f2c77d")),
  "The combat forecast paints mark and flank reasons gold.");
callout.key("Enter");
check(callout.labels.includes("MARKED +3") && callout.labels.includes("FLANK!"), "A combined attack renders both callouts.");
callout.step();
flanker.x = 4;
calloutBattle.burningTiles["3,3"] = 3;
calloutBattle.rngState = 1;
callout.key("4");
clickBoardTile(callout, marked);
check(callout.labels.includes("INTO THE FIRE!"), "Pushing an enemy into fire renders the hazard callout.");

const difficulty = runPage("?seed=17");
check(difficulty.state.difficulty === "standard", "The title starts on Standard.");
difficulty.key("d");
check(difficulty.state.difficulty === "iron" && difficulty.storage.get("ashfall-banner.difficulty") === "iron",
  "D cycles the title difficulty and saves it.");
const selector = difficulty.state.buttons.find(entry => entry.action === "difficulty");
difficulty.click(selector.x + selector.w / 2, selector.y + selector.h / 2);
check(difficulty.state.difficulty === "story", "Clicking the difficulty selector wraps Iron to Story.");
const resumed = runPage("?seed=17", 1, difficulty.storage);
check(resumed.state.difficulty === "story", "Difficulty survives a fresh page load.");
resumed.key("Enter");
check(resumed.labels.includes("Campaign map  /  Story difficulty"), "The campaign shows the active difficulty.");
resumed.key("Enter");
const storyImp = resumed.state.battle.units.find(unit => unit.type === "ember-imp");
check(resumed.state.battle.difficulty === "story" && resumed.state.battle.battleIndex === 1 &&
  storyImp.maxHp === resumed.sandbox.Ashfall.Heroes.ENEMY_TYPES["ember-imp"].hp - 2,
  "Campaign deployment applies the chosen difficulty and map index.");
const cursorX = resumed.state.cursor.x;
resumed.key("d");
check(resumed.state.cursor.x === cursorX + 1 && resumed.state.difficulty === "story", "D still moves the battle cursor.");

const loss = runPage("?seed=17");
loss.key("Enter");
loss.key("Enter");
for (let frame = 0; frame < 600 && loss.state.screen === "battle"; frame++) {
  if (loss.state.battle.phase === "player" && !loss.state.battle.result) loss.key(" ");
  loss.step();
}
check(loss.state.screen === "defeat", "Enemy actions can finish the battle in defeat.");
const casualty = loss.state.save.heroes.find(hero => hero.scars > 0);
check(casualty && loss.state.save.records["emberwake-verge"].lastResult === "defeat", "Defeat records scars.");
loss.key("Enter");
const veteran = loss.state.battle.units.find(unit => unit.id === casualty.id);
const maxHp = loss.sandbox.Ashfall.Heroes.HERO_BY_ID[casualty.id].hp;
check(loss.state.screen === "battle" && loss.state.battle.turn === 1 && veteran.maxHp === maxHp - 2,
  "Retry restarts the battle and applies the recorded scar.");

console.log("PASS " + assertions + " assertions | " + files.length + " game files | " + compiled.size +
  " classic scripts | " + Object.keys(scenes).length + " rendered scenes | campaign battle completed via UI | " + bytes.toLocaleString("en-US") + " bytes");
