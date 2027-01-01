// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
import { COUNTER, PUPIL } from "../brandMark";
import type { PadProfile } from "../padProfiles";

/** One moment of a conversation. The conductor only says what is happening: how it moves is all here, so it is the same
 *  in Aster's own window and in the one over a game, whose timers nobody slows down. */
export type Scene = {
  /** Grows with every scene. */
  n: number;
  act: "arrive" | "listen" | "words" | "think" | "speak" | "leave" | "hello";
  text?: string;
  how?: "done" | "lost" | "ask";
  /** Sent away: it goes at once. */
  now?: boolean;
  /** How long its last answer can still be read before it goes, in milliseconds. */
  wait?: number;
  /** Over a game: what calls it, and sends it away, with the device in hand. */
  call?: { device: "keys" | "pad"; profile: PadProfile; home: number };
};
/** Where the mascot is on the screen, and in which colours. The drawing is made on a 1920 × 1080 page. */
export type Place = { x: number; y: number; scale: number; home: boolean; shade: boolean; width: number };

export const MARK = { x: 104.61, y: 37.19, width: 36.33, height: 37.59 };
const UNIT = MARK.width / 104, EYE = [MARK.x + PUPIL.cx * UNIT, MARK.y + PUPIL.cy * UNIT];
const GOOD = "#35e07f", BAD = "#ff4438";
const OPENING = COUNTER.bottom - COUNTER.top;
/** How long a question stays once it has been asked, in milliseconds. */
const QUESTION = 2600;

const POSES = {
  rest: [0, 0, 1, 0, 0, 0], closed: [0, 0, 1, .51, .51, 0], wide: [0, -2, 1.18, 0, 0, 0],
  happy: [0, -21, .74, 0, .44, 1], look: [13, 8, 1, 0, 0, 0], sad: [0, 7, .9, .34, 0, 0],
};
const KEYS = ["x", "y", "size", "top", "bottom", "arch", "mark", "seen", "glow", "shade"] as const;
type Values = Record<typeof KEYS[number], number>;
const SPRINGS: Partial<Record<typeof KEYS[number], [number, number]>> = {
  top: [900, 56], bottom: [900, 56], arch: [700, 52], mark: [420, 22], seen: [300, 34], shade: [300, 34], glow: [190, 24],
};

/** The lower lid: flat when it closes, a smile when it arches. */
function lowerLid(amount: number, arch: number) {
  const floor = 98, edge = COUNTER.bottom - amount * OPENING, half = Math.min(1, arch / .55), smile = Math.max(0, (arch - .55) / .45);
  const rise = Math.min(14, amount * OPENING * .55) * half, side = edge + rise, crest = edge - rise * (1 + smile * .15);
  const reach = 35 * (2 / 3 - smile * .55), bend = (side - rise * 4 / 3) * (1 - smile) + (crest - .25 * side) / .75 * smile;
  return `M13 ${floor}L13 ${side}L17 ${side}C${17 + reach} ${bend} ${87 - reach} ${bend} 87 ${side}L91 ${side}L91 ${floor}Z`;
}

const PATH = [[1290, -40], [700, 150], EYE];
const along = (v: number) => [0, 1].map((i) => (1 - v) ** 2 * PATH[0][i] + 2 * (1 - v) * v * PATH[1][i] + v * v * PATH[2][i]);
/** How long the light travels, in milliseconds: it lands on the beat of the sound that goes with it. */
const TRAVEL = 390;
const most = (v: number) => Math.max(0, Math.min(1, v));
/** Always the same scatter: nothing to work out while it moves. */
const chance = (n: number) => { const v = Math.sin(n * 127.1 + 11.7) * 43758.5453; return v - Math.floor(v); };
const SPARKS = Array.from({ length: 14 }, (_, i) => ({ angle: (i + chance(i) * .9) / 14 * Math.PI * 2, reach: 34 + 92 * chance(i + 40) ** 1.4, lasts: 340 + 420 * chance(i + 80), size: .55 + .6 * chance(i + 120) }));
const DUST = Array.from({ length: 20 }, (_, i) => ({ way: .16 + .042 * i, x: (chance(i + 200) - .3) * 46, y: 10 + chance(i + 240) * 46, lasts: 380 + 420 * chance(i + 280), size: 1.3 + 2.1 * chance(i + 320) }));
/** A grain of light: a thin diamond that points where it goes. */
function grain(x: number, y: number, angle: number, long: number, wide: number) {
  const c = Math.cos(angle), s = Math.sin(angle), at = (a: number, b: number) => `${(x + a * c - b * s).toFixed(1)} ${(y + a * s + b * c).toFixed(1)}`;
  return `M${at(long, 0)}L${at(0, wide)}L${at(-long, 0)}L${at(0, -wide)}Z`;
}

export class Stage {
  private readonly now: Values = { x: 0, y: 0, size: 1, top: 0, bottom: 0, arch: 0, mark: 1, seen: 0, glow: 0, shade: 0 };
  private readonly to: Values = { ...this.now };
  private readonly speed = Object.fromEntries(KEYS.map((key) => [key, 0])) as Values;
  private mode: "" | "listen" | "think" | "speak" = "";
  private star: { at: number; out: boolean } | null = null;
  /** The light has reached the eye. `soft`: the mark was already there. */
  private burst: { at: number; soft: boolean } | null = null;
  private loud = 0;
  private heard = 0;
  private spoken = 0;
  private rainbow = 0;
  private hue = 0;
  private flash = 9;
  private flashTo = GOOD;
  private frame = 0;
  private last = 0;
  /** The time of the drawing: a frame that comes late holds it back a moment, instead of making it jump. */
  private clock = 0;
  private waits: { until: number; go: () => void }[] = [];
  /** What each part was last given: the same again is not drawn again. */
  private readonly given = new Map<string, string>();
  private turn = 0;
  private present = false;
  private leaving = false;
  /** It has finished, and the answer is still there. */
  private read = false;
  private greeting = false;
  private done = Promise.resolve();
  private newest = 0;
  private readonly still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  private readonly part: (name: string) => SVGElement;
  private readonly shade: HTMLElement;
  private readonly bubble: HTMLElement;
  private readonly world: HTMLElement;
  /** The button that sends it away: it stands after the last word of an answer. */
  private readonly close: HTMLElement;

  constructor(root: HTMLElement, private readonly place: () => Place, private readonly gone: () => void) {
    const parts = new Map([...root.querySelectorAll<SVGElement>("[data-part]")].map((node) => [node.dataset.part!, node]));
    this.part = (name) => parts.get(name)!;
    this.shade = root.querySelector<HTMLElement>(".assistant-shade")!;
    this.bubble = root.querySelector<HTMLElement>(".assistant-bubble")!;
    this.world = root.querySelector<HTMLElement>(".assistant-world")!;
    this.close = root.querySelector<HTMLElement>(".assistant-close")!;
  }

  stop() { this.turn++; cancelAnimationFrame(this.frame); this.frame = 0; }

  /** How loud the person or Aster is, from 0 to 1. */
  level(who: "person" | "aster", value: number) {
    if (who === "aster") this.spoken = value; else this.heard += (value - this.heard) * .6;
  }

  show(scene: Scene) {
    if (scene.n <= this.newest) return;
    this.newest = scene.n;
    this.stand();
    if (!this.frame) { this.last = 0; this.frame = requestAnimationFrame(this.draw); }
    // Sent away, or called during the greeting: nobody waits for what was going on.
    if (scene.act === "leave" && scene.now || this.greeting && scene.act !== "hello") {
      if (this.greeting) { this.away(); this.present = false; }
      this.greeting = false;
      this.turn++; this.done = Promise.resolve();
    }
    // Called again, or sent away, while the last answer is still there.
    if (this.read && scene.act !== "hello") { this.read = false; this.away(); this.turn++; this.done = Promise.resolve(); }
    const turn = this.turn;
    this.done = this.done.then(async () => {
      // Words come many times in a sentence: only the last ones matter.
      if (turn === this.turn && !(scene.act === "words" && scene.n < this.newest)) await this.play(scene, turn);
    }).catch((why) => { if (why !== "stopped") throw why; });
  }

  /** Where the mark is may change while it is there: another page, another size of the window. */
  stand() {
    const { x, y, scale, width } = this.place();
    this.world.style.transform = `translate(${x - MARK.x * scale}px, ${y - MARK.y * scale}px) scale(${scale})`;
    this.world.style.setProperty("--assistant-room", `${Math.min(940, (width - x) / scale - 190)}px`);
  }

  private wait(ms: number, turn: number) {
    return new Promise<void>((go, stop) => { window.setTimeout(() => turn === this.turn ? go() : stop("stopped"), ms); });
  }

  /** The same on the drawing's own clock; when nothing is being drawn, on the real one. */
  private drawn(ms: number, turn: number) {
    return new Promise<void>((done, stop) => {
      let over = false;
      const go = () => { if (over) return; over = true; if (turn === this.turn) done(); else stop("stopped"); };
      const until = this.clock + ms;
      this.waits.push({ until, go });
      window.setTimeout(() => { if (!over) this.clock = Math.max(this.clock, until); go(); }, ms + 400);
    });
  }

  private pose(name: keyof typeof POSES) { [this.to.x, this.to.y, this.to.size, this.to.top, this.to.bottom, this.to.arch] = POSES[name]; }

  private async play(scene: Scene, turn: number) {
    const wait = (ms: number) => this.wait(ms, turn);
    if (scene.act === "leave") return this.leave(scene, turn);
    if (scene.act === "hello") return this.hello(scene, turn);
    if (!this.present || this.leaving) await this.arrive((ms) => this.drawn(ms, turn), scene.act === "arrive");
    switch (scene.act) {
      case "listen":
        this.pose("rest"); this.to.glow = 1; this.heard = 0; this.mode = "listen";
        // A question goes too, a moment after it has been asked.
        void wait(QUESTION).then(() => { if (this.newest === scene.n) this.away(); }, () => {});
        break;
      case "words":
        this.mode = "listen";
        await this.change(true, wait);
        this.write(scene.text ?? "", true);
        break;
      case "think":
        this.mode = "";
        if (scene.text) { await this.change(true, wait); this.write(scene.text, true); }
        this.pose("closed");
        await wait(120);
        this.pose("rest"); this.to.glow = 1; this.mode = "think";
        break;
      case "speak":
        this.mode = "";
        if (scene.how === "done") { this.shine(GOOD); this.pose("happy"); }
        else if (scene.how === "lost") { this.shine(BAD); this.pose("sad"); }
        else this.pose("look");
        await this.change(false, wait);
        this.write(scene.text ?? "", false);
        this.spoken = this.loud = 0; this.mode = "speak";
        break;
    }
  }

  private async arrive(wait: (ms: number) => Promise<void>, called: boolean) {
    const place = this.place();
    this.present = true; this.leaving = false;
    if (place.home) {
      // It is already there: it wakes up where it is.
      this.now.seen = this.to.seen = this.now.mark = this.to.mark = 1;
      this.pose("closed"); this.to.mark = .9; await wait(100);
      this.hit(true); this.to.mark = 1; this.speed.mark = 3.4;
      this.now.glow = 1.8; this.pose("wide"); this.to.glow = 1; await wait(290);
    } else {
      this.to.shade = place.shade ? 1 : 0;
      this.now.seen = this.speed.seen = this.to.seen = 0;
      if (called && !this.still) { this.star = { at: this.clock, out: false }; await wait(TRAVEL); }
      this.hit(false);
      this.now.mark = .58; this.speed.mark = 9; this.now.top = this.now.bottom = .5; this.now.seen = .85; this.now.glow = 2.3;
      this.to.glow = this.to.mark = this.to.seen = 1;
      await wait(70); this.pose("wide"); await wait(250);
    }
    this.pose("rest");
  }

  private async leave(scene: Scene, turn: number) {
    if (!this.present) return this.end();
    this.mode = "";
    if (scene.wait) { this.read = true; await this.wait(scene.wait, turn); this.read = false; }
    else if (!scene.now) await this.wait(500, turn);
    this.star = this.burst = null; this.flash = 9;
    this.away();
    this.pose("rest");
    this.to.glow = 0;
    if (!this.place().home) {
      this.now.seen = 1;
      this.pose("closed");
      await this.wait(140, turn);
      this.to.mark = .4; this.to.seen = 0; this.to.shade = 0;
      if (!this.still) this.star = { at: this.clock, out: true };
    }
    this.leaving = true;
  }

  /** The greeting when Aster opens: silent, small, gone by itself. */
  private async hello(scene: Scene, turn: number) {
    if (this.present || !this.place().home) return this.end();
    this.present = this.greeting = true; this.leaving = false;
    this.now.seen = this.to.seen = 1;
    // Closed first, and seen closed: it opens out of the mascot, and goes back into it before the stage is taken down.
    this.bubble.className = "assistant-bubble is-greeting is-away"; this.bubble.style.width = ""; this.bubble.textContent = scene.text ?? "";
    this.pose("look"); await this.wait(160, turn);
    this.bubble.classList.remove("is-away");
    await this.wait(420, turn);
    this.pose("happy"); await this.wait(1500, turn);
    this.pose("rest"); await this.wait(2100, turn);
    this.away();
    await this.wait(420, turn);
    this.greeting = false;
    this.leaving = true;
  }

  private end() { this.present = this.leaving = false; this.stop(); this.gone(); }

  private hit(soft: boolean) { if (!this.still) this.burst = { at: this.clock, soft }; }

  private shine(colour: string) { this.flashTo = colour; this.flash = 0; }

  // ---- The two bubbles: one at a time, in the same place ----

  private away() { this.bubble.classList.add("is-away"); }

  private async change(person: boolean, wait: (ms: number) => Promise<void>) {
    const { classList } = this.bubble;
    if (classList.contains("is-away") || classList.contains("is-person") === person) return;
    this.away();
    await wait(170);
  }

  private write(text: string, person: boolean) {
    const { bubble } = this;
    if (!person) {
      bubble.className = "assistant-bubble"; bubble.style.width = ""; bubble.textContent = text;
      if (this.close.firstChild) bubble.append("\u00a0", this.close);
      return;
    }
    const first = bubble.className !== "assistant-bubble is-person";
    if (first) { bubble.className = "assistant-bubble is-person"; bubble.style.width = ""; bubble.replaceChildren(document.createElement("div")); }
    const row = bubble.firstElementChild as HTMLElement, from = bubble.offsetWidth, words = text.split(" ");
    // Only the words that changed come in again; the ones already read stay still.
    let fresh = 0;
    words.forEach((word, i) => {
      const old = row.children[i];
      if (old?.textContent === word) return;
      const next = document.createElement("span");
      next.textContent = word;
      next.style.animationDelay = `${fresh++ * 70}ms`;
      if (old) old.replaceWith(next); else row.append(...(i ? [" ", next] : [next]));
    });
    while (row.children.length > words.length) {
      row.lastChild!.remove();
      while (row.lastChild?.nodeType === Node.TEXT_NODE) row.lastChild.remove();
    }
    bubble.style.transition = "none";
    bubble.style.width = row.style.width = "";
    const to = bubble.offsetWidth + 1;
    row.style.width = `${to - 44}px`;
    bubble.style.width = `${first ? to : from}px`;
    void bubble.offsetWidth;
    bubble.style.transition = "";
    bubble.style.width = `${to}px`;
  }

  // ---- The mascot ----

  private readonly draw = (time: number) => {
    const dt = this.last ? Math.min(.034, Math.max(0, time - this.last) / 1000) : .016, at = this.clock += dt * 1000, { now, to, speed, mode } = this;
    this.last = time;
    if (this.waits.length) {
      const due = this.waits.filter((one) => one.until <= at);
      if (due.length) { this.waits = this.waits.filter((one) => one.until > at); for (const one of due) one.go(); }
    }
    for (const key of KEYS) {
      if (this.still) { now[key] = to[key]; continue; }
      const [pull, brake] = SPRINGS[key] ?? [260, 24];
      for (let half = 0; half < 2; half++) {
        speed[key] += ((to[key] - now[key]) * pull - speed[key] * brake) * dt / 2;
        now[key] += speed[key] * dt / 2;
      }
    }
    let { x, y, size } = now, glow = Math.max(0, now.glow);
    this.loud += ((mode === "speak" ? this.spoken : mode === "listen" ? this.heard : 0) - this.loud) * Math.min(1, dt * 22);
    if (mode === "listen") { size *= 1 + .34 * this.loud; glow *= .85 + .5 * this.loud; }
    else if (mode === "speak") { size *= 1 + .3 * this.loud; glow *= .8 + .6 * this.loud; }
    else if (mode === "think") {
      if (!this.still) { x += Math.cos(at / 190) * 16; y += Math.sin(at / 190) * 18; }
      size *= .9; glow *= 1.25; this.hue += dt * 5.6;
    }
    this.rainbow += ((mode === "think" ? 1 : 0) - this.rainbow) * Math.min(1, dt * 9);
    this.flash += dt;
    const lit = this.flash > 1.8 ? 0 : this.flash < .12 ? this.flash / .12 : Math.max(0, 1 - Math.max(0, this.flash - 1.25) / .55);
    if (lit > 0 && this.flash < 1) glow += 1.1 * Math.max(0, Math.sin(Math.min(1, this.flash / .62) * Math.PI));
    let colour = "var(--accent, #FFCF12)";
    if (this.rainbow > .01) {
      colour = `color-mix(in oklab, ${colour}, color-mix(in oklab, #ff8a1f, #9b4dff ${(50 - 50 * Math.cos(this.hue)).toFixed(1)}%) ${(this.rainbow * 100).toFixed(1)}%)`;
    } else this.hue = 0;
    if (lit > 0) colour = `color-mix(in oklab, ${colour}, ${this.flashTo} ${(lit * 100).toFixed(1)}%)`;

    const mark = this.part("mark") as SVGSVGElement;
    mark.style.setProperty("--light", colour);
    mark.style.opacity = String(Math.max(0, Math.min(1, now.seen)));
    // It is pushed by the light that lands in it, and comes back; its letter is lit too, and cools down.
    const since = this.burst ? (at - this.burst.at) / 1000 : 9, push = this.burst?.soft === false ? 5.5 * Math.exp(-9 * since) * Math.cos(15 * since) : 0;
    mark.style.transform = `translate(${(-push).toFixed(2)}px, ${(push * .28).toFixed(2)}px) scale(${Math.max(0, now.mark)})`;
    mark.style.setProperty("--heat", `${(since < 1 ? (this.burst!.soft ? 70 : 100) * (1 - since) ** 3 : 0).toFixed(1)}%`);
    const cx = PUPIL.cx + x, cy = PUPIL.cy + y, set = (name: string, values: Record<string, number | string>) => {
      for (const key in values) {
        const value = String(values[key]), id = `${name} ${key}`;
        if (this.given.get(id) === value) continue;
        this.given.set(id, value);
        this.part(name).setAttribute(key, value);
      }
    };
    set("pupil", { cx, cy, r: PUPIL.r * Math.max(0, size) });
    set("halo", { cx, cy, r: 96 + 26 * Math.max(0, glow - 1), opacity: Math.min(1, glow * .62) });
    set("inside", { cx, cy, opacity: Math.min(1, glow * .5) });
    set("upper", { height: Math.max(0, 7.9 + now.top * OPENING) });
    set("lower", { d: lowerLid(Math.max(0, now.bottom), Math.max(0, Math.min(1, now.arch))) });
    this.shade.style.opacity = Math.max(0, now.shade).toFixed(3);
    this.fly(at, set);
    this.land(at, set);

    // It is back to what it was: nothing is left running.
    if (this.leaving && !this.star && !this.burst && KEYS.every((key) => Math.abs(now[key] - to[key]) < .004 && Math.abs(speed[key]) < .02)) return this.end();
    this.frame = requestAnimationFrame(this.draw);
  };

  private fly(at: number, set: (name: string, values: Record<string, number | string>) => void) {
    const hide = () => { set("star", { opacity: 0 }); set("tail", { opacity: 0 }); set("core", { opacity: 0 }); };
    if (!this.star) return hide();
    const { at: from, out } = this.star, age = at - from, way = (ms: number) => out ? 1 - most(ms / 430) ** 2.1 : most(ms / TRAVEL) ** 1.6;
    // It has landed: the light behind it follows it into the eye.
    if (age > (out ? 520 : TRAVEL + 170)) { this.star = null; return hide(); }
    const [x, y] = along(way(age)), grown = most(age / TRAVEL), fade = out ? 1 - most(age / 430) * .5 : age > TRAVEL ? 1 - most((age - TRAVEL) / 70) : 1;
    set("star", { cx: x, cy: y, r: out ? 24 : 17 + 17 * grown, opacity: fade });
    // Where it was a moment ago, and before that: the faster it goes, the longer it is.
    const points = Array.from({ length: 16 }, (_, i) => along(way(age - i * 9.5)));
    const ribbon = (wide: number) => {
      const left: string[] = [], right: string[] = [];
      points.forEach((point, i) => {
        const next = points[Math.min(15, i + 1)], before = points[Math.max(0, i - 1)], dx = next[0] - before[0], dy = next[1] - before[1];
        const length = Math.hypot(dx, dy) || 1, half = wide * (1 - i / 15) ** 1.25;
        left.push(`${(point[0] - dy / length * half).toFixed(1)} ${(point[1] + dx / length * half).toFixed(1)}`);
        right.unshift(`${(point[0] + dy / length * half).toFixed(1)} ${(point[1] - dx / length * half).toFixed(1)}`);
      });
      return `M${[...left, ...right].join("L")}Z`;
    };
    set("tail", { d: ribbon(6.4), opacity: .5 * (out ? fade : 1) });
    set("core", { d: ribbon(2.1), opacity: .95 * (out ? fade : 1) });
  }

  /** What the light leaves in the air, and what happens when it lands. All of it is gone in less than a second. */
  private land(at: number, set: (name: string, values: Record<string, number | string>) => void) {
    let grains = "";
    const start = this.star && !this.star.out ? this.star.at : this.burst && !this.burst.soft ? this.burst.at - TRAVEL : null;
    if (start !== null) for (const { way, x, y, lasts, size } of DUST) {
      const u = (at - start - TRAVEL * way ** .625) / lasts;
      if (u <= 0 || u >= 1) continue;
      const [px, py] = along(way), eased = 1 - (1 - u) ** 2;
      grains += grain(px + x * eased, py + y * eased, .8 + x, size * (1 - u) * 1.7, size * (1 - u));
    }
    const { burst } = this, age = burst ? at - burst.at : 1e4, reach = burst?.soft ? .62 : 1, [x, y] = EYE;
    if (burst) for (const { angle, reach: far, lasts, size } of SPARKS) {
      const u = age / lasts;
      if (u >= 1) continue;
      const eased = 1 - (1 - u) ** 3, d = 16 + far * eased * reach;
      grains += grain(x + Math.cos(angle) * d, y + Math.sin(angle) * d, angle, (1.6 + 15 * (1 - u) ** 3) * size * reach, 1.15 * (1 - u) ** .7 * size);
    }
    set("grains", { d: grains || "M0 0", opacity: grains ? .95 : 0 });
    const wave = most(age / 720), flash = 1 - most(age / 420);
    set("wave", { cx: x, cy: y, r: 24 + 150 * reach * (1 - (1 - wave) ** 3), opacity: burst ? .8 * (1 - wave) ** 1.6 : 0 });
    set("bloom", { cx: x, cy: y, r: (120 + 60 * (1 - flash)) * reach, opacity: burst ? flash ** 1.7 * (burst.soft ? .75 : 1) : 0 });
    set("flare", { cx: x, cy: y, rx: 230 * reach * (.3 + .7 * flash), ry: 3.2 * flash ** .6, opacity: burst ? flash ** 1.6 * .9 : 0 });
    if (age > 800) this.burst = null;
  }
}
