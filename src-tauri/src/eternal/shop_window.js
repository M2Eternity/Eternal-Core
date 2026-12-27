// Core 3.4.0 (boards M34Browser, Tour31Browser, Tour31Shop): the controller inside a shop opened in Core's window.
// Injected by eternal/shop_window.rs. The shop's own page is never restyled, filtered or filled in: Core only draws its
// ring and its prompt in a closed layer of its own on top, and never presses anything on the page by itself.
//   D-pad (arrow keys from Core's controller): the ring jumps link to link; the pointer follows it, so A presses it.
//   X (a right click from Core's controller): Open in Edge.
//   A sign-in that refuses Core's window (Google, Apple): "Open it in Edge / Stay here" instead of Edge by itself.
// Messages to Core carry this window's own token, which no script of the page can read.
(token, accent) => {
  if (window.top !== window || window.__coreShop) return;
  const webview = window.chrome && window.chrome.webview;
  const send = webview && webview.postMessage ? webview.postMessage.bind(webview) : null;
  const tell = (what) => { if (send) send(`core-shop:${token}:${what}`); };
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;

  let host = null, root = null, ring = null, prompt = null, focused = null, choice = 0;
  function layer() {
    if (host && host.isConnected) return root;
    host = document.createElement("core-shop-layer");
    host.style.cssText = "all:initial;position:fixed;inset:0;z-index:2147483647;pointer-events:none;";
    root = host.attachShadow({ mode: "closed" });
    root.innerHTML = `<style>
      .ring{position:fixed;border:3px solid ${accent};border-radius:10px;box-shadow:0 0 0 2px #000,0 0 18px ${accent}88;opacity:0;
        transition:transform 160ms cubic-bezier(.2,0,0,1),opacity 120ms linear;transform-origin:0 0;left:0;top:0;pointer-events:none}
      .ring.on{opacity:1}
      .dim{position:fixed;inset:0;background:rgba(0,0,0,.72);display:grid;place-items:center;pointer-events:auto;opacity:0;
        transition:opacity 200ms cubic-bezier(.2,0,0,1)}
      .dim.on{opacity:1}
      .card{background:#000;border:1px solid #23282E;border-radius:22px;padding:34px 38px;width:min(560px,80vw);color:#fff;
        font:400 17px/1.4 "Google Sans Flex","Segoe UI",sans-serif;transform:translateY(12px) scale(.98);
        transition:transform 240ms cubic-bezier(.2,0,0,1)}
      .dim.on .card{transform:none}
      h2{margin:0 0 6px;font-size:24px;font-weight:600}
      p{margin:0;color:rgba(255,255,255,.66)}
      .row{display:flex;gap:14px;margin:24px 0 16px}
      button{all:unset;cursor:pointer;padding:13px 22px;border-radius:999px;background:#23282E;color:#fff;font-weight:600;position:relative}
      button.f{background:${accent};color:#000}
      button.f::after{content:"";position:absolute;left:30%;right:30%;bottom:-8px;height:2px;background:#fff;border-radius:2px}
      small{color:rgba(255,255,255,.5);font-size:14px}
      ${reduce ? ".ring,.dim,.card{transition:none}" : ""}
    </style><div class="ring"></div>`;
    ring = root.querySelector(".ring");
    (document.body || document.documentElement).appendChild(host);
    return root;
  }

  const LINKS = 'a[href], button, input:not([type="hidden"]), select, textarea, summary, [role="button"], [role="link"], [tabindex]:not([tabindex="-1"])';
  function visible(el) {
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4 || r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) return null;
    const style = getComputedStyle(el);
    if (style.visibility === "hidden" || style.display === "none" || Number(style.opacity) === 0 || el.disabled) return null;
    return r;
  }
  function candidates() {
    const out = [];
    for (const el of document.querySelectorAll(LINKS)) { const r = visible(el); if (r) out.push([el, r]); }
    return out;
  }
  // The nearest link in the pressed direction, weighing distance across the direction twice as much as along it.
  function next(dx, dy) {
    const from = focused && focused.isConnected ? focused.getBoundingClientRect() : { left: innerWidth / 2, top: innerHeight / 2, width: 0, height: 0 };
    const fx = from.left + from.width / 2, fy = from.top + from.height / 2;
    let best = null, score = Infinity;
    for (const [el, r] of candidates()) {
      if (el === focused) continue;
      const x = r.left + r.width / 2, y = r.top + r.height / 2;
      const along = (x - fx) * dx + (y - fy) * dy;
      if (along <= 2) continue;
      const across = Math.abs((x - fx) * dy) + Math.abs((y - fy) * dx);
      const s = along + across * 2;
      if (s < score) { score = s; best = el; }
    }
    return best;
  }
  function point(r) {
    const dpr = devicePixelRatio || 1;
    tell(`point:${Math.round((r.left + r.width / 2) * dpr)},${Math.round((r.top + r.height / 2) * dpr)}`);
  }
  function show(el) {
    layer();
    focused = el;
    try { el.focus({ preventScroll: true }); } catch {}
    const r0 = el.getBoundingClientRect();
    if (r0.top < 60 || r0.bottom > innerHeight - 60) el.scrollIntoView({ block: "center", behavior: reduce ? "auto" : "smooth" });
    const place = () => {
      const r = el.getBoundingClientRect();
      ring.style.width = r.width + 12 + "px"; ring.style.height = r.height + 12 + "px";
      ring.style.transform = `translate(${r.left - 6}px, ${r.top - 6}px)`;
      ring.classList.add("on");
      point(r);
    };
    place();
    setTimeout(place, reduce ? 0 : 320); // after a smooth scroll
  }
  function typing() {
    const el = document.activeElement;
    return !!el && (el.isContentEditable || (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) && !/^(button|submit|checkbox|radio|reset)$/i.test(el.type || "")));
  }

  function choose(n) {
    choice = n;
    const buttons = prompt.querySelectorAll("button");
    buttons.forEach((b, i) => b.classList.toggle("f", i === n));
    point(buttons[n].getBoundingClientRect());
  }
  function closePrompt() {
    if (!prompt) return;
    const gone = prompt;
    prompt = null;
    gone.classList.remove("on");
    setTimeout(() => gone.remove(), reduce ? 0 : 200);
  }
  function answer(n) { closePrompt(); tell(n === 0 ? "open-edge" : "stay"); }

  addEventListener("keydown", (event) => {
    if (!event.isTrusted) return;
    const dirs = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
    if (prompt) {
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") { choose(event.key === "ArrowLeft" ? 0 : 1); event.preventDefault(); event.stopImmediatePropagation(); }
      else if (event.key === "Enter") { answer(choice); event.preventDefault(); event.stopImmediatePropagation(); }
      else if (event.key === "Escape") { answer(1); event.preventDefault(); event.stopImmediatePropagation(); }
      return;
    }
    const d = dirs[event.key];
    if (!d || typing() || event.altKey || event.ctrlKey || event.metaKey) return;
    const el = next(d[0], d[1]);
    if (!el) return; // nothing that way: the arrow scrolls the page as usual
    event.preventDefault();
    event.stopImmediatePropagation();
    show(el);
  }, true);
  addEventListener("scroll", () => { if (focused && ring) { const r = focused.getBoundingClientRect(); ring.style.transform = `translate(${r.left - 6}px, ${r.top - 6}px)`; } }, { passive: true, capture: true });
  addEventListener("pointerdown", (event) => { if (event.isTrusted && event.button === 0 && ring && !prompt) ring.classList.remove("on"); }, true);
  // X on the controller arrives as a right click: Edge, with this page.
  addEventListener("contextmenu", (event) => {
    if (!event.isTrusted) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (!prompt) tell("edge");
  }, true);

  window.__coreShop = {
    // Called by Core (eval) when a sign-in refuses this window.
    prompt() {
      const r = layer();
      if (prompt) return;
      prompt = document.createElement("div");
      prompt.className = "dim";
      prompt.innerHTML = `<div class="card" role="dialog" aria-modal="true"><h2>This site won’t sign you in here</h2>
        <p>Some, like Google, refuse any window that isn’t a browser.</p>
        <div class="row"><button type="button">Open it in Edge</button><button type="button">Stay here</button></div>
        <small>Core comes back by itself when you close Edge.</small></div>`;
      prompt.querySelectorAll("button").forEach((b, i) => b.addEventListener("click", (event) => { if (event.isTrusted) answer(i); }));
      r.appendChild(prompt);
      requestAnimationFrame(() => prompt && prompt.classList.add("on"));
      choose(0);
    },
  };
}
