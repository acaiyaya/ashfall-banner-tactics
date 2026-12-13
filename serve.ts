import { realpathSync } from "node:fs";
import { readFile, realpath, stat } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, isAbsolute, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

export const host = "127.0.0.1";
const contentTypes: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".mp3": "audio/mpeg",
  ".woff2": "font/woff2",
  ".wasm": "application/wasm",
};

export function createGameServer() {
  const root = realpathSync(new URL("./game/", import.meta.url));
  return createServer(async (request, response) => {
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("X-Content-Type-Options", "nosniff");
    const fail = (status: number, message: string) => {
      response.writeHead(status, { "Content-Type": "text/plain; charset=utf-8" });
      response.end(request.method === "HEAD" ? undefined : message + "\n");
    };
    if (request.method !== "GET" && request.method !== "HEAD") {
      response.setHeader("Allow", "GET, HEAD");
      return fail(405, "Method not allowed");
    }

    // Check the decoded request before resolving it, including encoded slashes and dots.
    let path: string;
    try {
      path = decodeURIComponent((request.url ?? "/").split("?", 1)[0]);
    } catch {
      return fail(400, "Malformed URL");
    }
    if (!path.startsWith("/") || path.includes("\0") || path.includes("\\") || path.split("/").includes("..")) {
      return fail(403, "Forbidden path");
    }
    try {
      const requested = resolve(root, path === "/" ? "index.html" : "." + path);
      const filename = await realpath(requested);
      const fromRoot = relative(root, filename);
      if (fromRoot === ".." || fromRoot.startsWith(".." + sep) || isAbsolute(fromRoot)) {
        return fail(403, "Forbidden path");
      }
      const file = await stat(filename);
      if (!file.isFile()) return fail(404, "File not found");
      const body = request.method === "GET" ? await readFile(filename) : undefined;
      response.writeHead(200, {
        "Content-Type": contentTypes[extname(requested).toLowerCase()] ?? "application/octet-stream",
        "Content-Length": body?.length ?? file.size,
      });
      response.end(body);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === "ENOENT" || code === "ENOTDIR") return fail(404, "File not found");
      if (code === "EACCES" || code === "EPERM") return fail(403, "Forbidden path");
      return fail(500, "Could not read file");
    }
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { values } = parseArgs({ options: { port: { type: "string", default: "8080" } } });
    const port = Number(values.port);
    if (!/^\d+$/.test(values.port) || port > 65535) throw new Error("--port must be an integer from 0 to 65535");
    const server = createGameServer();
    server.on("error", error => {
      console.error(`serve.ts: ${error.message}`);
      process.exitCode = 1;
    });
    server.listen(port, host, () => {
      const address = server.address();
      if (address && typeof address !== "string") console.log(`ASHFALL BANNER at http://${host}:${address.port}`);
    });
  } catch (error) {
    console.error(`serve.ts: ${(error as Error).message}`);
    process.exitCode = 1;
  }
}
