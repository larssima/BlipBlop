// BlipBlop synth: builds game sounds from scratch out of a few parameters.
const Synth = (() => {
  const PARAMS = {
    wave: { label: 'Wave', type: 'select', options: ['square', 'saw', 'triangle', 'sine', 'noise'], def: 'square' },
    freq: { label: 'Pitch', min: 40, max: 4000, def: 440, unit: 'Hz', log: true },
    slide: { label: 'Slide', min: -48, max: 48, step: 1, def: 0, unit: 'st' },
    duty: { label: 'Pulse width', min: 5, max: 50, step: 1, def: 50, unit: '%' },
    arp: { label: 'Jump to', min: -24, max: 24, step: 1, def: 0, unit: 'st' },
    arpAt: { label: 'Jump at', min: 0, max: 100, step: 1, def: 50, unit: '%' },
    vibDepth: { label: 'Vibrato', min: 0, max: 12, step: 0.5, def: 0, unit: 'st' },
    vibRate: { label: 'Vib. rate', min: 1, max: 40, step: 0.5, def: 8, unit: 'Hz' },
    repeat: { label: 'Repeat', min: 1, max: 8, step: 1, def: 1, unit: 'x' },
    attack: { label: 'Attack', min: 0, max: 500, step: 1, def: 5, unit: 'ms' },
    sustain: { label: 'Sustain', min: 0, max: 1500, step: 5, def: 120, unit: 'ms' },
    decay: { label: 'Decay', min: 0, max: 2000, step: 5, def: 150, unit: 'ms' },
    punch: { label: 'Punch', min: 0, max: 100, step: 1, def: 0, unit: '%' },
    cutoff: { label: 'Low-pass', min: 200, max: 20000, def: 20000, unit: 'Hz', log: true },
  };

  const defaults = () => Object.fromEntries(Object.entries(PARAMS).map(([k, d]) => [k, d.def]));

  function render(p, sampleRate) {
    const sr = sampleRate;
    const att = p.attack / 1000, sus = p.sustain / 1000, dec = p.decay / 1000;
    const total = Math.max(0.02, att + sus + dec);
    const len = Math.round(total * sr);
    const buf = new AudioBuffer({ numberOfChannels: 1, length: len, sampleRate: sr });
    const d = buf.getChannelData(0);
    const period = total / p.repeat;
    const lpA = 1 - Math.exp((-2 * Math.PI * Math.min(p.cutoff, sr * 0.45)) / sr);
    let phase = 0, noiseVal = Math.random() * 2 - 1, lp = 0;

    for (let i = 0; i < len; i++) {
      const t = i / sr;
      const frac = (t % period) / period;               // position inside the current repeat
      let st = p.slide * frac;
      if (p.arp && frac >= p.arpAt / 100) st += p.arp;
      if (p.vibDepth) st += p.vibDepth * Math.sin(2 * Math.PI * p.vibRate * t);
      const f = Math.min(sr * 0.45, p.freq * 2 ** (st / 12));

      phase += (p.wave === 'noise' ? f * 8 : f) / sr;
      if (phase >= 1) {
        phase -= Math.floor(phase);
        if (p.wave === 'noise') noiseVal = Math.random() * 2 - 1;
      }
      let s;
      switch (p.wave) {
        case 'square': s = phase < p.duty / 100 ? 1 : -1; break;
        case 'saw': s = 2 * phase - 1; break;
        case 'triangle': s = 1 - 4 * Math.abs(phase - 0.5); break;
        case 'sine': s = Math.sin(2 * Math.PI * phase); break;
        default: s = noiseVal;
      }

      let env;
      if (t < att) env = t / att;
      else if (t < att + sus) env = 1 + (p.punch / 100) * (1 - (t - att) / Math.max(sus, 1e-4));
      else env = Math.max(0, 1 - (t - att - sus) / Math.max(dec, 1e-4));

      lp += lpA * (s - lp);
      d[i] = lp * env;
    }
    // De-click the very end and set a sensible level.
    const fade = Math.min(len, Math.round(sr * 0.004));
    for (let i = 0; i < fade; i++) d[len - 1 - i] *= i / fade;
    let peak = 0;
    for (let i = 0; i < len; i++) peak = Math.max(peak, Math.abs(d[i]));
    if (peak > 0) for (let i = 0; i < len; i++) d[i] *= 0.8 / peak;
    return buf;
  }

  // Random helpers.
  const r = (a, b) => a + Math.random() * (b - a);
  const ri = (a, b) => Math.round(r(a, b));
  const pick = (...xs) => xs[Math.floor(Math.random() * xs.length)];
  const chance = (x) => Math.random() < x;

  // Each category returns a fresh random sound of that kind.
  const CATEGORIES = {
    Pickup: () => ({
      wave: pick('square', 'square', 'saw', 'triangle'), freq: r(700, 1500), duty: ri(25, 50),
      arp: ri(4, 12), arpAt: ri(20, 50), attack: 0, sustain: ri(30, 100), decay: ri(100, 300), punch: ri(30, 60),
    }),
    Laser: () => ({
      wave: pick('square', 'saw', 'sine'), freq: r(600, 2200), slide: ri(-40, -20), duty: ri(10, 40),
      attack: 0, sustain: ri(50, 150), decay: ri(50, 200), punch: ri(0, 40),
      vibDepth: chance(0.3) ? r(1, 4) : 0, vibRate: r(10, 30),
    }),
    Explosion: () => ({
      wave: 'noise', freq: r(60, 250), slide: ri(-18, -4), attack: 0, sustain: ri(50, 250),
      decay: ri(400, 1100), punch: ri(40, 80), cutoff: r(1500, 7000),
      repeat: chance(0.25) ? 2 : 1,
    }),
    'Power-up': () => ({
      wave: pick('square', 'triangle', 'saw'), freq: r(200, 500), slide: ri(12, 24), duty: ri(20, 50),
      repeat: chance(0.6) ? ri(2, 5) : 1, vibDepth: chance(0.4) ? r(0.5, 2) : 0, vibRate: r(8, 20),
      attack: 0, sustain: ri(200, 450), decay: ri(100, 300),
    }),
    Hit: () => ({
      wave: pick('noise', 'noise', 'square', 'saw'), freq: r(100, 500), slide: ri(-24, -8),
      attack: 0, sustain: ri(10, 50), decay: ri(80, 220), punch: ri(30, 70), cutoff: r(2000, 12000),
    }),
    Jump: () => ({
      wave: 'square', freq: r(200, 450), slide: ri(10, 20), duty: ri(20, 50),
      attack: 0, sustain: ri(80, 160), decay: ri(80, 160),
    }),
    Blip: () => ({
      wave: pick('square', 'sine', 'triangle'), freq: r(500, 1600), duty: ri(25, 50),
      attack: 0, sustain: ri(20, 60), decay: ri(30, 90),
    }),
    Alarm: () => ({
      wave: pick('square', 'saw'), freq: r(400, 900), slide: ri(-7, 7), repeat: ri(3, 6),
      attack: 5, sustain: ri(600, 1100), decay: ri(50, 150), cutoff: r(3000, 9000),
    }),
    Whoosh: () => ({
      wave: 'noise', freq: r(900, 2500), slide: ri(-10, 10), attack: ri(60, 180), sustain: ri(20, 80),
      decay: ri(150, 350), cutoff: r(1800, 5000),
    }),
    Engine: () => ({
      wave: pick('saw', 'square'), freq: r(40, 90), duty: ri(20, 50), vibDepth: r(0.3, 1), vibRate: r(15, 30),
      attack: 20, sustain: ri(1000, 1500), decay: ri(80, 150), cutoff: r(800, 2500),
    }),
    Random: () => {
      const out = {};
      for (const [k, d] of Object.entries(PARAMS)) {
        if (d.type === 'select') out[k] = pick(...d.options);
        else if (d.log) out[k] = d.min * (d.max / d.min) ** Math.random();
        else out[k] = r(d.min, d.max);
      }
      out.repeat = chance(0.7) ? 1 : ri(2, 4);
      out.attack = r(0, 60); out.sustain = r(30, 400); out.decay = r(50, 600);
      out.vibDepth = chance(0.6) ? 0 : r(0, 4);
      out.arp = chance(0.6) ? 0 : ri(-12, 12);
      out.cutoff = chance(0.6) ? 20000 : out.cutoff;
      return roundAll(out);
    },
  };

  function roundAll(p) {
    for (const [k, d] of Object.entries(PARAMS)) {
      if (d.type === 'select') continue;
      const step = d.log ? 1 : d.step;
      p[k] = Math.max(d.min, Math.min(d.max, Math.round(p[k] / step) * step));
    }
    return p;
  }

  function generate(category) {
    return roundAll({ ...defaults(), ...CATEGORIES[category]() });
  }

  // Nudge every slider a little: same kind of sound, slightly different.
  function mutate(p) {
    const out = { ...p };
    for (const [k, d] of Object.entries(PARAMS)) {
      if (d.type === 'select' || k === 'repeat') continue;
      if (d.log) out[k] = p[k] * 2 ** r(-0.25, 0.25);
      else out[k] = p[k] + r(-0.08, 0.08) * (d.max - d.min);
    }
    return roundAll(out);
  }

  return { PARAMS, CATEGORIES, defaults, render, generate, mutate };
})();
