// world/audio.js — OWNER: audio+life agent. See CONTRACT.md.
// 100% synthesized WebAudio: spatial one-shots, looping emitters, time-of-day ambience, generative music.
//
// Service `audio`:
//   ctx                         AudioContext
//   play(name, {position, volume, pitch, refDistance})   one-shot (grab, throw, impact, splash, chime, gong,
//                               step, whoosh, pickup, ui, chirp, hoot, sparkle, bubble, pop, purr)
//   tone(freq, {position, duration, type, volume})       crystal bell. type: crystal|bell|soft|pluck|glass
//                               (or sine|triangle|square|sawtooth)
//   attach(object3d, name, {volume, pitch, refDistance}) looping positional emitter -> {stop(), setVolume(v)}
//                               names: hum, waterfall, water, stream, fire, wind, sparkle, drone
//   setMusic(on) / musicOn() / resume() / setMaster(v)
// Events consumed: 'note' (soft echo + harmony), 'music-toggle', 'xrstart'.

export async function init(ctx) {
  const { THREE, camera } = ctx;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) {
    const noop = () => null;
    ctx.provide('audio', { ctx: null, play: noop, tone: noop, attach: () => ({ stop() {}, setVolume() {} }), setMusic() {}, musicOn: () => false, resume() {}, setMaster() {} });
    return;
  }
  const ac = new AC({ latencyHint: 'interactive' });
  polyfill(ac);
  const SR = ac.sampleRate;
  const rand = Math.random;
  const rr = (a, b) => a + rand() * (b - a);
  const pick = (arr) => arr[(rand() * arr.length) | 0];

  // ───────────────────────── master graph ─────────────────────────
  const master = ac.createGain();
  master.gain.value = ctx.params?.has('mute') ? 0 : 0.9;
  const comp = ac.createDynamicsCompressor();
  comp.threshold.value = -16; comp.knee.value = 10; comp.ratio.value = 10;
  comp.attack.value = 0.004; comp.release.value = 0.22;
  const outGain = ac.createGain(); outGain.gain.value = 1.15;
  master.connect(comp); comp.connect(outGain); outGain.connect(ac.destination);

  const sfxBus = ac.createGain(); sfxBus.gain.value = 1.0; sfxBus.connect(master);
  const ambBus = ac.createGain(); ambBus.gain.value = 0.0; ambBus.connect(master); // fades in on resume
  const musicBus = ac.createGain(); musicBus.gain.value = 0.0; musicBus.connect(master);

  // Small synthetic hall: exponentially decaying filtered noise.
  const reverb = ac.createConvolver();
  {
    const len = (SR * 2.6) | 0;
    const ir = ac.createBuffer(2, len, SR);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const t = i / len;
        const k = 0.25 + 0.6 * t;             // darker as the tail decays
        lp += ((rand() * 2 - 1) - lp) * (1 - k);
        d[i] = lp * Math.pow(1 - t, 2.6) * (i < 400 ? i / 400 : 1);
      }
    }
    reverb.buffer = ir;
  }
  const reverbIn = ac.createGain(); reverbIn.gain.value = 1;
  const reverbOut = ac.createGain(); reverbOut.gain.value = 0.55;
  reverbIn.connect(reverb); reverb.connect(reverbOut); reverbOut.connect(master);
  const musicSend = ac.createGain(); musicSend.gain.value = 0.7;
  musicBus.connect(musicSend); musicSend.connect(reverbIn);

  // Shared noise buffers.
  const whiteBuf = ac.createBuffer(1, SR * 2, SR);
  const pinkBuf = ac.createBuffer(1, SR * 4, SR);
  {
    const w = whiteBuf.getChannelData(0);
    for (let i = 0; i < w.length; i++) w[i] = rand() * 2 - 1;
    const p = pinkBuf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < p.length; i++) {
      const x = rand() * 2 - 1;
      b0 = 0.99886 * b0 + x * 0.0555179; b1 = 0.99332 * b1 + x * 0.0750759;
      b2 = 0.96900 * b2 + x * 0.1538520; b3 = 0.86650 * b3 + x * 0.3104856;
      b4 = 0.55000 * b4 + x * 0.5329522; b5 = -0.7616 * b5 - x * 0.0168980;
      p[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + x * 0.5362) * 0.11;
      b6 = x * 0.115926;
    }
    // crossfade the loop seam so looping is click-free
    const n = 2048;
    for (let i = 0; i < n; i++) { const a = i / n; p[i] = p[i] * a + p[p.length - n + i] * (1 - a); }
  }

  // ───────────────────────── resume handling ─────────────────────────
  let started = false;
  function onRunning() {
    if (started || ac.state !== 'running') return;
    started = true;
    const t = ac.currentTime;
    ambBus.gain.setTargetAtTime(0.85, t, 1.5);
    musicBus.gain.setTargetAtTime(musicOnFlag ? MUSIC_LEVEL : 0, t, 2.5);
    nextChordT = t + 1.0; nextPluckT = t + 6; nextBirdT = t + 2; nextHootT = t + 20;
    ctx.log?.('audio running', SR + 'Hz');
    try { welcome(); } catch (e) { /* ignore */ }
  }
  function resume() {
    if (ac.state === 'running') { onRunning(); return; }
    ac.resume().then(onRunning).catch(() => {});
  }
  ac.onstatechange = () => { if (ac.state === 'running') onRunning(); };
  for (const ev of ['pointerdown', 'pointerup', 'keydown', 'touchstart', 'click']) {
    window.addEventListener(ev, resume, { capture: true, passive: true });
  }
  ctx.on('xrstart', (session) => {
    resume();
    if (started) { try { welcome(); } catch (e) { /* ignore */ } }
    try {
      session?.addEventListener?.('selectstart', resume);
      session?.addEventListener?.('squeezestart', resume);
    } catch (e) { /* ignore */ }
  });
  ctx.on('xrend', () => { /* keep playing on desktop */ });

  // ───────────────────────── helpers ─────────────────────────
  const _v = new THREE.Vector3();
  function resolvePos(p) {
    if (!p) return null;
    if (p.isObject3D) return p.getWorldPosition(_v);
    if (Array.isArray(p)) return _v.set(p[0] || 0, p[1] || 0, p[2] || 0);
    if (typeof p.x === 'number') return _v.set(p.x, p.y || 0, p.z || 0);
    return null;
  }
  function osc(type, freq, t0, t1) {
    const o = ac.createOscillator();
    o.type = type; o.frequency.value = freq;
    o.start(t0); o.stop(t1);
    return o;
  }
  function gainNode(v) { const g = ac.createGain(); g.gain.value = v; return g; }
  function noiseSrc(t0, t1, buf) {
    const s = ac.createBufferSource();
    s.buffer = buf || whiteBuf; s.loop = true;
    s.start(t0, rand() * (s.buffer.duration - 0.1)); s.stop(t1);
    return s;
  }
  function filter(type, freq, q) {
    const f = ac.createBiquadFilter();
    f.type = type; f.frequency.value = freq; if (q !== undefined) f.Q.value = q;
    return f;
  }
  function makePanner(p, refDistance, hrtf) {
    const pn = ac.createPanner();
    pn.panningModel = hrtf ? 'HRTF' : 'equalpower';
    pn.distanceModel = 'inverse';
    pn.refDistance = refDistance; pn.rolloffFactor = 1; pn.maxDistance = 200;
    if (p) setPannerPos(pn, p.x, p.y, p.z);
    return pn;
  }
  function setPannerPos(pn, x, y, z) {
    if (pn.positionX) { pn.positionX.value = x; pn.positionY.value = y; pn.positionZ.value = z; }
    else pn.setPosition(x, y, z);
  }

  // One-shot voice: in -> [panner] -> sfxBus, with optional reverb send. Self-cleans.
  let voices = 0;
  const MAX_VOICES = 22;
  function openVoice(position, volume, send, refDistance, bus) {
    const p = resolvePos(position);
    const input = gainNode(volume);
    let pn = null;
    if (p) { pn = makePanner(p, refDistance || 1.6, true); input.connect(pn); pn.connect(bus || sfxBus); }
    else input.connect(bus || sfxBus);
    let sg = null;
    if (send > 0) {
      // distance-attenuate the send a little so far sounds do not wash everything
      let s = send;
      if (p) { const d = Math.hypot(p.x - lx, p.y - ly, p.z - lz); s *= Math.min(1, 6 / (d + 3)) + 0.15; }
      sg = gainNode(s); input.connect(sg); sg.connect(reverbIn);
    }
    voices++;
    return { input, pn, sg };
  }
  function closeVoice(v, dur) {
    setTimeout(() => {
      voices--;
      try { v.input.disconnect(); v.pn?.disconnect(); v.sg?.disconnect(); } catch (e) { /* ignore */ }
    }, (dur + 0.4) * 1000);
  }

  // ───────────────────────── instruments ─────────────────────────
  const OSC_TYPES = { sine: 1, triangle: 1, square: 1, sawtooth: 1 };
  // A lovely crystal/bell: FM pair + shimmering octave + fast "ting" partial, soft attack, long exponential tail.
  function bell(dest, t, f, dur, type, vol) {
    f = Math.max(30, Math.min(9000, f));
    let atk = 0.007, ratio = 4.0, idx = 0.9, shimmer = 0.2, ting = 0.1, tc = dur / 4.5;
    let carrierType = 'sine';
    switch (type) {
      case 'bell': ratio = 3.5; idx = 1.5; shimmer = 0.14; ting = 0.14; break;
      case 'soft': case 'pad': atk = 0.09; idx = 0.22; shimmer = 0.1; ting = 0; break;
      case 'pluck': atk = 0.004; ratio = 2.0; idx = 1.4; shimmer = 0.08; ting = 0.05; tc = dur / 7; break;
      case 'glass': ratio = 5.0; idx = 0.6; shimmer = 0.3; ting = 0.16; break;
      default: if (OSC_TYPES[type] && type !== 'sine') { carrierType = type; idx = 0; shimmer = 0.05; ting = 0; } break;
    }
    const end = t + atk + tc * 7;
    const loud = vol * Math.min(1.4, Math.pow(440 / f, 0.4)) * (carrierType === 'square' || carrierType === 'sawtooth' ? 0.35 : 1);
    const g = ac.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(loud, t + atk);
    g.gain.setTargetAtTime(0, t + atk, tc);
    const car = osc(carrierType, f, t, end);
    if (idx > 0) {
      const mod = osc('sine', f * ratio, t, end);
      const mg = ac.createGain();
      mg.gain.setValueAtTime(f * idx, t);
      mg.gain.setTargetAtTime(f * idx * 0.03, t, Math.max(0.05, dur * 0.11));
      mod.connect(mg); mg.connect(car.frequency);
    }
    car.connect(g);
    if (shimmer > 0 && f * 2 < 12000) {
      const s = osc('sine', f * 2.004, t, end);
      const sg = gainNode(shimmer); s.connect(sg); sg.connect(g);
    }
    if (ting > 0 && f * 5.4 < 14000) {
      const k = osc('sine', f * 5.404, t, t + 0.4);
      const kg = ac.createGain();
      kg.gain.setValueAtTime(ting, t); kg.gain.setTargetAtTime(0, t, 0.045);
      k.connect(kg); kg.connect(g);
    }
    g.connect(dest);
    return end - t;
  }

  function sweepNoise(dest, t, dur, f0, f1, f2, q, peak, buf) {
    const n = noiseSrc(t, t + dur + 0.05, buf);
    const bp = filter('bandpass', f0, q);
    bp.frequency.setValueAtTime(f0, t);
    bp.frequency.exponentialRampToValueAtTime(f1, t + dur * 0.45);
    bp.frequency.exponentialRampToValueAtTime(f2, t + dur);
    const g = ac.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + dur * 0.3);
    g.gain.linearRampToValueAtTime(0, t + dur);
    n.connect(bp); bp.connect(g); g.connect(dest);
  }
  function blip(dest, t, f0, f1, len, peak, type) {
    const o = osc(type || 'sine', f0, t, t + len + 0.03);
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + len);
    const g = ac.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + Math.min(0.006, len * 0.3));
    g.gain.exponentialRampToValueAtTime(0.0006, t + len);
    g.gain.linearRampToValueAtTime(0, t + len + 0.02);
    o.connect(g); g.connect(dest);
  }
  function thump(dest, t, cutoff, len, peak, buf) {
    const n = noiseSrc(t, t + len + 0.05, buf);
    const lp = filter('lowpass', cutoff, 0.7);
    const g = ac.createGain();
    g.gain.setValueAtTime(peak, t);
    g.gain.exponentialRampToValueAtTime(0.0008, t + len);
    g.gain.linearRampToValueAtTime(0, t + len + 0.03);
    n.connect(lp); lp.connect(g); g.connect(dest);
  }

  // Each returns its duration in seconds. (dest, t, pitch)
  const SOUNDS = {
    grab(d, t, p) {
      blip(d, t, 330 * p, 640 * p, 0.09, 0.45);
      thump(d, t, 2400, 0.03, 0.12);
      return 0.15;
    },
    throw(d, t, p) { sweepNoise(d, t, 0.28, 450 * p, 2100 * p, 900 * p, 1.3, 0.55); return 0.3; },
    whoosh(d, t, p) { sweepNoise(d, t, 0.65, 260 * p, 1500 * p, 420 * p, 1.1, 0.5, pinkBuf); sweepNoise(d, t + 0.05, 0.5, 900 * p, 3200 * p, 1200 * p, 2, 0.12); return 0.7; },
    impact(d, t, p) {
      blip(d, t, 170 * p, 46 * p, 0.2, 0.7);
      thump(d, t, 1100 * p, 0.09, 0.4);
      blip(d, t, 520 * p, 260 * p, 0.05, 0.12, 'triangle');
      return 0.3;
    },
    splash(d, t, p) {
      const n = noiseSrc(t, t + 1.0);
      const bp = filter('bandpass', 1700 * p, 0.6);
      bp.frequency.setValueAtTime(1900 * p, t);
      bp.frequency.exponentialRampToValueAtTime(520 * p, t + 0.5);
      const g = ac.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.85, t + 0.012);
      g.gain.setTargetAtTime(0, t + 0.03, 0.16);
      n.connect(bp); bp.connect(g); g.connect(d);
      const hp = filter('highpass', 3800, 0.5);
      const hg = ac.createGain();
      hg.gain.setValueAtTime(0, t); hg.gain.linearRampToValueAtTime(0.16, t + 0.05); hg.gain.setTargetAtTime(0, t + 0.08, 0.22);
      n.connect(hp); hp.connect(hg); hg.connect(d);
      blip(d, t, 150 * p, 60 * p, 0.14, 0.5);                 // the "ploop" body
      for (let i = 0; i < 5; i++) {                           // bubbles
        const f = rr(480, 1300) * p;
        blip(d, t + rr(0.06, 0.55), f, f * rr(1.4, 1.9), rr(0.03, 0.06), rr(0.06, 0.16));
      }
      return 1.0;
    },
    bubble(d, t, p) { const f = rr(500, 1100) * p; blip(d, t, f, f * 1.7, 0.05, 0.25); return 0.1; },
    pop(d, t, p) { blip(d, t, 900 * p, 300 * p, 0.05, 0.4); return 0.1; },
    chime(d, t, p) {
      bell(d, t, 1318.5 * p, 2.0, 'crystal', 0.34);
      bell(d, t + 0.085, 1975.5 * p, 1.6, 'crystal', 0.2);
      return 3.2;
    },
    gong(d, t, p) {
      const base = 92.5 * p;
      const ratios = [1, 1.503, 2.004, 2.41, 2.98, 3.52, 4.17, 5.43, 6.8, 8.2];
      const amps = [1, 0.62, 0.7, 0.42, 0.46, 0.3, 0.26, 0.16, 0.1, 0.06];
      const decays = [10, 8.5, 7, 5.6, 4.6, 3.6, 2.8, 2.0, 1.4, 1.0];
      const tone = filter('lowpass', 500, 0.4);              // the gong "bloom": opens after the strike
      tone.frequency.setValueAtTime(420, t);
      tone.frequency.exponentialRampToValueAtTime(4200, t + 0.7);
      tone.frequency.setTargetAtTime(1100, t + 0.9, 2.2);
      const sum = gainNode(0.15);
      sum.connect(tone); tone.connect(d);
      for (let i = 0; i < ratios.length; i++) {
        const f = base * ratios[i];
        const life = decays[i] * 1.5;
        const g = ac.createGain();
        const a = 0.012 + i * 0.03;                          // upper partials swell in later
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(amps[i], t + a);
        g.gain.setTargetAtTime(0, t + a, decays[i] / 4.6);
        const o = osc('sine', f * 1.006, t, t + life);
        o.frequency.setTargetAtTime(f, t, 0.35);             // slight downward settle
        o.connect(g);
        if (i < 5) {                                         // beating twin for the slow shimmer
          const o2 = osc('sine', f + 0.55 + i * 0.35, t, t + life);
          const g2 = gainNode(0.7); o2.connect(g2); g2.connect(g);
        }
        g.connect(sum);
      }
      thump(d, t, 900, 0.3, 0.6, pinkBuf);
      blip(d, t, 120 * p, 70 * p, 0.25, 0.5);
      return 15;
    },
    step(d, t, p) {
      thump(d, t, rr(380, 620) * p, 0.085, 0.2, pinkBuf);
      blip(d, t, 95 * p, 58 * p, 0.07, 0.22);
      thump(d, t + 0.012, 3000, 0.03, 0.035);
      return 0.15;
    },
    pickup(d, t, p) {
      bell(d, t, 659.3 * p, 0.35, 'pluck', 0.3);
      bell(d, t + 0.07, 987.8 * p, 0.4, 'pluck', 0.28);
      bell(d, t + 0.14, 1318.5 * p, 0.7, 'crystal', 0.22);
      return 1.4;
    },
    ui(d, t, p) { blip(d, t, 1250 * p, 1180 * p, 0.05, 0.2); blip(d, t, 1880 * p, 1800 * p, 0.03, 0.07); return 0.1; },
    chirp(d, t, p) {
      const o = ac.createOscillator(); o.type = 'sine';
      const g = ac.createGain(); g.gain.setValueAtTime(0, t);
      const base = rr(2500, 4300) * p;
      const style = (rand() * 3) | 0;
      const n = style === 1 ? 5 + ((rand() * 5) | 0) : 2 + ((rand() * 3) | 0);
      let tt = t;
      for (let i = 0; i < n; i++) {
        const len = style === 1 ? 0.035 : rr(0.06, 0.13);
        const f0 = base * (style === 2 ? (i % 2 ? 0.8 : 1.0) : rr(0.9, 1.25));
        const f1 = style === 2 ? f0 * 0.97 : f0 * (rand() < 0.55 ? rr(1.2, 1.5) : rr(0.62, 0.8));
        o.frequency.setValueAtTime(f0, tt);
        o.frequency.exponentialRampToValueAtTime(f1, tt + len);
        g.gain.setValueAtTime(0, tt);
        g.gain.linearRampToValueAtTime(0.3, tt + len * 0.3);
        g.gain.linearRampToValueAtTime(0, tt + len);
        tt += len + (style === 1 ? 0.025 : rr(0.04, 0.12));
      }
      o.start(t); o.stop(tt + 0.03);
      o.connect(g); g.connect(d);
      return tt - t + 0.05;
    },
    hoot(d, t, p) {
      const f = rr(330, 390) * p;
      for (let i = 0; i < 2; i++) {
        const t0 = t + i * 0.42, len = i ? 0.5 : 0.22;
        const o = osc('sine', f, t0, t0 + len + 0.1);
        o.frequency.setValueAtTime(f * 1.04, t0); o.frequency.linearRampToValueAtTime(f * 0.96, t0 + len);
        const g = ac.createGain();
        g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(0.4, t0 + 0.05);
        g.gain.linearRampToValueAtTime(0.3, t0 + len * 0.6); g.gain.linearRampToValueAtTime(0, t0 + len + 0.06);
        o.connect(g); g.connect(d);
      }
      return 1.2;
    },
    sparkle(d, t, p) {
      for (let i = 0; i < 6; i++) bell(d, t + i * rr(0.03, 0.07), pick(PENTA) * 4 * p * (rand() < 0.5 ? 1 : 2), 0.5, 'glass', 0.09);
      return 1.6;
    },
    whale(d, t, p) {                                         // long, slow, vocal glides in the far sky
      const lp = filter('lowpass', 850, 2.5); lp.connect(d);
      const calls = 2 + ((rand() * 2) | 0);
      let tt = t;
      for (let c = 0; c < calls; c++) {
        const len = rr(1.9, 3.4), f0 = rr(92, 150) * p, up = rand() < 0.65;
        const f1 = f0 * (up ? rr(1.5, 2.4) : rr(0.58, 0.8)), f2 = f1 * rr(0.82, 1.08);
        const g = ac.createGain();
        g.gain.setValueAtTime(0, tt);
        g.gain.linearRampToValueAtTime(0.5, tt + len * 0.3);
        g.gain.linearRampToValueAtTime(0.36, tt + len * 0.72);
        g.gain.linearRampToValueAtTime(0, tt + len);
        g.connect(lp);
        const vib = osc('sine', rr(4, 6), tt, tt + len + 0.1); const vg = gainNode(f0 * 0.018); vib.connect(vg);
        for (let h = 0; h < 2; h++) {
          const m = h ? 2.01 : 1;
          const o = osc(h ? 'sine' : 'sawtooth', f0 * m, tt, tt + len + 0.1);
          o.frequency.setValueAtTime(f0 * m, tt);
          o.frequency.exponentialRampToValueAtTime(f1 * m, tt + len * 0.62);
          o.frequency.exponentialRampToValueAtTime(f2 * m, tt + len);
          vg.connect(o.frequency);
          const og = gainNode(h ? 0.35 : 0.55); o.connect(og); og.connect(g);
        }
        lp.frequency.setValueAtTime(600, tt); lp.frequency.linearRampToValueAtTime(up ? 1300 : 700, tt + len * 0.6); lp.frequency.linearRampToValueAtTime(650, tt + len);
        tt += len + rr(0.25, 0.9);
      }
      return tt - t + 0.5;
    },
    purr(d, t, p) {                                          // the wisp's happy trill
      const f = 880 * p;
      bell(d, t, f, 0.5, 'soft', 0.2); bell(d, t + 0.09, f * 1.25, 0.5, 'soft', 0.2); bell(d, t + 0.18, f * 1.5, 0.9, 'soft', 0.22);
      return 1.8;
    },
  };
  const REVERB_SEND = { whale: 1.0, chime: 0.5, gong: 0.45, pickup: 0.3, sparkle: 0.5, purr: 0.4, splash: 0.12, impact: 0.08, chirp: 0.15, hoot: 0.5, whoosh: 0.1 };
  const REF_DIST = { whale: 70, gong: 4, chirp: 7, hoot: 9, splash: 3, impact: 2.2, chime: 2.5, sparkle: 2.5, purr: 2.2, step: 1, ui: 1 };

  function play(name, o) {
    if (ac.state !== 'running') { resume(); return null; }
    const fn = SOUNDS[name] || SOUNDS.ui;
    if (voices >= MAX_VOICES && name !== 'gong') return null;
    const vol = Math.max(0, Math.min(2.5, o?.volume ?? 1));
    if (vol <= 0.001) return null;
    const pitch = Math.max(0.2, Math.min(5, o?.pitch ?? 1));
    const v = openVoice(o?.position, vol, REVERB_SEND[name] || 0, o?.refDistance || REF_DIST[name]);
    let dur = 0.5;
    try { dur = fn(v.input, ac.currentTime + 0.004, pitch) || 0.5; } catch (e) { console.warn('[audio] play', name, e); }
    closeVoice(v, dur);
    return v;
  }

  function tone(freq, o) {
    if (ac.state !== 'running') { resume(); return null; }
    if (!(freq > 0) || voices >= MAX_VOICES) return null;
    const dur = Math.max(0.08, Math.min(12, o?.duration ?? 2.2));
    const vol = Math.max(0, Math.min(2, o?.volume ?? 0.5));
    const v = openVoice(o?.position, 1, o?.reverb ?? 0.45, o?.refDistance || 2.5);
    let len = dur;
    try { len = bell(v.input, ac.currentTime + 0.004, freq, dur, o?.type || 'crystal', vol); } catch (e) { console.warn('[audio] tone', e); }
    closeVoice(v, len);
    return v;
  }

  // ───────────────────────── looping emitters ─────────────────────────
  const emitters = [];
  function buildLoop(name, dest, pitch) {
    const srcs = [];
    const t = ac.currentTime;
    const start = (n) => { n.start(t); srcs.push(n); return n; };
    const loopNoise = (buf, rate) => {
      const s = ac.createBufferSource(); s.buffer = buf; s.loop = true; s.playbackRate.value = rate || 1;
      s.start(t, rand() * (buf.duration - 0.2)); srcs.push(s); return s;
    };
    const lfo = (f, depth, param) => {
      const o = ac.createOscillator(); o.frequency.value = f; const g = gainNode(depth);
      o.connect(g); g.connect(param); start(o);
    };
    switch (name) {
      case 'waterfall': case 'falls': {
        const n = loopNoise(pinkBuf, 1.0);
        const lp = filter('lowpass', 1500 * pitch, 0.5), hp = filter('highpass', 110, 0.5);
        const g = gainNode(0.9);
        n.connect(hp); hp.connect(lp); lp.connect(g); g.connect(dest);
        const n2 = loopNoise(whiteBuf, 0.9);
        const bp = filter('bandpass', 3200, 0.7); const g2 = gainNode(0.07);
        n2.connect(bp); bp.connect(g2); g2.connect(dest);
        lfo(0.13, 0.12, g.gain);
        break;
      }
      case 'water': case 'stream': case 'lapping': {
        const n = loopNoise(pinkBuf, 1.3);
        const bp = filter('bandpass', 900 * pitch, 0.8); const g = gainNode(0.35);
        n.connect(bp); bp.connect(g); g.connect(dest);
        lfo(0.21, 0.18, g.gain); lfo(0.33, 0.1, g.gain); lfo(0.17, 250, bp.frequency);
        break;
      }
      case 'fire': {
        const n = loopNoise(pinkBuf, 0.7);
        const lp = filter('lowpass', 700 * pitch, 0.6); const g = gainNode(0.5);
        n.connect(lp); lp.connect(g); g.connect(dest);
        lfo(7.3, 0.12, g.gain); lfo(0.9, 0.15, g.gain);
        break;
      }
      case 'wind': {
        const n = loopNoise(pinkBuf, 0.8);
        const bp = filter('bandpass', 500 * pitch, 0.6); const g = gainNode(0.4);
        n.connect(bp); bp.connect(g); g.connect(dest);
        lfo(0.11, 220, bp.frequency); lfo(0.07, 0.2, g.gain);
        break;
      }
      case 'sparkle': case 'magic': case 'orb': {
        const fs = [1568, 2093, 2637];
        for (let i = 0; i < 3; i++) {
          const o = ac.createOscillator(); o.frequency.value = fs[i] * pitch; const g = gainNode(0.0);
          o.connect(g); g.connect(dest); start(o);
          const off = ac.createConstantSource(); off.offset.value = 0.035; off.connect(g.gain); start(off);
          lfo(0.31 + i * 0.23, 0.035, g.gain);
        }
        break;
      }
      case 'drone': {
        const lp = filter('lowpass', 420, 0.5); lp.connect(dest);
        for (const f of [65.4, 98.1, 130.4]) { const o = ac.createOscillator(); o.type = 'triangle'; o.frequency.value = f * pitch; const g = gainNode(0.2); o.connect(g); g.connect(lp); start(o); }
        break;
      }
      default: { // 'hum' — the warm beating glow of a crystal
        const lp = filter('lowpass', 1400, 0.5); lp.connect(dest);
        const f = 196 * pitch;
        const parts = [[f, 0.22], [f * 1.004, 0.2], [f * 1.5, 0.11], [f * 2.003, 0.07], [f * 3.01, 0.025]];
        for (const [pf, a] of parts) { const o = ac.createOscillator(); o.frequency.value = pf; const g = gainNode(a); o.connect(g); g.connect(lp); start(o); }
        const g2 = gainNode(1); lfo(0.19, 0.25, g2.gain);
        lp.disconnect(); lp.connect(g2); g2.connect(dest);
        break;
      }
    }
    return srcs;
  }
  const LOOP_REF = { waterfall: 5, falls: 5, water: 4, stream: 3, lapping: 5, fire: 2, wind: 6, drone: 5 };
  function attach(object3d, name, o) {
    const vol = o?.volume ?? 1;
    const gain = gainNode(vol);
    const pn = makePanner(null, o?.refDistance || LOOP_REF[name] || 1.2, !!o?.hrtf);
    pn.rolloffFactor = o?.rolloff ?? 1.3;
    gain.connect(pn); pn.connect(ambBus);
    let srcs = [];
    try { srcs = buildLoop(name, gain, o?.pitch ?? 1); } catch (e) { console.warn('[audio] attach', name, e); }
    const em = {
      obj: object3d && object3d.isObject3D ? object3d : null,
      fixed: object3d && !object3d.isObject3D ? resolvePos(object3d)?.clone() : null,
      pn, gain, alive: true,
      setVolume(v) { gain.gain.setTargetAtTime(v, ac.currentTime, 0.1); },
      stop() {
        if (!em.alive) return; em.alive = false;
        const t = ac.currentTime;
        gain.gain.setTargetAtTime(0, t, 0.15);
        for (const s of srcs) { try { s.stop(t + 1); } catch (e) { /* ignore */ } }
        setTimeout(() => { try { gain.disconnect(); pn.disconnect(); } catch (e) { /* ignore */ } }, 1200);
        const i = emitters.indexOf(em); if (i >= 0) emitters.splice(i, 1);
      },
    };
    if (em.fixed) setPannerPos(pn, em.fixed.x, em.fixed.y, em.fixed.z);
    emitters.push(em);
    return em;
  }

  // ───────────────────────── ambience ─────────────────────────
  // Wind: two decorrelated filtered-noise beds, non-spatial.
  const wind = [];
  for (let i = 0; i < 2; i++) {
    const s = ac.createBufferSource(); s.buffer = pinkBuf; s.loop = true; s.playbackRate.value = i ? 0.83 : 1.0;
    const lp = filter('lowpass', 500, 0.3), hp = filter('highpass', 90, 0.5);
    const g = gainNode(0.2);
    s.connect(hp); hp.connect(lp); lp.connect(g);
    if (ac.createStereoPanner) { const sp = ac.createStereoPanner(); sp.pan.value = i ? 0.6 : -0.6; g.connect(sp); sp.connect(ambBus); }
    else g.connect(ambBus);
    s.start(0, i * 1.7);
    wind.push({ lp, g });
  }
  // Lagoon lapping: one emitter that slides along the shore to the point nearest the listener.
  const LAGOON = { x: 0, z: -25, r: 11 };
  const lagoonPos = new THREE.Vector3(LAGOON.x, 0, LAGOON.z);
  const lagoon = attach(lagoonPos, 'lapping', { volume: 0.9, refDistance: 5, rolloff: 1.4 });
  lagoon.fixed = null; // positioned manually each frame

  // Waterfalls: found by scene name, or supplied by the environment (terrain.waterfalls = [Vector3...]).
  const fallsFound = new Set();
  function scanWaterfalls() {
    const terr = ctx.get('terrain');
    const list = terr?.waterfalls || ctx.get('environment')?.waterfalls;
    if (Array.isArray(list)) {
      for (const p of list) { if (p && !fallsFound.has(p) && fallsFound.size < 4) { fallsFound.add(p); attach(p, 'waterfall', { volume: 1, refDistance: 12 }); } }
    }
    // distant islets that carry a waterfall (terrain.islets = [{x,y,z,r,fall,fallAng}]): the nearest three hum faintly
    const islets = terr?.islets;
    if (Array.isArray(islets) && !fallsFound.has(islets)) {
      fallsFound.add(islets);
      const falls = islets.filter((I) => I && I.fall && Number.isFinite(I.x)).sort((A, B) => Math.hypot(A.x, A.z) - Math.hypot(B.x, B.z)).slice(0, 3);
      for (const I of falls) {
        const ang = Number.isFinite(I.fallAng) ? I.fallAng : Math.atan2(-I.z, -I.x), r = I.r || 10;
        attach({ x: I.x + Math.cos(ang) * r, y: (I.y || 0) - 6, z: I.z + Math.sin(ang) * r }, 'waterfall', { volume: 1.2, refDistance: 16, rolloff: 1 });
      }
    }
    ctx.scene.traverse((o) => {
      if (fallsFound.size >= 6 || fallsFound.has(o)) return;
      if (!/waterfall/i.test(o.name || '') || (o.parent && fallsFound.has(o.parent))) return;
      const e = o.matrixWorld.elements;
      if (Math.abs(e[12]) + Math.abs(e[13]) + Math.abs(e[14]) < 0.01) return;   // merged mesh at the origin: no usable position
      fallsFound.add(o); attach(o, 'waterfall', { volume: 1 });
    });
  }
  ctx.on('ready', () => { scanWaterfalls(); setTimeout(scanWaterfalls, 4000); });

  // Night layers (built at dusk, torn down at dawn so the day costs nothing).
  let night = null;
  function buildNight() {
    const t = ac.currentTime;
    const out = gainNode(0); out.connect(ambBus);
    const srcs = [];
    const mk = (type, f) => { const o = ac.createOscillator(); o.type = type; o.frequency.value = f; o.start(t); srcs.push(o); return o; };
    // crickets: carrier × fast pulse × slow phrase gate, three individuals around the plaza
    for (let i = 0; i < 3; i++) {
      const a = rr(0, Math.PI * 2), r = rr(9, 22);
      const pn = makePanner({ x: Math.cos(a) * r, y: 0.3, z: Math.sin(a) * r }, 5, false);
      const car = mk('sine', rr(3900, 4700));
      const pulse = gainNode(0), gate = gainNode(0), lvl = gainNode(0.085);
      const fast = mk('sine', rr(24, 33)); const fg = gainNode(0.5); fast.connect(fg); fg.connect(pulse.gain);
      const off = ac.createConstantSource(); off.offset.value = 0.5; off.start(t); srcs.push(off); off.connect(pulse.gain);
      const slow = mk('square', rr(0.7, 1.5)); const sg = gainNode(0.5); slow.connect(sg); sg.connect(gate.gain); off.connect(gate.gain);
      car.connect(pulse); pulse.connect(gate); gate.connect(lvl); lvl.connect(pn); pn.connect(out);
    }
    // soft night pad: open fifths breathing slowly
    const pad = gainNode(0.5); const lp = filter('lowpass', 600, 0.4);
    pad.connect(lp); lp.connect(out);
    const send = gainNode(0.5); lp.connect(send); send.connect(reverbIn);
    const fs = [110, 164.81, 220.6, 329.2, 493.9];
    for (let i = 0; i < fs.length; i++) {
      const o = mk(i < 2 ? 'triangle' : 'sine', fs[i]);
      const g = gainNode(0.035 / (1 + i * 0.3));
      const l = mk('sine', 0.05 + i * 0.023); const lg = gainNode(0.02 / (1 + i * 0.3)); l.connect(lg); lg.connect(g.gain);
      o.connect(g); g.connect(pad);
    }
    return { out, srcs };
  }
  function destroyNight() {
    if (!night) return;
    const n = night; night = null;
    const t = ac.currentTime;
    n.out.gain.setTargetAtTime(0, t, 0.5);
    for (const s of n.srcs) { try { s.stop(t + 3); } catch (e) { /* ignore */ } }
    setTimeout(() => { try { n.out.disconnect(); } catch (e) { /* ignore */ } }, 3500);
  }

  // day amount 0..1 from the sky service (1 = full day)
  let day = 1;
  function computeDay() {
    const sky = ctx.get('sky');
    if (!sky || typeof sky.timeOfDay !== 'function') return 1;
    const t = sky.timeOfDay();
    const h = Math.sin((t - 0.25) * Math.PI * 2);   // sun height: 1 at noon, -1 at midnight
    const k = Math.max(0, Math.min(1, (h + 0.12) / 0.3));
    return k * k * (3 - 2 * k);
  }

  let nextBirdT = 1e9, nextHootT = 1e9;
  const _p = new THREE.Vector3();
  function ambienceTick(t) {
    day = computeDay();
    const nightAmt = 1 - day;
    // wind gusts: slow incommensurate sines; windier up high and a touch at night
    const gust = 0.5 + 0.3 * Math.sin(t * 0.13) + 0.2 * Math.sin(t * 0.31 + 1.3) + 0.12 * Math.sin(t * 0.71 + 4);
    const high = Math.max(0, Math.min(1, (ly - 4) / 25));
    for (let i = 0; i < 2; i++) {
      const gg = Math.max(0.05, gust + (i ? 0.12 * Math.sin(t * 0.23) : 0));
      wind[i].lp.frequency.setTargetAtTime(260 + 620 * gg + 300 * high, t, 0.6);
      wind[i].g.gain.setTargetAtTime(0.11 + 0.24 * gg + 0.16 * high + 0.04 * nightAmt, t, 0.6);
    }
    // night layers
    if (nightAmt > 0.02 && !night) night = buildNight();
    if (night) {
      night.out.gain.setTargetAtTime(nightAmt, t, 0.8);
      if (nightAmt <= 0.01) destroyNight();
    }
    // birdsong from the trees by day
    if (t > nextBirdT) {
      const chorus = t < chorusUntil;
      nextBirdT = chorus ? t + rr(0.25, 1.1) : t + rr(1.2, 5.5) / Math.max(0.15, day);
      if ((day > 0.12 || chorus) && voices < 12) {
        const a = rr(0, Math.PI * 2), r = rr(7, 26);
        _p.set(lx + Math.cos(a) * r, 0, lz + Math.sin(a) * r);
        const terr = ctx.get('terrain');
        let gy = 0; try { gy = terr?.getHeight?.(_p.x, _p.z) ?? 0; } catch (e) { gy = 0; }
        _p.y = (Number.isFinite(gy) ? gy : 0) + rr(3, 9);
        play('chirp', { position: _p, volume: rr(0.25, 0.6) * (chorus ? Math.max(day, 0.6) : day), pitch: rr(0.8, 1.25) });
        if (!chorus && rand() < 0.35) nextBirdT = t + rr(0.25, 0.6);     // call and answer
      }
    }
    if (t > nextHootT) {
      nextHootT = t + rr(18, 45);
      if (nightAmt > 0.7) {
        const a = rr(0, Math.PI * 2);
        _p.set(lx + Math.cos(a) * 28, ly + 8, lz + Math.sin(a) * 28);
        play('hoot', { position: _p, volume: 0.5 });
      }
    }
  }

  // ───────────────────────── generative music ─────────────────────────
  // C major pentatonic; pads move I → vi → IV → Vsus, sparse plucks drift over the top.
  const C3 = 130.81;
  const semi = (n) => C3 * Math.pow(2, n / 12);
  const PENTA = [0, 2, 4, 7, 9].map(semi);                   // C3 D3 E3 G3 A3 (octave-shift as needed)
  const CHORDS = [
    [0, 7, 14, 16],      // C  G  D  E   (Cadd9)
    [-3, 4, 7, 12],      // A  E  G  C   (Am7)
    [-7, 0, 9, 16],      // F  C  A  E   (Fmaj7)
    [-5, 2, 9, 12],      // G  D  A  C   (Gsus)
    [0, 7, 12, 16],      // C  G  C  E
    [-3, 4, 12, 14],     // A  E  C  D   (Am add4)
  ];
  const MUSIC_LEVEL = 0.6;
  let musicOnFlag = !ctx.params?.has('nomusic');
  let nextChordT = 1e9, nextPluckT = 1e9, chordIx = 0, phrase = 0;
  let lastNoteT = -100, lastEchoT = -100;
  const heard = [];                                          // recent xylophone freqs, folded to one octave band

  function padChord(t, notes, dur) {
    const atk = dur * 0.3, rel = dur * 0.45;
    const lp = filter('lowpass', 500, 0.5);
    lp.frequency.setValueAtTime(380, t);
    lp.frequency.linearRampToValueAtTime(950 + 500 * day, t + dur * 0.5);
    lp.frequency.linearRampToValueAtTime(420, t + dur + rel);
    const g = ac.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.1, t + atk);
    g.gain.setValueAtTime(0.1, t + dur);
    g.gain.linearRampToValueAtTime(0, t + dur + rel);
    lp.connect(g); g.connect(musicBus);
    const end = t + dur + rel + 0.1;
    for (let i = 0; i < notes.length; i++) {
      const f = semi(notes[i]) * (day < 0.3 && i > 1 ? 0.5 : 1);  // darker voicing at night
      const a = osc('triangle', f, t, end); a.detune.value = -5;
      const b = osc('sine', f, t, end); b.detune.value = 6;
      const vg = gainNode(i === 0 ? 0.6 : 0.42);
      a.connect(vg); b.connect(vg); vg.connect(lp);
    }
    setTimeout(() => { try { g.disconnect(); } catch (e) { /* ignore */ } }, (end - ac.currentTime + 0.5) * 1000);
  }
  function musicNote(t, f, type, vol, dur) {
    const g = gainNode(1);
    let out = g;
    if (ac.createStereoPanner) { const sp = ac.createStereoPanner(); sp.pan.value = rr(-0.7, 0.7); g.connect(sp); out = sp; }
    out.connect(musicBus);
    const len = bell(g, t, f, dur, type, vol);
    setTimeout(() => { try { out.disconnect(); g.disconnect(); } catch (e) { /* ignore */ } }, (t - ac.currentTime + len + 0.5) * 1000);
  }
  function foldTo(f, lo, hi) { while (f < lo) f *= 2; while (f >= hi) f /= 2; return f; }
  function musicTick(t) {
    if (!musicOnFlag) return;
    if (t > nextChordT) {
      const dur = rr(11, 15);
      padChord(t + 0.05, CHORDS[chordIx], dur);
      chordIx = rand() < 0.75 ? (chordIx + 1) % 4 : (4 + ((rand() * 2) | 0));
      nextChordT = t + dur * 0.92;
    }
    if (t > nextPluckT) {
      // let the player lead: stay quiet while they are playing the xylophone
      if (t - lastNoteT < 2.5) { nextPluckT = t + 1.5; return; }
      const useHeard = heard.length >= 3 && t - lastNoteT < 90 && rand() < 0.65;
      const n = phrase > 0 ? 1 : (rand() < 0.3 ? 3 : rand() < 0.5 ? 2 : 1);
      let tt = t + 0.05;
      for (let i = 0; i < n; i++) {
        let f = useHeard ? pick(heard) : pick(PENTA) * 2;
        f = foldTo(f, 261, 523) * (rand() < (day > 0.5 ? 0.45 : 0.2) ? 2 : 1);
        musicNote(tt, f, day > 0.4 ? (rand() < 0.6 ? 'pluck' : 'crystal') : 'soft', rr(0.07, 0.13), rr(1.6, 3));
        tt += pick([0.3, 0.45, 0.6, 0.9]);
      }
      nextPluckT = t + rr(2.5, 7.5) * (day > 0.4 ? 1 : 1.7);
    }
  }

  // The world answers the xylophone: a soft octave echo, then a fifth, like the stones humming back.
  ctx.on('note', (d) => {
    if (ac.state !== 'running' || !d) return;
    const f = d.freq;
    if (!(f > 20)) return;
    const t = ac.currentTime;
    lastNoteT = t;
    heard.push(foldTo(f, 261, 523)); if (heard.length > 8) heard.shift();
    if (!musicOnFlag || t - lastEchoT < 0.16) return;
    lastEchoT = t;
    const up = f < 700 ? 2 : 1;
    musicNote(t + 0.34, f * up, 'soft', 0.085, 1.8);
    musicNote(t + 0.68, f * (f < 900 ? 1.5 : 0.75), 'soft', 0.055, 2.2);
    if (rand() < 0.3) musicNote(t + 1.02, f * (f < 500 ? 4 : 2), 'glass', 0.03, 1.5);
  });

  // After the gong, the music holds its breath and lets it ring, then answers with one low note.
  ctx.on('gong', () => {
    if (ac.state !== 'running') return;
    const t = ac.currentTime;
    lastNoteT = t + 2.5;
    if (musicOnFlag) musicNote(t + 2.2, semi(-12), 'soft', 0.1, 5);
  });

  // A short welcome: rising pentatonic bells over an opening chord. Played once when sound first starts and on entering VR.
  let lastWelcome = -100;
  function welcome() {
    if (ac.state !== 'running') return;
    const t = ac.currentTime;
    if (t - lastWelcome < 15) return;
    lastWelcome = t;
    const g = gainNode(1), send = gainNode(0.7);
    g.connect(sfxBus); g.connect(send); send.connect(reverbIn);
    const motif = [12, 19, 26, 28, 31, 36, 40];                 // C4 G4 D5 E5 G5 C6 E6
    let tt = t + 0.5, len = 0;
    for (let i = 0; i < motif.length; i++) {
      len = bell(g, tt, semi(motif[i]), 2.6, i > 4 ? 'glass' : 'crystal', 0.2 - i * 0.012);
      tt += i < 4 ? 0.3 : 0.42;
    }
    bell(g, t + 0.5, semi(0), 5, 'soft', 0.16); bell(g, t + 0.5, semi(7), 5, 'soft', 0.1);
    if (musicOnFlag) { padChord(t + 0.3, CHORDS[0], 9); nextChordT = Math.max(nextChordT, t + 8); nextPluckT = Math.max(nextPluckT, t + 6); }
    setTimeout(() => { try { g.disconnect(); send.disconnect(); } catch (e) { /* ignore */ } }, (tt - t + len + 1) * 1000);
  }
  // Dawn chorus: for a minute after daybreak the trees are full of song. Nightfall gets a small falling phrase.
  let chorusUntil = -1;
  ctx.on('daybreak', () => { if (ac.state === 'running') chorusUntil = ac.currentTime + 55; });
  ctx.on('nightfall', () => {
    if (ac.state !== 'running' || !musicOnFlag) return;
    const t = ac.currentTime;
    musicNote(t + 0.2, semi(21), 'soft', 0.1, 3); musicNote(t + 0.9, semi(16), 'soft', 0.09, 3); musicNote(t + 1.7, semi(9), 'soft', 0.1, 5);
  });

  function setMusic(on) {
    musicOnFlag = on === undefined || on === null || typeof on !== 'boolean' ? !musicOnFlag : on;
    const t = ac.currentTime;
    musicBus.gain.cancelScheduledValues(t);
    musicBus.gain.setTargetAtTime(musicOnFlag && started ? MUSIC_LEVEL : 0, t, musicOnFlag ? 1.2 : 0.5);
    if (musicOnFlag) { nextChordT = t + 0.3; nextPluckT = t + 4; }
    return musicOnFlag;
  }
  ctx.on('music-toggle', (d) => {
    const v = typeof d === 'boolean' ? d : (d && typeof d.on === 'boolean' ? d.on : undefined);
    setMusic(v);
    if (ac.state === 'running') play('ui', { volume: 0.8, pitch: musicOnFlag ? 1.2 : 0.8 });
  });

  // ───────────────────────── per-frame ─────────────────────────
  let lx = 0, ly = 1.6, lz = 0;
  let tickAcc = 0;
  const L = ac.listener;
  const hasAP = !!L.positionX;
  ctx.onUpdate((dt) => {
    // listener follows the head (camera world matrix; XR pose is applied to it by three)
    const e = camera.matrixWorld.elements;
    lx = e[12]; ly = e[13]; lz = e[14];
    if (ac.state !== 'running') return;
    if (!started) onRunning();
    let fx = -e[8], fy = -e[9], fz = -e[10];
    const fl = Math.hypot(fx, fy, fz) || 1; fx /= fl; fy /= fl; fz /= fl;
    let ux = e[4], uy = e[5], uz = e[6];
    const ul = Math.hypot(ux, uy, uz) || 1; ux /= ul; uy /= ul; uz /= ul;
    if (hasAP) {
      L.positionX.value = lx; L.positionY.value = ly; L.positionZ.value = lz;
      L.forwardX.value = fx; L.forwardY.value = fy; L.forwardZ.value = fz;
      L.upX.value = ux; L.upY.value = uy; L.upZ.value = uz;
    } else {
      L.setPosition(lx, ly, lz); L.setOrientation(fx, fy, fz, ux, uy, uz);
    }
    // emitters follow their objects
    for (let i = 0; i < emitters.length; i++) {
      const em = emitters[i];
      if (em.obj) { const m = em.obj.matrixWorld.elements; setPannerPos(em.pn, m[12], m[13], m[14]); }
    }
    // lagoon emitter: nearest point on the shore ring to the listener
    {
      const terr = ctx.get('terrain');
      const lg = terr && terr.lagoon;
      if (lg && Number.isFinite(lg.x) && Number.isFinite(lg.z)) { LAGOON.x = lg.x; LAGOON.z = lg.z; if (lg.radius > 2) LAGOON.r = lg.radius - 0.5; }
      const dx = lx - LAGOON.x, dz = lz - LAGOON.z;
      const d = Math.hypot(dx, dz) || 1;
      const r = Math.min(d, LAGOON.r);
      const wl = terr && Number.isFinite(terr.waterLevel) ? terr.waterLevel : 0;
      setPannerPos(lagoon.pn, LAGOON.x + (dx / d) * r, wl, LAGOON.z + (dz / d) * r);
    }
    tickAcc += dt;
    if (tickAcc > 0.25) {
      tickAcc = 0;
      const t = ac.currentTime;
      ambienceTick(t);
      musicTick(t);
    }
  });

  ctx.provide('audio', {
    ctx: ac, play, tone, attach, resume, setMusic,
    musicOn: () => musicOnFlag,
    setMaster(v) { master.gain.setTargetAtTime(v, ac.currentTime, 0.05); },
    // debugging aids
    _master: master, _stats: () => ({ state: ac.state, voices, emitters: emitters.length, day, night: !!night, music: musicOnFlag }),
  });
}

// Native packaged builds (webxr-to-native) have a smaller Web Audio graph: stand in for what's missing.
function polyfill(ac) {
  if (!ac.createConstantSource) {
    let one = null;
    ac.createConstantSource = () => {
      if (!one) { one = ac.createBuffer(1, 256, ac.sampleRate); one.getChannelData(0).fill(1); }
      const src = ac.createBufferSource(); src.buffer = one; src.loop = true;
      const g = ac.createGain(); src.connect(g);
      return { offset: g.gain, connect: (d) => g.connect(d), disconnect: () => g.disconnect(),
        start: (t) => src.start(t), stop: (t) => src.stop(t), set onended(f) { src.onended = f; } };
    };
  }
  if (!ac.createConvolver) { // no reverb: a silent send keeps the graph wiring intact
    ac.createConvolver = () => { const g = ac.createGain(); g.gain.value = 0; return g; };
  }
}
