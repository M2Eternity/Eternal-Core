// Throwaway: sizes of a built page (dist with .vite/manifest.json): node page.mjs <dist> <out.json>
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
const [dist, out] = process.argv.slice(2);
const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]);
const size = new Map(walk(dist).filter((f) => !f.includes(".vite")).map((f) => { const b = readFileSync(f); return [f.slice(dist.length + 1).replaceAll("\\", "/"), { raw: b.length, gz: /\.(js|css|html|svg|json)$/.test(f) ? gzipSync(b, { level: 9 }).length : b.length }]; }));
const manifest = JSON.parse(readFileSync(join(dist, ".vite/manifest.json"), "utf8"));
const sum = (names) => { let raw = 0, gz = 0; for (const n of names) { raw += size.get(n)?.raw ?? 0; gz += size.get(n)?.gz ?? 0; } return { count: names.length, raw, gz }; };
const closure = (keys) => { const seen = new Set(), files = new Set(); const visit = (k) => { if (seen.has(k) || !manifest[k]) return; seen.add(k); files.add(manifest[k].file); (manifest[k].css ?? []).forEach((c) => files.add(c)); (manifest[k].imports ?? []).forEach(visit); }; keys.forEach(visit); return [...files]; };
const entry = Object.keys(manifest).find((k) => manifest[k].isEntry);
const ext = (re) => [...size.keys()].filter((n) => re.test(n));
const start = closure([entry]);
const eternalKey = Object.keys(manifest).find((k) => /src\/eternal\/index\.tsx?$/.test(k));
const withCore = closure([entry, eternalKey].filter(Boolean));
const type = (l, re) => l.filter((n) => re.test(n));
const result = {
  js: sum(ext(/\.m?js$/)), css: sum(ext(/\.css$/)), all: sum([...size.keys()]),
  other: Object.fromEntries(["svg", "png", "webp", "jpg", "woff2", "ogg", "mp3", "wav", "json", "wasm", "mp4", "webm"].map((e) => [e, sum(ext(new RegExp(`\\.${e}$`)))])),
  entry: { file: manifest[entry].file, ...size.get(manifest[entry].file) },
  start_js: sum(type(start, /js$/)), start_css: sum(type(start, /css$/)),
  start_with_core_js: sum(type(withCore, /js$/)), start_with_core_css: sum(type(withCore, /css$/)), core_index: eternalKey ?? "in the entry",
  biggest_js: ext(/\.m?js$/).map((n) => [n, size.get(n).raw, size.get(n).gz]).sort((a, b) => b[1] - a[1]).slice(0, 20),
  files: [...size.entries()].map(([n, s]) => [n, s.raw]),
};
writeFileSync(out, JSON.stringify(result));
console.log(JSON.stringify({ ...result, files: undefined }, null, 1));
