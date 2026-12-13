// ASHFALL BANNER is an offline turn-based tactics game about escorting a company
// through a realm falling to ash. Package its playable files and battle renders.
import {
  closeSync, cpSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync,
  readSync, realpathSync, renameSync, rmSync, writeFileSync,
} from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { buildDossier, DossierError, INDEX_HTML_MAX_BYTES, readGameTree } from "./vendor/makefun-game.ts";

const source = fileURLToPath(new URL(".", import.meta.url));
const output = resolve(process.env.MAKEFUN_OUTPUT_DIR ?? "/output");
const caps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};
const pngMagic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const jpegMagic = Buffer.from([0xff, 0xd8, 0xff]);

function imageFormat(path: string) {
  const fd = openSync(path, "r");
  try {
    const header = Buffer.alloc(pngMagic.length);
    const size = readSync(fd, header, 0, header.length, 0);
    if (size >= pngMagic.length && header.equals(pngMagic)) return "PNG";
    if (size >= jpegMagic.length && header.subarray(0, jpegMagic.length).equals(jpegMagic)) return "JPEG";
    return "invalid format (expected PNG or JPEG)";
  } finally {
    closeSync(fd);
  }
}

function reportGame() {
  const root = join(source, "game");
  if (!lstatSync(root, { throwIfNoEntry: false })?.isDirectory()) {
    console.error("  game/ is missing or is not a directory.");
    return;
  }
  let count = 0;
  let bytes = 0;
  let indexBytes: number | undefined;
  const pending = [""];
  while (pending.length) {
    const directory = pending.pop()!;
    for (const name of readdirSync(join(root, directory)).sort()) {
      const path = directory ? directory + "/" + name : name;
      const stat = lstatSync(join(root, path));
      count++;
      const pathBytes = Buffer.byteLength(path);
      if (pathBytes > caps.game_path_max_bytes) {
        console.error(`  game/${path}: ${pathBytes} path bytes exceed ${caps.game_path_max_bytes}.`);
      }
      if (stat.isDirectory()) pending.push(path);
      else if (stat.isFile()) {
        bytes += stat.size;
        if (path === "index.html") indexBytes = stat.size;
      } else {
        console.error(`  game/${path}: symbolic links and special files are refused.`);
      }
    }
  }
  console.error(`  game/ entries: ${count} / ${caps.game_max_files}${count > caps.game_max_files ? " (over cap)" : ""}`);
  console.error(`  game/ file bytes: ${bytes} / ${caps.game_max_bytes}${bytes > caps.game_max_bytes ? " (over cap)" : ""}`);
  console.error(indexBytes === undefined ? "  game/index.html: missing regular file" :
    `  game/index.html: ${indexBytes} / ${INDEX_HTML_MAX_BYTES} bytes${indexBytes > INDEX_HTML_MAX_BYTES ? " (over cap)" : ""}`);
}

function reportScreenshots() {
  const root = join(source, "screenshots");
  const stat = lstatSync(root, { throwIfNoEntry: false });
  if (stat && !stat.isDirectory()) {
    console.error("  screenshots/ is not a directory.");
    return;
  }
  const names = stat ? readdirSync(root, { withFileTypes: true })
    .filter(entry => entry.isFile() && !entry.name.startsWith(".")).map(entry => entry.name).sort() : [];
  const countStatus = names.length > caps.screenshots.max ? " (over cap)" : names.length === 0 ? " (no images)" : "";
  console.error(`  screenshots/ images: ${names.length} / ${caps.screenshots.max}${countStatus}`);
  for (const name of names) {
    const path = join(root, name);
    const bytes = lstatSync(path).size;
    const sizeStatus = bytes > caps.screenshots.max_bytes ? " (over cap)" : "";
    const nameStatus = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/.test(name) ? "" : "; invalid dossier name";
    console.error(`  screenshots/${name}: ${bytes} / ${caps.screenshots.max_bytes} bytes${sizeStatus}; ${imageFormat(path)}${nameStatus}`);
  }
}

function contains(root: string, path: string) {
  const distance = relative(root, path);
  return distance !== ".." && !distance.startsWith(".." + sep) && !isAbsolute(distance);
}

function checkDestination(directory: string) {
  for (const name of ["game", "screenshots"]) {
    const original = join(source, name);
    if (contains(original, directory) || contains(join(directory, name), source)) {
      throw new Error("MAKEFUN_OUTPUT_DIR overlaps the source files.");
    }
  }
  if (relative(source, directory) === "") throw new Error("MAKEFUN_OUTPUT_DIR points to the repository root.");
}

function publish(stage: string, directory: string) {
  const backup = join(stage, "previous");
  mkdirSync(backup);
  const saved: string[] = [];
  const installed: string[] = [];
  try {
    for (const name of ["game", "screenshots", "dossier.json"]) {
      const target = join(directory, name);
      if (lstatSync(target, { throwIfNoEntry: false })) {
        renameSync(target, join(backup, name));
        saved.push(name);
      }
      renameSync(join(stage, name), target);
      installed.push(name);
    }
  } catch (error) {
    for (const name of installed.reverse()) renameSync(join(directory, name), join(stage, name));
    for (const name of saved.reverse()) renameSync(join(backup, name), join(directory, name));
    throw error;
  }
}

function packageGame() {
  checkDestination(output);
  readGameTree(join(source, "game"), caps);
  mkdirSync(output, { recursive: true });
  const directory = realpathSync(output);
  checkDestination(directory);
  const stage = mkdtempSync(join(directory, ".ashfall-"));
  let published = false;
  try {
    cpSync(join(source, "game"), join(stage, "game"), { recursive: true, verbatimSymlinks: true });
    const screenshots = join(source, "screenshots");
    if (lstatSync(screenshots, { throwIfNoEntry: false })) {
      cpSync(screenshots, join(stage, "screenshots"), { recursive: true, verbatimSymlinks: true });
    } else {
      mkdirSync(join(stage, "screenshots"));
    }
    writeFileSync(join(stage, "dossier.json"), buildDossier(stage, caps));
    publish(stage, directory);
    published = true;
    console.log(`Packaged ASHFALL BANNER in ${directory}`);
  } finally {
    const backup = join(stage, "previous");
    if (!published && lstatSync(backup, { throwIfNoEntry: false }) && readdirSync(backup).length) {
      console.error(`Previous output is available for recovery in ${backup}`);
    } else {
      rmSync(stage, { recursive: true, force: true });
    }
  }
}

try {
  packageGame();
} catch (error) {
  process.exitCode = 1;
  if (error instanceof DossierError) {
    console.error(`ASHFALL BANNER dossier refused${error.limit ? " (" + error.limit + ")" : ""}: ${error.message}`);
    for (const report of [reportGame, reportScreenshots]) {
      try {
        report();
      } catch (diagnosticError) {
        console.error(`  Could not finish inspecting input: ${(diagnosticError as Error).message}`);
      }
    }
  } else {
    console.error(`Could not package ASHFALL BANNER: ${(error as Error).message}`);
  }
}
