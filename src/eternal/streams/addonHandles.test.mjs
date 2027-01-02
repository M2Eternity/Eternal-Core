// Core 4.1.1 (his 4.1.0 tour): with the library at Nuvio, Stremio's add-ons come as "nuvio:1" and so on. stremio.ts read those as web
// addresses, so none of the six loaded and every film said "No compatible streams found". The real file runs here.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import test from "node:test";
import { runInNewContext } from "node:vm";

const source = readFileSync(new URL("../../stremio.ts", import.meta.url), "utf8").replace(/\r\n/g, "\n");
function load() {
  const asked = [], web = [];
  const script = stripTypeScriptTypes(source.replace(/^import .*$/gm, "").replace(/^export /gm, ""));
  const api = runInNewContext(`${script}\n({ getManifest, cachedPublicManifest })`, {
    URL, URLSearchParams, Promise, Map, Set, Date, console, setTimeout, clearTimeout, performance,
    stremioMock: undefined, useServiceLinks: { getState: () => ({}) },
    stremioResource: async (...args) => { asked.push(args); return { id: "one", name: "One" }; },
    publicJson: async (url) => { web.push(url); return { id: "web", name: "Web" }; },
  });
  return { api, asked, web };
}

test("an add-on beside Nuvio is asked by its handle, as Stremio's is, and never as a web address", async () => {
  const { api, asked, web } = load();
  assert.equal((await api.getManifest("nuvio:1")).name, "One");
  assert.equal((await api.getManifest("account:1")).name, "One");
  assert.deepEqual(asked.map(([handle, resource]) => [handle, resource]), [["nuvio:1", "manifest"], ["account:1", "manifest"]]);
  assert.deepEqual(web, []);
  assert.equal((await api.getManifest("https://addon.example/manifest.json")).name, "Web");
  assert.equal(web.length, 1);
});
