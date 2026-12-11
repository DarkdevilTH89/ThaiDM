#!/usr/bin/env node
/**
 * Validates and packages the Firefox-only extension in `extension-firefox/` into
 *   dist/thaidm-firefox-<version>.xpi  (unsigned — submit to AMO or load as a temporary add-on)
 *
 * Zero dependencies. For Mozilla's own linter run:  npx web-ext lint -s extension-firefox
 */

import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const extDir = path.join(rootDir, "extension-firefox");
const distDir = path.join(rootDir, "dist");

function fail(msg) {
  console.error(`[package-firefox] ERROR: ${msg}`);
  process.exit(1);
}

// ---------------------------------------------------------------- validation
const manifest = (() => {
  try {
    return JSON.parse(fs.readFileSync(path.join(extDir, "manifest.json"), "utf8"));
  } catch (err) {
    fail(`Cannot read extension-firefox/manifest.json: ${err.message}`);
  }
})();

if (manifest.manifest_version !== 3) fail("manifest_version must be 3");
if (manifest.background?.service_worker) fail("Firefox uses background.scripts (event page), not service_worker");
if (!manifest.background?.scripts?.length) fail("background.scripts is required");

const gecko = manifest.browser_specific_settings?.gecko;
if (!gecko?.id) fail("browser_specific_settings.gecko.id is required for AMO");
if (!gecko?.data_collection_permissions?.required) fail("gecko.data_collection_permissions is required for new AMO listings");

for (const perm of ["downloads", "menus", "storage", "tabs", "webRequest", "webRequestBlocking"]) {
  if (!manifest.permissions?.includes(perm)) fail(`Missing permission: ${perm}`);
}
if (!manifest.host_permissions?.includes("<all_urls>")) fail('host_permissions must include "<all_urls>"');

const referenced = new Set([
  ...manifest.background.scripts,
  manifest.action?.default_popup,
  manifest.options_ui?.page,
  ...Object.values(manifest.icons || {}),
  ...Object.values(manifest.action?.default_icon || {}),
  ...(manifest.content_scripts || []).flatMap((cs) => [...(cs.js || []), ...(cs.css || [])]),
].filter(Boolean));

for (const rel of referenced) {
  if (!fs.existsSync(path.join(extDir, rel))) fail(`Referenced file missing: extension-firefox/${rel}`);
}

// Check every <script src> / <link href> in HTML pages resolves.
for (const htmlRel of [manifest.action?.default_popup, manifest.options_ui?.page].filter(Boolean)) {
  const htmlPath = path.join(extDir, htmlRel);
  const html = fs.readFileSync(htmlPath, "utf8");
  for (const [, ref] of html.matchAll(/(?:src|href)="([^"#:]+)"/g)) {
    if (!fs.existsSync(path.resolve(path.dirname(htmlPath), ref))) fail(`${htmlRel} references missing file ${ref}`);
  }
}

function collectFiles(dir, base = "") {
  const out = [];
  for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
    if (d.name.startsWith(".") || d.name.endsWith(".zip") || d.name.endsWith(".xpi")) continue;
    const full = path.join(dir, d.name);
    const rel = base ? `${base}/${d.name}` : d.name;
    if (d.isDirectory()) out.push(...collectFiles(full, rel));
    else if (d.isFile()) out.push({ name: rel, full });
  }
  return out;
}

const files = collectFiles(extDir);
for (const f of files.filter((f) => f.name.endsWith(".js"))) {
  execFileSync(process.execPath, ["--check", f.full], { stdio: "inherit" });
}
console.log(`[package-firefox] OK: manifest and ${files.length} files validated.`);

// ---------------------------------------------------------------- zip writer
const CRC_TABLE = new Uint32Array(256).map((_, i) => {
  let c = i;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

function buildZip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const { name, data } of entries) {
    const nameBuf = Buffer.from(name, "utf8");
    const comp = zlib.deflateRawSync(data, { level: 9 });
    const crc = crc32(data);

    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(0x0800, 6);
    lh.writeUInt16LE(8, 8);
    lh.writeUInt16LE(0, 10);
    lh.writeUInt16LE(0x5421, 12);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(comp.length, 18);
    lh.writeUInt32LE(data.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26);
    locals.push(lh, nameBuf, comp);

    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(0x0800, 8);
    ch.writeUInt16LE(8, 10);
    ch.writeUInt16LE(0, 12);
    ch.writeUInt16LE(0x5421, 14);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(comp.length, 20);
    ch.writeUInt32LE(data.length, 24);
    ch.writeUInt16LE(nameBuf.length, 28);
    ch.writeUInt32LE(offset, 42);
    centrals.push(ch, nameBuf);
    offset += lh.length + nameBuf.length + comp.length;
  }
  const cd = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, eocd]);
}

// manifest.json first, as Mozilla recommends.
files.sort((a, b) => (a.name === "manifest.json" ? -1 : b.name === "manifest.json" ? 1 : a.name.localeCompare(b.name)));

fs.mkdirSync(distDir, { recursive: true });
const outPath = path.join(distDir, `thaidm-firefox-${manifest.version}.xpi`);
fs.writeFileSync(outPath, buildZip(files.map((f) => ({ name: f.name, data: fs.readFileSync(f.full) }))));
console.log(`[package-firefox] Created: ${outPath}`);
