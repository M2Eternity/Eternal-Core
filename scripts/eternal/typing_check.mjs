// Core 4.1.1 (his 4.1.0 tour: "Search does not work, can't type in anything as half the letters don't work").
// Opens the built page in a real browser, opens Search with Y on a pretend controller and presses every key of its keyboard with
// the D-pad and A, as he would. Each key must arrive in the field, once. Then X must delete, and a held X keep deleting.
//
//   npx vite build
//   node scripts/eternal/typing_check.mjs [--dist dist] [--browser <chrome or msedge>]
//
// Node 22 and an installed Chromium or Edge, nothing else. Ends within 90 s.
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { extname, join, resolve, sep } from "node:path";

const arg = (name, fallback) => { const at = process.argv.indexOf(`--${name}`); return at > 0 ? process.argv[at + 1] : fallback; };
const dist = resolve(arg("dist", "dist"));
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const A = 0, X = 2, Y = 3, UP = 12, DOWN = 13, LEFT = 14, RIGHT = 15;
const problems = [];
let browser, profile, server, page;

function browserPath() {
  const given = arg("browser", process.env.CHROME_PATH);
  if (given) return given;
  const roots = [process.env["ProgramFiles(x86)"], process.env.ProgramFiles, process.env.LOCALAPPDATA].filter(Boolean);
  const found = [...roots.flatMap((root) => [join(root, "Microsoft/Edge/Application/msedge.exe"), join(root, "Google/Chrome/Application/chrome.exe")]),
    "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/microsoft-edge"].find((path) => existsSync(path));
  if (!found) throw new Error("No Edge or Chrome found; give one with --browser");
  return found;
}
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".wasm": "application/wasm" };
function serve() {
  const made = createServer((request, response) => {
    const path = resolve(join(dist, decodeURIComponent(new URL(request.url, "http://x").pathname)));
    const file = path === dist ? join(dist, "index.html") : path;
    if (!file.startsWith(dist + sep) || !existsSync(file)) { response.writeHead(404); response.end(); return; }
    response.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" });
    response.end(readFileSync(file));
  });
  return new Promise((done) => made.listen(0, "127.0.0.1", () => done(made)));
}
function connect(url) {
  const socket = new WebSocket(url), waiting = new Map(), heard = new Map();
  let id = 0;
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (message.id) { const { done, fail } = waiting.get(message.id) ?? {}; waiting.delete(message.id); if (message.error) fail?.(new Error(message.error.message)); else done?.(message.result); }
    else heard.get(message.method)?.(message.params);
  };
  return new Promise((ready, fail) => {
    socket.onerror = () => fail(new Error("the browser closed the connection"));
    socket.onopen = () => ready({ on: (method, run) => heard.set(method, run), close: () => socket.close(),
      send: (method, params = {}) => new Promise((done, broke) => { waiting.set(++id, { done, fail: broke }); socket.send(JSON.stringify({ id, method, params })); }) });
  });
}
const IN_PAGE = `(() => {
  try { localStorage.setItem("aster.setupDone", "1"); } catch {}
  const button = () => ({ pressed: false, touched: false, value: 0 });
  const pad = { id: "Xbox Wireless Controller (XInput STANDARD GAMEPAD)", index: 0, connected: true, mapping: "standard", axes: [0, 0, 0, 0], timestamp: 1, buttons: Array.from({ length: 17 }, button), vibrationActuator: null };
  navigator.getGamepads = () => [pad, null, null, null];
  addEventListener("load", () => dispatchEvent(Object.assign(new Event("gamepadconnected"), { gamepad: pad })));
  const frames = (count) => new Promise((done) => { const next = () => count-- > 0 ? requestAnimationFrame(next) : done(); next(); });
  const pause = (ms) => Promise.all([frames(3), new Promise((done) => setTimeout(done, ms))]);
  const press = (index, down) => { const b = button(); if (down) { b.pressed = b.touched = true; b.value = 1; } pad.buttons[index] = b; pad.timestamp = performance.now(); };
  window.__tap = async (index, ms) => { press(index, true); await pause(ms); press(index, false); await pause(30); };
  window.__field = () => document.querySelector(".core-search input")?.value ?? null;
  window.__guide = () => !!document.querySelector(".first-guide");
  window.__home = () => !!document.querySelector(".app.view-home .bg-layer");
  window.__keys = () => [...document.querySelectorAll(".core-search ~ * .osk-row, .osk .osk-row")].filter((row) => !row.classList.contains("osk-actions")).map((row) => [...row.querySelectorAll(":scope > .osk-key")].map((key) => key.textContent));
  window.__on = () => document.querySelector(".osk .osk-key.is-focused .osk-label")?.textContent ?? document.querySelector(".osk .osk-key.is-focused")?.dataset.action ?? null;
})()`;
const evaluate = async (expression) => (await page.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })).result.value;
const tap = (index, ms = 50) => evaluate(`__tap(${index}, ${ms})`);
async function guideAway(rounds = 50) { for (let gone = 0, i = 0; gone < 4 && i < rounds; i++) { if (await evaluate("__guide()")) { gone = 0; await tap(A); } else gone++; await wait(150); } }

async function main() {
  if (!existsSync(join(dist, "index.html"))) throw new Error(`${dist} has no page; run "npx vite build" first`);
  server = await serve();
  profile = mkdtempSync(join(tmpdir(), "core-typing-"));
  browser = spawn(browserPath(), ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--window-size=1280,720", "--hide-scrollbars", "--no-first-run",
    "--no-default-browser-check", "--disable-extensions", "--mute-audio", ...process.platform === "linux" ? ["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"] : [], "about:blank"], { stdio: "ignore" });
  let port;
  for (let i = 0; i < 300 && !port; i++) { await wait(100); try { port = readFileSync(join(profile, "DevToolsActivePort"), "utf8").split("\n")[0]; } catch { /* still starting */ } }
  if (!port) throw new Error("the browser didn't start");
  const target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((entry) => entry.type === "page");
  page = await connect(target.webSocketDebuggerUrl);
  const own = `http://127.0.0.1:${server.address().port}`;
  page.on("Fetch.requestPaused", ({ requestId, request }) => { // nothing leaves this machine
    void page.send(request.url.startsWith(own) ? "Fetch.continueRequest" : "Fetch.failRequest", request.url.startsWith(own) ? { requestId } : { requestId, errorReason: "BlockedByClient" }).catch(() => {});
  });
  await page.send("Page.enable"); await page.send("Runtime.enable");
  await page.send("Fetch.enable", { patterns: [{ urlPattern: "http*" }] });
  await page.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
  await page.send("Page.addScriptToEvaluateOnNewDocument", { source: IN_PAGE });
  await page.send("Page.navigate", { url: `${own}/` });
  for (let i = 0; i < 150 && !await evaluate("window.__home?.()"); i++) await wait(150);
  if (!await evaluate("window.__home?.()")) throw new Error("Home never came up");
  for (let i = 0; i < 40 && !await evaluate("__guide()"); i++) await wait(200);
  await guideAway();

  await tap(Y);
  for (let i = 0; i < 30 && await evaluate("__field()") === null; i++) await wait(100);
  if (await evaluate("__field()") === null) throw new Error("Y didn't open Search");
  await wait(600);
  await guideAway(20);
  const keys = await evaluate("__keys()");
  if (keys?.length < 3) throw new Error(`no keyboard: ${JSON.stringify(keys)}`);
  while (await evaluate("__field()")) await tap(X);

  let row = -1, col = -1;
  const on = await evaluate("__on()");
  keys.forEach((line, r) => line.forEach((key, c) => { if (key === on) { row = r; col = c; } }));
  if (row < 0) throw new Error(`the focus isn't on a letter: ${on}`);
  while (row > 0) { await tap(UP); row--; }
  while (col > 0) { await tap(LEFT); col--; }
  const silent = [], twice = [], wrong = [];
  for (let r = 0; r < keys.length; r++) {
    const order = keys[r].map((_, c) => c);
    if (r % 2) order.reverse();
    for (const c of order) {
      while (col < c) { await tap(RIGHT); col++; }
      while (col > c) { await tap(LEFT); col--; }
      const before = await evaluate("__field()");
      await tap(A);
      const added = (await evaluate("__field()")).slice(before.length);
      const key = keys[r][c];
      if (added === "") silent.push(key); else if (added === key + key) twice.push(key); else if (added !== key) wrong.push(`${key} gave ${added}`);
    }
    if (r + 1 < keys.length) await tap(DOWN);
  }
  const typed = await evaluate("__field()");
  console.log(`${keys.flat().length} keys pressed once each. The field: ${typed}`);
  if (silent.length) problems.push(`${silent.length} of ${keys.flat().length} keys type nothing: ${silent.join(" ")}`);
  if (twice.length) problems.push(`typed twice: ${twice.join(" ")}`);
  if (wrong.length) problems.push(`typed something else: ${wrong.join(", ")}`);
  if (typed.length > 2) {
    await tap(X);
    const after = (await evaluate("__field()")).length;
    if (after !== typed.length - 1) problems.push(`X took ${typed.length - after} letters, not one`);
    await tap(X, 1400);
    const held = after - (await evaluate("__field()")).length;
    console.log(`X held 1.4 s took ${held} letters`);
    if (held < 3) problems.push(`X held 1.4 s took ${held} letter(s): it doesn't repeat`);
  }
}
const limit = setTimeout(() => { problems.push("not done within 88 s"); finish(); }, 88_000);
function finish() {
  clearTimeout(limit);
  page?.close(); browser?.kill(); server?.close();
  try { if (profile) rmSync(profile, { recursive: true, force: true, maxRetries: 3 }); } catch { /* the browser still holds a file */ }
  if (problems.length) { console.error(`\nTyping check failed:\n- ${problems.join("\n- ")}`); process.exit(1); }
  console.log(`\nTyping check passed in ${Math.round(process.uptime())} s: every key types once.`);
  process.exit(0);
}
main().catch((error) => { problems.push(String(error?.message ?? error)); }).then(finish);
