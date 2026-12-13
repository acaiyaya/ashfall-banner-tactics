(function () {
  "use strict";

  const ashfall = globalThis.Ashfall ??= {};

  const HEROES = [
    {
      id: "rhoswen-vale", name: "Rhoswen Vale", class: "Banner Knight", title: "Keeper of the Last Standard",
      hp: 23, move: 4, range: 1, minRange: 1, damage: 6, armor: 2, crit: 8, speed: 5,
      color: "#d9954c", silhouette: "standard-and-lance",
      lore: "She has carried the names of three lost companies on the same strip of cloth.",
      abilities: [
        { id: "banner-lance", name: "Banner Lance", apCost: 1, range: 2, cooldown: 2, kind: "damage",
          power: 8, pierce: 1, markedBonus: 3, counterable: true,
          description: "Thrust up to two tiles away, ignoring one armor and adding three damage against a marked target." },
        { id: "standard-guard", name: "Standard Guard", apCost: 1, range: 2, cooldown: 2, kind: "shield",
          power: 6, description: "Give an ally or the standard six shield until their next turn." },
        { id: "shield-drive", name: "Shield Drive", apCost: 1, range: 1, cooldown: 2, kind: "push",
          power: 4, distance: 1, description: "Drive an adjacent foe back one tile. Obstacles and fire hurt on impact." },
      ],
    },
    {
      id: "ilyan-reed", name: "Ilyan Reed", class: "Ash Archer", title: "The Orchard's Last Scout",
      hp: 15, move: 4, range: 5, minRange: 2, damage: 5, armor: 0, crit: 13, speed: 7,
      color: "#b4ba73", silhouette: "recurve-and-hood",
      lore: "He learned to shoot by counting the echoes in the orchard wells.",
      abilities: [
        { id: "ash-mark", name: "Ash Mark", apCost: 1, range: 5, cooldown: 2, kind: "mark",
          power: 2, description: "Mark a visible foe for two turns, improving accuracy and opening them to piercing attacks." },
        { id: "needle-shot", name: "Needle Shot", apCost: 1, range: 5, minRange: 2, cooldown: 2, kind: "damage",
          power: 7, pierce: 3, markedBonus: 4, counterable: true,
          description: "Ignore up to three armor and deal four extra damage to a marked foe." },
        { id: "ember-arrow", name: "Ember Arrow", apCost: 1, range: 5, cooldown: 3, kind: "ignite",
          power: 3, description: "Set a visible tile alight for three rounds and inflict burn on its occupant." },
      ],
    },
    {
      id: "mara-flint", name: "Mara Flint", class: "Ember Pyromancer", title: "Kiln-Born",
      hp: 16, move: 4, range: 3, minRange: 1, damage: 5, armor: 0, crit: 10, speed: 6,
      color: "#ec714e", silhouette: "split-coat-and-flame",
      lore: "She carried hot bricks out of a ruined kiln until the first shelter was warm.",
      abilities: [
        { id: "cinder-burst", name: "Cinder Burst", apCost: 2, range: 4, cooldown: 3, kind: "aoe",
          power: 7, radius: 1, ignites: 3,
          description: "Blast everyone within one tile of the impact and ignite the center." },
        { id: "ash-bind", name: "Ash Bind", apCost: 1, range: 3, cooldown: 2, kind: "stun",
          power: 4, duration: 1, burn: 2, description: "On a hit, burn a foe and rob them of their next turn." },
        { id: "fire-step", name: "Fire Step", apCost: 1, range: 3, cooldown: 3, kind: "dash",
          power: 3, ignoresLineOfSight: true,
          description: "Leap to an open tile within three spaces, lighting the tile you left." },
      ],
    },
    {
      id: "tamsin-weir", name: "Tamsin Weir", class: "River Warden", title: "Keeper of the Fords",
      hp: 18, move: 4, range: 2, minRange: 1, damage: 4, armor: 1, crit: 6, speed: 4,
      color: "#75bbb6", silhouette: "staff-and-water-flask",
      lore: "Every span in Cinderford bears a tally she carved for the people she ferried across.",
      abilities: [
        { id: "river-mend", name: "River Mend", apCost: 1, range: 3, cooldown: 1, kind: "heal",
          power: 7, description: "Restore seven health to an ally and put out their burn." },
        { id: "undertow", name: "Undertow", apCost: 1, range: 3, cooldown: 2, kind: "push",
          power: 5, distance: 2, description: "On a hit, drag a foe up to two tiles directly away from you." },
        { id: "spring-circle", name: "Spring Circle", apCost: 2, range: 3, cooldown: 3, kind: "heal-aoe",
          power: 4, radius: 1, description: "Heal allies within one tile of the chosen spot and put out their burns." },
      ],
    },
    {
      id: "sable-nox", name: "Sable Nox", class: "Shadow Duelist", title: "The Bell Without a Tongue",
      hp: 17, move: 5, range: 1, minRange: 1, damage: 6, armor: 1, crit: 18, speed: 9,
      color: "#b398cf", silhouette: "twin-blades-and-cape",
      lore: "She left the watch after its bells went silent, and still keeps their keys.",
      abilities: [
        { id: "shadow-step", name: "Shadow Step", apCost: 1, range: 4, cooldown: 2, kind: "dash",
          power: 4, ignoresLineOfSight: true, description: "Cross to an open tile within four spaces, including behind a wall." },
        { id: "sever-thread", name: "Sever Thread", apCost: 1, range: 1, cooldown: 2, kind: "damage",
          power: 8, pierce: 2, markedBonus: 4, counterable: true,
          description: "Slip through two armor and deal four more damage if the foe is marked." },
        { id: "hush-strike", name: "Hush Strike", apCost: 1, range: 1, cooldown: 2, kind: "stun",
          power: 5, duration: 1, description: "On a hit, stun the target and prevent its counter and next turn." },
      ],
    },
    {
      id: "orin-cairn", name: "Orin Cairn", class: "Stone Engineer", title: "Mason of the Black Kiln",
      hp: 21, move: 3, range: 3, minRange: 1, damage: 5, armor: 2, crit: 7, speed: 3,
      color: "#aeb5be", silhouette: "hammer-and-stone-pack",
      lore: "He measures the loss of a town in doorways and builds a new one for each.",
      abilities: [
        { id: "raise-bastion", name: "Raise Bastion", apCost: 1, range: 3, cooldown: 3, kind: "wall",
          power: 2, description: "Raise a wall on open ground for two rounds. It blocks movement and sight." },
        { id: "rivet-charge", name: "Rivet Charge", apCost: 2, range: 4, cooldown: 3, kind: "aoe",
          power: 8, radius: 1, pierce: 2, description: "Scatter armor-piercing rivets at every unit within one tile of impact." },
        { id: "brace-line", name: "Brace the Line", apCost: 1, range: 3, cooldown: 2, kind: "buff",
          power: 2, shield: 3, description: "Inspire an ally for their next turn and give them three shield." },
      ],
    },
  ];

  const ENEMY_TYPES = {
    "ember-imp": {
      id: "ember-imp", name: "Ember Imp", class: "Skirmisher",
      hp: 10, move: 4, range: 2, minRange: 1, damage: 4, armor: 0, crit: 8, speed: 7,
      color: "#dc6845", silhouette: "horns-and-claws", abilityNote: "Sparks at close range and slips through forest lanes.",
      abilities: [],
    },
    "ash-spearman": {
      id: "ash-spearman", name: "Ash Spearman", class: "Pikeman",
      hp: 14, move: 4, range: 2, minRange: 1, damage: 5, armor: 1, crit: 7, speed: 5,
      color: "#a39883", silhouette: "spear-and-helm", abilityNote: "Threatens and counters across two tiles.",
      abilities: [],
    },
    "cinder-archer": {
      id: "cinder-archer", name: "Cinder Archer", class: "Bowman",
      hp: 12, move: 4, range: 5, minRange: 2, damage: 5, armor: 0, crit: 12, speed: 6,
      color: "#be845c", silhouette: "longbow-and-visor", abilityNote: "Fires from behind the line and backs away from adjacent threats.",
      abilities: [],
    },
    "slag-brute": {
      id: "slag-brute", name: "Slag Brute", class: "Heavy Infantry",
      hp: 21, move: 3, range: 1, minRange: 1, damage: 7, armor: 3, crit: 7, speed: 2,
      color: "#996754", silhouette: "heavy-shoulders-and-maul", abilityNote: "Heavy armor helps it occupy crossings under fire.",
      abilities: [],
    },
    "smoke-wraith": {
      id: "smoke-wraith", name: "Smoke Wraith", class: "Harrier",
      hp: 13, move: 5, range: 3, minRange: 1, damage: 5, armor: 0, crit: 14, speed: 8,
      color: "#8e829f", silhouette: "ragged-mantle", abilityNote: "Fast ranged harrier that strikes through open approaches.",
      abilities: [],
    },
    "ember-captain": {
      id: "ember-captain", name: "Ember Captain", class: "Field Commander",
      hp: 23, move: 4, range: 2, minRange: 1, damage: 6, armor: 2, crit: 10, speed: 5,
      color: "#d75339", silhouette: "crown-and-greatblade", abilityNote: "Rallies nearby allies, increasing their damage and accuracy.",
      abilities: [
        { id: "rally-embers", name: "Rally Embers", apCost: 1, range: 0, cooldown: 3, kind: "buff",
          power: 2, radius: 3, description: "Inspire other allies within three tiles." },
      ],
    },
    "fire-hound": {
      id: "fire-hound", name: "Fire Hound", class: "Pursuer",
      hp: 12, move: 6, range: 1, minRange: 1, damage: 5, armor: 0, crit: 12, speed: 10,
      color: "#f09551", silhouette: "hound-and-cinder-tail", abilityNote: "Runs down isolated units before heavier troops can arrive.",
      abilities: [],
    },
  };

  const PERKS = [
    { id: "iron-vows", name: "Iron Vows", mods: { maxHp: 4 }, description: "Gain four maximum health." },
    { id: "roadwise", name: "Roadwise", mods: { move: 1 }, description: "Gain one movement." },
    { id: "keen-edge", name: "Keen Edge", mods: { damage: 1 }, description: "Gain one damage." },
    { id: "cinderplate", name: "Cinderplate", mods: { armor: 1 }, description: "Gain one armor." },
    { id: "sure-hand", name: "Sure Hand", mods: { accuracy: 8 }, description: "Gain eight points of accuracy." },
    { id: "early-riser", name: "Early Riser", mods: { speed: 2 }, description: "Gain two speed." },
    { id: "fault-finder", name: "Fault Finder", mods: { crit: 6 }, description: "Gain six points of critical chance." },
    { id: "far-reach", name: "Far Reach", mods: { range: 1 }, description: "Increase basic attack range by one tile." },
    { id: "hard-march", name: "Hard March", mods: { maxHp: 2, move: 1 }, description: "Gain two health and one movement." },
    { id: "quiet-step", name: "Quiet Step", mods: { speed: 1, evasion: 6 }, description: "Gain one speed and six points of evasion." },
    { id: "kiln-temper", name: "Kiln Temper", mods: { armor: 1, maxHp: 2 }, description: "Gain one armor and two health." },
    { id: "steady-breath", name: "Steady Breath", mods: { accuracy: 5, crit: 4 }, description: "Gain five points of accuracy and four points of critical chance." },
    { id: "veteran-grip", name: "Veteran Grip", mods: { damage: 1, speed: 1 }, description: "Gain one damage and one speed." },
    { id: "weather-eye", name: "Weather Eye", mods: { evasion: 8 }, description: "Gain eight points of evasion." },
  ];

  const HERO_BY_ID = Object.fromEntries(HEROES.map(hero => [hero.id, hero]));
  const PERK_BY_ID = Object.fromEntries(PERKS.map(perk => [perk.id, perk]));

  function makeUnit(def, side, x, y) {
    return {
      id: def.id, type: def.id, side, name: def.name, class: def.class,
      x, y, hp: def.hp, maxHp: def.hp, ap: 0, maxAp: 2, moveLeft: 0,
      move: def.move, range: def.range, minRange: def.minRange, damage: def.damage, baseDamage: def.damage,
      armor: def.armor, crit: def.crit, speed: def.speed, accuracy: 0, evasion: 0,
      color: def.color, silhouette: def.silhouette,
      abilities: (def.abilities ?? []).map(ability => ({ ...ability })),
      status: { burn: 0, stun: 0, mark: 0, shield: 0, inspired: 0 },
      cooldowns: {}, alive: true, escaped: false, counterReady: true, stunnedThisTurn: false,
      level: 1, xp: 0, perks: [], scars: 0,
    };
  }

  function makeHeroUnit(def, x, y, level = 1, perks = []) {
    if (typeof def === "string") def = HERO_BY_ID[def];
    if (!def) throw new Error("Unknown hero.");
    const unit = makeUnit(def, "player", x, y);
    unit.level = level;
    unit.maxHp += (level - 1) * 2;
    unit.damage += Math.floor((level - 1) / 2);
    unit.perks = [...new Set(perks.map(perk => typeof perk === "string" ? perk : perk.id))];
    for (const id of unit.perks) {
      const perk = PERK_BY_ID[id];
      if (!perk) continue;
      for (const [stat, bonus] of Object.entries(perk.mods)) unit[stat] += bonus;
    }
    unit.hp = unit.maxHp;
    return unit;
  }

  function makeEnemyUnit(def, x, y, id) {
    if (typeof def === "string") def = ENEMY_TYPES[def];
    if (!def) throw new Error("Unknown enemy.");
    const unit = makeUnit(def, "enemy", x, y);
    unit.id = id ?? def.id;
    return unit;
  }

  const namespace = Object.assign(ashfall.Heroes ??= {}, {
    HEROES, HERO_BY_ID, ENEMY_TYPES, PERKS, PERK_BY_ID, makeHeroUnit, makeEnemyUnit,
  });
  if (typeof module !== "undefined") module.exports = namespace;
})();
