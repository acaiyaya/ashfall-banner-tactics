(function () {
  "use strict";

  const ashfall = globalThis.Ashfall ??= {};

  const TERRAIN = {
    plain:   { char: ".", name: "Plain",   passable: true,  cost: 1, cover: 0,  elevation: 0 },
    forest:  { char: "f", name: "Forest",  passable: true,  cost: 2, cover: 20, elevation: 0, blocksSight: true },
    hill:    { char: "h", name: "Hill",    passable: true,  cost: 1, cover: 0,  elevation: 1 },
    river:   { char: "~", name: "River",   passable: false, cost: Infinity, cover: 0, elevation: 0 },
    bridge:  { char: "=", name: "Bridge",  passable: true,  cost: 1, cover: 0,  elevation: 0 },
    wall:    { char: "#", name: "Wall",    passable: false, cost: Infinity, cover: 0, elevation: 0, blocksSight: true },
    burning: { char: "*", name: "Fire",    passable: true,  cost: 1, cover: 0,  elevation: 0 },
    ash:     { char: "a", name: "Ash",     passable: true,  cost: 1, cover: 0,  elevation: 0 },
    road:    { char: "r", name: "Road",    passable: true,  cost: 1, cover: 0,  elevation: 0 },
    gate:    { char: "g", name: "Gate",    passable: true,  cost: 1, cover: 0,  elevation: 0 },
    shrine:  { char: "s", name: "Shrine",  passable: true,  cost: 1, cover: 0,  elevation: 0, heal: 2 },
  };

  const terrainByChar = Object.fromEntries(
    Object.entries(TERRAIN).map(([id, terrain]) => [terrain.char, id]),
  );

  function parseMap(rows) {
    if (!Array.isArray(rows) || !rows.length || typeof rows[0] !== "string" || !rows[0].length) {
      throw new Error("A map needs at least one nonempty row.");
    }
    const width = rows[0].length;
    const tiles = rows.map((row, y) => {
      if (typeof row !== "string" || row.length !== width) throw new Error("Uneven map row " + y);
      return Array.from(row, (char, x) => {
        const id = terrainByChar[char];
        if (!id) throw new Error("Unknown terrain at " + x + "," + y + ": " + char);
        return id;
      });
    });
    return { width, height: rows.length, tiles };
  }

  function terrainAt(map, x, y) {
    return TERRAIN[map.tiles[y]?.[x]] ?? null;
  }

  function isPassable(map, x, y) {
    return terrainAt(map, x, y)?.passable ?? false;
  }

  function moveCost(map, x, y) {
    return terrainAt(map, x, y)?.cost ?? Infinity;
  }

  function coverBonus(map, x, y) {
    return terrainAt(map, x, y)?.cover ?? 0;
  }

  function elevationOf(map, x, y) {
    return terrainAt(map, x, y)?.elevation ?? 0;
  }

  function blocksLineOfSight(map, x, y) {
    const terrain = terrainAt(map, x, y);
    return terrain ? Boolean(terrain.blocksSight) : true;
  }

  function points(...coordinates) {
    return coordinates.map(([x, y]) => ({ x, y }));
  }

  function enemies(...placements) {
    return placements.map(([type, x, y, id]) => ({ type, x, y, ...(id ? { id } : {}) }));
  }

  function campaignMap(id, name, rows, objective, turnLimit, intro, heroSpawns, enemyPlacements, extra = {}) {
    return {
      id, name, rows, ...parseMap(rows), objective, turnLimit, intro, heroSpawns, enemyPlacements, ...extra,
    };
  }

  const CAMPAIGN_MAPS = [
    campaignMap("emberwake-verge", "Emberwake Verge", [
      "..f...h...f.",
      "....f..f....",
      ".rrr..#..h..",
      "...rr.#.....",
      ".....rrrrrrr",
      ".f..a..*...f",
      "...a..af....",
      "..s..h...f..",
      "....f.......",
    ], { type: "rout" }, 24, "The first ash fell at dawn. By noon, the road crews had stopped ringing their bells.",
    points([1, 3], [1, 4], [1, 5], [2, 4], [2, 5], [2, 6]),
    enemies(["ember-imp", 8, 3], ["ash-spearman", 9, 4], ["cinder-archer", 9, 2], ["fire-hound", 10, 5])),
    campaignMap("cinderford", "Cinderford", [
      ".ff..~..f...",
      ".....~...h..",
      ".r.r.=.rrrr.",
      ".....~...f..",
      "..s..~......",
      "....h~a..f..",
      ".rrrr=rrr...",
      ".....~....h.",
      "..f..~.f....",
    ], { type: "hold", turns: 5 }, 5, "Villagers are still crossing downstream. Keep the ford until the last cart is clear.",
    points([3, 2], [4, 2], [3, 3], [4, 3], [3, 5], [4, 6]),
    enemies(["slag-brute", 7, 2], ["ash-spearman", 8, 3], ["cinder-archer", 9, 1], ["fire-hound", 8, 6], ["ember-imp", 9, 6]),
    { reinforcements: [{ turn: 3, placements: enemies(["ash-spearman", 11, 2], ["fire-hound", 11, 6]) }] }),
    campaignMap("sable-gate", "Sable Gate", [
      "..f...#...h.",
      ".f..f.#.....",
      "......#..f..",
      ".rrrrr.rrrr.",
      "....a.#.a..g",
      ".s..*.#..a..",
      "......#.....",
      "..h...#...f.",
      "....f...h...",
    ], { type: "reach-gate" }, 11, "The iron gate is still open. Get someone through before the garrison drops the bar.",
    points([1, 1], [1, 2], [1, 3], [2, 3], [1, 4], [2, 4]),
    enemies(["ash-spearman", 7, 3], ["ash-spearman", 9, 4], ["cinder-archer", 9, 2], ["ember-imp", 8, 7], ["fire-hound", 10, 5])),
    campaignMap("standard-of-embers", "Standard of Embers", [
      "....h....f..",
      "..f...f.....",
      ".....#......",
      ".r.s.#..h...",
      ".rrrrrrrrrrr",
      "...f.#......",
      "..h..#..*.a.",
      "....f....a..",
      ".f.....h....",
    ], { type: "protect-banner", unitId: "ashfall-standard", turns: 6 }, 6,
    "The standard marks the only shelter for miles. Keep it standing until the bells answer.",
    points([2, 2], [3, 3], [4, 3], [3, 4], [4, 4], [3, 6]),
    enemies(["fire-hound", 7, 1], ["smoke-wraith", 8, 2], ["ash-spearman", 8, 4], ["ember-imp", 9, 5], ["slag-brute", 8, 7], ["cinder-archer", 10, 4]),
    {
      banner: { id: "ashfall-standard", name: "Ashfall Standard", x: 2, y: 4, hp: 15 },
      reinforcements: [{ turn: 3, placements: enemies(["ash-spearman", 11, 4], ["ember-imp", 7, 0]) }],
    }),
    campaignMap("slag-commandery", "Slag Commandery", [
      ".f....##..h.",
      "......#.....",
      "...h......f.",
      ".rrrrrrrrrr.",
      ".....#...#..",
      ".s...#...#..",
      "...f....a...",
      "..f...**....",
      ".......a.f..",
    ], { type: "kill-captain", unitId: "slag-commander" }, 14,
    "Captain Varrak lights a furnace for every village he takes. Tonight his own furnace gives him away.",
    points([1, 2], [2, 2], [1, 3], [2, 3], [1, 4], [2, 4]),
    enemies(["ember-captain", 10, 3, "slag-commander"], ["ash-spearman", 9, 3], ["slag-brute", 8, 4], ["cinder-archer", 10, 2], ["fire-hound", 7, 6], ["smoke-wraith", 8, 1])),
    campaignMap("last-light-causeway", "Last-Light Causeway", [
      "..f..~....f.",
      ".....~...h..",
      ".rrrr=rrrrrg",
      ".....~.....a",
      ".s..f~..f...",
      ".....~......",
      ".rrrr=rrrrrg",
      "....h~....f.",
      "..f..~.h....",
    ], { type: "escape" }, 15,
    "The causeway is giving way. Send every surviving fighter through either signal gate.",
    points([1, 2], [2, 2], [1, 3], [2, 5], [2, 6], [3, 6]),
    enemies(["ash-spearman", 7, 2], ["slag-brute", 8, 6], ["fire-hound", 9, 7], ["ember-imp", 8, 4], ["cinder-archer", 8, 1], ["smoke-wraith", 9, 5])),
    campaignMap("whispering-ash", "Whispering Ash", [
      ".ff..h..f...",
      "....f....f..",
      "..f..a...a..",
      ".rrr...rrrr.",
      "....a*..a...",
      "..s..a*.....",
      "...h...fff..",
      "..f..f....f.",
      "......h.....",
    ], { type: "rout" }, 25,
    "Scouts heard their own voices calling from the orchard. Follow the road until the smoke lifts.",
    points([1, 2], [2, 3], [1, 3], [2, 4], [1, 5], [2, 6]),
    enemies(["smoke-wraith", 7, 1], ["smoke-wraith", 9, 3], ["fire-hound", 8, 4], ["ember-imp", 9, 5], ["cinder-archer", 10, 2], ["ember-captain", 10, 7])),
    campaignMap("black-coal-shrine", "Black-Coal Shrine", [
      "...f..h..f..",
      ".f...#......",
      ".....#..f...",
      "..s..#......",
      ".rrrrrrrrrrr",
      "...s.#.a....",
      ".h...#..*...",
      ".....a...a..",
      "..f......h..",
    ], { type: "hold", turns: 7 }, 7,
    "The keepers ask for seven bells to bury their dead. Give them seven bells.",
    points([2, 3], [3, 3], [3, 4], [4, 4], [2, 5], [3, 5]),
    enemies(["fire-hound", 8, 0], ["ash-spearman", 7, 4], ["slag-brute", 9, 4], ["cinder-archer", 9, 3], ["ember-captain", 10, 4], ["ember-imp", 9, 6], ["smoke-wraith", 7, 7]),
    { reinforcements: [{ turn: 4, placements: enemies(["fire-hound", 11, 4], ["cinder-archer", 8, 8], ["ember-imp", 11, 7]) }] }),
    campaignMap("redglass-stair", "Redglass Stair", [
      "..h..#..h..g",
      ".f...#..rrrr",
      ".....#..r...",
      ".rrrr...r...",
      "....r###r...",
      ".s..rrrrr...",
      ".....#..h...",
      "..h..#...f..",
      ".....#......",
    ], { type: "reach-gate" }, 14,
    "Below the cliffs the river is red with glass. The old stair is the only road left.",
    points([1, 2], [2, 2], [1, 3], [2, 3], [1, 4], [2, 4]),
    enemies(["cinder-archer", 8, 0], ["ash-spearman", 8, 2], ["slag-brute", 6, 3], ["fire-hound", 8, 5], ["ember-imp", 7, 5], ["cinder-archer", 10, 2])),
    campaignMap("widows-pyre", "Widow's Pyre", [
      ".f..h.......",
      "....##...h..",
      ".....r.f....",
      "..s..r..a...",
      ".rrrrrrrrrrr",
      ".....r...*..",
      "..f..r....a.",
      "...h.....f..",
      "......f.....",
    ], { type: "protect-banner", unitId: "widows-standard", turns: 7 }, 7,
    "The widow raised this standard for the missing. Hold it high enough for the survivors to see.",
    points([2, 2], [3, 3], [4, 3], [3, 4], [4, 4], [3, 6]),
    enemies(["fire-hound", 8, 1], ["ember-imp", 8, 3], ["ash-spearman", 7, 4], ["slag-brute", 9, 4], ["ember-captain", 10, 4], ["smoke-wraith", 8, 6], ["cinder-archer", 9, 7]),
    {
      banner: { id: "widows-standard", name: "Widow’s Standard", x: 2, y: 4, hp: 18 },
      reinforcements: [{ turn: 4, placements: enemies(["slag-brute", 11, 4], ["fire-hound", 6, 0], ["smoke-wraith", 5, 8]) }],
    }),
    campaignMap("kiln-of-crowns", "Kiln of Crowns", [
      "..f..#...h..",
      ".....#......",
      "...h...#....",
      ".rrrrr.#....",
      ".....rrrrrrr",
      ".s...#.#..a.",
      ".....#......",
      "..f..#..**a.",
      ".......f....",
    ], { type: "kill-captain", unitId: "kiln-regent" }, 17,
    "The regent has put on a crown of living coals. The soldiers still obey the voice inside it.",
    points([1, 2], [2, 2], [1, 3], [2, 3], [1, 4], [2, 4]),
    enemies(["ember-captain", 10, 4, "kiln-regent"], ["ash-spearman", 8, 4], ["slag-brute", 9, 4], ["cinder-archer", 10, 2], ["ember-captain", 9, 1], ["fire-hound", 10, 7], ["smoke-wraith", 8, 6])),
    campaignMap("dawn-beyond-ash", "Dawn Beyond Ash", [
      ".f..~.....hg",
      "....~..f....",
      ".rrr=rrrrrr.",
      "....~..#....",
      ".s..~..#.*..",
      "....~..#..a.",
      ".rrr=rrrrrrg",
      "..h.~..f....",
      ".f..~...h...",
    ], { type: "escape" }, 17,
    "The wind has turned. Get everyone still standing across the bridges before the ash closes in.",
    points([1, 2], [2, 2], [1, 3], [1, 5], [2, 6], [3, 6]),
    enemies(["ash-spearman", 6, 2], ["slag-brute", 7, 6], ["cinder-archer", 9, 2], ["ember-captain", 9, 6], ["fire-hound", 7, 1], ["smoke-wraith", 9, 5], ["ember-imp", 8, 7])),
  ];

  function normalizeSeed(seed) {
    if (typeof seed === "number" && Number.isFinite(seed)) return seed >>> 0;
    let hash = 2166136261;
    for (const char of String(seed ?? 0)) hash = Math.imul(hash ^ char.codePointAt(0), 16777619);
    return hash >>> 0;
  }

  function reachableTiles(map, start) {
    const key = (x, y) => x + "," + y;
    if (!start || !isPassable(map, start.x, start.y)) return new Set();
    const visited = new Set([key(start.x, start.y)]);
    const queue = [start];
    for (let index = 0; index < queue.length; index++) {
      const { x, y } = queue[index];
      for (const [nextX, nextY] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
        const nextKey = key(nextX, nextY);
        if (!visited.has(nextKey) && isPassable(map, nextX, nextY)) {
          visited.add(nextKey);
          queue.push({ x: nextX, y: nextY });
        }
      }
    }
    return visited;
  }

  function generateSkirmishMap(seed = 0) {
    const requestedSeed = normalizeSeed(seed);
    let layoutSeed = requestedSeed;
    const heroSpawns = points([1, 3], [1, 4], [1, 5], [2, 3], [2, 4], [2, 5]);
    const enemyPlacements = enemies(
      ["ash-spearman", 10, 3], ["slag-brute", 10, 4], ["fire-hound", 10, 5],
      ["cinder-archer", 11, 3], ["ember-captain", 11, 4], ["ember-imp", 11, 5], ["smoke-wraith", 11, 6],
    );
    const reserve = [...heroSpawns, ...enemyPlacements, { x: 2, y: 6 }, { x: 10, y: 2 }];

    for (let attempt = 0; ; attempt++, layoutSeed = (layoutSeed + 1) >>> 0) {
      let randomState = Math.imul(layoutSeed ^ (layoutSeed >>> 16), 0x45d9f3b) ^
        Math.imul(requestedSeed, 0x9e3779b1);
      const random = () => {
        randomState = (Math.imul(randomState, 1664525) + 1013904223) >>> 0;
        return randomState / 4294967296;
      };
      const width = 13;
      const height = 10;
      const riverX = 5 + Math.floor(random() * 3);
      const bridgeY = 1 + Math.floor(random() * 2);
      const rows = Array.from({ length: height }, (_, y) =>
        Array.from({ length: width }, (_, x) => {
          if (x === riverX) return y === bridgeY || y === 4 || y === 7 ? "=" : "~";
          if (y === 4) return "r";
          const roll = random();
          if (roll < 0.12 && attempt < 8) return "#";
          if (roll < 0.30) return "f";
          if (roll < 0.41) return "h";
          if (roll < 0.48) return "a";
          if (roll < 0.51) return "*";
          return ".";
        }),
      );
      for (const { x, y } of reserve) if (rows[y][x] !== "r") rows[y][x] = ".";
      rows[6][2] = "s";
      rows[2][10] = "s";
      const map = campaignMap(
        "skirmish-" + requestedSeed, "Ashen Marches", rows.map(row => row.join("")),
        { type: "rout" }, 30, "Two companies meet where the river cuts through the ash.", heroSpawns, enemyPlacements,
        { layoutSeed },
      );
      const reachable = reachableTiles(map, heroSpawns[0]);
      const passableCount = map.tiles.flat().filter(tile => TERRAIN[tile].passable).length;
      if (reachable.size === passableCount &&
          reserve.every(({ x, y }) => reachable.has(x + "," + y))) return map;
    }
  }

  const namespace = Object.assign(ashfall.Terrain ??= {}, {
    TERRAIN, CAMPAIGN_MAPS, parseMap, terrainAt, isPassable, moveCost, coverBonus,
    elevationOf, blocksLineOfSight, reachableTiles, normalizeSeed, generateSkirmishMap,
  });
  if (typeof module !== "undefined") module.exports = namespace;
})();
