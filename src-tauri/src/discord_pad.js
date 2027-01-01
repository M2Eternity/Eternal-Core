// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
// Calls through a DualSense connected over Bluetooth, whose microphone and speaker Windows does not show. Aster reads
// and plays them on the pad (pad_audio.rs); here the pad's microphone becomes the one Discord asks for, and the friends'
// voices leave for Aster. With both choices off in Aster's settings nothing here changes what Discord does.
(() => {
  if (self !== top || !["https://discord.com", "https://www.discord.com"].includes(location.origin)) return;
  const bridge = window.chrome?.webview, devices = navigator.mediaDevices;
  if (!bridge || typeof AudioContext !== "function") return;
  // `chosen`: the person wants the pad's microphone in calls. `microphone`: it can be used right now. `speaker`: the same.
  let state = { chosen: false, microphone: false, speaker: false };
  const tell = text => { try { bridge.postMessage(text); } catch { /* Aster is closing. */ } };

  const inputs = new Set();
  let asked;
  // Said again at every look while it is wanted: Aster may have closed it for a game in the meantime.
  function ask() {
    const wanted = state.microphone && inputs.size > 0;
    if (!wanted && asked === false) return;
    asked = wanted;
    tell(wanted ? "aster-pad-listen" : "aster-pad-rest");
  }

  const original = typeof devices?.getUserMedia === "function" ? devices.getUserMedia.bind(devices) : undefined;
  // One stream for the whole call: the pad's voice while it is there, the PC's microphone whenever it is not.
  async function padInput(constraints) {
    const context = new AudioContext({ sampleRate: 48000, latencyHint: "interactive" });
    const out = context.createMediaStreamDestination(), pad = context.createGain(), room = context.createGain();
    pad.connect(out); room.connect(out);
    const track = out.stream.getAudioTracks()[0], stop = track.stop.bind(track);
    let computer, opening = false, ended = false, next = 0, last = 0;
    const input = {
      async computer(on) {
        if (!on) {
          computer?.getTracks().forEach(one => one.stop());
          computer = undefined;
          return;
        }
        if (computer || opening || ended) return;
        opening = true;
        try {
          const stream = await original({ audio: constraints.audio });
          if (ended || last && performance.now() - last < 1500) stream.getTracks().forEach(one => one.stop());
          else { computer = stream; context.createMediaStreamSource(stream).connect(room); }
        } finally { opening = false; }
      },
      hear(sound) {
        last = performance.now();
        if (computer) void input.computer(false);
        const buffer = context.createBuffer(1, sound.length, 48000), source = context.createBufferSource();
        buffer.copyToChannel(sound, 0);
        source.buffer = buffer;
        source.connect(pad);
        const now = context.currentTime;
        if (next < now + 0.005) next = now + 0.05;
        // Late reports that arrive all together: the delay must not grow through the call.
        if (next > now + 0.2) return;
        source.start(next);
        next += buffer.duration;
      },
      watch() {
        if (track.readyState === "ended") return input.end();
        if (context.state === "suspended") void context.resume();
        if (!last || performance.now() - last > 1500) void input.computer(true).catch(() => {});
      },
      end() {
        if (ended) return;
        ended = true;
        inputs.delete(input);
        void input.computer(false);
        void context.close().catch(() => {});
        ask();
      }
    };
    track.stop = () => { stop(); input.end(); };
    inputs.add(input);
    ask();
    // Without the pad right now it is the PC's microphone that answers, or refuses.
    if (!state.microphone) try { await input.computer(true); } catch (error) { input.end(); throw error; }
    void context.resume();
    return out.stream;
  }
  if (original) devices.getUserMedia = constraints =>
    state.chosen && constraints?.audio && !constraints.video ? padInput(constraints) : original(constraints);

  bridge.addEventListener("message", event => {
    if (typeof event.data !== "string" || !event.data.startsWith("aster-pad:") || !inputs.size) return;
    const bytes = Uint8Array.from(atob(event.data.slice(10)), char => char.charCodeAt(0));
    const sound = Float32Array.from(new Int16Array(bytes.buffer), value => value / 32768);
    for (const input of inputs) input.hear(sound);
  });

  // The friends' voices: Discord plays each one with an audio element of its own.
  const media = HTMLMediaElement.prototype, play = media.play, muted = Object.getOwnPropertyDescriptor(media, "muted");
  const friends = new Map();
  let out, routed = false;
  function connect(friend, element) {
    if (friend.node || !out || !element.srcObject?.getAudioTracks().length) return;
    friend.node = out.context.createMediaStreamSource(element.srcObject);
    friend.gain = out.context.createGain();
    friend.node.connect(friend.gain).connect(out.bus);
    friend.level();
  }
  function release(friend) {
    friend.node?.disconnect(); friend.gain?.disconnect();
    friend.node = friend.gain = undefined;
  }
  media.play = function () {
    const element = this;
    if (element.tagName === "AUDIO" && element.srcObject instanceof MediaStream && !friends.has(element)) {
      // Discord goes on muting and unmuting it as it likes; here it is only silent on the PC while the pad plays it.
      const friend = { quiet: element.muted, level() { if (this.gain) this.gain.gain.value = this.quiet ? 0 : element.volume; } };
      friends.set(element, friend);
      Object.defineProperty(element, "muted", { configurable: true, get: () => friend.quiet,
        set: value => { friend.quiet = !!value; muted.set.call(element, friend.quiet || routed); friend.level(); } });
      element.addEventListener("volumechange", () => friend.level());
      if (routed) { connect(friend, element); element.muted = friend.quiet; }
    }
    return play.apply(element, arguments);
  };
  function route(on) {
    if (on === routed) return;
    routed = on;
    if (on) {
      const context = new AudioContext({ sampleRate: 48000 }), bus = context.createScriptProcessor(1024, 1, 1);
      let silent = 99;
      bus.onaudioprocess = event => {
        const sound = event.inputBuffer.getChannelData(0);
        let top = 0;
        for (const value of sound) top = Math.max(top, Math.abs(value));
        silent = top > 0.0005 ? 0 : silent + 1;
        if (silent > 15) return;
        const bytes = new Uint8Array(Int16Array.from(sound, value => Math.max(-1, Math.min(1, value)) * 32767).buffer);
        tell("aster-pad-voice:" + btoa(String.fromCharCode(...bytes)));
      };
      bus.connect(context.destination);
      out = { context, bus };
      void context.resume();
    }
    for (const [element, friend] of friends) { if (on) connect(friend, element); else release(friend); element.muted = friend.quiet; }
    if (!on) { void out?.context.close().catch(() => {}); out = undefined; }
  }

  Object.defineProperty(window, "__asterPad", { value: { set(now) {
    state = now;
    ask();
    for (const input of [...inputs]) input.watch();
    for (const [element, friend] of friends) {
      if (element.srcObject && element.srcObject.getTracks().some(track => track.readyState === "live")) { if (routed) connect(friend, element); }
      else { release(friend); delete element.muted; friends.delete(element); }
    }
    // Only while somebody is there to hear: with no friend the pad's speaker stays free.
    route(state.speaker && friends.size > 0);
  } } });
})();
