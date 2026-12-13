import { execFile } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { createGameServer, host } from "../serve.ts";

const run = promisify(execFile);
const root = fileURLToPath(new URL("../", import.meta.url));
const targetBytes = 250 * 1024;
const qualities = [88, 84, 80, 76, 72, 68, 64, 60];
const pillow = "from PIL import Image; import sys; " +
  "Image.open(sys.argv[1]).convert('RGB').save(sys.argv[2], quality=int(sys.argv[3]), optimize=True)";

async function available(command, args) {
  try {
    await run(command, args, { timeout: 5000 });
    return true;
  } catch {
    return false;
  }
}

async function findChrome() {
  const override = process.env.CHROME_BIN;
  const candidates = override ? [override] : [join(homedir(), ".local/bin/google-chrome"), "google-chrome", "chromium"];
  for (const command of candidates) {
    if (await available(command, ["--version"])) return command;
  }
  if (override) throw new Error(`CHROME_BIN could not run Chrome: ${override}`);
  throw new Error("Chrome or Chromium is required. Set CHROME_BIN to its executable if it is outside PATH.");
}

async function findConverter() {
  for (const command of ["convert", "magick"]) {
    if (await available(command, ["-version"])) {
      return {
        command,
        args: (png, jpeg, quality) => [png, "-strip", "-sampling-factor", "4:2:0", "-quality", String(quality), jpeg],
      };
    }
  }
  if (await available("ffmpeg", ["-version"])) {
    return {
      command: "ffmpeg",
      args(png, jpeg, quality) {
        // The MJPEG encoder uses a quantizer scale where smaller values give higher quality.
        const quantizer = 2 + Math.round((100 - quality) * 29 / 100);
        return ["-hide_banner", "-loglevel", "error", "-y", "-i", png, "-frames:v", "1",
          "-q:v", String(quantizer), "-threads", "1", "-update", "1", jpeg];
      },
    };
  }
  if (await available("python3", ["-c", "from PIL import Image"])) {
    return { command: "python3", label: "Python Pillow", args: (png, jpeg, quality) => ["-c", pillow, png, jpeg, String(quality)] };
  }
  throw new Error("JPEG conversion requires ImageMagick (convert or magick), FFmpeg, or Python Pillow.");
}

function jpegDimensions(bytes) {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) {
    throw new Error("Output does not start with JPEG magic bytes.");
  }
  let offset = 2;
  while (offset < bytes.length && bytes[offset++] === 0xff) {
    while (bytes[offset] === 0xff) offset++;
    const marker = bytes[offset++];
    if (marker === 0xda || marker === 0xd9 || offset + 2 > bytes.length) break;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    const length = bytes.readUInt16BE(offset);
    if (length < 2 || offset + length > bytes.length) break;
    const isFrame = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
    if (isFrame && length >= 8) {
      return { width: bytes.readUInt16BE(offset + 5), height: bytes.readUInt16BE(offset + 3) };
    }
    offset += length;
  }
  throw new Error("JPEG has no valid start-of-frame segment.");
}

async function capture(shot, url, temporary, chrome, converter) {
  const png = join(temporary, "capture.png");
  const jpeg = join(temporary, "capture.jpg");
  await rm(png, { force: true });
  await run(chrome, [
    "--headless=new", "--no-sandbox", "--disable-gpu", "--hide-scrollbars", "--no-first-run",
    "--window-size=1280,800", "--force-device-scale-factor=1", "--virtual-time-budget=4000",
    `--user-data-dir=${join(temporary, "chrome-profile")}`, `--screenshot=${png}`, url + shot.query,
  ], { timeout: 30000 });
  for (const quality of qualities) {
    await rm(jpeg, { force: true });
    await run(converter.command, converter.args(png, jpeg, quality), { timeout: 30000 });
    const bytes = await readFile(jpeg);
    const { width, height } = jpegDimensions(bytes);
    if (Math.max(width, height) > 1280 || Math.min(width, height) < 480) {
      throw new Error(`Image dimensions ${width}x${height} fall outside the required range.`);
    }
    if (bytes.length <= targetBytes) return { name: shot.name, bytes, width, height };
  }
  throw new Error(`Could not compress the JPEG to ${targetBytes} bytes at qualities 88 through 60.`);
}

async function main() {
  const shots = JSON.parse(await readFile(join(root, "shots.json"), "utf8"));
  if (!Array.isArray(shots) || !shots.length ||
      !shots.every(shot => typeof shot?.name === "string" && /^[\w][\w.-]*\.jpg$/.test(shot.name) &&
        typeof shot.query === "string" && shot.query.startsWith("?")) ||
      new Set(shots.map(shot => shot.name)).size !== shots.length) {
    throw new Error("shots.json must contain unique JPEG filenames and query strings beginning with ?.");
  }
  const [chrome, converter] = await Promise.all([findChrome(), findConverter()]);
  console.log(`Chrome: ${chrome}`);
  console.log(`JPEG converter: ${converter.label ?? converter.command}`);
  const server = createGameServer();
  const temporary = await mkdtemp(join(tmpdir(), "ashfall-shots-"));
  try {
    await once(server.listen(0, host), "listening");
    const url = `http://${host}:${server.address().port}/`;
    const images = [];
    for (const shot of shots) {
      try {
        images.push(await capture(shot, url, temporary, chrome, converter));
      } catch (error) {
        throw new Error(`${shot.name}: ${error.message}`);
      }
    }
    const directory = join(root, "screenshots");
    await mkdir(directory, { recursive: true });
    for (const { name, bytes, width, height } of images) {
      await writeFile(join(directory, name), bytes);
      console.log(`${name}  ${bytes.length} bytes  ${width}x${height}`);
    }
  } finally {
    await new Promise(resolve => server.close(resolve));
    await rm(temporary, { recursive: true, force: true });
  }
}

main().catch(error => {
  console.error(`Screenshot capture failed: ${error.message}`);
  process.exitCode = 1;
});
