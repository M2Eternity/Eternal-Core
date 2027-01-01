// Core 4.1.0 (his 4.0.1 tour 8: "my problem with activities is the dark strip that comes up behind the clock on press").
// Opens the built page with its sample data in a real browser, presses R3 on a pretend controller and, for a second after each
// press, compares every frame round the clock with the picture from before the press: on a bright, a dark and a red picture;
// opening, closing, a quick double press, and a press held half a second (4.0.1 lost that one and the menu came back). Any
// change of the space round the clock fails, and so does a menu that isn't just under the clock in every frame.
//
//   npx vite build
//   node scripts/eternal/activities_check.mjs [--dist dist] [--browser <chrome or msedge>] [--out <folder for failing frames>]
//
// Node 22 and an installed Chromium or Edge, nothing else (found by itself on Windows; CHROME_PATH works too). Ends within 90 s.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { extname, join, resolve, sep } from "node:path";
import { crc32, deflateSync, inflateSync } from "node:zlib";

const arg = (name, fallback) => { const at = process.argv.indexOf(`--${name}`); return at > 0 ? process.argv[at + 1] : fallback; };
const dist = resolve(arg("dist", "dist"));
const out = arg("out", "");
const LIMIT_MS = 88_000;
const WIDTH = 1280, HEIGHT = 720;
/** A spot may differ this much (of 255) from before the press: the picture's own slow drift and the encoder. */
const ALLOWED = 7;
/** This many changed spots are a strip, not a stray pixel. */
const SPOTS = 60;
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

function browserPath() {
  const given = arg("browser", process.env.CHROME_PATH);
  if (given) return given;
  const roots = [process.env["ProgramFiles(x86)"], process.env.ProgramFiles, process.env.LOCALAPPDATA].filter(Boolean);
  const found = [...roots.flatMap((root) => [join(root, "Microsoft/Edge/Application/msedge.exe"), join(root, "Google/Chrome/Application/chrome.exe")]),
    "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/microsoft-edge"].find((path) => existsSync(path));
  if (!found) throw new Error("No Edge or Chrome found; give one with --browser");
  return found;
}

// ---- The page, and the pictures it asks for --------------------------------------------------------------------------------

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".wasm": "application/wasm" };
function serve() {
  const server = createServer((request, response) => {
    const path = resolve(join(dist, decodeURIComponent(new URL(request.url, "http://x").pathname)));
    const file = path === dist ? join(dist, "index.html") : path;
    if (file !== dist && !file.startsWith(dist + sep) || !existsSync(file)) { response.writeHead(404); response.end(); return; }
    response.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" });
    response.end(readFileSync(file));
  });
  return new Promise((done) => server.listen(0, "127.0.0.1", () => done(server)));
}

/** A plain PNG of one colour: every picture the page asks for. */
function plainPng([r, g, b], width = 192, height = 108) {
  const row = Buffer.alloc(1 + width * 3);
  for (let x = 0; x < width; x++) row.set([r, g, b], 1 + x * 3);
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]), head = Buffer.alloc(4), tail = Buffer.alloc(4);
    head.writeUInt32BE(data.length); tail.writeUInt32BE(crc32(body));
    return Buffer.concat([head, body, tail]);
  };
  const size = Buffer.alloc(13); size.writeUInt32BE(width, 0); size.writeUInt32BE(height, 4); size.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", size), chunk("IDAT", deflateSync(Buffer.concat(Array(height).fill(row)))), chunk("IEND", Buffer.alloc(0))]);
}

/** Only what the check needs of a PNG: 8-bit RGB or RGBA, no interlace (what a browser's screen capture writes). `rows`: only the first ones. */
function readPng(file, rows = Infinity) {
  let at = 8, width = 0, height = 0, channels = 4;
  const parts = [];
  while (at < file.length) {
    const length = file.readUInt32BE(at), type = file.toString("latin1", at + 4, at + 8), data = file.subarray(at + 8, at + 8 + length);
    if (type === "IHDR") { width = data.readUInt32BE(0); height = Math.min(rows, data.readUInt32BE(4)); channels = data[9] === 6 ? 4 : 3; }
    if (type === "IDAT") parts.push(data);
    at += length + 12;
  }
  const raw = inflateSync(Buffer.concat(parts)), stride = width * channels, pixels = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)], line = y * (stride + 1) + 1, to = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? pixels[to + x - channels] : 0, b = y ? pixels[to + x - stride] : 0, c = x >= channels && y ? pixels[to + x - stride - channels] : 0;
      let add = 0;
      if (filter === 1) add = a; else if (filter === 2) add = b; else if (filter === 3) add = (a + b) >> 1;
      else if (filter === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); add = pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      pixels[to + x] = raw[line + x] + add;
    }
  }
  return { width, height, channels, pixels };
}

// ---- The browser -------------------------------------------------------------------------------------------------------------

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
    socket.onopen = () => ready({
      send: (method, params = {}) => new Promise((done, broke) => { waiting.set(++id, { done, fail: broke }); socket.send(JSON.stringify({ id, method, params })); }),
      on: (method, run) => heard.set(method, run),
      close: () => socket.close(),
    });
  });
}

/** A standard pad that answers what the check presses, and the menu's and the clock's place written down in every frame. */
const IN_PAGE = `(() => {
  try { localStorage.setItem("aster.setupDone", "1"); } catch {}
  const button = () => ({ pressed: false, touched: false, value: 0 });
  const pad = { id: "Xbox 360 Controller (XInput STANDARD GAMEPAD)", index: 0, connected: true, mapping: "standard", axes: [0, 0, 0, 0], timestamp: 1, buttons: Array.from({ length: 17 }, button), vibrationActuator: null };
  navigator.getGamepads = () => [pad, null, null, null];
  addEventListener("load", () => dispatchEvent(Object.assign(new Event("gamepadconnected"), { gamepad: pad })));
  // A press lasts at least three drawn frames, and so does the gap after it, so a slow machine never misses one.
  const frames = (count) => new Promise((done) => { const next = () => count-- > 0 ? requestAnimationFrame(next) : done(); next(); });
  const pause = (ms) => Promise.all([frames(3), new Promise((done) => setTimeout(done, ms))]);
  window.__tap = async (index, ms) => { window.__press(index, true); await pause(ms); window.__press(index, false); await pause(40); };
  window.__press = (index, down) => { const b = button(); if (down) { b.pressed = b.touched = true; b.value = 1; } pad.buttons[index] = b; pad.timestamp = performance.now(); };
  const box = (node) => { if (!node) return null; const r = node.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; };
  window.__places = [];
  // Home's picture stays the one the check set, whatever game or trailer Home turns to meanwhile (and its fade).
  window.__picture = "";
  addEventListener("DOMContentLoaded", () => document.head.insertAdjacentHTML("beforeend", "<style>.bg-trailer-layer { display: none !important; } .bg-layer { opacity: 1 !important; }</style>"));
  const look = () => {
    if (window.__picture) for (const image of document.querySelectorAll(".bg .aster-hero-image")) if (image.src !== window.__picture) image.src = window.__picture;
    const menu = document.querySelector(".core-activity-drop");
    if (menu) window.__places.push({ menu: box(menu), closing: menu.classList.contains("is-closing") });
    requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
  window.__state = () => ({ home: !!document.querySelector(".app.view-home .bg-layer"), clock: box(document.querySelector(".topbar .topbar-clock")),
    status: box(document.querySelector(".topbar .status")), open: !!document.querySelector(".core-activity-drop:not(.is-closing)"), drawn: !!document.querySelector(".core-activity-drop"),
    ink: document.documentElement.dataset.coreBarRight === "ink", app: document.querySelector(".app")?.className, shows: document.querySelector(".app")?.dataset.shows });
})()`;

const R3 = 11, A = 0;
const PICTURES = [["bright", [214, 232, 246], true], ["dark", [30, 20, 16], false], ["red", [224, 49, 74], false]];
const problems = [];
let browser, profile, server, page;

/** Every frame the browser draws from now on, until the call it answers. */
async function film(run, ms) {
  const frames = [];
  const started = performance.now();
  page.on("Page.screencastFrame", ({ data, sessionId }) => { frames.push({ at: Math.round(performance.now() - started), data }); void page.send("Page.screencastFrameAck", { sessionId }).catch(() => {}); });
  await page.send("Page.startScreencast", { format: "png", everyNthFrame: 1 });
  await run();
  await wait(ms);
  await page.send("Page.stopScreencast");
  return frames;
}
const evaluate = async (expression) => (await page.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })).result.value;
const press = (index, ms) => evaluate(`__tap(${index}, ${ms})`);
const shot = async (rows) => readPng(Buffer.from((await page.send("Page.captureScreenshot", { format: "png" })).data, "base64"), rows);

/** The letters in a picture (and 4 px round them): spots that aren't the plain picture behind them. */
function letters(image, area, mask) {
  const { width, channels, pixels } = image, [left, top, right, bottom] = area;
  const base = (top * width + left) * channels;
  for (let y = top; y < bottom; y++) for (let x = left; x < right; x++) {
    const at = (y * width + x) * channels;
    if (Math.max(Math.abs(pixels[at] - pixels[base]), Math.abs(pixels[at + 1] - pixels[base + 1]), Math.abs(pixels[at + 2] - pixels[base + 2])) <= 10) continue;
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) mask.add((y + dy) * width + x + dx);
  }
}

function compare(name, before, after, frames, area) {
  const mask = new Set();
  letters(before, area, mask); letters(after, area, mask);
  const open = (area[2] - area[0]) * (area[3] - area[1]) - mask.size;
  if (open < 2000) { problems.push(`${name}: only ${open} spots round the clock can be compared`); return; }
  let worst = { change: 0, spots: 0, at: 0 };
  for (const frame of frames) {
    const image = readPng(Buffer.from(frame.data, "base64"), before.height);
    if (image.width !== before.width || image.height !== before.height) continue;
    let spots = 0, change = 0;
    for (let y = area[1]; y < area[3]; y++) for (let x = area[0]; x < area[2]; x++) {
      if (mask.has(y * image.width + x)) continue;
      const at = (y * image.width + x) * image.channels, was = (y * before.width + x) * before.channels;
      const by = Math.max(Math.abs(image.pixels[at] - before.pixels[was]), Math.abs(image.pixels[at + 1] - before.pixels[was + 1]), Math.abs(image.pixels[at + 2] - before.pixels[was + 2]));
      if (by > ALLOWED) { spots++; change = Math.max(change, by); }
    }
    if (spots > worst.spots) { worst = { change, spots, at: frame.at }; if (spots > SPOTS && out) { mkdirSync(out, { recursive: true }); writeFileSync(join(out, `${name.replace(/\W+/g, "-")}.png`), Buffer.from(frame.data, "base64")); } }
  }
  const line = `${name}: ${frames.length} frames, ${open} spots round the clock, most changed ${worst.spots}${worst.spots ? ` (by ${worst.change} of 255, ${worst.at} ms after the press)` : ""}`;
  console.log(line);
  if (frames.length < 4) problems.push(`${name}: only ${frames.length} frames were drawn`);
  if (worst.spots > SPOTS) problems.push(`${name}: the space round the clock changed: ${line}`);
}

/** The menu's place in every frame since the last look: just under the clock, inside the page, never moving. */
function places(name, seen, clock) {
  if (!seen.length) { problems.push(`${name}: the menu was never drawn`); return; }
  const first = seen[0].menu, gap = first[1] - clock[3];
  for (const { menu } of seen) {
    if (menu[1] < clock[3] + 2 || menu[1] > clock[3] + 24) { problems.push(`${name}: the menu's top is ${Math.round(menu[1] - clock[3])} px from the clock's foot`); return; }
    if (menu[2] > WIDTH || menu[0] < 0 || Math.abs(menu[0] - first[0]) > 1 || Math.abs(menu[1] - first[1]) > 1) { problems.push(`${name}: the menu moved or left the page (${menu.map(Math.round)})`); return; }
  }
  console.log(`${name}: the menu sat ${gap.toFixed(1)} px under the clock in all ${seen.length} frames`);
}

async function main() {
  if (!existsSync(join(dist, "index.html"))) throw new Error(`${dist} has no page; run "npx vite build" first`);
  server = await serve();
  profile = mkdtempSync(join(tmpdir(), "core-activities-"));
  browser = spawn(browserPath(), ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, `--window-size=${WIDTH},${HEIGHT}`, "--hide-scrollbars",
    "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--mute-audio", "--force-device-scale-factor=1", "--force-color-profile=srgb",
    ...process.platform === "linux" ? ["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"] : [], "about:blank"], { stdio: "ignore" });
  let port;
  for (let i = 0; i < 300 && !port; i++) { await wait(100); try { port = readFileSync(join(profile, "DevToolsActivePort"), "utf8").split("\n")[0]; } catch { /* still starting */ } }
  if (!port) throw new Error("the browser didn't start");
  const target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((entry) => entry.type === "page");
  page = await connect(target.webSocketDebuggerUrl);
  const own = `http://127.0.0.1:${server.address().port}`;
  let colour = PICTURES[0][1];
  // Nothing leaves this machine: pictures are the test's own colour, everything else outside is refused.
  page.on("Fetch.requestPaused", ({ requestId, request, resourceType }) => {
    if (request.url.startsWith(own) && !(resourceType === "Image" && !request.url.endsWith(".svg"))) return void page.send("Fetch.continueRequest", { requestId }).catch(() => {});
    if (resourceType === "Image" || /\.(jpe?g|png|webp|avif)(\?|$)/i.test(request.url)) return void page.send("Fetch.fulfillRequest", { requestId, responseCode: 200, body: plainPng(colour).toString("base64"),
      responseHeaders: [{ name: "content-type", value: "image/png" }, { name: "access-control-allow-origin", value: "*" }] }).catch(() => {});
    void page.send("Fetch.failRequest", { requestId, errorReason: "BlockedByClient" }).catch(() => {});
  });
  await page.send("Page.enable"); await page.send("Runtime.enable");
  await page.send("Network.enable"); await page.send("Network.setCacheDisabled", { cacheDisabled: true });
  await page.send("Fetch.enable", { patterns: [{ urlPattern: "http*" }] });
  await page.send("Emulation.setDeviceMetricsOverride", { width: WIDTH, height: HEIGHT, deviceScaleFactor: 1, mobile: false });
  await page.send("Page.addScriptToEvaluateOnNewDocument", { source: IN_PAGE });

  await page.send("Page.navigate", { url: `${own}/` });
  let state;
  for (let i = 0; i < 150; i++) { await wait(150); state = await evaluate("window.__state?.()"); if (state?.home && state.clock) break; }
  if (!state?.home) throw new Error(`Home never came up: ${JSON.stringify(state)}`);
  // The start plays out, then a first visit's guide comes up and goes away with A.
  const guide = `!!document.querySelector(".first-guide")`;
  for (let i = 0; i < 60 && !await evaluate(guide); i++) await wait(200);
  for (let gone = 0, i = 0; gone < 4 && i < 50; i++) { if (await evaluate(guide)) { gone = 0; await press(A, 60); } else gone++; await wait(200); }

  for (const [name, rgb, ink] of PICTURES) {
    colour = rgb;
    // Home's picture becomes this one, as if another game were picked; the letters settle on their colour.
    await evaluate(`void (window.__picture = "${own}/__picture/${name}.png")`);
    for (let i = 0; i < 25; i++) { await wait(200); state = await evaluate("__state()"); if (state.ink === ink && i > 4) break; }
    await wait(700);
    if (state.ink !== ink) problems.push(`${name}: the clock's letters are ${state.ink ? "near-black" : "white"}`);
    const [, , right, foot] = state.clock;
    const area = [Math.max(0, Math.round(state.status[0]) - 24), 2, Math.min(WIDTH, Math.round(right) + 40), Math.round(foot) + 6];
    const round = async (what, run, ms, wanted) => {
      const before = await shot(area[3] + 5);
      await evaluate("void (__places.length = 0)");
      const frames = await film(run, ms);
      const { open } = await evaluate("__state()");
      if (open !== wanted) problems.push(`${name}, ${what}: the menu is ${open ? "open" : "closed"}`);
      compare(`${name}, ${what}`, before, await shot(area[3] + 5), frames, area);
      places(`${name}, ${what}`, await evaluate("__places"), state.clock);
    };
    await round("open", () => press(R3, 80), 920, true);
    await round("close", () => press(R3, 80), 920, false);
    await press(R3, 80); await wait(600);
    await round("close, held half a second", () => press(R3, 500), 600, false);
    await round("quick double press", async () => { await press(R3, 70); await wait(110); await press(R3, 70); }, 900, false);
  }
}

const limit = setTimeout(() => { problems.push(`not done within ${LIMIT_MS / 1000} s`); finish(); }, LIMIT_MS);
function finish() {
  clearTimeout(limit);
  page?.close(); browser?.kill(); server?.close();
  try { if (profile) rmSync(profile, { recursive: true, force: true, maxRetries: 3 }); } catch { /* the browser still holds a file: the system clears its own temp folder */ }
  if (problems.length) { console.error(`\nActivities check failed:\n- ${problems.join("\n- ")}`); process.exit(1); }
  console.log(`\nActivities check passed in ${Math.round(process.uptime())} s: nothing behind the clock at any moment.`);
  process.exit(0);
}
main().catch((error) => { problems.push(String(error?.message ?? error)); }).then(finish);
