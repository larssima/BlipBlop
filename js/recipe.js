// BlipBlop recipe synth: an open-ended sound description the AI (or you) can write.
// A recipe is a few layers playing together. Each layer fires one or more events
// (a chirp, a raindrop, a footstep crunch); each event has its own pitch and volume curve.
// Layers also have a curve over the whole sound (gusts, swells) and a moving filter.
const Recipe = (() => {
  const SOURCES = ['sine', 'triangle', 'square', 'saw', 'pulse', 'noise', 'pink', 'brown'];
  const FILTERS = ['none', 'lowpass', 'highpass', 'bandpass'];
  const LIMITS = { duration: [0.02, 10], layers: 6, points: 16, count: [1, 600] };

  const LAYER_DEFAULTS = {
    source: 'sine', count: 1, timing: 'even', start: 0, end: 1,
    eventLength: 0.2, lengthRandom: 0,
    pitch: [{ t: 0, hz: 440 }], pitchRandom: 0, vibratoDepth: 0, vibratoRate: 6,
    fmRatio: 2, fmDepth: 0,
    volume: [{ t: 0, level: 0 }, { t: 0.05, level: 1 }, { t: 1, level: 0 }],
    gain: 0.8, gainRandom: 0,
    shape: [{ t: 0, level: 1 }, { t: 1, level: 1 }],
    filter: 'none', filterFreq: [{ t: 0, hz: 2000 }], filterQ: 0.7,
  };

  const clamp = (v, lo, hi, def) => (Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : def);

  function points(list, key, lo, hi, fallback) {
    if (!Array.isArray(list) || !list.length) return fallback.map((p) => ({ ...p }));
    return list.slice(0, LIMITS.points)
      .filter((p) => p && Number.isFinite(p.t) && Number.isFinite(p[key]))
      .map((p) => ({ t: clamp(p.t, 0, 1, 0), [key]: clamp(p[key], lo, hi, lo) }))
      .sort((a, b) => a.t - b.t);
  }

  // Make any recipe (from the AI, a file, or hand edits) safe to render.
  function sanitize(r) {
    const out = {
      duration: clamp(r?.duration, ...LIMITS.duration, 1),
      layers: [],
    };
    for (const l of (Array.isArray(r?.layers) ? r.layers : []).slice(0, LIMITS.layers)) {
      const d = LAYER_DEFAULTS;
      const layer = {
        source: SOURCES.includes(l.source) ? l.source : d.source,
        count: Math.round(clamp(l.count, ...LIMITS.count, 1)),
        timing: l.timing === 'random' ? 'random' : 'even',
        start: clamp(l.start, 0, 1, 0),
        end: clamp(l.end, 0, 1, 1),
        eventLength: clamp(l.eventLength, 0.002, 10, d.eventLength),
        lengthRandom: clamp(l.lengthRandom, 0, 1, 0),
        pitch: points(l.pitch, 'hz', 20, 16000, d.pitch),
        pitchRandom: clamp(l.pitchRandom, 0, 24, 0),
        vibratoDepth: clamp(l.vibratoDepth, 0, 12, 0),
        vibratoRate: clamp(l.vibratoRate, 0, 80, 6),
        fmRatio: clamp(l.fmRatio, 0.1, 16, 2),
        fmDepth: clamp(l.fmDepth, 0, 20, 0),
        volume: points(l.volume, 'level', 0, 1, d.volume),
        gain: clamp(l.gain, 0, 1, d.gain),
        gainRandom: clamp(l.gainRandom, 0, 1, 0),
        shape: points(l.shape, 'level', 0, 1, d.shape),
        filter: FILTERS.includes(l.filter) ? l.filter : 'none',
        filterFreq: points(l.filterFreq, 'hz', 20, 18000, d.filterFreq),
        filterQ: clamp(l.filterQ, 0.1, 30, 0.7),
      };
      if (layer.end < layer.start) [layer.start, layer.end] = [layer.end, layer.start];
      out.layers.push(layer);
    }
    if (!out.layers.length) out.layers.push(sanitize({ layers: [{}] }).layers[0]);
    return out;
  }

  // Curve lookup: linear for levels, logarithmic (musical) for frequencies.
  function curve(pts, key, x, log) {
    if (x <= pts[0].t) return pts[0][key];
    const last = pts[pts.length - 1];
    if (x >= last.t) return last[key];
    for (let i = 1; i < pts.length; i++) {
      if (x <= pts[i].t) {
        const a = pts[i - 1], b = pts[i];
        const f = (x - a.t) / Math.max(1e-9, b.t - a.t);
        return log ? a[key] * (b[key] / a[key]) ** f : a[key] + (b[key] - a[key]) * f;
      }
    }
    return last[key];
  }

  function wave(src, p) {
    p -= Math.floor(p);
    switch (src) {
      case 'sine': return Math.sin(2 * Math.PI * p);
      case 'triangle': return 1 - 4 * Math.abs(p - 0.5);
      case 'square': return p < 0.5 ? 1 : -1;
      case 'saw': return 2 * p - 1;
      case 'pulse': return p < 0.12 ? 1 : -0.14;
      default: return 0;
    }
  }

  // Noise generators with memory (pink and brown need state).
  function noiseGen(kind) {
    let b0 = 0, b1 = 0, b2 = 0, brown = 0;
    return () => {
      const w = Math.random() * 2 - 1;
      if (kind === 'pink') {
        b0 = 0.99765 * b0 + w * 0.099046;
        b1 = 0.963 * b1 + w * 0.2965164;
        b2 = 0.57 * b2 + w * 1.0526913;
        return (b0 + b1 + b2 + w * 0.1848) * 0.25;
      }
      if (kind === 'brown') {
        brown = (brown + 0.02 * w) / 1.02;
        return brown * 3.5;
      }
      return w;
    };
  }

  // RBJ biquad, coefficients refreshed as the filter frequency moves.
  function filterLayer(buf, sr, layer, duration) {
    if (layer.filter === 'none') return;
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0, b0, b1, b2, a1, a2;
    const Q = layer.filterQ;
    const update = (f) => {
      const w = 2 * Math.PI * Math.min(f, sr * 0.45) / sr;
      const cos = Math.cos(w), alpha = Math.sin(w) / (2 * Q);
      let nb0, nb1, nb2;
      if (layer.filter === 'lowpass') { nb0 = (1 - cos) / 2; nb1 = 1 - cos; nb2 = nb0; }
      else if (layer.filter === 'highpass') { nb0 = (1 + cos) / 2; nb1 = -(1 + cos); nb2 = nb0; }
      else { nb0 = alpha; nb1 = 0; nb2 = -alpha; }
      const a0 = 1 + alpha;
      b0 = nb0 / a0; b1 = nb1 / a0; b2 = nb2 / a0; a1 = (-2 * cos) / a0; a2 = (1 - alpha) / a0;
    };
    for (let i = 0; i < buf.length; i++) {
      if ((i & 31) === 0) update(curve(layer.filterFreq, 'hz', Math.min(1, i / sr / duration), true));
      const x = buf[i];
      const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
      x2 = x1; x1 = x; y2 = y1; y1 = y;
      buf[i] = y;
    }
  }

  function renderLayer(layer, sr, duration, totalLen) {
    const buf = new Float32Array(totalLen);
    const isNoise = ['noise', 'pink', 'brown'].includes(layer.source);
    const noise = noiseGen(layer.source);
    const rnd = () => Math.random() * 2 - 1;

    for (let e = 0; e < layer.count; e++) {
      const at = layer.timing === 'random'
        ? layer.start + Math.random() * (layer.end - layer.start)
        : layer.start + (layer.count > 1 ? (e / (layer.count - 1)) * (layer.end - layer.start) : 0);
      const startSample = Math.floor(at * duration * sr);
      const len = Math.max(0.002, layer.eventLength * (1 + layer.lengthRandom * rnd()));
      const n = Math.min(Math.round(len * sr), totalLen - startSample);
      if (n <= 0) continue;
      const pitchMul = 2 ** ((layer.pitchRandom * rnd()) / 12);
      const g = layer.gain * (1 - layer.gainRandom * Math.random());
      let phase = Math.random(), mphase = 0;

      for (let j = 0; j < n; j++) {
        const x = j / n;
        let s;
        if (isNoise) {
          s = noise();
        } else {
          let hz = curve(layer.pitch, 'hz', x, true) * pitchMul;
          if (layer.vibratoDepth) hz *= 2 ** ((layer.vibratoDepth * Math.sin(2 * Math.PI * layer.vibratoRate * j / sr)) / 12);
          phase += hz / sr;
          mphase += (hz * layer.fmRatio) / sr;
          const p = layer.fmDepth ? phase + (layer.fmDepth * Math.sin(2 * Math.PI * mphase)) / (2 * Math.PI) : phase;
          s = wave(layer.source, p);
        }
        buf[startSample + j] += s * curve(layer.volume, 'level', x, false) * g;
      }
    }
    // Whole-sound shape (gusts, swells), then the moving filter.
    for (let i = 0; i < totalLen; i++) buf[i] *= curve(layer.shape, 'level', Math.min(1, i / sr / duration), false);
    filterLayer(buf, sr, layer, duration);
    return buf;
  }

  function render(recipe, sampleRate) {
    const r = sanitize(recipe);
    const sr = sampleRate;
    // Long enough for the last event of every layer to finish.
    const seconds = Math.max(r.duration, ...r.layers.map((l) => l.end * r.duration + l.eventLength * (1 + l.lengthRandom)));
    const totalLen = Math.max(1, Math.round(seconds * sr));
    const out = new AudioBuffer({ numberOfChannels: 1, length: totalLen, sampleRate: sr });
    const d = out.getChannelData(0);
    for (const layer of r.layers) {
      const b = renderLayer(layer, sr, r.duration, totalLen);
      for (let i = 0; i < totalLen; i++) d[i] += b[i];
    }
    let peak = 0;
    for (let i = 0; i < totalLen; i++) peak = Math.max(peak, Math.abs(d[i]));
    if (peak > 0) for (let i = 0; i < totalLen; i++) d[i] *= 0.8 / peak;
    const fade = Math.min(totalLen, Math.round(sr * 0.005));
    for (let i = 0; i < fade; i++) d[totalLen - 1 - i] *= i / fade;
    return out;
  }

  // Helpers used by the designers and the Mutate button.
  function scalePitch(r, factor) {
    for (const l of r.layers) {
      for (const p of l.pitch) p.hz *= factor;
      for (const p of l.filterFreq) p.hz *= Math.sqrt(factor);
    }
    return r;
  }
  function scaleTime(r, factor) {
    r.duration *= factor;
    for (const l of r.layers) l.eventLength *= factor;
    return r;
  }
  function mutate(recipe) {
    const r = sanitize(JSON.parse(JSON.stringify(recipe)));
    const j = (x) => x * 2 ** ((Math.random() * 2 - 1) * 0.25);
    for (const l of r.layers) {
      for (const p of l.pitch) p.hz = j(p.hz);
      for (const p of l.filterFreq) p.hz = j(p.hz);
      l.eventLength = j(l.eventLength);
      if (l.count > 2) l.count = Math.max(1, Math.round(l.count * j(1)));
    }
    return sanitize(r);
  }

  return { SOURCES, FILTERS, LAYER_DEFAULTS, sanitize, render, scalePitch, scaleTime, mutate };
})();
