// Runs after `next build` (npm "postbuild"): fills out/sw.js with the list of
// exported files to precache and a version derived from their contents, so
// every deploy gets a fresh cache and old caches are cleaned up.
import { createHash } from "node:crypto";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";

const OUT = "out";
const SKIP = new Set(["sw.js", "404.html", ".nojekyll"]);
const SKIP_DIRS = new Set(["404", "_not-found"]);

async function walk(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const e of entries) {
    const p = join(dir, e.name);
    if (e.isDirectory()) {
      if (!SKIP_DIRS.has(e.name)) files.push(...(await walk(p)));
    } else files.push(p);
  }
  return files;
}

const files = (await walk(OUT))
  .map((f) => relative(OUT, f).split(sep).join("/"))
  .filter((f) => !SKIP.has(f) && !f.endsWith(".map"))
  .sort();

// Pages are requested as "recipe/" (trailingSlash), not "recipe/index.html": cache them under that URL.
const precache = files.map((f) => (f === "index.html" ? "" : f.endsWith("/index.html") ? f.slice(0, -"index.html".length) : f));

const hash = createHash("sha256");
let bytes = 0;
for (const f of files) {
  const buf = await readFile(join(OUT, f));
  bytes += buf.length;
  hash.update(f).update(buf);
}
const version = hash.digest("hex").slice(0, 12);

const swPath = join(OUT, "sw.js");
let sw = await readFile(swPath, "utf8");
if (!sw.includes("__SW_VERSION__")) throw new Error("sw.js placeholders not found (already processed?)");
sw = sw
  .replace('"__SW_VERSION__"', JSON.stringify(version))
  .replace("/* __SW_PRECACHE__ */ []", JSON.stringify(precache, null, 2));
await writeFile(swPath, sw);

console.log(`[sw] precache: ${files.length} files, ${(bytes / 1024).toFixed(0)} KB, version ${version}`);
