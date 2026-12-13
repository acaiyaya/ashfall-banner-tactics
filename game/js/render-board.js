(function () {
  "use strict";

  const ashfall = globalThis.Ashfall;
  const { Combat, Terrain, Campaign, Heroes } = ashfall;
  const { HEROES, HERO_BY_ID, PERK_BY_ID } = Heroes;
  const colors = {
    ink: "#191514", soot: "#211c1a", bronze: "#a78156", darkBronze: "#594334", gold: "#f2c77d",
    light: "#fff1d9", dust: "#d9c5ae", dim: "#b39e8c", red: "#de7c5a", teal: "#86d8c8",
    violet: "#d9b4ff", iron: "#362b26",
  };
  const { light, gold, dust, dim, teal, red, violet } = colors;
  const sans = "system-ui, sans-serif";
  const serif = "Georgia, 'Times New Roman', serif";
  const W = 1280, H = 800;
  const tau = Math.PI * 2;
  const active = unit => unit.alive && !unit.escaped;
  const tileKey = tile => tile.x + "," + tile.y;
  const sameTile = (a, b) => a && b && a.x === b.x && a.y === b.y;
  const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
  const swirl = (seed, index) => {
    let n = Math.imul(seed + 47, 0x85ebca6b) ^ Math.imul(index + 31, 0xc2b2ae35);
    n = Math.imul(n ^ (n >>> 16), 0x7feb352d);
    return ((n ^ (n >>> 15)) >>> 0) / 4294967296;
  };
  let g, view, time, extra, terrainCache;

  function box(x, y, w, h, fill, stroke, width = 1) {
    if (fill) {
      g.fillStyle = fill;
      g.fillRect(x, y, w, h);
    }
    if (stroke) {
      g.strokeStyle = stroke;
      g.lineWidth = width;
      g.strokeRect(x + width / 2, y + width / 2, w - width, h - width);
    }
  }

  function path(points, fill, stroke, width = 1) {
    g.beginPath();
    points.forEach(([x, y], index) => index ? g.lineTo(x, y) : g.moveTo(x, y));
    if (fill) {
      g.closePath();
      g.fillStyle = fill;
      g.fill();
    }
    if (stroke) {
      g.strokeStyle = stroke;
      g.lineWidth = width;
      g.stroke();
    }
  }

  function oval(x, y, rx, ry, fill, stroke, width = 1) {
    g.beginPath();
    g.ellipse(x, y, rx, ry, 0, 0, tau);
    if (fill) {
      g.fillStyle = fill;
      g.fill();
    }
    if (stroke) {
      g.strokeStyle = stroke;
      g.lineWidth = width;
      g.stroke();
    }
  }

  function diamond(x, y, size, fill, stroke) {
    path([[x, y - size], [x + size, y], [x, y + size], [x - size, y], [x, y - size]], fill, stroke);
  }

  function gradient(x0, y0, x1, y1, stops) {
    const result = g.createLinearGradient(x0, y0, x1, y1);
    stops.forEach(([offset, color]) => result.addColorStop(offset, color));
    return result;
  }

  function radial(x, y, radius, stops, core = 0) {
    const result = g.createRadialGradient(x, y, core, x, y, radius);
    stops.forEach(([offset, color]) => result.addColorStop(offset, color));
    return result;
  }

  function font(size, weight = 600, family = sans) {
    g.font = weight + " " + size + "px " + family;
  }

  function label(text, x, y, size, color = light, options = {}) {
    const { align = "left", family = sans, weight = 600, width, outline } = options;
    font(size, weight, family);
    g.textAlign = align;
    g.textBaseline = "middle";
    if (width && g.measureText(text).width > width) {
      while (text.length && g.measureText(text + "…").width > width) text = text.slice(0, -1);
      text += "…";
    }
    if (outline) {
      g.lineJoin = "round";
      g.strokeStyle = outline;
      g.lineWidth = size >= 30 ? 5 : 3.5;
      g.strokeText(text, x, y);
    }
    g.fillStyle = color;
    g.fillText(text, x, y);
  }

  function tracked(text, x, y, size, spacing, color, align = "left") {
    font(size, 750);
    const letters = [...text];
    const width = letters.reduce((total, letter) => total + g.measureText(letter).width + spacing, -spacing);
    if (align === "center") x -= width / 2;
    for (const letter of letters) {
      label(letter, x, y, size, color, { weight: 750 });
      x += g.measureText(letter).width + spacing;
    }
  }

  function wrapped(text, x, y, w, maxLines, size, color = dust, leading = 21, family = sans, weight = 520) {
    font(size, weight, family);
    const words = text.split(/ +/);
    const lines = [""];
    for (const word of words) {
      const index = lines.length - 1;
      const trial = lines[index] ? lines[index] + " " + word : word;
      if (g.measureText(trial).width <= w || !lines[index]) lines[index] = trial;
      else lines.push(word);
    }
    lines.slice(0, maxLines).forEach((line, index) => {
      if (index === maxLines - 1 && lines.length > maxLines) line += "…";
      label(line, x, y + index * leading, size, color, { family, weight, width: w });
    });
  }

  function rivet(x, y, bright = false) {
    oval(x, y + .8, 2.6, 2.6, "#140f0d");
    oval(x, y, 1.9, 1.9, bright ? "#c59b68" : "#86624a");
    box(x - .7, y - .8, 1.2, .9, "#e2b989");
  }

  function iron(x, y, w, h, accent = "#785940", rivets = true) {
    box(x + 2, y + 4, w, h, "#08070699");
    box(x, y, w, h, gradient(x, y, x, y + h, [[0, "#342923"], [.25, "#27201c"], [1, "#1c1817"]]), accent, 1.3);
    box(x + 4, y + 4, w - 8, h - 8, null, "#c296691f");
    if (rivets) {
      for (const px of [x + 7, x + w - 7]) for (const py of [y + 7, y + h - 7]) rivet(px, py);
    }
  }

  function parchment(x, y, w, h) {
    box(x + 3, y + 5, w, h, "#0e0a09a0");
    box(x, y, w, h, gradient(x, y, x + w, y + h,
      [[0, "#816344"], [.08, "#baa179"], [.35, "#dcc499"], [.77, "#d2b487"], [1, "#846646"]]), "#ceab76");
    g.save();
    g.beginPath(); g.rect(x, y, w, h); g.clip();
    for (let index = 0; index < w * h / 510; index++) {
      const a = swirl(49, index * 4), b = swirl(49, index * 4 + 1);
      box(x + a * w, y + b * h, 1 + swirl(49, index * 4 + 2) * 4, .7, "#47332426");
    }
    g.restore();
    box(x + 6, y + 6, w - 12, h - 12, null, "#6c4c3485");
  }

  function rule(x, y, w, color = "#b0885a69") {
    box(x, y, w, 1, color);
  }

  function knot(x, y, w, color = "#b68a53") {
    rule(x - w / 2, y, w, color);
    diamond(x, y, 5, "#271815", color);
    diamond(x - w / 2, y, 2.5, color);
    diamond(x + w / 2, y, 2.5, color);
  }

  function icon(kind, x, y, size, color = gold) {
    g.save();
    g.translate(x, y);
    g.scale(size / 24, size / 24);
    g.lineCap = "round";
    g.lineJoin = "round";
    switch (kind) {
      case "attack":
      case "damage":
        path([[-8, 8], [-5, 3], [4, -8], [9, -9], [8, -4], [-3, 5], [-8, 8]], color);
        path([[-8, 0], [0, 8]], null, color, 2);
        path([[-8, 8], [-10, 10]], null, color, 2);
        break;
      case "mark":
        path([[-11, 0], [-5, -5], [0, -6], [5, -5], [11, 0], [5, 5], [0, 6], [-5, 5], [-11, 0]], null, color, 2);
        oval(0, 0, 3, 3, color);
        break;
      case "shield":
      case "wall":
        path([[-8, -8], [0, -10], [8, -8], [7, 2], [4, 7], [0, 11], [-5, 6], [-7, 2], [-8, -8]], null, color, 2);
        path([[0, -5], [0, 5], [4, 2]], null, color, 2);
        break;
      case "heal":
      case "heal-aoe":
        path([[-3, -9], [3, -9], [3, -3], [9, -3], [9, 3], [3, 3], [3, 9], [-3, 9], [-3, 3],
          [-9, 3], [-9, -3], [-3, -3]], color);
        break;
      case "burn":
      case "ignite":
      case "aoe":
        path([[0, -11], [6, -4], [5, 1], [9, -2], [10, 4], [7, 9], [0, 11], [-7, 8], [-9, 3],
          [-6, -4], [-4, 1], [0, -4]], color);
        path([[1, 1], [5, 6], [1, 10], [-3, 7]], "#39221a");
        break;
      case "move":
      case "push":
      case "dash":
        path([[-9, -4], [-3, -4], [0, 0], [-3, 4], [-9, 4]], color);
        path([[0, -7], [5, -7], [12, 0], [5, 7], [0, 7], [6, 0]], color);
        break;
      case "stun":
      case "ability":
      case "buff":
      case "inspired":
        path([[0, -11], [3, -3], [11, 0], [3, 3], [0, 11], [-3, 3], [-11, 0], [-3, -3]], color);
        diamond(7, -7, 2.5, color);
        break;
      case "banner":
        path([[-7, 10], [-7, -10], [9, -10], [5, -5], [9, 0], [-7, 0]], null, color, 2);
        break;
      case "lock":
        box(-7, -1, 14, 10, color);
        g.beginPath(); g.arc(0, -2, 4.5, Math.PI, tau); g.lineWidth = 2; g.strokeStyle = color; g.stroke();
        break;
      case "check":
        path([[-8, 0], [-2, 6], [9, -7]], null, color, 3);
        break;
      case "hold":
        path([[-6, -7], [-6, 7]], null, color, 3);
        path([[6, -7], [6, 7]], null, color, 3);
        break;
    }
    g.restore();
  }

  function hit(action, value, title, x, y, w, h, enabled = true) {
    const key = action + ":" + (value ?? "");
    const hovered = view.pointer && view.pointer.x >= x && view.pointer.x < x + w &&
      view.pointer.y >= y && view.pointer.y < y + h;
    view.buttons.push({ action, value, label: title, x, y, w, h, enabled, key });
    return enabled && (hovered || key === view.focus);
  }

  function button(title, x, y, w, h, action, options = {}) {
    const { value, enabled = true, primary = false, size = 18, symbol } = options;
    const hovered = hit(action, value, title, x, y, w, h, enabled);
    const border = hovered ? "#ffe1a0" : enabled ? primary ? "#cd9561" : "#9b7453" : "#62544a";
    const top = hovered ? (primary ? "#ac563d" : "#5d4b3a") :
      enabled ? (primary ? "#803e31" : "#403128") : "#332b28";
    box(x, y + 3, w, h, "#100c0b9c");
    box(x, y, w, h, gradient(x, y, x, y + h, [[0, top], [1, primary && enabled ? "#4d211e" : "#211b19"]]), border);
    box(x + 3, y + 3, w - 6, h - 6, null, "#ffe3b529");
    if (w >= 110 && h >= 36) {
      diamond(x + 9, y + h / 2, 2.6, border);
      diamond(x + w - 9, y + h / 2, 2.6, border);
    }
    if (symbol) icon(symbol, x + 22, y + h / 2, 17, enabled ? gold : dim);
    label(title, x + w / 2 + (symbol ? 8 : 0), y + h / 2, size, enabled ? light : dim,
      { align: "center", weight: 730, width: w - (symbol ? 46 : w < 90 ? 10 : 16) });
  }

  function corners(x, y, w, h, color = gold, length = 8, width = 2) {
    for (const dx of [1, -1]) {
      for (const dy of [1, -1]) {
        const px = dx > 0 ? x : x + w, py = dy > 0 ? y : y + h;
        path([[px + length * dx, py], [px, py], [px, py + length * dy]], null, color, width);
      }
    }
  }

  function pine(x, y, size, dark, lit = null) {
    path([[x - .04 * size, y], [x, y - .93 * size], [x + .045 * size, y]], dark);
    for (let layer = 0; layer < 3; layer++) {
      const width = size * (.13 + layer * .055), top = y - size * (1 - layer * .23);
      path([[x, top], [x + width, top + .41 * size], [x + width * .52, top + .38 * size],
        [x, top + .44 * size], [x - width, top + .41 * size]], dark);
      if (lit) path([[x, top + 2], [x - width * .82, top + .37 * size], [x, top + .32 * size]], lit);
    }
  }

  function landscape(mode) {
    const title = mode === "title";
    box(0, 0, W, H, gradient(0, 0, 0, H, [[0, "#1d191b"], [.43, "#58362f"], [.7, "#312424"], [1, "#1f1a1a"]]));
    const sunX = title ? 938 : 815, sunY = title ? 262 : 180;
    box(0, 0, W, H, radial(sunX, sunY, 430, [[0, "#de7c4eaa"], [.46, "#9c533d55"], [1, "#43252300"]]));
    oval(sunX, sunY, title ? 128 : 86, title ? 128 : 86, title ? "#c77754" : "#ae684d");
    oval(sunX, sunY, title ? 136 : 94, title ? 136 : 94, null, "#dc996656");
    for (let i = 0; i < 85; i++) {
      const y = 30 + swirl(531, i * 3) * 504, x = swirl(531, i * 3 + 1) * W - 180;
      box(x, y, 174 + swirl(531, i * 3 + 2) * 430, 1 + (i % 3), i % 3 ? "#f7ab7010" : "#24181b23");
    }
    for (let layer = 0; layer < 5; layer++) {
      const mountain = [[0, H]];
      const base = 348 + 59 * layer;
      for (let x = -20; x <= W + 40; x += 16) {
        const roll = Math.sin(x / (108 - layer * 7) + layer * 2) * 60 +
          Math.sin(x / 46 + layer * 3) * 27 + Math.cos(x / 15) * 7 + swirl(layer, x + 20) * 18;
        mountain.push([x, base + roll]);
      }
      mountain.push([W + 40, H]);
      path(mountain, ["#69433d", "#513337", "#3b2c31", "#2d2427", "#221d20"][layer],
        ["#e1a97b22", "#d090652b", "#8b555245", "#61433f", "#644943"][layer], 1);
    }
    for (let index = 0; index < 99; index++) {
      const x = swirl(718, index * 3) * 1360 - 40;
      const y = 465 + Math.sin(x / 107) * 38 + swirl(718, index * 3 + 1) * 310;
      const size = 9 + swirl(718, index * 3 + 2) * (y - 420) * .25;
      pine(x, y, size, y > 660 ? "#171719" : "#252022", "#6d52434a");
    }
    if (title) {
      // The ruined span and its standard form the silhouette seen beyond the title.
      const ruins = [[799, 670], [799, 520], [818, 508], [818, 488], [834, 488], [834, 509],
        [860, 509], [860, 486], [877, 486], [877, 509], [892, 519], [892, 680]];
      path(ruins, "#242023", "#c882574b", 2);
      for (let i = 0; i < 6; i++) {
        box(805 + (i % 2) * 17, 534 + i * 17, 70 - i % 2 * 12, 1, "#a87c654b");
      }
      path([[715, 710], [715, 655], [766, 631], [816, 609], [862, 594], [908, 575], [971, 555],
        [1041, 546], [1100, 549], [1170, 558], [1280, 586], [1280, 800], [715, 800]], "#20191c", "#866053", 2);
      for (let index = 0; index < 3; index++) {
        const x = 958 + index * 108;
        oval(x, 688, 33, 65, "#483131", "#9564547d", 4);
        box(x - 33, 688, 66, 112, "#483131");
      }
    }
  }

  function atmosphere(intensity = .85) {
    const seed = view.shot ? 770 : 337;
    for (let i = 0; i < 95; i++) {
      const f = swirl(seed, i * 5 + 3), size = .65 + f * 2.2;
      const x = (swirl(seed, i * 5) * 1330 + time * (.009 + f * .022)) % 1330 - 25;
      const y = ((swirl(seed, i * 5 + 1) * 840 - time * (.008 + f * .024)) % 840 + 840) % 840;
      const opacity = (.24 + .29 * Math.sin(time / 610 + i) ** 2) * intensity;
      g.globalAlpha = opacity;
      if (i % 8 === 0) path([[x - size * 2, y + size * 2.4], [x, y]], null, "#c97046", size * .75);
      oval(x, y, size, size * .78, i % 5 === 0 ? "#ffca7c" : "#ed854e");
    }
    g.globalAlpha = 1;
  }

  function backdrop(battle = false) {
    box(0, 0, W, H, gradient(0, 0, 850, H, [[0, "#302321"], [.48, "#211c1a"], [1, "#362520"]]));
    box(0, 0, W, H, radial(693, 500, 760, [[0, "#281c1300"], [.65, "#15101020"], [1, "#110e0ddd"]]));
    for (let index = 0; index < 2400; index++) {
      const x = swirl(139, index * 3) * W, y = swirl(139, index * 3 + 1) * H;
      box(x, y, .5 + swirl(139, index * 3 + 2) * 2.2, 1, index % 3 ? "#e6c7a511" : "#00000031");
    }
    atmosphere(battle ? .47 : .9);
    box(7, 7, W - 14, H - 14, null, "#956a463d");
    corners(10, 10, W - 20, H - 20, "#bc895a91", 23);
  }

  function figure(unit, x, y, size, faded = false) {
    const kind = unit.silhouette;
    const enemy = unit.side === "enemy";
    const trim = faded ? "#88837a" : enemy ? "#e58b64" : "#91d6c4";
    const metal = faded ? "#999187" : enemy ? "#d9ac8c" : "#d6d3ba";
    const fabric = faded ? "#615d59" : unit.color ?? "#a78a67";
    const shadow = "#211c22";
    const edge = "#130f12";
    const mask = enemy ? "#ffb475" : "#f7dcb2";
    g.save();
    g.translate(x - size / 2, y - size / 2);
    g.scale(size / 100, size / 100);
    g.lineJoin = "round";
    g.lineCap = "round";
    const cloth = gradient(20, 15, 76, 84, [[0, fabric], [.56, fabric], [1, enemy ? "#583830" : "#35444b"]]);
    const plate = gradient(33, 25, 72, 64, [[0, "#616367"], [.34, metal], [1, "#665c60"]]);
    const weapon = (points, width = 3) => {
      path(points, null, edge, width + 3);
      path(points, null, metal, width);
    };
    const blade = (x1, y1, x2, y2, width = 3) => {
      const length = Math.hypot(x2 - x1, y2 - y1);
      const dx = (x2 - x1) / length, dy = (y2 - y1) / length;
      path([[x1 + dy * width, y1 - dx * width], [x2 + dy * width, y2 - dx * width],
        [x2 + dx * 6, y2 + dy * 6], [x2 - dy * width, y2 + dx * width], [x1 - dy * width, y1 + dx * width]],
      plate, edge, 1.6);
      path([[x1, y1], [x2, y2]], null, "#fff3cf91", 1.2);
      path([[x1 - dy * (width + 3), y1 + dx * (width + 3)], [x1 + dy * (width + 3), y1 - dx * (width + 3)]], null, metal, 2);
    };
    const shape = (points, fill, width = 2) => path([...points, points[0]], fill, edge, width);
    const shield = (sx, sy) => {
      shape([[sx - 12, sy - 9], [sx, sy - 13], [sx + 12, sy - 9], [sx + 10, sy + 6],
        [sx, sy + 18], [sx - 9, sy + 7]], shadow);
      path([[sx - 9, sy - 7], [sx, sy - 10], [sx + 9, sy - 7], [sx + 7, sy + 5],
        [sx, sy + 14], [sx - 7, sy + 5], [sx - 9, sy - 7]], cloth, metal, 1.4);
      diamond(sx, sy + 1, 5, "#292227", metal);
    };
    const banner = (px, py) => {
      weapon([[px, 85], [px, py - 5]], 2.5);
      shape([[px + 1, py], [px + 22, py + 2], [px + 33, py - 1],
        [px + 26, py + 10], [px + 32, py + 22], [px + 15, py + 18], [px + 1, py + 22]],
      enemy ? "#a84d3a" : "#982e35");
      path([[px + 2, py + 4], [px + 16, py + 5], [px + 26, py + 3]], null, "#f0b06991", 1.5);
      diamond(px + 13, py + 11, 4, "#f0b46e");
    };
    oval(49, 89, 32, 6, "#100d13b5");

    if (kind === "planted-standard") {
      oval(47, 87, 24, 6, shadow);
      banner(36, 12);
      weapon([[36, 82], [19, 90], [61, 90], [36, 82]], 2);
      g.restore();
      return;
    }

    if (kind === "hound-and-cinder-tail") {
      shape([[24, 57], [12, 48], [8, 33], [19, 45], [31, 48], [48, 47], [63, 54], [74, 40],
        [80, 42], [86, 32], [88, 47], [97, 54], [92, 63], [81, 64], [69, 74], [67, 86],
        [56, 86], [58, 69], [38, 68], [29, 80], [28, 87], [16, 87], [23, 73]], cloth);
      shape([[68, 67], [79, 66], [86, 80], [86, 86], [76, 86], [78, 80]], shadow);
      path([[14, 46], [26, 54], [44, 55], [58, 61], [70, 59], [79, 49]], null, "#fcb779a6", 2.4);
      path([[74, 58], [90, 58]], null, "#362026", 2);
      oval(86, 51, 2.9, 2, "#ffe0a1");
      g.restore();
      return;
    }

    const brute = kind === "heavy-shoulders-and-maul";
    const wraith = kind === "ragged-mantle";
    const rogue = kind === "twin-blades-and-cape";
    const captain = kind === "crown-and-greatblade";
    const knight = kind === "standard-and-lance";
    const hood = ["recurve-and-hood", "ragged-mantle", "twin-blades-and-cape", "split-coat-and-flame",
      "staff-and-water-flask"].includes(kind);
    const armored = knight || captain || brute || kind === "hammer-and-stone-pack" || kind === "spear-and-helm";
    const shoulder = brute ? 25 : wraith ? 31 : rogue ? 12 : 17;
    const helmY = brute ? 30 : 25;

    if (knight || captain) banner(23, captain ? 7 : 5);
    if (kind === "hammer-and-stone-pack") {
      shape([[20, 32], [35, 23], [64, 29], [69, 58], [23, 67]], "#66564d");
      box(22, 36, 13, 21, metal, edge, 2);
    }
    if (wraith) {
      shape([[33, 42], [16, 51], [7, 72], [24, 67], [17, 88], [34, 75], [37, 91],
        [49, 77], [63, 89], [61, 70], [84, 82], [73, 62], [89, 69], [73, 45], [61, 40]], cloth);
      path([[20, 65], [43, 58], [33, 73], [48, 69]], null, "#ffc29d87", 2);
    } else {
      shape([[34, 43], [63, 42], [71, 63], [79, 82], [62, 77], [61, 86], [47, 78], [30, 84],
        [24, 80], [34, 63], [25, 68]], cloth);
      shape([[37, 63], [49, 65], [49, 80], [44, 87], [31, 87], [31, 81]], shadow);
      shape([[51, 64], [62, 63], [68, 82], [70, 87], [56, 87], [53, 82]], shadow);
      path([[36, 75], [41, 74], [44, 70]], null, trim, 2);
      path([[56, 72], [61, 73], [64, 77]], null, trim, 2);
    }

    shape([[46, 39], [50 - shoulder, 41], [46 - shoulder, 52], [32, 56], [37, 71], [50, 74], [65, 68],
      [67, 55], [56 + shoulder, 51], [53 + shoulder, 43], [57, 39]], armored ? plate : cloth);
    path([[39, 50], [45, 54], [53, 53], [62, 47]], null, armored ? "#4e4847" : "#262127", 2);
    path([[39, 65], [48, 67], [61, 64]], null, "#261e24", 4);
    diamond(50, 66, 3.8, trim, "#23191d");
    path([[34, 45], [40, 43], [45, 47]], null, trim, 1.8);
    path([[56, 46], [62, 43], [67, 46]], null, trim, 1.8);

    if (hood) {
      shape([[36, helmY + 15], [35, helmY + 6], [41, helmY - 5], [50, helmY - 11],
        [61, helmY - 4], [65, helmY + 8], [60, helmY + 17], [47, helmY + 21]], cloth);
      shape([[40, helmY + 8], [48, helmY], [55, helmY], [60, helmY + 7], [55, helmY + 14], [47, helmY + 15]], shadow, 1);
      path([[41, helmY + 5], [46, helmY - 1], [50, helmY - 3], [57, helmY + 1]], null, trim, 2);
      path([[45, helmY + 8], [49, helmY + 9], [55, helmY + 7]], null, mask, wraith ? 2.8 : 1.7);
    } else if (kind === "horns-and-claws") {
      shape([[40, 33], [33, 27], [29, 12], [38, 20], [44, 23], [55, 23], [64, 17], [68, 10], [67, 25],
        [62, 34], [57, 43], [47, 43]], cloth);
      path([[41, 32], [47, 34], [54, 33], [60, 30]], null, "#ffe09b", 3);
      for (const d of [-1, 1]) path([[50 + d * 21, 53], [50 + d * 29, 49], [50 + d * 34, 52],
        [50 + d * 28, 57]], null, trim, 2.8);
    } else {
      shape([[38, helmY + 11], [37, helmY + 2], [41, helmY - 5], [51, helmY - 8], [60, helmY - 4],
        [64, helmY + 5], [61, helmY + 16], [47, helmY + 18]], plate);
      path([[39, helmY + 6], [45, helmY + 7], [51, helmY + 5], [61, helmY + 5]], null, edge, 4);
      path([[46, helmY + 6], [53, helmY + 5], [58, helmY + 5]], null, trim, 1.6);
      if (captain || knight) {
        shape([[40, 23], [37, 12], [46, 17], [51, 8], [55, 15], [65, 12], [61, 24]], captain ? "#b3674c" : "#e4ab6d");
      }
    }

    if (kind === "recurve-and-hood" || kind === "longbow-and-visor") {
      path([[74, 18], [83, 29], [88, 44], [86, 59], [77, 77], [74, 81]], null, edge, 5.5);
      path([[74, 18], [83, 29], [88, 44], [86, 59], [77, 77], [74, 81]], null, metal, 2.7);
      path([[74, 18], [61, 49], [74, 81]], null, trim, 1.6);
      weapon([[50, 49], [92, 44]], 1.7);
      path([[93, 44], [87, 41], [87, 48]], trim);
    } else if (knight || kind === "spear-and-helm") {
      weapon([[61, 82], [89, 20]], 3);
      shape([[85, 28], [85, 18], [95, 8], [94, 23]], plate, 1.35);
      shield(36, 58);
    } else if (brute || kind === "hammer-and-stone-pack") {
      weapon([[66, 72], [79, 34]], 4);
      shape([[66, 21], [91, 21], [92, 36], [66, 37]], plate);
      box(67, 25, 24, 2, trim);
      if (brute) shield(29, 58);
    } else if (rogue || captain) {
      if (captain) blade(68, 60, 91, 30, 5);
      else {
        blade(35, 62, 12, 46, 3.4);
        blade(65, 59, 88, 36, 3.4);
      }
    } else if (kind === "staff-and-water-flask" || kind === "split-coat-and-flame") {
      weapon([[76, 83], [80, 29]], 3.2);
      if (kind === "staff-and-water-flask") {
        oval(81, 23, 7, 7, "#264b52", metal, 2.1);
        oval(81, 23, 3, 3, "#9de4db");
        oval(29, 62, 7, 10, "#5b9a98", edge, 2);
      } else {
        const pulse = 5 + Math.sin(time / 240) * 1.6;
        oval(81, 20, 20, 20, radial(81, 20, 20, [[0, "#ffc478a2"], [.5, "#e45b4c50"], [1, "#e6564000"]]));
        path([[78, 30], [73, 22], [79, 9], [82, 20], [86, 18 - pulse], [90, 25], [86, 30]], "#ff9a5f", "#8f3e3e", 1.3);
        path([[79, 27], [83, 21], [87, 26], [84, 29]], "#fff2ad");
      }
    } else if (wraith) {
      oval(77, 54, 15, 15, radial(77, 54, 15, [[0, "#f7a992a6"], [1, "#fd9c8800"]]));
      diamond(77, 54, 6, "#f8c9b6", "#8e675f");
    }
    g.restore();
  }

  function portrait(unit, x, y, w, h, selected = false) {
    const enemy = unit.side === "enemy";
    const accent = enemy ? red : teal;
    box(x, y, w, h, gradient(x, y, x + w, y + h, [[0, enemy ? "#523029" : "#264644"], [1, "#221d22"]]),
      selected ? gold : enemy ? "#85503b" : "#587f73");
    g.save();
    g.beginPath(); g.rect(x + 1, y + 1, w - 2, h - 2); g.clip();
    oval(x + w * .49, y + h * .47, w * .38, h * .38, "#e7be831b", "#edb78239");
    const scale = Math.min(w * 1.13, h * 1.16);
    figure(unit, x + w / 2, y + h / 2, scale, unit.alive === false);
    g.restore();
    box(x + 2, y + h - 3, w - 4, 1.4, selected ? gold : accent);
  }

  function flag(x, y, w, h, sway = 1) {
    g.save();
    g.translate(x, y);
    g.scale(w / 220, h / 500);
    const r = Math.sin(time / 990) * sway;
    path([[-9, -9], [230, -9]], null, "#241517", 13);
    path([[-8, -11], [229, -11]], null, "#b68e58", 4);
    oval(-12, -9, 9, 9, "#c39962", "#302021", 3);
    oval(231, -9, 9, 9, "#c39962", "#302021", 3);
    const tail = 12 + r * 7;
    const cloth = [[0, 0], [47, 3], [98, -1], [152, 3], [220, 0], [215, 136], [218, 219],
      [210 + tail, 344], [206 + tail, 441], [164 + tail, 417], [136 + tail, 451], [108 + tail, 415],
      [68 + tail, 478], [52 + tail, 419], [24 + tail, 451], [8 + tail, 408], [12, 336], [0, 229], [3, 150]];
    path(cloth, gradient(1, 0, 217, 32, [[0, "#45202c"], [.14, "#7c302f"], [.37, "#a1473e"],
      [.53, "#651f2b"], [.78, "#873535"], [1, "#3b1b24"]]), "#d1955f9c", 2);
    path([[12, 14], [15, 159], [12, 227], [24, 337], [20 + tail, 400], [36 + tail, 425]], null, "#d8aa6b87", 3);
    path([[210, 14], [203, 139], [207, 218], [200 + tail, 345], [196 + tail, 424]], null, "#d8aa6b87", 3);
    for (let index = 0; index < 140; index++) {
      const px = 21 + swirl(116, index * 3) * 178, py = swirl(116, index * 3 + 1) * 413;
      box(px, py, 1.5 + swirl(116, index * 3 + 2) * 4, 1.6, index % 3 ? "#f3af7b2e" : "#29172265");
    }
    const cx = 110, cy = 160;
    oval(cx, cy, 72, 73, "#62252c57", "#e6b074aa", 2);
    oval(cx, cy, 65, 66, null, "#e6b07456", 1);
    for (let i = 0; i < 12; i++) {
      const angle = i * tau / 12;
      diamond(cx + Math.cos(angle) * 73, cy + Math.sin(angle) * 73, i % 3 === 0 ? 4 : 2, "#e2af70");
    }
    path([[cx, cy - 49], [cx + 10, cy - 27], [cx + 5, cy - 12], [cx + 23, cy - 25], [cx + 39, cy + 2],
      [cx + 34, cy + 23], [cx + 14, cy + 34], [cx, cy + 50], [cx - 14, cy + 34], [cx - 34, cy + 22],
      [cx - 40, cy + 2], [cx - 19, cy + 6], [cx - 23, cy - 18], [cx - 6, cy - 9]], "#e4b77b");
    path([[cx, cy + 8], [cx + 10, cy + 19], [cx, cy + 38], [cx - 11, cy + 19]], "#7b3135");
    g.restore();
  }

  function drawTitleScreen() {
    landscape("title");
    box(0, 0, W, H, gradient(0, 0, 900, 0, [[0, "#161316ed"], [.56, "#171419ad"], [1, "#20141600"]]));
    box(0, 0, W, H, gradient(0, 0, 0, H, [[0, "#11101577"], [.66, "#20111300"], [1, "#110e12d0"]]));
    flag(883, 135, 233, 566, 1.1);
    path([[1112, 125], [1112, 725]], null, "#271719", 14);
    path([[1109, 125], [1109, 728]], null, "#a17453", 2.5);
    path([[1103, 125], [1112, 89], [1120, 125]], "#d6a675", "#352326", 2);
    atmosphere(1.35);
    corners(23, 23, W - 46, H - 46, "#c08b5e99", 31, 2);
    box(28, 28, W - 56, H - 56, null, "#b68a5542");
    tracked("A TURN-BASED TACTICS CAMPAIGN", 79, 114, 17, 3.4, gold);
    label("ASHFALL", 68, 215, 119, "#1a1213", { family: serif, weight: 900 });
    label("ASHFALL", 68, 208, 119, "#ffe3b2", { family: serif, weight: 900 });
    label("BANNER", 71, 327, 118, "#211215", { family: serif, weight: 900 });
    label("BANNER", 71, 318, 118, "#f7b477", { family: serif, weight: 900 });
    knot(315, 401, 469, "#bc875a");
    wrapped("Lead six heroes across a kingdom buried in ash. Read the enemy’s next move and keep the company standing.", 80, 442, 489, 3, 21, "#f3ddc2", 29);
    button(view.save.completed.length ? "Continue Campaign" : "Begin Campaign", 80, 536, 324, 56, "campaign", { primary: true, size: 24, symbol: "banner" });
    button("Skirmish · Best Wave " + view.bestWave, 419, 536, 250, 56, "skirmish", { size: 17, symbol: "attack" });
    button("Company Roster", 80, 603, 324, 49, "roster", { size: 21 });
    button("Field Manual", 419, 603, 250, 49, "help", { size: 21 });
    button("Difficulty · " + Campaign.DIFFICULTIES[view.difficulty] + "  [D]", 80, 668, 324, 43, "difficulty", { size: 20 });
    label("12 battles  /  6 heroes", 419, 690, 18, "#d5b59a");
    button(view.muted ? "Sound Off" : "Sound On", 1091, 694, 135, 39, "mute");
  }

  function boardGeometry(map) {
    const size = Math.floor(Math.min(819 / map.width, 600 / map.height));
    return { size, x: Math.round(468 - map.width * size / 2), y: Math.round(445 - map.height * size / 2) };
  }

  function tileAt(map, position) {
    const board = boardGeometry(map);
    const x = Math.floor((position.x - board.x) / board.size), y = Math.floor((position.y - board.y) / board.size);
    if (x >= 0 && x < map.width && y >= 0 && y < map.height) return { x, y };
    return null;
  }

  function tilePosition(board, tile, center = false) {
    const offset = center ? .5 : 0;
    return [board.x + (tile.x + offset) * board.size, board.y + (tile.y + offset) * board.size];
  }

  const grounds = {
    plain: ["#716858", "#575447"], forest: ["#4c594a", "#2e4139"], hill: ["#84755e", "#5c5146"],
    wall: ["#544d49", "#3e3938"],
    burning: ["#744c3d", "#4c362e"], ash: ["#777376", "#565359"], road: ["#927b60", "#6a5b4c"],
    gate: ["#756a59", "#50483f"], shrine: ["#68695c", "#4e5450"],
  };

  function rock(x, y, w, h, lit, dark) {
    path([[x, y + h * .63], [x + w * .16, y + h * .17], [x + w * .61, y], [x + w, y + h * .51],
      [x + w * .84, y + h], [x + w * .32, y + h]], dark);
    path([[x, y + h * .63], [x + w * .16, y + h * .17], [x + w * .61, y],
      [x + w * .79, y + h * .34], [x + w * .33, y + h * .58]], lit);
  }

  function riverWater(seed) {
    box(0, 0, 66, 66, gradient(0, 0, 66, 0, [[0, "#526b65"], [.09, "#558c8d"], [.19, "#347887"],
      [.46, "#275970"], [.68, "#326d81"], [.9, "#48878b"], [1, "#687e6a"]]));
    for (const bank of [0, 66]) {
      const inward = bank === 0 ? 1 : -1;
      const foam = offset => bank + inward * offset;
      path([[foam(3), 0], [foam(5), 11], [foam(4), 23], [foam(8), 34],
        [foam(6), 44], [foam(4), 52], [foam(3), 66]], null, "#b8ede095", 2);
      for (let i = 0; i < 7; i++) {
        const y = i * 10 + swirl(seed + bank, i) * 4;
        path([[foam(4), y], [foam(8), y + 3], [foam(9 + swirl(seed, i) * 4), y + 8]], null, "#d1f7e7a3", 1.5);
      }
    }
    for (let i = 0; i < 5; i++) {
      const x = 17 + swirl(seed, i + 41) * 32, y = i * 13 + 2;
      path([[x, y], [x + 2, y + 5], [x + 1, y + 10]], null, "#8fd2cf50", 1.3);
    }
  }

  function bridgeDeck(seed) {
    box(0, 13, 66, 46, "#151b20aa");
    for (let i = 0; i < 6; i++) {
      const y = 15 + i * 6.5;
      box(0, y, 66, 5.9, i % 2 ? "#99724f" : "#ad8358");
      rule(0, y + .75, 66, "#e9bf826f");
      const x = swirl(seed, 52 + i) * 22;
      path([[x, y + 3], [x + 20, y + 3.6], [x + 36, y + 2.9]], null, "#53382e7d", 1);
    }
    for (const y of [11, 53]) {
      box(0, y, 66, 4.5, "#483023");
      rule(0, y, 66, "#e1b680");
      for (const x of [4, 33, 62]) {
        box(x - 1.8, y - 2.5, 3.6, 8, "#c09766", "#483023");
        box(x - .5, y + 1.2, 1, 1, "#352926");
      }
    }
  }

  function terrainTile(type, seed, x, y, s) {
    g.save();
    g.translate(x, y);
    g.scale(s / 66, s / 66);
    g.beginPath(); g.rect(0, 0, 66, 66); g.clip();
    if (type === "river" || type === "bridge") {
      riverWater(seed);
      if (type === "bridge") bridgeDeck(seed);
      g.restore();
      return;
    }
    const [high, low] = grounds[type];
    box(0, 0, 66, 66, gradient(0, 0, 53, 66, [[0, high], [1, low]]));
    for (let i = 0; i < 87; i++) {
      const nx = swirl(seed, i * 3) * 66, ny = swirl(seed, i * 3 + 1) * 66;
      box(nx, ny, .55 + swirl(seed, i * 3 + 2) * 3, .65, i % 3 === 0 ? "#241e1d45" : "#e3c49726");
    }
    switch (type) {
      case "plain":
      case "burning":
        for (let i = 0; i < 7; i++) {
          const px = 3 + 61 * swirl(seed + 3, i * 3), py = 6 + 56 * swirl(seed + 3, i * 3 + 1);
          const q = swirl(seed + 3, i * 3 + 2) * 4;
          oval(px, py + 2, 5, 1.2, "#2927253b");
          path([[px - 3, py - 4], [px, py + 1], [px + q, py - 7], [px + 2, py + 1],
            [px + 6, py - 2]], null, i % 3 === 0 ? "#c1a37c8a" : "#35382c90", 1.1);
        }
        break;
      case "forest":
        for (let i = 0; i < 8; i++) {
          const px = 7 + (i % 4) * 15 + swirl(seed, i) * 5;
          const py = 23 + Math.floor(i / 4) * 26 + swirl(seed, i + 30) * 11;
          const tall = 19 + swirl(seed, i + 20) * 16;
          oval(px + 4, py, 11, 3.5, "#182c296f");
          pine(px, py, tall, i % 3 ? "#293f36" : "#253b34", i % 2 ? "#657660" : "#516950");
        }
        break;
      case "hill":
        for (let band = 5; band >= 0; band--) {
          const rx = 13 + band * 5.4, ry = 7 + band * 4.1;
          oval(32, 31 + band, rx, ry, band % 2 ? "#706554" : "#817358", "#aa936263", .9);
        }
        rock(22, 18, 20, 14, "#b5a184", "#60554b");
        rock(41, 33, 12, 8, "#a08b72", "#524c45");
        rock(8, 43, 12, 6, "#8d7f65", "#5b5146");
        break;
      case "wall":
        box(1, 8, 64, 51, "#2c2728");
        for (let row = 0; row < 4; row++) {
          for (let column = -1; column < 4; column++) {
            const tx = column * 21 + (row % 2 ? 10 : 0), ty = 6 + 13 * row;
            const lightness = Math.round(71 + swirl(seed, row * 5 + column) * 30);
            const face = "rgb(" + lightness + "," + (lightness - 7) + "," + (lightness - 12) + ")";
            box(tx + 1, ty, 19, 11, face);
            path([[tx + 1, ty + 10], [tx + 1, ty], [tx + 20, ty]], null, "#bbad95a6");
            box(tx + 2, ty + 9, 18, 2, "#27232565");
          }
        }
        break;
      case "ash":
        for (let i = 0; i < 9; i++) {
          const px = swirl(seed, 20 + i) * 68, py = swirl(seed, 40 + i) * 66;
          path([[px - 15, py + 3], [px - 8, py - 1], [px + 2, py - 4], [px + 15, py - 1],
            [px + 7, py], [px + 1, py + 3]], i % 2 ? "#a09a9559" : "#3c3c4454");
        }
        break;
      case "road":
        for (let row = 0; row < 5; row++) {
          for (let column = -1; column < 5; column++) {
            const px = column * 16 + (row % 2 ? -6 : 1) + swirl(seed, row * 6 + column) * 3, py = 14 + row * 8;
            rock(px, py, 13 + swirl(seed, row * 6 + column + 30) * 4, 7, "#ae9677a9", "#685747ac");
          }
        }
        rule(0, 11, 66, "#dac19744");
        rule(0, 55, 66, "#3b312e69");
        break;
      case "gate":
        oval(33, 52, 24, 9, "#28242181");
        g.beginPath(); g.arc(33, 30, 17, Math.PI, 0); g.lineTo(50, 53); g.lineTo(16, 53); g.closePath();
        g.fillStyle = "#302f2d"; g.fill();
        g.lineWidth = 5; g.strokeStyle = "#b29571"; g.stroke();
        for (const px of [24, 31, 38, 45]) box(px, 24 - (px % 7), 2, 26 + (px % 7), "#8b7b65");
        rule(19, 35, 29, "#d3b58c");
        diamond(33, 42, 4, "#ffcf80");
        break;
      case "shrine":
        oval(33, 40, 23, 17, "#354a47", "#91c2aa", 1.3);
        oval(33, 38, 18, 12, "#475a52", "#d3ba85", 1);
        path([[26, 40], [26, 22], [33, 13], [41, 22], [41, 40], [34, 45]], "#839680", "#313c39", 2);
        diamond(33.5, 28, 6, "#bef5c1");
        path([[30, 36], [37, 36], [33, 40]], null, "#b6e8b7", 1);
        break;
    }
    box(0, 0, 66, 66, null, "#241e1df0", 1);
    rule(1, 1, 64, "#fff2c81b");
    g.restore();
  }

  function drawTerrain(map, board) {
    const s = board.size;
    const ratio = Math.max(1, Math.min(2, g.getTransform().a));
    const key = s + ":" + ratio + ":" + map.tiles.map(row => row.join(",")).join("|");
    if (terrainCache?.key !== key) {
      const layer = document.createElement("canvas");
      layer.width = Math.ceil(map.width * s * ratio);
      layer.height = Math.ceil(map.height * s * ratio);
      const parent = g;
      g = layer.getContext("2d");
      g.setTransform(ratio, 0, 0, ratio, 0, 0);
      map.tiles.forEach((row, y) => row.forEach((type, x) => terrainTile(type, 1 + x * 31 + y * 73, x * s, y * s, s)));
      g = parent;
      terrainCache = { key, layer };
    }
    g.drawImage(terrainCache.layer, board.x, board.y, map.width * s, map.height * s);
  }

  function terrainEffects(battle, board) {
    const s = board.size;
    for (let y = 0; y < battle.map.height; y++) {
      for (let x = 0; x < battle.map.width; x++) {
        const tile = battle.map.tiles[y][x];
        const [px, py] = tilePosition(board, { x, y });
        if (tile === "river") {
          for (let i = 0; i < 6; i++) {
            const u = (swirl(x * 31 + y, i * 3 + 1) * .73 + .14) * s;
            const v = (swirl(x + y * 23, i * 3) * s + time * (.009 + .004 * (i % 3))) % s;
            const width = 2 + swirl(x * 31 + y, i * 3 + 2) * 8;
            const opacity = Math.sin(v / s * Math.PI) * (.22 + i % 3 * .1);
            g.globalAlpha = opacity;
            path([[px + u, py + v], [px + u - width * .35, py + v + 2], [px + u - width, py + v + 3]],
              null, i % 3 ? "#a3d9d2" : "#daeacb", i % 3 ? 1.2 : 2);
          }
          g.globalAlpha = 1;
        }
        if (tile === "shrine") {
          const radius = 16 + Math.sin(time / 390) * 4;
          oval(px + s / 2, py + s * .42, radius, radius,
            radial(px + s / 2, py + s * .42, radius, [[0, "#cdfcd59e"], [1, "#95e4b800"]]));
        }
        if (Combat.isBurningTile(battle, x, y)) {
          const cx = (px + s / 2), cy = py + s * .55;
          oval(cx, cy, s * .52, s * .43, radial(cx, cy, s * .52, [[0, "#ff9a426b"], [1, "#fa673e00"]]));
          for (let i = 0; i < 5; i++) {
            const fx = px + s * (.20 + .14 * i), fy = py + s * (.70 - (i % 2) * .16);
            const wave = Math.sin(time / 170 + fx + i), h = 15 + (i % 3) * 4 + wave * 4;
            path([[fx - 8, fy], [fx - 7, fy - h * .51], [fx - 3, fy - h * .35], [fx + wave * 5, fy - h],
              [fx + 6, fy - h * .33], [fx + 10, fy + 2], [fx, fy + 5]], "#e2673dbf");
            path([[fx - 4, fy + 1], [fx + 1, fy - h * .71], [fx + 5, fy + 1], [fx, fy + 3]], "#ffd276bc");
            const age = ((time / 30 + x * 11 + y * 7 + i * 15) % 30) / 30;
            g.globalAlpha = (1 - age) * .72;
            oval(fx + wave * (4 + age * 7), fy - h - age * 25, 1.4, 1.6, "#ffd894");
            g.globalAlpha = 1;
          }
        }
      }
    }
  }

  function arrow(from, to, size, color) {
    const angle = Math.atan2(to[1] - from[1], to[0] - from[0]);
    path([to, [to[0] - size * Math.cos(angle - .55), to[1] - size * Math.sin(angle - .55)],
      [to[0] - size * Math.cos(angle + .55), to[1] - size * Math.sin(angle + .55)]], color);
  }

  function paintThreat(board) {
    for (const key of view.threatTiles) {
      const [tx, ty] = key.split(",").map(Number);
      const [x, y] = tilePosition(board, { x: tx, y: ty });
      const s = board.size;
      box(x + 1, y + 1, s - 2, s - 2, "#af382d24");
      corners(x + 6, y + 6, s - 12, s - 12, "#e06c6099", 6, 1.7);
    }
  }

  function paintRanges(board, hint) {
    const moves = view.view?.moves;
    const attacks = view.view?.attacks ?? [];
    const targets = view.view?.targets;
    const s = board.size;
    const caster = view.view?.unit;
    if (view.battle.phase !== "player" || !caster || view.time < view.busyUntil) return;
    for (const [key, entry] of moves ?? []) {
      const tile = entry.path.at(-1);
      const [x, y] = tilePosition(board, tile);
      box(x + 1, y + 1, s - 2, s - 2, "#52bca34a", "#a9ead28f");
      for (let i = 0; i < entry.cost; i++) {
        oval(x + 10 + i * 6, y + s - 8, 1.8, 1.8, "#cdf9e6", "#336b61");
      }
      if (key === (hint && tileKey(hint))) box(x + 3, y + 3, s - 6, s - 6, "#a3ffce36");
    }
    for (const tile of attacks) {
      const [x, y] = tilePosition(board, tile);
      corners(x + 3, y + 3, s - 6, s - 6, "#4a2226", 11, 4);
      corners(x + 3, y + 3, s - 6, s - 6, "#ff957e", 11, 2.2);
    }
    if (view.ability && view.ability !== "basic") {
      for (const { tile } of targets.values()) {
        const [x, y] = tilePosition(board, tile);
        box(x + 2, y + 2, s - 4, s - 4, "#a873d551", "#e5b8fdad");
        diamond(x + s - 10, y + s - 10, 3, "#f2ccff");
      }
      const plan = hint && targets.get(tileKey(hint));
      if (plan?.ability.radius) {
        for (const unit of plan.targets) {
          const [x, y] = tilePosition(board, unit);
          corners(x + 5, y + 5, s - 10, s - 10, violet, 13, 2.6);
        }
      }
    }
  }

  function paintPath(board, hint) {
    const route = hint && view.view?.moves.get(tileKey(hint));
    if (!route || view.time < view.busyUntil) return;
    const points = [view.view.unit, ...route.path].map(tile => tilePosition(board, tile, true));
    g.save();
    g.lineCap = "round";
    g.setLineDash([1, 10]);
    path(points, null, "#133e39", 7);
    path(points, null, "#d4fff0", 4);
    g.restore();
    arrow(points.at(-2), points.at(-1), 17, "#ccffec");
  }

  const intentStyles = {
    attack: { label: "ATK", color: "#ffa381", border: "#f17b61" },
    move: { label: "MOVE", color: "#ffd48b", border: "#cb9962" },
    ability: { label: "CAST", color: "#ffe2a7", border: "#e5a85f" },
    hold: { label: "HOLD", color: "#f1c3a0", border: "#b78069" },
  };

  function paintIntents(board, intents) {
    const markers = new Map();
    g.save();
    g.lineJoin = "round";
    g.lineCap = "round";
    for (const unit of view.battle.units) {
      const intent = intents.get(unit.id);
      if (!active(unit) || !intent?.targetTile) continue;
      const target = intent.targetTile;
      const { color } = intentStyles[intent.action];
      const start = unitPosition(board, unit);
      const end = tilePosition(board, target, true);
      const angle = Math.atan2(end[1] - start[1], end[0] - start[0]);
      const dx = Math.cos(angle), dy = Math.sin(angle);
      const close = Combat.manhattan(unit.x, unit.y, target.x, target.y) === 1;
      const side = close ? board.size * .42 : 0;
      const offsetX = unit.x === target.x ? (unit.x === 0 ? side : -side) : 0;
      const offsetY = unit.y === target.y ? (unit.y === view.battle.map.height - 1 ? -side : side) : 0;
      const points = sameTile(unit, target) ?
        [[start[0] - 16, start[1] + 13], [start[0] + 22, start[1] + 14], [end[0] + 22, end[1] - 8]] :
        [[start[0] + dx * 14 + offsetX, start[1] + dy * 14 + offsetY],
          [end[0] - dx * 19 + offsetX, end[1] - dy * 19 + offsetY]];
      path(points, null, "#29191deb", 7);
      g.setLineDash(intent.action === "move" ? [4, 7] : [8, 6]);
      path(points, null, color, 3.2);
      g.setLineDash([]);
      arrow(points.at(-2), points.at(-1), 15, "#29191d");
      arrow(points.at(-2), points.at(-1), 11, color);
      const key = tileKey(target);
      if (!markers.has(key) || intent.action === "attack") markers.set(key, { target, color });
    }
    const pulse = (1 + Math.sin(time / 190)) / 2;
    for (const { target, color } of markers.values()) {
      const [x, y] = tilePosition(board, target);
      const s = board.size;
      corners(x + 9, y + 9, s - 18, s - 18, "#341e22", 10, 3.4);
      corners(x + 9, y + 9, s - 18, s - 18, color, 10, 2);
      g.globalAlpha = .75 - pulse * .4;
      oval(x + s - 13, y + 13, 7 + pulse * 4, 7 + pulse * 4, null, color, 2.5);
      g.globalAlpha = 1;
      diamond(x + s - 13, y + 13, 5.5, color, "#402325");
    }
    g.restore();
  }

  const statusColors = { burn: "#ffab70", shield: "#addfff", mark: "#ffe08f", stun: "#ffe8a2", inspired: "#dac0ff" };

  function statusList(unit) {
    return Object.keys(statusColors).filter(key => unit.status[key] || (key === "stun" && unit.stunnedThisTurn));
  }

  function unitPosition(board, unit) {
    const motion = view.motions.get(unit.id);
    if (!motion || time < motion.start || time > motion.start + motion.duration) {
      return tilePosition(board, unit, true);
    }
    const progress = clamp((time - motion.start) / motion.duration, 0, 1);
    const segment = progress * (motion.path.length - 1);
    const index = Math.min(Math.floor(segment), motion.path.length - 2);
    const from = tilePosition(board, motion.path[index], true);
    const to = tilePosition(board, motion.path[index + 1], true);
    const mix = motion.lunge ? .26 * Math.sin(progress * Math.PI) : segment - index;
    return [from[0] + (to[0] - from[0]) * mix, from[1] + (to[1] - from[1]) * mix];
  }

  function unitOnBoard(board, unit, tileCenter) {
    const [x, y] = unitPosition(board, unit);
    const s = board.size;
    const enemy = unit.side === "enemy";
    const onTurn = view.battle.phase === unit.side;
    const spent = onTurn && unit.ap === 0 && !unit.role;
    const color = enemy ? "#f09268" : "#94e7cc";
    const selected = unit.id === (view.battle.phase === "enemy" ? view.actingId : view.selectedId);
    if (!unit.alive) {
      if (Combat.unitAt(view.battle, unit.x, unit.y)) return;
      g.globalAlpha = .68;
      oval(x, y + 7, s * .27, 10, "#1d1a1ac9", "#9b8070");
      path([[x - 5, y + 2], [x + 5, y + 12]], null, "#e3b9a0", 1.5);
      path([[x + 5, y + 2], [x - 5, y + 12]], null, "#e3b9a0", 1.5);
      g.globalAlpha = 1;
      return;
    }
    if (selected) {
      const pulse = .64 + Math.sin(time / 270) * .23;
      g.globalAlpha = pulse;
      oval(x, y + s * .22, s * .425, s * .185, "#ffee9a37", gold, 2);
      g.globalAlpha = 1;
    }
    const flash = view.flashes.get(unit.id);
    if (flash && time >= flash.start && time < flash.start + 320) {
      g.globalAlpha = .58 * (1 - (time - flash.start) / 320);
      const glow = radial(x, y - 2, s * .55, [[0, "#fff3ca"], [.48, flash.color], [1, "#ff9a5500"]]);
      oval(x, y - 2, s * .55, s * .53, glow);
      g.globalAlpha = 1;
    }
    oval(x, y + s * .23, s * .35, s * .13, "#191518", spent ? "#696d62" : color, selected ? 2.2 : 1.6);
    oval(x, y + s * .23, s * .29, s * .087, enemy ? "#6a37306a" : "#406f666b");
    path([[x - s * .36, y + s * .17], [x - s * .36, y - s * .11]], null, spent ? "#9a8b7c" : color, 1.4);
    path([[x - s * .36, y - s * .11], [x - s * .53, y - s * .07], [x - s * .42, y + s * .016],
      [x - s * .36, y + s * .002]], spent ? "#807568" : enemy ? "#c97154" : "#64ad9c", "#271d1d", 1);
    figure(unit, x + 1, y - s * .045, s * 1.01, spent);
    if (selected) {
      const [tx, ty] = tilePosition(board, unit);
      corners(tx + 2, ty + 2, s - 4, s - 4, "#ffdf8c", 13, 2.3);
    }
    if (sameTile(tileCenter, unit) || view.armed === unit.id) {
      const [tx, ty] = tilePosition(board, unit);
      corners(tx + 4, ty + 4, s - 8, s - 8, enemy ? "#ffc29c" : "#eaf4dc", 10, 2);
    }
    const w = Math.min(48, s * .80);
    box(x - w / 2, y + s * .34, w, 4, "#21171a", "#1a1516");
    box(x - w / 2 + 1, y + s * .34 + 1, (w - 2) * unit.hp / unit.maxHp, 2, color);
    const textY = y + s * .23;
    label(String(unit.hp), x, textY, 16, light, { align: "center", weight: 850, outline: "#181416" });
    if (!enemy) {
      for (let i = 0; i < unit.maxAp; i++) {
        diamond(x + w / 2 - 6 + i * 7, textY, 2.5, i < unit.ap ? "#e2fff0" : "#625e57", "#22201b");
      }
    }
    const badges = statusList(unit);
    badges.forEach((key, index) => {
      const bx = x + s * .31, by = y - s * .21 + index * 12;
      oval(bx, by, 6.8, 6.6, "#251b21", "#9c765d");
      icon(key, bx, by, 11, statusColors[key]);
    });
  }

  function drawIntentBadge(board, unit, intent) {
    const action = intent?.action ?? "hold";
    const style = intentStyles[action];
    const [x, y] = unitPosition(board, unit);
    const cy = y - board.size * .53;
    g.beginPath();
    g.roundRect(x - 28, cy - 11, 56, 22, 11);
    g.fillStyle = "#23171cf5";
    g.fill();
    g.lineWidth = unit.id === view.actingId ? 2.8 : 1.8;
    g.strokeStyle = style.border;
    g.stroke();
    icon(action, x - 16.5, cy, 17, style.color);
    label(style.label, x + 7.5, cy, 13, style.color, { align: "center", weight: 850 });
  }

  function drawFloating(board) {
    for (const number of view.floats) {
      const age = time - number.start;
      if (age < 0 || age >= 1270) continue;
      g.globalAlpha = 1 - Math.max(0, (age - 790) / 480);
      if (number.banner) {
        const x = board.x + view.battle.map.width * board.size / 2;
        const y = board.y + 48 - age * .024;
        path([[x - 164, y - 20], [x + 164, y - 20], [x + 155, y], [x + 164, y + 20],
          [x - 164, y + 20], [x - 155, y]], "#482321f5", "#e2a464", 2);
        label(number.label, x, y, 25, number.color, { weight: 850, align: "center" });
      } else {
        const [x, y] = tilePosition(board, number, true);
        const margin = Math.max(board.size * .7, number.combo ? 85 : 0);
        const rise = (number.aboveIntent ? board.size * .91 : 28) + age * .039 + number.stack * 17;
        const top = board.y + 15;
        const floatY = number.combo && y - rise < top ? top + number.stack * 17 : Math.max(top, y - rise);
        label(number.label, clamp(x, board.x + margin, board.x + view.battle.map.width * board.size - margin),
          floatY, number.large ? 27 : number.combo ? 20 : 17, number.color,
          { weight: 850, align: "center", outline: "#241a1b" });
      }
    }
    g.globalAlpha = 1;
  }

  function drawBattleBoard(battle) {
    const board = boardGeometry(battle.map), s = board.size;
    iron(19, 123, 898, 628, "#9d7352");
    const { width, height } = battle.map;
    const hint = view.keyboard ? view.cursor : view.hover;
    for (let x = 0; x < width; x++) label(String.fromCharCode(65 + x), board.x + (x + .5) * s, board.y - 11, 15, dust, { align: "center" });
    for (let y = 0; y < height; y++) label(String(y + 1), board.x - 16, board.y + (y + .5) * s, 15, dust, { align: "center" });
    box(board.x - 2, board.y - 2, width * s + 4, height * s + 4, "#1c1515", "#bf9a69");
    g.save();
    const shakeAge = view.shake && time - view.shake.start;
    if (view.shake && shakeAge >= 0 && shakeAge < 240) {
      const power = view.shake.power * (1 - shakeAge / 240);
      g.translate(Math.sin(shakeAge / 9) * power, Math.cos(shakeAge / 12) * power * .55);
    }
    g.save();
    g.beginPath(); g.rect(board.x, board.y, width * s, height * s); g.clip();
    drawTerrain(battle.map, board);
    terrainEffects(battle, board);
    const centerX = board.x + width * s / 2, centerY = board.y + height * s / 2;
    box(board.x, board.y, width * s, height * s,
      radial(centerX, centerY, width * s * .62, [[.55, "#37251900"], [1, "#29202b5c"]]));
    paintThreat(board);
    paintRanges(board, hint);
    const intents = new Map(view.intents.map(intent => [intent.unitId, intent]));
    paintIntents(board, intents);
    if (hint) {
      const [hx, hy] = tilePosition(board, hint);
      box(hx + 1, hy + 1, s - 2, s - 2, null, "#fff2bb", 1.8);
    }
    paintPath(board, view.pathOverride ?? hint);
    const ordered = battle.units.filter(unit => !unit.escaped).sort((a, b) => Number(a.alive) - Number(b.alive) || a.y - b.y);
    ordered.forEach(unit => unitOnBoard(board, unit, hint));
    g.restore();
    for (const unit of ordered) {
      if (unit.alive && unit.side === "enemy") drawIntentBadge(board, unit, intents.get(unit.id));
    }
    drawFloating(board);
    g.restore();
    corners(board.x - 3, board.y - 3, width * s + 6, height * s + 6, "#c19160", 11, 1.4);
  }

  function objectiveLabels(battle) {
    const { type, turns } = battle.objective;
    const objectives = {
      rout: ["ROUT THE EMBER HOST", "Defeat every enemy  •  " + battle.turnLimit + "-turn limit"],
      hold: ["HOLD THE BRIDGE", "Survive " + turns + " enemy phases"],
      "reach-gate": ["BREACH THE GATE", "Reach a gate with one hero  •  " + battle.turnLimit + "-turn limit"],
      "protect-banner": ["PROTECT THE STANDARD", "Keep the banner alive for " + turns + " turns"],
      "kill-captain": ["BREAK THEIR COMMAND", "Defeat the enemy commander  •  " + battle.turnLimit + "-turn limit"],
      escape: ["THROUGH THE GATES", "Evacuate all surviving heroes  •  " + battle.turnLimit + "-turn limit"],
    };
    const [title, note] = objectives[type];
    const wave = battle.map.reinforcements?.[0];
    return [view.objectiveTitle ?? title, note + (wave ? "  •  Reinforcements T" + wave.turn : "")];
  }

  function battleHeader(battle) {
    iron(19, 16, 1242, 55, "#a07956");
    icon("banner", 40, 37, 24, gold);
    label("ASHFALL BANNER", 58, 34, 19, gold, { family: serif, weight: 800 });
    label(view.mode === "skirmish" ? "SKIRMISH WAVE " + battle.wave : battle.map.name, 58, 54, 16, dust, { width: 194 });
    const bannerLeft = 262, bannerRight = 752;
    const bannerCenter = (bannerLeft + bannerRight) / 2;
    const bannerText = { align: "center", width: bannerRight - bannerLeft - 24 };
    const banner = [[bannerLeft, 20], [bannerRight, 20], [bannerRight - 10, 42], [bannerRight, 67],
      [bannerLeft, 67], [bannerLeft + 10, 42], [bannerLeft, 20]];
    path(banner, gradient(0, 21, 0, 67, [[0, "#68322a"], [1, "#402121"]]), "#b47950", 1.2);
    const [title, note] = objectiveLabels(battle);
    const mutator = Combat.MUTATORS[battle.mutator];
    label(title, bannerCenter, mutator ? 29 : 36, mutator ? 21 : 27, "#ffe1a0",
      { ...bannerText, family: serif, weight: 850 });
    label(note, bannerCenter, mutator ? 45 : 57, mutator ? 13 : 16, "#f6d0ad", bannerText);
    if (mutator) label(mutator.name + "  ·  " + mutator.effect, bannerCenter, 59, 14, gold,
      { ...bannerText, weight: 800 });

    const turnX = 763;
    label("TURN " + battle.turn, turnX, 33, 23, light, { weight: 820 });
    label(battle.phase === "enemy" ? "ENEMY PHASE" : "YOUR PHASE", turnX, 55, 15,
      battle.phase === "enemy" ? red : teal, { weight: 850 });

    const buttonY = 24, buttonHeight = 39;
    button("Threat", 892, buttonY, 74, buttonHeight, "threat", { size: 16, primary: view.threatOn });
    if (view.threatOn) oval(929, 56, 2.5, 2.5, "#ffcb88");
    button("End Turn", 971, buttonY, 100, buttonHeight, "end", { size: 16, primary: true,
      enabled: battle.phase === "player" && !battle.result && time >= view.busyUntil });
    button(view.enemySpeed + "x", 1076, buttonY, 42, buttonHeight, "speed", { size: 16 });
    button(view.muted ? "Muted" : "Sound", 1123, buttonY, 70, buttonHeight, "mute", { size: 15 });
    button("Help", 1198, buttonY, 54, buttonHeight, "help", { size: 15 });
  }

  function drawQueue(battle) {
    iron(19, 77, 1242, 40, "#765941", false);
    tracked("TURN ORDER", 32, 97, 16, 1.3, dust);
    const ordered = battle.units.filter(unit => !unit.role).sort((a, b) => b.speed - a.speed ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const stride = Math.min(61, Math.floor(786 / ordered.length));
    const w = stride - 5;
    ordered.forEach((unit, index) => {
      const x = 158 + index * stride;
      const selected = unit.id === (battle.phase === "enemy" ? view.actingId : view.selectedId);
      const hovered = hit("queue", unit.id, unit.name, x, 80, w, 34, active(unit) && battle.phase === "player" &&
        !battle.result && time >= view.busyUntil);
      const enemy = unit.side === "enemy";
      box(x, 81, w, 32, selected ? "#5d4b34" : enemy ? "#402922" : "#293d38",
        selected || hovered ? gold : enemy ? "#80513e" : "#4c7569");
      g.save();
      g.beginPath(); g.rect(x + 1, 82, w - 20, 29); g.clip();
      figure(unit, x + (w - 20) / 2, 98, 39, !active(unit));
      g.restore();
      label(unit.escaped ? "✓" : String(unit.speed), x + w - 12, 97, 15, active(unit) ? light : dim, { align: "center" });
      if (!unit.alive) {
        path([[x + 4, 82], [x + w - 5, 112]], null, "#ffc0a0b5", 2);
        path([[x + w - 5, 82], [x + 4, 112]], null, "#ffc0a0b5", 2);
      }
    });
    const living = battle.units.filter(active);
    const party = living.filter(unit => unit.side === "player" && !unit.role);
    const foes = living.filter(unit => unit.side === "enemy");
    label(party.length + " COMPANY", 1093, 97, 16, teal, { align: "right", weight: 780 });
    label(foes.length + " EMBER HOST", 1248, 97, 16, "#ffaf8e", { align: "right", weight: 780 });
  }

  function unitPanel(unit) {
    const x = 927, y = 123, w = 334, h = 101;
    iron(x, y, w, h);
    if (!unit) {
      label("Select a company hero", x + 16, y + 32, 21, gold, { family: serif });
      label("Click a teal unit or press Tab.", x + 16, y + 62, 17, dust);
      return;
    }
    portrait(unit, x + 12, y + 9, 75, 82, true);
    label(unit.name, x + 98, y + 21, 23, light, { family: serif, weight: 780, width: 221 });
    label(unit.class + "  /  Lv " + unit.level, x + 98, y + 43, 16, teal, { width: 218 });
    box(x + 98, y + 55, 117, 6, "#100e0f", "#6e5347");
    box(x + 99, y + 56, 115 * unit.hp / unit.maxHp, 4, "#80cdb1");
    label(unit.hp + "/" + unit.maxHp + " HP", x + 222, y + 59, 16, light);
    label("AP", x + 98, y + 79, 16, dust);
    for (let i = 0; i < unit.maxAp; i++) {
      diamond(x + 130 + i * 17, y + 79, 6, i < unit.ap ? teal : "#372e29", i < unit.ap ? "#e2f7dc" : "#9b7c65");
    }
    label("Move " + unit.moveLeft, x + 161, y + 79, 16, dust);
    statusList(unit).forEach((key, index) => {
      const cx = x + 240 + index * 17;
      if (cx < x + w - 9) icon(key, cx, y + 79, 15, statusColors[key]);
    });
  }

  function drawAbilities(unit) {
    const x = 927, w = 334;
    iron(x, 229, w, 175, "#8e6a4e");
    let hoveredAction = null;
    const basics = { id: "basic", name: "Basic Attack", kind: "attack", apCost: 1, range: unit?.range ?? 1,
      description: "Strike a visible enemy in range. A target in range can counter once per round." };
    for (const [index, ability] of [basics, ...unit?.abilities ?? []].entries()) {
      const y = 236 + index * 40.5;
      const cd = unit?.cooldowns[ability.id];
      const enabled = Boolean(unit && active(unit) && unit.ap >= ability.apCost && !cd && view.battle.phase === "player" &&
        !view.battle.result && time >= view.busyUntil);
      const selected = view.ability === ability.id;
      const hovered = hit("ability", index, ability.name, x + 9, y, w - 18, 36, enabled);
      if ((view.pointer && view.pointer.x >= x + 9 && view.pointer.x < x + w - 9 &&
          view.pointer.y >= y && view.pointer.y < y + 36) || selected) hoveredAction = ability;
      box(x + 9, y, w - 18, 36, selected ? "#543766" : hovered ? "#5d4736" : enabled ? "#352a25" : "#282322",
        selected ? violet : hovered ? gold : enabled ? "#896248" : "#554641");
      box(x + 13, y + 5, 24, 25, "#241d1b", enabled ? "#a27c58" : "#6f5b50");
      label(String(index + 1), x + 25, y + 18, 17, enabled ? gold : dim, { align: "center" });
      icon(ability.kind, x + 50, y + 18, 18, enabled ? selected ? violet : teal : dim);
      label(ability.name, x + 66, y + 18, 18, enabled ? light : dim, { width: 159 });
      label(cd ? "CD " + cd + "  /  " + ability.apCost + " AP" : ability.apCost + " AP  /  R" + ability.range,
        x + w - 17, y + 18, 16, cd ? "#e5b397" : enabled ? gold : dim, { align: "right" });
    }
    return hoveredAction;
  }

  function forecastReasons(reasons, x, y, width) {
    const isCombo = reason => /^(Mark(?:ed)?|Flank)\b/.test(reason);
    const ordered = [...reasons.filter(isCombo), ...reasons.filter(reason => !isCombo(reason))];
    font(16, 520);
    const separator = "  •  ";
    const gap = g.measureText(separator).width;
    let left = x, row = 0;
    for (const reason of ordered) {
      const text = reason.replace("Cover ", "Forest ").replace("Range falloff", "Distance");
      const size = g.measureText(text).width;
      if (left > x && left + gap + size > x + width) {
        if (++row >= 3) break;
        left = x;
      }
      if (left > x) {
        label(separator, left, y + row * 16, 16, dust, { weight: 520 });
        left += gap;
      }
      label(text, left, y + row * 16, 16, isCombo(reason) ? gold : dust, { weight: 520, width: x + width - left });
      left += size;
    }
  }

  function forecastPanel(hoveredAction) {
    const x = 927, y = 409, w = 334, h = 159;
    iron(x, y, w, h, extra.preview?.profile?.valid ? "#ca9360" : "#82664d");
    const { target, plan, profile, ability } = extra.preview ?? {};
    const armed = target?.id === view.armed && view.armed;
    label(armed ? "CONFIRM ATTACK" : "COMBAT FORECAST", x + 12, y + 15, 16, gold, { weight: 820 });
    if (profile?.valid && target) {
      label(target.name, x + 12, y + 35, 20, light, { family: serif, weight: 780, width: 204 });
      if (ability) label(ability.name, x + w - 13, y + 35, 16, violet, { align: "right", width: 122 });
      const score = [
        ["HIT", profile.hitChance + "%", teal],
        ["DAMAGE", profile.damageMin + "–" + profile.damageMax, gold],
        ["CRIT", profile.critChance + "%", "#f4b18d"],
      ];
      score.forEach(([caption, value, color], i) => {
        const sx = x + 12 + i * 105;
        box(sx, y + 48, 100, 42, "#181717", "#866449");
        label(value, sx + 50, y + 61, 24, color, { align: "center", weight: 850 });
        label(caption, sx + 50, y + 79, 16, dust, { align: "center", weight: 750 });
      });
      const counter = profile.counter ?
        "Counter  " + profile.counter.hitChance + "%  /  " + profile.counter.damageMin + "–" + profile.counter.damageMax + " damage" :
        "No counter";
      label(counter, x + 12, y + 102, 16, profile.counter ? "#ffc39e" : teal, { weight: 720 });
      const reasons = [...profile.reasons];
      if (target.armor) reasons.push("Armor " + Math.max(0, target.armor - (ability?.pierce ?? 0)));
      if (profile.shield) reasons.push("Shield " + profile.shield);
      forecastReasons(reasons.length ? reasons : ["Clear line", "Base accuracy 82%"], x + 12, y + 120, w - 24);
    } else if (plan || hoveredAction) {
      const entry = plan?.ability ?? hoveredAction;
      label(entry.name, x + 12, y + 39, 22, light, { family: serif });
      wrapped(entry.description, x + 12, y + 65, w - 24, 3, 16, dust, 20);
      const note = plan ? plan.targets.length + " affected  •  Select tile to use" : entry.apCost + " AP  /  " +
        (entry.minRange > 1 ? entry.minRange + "–" : "") + entry.range + " range" +
        (entry.cooldown ? "  /  " + entry.cooldown + "-turn cooldown" : "");
      label(note, x + 12, y + 133, 16, violet, { width: w - 24 });
    } else if (target && profile) {
      label(target.name, x + 12, y + 42, 23, light, { family: serif });
      wrapped(profile.reason + ".", x + 12, y + 75, w - 25, 2, 17, "#ffc3a2");
      label("Move into range or select another action.", x + 12, y + 126, 16, dust, { width: w - 24 });
    } else {
      label("Read the field", x + 12, y + 44, 24, light, { family: serif });
      wrapped("Hover an enemy to see hit odds, damage, counters, and the terrain affecting your shot.",
        x + 12, y + 75, w - 27, 3, 17, dust, 22);
      label("Click twice or press Enter to confirm.", x + 12, y + 136, 16, teal);
    }
  }

  function drawBattleDetails(battle) {
    const x = 927, w = 334;
    iron(x, 573, w, 60, "#815c49");
    label("ENEMY INTENT", x + 12, 588, 16, "#f6b797", { weight: 810 });
    const target = extra.preview?.target;
    const intent = view.intents.find(entry => entry.unitId === target?.id) ??
      view.intents.find(entry => entry.action === "attack") ?? view.intents[0];
    if (intent) {
      icon(intent.action, x + 21, 613, 16, "#f6aa8a");
      label(intent.text, x + 34, 613, 16, light, { width: w - 46 });
    } else {
      label("No immediate enemy actions.", x + 12, 613, 16, dust);
    }
    iron(x, 638, w, 113, "#815c49");
    label("BATTLE LOG", x + 12, 653, 16, gold, { weight: 810 });
    const entries = battle.log.filter((entry, index) => entry.type !== "move" ||
      battle.log[index + 1]?.type !== "move" || battle.log[index + 1]?.unitId !== entry.unitId).slice(-4);
    entries.forEach((entry, index) => {
      const y = 675 + index * 19;
      const accent = entry.type === "crit" || entry.type === "death" ? "#ffb998" : index === entries.length - 1 ? light : dust;
      const compact = entry.text.replaceAll(" critically hits ", " crits ").replaceAll(" (Scarred)", "");
      diamond(x + 15, y, 2.4, index === entries.length - 1 ? gold : "#a58060");
      label(compact, x + 24, y, 16, accent, { width: w - 35 });
    });
  }

  function drawBattleScreen() {
    backdrop(true);
    const battle = view.battle;
    battleHeader(battle);
    drawQueue(battle);
    drawBattleBoard(battle);
    unitPanel(view.view?.unit);
    forecastPanel(drawAbilities(view.view?.unit));
    drawBattleDetails(battle);
    box(19, 758, 1242, 26, "#181617", "#765840");
    const hint = view.keyboard ? view.cursor : view.hover;
    const terrain = hint && Terrain.terrainAt(battle.map, hint.x, hint.y);
    const shrineHeal = (terrain?.heal ?? 0) * (Combat.MUTATORS[battle.mutator]?.shrineMultiplier ?? 1);
    const terrainText = terrain ? terrain.name + (terrain.cover ? " +20% cover" : shrineHeal ? " +" + shrineHeal + " HP" : terrain.elevation ? " / High ground" : "") : "";
    const hints = ["Tab · Hero", "WASD · Cursor", "Enter · Act", "1–4 · Actions", "T · Threat", "U · Undo", "Space · End", "Esc · Back"];
    if (view.mode === "skirmish") hints.push("R · Reroll");
    let x = 32;
    for (const text of hints) {
      const enabled = (text.includes("Undo") && view.undo) || (text.includes("Threat") && view.threatOn);
      label(text, x, 771, 16, enabled ? teal : dust);
      x += g.measureText(text).width + 22;
    }
    if (terrainText) label(terrainText, 1247, 771, 16, gold, { align: "right", width: 1243 - x });
  }

  function pageHeader(title, subtitle, action = "back") {
    button("← Back", 31, 34, 112, 42, action);
    label(title, 164, 52, 48, light, { family: serif, weight: 790 });
    label(subtitle, 167, 87, 18, dust);
    button(view.muted ? "Sound Off" : "Sound On", 1022, 35, 131, 40, "mute", { size: 17 });
    button("Help", 1161, 35, 88, 40, "help", { size: 17 });
  }

  const landmarks = [[121, 535], [301, 511], [514, 540], [761, 512], [806, 389], [617, 350],
    [413, 374], [224, 354], [174, 222], [362, 193], [575, 214], [788, 188]];

  function trail(points) {
    g.beginPath();
    g.moveTo(...points[0]);
    for (let i = 1; i < points.length; i++) {
      const [x0, y0] = points[i - 1], [x1, y1] = points[i];
      if (Math.abs(y1 - y0) > Math.abs(x1 - x0)) {
        const mid = (y0 + y1) / 2;
        g.bezierCurveTo(x0, mid, x1, mid, x1, y1);
      } else {
        const mid = (x0 + x1) / 2;
        g.bezierCurveTo(mid, y0, mid, y1, x1, y1);
      }
    }
  }

  function mapArt() {
    const x = 31, y = 111, w = 890, h = 512;
    parchment(x, y, w, h);
    g.save();
    g.beginPath(); g.rect(x + 8, y + 8, w - 16, h - 16); g.clip();
    for (let i = 0; i < 48; i++) {
      const px = 42 + swirl(890, i * 3) * 873, py = 123 + swirl(890, i * 3 + 1) * 482;
      const r = 10 + swirl(890, i * 3 + 2) * 70;
      oval(px, py, r, r * .6, radial(px, py, r, [[0, i % 2 ? "#80664952" : "#b26b4e47"], [1, "#ab8a5c00"]]));
    }
    for (let i = 0; i < 12; i++) {
      const pts = [];
      for (let j = 0; j <= 40; j++) {
        const px = 34 + j * 22;
        pts.push([px, 159 + i * 39 + 11 * Math.sin(px / 53 + i * .74) + 13 * Math.sin(px / 112 + i)]);
      }
      path(pts, null, "#7a53351d", .8);
    }
    const river = [[656, 110], [666, 162], [633, 221], [669, 267], [640, 303], [688, 357],
      [706, 416], [674, 475], [697, 525], [659, 572], [678, 628]];
    g.lineCap = "round";
    for (const [width, color] of [[27, "#594f4261"], [21, "#426e70"], [16, "#72999a"], [3, "#aed0c4"]]) {
      trail(river);
      g.strokeStyle = color; g.lineWidth = width; g.stroke();
    }
    const mountains = [[260, 155, 29], [289, 163, 24], [460, 177, 42], [489, 172, 39], [523, 173, 32],
      [847, 303, 36], [875, 317, 49], [897, 337, 38], [754, 291, 34], [787, 292, 45],
      [351, 291, 34], [376, 306, 27], [403, 295, 46], [442, 310, 40], [475, 304, 29],
      [77, 418, 30], [106, 432, 46], [134, 430, 25], [546, 471, 34], [578, 470, 40], [612, 461, 31]];
    for (const [mx, my, size] of mountains) {
      path([[mx - size * .72, my + 9], [mx - size * .3, my - size * .38], [mx, my - size], [mx + size * .74, my + 8]],
        "#84715864", "#68433494", 1.5);
      path([[mx, my - size], [mx - size * .07, my - size * .38], [mx - size * .29, my - 5], [mx - size * .72, my + 9]],
        "#fff1c864", "#7f5b438c", 1);
      for (let i = 1; i < 4; i++) path([[mx + i * size * .13, my - size * (.54 - i * .10)],
        [mx + i * size * .15, my + i]], null, "#684a3e7a", 1);
    }
    for (const [ax, ay] of [[102, 288], [283, 274], [524, 283], [810, 254], [82, 485], [310, 433],
      [371, 466], [463, 444], [590, 589], [845, 574], [855, 460], [725, 151], [234, 585]]) {
      for (let i = 0; i < 11; i++) {
        pine(ax + swirl(ax, i) * 82 - 41, ay + swirl(ay, i + 2) * 28, 10 + swirl(ax + ay, i) * 13, "#4d5341", "#9eab7d8c");
      }
    }
    g.setLineDash([2, 7]);
    g.strokeStyle = "#9d644570"; g.lineWidth = 1.2; g.strokeRect(x + 16, y + 16, w - 32, h - 32);
    g.setLineDash([]);
    trail(landmarks); g.strokeStyle = "#cbb38a"; g.lineWidth = 12; g.stroke();
    trail(landmarks); g.strokeStyle = "#61483c"; g.lineWidth = 6; g.stroke();
    g.setLineDash([2, 7]); trail(landmarks); g.strokeStyle = "#f1d19d"; g.lineWidth = 2; g.stroke();
    g.setLineDash([]);
    const completed = landmarks.filter((_, index) => view.save.completed.includes(Campaign.CAMPAIGN[index].id));
    const next = Campaign.CAMPAIGN.findIndex(entry => entry.id === Campaign.nextBattle(view.save)?.id);
    const end = next < 0 ? (completed.length ? Campaign.CAMPAIGN.length : 0) : next + 1;
    if (end >= 2) {
      trail(landmarks.slice(0, end)); g.strokeStyle = "#507970"; g.lineWidth = 4; g.stroke();
    }
    g.restore();

    const cx = 98, cy = 166;
    oval(cx, cy, 23, 23, null, "#684632a0");
    path([[cx, cy - 28], [cx + 5, cy - 1], [cx + 22, cy], [cx + 5, cy + 4], [cx, cy + 21],
      [cx - 4, cy + 4], [cx - 22, cy], [cx - 5, cy - 1]], "#7a4337");
    diamond(cx, cy, 6, "#e4c89b", "#754b36");
    label("N", cx, cy - 35, 16, "#55392d", { align: "center", weight: 800 });
  }

  function missionNode(entry, index, current) {
    const [x, y] = landmarks[index];
    const done = view.save.completed.includes(entry.id);
    const unlocked = view.save.unlocked.includes(entry.id);
    const selected = view.mapId === entry.id;
    const hovered = hit("mission", entry.id, entry.title + (done ? ", cleared" : unlocked ? ", unlocked" : ", locked"), x - 79, y - 24, 158, 72);
    const accent = done ? "#98d8c1" : current ? "#ffca81" : "#cbb899";
    const background = done ? "#355e56" : current ? "#7d3d2f" : "#63564e";
    if (current) {
      const ring = 23 + Math.sin(time / 380) * 2.4;
      oval(x, y, ring + 7, ring + 7, radial(x, y, ring + 7, [[0, "#ffc27e87"], [1, "#e7944000"]]));
      oval(x, y, ring, ring, null, "#713e2b", 1.6);
    }
    oval(x + 1, y + 2, 18, 18, "#493528a6");
    oval(x, y, 17, 17, background, selected || hovered ? "#fff0b6" : accent, selected || hovered ? 2.6 : 1.6);
    if (done) icon("check", x, y, 19, accent);
    else if (!unlocked) icon("lock", x, y, 18, accent);
    else label(String(index + 1), x, y, 17, light, { align: "center", weight: 850 });
    font(16);
    const titleW = Math.max(85, g.measureText(entry.title).width + 14);
    box(x - titleW / 2, y + 23, titleW, 23, current ? "#783c32" : done ? "#3d4e48" : "#54433b",
      selected || hovered ? gold : "#92785e");
    label(entry.title, x, y + 34, 16, current ? "#ffe3a9" : light, { align: "center", width: titleW - 8 });
  }

  function campaignBriefing(entry) {
    const x = 937, y = 111, w = 312;
    iron(x, y, w, 512, "#9a744e");
    const current = Campaign.nextBattle(view.save);
    const map = Terrain.CAMPAIGN_MAPS.find(item => item.id === entry.id);
    const complete = view.save.completed.includes(entry.id);
    const unlocked = view.save.unlocked.includes(entry.id);
    const index = Campaign.CAMPAIGN.indexOf(entry);
    tracked("BATTLE " + String(index + 1).padStart(2, "0") + " / 12", x + 23, y + 29, 16, 1.4, gold);
    wrapped(entry.title, x + 23, y + 70, w - 46, 2, 30, light, 34, serif, 790);
    rule(x + 23, y + 128, w - 46);
    wrapped(map.intro, x + 23, y + 154, w - 46, 5, 18, dust, 24);
    const party = view.save.completed.length;
    label("OBJECTIVE", x + 23, y + 279, 16, gold, { weight: 820 });
    wrapped(entry.objectiveText, x + 23, y + 297, w - 46, 4, 18, light, 22);
    label(complete ? "Cleared / replay available" : unlocked ? "First victory  /  +" + entry.reward.xp + " XP per hero" :
      "Clear " + (Campaign.CAMPAIGN[index - 1]?.title ?? "the previous battle") + " to unlock",
    x + 23, y + 385, 16, unlocked ? teal : dust, { width: w - 46 });
    button(complete ? "Replay Battle" : unlocked ? "Deploy Company" : "Battle Locked", x + 22, y + 408, w - 44, 49, "deploy",
      { primary: true, enabled: unlocked, size: 20, symbol: unlocked ? "banner" : "lock" });
    label(party + " of 12 cleared" + (!current ? "  /  Campaign complete" : ""), x + 23, y + 478, 17, dust, { width: w - 46 });
  }

  function campaignRoster() {
    iron(31, 636, 1218, 133, "#926a4e");
    tracked("THE ASHFALL COMPANY", 47, 656, 16, 1.6, gold);
    if (extra.pendingHero) button("Choose Perks", 956, 644, 150, 26, "perks", { size: 16, primary: true });
    button("View Roster", 1115, 644, 121, 26, "roster", { size: 16 });
    for (const [index, hero] of HEROES.entries()) {
      const member = view.save.heroes.find(entry => entry.id === hero.id);
      const x = 45 + index * 201;
      const over = hit("roster", hero.id, hero.name + ", level " + member.level, x, 679, 187, 75);
      box(x, 679, 187, 75, over ? "#534134" : "#302621", over ? gold : "#795741");
      portrait(hero, x + 4, 684, 52, 64, over);
      label(hero.name, x + 62, 704, 17, light, { family: serif, weight: 770, width: 121 });
      label("LV " + member.level + (member.scars ? "  •  " + member.scars + " scar" + (member.scars === 1 ? "" : "s") : ""),
        x + 62, 729, 16, teal, { weight: 780, width: 119 });
    }
  }

  function drawCampaignMapScreen() {
    backdrop();
    pageHeader("The Ashen Marches", "Campaign map  /  " + Campaign.DIFFICULTIES[view.difficulty] + " difficulty");
    mapArt();
    const current = Campaign.nextBattle(view.save)?.id;
    Campaign.CAMPAIGN.forEach((entry, index) => missionNode(entry, index, entry.id === current));
    const selected = Campaign.CAMPAIGN.find(entry => entry.id === view.mapId) ?? Campaign.CAMPAIGN[0];
    campaignBriefing(selected);
    campaignRoster();
  }

  function statGauge(text, value, max, x, y, w) {
    label(text, x, y, 16, dust);
    box(x + 44, y - 2.5, w - 69, 5, "#161515", "#624e40");
    box(x + 45, y - 1.5, (w - 71) * Math.min(value / max, 1), 3, "#8ec4ab");
    label(String(value), x + w, y, 16, light, { align: "right" });
  }

  function rosterCard(hero, index) {
    const x = 31 + (index % 3) * 288, y = 114 + Math.floor(index / 3) * 327;
    const w = 276, h = 314;
    const progress = view.save.heroes.find(entry => entry.id === hero.id);
    const selected = hero.id === view.rosterId;
    const hovered = hit("portrait", hero.id, hero.name, x, y, w, h);
    const unit = Heroes.makeHeroUnit(hero, 0, 0, progress.level, progress.perks);
    iron(x, y, w, h, selected || hovered ? gold : "#86634c");
    portrait(hero, x + 13, y + 13, 94, 135, selected);
    label(hero.name, x + 114, y + 24, 20, light, { family: serif, weight: 780, width: 153 });
    label(hero.class, x + 114, y + 48, 16, teal, { width: 153 });
    statGauge("HP", Math.max(1, unit.maxHp - progress.scars * 2), 30, x + 114, y + 76, 148);
    statGauge("ATK", unit.damage, 10, x + 114, y + 97, 148);
    statGauge("MOVE", unit.move, 7, x + 114, y + 118, 148);
    statGauge("ARM", unit.armor, 5, x + 114, y + 139, 148);
    for (const [i, ability] of hero.abilities.entries()) {
      const ay = y + 169 + i * 31;
      box(x + 13, ay - 13, w - 26, 26, "#241d1b", "#674c3b");
      icon(ability.kind, x + 27, ay, 16, teal);
      label(ability.name, x + 43, ay, 17, light);
      label(ability.apCost + " AP", x + w - 22, ay, 16, gold, { align: "right" });
    }
    label("LV " + progress.level + "  /  " + progress.perks.length + " perks  /  " + progress.scars + " scars", x + 13, y + 280, 16, dust);
    const max = 10 + 5 * (progress.level - 1);
    box(x + 13, y + 295, w - 26, 5, "#181516", "#7b5943");
    box(x + 14, y + 296, (w - 28) * progress.xp / max, 3, "#d2a874");
  }

  function rosterDossier() {
    const x = 897, y = 114, w = 352;
    const hero = HERO_BY_ID[view.rosterId];
    const member = view.save.heroes.find(entry => entry.id === hero.id);
    const titleY = y + 233;
    iron(x, y, w, 641, "#a47752");
    portrait(hero, x + 14, y + 14, w - 28, 199, true);
    label(hero.name, x + 18, titleY, 32, light, { family: serif, weight: 800 });
    label(hero.title, x + 18, titleY + 32, 18, gold, { width: w - 36 });
    wrapped(hero.lore, x + 18, titleY + 58, w - 36, 3, 16, dust, 20);
    const rowsY = y + 351;
    hero.abilities.forEach((ability, index) => {
      const row = rowsY + index * 70;
      rule(x + 18, row - 9, w - 36);
      icon(ability.kind, x + 28, row + 6, 18, teal);
      label(ability.name, x + 43, row + 6, 18, light, { weight: 750 });
      label("R" + ability.range + " / CD" + ability.cooldown, x + w - 19, row + 6, 16, gold, { align: "right" });
      wrapped(ability.description, x + 18, row + 28, w - 36, 3, 16, dust, 17);
    });
    rule(x + 18, y + 554, w - 36);
    label(member.scars ? "Scars  " + member.scars + " / −" + member.scars * 2 + " max HP" : "Scars  0", x + 18, y + 574, 16, dust);
    const perks = member.perks.map(id => PERK_BY_ID[id].name).join("  •  ");
    wrapped(perks ? "Perks  " + perks : "Perks  None earned", x + 18, y + 596, w - 35, 2, 16, perks ? teal : dust, 19);
  }

  function drawRosterScreen() {
    backdrop();
    pageHeader("The Ashfall Company", "Six fighters under one standard. Select a hero to inspect their abilities.");
    HEROES.forEach(rosterCard);
    rosterDossier();
  }

  function perkCards(hero, x, y, w) {
    const member = HERO_BY_ID[hero.id];
    const cards = Combat.levelUpChoices(hero);
    label("Choose a perk for " + member.name, x, y, 26, light, { family: serif, weight: 800 });
    label("LEVEL " + hero.level + "  /  " + hero.pendingPerks + " to choose for this hero", x + w, y, 16, gold, { align: "right" });
    const gap = 12, cardW = (w - 2 * gap) / 3;
    cards.forEach((perk, index) => {
      const px = x + index * (cardW + gap), py = y + 25;
      const over = hit("perk", perk.id, perk.name + ". " + perk.description, px, py, cardW, 104);
      iron(px, py, cardW, 104, over ? "#ffe6a6" : "#b7895e");
      if (over) box(px + 4, py + 4, cardW - 8, 96, "#88563937");
      const mark = Object.hasOwn(perk.mods, "armor") || Object.hasOwn(perk.mods, "maxHp") ? "shield" :
        Object.hasOwn(perk.mods, "move") || Object.hasOwn(perk.mods, "speed") ? "move" : "ability";
      icon(mark, px + 28, py + 28, 23, gold);
      label(perk.name, px + 45, py + 28, 22, light, { family: serif, weight: 760, width: cardW - 81 });
      box(px + cardW - 34, py + 14, 21, 25, "#271c18", "#9d734d");
      label(String(index + 1), px + cardW - 23, py + 27, 16, gold, { align: "center" });
      wrapped(perk.description, px + 15, py + 57, cardW - 30, 2, 17, dust, 22);
    });
  }

  function resultField(victory) {
    landscape("result");
    box(0, 0, W, H, gradient(0, 0, W, 0, [[0, "#1b1418e6"], [.44, "#20161bc9"], [1, "#170f1360"]]));
    atmosphere(1.1);
    corners(17, 17, W - 34, H - 34, "#ae8056b0", 25);
    if (view.mode === "skirmish") {
      label("SKIRMISH WAVE " + view.battle.wave + "  /  SEED " + view.battleSeed, 58, 65, 18, gold, { width: 454 });
    } else tracked(view.battle.map.name.toUpperCase(), 58, 65, 18, 2.2, gold);
    label(victory ? "VICTORY" : "DEFEAT", 50, 143, 98, victory ? "#ffe0a6" : "#f2ad96",
      { family: serif, weight: 900, outline: "#261819" });
    knot(266, 214, 396, "#c28e5d");
    const victoryText = {
      rout: "The enemy host has been routed.", hold: "The company held the field.",
      "reach-gate": "A hero made it through the gate.", "protect-banner": "The standard still stands.",
      "kill-captain": "The enemy commander has fallen.", escape: "The survivors reached safety.",
    };
    const reason = victory ? victoryText[view.battle.objective.type] : view.result.reason;
    label(reason, 63, 249, 24, light, { family: serif, width: 450 });
    const milestones = [
      [view.result.turns, "Turns fought"],
      [view.result.survivors + "/6", "Heroes survived"],
      [view.result.defeated, "Enemies defeated"],
    ];
    milestones.forEach(([value, name], index) => {
      const x = 62 + index * 146;
      iron(x, 285, 136, 79, "#8c684d", false);
      label(String(value), x + 68, 312, 31, victory ? gold : "#f7b49a", { align: "center", family: serif, weight: 850 });
      label(name, x + 68, 344, 16, dust, { align: "center" });
    });
    if (view.mode === "skirmish") {
      const mutator = Combat.MUTATORS[view.battle.mutator];
      if (mutator) {
        label(mutator.name, 64, 394, 21, gold, { weight: 800 });
        label(mutator.effect, 64, 419, 17, dust, { width: 449 });
      }
      if (!victory) label("Best wave " + view.bestWave, 64, 450, 20, teal);
    } else if (victory) {
      const entry = Campaign.nextBattle(view.save);
      const next = entry ? "Next battle  /  " + entry.title : "Campaign complete";
      label(next, 64, 401, 20, teal, { weight: 730 });
    } else {
      wrapped("Fallen heroes return with scars. Each scar reduces maximum health by two.", 64, 398, 419, 3, 17, dust, 24);
    }

    const x = 535, y = 57, w = 689;
    iron(x, y, w, 388, "#b68b60");
    tracked(victory ? "BATTLE SPOILS" : "COMPANY REPORT", x + 17, y + 22, 17, 1.6, gold);
    label(view.result.reward ? "+" + view.result.reward + " mission XP per hero" : "Experience earned in battle",
      x + w - 16, y + 22, 17, dust, { align: "right" });
    for (const [index, row] of view.result.rows.entries()) {
      const hero = HERO_BY_ID[row.id];
      const ry = y + 43 + index * 55;
      box(x + 12, ry, w - 24, 48, index % 2 ? "#2c2522" : "#382d28", "#7a59444d");
      portrait({ ...hero, alive: !row.fell }, x + 16, ry + 3, 46, 42);
      label(hero.name, x + 75, ry + 24, 20, light, { family: serif, weight: 760 });
      label(row.fell ? (view.mode === "campaign" ? "Scar earned" : "Fallen") : hero.class, x + 237, ry + 24, 17,
        row.fell ? "#f2ab8c" : dust, { width: 163 });
      label("+" + row.gained + " XP", x + 471, ry + 24, 17, teal, { align: "right" });
      const level = row.promoted ? "Level up  /  Lv " + row.level : "Lv " + row.level;
      label(level, x + w - 25, ry + 24, 17, row.promoted ? gold : dust, { align: "right", weight: row.promoted ? 800 : 650 });
    }
  }

  function drawVictoryScreen() {
    resultField(true);
    const hero = view.mode === "campaign" ? extra.pendingHero : null;
    if (hero) {
      iron(53, 469, 1173, 189, "#b08559");
      perkCards(hero, 70, 501, 1139);
    } else {
      flag(689, 480, 88, 200, .4);
    }
    if (view.mode === "skirmish") {
      button("Retreat to Title", 53, 696, 242, 51, "leave", { size: 20 });
      button("Wave " + view.battle.wave + " cleared — Next Wave", 846, 696, 380, 51, "nextWave", { primary: true, size: 20 });
    } else {
      button("Return to Campaign", 965, 696, 261, 51, "finish", { primary: true, size: 20, enabled: !hero });
    }
  }

  function drawDefeatScreen() {
    resultField(false);
    flag(656, 478, 93, 213, .45);
    button(view.mode === "campaign" ? "Return to Campaign" : "Return to Title", 53, 696, 250, 51, "leave", { size: 20 });
    if (view.mode === "skirmish") button("New Skirmish  /  R", 978, 696, 248, 51, "reroll", { primary: true, size: 20 });
    else button("Retry Battle", 978, 696, 248, 51, "retry", { primary: true, size: 20 });
  }

  function scrim(x, y, w, h) {
    view.buttons.length = 0;
    box(0, 0, W, H, "#120e12dc");
    iron(x, y, w, h, "#c69769");
    corners(x + 9, y + 9, w - 18, h - 18, "#a77c55", 17, 1.3);
  }

  function drawHowToPlay() {
    scrim(173, 77, 934, 646);
    label("Field Manual", 208, 129, 48, light, { family: serif, weight: 820 });
    button("Close  /  Esc", 920, 106, 150, 42, "resume", { size: 17 });
    rule(209, 168, 861);
    const sections = [
      ["move", "Move and spend AP", "Each hero starts with two action points. Moving costs one AP and uses your movement budget. Teal tiles show where you can reach. Dots show movement cost."],
      ["attack", "Check the forecast", "Red corners show basic attack range. Hover an enemy for hit odds, damage and counter risk. Click once to target a foe, then click again or press Enter to strike."],
      ["ability", "Use the company’s abilities", "Press 1 for your basic attack or 2–4 for an ability. Choose a violet tile to cast. Check range, AP cost and cooldowns beside each action."],
      ["banner", "Read the enemy phase", "Badges and dashed arrows show enemy plans. Press T to see where foes can move and strike. Watch the objective for reinforcement turns."],
    ];
    sections.forEach(([mark, title, copy], index) => {
      const x = 209 + (index % 2) * 446, y = 187 + Math.floor(index / 2) * 159;
      iron(x, y, 413, 141, "#846349", false);
      icon(mark, x + 24, y + 25, 23, index < 2 ? teal : gold);
      label(title, x + 44, y + 26, 22, light, { family: serif, weight: 800 });
      wrapped(copy, x + 15, y + 58, 383, 4, 17, dust, 22);
    });
    tracked("CONTROLS", 210, 533, 17, 1.5, gold);
    label("Tab  Next hero     Arrows / WASD  Cursor     Enter  Confirm     Space  End turn", 210, 569, 18, light);
    label("U  Undo move     Esc  Cancel / pause     H  Help     M  Sound     R  Reroll skirmish", 210, 603, 18, light);
    wrapped("F cycles enemy animation speed (1x, 2x, 4x). D cycles difficulty on the title screen.",
      210, 653, 854, 2, 17, teal, 22);
  }

  function drawPause() {
    scrim(401, 250, 478, 293);
    label("Battle Paused", 640, 314, 47, light, { align: "center", family: serif, weight: 820 });
    button("Resume Battle", 457, 359, 366, 53, "resume", { primary: true, size: 22 });
    button(view.mode === "campaign" ? "Leave for Campaign Map" : "Leave for Title", 457, 432, 366, 49, "leave", { size: 20 });
    label("Leaving ends this attempt.", 640, 509, 17, dust, { align: "center" });
  }

  function drawPerkOverlay() {
    scrim(168, 253, 944, 292);
    if (extra.pendingHero) perkCards(extra.pendingHero, 190, 304, 900);
    button("Close  /  Esc", 932, 476, 158, 44, "resume");
  }

  const screenDraw = {
    title: drawTitleScreen, campaign: drawCampaignMapScreen, roster: drawRosterScreen,
    battle: drawBattleScreen, victory: drawVictoryScreen, defeat: drawDefeatScreen,
  };

  function draw(context, state, presentation) {
    g = context;
    view = state;
    time = state.time;
    extra = presentation;
    g.save();
    screenDraw[state.screen]();
    if (state.overlay === "help") drawHowToPlay();
    else if (state.overlay === "pause") drawPause();
    else if (state.overlay === "perks") drawPerkOverlay();
    g.restore();
  }

  ashfall.Render = {
    draw, tileAt, drawTitleScreen, drawCampaignMapScreen, drawRosterScreen,
    drawBattleScreen, drawVictoryScreen, drawDefeatScreen, drawHowToPlay,
  };
})();
