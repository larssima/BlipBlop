// BlipBlop audio engine. Every effect takes an AudioBuffer and returns a new one,
// so effects can be chained, reordered and rendered offline for export.
const Fx = (() => {
  const newBuffer = (ch, len, sr) =>
    new AudioBuffer({ numberOfChannels: ch, length: Math.max(1, Math.round(len)), sampleRate: sr });

  // Run a per-channel sample function: fn(input, output, sampleRate).
  function mapChannels(buf, fn, newLen) {
    const out = newBuffer(buf.numberOfChannels, newLen ?? buf.length, buf.sampleRate);
    for (let c = 0; c < buf.numberOfChannels; c++) {
      fn(buf.getChannelData(c), out.getChannelData(c), buf.sampleRate);
    }
    return out;
  }

  // Render buf through a Web Audio node graph built by build(ctx, source) -> outputNode.
  function render(buf, tailSec, build) {
    const sr = buf.sampleRate;
    const ctx = new OfflineAudioContext(buf.numberOfChannels, buf.length + Math.ceil(tailSec * sr), sr);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const out = build(ctx, src);
    out.connect(ctx.destination);
    src.start(0);
    return ctx.startRendering();
  }

  // Dry/wet mixer: input -> dry, input -> wetIn ... wetOut -> wet.
  function mixer(ctx, input, wetIn, wetOut, mix) {
    const out = ctx.createGain(), dry = ctx.createGain(), wet = ctx.createGain();
    dry.gain.value = 1 - mix;
    wet.gain.value = mix;
    input.connect(dry); dry.connect(out);
    input.connect(wetIn); wetOut.connect(wet); wet.connect(out);
    return out;
  }

  function impulse(ctx, seconds, decay) {
    const len = Math.max(1, Math.floor(seconds * ctx.sampleRate));
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
    return ir;
  }

  // ----- Pitch-synchronous overlap-add (PSOLA): change pitch and formants, keep length -----
  function detectPeriods(x, sr, hop) {
    // Autocorrelation on a 2x-decimated copy, one estimate per hop.
    const half = new Float32Array(x.length >> 1);
    for (let i = 0; i < half.length; i++) half[i] = (x[2 * i] + x[2 * i + 1]) * 0.5;
    const hsr = sr / 2;
    const minLag = Math.floor(hsr / 600), maxLag = Math.floor(hsr / 60);
    const W = maxLag * 2;
    const fallback = Math.round(sr * 0.008);
    const periods = [];
    for (let pos = 0; pos < x.length; pos += hop) {
      const s = pos >> 1;
      if (s + W + maxLag >= half.length) { periods.push(fallback); continue; }
      let energy = 0;
      for (let i = 0; i < W; i++) energy += half[s + i] * half[s + i];
      if (energy < 1e-4) { periods.push(fallback); continue; }
      let best = 0, bestLag = 0;
      for (let lag = minLag; lag <= maxLag; lag++) {
        let c = 0, e2 = 0;
        for (let i = 0; i < W; i++) { const b = half[s + i + lag]; c += half[s + i] * b; e2 += b * b; }
        const n = c / Math.sqrt(energy * e2 + 1e-12);
        if (n > best) { best = n; bestLag = lag; }
      }
      periods.push(best > 0.5 ? bestLag * 2 : fallback);
    }
    return periods;
  }

  // timeRatio > 1 makes the sound longer without changing its pitch.
  function psola(x, sr, pitchRatio, formantRatio, timeRatio = 1) {
    const L = x.length;
    const hop = 512;
    const periods = detectPeriods(x, sr, hop);
    const periodAt = (pos) => periods[Math.min(periods.length - 1, Math.floor(pos / hop))];
    const marks = [];
    for (let m = 0; m < L; m += periodAt(m)) marks.push(m);

    const outLen = Math.max(1, Math.round(L * timeRatio));
    const out = new Float32Array(outLen);
    const sample = (i) => {
      const a = Math.floor(i);
      if (a < 0 || a + 1 >= L) return 0;
      return x[a] + (x[a + 1] - x[a]) * (i - a);
    };
    const gain = formantRatio / pitchRatio;
    let k = 0;
    for (let tOut = 0; tOut < outLen;) {
      const tIn = tOut / timeRatio; // where in the original this output moment comes from
      while (k + 1 < marks.length && Math.abs(marks[k + 1] - tIn) < Math.abs(marks[k] - tIn)) k++;
      const c = marks[k];
      const P = periodAt(c);
      const Pg = Math.max(2, Math.round(P / formantRatio));
      for (let j = -Pg; j <= Pg; j++) {
        const o = tOut + j;
        if (o < 0 || o >= outLen) continue;
        const w = 0.5 - 0.5 * Math.cos(Math.PI * (j + Pg) / Pg);
        out[o] += sample(c + j * formantRatio) * w * gain;
      }
      tOut += Math.max(1, Math.round(P / pitchRatio));
    }
    return out;
  }

  const EFFECTS = {
    voice: {
      name: 'Voice Shift',
      hint: 'Changes pitch and voice size separately, keeping the length. Formant down = giant, up = tiny.',
      params: {
        pitch: { label: 'Pitch', min: -12, max: 12, step: 0.5, def: 0, unit: 'st' },
        formant: { label: 'Formant', min: -12, max: 12, step: 0.5, def: 0, unit: 'st' },
      },
      process(buf, p) {
        if (!p.pitch && !p.formant) return buf;
        return mapChannels(buf, (i, o, sr) => o.set(psola(i, sr, 2 ** (p.pitch / 12), 2 ** (p.formant / 12))));
      },
    },

    pitch: {
      name: 'Pitch & Sweep',
      hint: 'Tape-style pitch. Sweep up for coins and jumps, down for hurt and game over.',
      params: {
        semitones: { label: 'Pitch', min: -24, max: 24, step: 1, def: 0, unit: 'st' },
        sweep: { label: 'Sweep', min: -36, max: 36, step: 1, def: 0, unit: 'st' },
      },
      process(buf, p) {
        const r0 = 2 ** (p.semitones / 12);
        const r1 = 2 ** ((p.semitones + p.sweep) / 12);
        const D = buf.duration;
        // Output length so the whole input is consumed under an exponential rate ramp.
        const T = Math.abs(r1 - r0) < 1e-6 ? D / r0 : (D * Math.log(r1 / r0)) / (r1 - r0);
        const sr = buf.sampleRate;
        const ctx = new OfflineAudioContext(buf.numberOfChannels, Math.max(1, Math.ceil(T * sr)), sr);
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.playbackRate.setValueAtTime(r0, 0);
        if (Math.abs(r1 - r0) > 1e-6) src.playbackRate.exponentialRampToValueAtTime(r1, T);
        src.connect(ctx.destination);
        src.start(0);
        return ctx.startRendering();
      },
    },

    bitcrush: {
      name: 'Bitcrusher',
      hint: 'Fewer bits and a lower sample rate for that crunchy 8-bit sound.',
      params: {
        bits: { label: 'Bits', min: 1, max: 16, step: 1, def: 6, unit: '' },
        downsample: { label: 'Downsample', min: 1, max: 40, step: 1, def: 4, unit: 'x' },
      },
      process(buf, p) {
        return mapChannels(buf, (i, o) => {
          const steps = 2 ** (p.bits - 1);
          let hold = 0;
          for (let n = 0; n < i.length; n++) {
            if (n % p.downsample === 0) hold = Math.round(i[n] * steps) / steps;
            o[n] = hold;
          }
        });
      },
    },

    filter: {
      name: 'Filter',
      hint: 'Low-pass for muffled or underwater, band-pass for radio and phone.',
      params: {
        type: { label: 'Type', type: 'select', options: ['lowpass', 'highpass', 'bandpass', 'notch'], def: 'lowpass' },
        frequency: { label: 'Freq', min: 40, max: 18000, def: 1200, unit: 'Hz', log: true },
        Q: { label: 'Resonance', min: 0.1, max: 20, step: 0.1, def: 1, unit: '' },
      },
      process(buf, p) {
        return render(buf, 0.05, (ctx, src) => {
          const f = ctx.createBiquadFilter();
          f.type = p.type;
          f.frequency.value = p.frequency;
          f.Q.value = p.Q;
          src.connect(f);
          return f;
        });
      },
    },

    distortion: {
      name: 'Distortion',
      hint: 'Grit and weight for hits, explosions and monster voices.',
      params: {
        drive: { label: 'Drive', min: 0, max: 100, step: 1, def: 40, unit: '%' },
        mix: { label: 'Mix', min: 0, max: 100, step: 1, def: 100, unit: '%' },
      },
      process(buf, p) {
        return render(buf, 0, (ctx, src) => {
          const ws = ctx.createWaveShaper();
          const k = p.drive * 3;
          const curve = new Float32Array(2048);
          for (let i = 0; i < curve.length; i++) {
            const x = (i / (curve.length - 1)) * 2 - 1;
            curve[i] = ((1 + k) * x) / (1 + k * Math.abs(x));
          }
          ws.curve = curve;
          ws.oversample = '4x';
          return mixer(ctx, src, ws, ws, p.mix / 100);
        });
      },
    },

    ringmod: {
      name: 'Ring Modulator',
      hint: 'Metallic, robotic and alien tones. Low freq = robot, high = bell-like.',
      params: {
        frequency: { label: 'Freq', min: 10, max: 3000, def: 80, unit: 'Hz', log: true },
        wave: { label: 'Wave', type: 'select', options: ['sine', 'square', 'triangle', 'sawtooth'], def: 'sine' },
        mix: { label: 'Mix', min: 0, max: 100, step: 1, def: 100, unit: '%' },
      },
      process(buf, p) {
        return render(buf, 0, (ctx, src) => {
          const rm = ctx.createGain();
          rm.gain.value = 0;
          const osc = ctx.createOscillator();
          osc.type = p.wave;
          osc.frequency.value = p.frequency;
          osc.connect(rm.gain);
          osc.start(0);
          return mixer(ctx, src, rm, rm, p.mix / 100);
        });
      },
    },

    echo: {
      name: 'Echo',
      hint: 'Short times for metallic slap, long times for canyons.',
      params: {
        time: { label: 'Time', min: 0.01, max: 1.5, step: 0.01, def: 0.25, unit: 's' },
        feedback: { label: 'Feedback', min: 0, max: 90, step: 1, def: 40, unit: '%' },
        mix: { label: 'Mix', min: 0, max: 100, step: 1, def: 35, unit: '%' },
      },
      process(buf, p) {
        const fb = p.feedback / 100;
        const repeats = fb < 0.01 ? 1 : Math.log(0.001) / Math.log(fb);
        const tail = Math.min(8, p.time * (repeats + 1));
        return render(buf, tail, (ctx, src) => {
          const d = ctx.createDelay(2);
          d.delayTime.value = p.time;
          const g = ctx.createGain();
          g.gain.value = fb;
          d.connect(g); g.connect(d);
          return mixer(ctx, src, d, d, p.mix / 100);
        });
      },
    },

    reverb: {
      name: 'Reverb',
      hint: 'Small = room, large = cave or cathedral.',
      params: {
        size: { label: 'Size', min: 0.1, max: 6, step: 0.1, def: 1.5, unit: 's' },
        decay: { label: 'Decay', min: 0.5, max: 8, step: 0.1, def: 2.5, unit: '' },
        tone: { label: 'Tone', min: 500, max: 18000, def: 8000, unit: 'Hz', log: true },
        mix: { label: 'Mix', min: 0, max: 100, step: 1, def: 30, unit: '%' },
      },
      process(buf, p) {
        return render(buf, p.size, (ctx, src) => {
          const conv = ctx.createConvolver();
          conv.buffer = impulse(ctx, p.size, p.decay);
          const lp = ctx.createBiquadFilter();
          lp.type = 'lowpass';
          lp.frequency.value = p.tone;
          conv.connect(lp);
          return mixer(ctx, src, conv, lp, p.mix / 100);
        });
      },
    },

    wobble: {
      name: 'Wobble (Vibrato)',
      hint: 'Pitch wobble. Slow and deep = underwater, fast = alien or broken tape.',
      params: {
        rate: { label: 'Rate', min: 0.2, max: 20, step: 0.1, def: 6, unit: 'Hz' },
        depth: { label: 'Depth', min: 0, max: 100, step: 1, def: 40, unit: '%' },
      },
      process(buf, p) {
        return render(buf, 0.03, (ctx, src) => {
          const d = ctx.createDelay(0.1);
          d.delayTime.value = 0.012;
          const lfo = ctx.createOscillator();
          lfo.frequency.value = p.rate;
          const g = ctx.createGain();
          g.gain.value = (p.depth / 100) * 0.01;
          lfo.connect(g); g.connect(d.delayTime);
          lfo.start(0);
          src.connect(d);
          return d;
        });
      },
    },

    tremolo: {
      name: 'Tremolo',
      hint: 'Volume pulsing. Fast = buzzing engines and alarms.',
      params: {
        rate: { label: 'Rate', min: 0.5, max: 40, step: 0.5, def: 8, unit: 'Hz' },
        depth: { label: 'Depth', min: 0, max: 100, step: 1, def: 70, unit: '%' },
        wave: { label: 'Wave', type: 'select', options: ['sine', 'square', 'triangle'], def: 'sine' },
      },
      process(buf, p) {
        return render(buf, 0, (ctx, src) => {
          const depth = p.depth / 100;
          const amp = ctx.createGain();
          amp.gain.value = 1 - depth / 2;
          const lfo = ctx.createOscillator();
          lfo.type = p.wave;
          lfo.frequency.value = p.rate;
          const lg = ctx.createGain();
          lg.gain.value = depth / 2;
          lfo.connect(lg); lg.connect(amp.gain);
          lfo.start(0);
          src.connect(amp);
          return amp;
        });
      },
    },

    stutter: {
      name: 'Stutter',
      hint: 'Repeats the start of the sound. Glitches, UI errors, "b-b-boss!".',
      params: {
        slice: { label: 'Slice', min: 10, max: 300, step: 5, def: 60, unit: 'ms' },
        repeats: { label: 'Repeats', min: 1, max: 12, step: 1, def: 3, unit: 'x' },
      },
      process(buf, p) {
        const sl = Math.min(buf.length, Math.round((p.slice / 1000) * buf.sampleRate));
        return mapChannels(buf, (i, o) => {
          const fade = Math.min(64, sl >> 1);
          let w = 0;
          for (let r = 0; r < p.repeats; r++) {
            for (let n = 0; n < sl; n++) {
              const tail = sl - n;
              o[w++] = i[n] * (tail < fade ? tail / fade : 1) * (n < fade ? n / fade : 1);
            }
          }
          o.set(i, w);
        }, buf.length + sl * p.repeats);
      },
    },

    reverse: {
      name: 'Reverse',
      hint: 'Put it after reverb for a "sucked in" swell, great for portals and charge-ups.',
      params: {},
      process(buf) {
        return mapChannels(buf, (i, o) => {
          const L = i.length;
          for (let n = 0; n < L; n++) o[n] = i[L - 1 - n];
        });
      },
    },

    loop: {
      name: 'Seamless Loop',
      hint: 'Crossfades the end into the start so the sound loops with no click. Put it last; turn on Loop to listen.',
      params: {
        crossfade: { label: 'Crossfade', min: 10, max: 3000, step: 10, def: 300, unit: 'ms' },
      },
      process(buf, p) {
        const X = Math.min(Math.floor(buf.length / 2), Math.round((p.crossfade / 1000) * buf.sampleRate));
        if (X < 2) return buf;
        return mapChannels(buf, (i, o) => {
          const L = i.length;
          // Equal-power crossfade: the tail fades out over the head fading in.
          for (let n = 0; n < X; n++) {
            const t = n / X;
            o[n] = i[n] * Math.sin(t * Math.PI / 2) + i[L - X + n] * Math.cos(t * Math.PI / 2);
          }
          o.set(i.subarray(X, L - X), X);
        }, buf.length - X);
      },
    },

    volume: {
      name: 'Volume & Fade',
      hint: 'Gain plus fades to avoid clicks at the start and end.',
      params: {
        gain: { label: 'Gain', min: -24, max: 12, step: 0.5, def: 0, unit: 'dB' },
        fadeIn: { label: 'Fade in', min: 0, max: 1000, step: 5, def: 0, unit: 'ms' },
        fadeOut: { label: 'Fade out', min: 0, max: 2000, step: 5, def: 0, unit: 'ms' },
      },
      process(buf, p) {
        return mapChannels(buf, (i, o, sr) => {
          const g = 10 ** (p.gain / 20);
          const fi = Math.round((p.fadeIn / 1000) * sr);
          const fo = Math.round((p.fadeOut / 1000) * sr);
          const L = i.length;
          for (let n = 0; n < L; n++) {
            let e = g;
            if (n < fi) e *= n / fi;
            if (L - n < fo) e *= (L - n) / fo;
            o[n] = i[n] * e;
          }
        });
      },
    },
  };

  function defaults(type) {
    const out = {};
    for (const [k, d] of Object.entries(EFFECTS[type].params)) out[k] = d.def;
    return out;
  }

  async function processChain(buf, chain) {
    let b = buf;
    for (const fx of chain) {
      if (!fx.enabled) continue;
      b = await EFFECTS[fx.type].process(b, { ...defaults(fx.type), ...fx.params });
    }
    return b;
  }

  function peak(buf) {
    let p = 0;
    for (let c = 0; c < buf.numberOfChannels; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < d.length; i++) { const a = Math.abs(d[i]); if (a > p) p = a; }
    }
    return p;
  }

  function normalize(buf, targetDb = -1) {
    const p = peak(buf);
    if (p < 1e-6) return buf;
    const g = 10 ** (targetDb / 20) / p;
    return mapChannels(buf, (i, o) => { for (let n = 0; n < i.length; n++) o[n] = i[n] * g; });
  }

  function slice(buf, startFrac, endFrac) {
    const s = Math.floor(startFrac * buf.length);
    const e = Math.max(s + 1, Math.ceil(endFrac * buf.length));
    const out = newBuffer(buf.numberOfChannels, e - s, buf.sampleRate);
    for (let c = 0; c < buf.numberOfChannels; c++) out.copyToChannel(buf.getChannelData(c).subarray(s, e), c);
    return out;
  }

  // Find where the sound actually starts and ends. Returns [startFrac, endFrac].
  function findSound(buf, threshold = 0.04, padSec = 0.01) {
    const d = buf.getChannelData(0);
    const t = peak(buf) * threshold;
    let s = 0, e = d.length - 1;
    while (s < d.length && Math.abs(d[s]) < t) s++;
    while (e > s && Math.abs(d[e]) < t) e--;
    const pad = Math.round(padSec * buf.sampleRate);
    s = Math.max(0, s - pad);
    e = Math.min(d.length, e + pad * 4);
    return [s / d.length, e / d.length];
  }

  // Cut the near-silent tail that reverb and echo leave behind (below -60 dB of peak).
  function trimTail(buf, rel = 0.001) {
    const t = peak(buf) * rel;
    let end = 0;
    for (let c = 0; c < buf.numberOfChannels; c++) {
      const d = buf.getChannelData(c);
      let e = d.length - 1;
      while (e > end && Math.abs(d[e]) < t) e--;
      end = Math.max(end, e);
    }
    const len = Math.min(buf.length, end + Math.round(buf.sampleRate * 0.01));
    if (len >= buf.length - 1) return buf;
    return slice(buf, 0, len / buf.length);
  }

  // A synthesized test blip so the studio can be tried without a microphone.
  function testBlip(sampleRate) {
    const len = Math.round(sampleRate * 0.35);
    const b = newBuffer(1, len, sampleRate);
    const d = b.getChannelData(0);
    let phase = 0;
    for (let i = 0; i < len; i++) {
      const t = i / sampleRate;
      const f = 520 + 380 * Math.exp(-t * 18);
      phase += f / sampleRate;
      const sq = (phase % 1) < 0.5 ? 1 : -1;
      d[i] = sq * 0.5 * Math.exp(-t * 7) * Math.min(1, i / 60);
    }
    return b;
  }

  // ----- Final touch: quick knobs applied to the finished result, after the effect chain -----
  const TOUCH = {
    pitch: { label: 'Pitch', min: -12, max: 12, step: 0.5, def: 0, unit: 'st' },
    length: { label: 'Length', min: 50, max: 200, step: 5, def: 100, unit: '%' },
    brightness: { label: 'Brightness', min: -100, max: 100, step: 1, def: 0, unit: '' },
    punch: { label: 'Punch', min: 0, max: 100, step: 1, def: 0, unit: '%' },
    space: { label: 'Space', min: 0, max: 100, step: 1, def: 0, unit: '%' },
    crunch: { label: 'Crunch', min: 0, max: 100, step: 1, def: 0, unit: '%' },
  };
  const touchDefaults = () => Object.fromEntries(Object.entries(TOUCH).map(([k, d]) => [k, d.def]));
  const touchIsOff = (t) => Object.entries(TOUCH).every(([k, d]) => t[k] === d.def);

  async function finalTouch(buf, t) {
    let b = buf;
    // Pitch and length, independently (pitch keeps the length, length keeps the pitch).
    if (t.pitch || t.length !== 100) {
      const pr = 2 ** (t.pitch / 12), tr = t.length / 100;
      b = mapChannels(b, (i, o, sr) => o.set(psola(i, sr, pr, 1, tr)), Math.max(1, Math.round(b.length * tr)));
    }
    // Brightness: below 0 darkens with a low-pass, above 0 adds treble with a high shelf.
    if (t.brightness) {
      b = await render(b, 0.02, (ctx, src) => {
        const f = ctx.createBiquadFilter();
        if (t.brightness < 0) {
          f.type = 'lowpass';
          f.frequency.value = 20000 * 0.04 ** (-t.brightness / 100); // down to 800 Hz
          f.Q.value = 0.7;
        } else {
          f.type = 'highshelf';
          f.frequency.value = 2500;
          f.gain.value = (t.brightness / 100) * 12;
        }
        src.connect(f);
        return f;
      });
    }
    // Punch: boosts the moments where the sound suddenly gets louder (the attacks).
    if (t.punch) {
      b = mapChannels(b, (i, o, sr) => {
        const af = 1 - Math.exp(-1 / (0.001 * sr)), as = 1 - Math.exp(-1 / (0.03 * sr));
        const k = (t.punch / 100) * 3;
        let ef = 0, es = 0;
        for (let n = 0; n < i.length; n++) {
          const a = Math.abs(i[n]);
          ef += af * (a - ef);
          es += as * (a - es);
          o[n] = i[n] * Math.min(4, 1 + (k * Math.max(0, ef - es)) / (es + 1e-4));
        }
      });
      // Keep the overall level: the attacks stand out, but nothing gets louder than before.
      const before = peak(buf), after = peak(b);
      if (after > before && after > 0) b = mapChannels(b, (i, o) => { const g = before / after; for (let n = 0; n < i.length; n++) o[n] = i[n] * g; });
    }
    if (t.crunch) b = await EFFECTS.distortion.process(b, { drive: t.crunch, mix: t.crunch / 100 });
    if (t.space) {
      b = await EFFECTS.reverb.process(b, {
        size: 0.4 + (t.space / 100) * 2.6, decay: 2.5, tone: 9000, mix: (t.space / 100) * 0.6,
      });
    }
    return b;
  }

  return { EFFECTS, defaults, processChain, normalize, slice, findSound, testBlip, peak, trimTail,
    TOUCH, touchDefaults, touchIsOff, finalTouch };
})();

// One-click recipes. Applying a preset replaces the effect chain.
const PRESETS = {
  'Coin': [
    { type: 'pitch', params: { semitones: 12, sweep: 12 } },
    { type: 'bitcrush', params: { bits: 6, downsample: 3 } },
    { type: 'echo', params: { time: 0.07, feedback: 30, mix: 25 } },
  ],
  'Jump': [
    { type: 'pitch', params: { semitones: 0, sweep: 14 } },
    { type: 'bitcrush', params: { bits: 7, downsample: 2 } },
  ],
  'Laser': [
    { type: 'pitch', params: { semitones: 12, sweep: -24 } },
    { type: 'ringmod', params: { frequency: 440, wave: 'square', mix: 60 } },
    { type: 'echo', params: { time: 0.06, feedback: 40, mix: 30 } },
  ],
  'Hurt': [
    { type: 'pitch', params: { semitones: -3, sweep: -9 } },
    { type: 'distortion', params: { drive: 60, mix: 80 } },
    { type: 'bitcrush', params: { bits: 8, downsample: 2 } },
  ],
  'Robot': [
    { type: 'ringmod', params: { frequency: 60, wave: 'sine', mix: 100 } },
    { type: 'echo', params: { time: 0.02, feedback: 50, mix: 30 } },
    { type: 'bitcrush', params: { bits: 10, downsample: 1 } },
  ],
  'Boss Voice': [
    { type: 'voice', params: { pitch: -7, formant: -5 } },
    { type: 'distortion', params: { drive: 25, mix: 50 } },
    { type: 'reverb', params: { size: 2.5, decay: 3, tone: 6000, mix: 35 } },
  ],
  'Gremlin': [
    { type: 'voice', params: { pitch: 8, formant: 6 } },
    { type: 'wobble', params: { rate: 7, depth: 40 } },
  ],
  'Giant': [
    { type: 'voice', params: { pitch: -10, formant: -8 } },
    { type: 'reverb', params: { size: 2, decay: 2.5, tone: 5000, mix: 25 } },
  ],
  'Fairy': [
    { type: 'voice', params: { pitch: 12, formant: 9 } },
    { type: 'echo', params: { time: 0.12, feedback: 45, mix: 30 } },
    { type: 'reverb', params: { size: 1.5, decay: 2, tone: 14000, mix: 25 } },
  ],
  'Alien': [
    { type: 'wobble', params: { rate: 6, depth: 70 } },
    { type: 'ringmod', params: { frequency: 140, wave: 'triangle', mix: 45 } },
    { type: 'reverb', params: { size: 1.2, decay: 2, tone: 9000, mix: 25 } },
  ],
  'Radio': [
    { type: 'filter', params: { type: 'bandpass', frequency: 1600, Q: 2 } },
    { type: 'distortion', params: { drive: 40, mix: 60 } },
    { type: 'bitcrush', params: { bits: 10, downsample: 2 } },
  ],
  'Underwater': [
    { type: 'filter', params: { type: 'lowpass', frequency: 450, Q: 4 } },
    { type: 'wobble', params: { rate: 1.5, depth: 80 } },
    { type: 'reverb', params: { size: 1.5, decay: 2, tone: 2000, mix: 30 } },
  ],
  'Cave': [
    { type: 'reverb', params: { size: 3.5, decay: 2, tone: 7000, mix: 45 } },
    { type: 'echo', params: { time: 0.35, feedback: 35, mix: 25 } },
  ],
  'Portal': [
    { type: 'reverb', params: { size: 2, decay: 2, tone: 10000, mix: 60 } },
    { type: 'reverse', params: {} },
    { type: 'wobble', params: { rate: 3, depth: 30 } },
  ],
};
