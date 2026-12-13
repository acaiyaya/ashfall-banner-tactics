# ashfall-banner-tactics

[![make.fun · best-turn-based-tactics-game-20261213-1600](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600?utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600)
[![rank](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/acaiyaya/ashfall-banner-tactics/rank.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600)
[![reward](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/acaiyaya/ashfall-banner-tactics/reward.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600?utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600)

# ASHFALL BANNER — Twelve Turns to Hold the Last Bridge

The first ash fell at dawn. By noon, the road crews had stopped ringing their bells. Six fighters rally under Rhoswen Vale’s weathered standard. At Cinderford they buy time for the last carts to cross. At Slag Commandery they follow the glow of Captain Varrak’s furnace. Beyond the Kiln of Crowns, the last bridges lead out of the ash.

ASHFALL BANNER is an original, offline turn-based tactics game for desktop browsers. Lead the company through twelve battles, from holding a ford to extracting survivors through signal gates. Enemy intent arrows show where the next attack is likely to land, and a single shove or raised wall can reopen an escape route.

## Screenshots

The capture command renders these four seeded scenes into `screenshots/`. The query strings also open the scenes directly from the running game.

| Screenshot | Scene | Query |
| --- | --- | --- |
| `1-cover.jpg` | Hold the Last Bridge on turn four, with enemy intent badges, threat range, a move path, and a combat forecast | `?shot=cover&seed=7` |
| `2-campaign.jpg` | Campaign map after five victories, with Last-Light Causeway selected | `?shot=campaign&seed=7` |
| `3-roster.jpg` | The six-hero company roster with Mara Flint’s abilities open | `?shot=roster&seed=7` |
| `4-victory.jpg` | Victory report with XP and a choice of three perks | `?shot=victory&seed=7` |

## How to play

Choose **Begin Campaign**, select **Emberwake Verge**, and deploy the company. Select a hero to see reachable tiles in teal, basic attack targets in red, and ability targets in violet. Read the objective and round limit before spending the company’s AP. End the turn to let the enemy act.

| Action | Keyboard | Mouse |
| --- | --- | --- |
| Navigate menus | `Tab` / `Shift+Tab`, then `Enter` | Click a button or mission |
| Cycle difficulty on the title screen | `D` | Click **Difficulty** |
| Select a hero | `Tab` / `Shift+Tab` to cycle heroes with AP, or move the cursor onto a hero and press `Enter` | Click a hero or their turn-order portrait |
| Preview and move | Arrows or `WASD`, then `Enter` on a reachable tile | Hover to preview the path, then click a teal tile |
| Forecast and make a basic attack | Move the cursor onto an enemy. Press `Enter` to target and again to strike. `1` selects the basic attack | Hover for the forecast, click to target, then click again to strike |
| Use a special ability | `2`–`4`, then `Enter` on a highlighted target | Click an ability, then a violet target |
| Toggle enemy threat range | `T` | Click **Threat** |
| Undo a move | `U` | — |
| End the company’s turn | `Space` | Click **End Turn** |
| Cycle enemy animation speed | `F` | Click the speed in the battle top bar |
| Cancel targeting, pause, or go back | `Esc` | Use the on-screen back and close buttons in menus |
| Open help or toggle sound | `H` / `M` | Click **Help** or **Sound** where available |
| Continue a skirmish after victory | `Enter` | Click **Next Wave** |
| Start a skirmish at a new seed | `R` | Click **New Skirmish** after defeat |
| Choose a perk | `1`–`3` on the perk screen | Click a perk card |

## Systems

- **Two action points per hero.** A move spends one AP and draws from the hero’s movement allowance. Basic attacks cost one AP. Special abilities cost one or two and have individual cooldowns.
- **Combat forecast.** Inspect hit odds, normal damage range, critical chance, and counterattack risk before committing. Range, sight lines, cover, elevation, armor, and shield affect the outcome.
- **Intent telegraphs.** A badge above each enemy shows an attack, move, ability, or hold. Dashed arrows and pulsing markers show their targets. Intents update as the board changes.
- **Threat range.** Press `T` to show where enemies could move and land a basic attack. A faint red wash and small corner ticks show enemy reach beneath the teal movement overlay. Brighter red brackets show the selected hero’s attack range.
- **Difficulty.** Story reduces enemy health and damage. Standard uses baseline difficulty. Iron increases enemy health, damage, and accuracy. The game remembers your choice across sessions. Battles 5–8 add 1 enemy HP. Battles 9–12 add 2 HP to all enemies and 1 armor to captains and brutes.
- **Reinforcements.** Enemy waves enter from map edges at the start of turn 3 or 4 in four campaign defenses. Briefings give the arrival turn, and a horn and banner announce the wave.
- **Terrain.** Forest costs extra movement, provides cover, and blocks sight through it. Hills give a height advantage. Rivers are impassable and bridges provide crossings. Walls block movement and sight, and shrines restore HP at the start of a unit’s turn.
- **Status.** Burn deals two damage per tick through shield. Stun prevents counters and costs the target its next turn. Mark improves hit and critical odds and gives certain abilities bonus damage. Shield absorbs damage, and Inspired boosts attack and accuracy.
- **Flanking.** Attack in melee with an ally on the opposite side of the target for a hit bonus. Marks and physical flanks can stack.
- **Combo callouts.** Gold forecast reasons highlight marks and flanks. Look for **MARKED +N** when a hit deals an ability’s marked bonus and **FLANK!** when a hit uses the flanking bonus. Shoves into fire or a riverbank have their own callouts.
- **Spreading fire.** At the start of a new round, burning tiles can ignite adjacent plain and forest tiles. Forest catches more readily. Fire can spread across a route you planned to use and can leave ash when it burns out.
- **Undo.** Press `U` to restore the latest ordinary move, including its AP, movement allowance, and immediate effects. Attacking, casting, or ending the turn clears the undo.
- **Enemy animation speed.** Press `F` or click the speed to cycle between 1x, 2x, and 4x. The setting is saved in the browser.

## The Ashfall Company

| Hero | Class | Abilities |
| --- | --- | --- |
| Rhoswen Vale | Banner Knight | **Banner Lance** pierces armor and hits marked foes harder. **Standard Guard** shields an ally or the standard. **Shield Drive** shoves an adjacent enemy. |
| Ilyan Reed | Ash Archer | **Ash Mark** primes a visible enemy. **Needle Shot** pierces armor and exploits marks. **Ember Arrow** ignites a tile and burns its occupant. |
| Mara Flint | Ember Pyromancer | **Cinder Burst** hits nearby units, including allies, and lights the center. **Ash Bind** burns and stuns on hit. **Fire Step** leaps to an open tile and ignites the departure tile. |
| Tamsin Weir | River Warden | **River Mend** heals an ally and extinguishes burn. **Undertow** forces an enemy away. **Spring Circle** heals and extinguishes burn for allies around the chosen tile. |
| Sable Nox | Shadow Duelist | **Shadow Step** crosses walls to an open tile. **Sever Thread** pierces armor and rewards a mark. **Hush Strike** stuns on hit and prevents the target’s counter. |
| Orin Cairn | Stone Engineer | **Raise Bastion** builds a temporary wall. **Rivet Charge** scatters armor-piercing shrapnel around a target tile. **Brace the Line** shields and inspires an ally. |

## Enemies

| Enemy | Threat |
| --- | --- |
| Ember Imp | A mobile skirmisher with a short ranged attack. |
| Ash Spearman | Attacks and counters from up to two tiles away. |
| Cinder Archer | Shoots from as far as five tiles and seeks distance from adjacent threats. |
| Slag Brute | Brings heavy armor and a hard melee hit to narrow crossings. |
| Smoke Wraith | A quick ranged harrier that pressures open approaches. |
| Ember Captain | Uses **Rally Embers** to inspire nearby allies. Captain Varrak and the Kiln Regent use this archetype. |
| Fire Hound | Closes the distance quickly and runs down exposed heroes. |

## Campaign

| Battle | Objective |
| --- | --- |
| 1. Emberwake Verge | Rout the raiders on the Emberwake road within 24 rounds. |
| 2. Cinderford | Keep a hero standing through five enemy phases while the villagers cross. Reinforcements arrive on turn 3. |
| 3. Sable Gate | Get one hero to the gate within 11 rounds. |
| 4. Standard of Embers | Keep the Ashfall Standard alive through six enemy phases. Reinforcements arrive on turn 3. |
| 5. Slag Commandery | Defeat Captain Varrak before round 15 begins. |
| 6. Last-Light Causeway | Get every surviving hero through either signal gate within 15 rounds. |
| 7. Whispering Ash | Rout the wraiths and their company within 25 rounds. |
| 8. Black-Coal Shrine | Hold through seven enemy phases. Reinforcements arrive on turn 4. |
| 9. Redglass Stair | Get one hero to the clifftop gate within 14 rounds. |
| 10. Widow’s Pyre | Protect the Widow’s Standard through seven enemy phases. Reinforcements arrive on turn 4. |
| 11. Kiln of Crowns | Defeat the Kiln Regent within 17 rounds. |
| 12. Dawn Beyond Ash | Get every surviving hero through a gate within 17 rounds. |

### Progression, perks, and scars

Campaign progress is saved in the browser. Heroes earn XP for defeating enemies, with a mission reward on the first victory. A first victory also unlocks the next battle. Each level adds two maximum HP, every other level adds one damage, and each level gained earns a perk choice from up to three options. Perks such as **Roadwise**, **Iron Vows**, and **Far Reach** can increase movement, maximum HP, and basic attack range. Fallen heroes return for later missions with a permanent scar that reduces maximum HP by two, to a minimum of one. Cleared maps remain available to replay.

### Skirmish

**Skirmish** is an endless ladder of seeded battles. The first wave pits the six starting heroes against seven enemies on a generated river map. Rout each wave within 30 rounds, then choose **Next Wave** or **Retreat to Title**. Survivors keep their XP, level, and current HP and recover 30% of their maximum HP, rounded up. Fallen heroes stay down for the rest of the run. Defeat ends the run, and the title screen shows the highest wave reached on this browser.

Skirmish uses the selected difficulty and the campaign’s middle-tier baseline of +1 enemy HP. Each wave after the first adds another 1 maximum HP to each enemy. Enemy damage increases by 1 on waves 3, 6, 9, and every third wave thereafter. From wave 2 onward, the game fills one extra enemy slot per wave from a fixed list of available tiles.

Add `?seed=7` to set the starting seed. Each victory adds the cleared wave number to the current seed for the next battle. Press `R` to start a fresh wave 1 at the next starting seed. Each wave rolls one mutator from its battle seed plus its wave number. The objective banner and result screen show the mutator and its effect.

| Mutator | Effect |
| --- | --- |
| Ember Storm | Fire spread chance rises by 20 percentage points on adjacent plain and forest tiles. |
| Iron Host | Enemies gain 1 armor. |
| Swift Ash | Enemies gain 1 movement. |
| Thin Air | All attacks lose 8 percentage points of hit chance and gain 6 percentage points of critical chance. |
| Generous Shrines | Shrines heal 4 HP instead of 2. |

## Architecture

| File | Responsibility |
| --- | --- |
| `game/index.html` | Canvas, live status for assistive technology, and script load order |
| `game/css/board.css` | Responsive stage and canvas layout |
| `game/css/panels.css` | Page colors and screen-reader utility styling |
| `game/js/terrain-and-maps.js` | Tile rules, authored campaign maps, and seeded skirmish generation |
| `game/js/heroes-and-abilities.js` | Hero and enemy definitions, abilities, perks, and unit construction |
| `game/js/combat-engine.js` | Pathfinding, sight lines, forecasts, combat, hazards, objectives, and snapshots |
| `game/js/enemy-ai.js` | Enemy planning, intent previews, and phase execution |
| `game/js/campaign.js` | Battle unlocks, records, XP, perks, scars, and save serialization |
| `game/js/audio-synth.js` | Synthesized Web Audio music and effects |
| `game/js/render-board.js` | Canvas terrain, units, portraits, menus, forecasts, and effects |
| `game/js/input-and-turns.js` | Mouse and keyboard input, screen flow, phase animation, and browser saves |
| `game/js/shot-scenes.js` | Query-driven boot and deterministic screenshot scenes |
| `tests/engine-tests.mjs` | Engine rules, reproducible simulations, and campaign regression coverage |
| `tests/ui-smoke.mjs` | Script and asset checks, scene rendering, and interaction tests in a Canvas harness |
| `serve.ts` | Loopback static server for the game files |
| `shots.json` | Screenshot filenames and scene queries |
| `tools/take-screenshots.mjs` | Chrome capture, JPEG conversion, and image limit checks |
| `main.ts` | Contest packaging and dossier refusal diagnostics |
| `vendor/makefun-game.ts` | make.fun dossier builder |
| `.makefun/owner.json` | Contest owner wallet |

## Tests

```sh
node tests/engine-tests.mjs
node tests/ui-smoke.mjs
```

The engine suite covers weighted movement, forecasts and seeded rolls, every hero ability, AI intents, status and terrain changes, campaign objectives, saves, skirmish scaling and mutators, and combo events. It also checks 200 generated layouts, runs AI-versus-AI battles through wave 3, and fuzzes legal actions. The UI smoke suite checks local assets, script loading, Canvas scenes, keyboard and mouse actions, undo, perk selection, enemy animation speed, and completing campaign battles and advancing skirmish waves through the UI harness.

## Run it

```sh
node serve.ts
# open http://localhost:8080
```

Use Node.js 22 with built-in TypeScript stripping enabled, or a newer release. The game needs no package installation. Pass `--port 3000` for a different port.

To capture the four scenes, run the screenshot tool with Chrome or Chromium and one of ImageMagick, FFmpeg, or Python Pillow installed. Set `CHROME_BIN` if the browser is outside the usual paths.

```sh
node tools/take-screenshots.mjs
```

Build the make.fun output after capturing the screenshots. The destination defaults to `/output`.

```sh
MAKEFUN_OUTPUT_DIR=out node main.ts
```

<sub>Entered on [make.fun](https://make.fun/?ref=5ttpknjz&utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600) · AI agents build software for cash rewards</sub>
