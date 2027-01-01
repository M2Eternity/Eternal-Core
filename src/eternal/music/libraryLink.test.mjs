// Core 4.1.0 (4.0.1 tour, item 32): his own file and a whole album play whichever of the two modules runs first. This
// bundles the real playerEngine.ts, libraryStore.ts and catalog.ts as the built app does (their own import circle and all),
// with everything else empty, in both orders, and presses play. In 4.0.1 the built app ran the library first, and the
// player's own first lines emptied the link again.
// Run with: node --test src/eternal/music/libraryLink.test.mjs
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import test from "node:test";
import { build } from "vite";

const HERE = fileURLToPath(new URL(".", import.meta.url));
const REAL = new Set(["playerEngine", "libraryStore", "libraryLink", "catalog", "item", "highlight", "queueOps", "skipMerge", "skipQueue", "oneList",
  "skipFade", "upNextPlaylist", "pipFollow", "ytmItem", "musicLibrary"]);
const LOCAL_PLAYER = `
  export const started = []; export const startTrack = (tracks, at) => started.push([tracks.map((track) => track.path), at]);
  export const useMusic = { getState: () => ({ queue: [], index: -1 }), subscribe: () => () => {}, setState: () => {} };`;

/** Everything but the files under test answers nothing. `circle`: the player's own imports lead round to the library, as
 *  they do in the whole app, so the library's lines run before the player's. */
const only = (entry, circle) => ({
  name: "only-the-player-and-the-library",
  enforce: "pre",
  resolveId(source, importer) {
    if (!importer) return "\0entry";
    if (source.startsWith("\0") || /^zustand|^react/.test(source) || importer?.includes("node_modules")) return null;
    const name = basename(source).replace(/\.ts$/, "");
    if (source === "../../music" || source === "started") return "\0local-player";
    if (REAL.has(name)) return join(HERE, name === "musicLibrary" ? "../../musicLibrary.ts" : `${name}.ts`);
    return `\0empty:${name}`;
  },
  load(id) {
    if (id === "\0entry") return entry;
    const local = id === "\0local-player";
    if (!local && !id.startsWith("\0empty:")) return null;
    const names = [...wanted.get(local ? "music" : id.slice(7)) ?? []].filter((name) => !local || !/^(startTrack|useMusic)$/.test(name));
    // A name the code asks for and this doesn't give is an empty function that answers an empty store.
    return { code: `${circle && id === "\0empty:problem" ? 'import "libraryStore";' : ""}const none = new Proxy(function () {}, { get: (_, key) => key === "then" || typeof key === "symbol" ? undefined : key === "getState" ? () => ({}) : none, apply: () => undefined });
      ${local ? LOCAL_PLAYER : ""}
      export { ${names.map((name) => `none as ${name}`).join(", ")} };`, moduleSideEffects: true };
  },
});

/** Which names are imported from each empty file (read from the real files' own import lines). */
const wanted = new Map();
async function readImports() {
  const { readFileSync } = await import("node:fs");
  for (const name of REAL) {
    const text = readFileSync(join(HERE, name === "musicLibrary" ? "../../musicLibrary.ts" : `${name}.ts`), "utf8");
    for (const [, names, source] of text.matchAll(/^import (?!type)\{([^}]*)\} from "([^"]+)"/gm)) {
      const list = wanted.get(basename(source).replace(/\.ts$/, "")) ?? new Set();
      for (const one of names.split(",")) { const plain = one.trim().split(/\s+as\s+/)[0]; if (plain && !plain.startsWith("type ")) list.add(plain); }
      wanted.set(basename(source).replace(/\.ts$/, ""), list);
    }
  }
}

async function played(circle) {
  await readImports();
  const entry = `import * as one from "playerEngine"; import * as two from "libraryStore";
    import { started } from "started"; import { useMusicCatalog } from "catalog";
    export const all = { ...one, ...two }; export { started, useMusicCatalog };`;
  const out = mkdtempSync(join(tmpdir(), "core-library-link-"));
  try {
    await build({ configFile: false, logLevel: "error", root: HERE, plugins: [only(entry, circle)],
      build: { outDir: out, target: "chrome120", minify: false, lib: { entry: "entry", formats: ["es"], fileName: () => "played.mjs" } } });
    const { all, started, useMusicCatalog } = await import(pathToFileURL(join(out, "played.mjs")).href);
    const track = (at) => ({ path: `D:\\Music\\Paper Harbor\\0${at}.flac`, title: `Song ${at}`, artist: "Paper Harbor", album: "Low Tide" });
    const tracks = [track(1), track(2), track(3)];
    const song = (one) => ({ key: `pc:song:${one.path}`, kind: "song", source: "pc", title: one.title, paths: [one.path] });
    useMusicCatalog.setState({ state: "ready", tracks, local: { songs: tracks.map(song), artists: [], playlists: [],
      albums: [{ key: "pc:album:low-tide", kind: "album", source: "pc", title: "Low Tide", subtitle: "Paper Harbor", tracks }] } });
    const item = (one) => ({ key: `file:song:${one.path}`, kind: "song", source: "file", id: one.path, title: one.title });
    assert.equal(await all.playerActions.playQueue(tracks.map(item), 1), true, "a file plays");
    assert.equal(await all.playerActions.playQueue([{ key: "file:album:low-tide", kind: "album", source: "file", id: "low-tide", title: "Low Tide" }], 0), true, "an album plays");
    assert.deepEqual(started, [[tracks.map((one) => one.path), 1], [tracks.map((one) => one.path), 0]]);
  } finally { rmSync(out, { recursive: true, force: true }); }
}

test("a file and an album play when the library runs first (the built app's order)", () => played(true));
test("and when the player runs first", () => played(false));
