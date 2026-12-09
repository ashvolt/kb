#!/usr/bin/env node
// Pack every package into ./packs and check the tarballs before anyone installs them:
// workspace versions resolved, entry points and runtime assets present, engines declared.
// Offline: nothing is published or downloaded.
//
//   pnpm pack:all                 (after pnpm build)
//   npm i -g ./packs/*.tgz        install kbx from the tarballs
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import { gunzipSync } from "node:zlib";

const root = path.resolve(import.meta.dirname, "..");
const out = path.join(root, "packs");
rmSync(out, { recursive: true, force: true });
mkdirSync(out);

const dirs = readdirSync(path.join(root, "packages")).map((d) => path.join(root, "packages", d));
const versions = new Map(dirs.map((d) => JSON.parse(readFileSync(path.join(d, "package.json"), "utf8"))).map((p) => [p.name, p.version]));
const problems = [];
const rows = [];

for (const dir of dirs) {
  const pnpm = process.platform === "win32" ? "pnpm.cmd" : "pnpm";
  const raw = execFileSync(pnpm, ["pack", "--json", "--pack-destination", out], { cwd: dir, encoding: "utf8", shell: process.platform === "win32" });
  const { name, filename } = JSON.parse(raw.slice(raw.indexOf("{")));
  const files = untar(gunzipSync(readFileSync(filename)));
  const manifest = JSON.parse(files.get("package/package.json"));
  const has = (p) => files.has(`package/${p.replace(/^\.\//, "")}`);
  const bad = (m) => problems.push(`${name}: ${m}`);

  for (const [dep, spec] of Object.entries({ ...manifest.dependencies, ...manifest.peerDependencies })) {
    if (/^(workspace:|file:|link:)|^latest$|^\*$/.test(spec)) bad(`dependency ${dep}@${spec} cannot be installed from a registry`);
    if (versions.has(dep) && spec !== versions.get(dep)) bad(`dependency ${dep}@${spec}, but the workspace has ${versions.get(dep)}`);
  }
  for (const entry of [manifest.main, manifest.types, ...Object.values(manifest.bin ?? {})].filter(Boolean)) if (!has(entry)) bad(`${entry} is not in the package (built?)`);
  for (const bin of Object.values(manifest.bin ?? {})) if (has(bin) && !files.get(`package/${bin.replace(/^\.\//, "")}`).startsWith("#!")) bad(`${bin} has no #! line`);
  if (!manifest.engines?.node) bad("no engines.node");
  if (!manifest.license) bad("no license");
  // assets read at runtime, outside dist/*.js
  if (name === "@kbx/docs" && ![...files.keys()].some((f) => f.startsWith("package/templates/"))) bad("templates/ missing");
  if (name === "@kbx/docs" && ![...files.keys()].some((f) => f.startsWith("package/layouts/sdlc/"))) bad("layouts/ missing");
  if (name === "@kbx/studio" && !has("dist/web/index.html")) bad("dist/web missing (pnpm build builds the web app)");
  if ([...files.keys()].some((f) => /\/(test|src)\/|\.tsbuildinfo$/.test(f))) bad("ships sources, tests or build info");

  rows.push([name, manifest.version, files.size, statSync(filename).size]);
}

const kb = (n) => `${(n / 1024).toFixed(0)} kB`;
for (const [name, version, n, size] of rows) console.log(`${name.padEnd(16)} ${version.padEnd(8)} ${String(n).padStart(4)} files ${kb(size).padStart(9)}`);
if (problems.length) {
  console.error(`\n${problems.length} problem(s):\n${problems.map((p) => `  ✗ ${p}`).join("\n")}`);
  process.exit(1);
}
console.log(`\n✓ ${rows.length} packages in ${path.relative(process.cwd(), out) || "."}. Install: npm i -g ./packs/*.tgz`);

/** Minimal ustar reader: path → content (utf8) for regular files. */
function untar(buf) {
  const files = new Map();
  for (let off = 0; off + 512 <= buf.length; ) {
    const h = buf.subarray(off, off + 512);
    if (h.every((b) => b === 0)) break;
    const str = (a, b) => h.subarray(a, b).toString("utf8").replace(/\0.*$/s, "");
    const name = (str(345, 500) ? `${str(345, 500)}/` : "") + str(0, 100);
    const size = parseInt(str(124, 136).trim() || "0", 8);
    const type = str(156, 157) || "0";
    if (type === "0") files.set(name, buf.subarray(off + 512, off + 512 + size).toString("utf8"));
    off += 512 + Math.ceil(size / 512) * 512;
  }
  return files;
}
