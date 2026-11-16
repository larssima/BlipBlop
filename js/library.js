// Ready-made recipes. They power the Nature buttons and teach the AI how recipes work.
// Fields left out use Recipe.LAYER_DEFAULTS.
const LIBRARY = {
  'Bird chirp': {
    recipe: { duration: 0.6, layers: [
      { source: 'sine', count: 3, timing: 'random', start: 0, end: 0.7, eventLength: 0.07, lengthRandom: 0.3,
        pitch: [{ t: 0, hz: 2800 }, { t: 0.4, hz: 4300 }, { t: 1, hz: 3000 }], pitchRandom: 3,
        volume: [{ t: 0, level: 0 }, { t: 0.15, level: 1 }, { t: 1, level: 0 }], gain: 0.8, gainRandom: 0.3 },
    ] },
    chain: [{ type: 'reverb', params: { size: 1.2, decay: 3, tone: 12000, mix: 15 } }],
  },
  'Bird song': {
    recipe: { duration: 2.2, layers: [
      { source: 'sine', count: 9, timing: 'random', start: 0, end: 0.55, eventLength: 0.06, lengthRandom: 0.4,
        pitch: [{ t: 0, hz: 3200 }, { t: 0.5, hz: 4800 }, { t: 1, hz: 3600 }], pitchRandom: 4,
        volume: [{ t: 0, level: 0 }, { t: 0.1, level: 1 }, { t: 1, level: 0 }], gain: 0.8, gainRandom: 0.4 },
      { source: 'sine', count: 1, start: 0.62, eventLength: 0.55,
        pitch: [{ t: 0, hz: 4200 }, { t: 1, hz: 3000 }], vibratoDepth: 3, vibratoRate: 32,
        volume: [{ t: 0, level: 0 }, { t: 0.05, level: 1 }, { t: 0.8, level: 0.7 }, { t: 1, level: 0 }], gain: 0.7 },
    ] },
    chain: [{ type: 'reverb', params: { size: 1.8, decay: 3, tone: 12000, mix: 20 } }],
  },
  'Cricket': {
    recipe: { duration: 2, layers: [
      { source: 'sine', count: 5, timing: 'even', start: 0, end: 0.85, eventLength: 0.14,
        pitch: [{ t: 0, hz: 4600 }], pitchRandom: 0.3,
        volume: [{ t: 0, level: 0 }, { t: 0.1, level: 1 }, { t: 0.9, level: 1 }, { t: 1, level: 0 }], gain: 0.7 },
    ] },
    chain: [{ type: 'tremolo', params: { rate: 38, depth: 100, wave: 'square' } }],
  },
  'Frog': {
    recipe: { duration: 0.9, layers: [
      { source: 'pulse', count: 2, timing: 'even', start: 0, end: 0.5, eventLength: 0.22,
        pitch: [{ t: 0, hz: 115 }, { t: 1, hz: 92 }], pitchRandom: 1,
        volume: [{ t: 0, level: 0 }, { t: 0.1, level: 1 }, { t: 0.7, level: 0.8 }, { t: 1, level: 0 }], gain: 0.9,
        filter: 'bandpass', filterFreq: [{ t: 0, hz: 650 }], filterQ: 3 },
    ] },
    chain: [{ type: 'tremolo', params: { rate: 22, depth: 60, wave: 'sine' } }],
  },
  'Owl': {
    recipe: { duration: 1.5, layers: [
      { source: 'sine', count: 3, timing: 'even', start: 0, end: 0.65, eventLength: 0.32,
        pitch: [{ t: 0, hz: 370 }, { t: 0.3, hz: 420 }, { t: 1, hz: 350 }], vibratoDepth: 0.3, vibratoRate: 5,
        volume: [{ t: 0, level: 0 }, { t: 0.3, level: 1 }, { t: 1, level: 0 }], gain: 0.8 },
      { source: 'pink', count: 3, timing: 'even', start: 0, end: 0.65, eventLength: 0.3,
        volume: [{ t: 0, level: 0 }, { t: 0.3, level: 1 }, { t: 1, level: 0 }], gain: 0.08,
        filter: 'bandpass', filterFreq: [{ t: 0, hz: 800 }], filterQ: 2 },
    ] },
    chain: [{ type: 'reverb', params: { size: 2.5, decay: 2.5, tone: 5000, mix: 30 } }],
  },
  'Water drop': {
    recipe: { duration: 0.25, layers: [
      { source: 'sine', count: 1, eventLength: 0.06, pitch: [{ t: 0, hz: 500 }, { t: 1, hz: 1800 }], pitchRandom: 3,
        volume: [{ t: 0, level: 0 }, { t: 0.05, level: 1 }, { t: 1, level: 0 }], gain: 0.9 },
    ] },
    chain: [{ type: 'reverb', params: { size: 0.8, decay: 3, tone: 8000, mix: 25 } }],
  },
  'Bubbles': {
    recipe: { duration: 1.6, layers: [
      { source: 'sine', count: 22, timing: 'random', start: 0, end: 1, eventLength: 0.04, lengthRandom: 0.5,
        pitch: [{ t: 0, hz: 380 }, { t: 1, hz: 1200 }], pitchRandom: 7,
        volume: [{ t: 0, level: 0 }, { t: 0.1, level: 1 }, { t: 1, level: 0 }], gain: 0.8, gainRandom: 0.6,
        filter: 'lowpass', filterFreq: [{ t: 0, hz: 3000 }] },
    ] },
    chain: [],
  },
  'Rain': {
    recipe: { duration: 3, layers: [
      { source: 'pink', count: 1, eventLength: 3,
        volume: [{ t: 0, level: 0 }, { t: 0.1, level: 1 }, { t: 0.9, level: 1 }, { t: 1, level: 0 }], gain: 0.35,
        filter: 'highpass', filterFreq: [{ t: 0, hz: 900 }] },
      { source: 'noise', count: 350, timing: 'random', eventLength: 0.008, lengthRandom: 0.5,
        volume: [{ t: 0, level: 1 }, { t: 1, level: 0 }], gain: 0.6, gainRandom: 0.85,
        filter: 'bandpass', filterFreq: [{ t: 0, hz: 3500 }], filterQ: 1 },
    ] },
    chain: [{ type: 'loop', params: { crossfade: 400 } }],
  },
  'Wind': {
    recipe: { duration: 4, layers: [
      { source: 'pink', count: 1, eventLength: 4,
        volume: [{ t: 0, level: 0 }, { t: 0.15, level: 1 }, { t: 0.85, level: 1 }, { t: 1, level: 0 }], gain: 0.9,
        shape: [{ t: 0, level: 0.4 }, { t: 0.25, level: 1 }, { t: 0.45, level: 0.5 }, { t: 0.7, level: 0.9 }, { t: 1, level: 0.4 }],
        filter: 'bandpass', filterFreq: [{ t: 0, hz: 400 }, { t: 0.25, hz: 950 }, { t: 0.45, hz: 500 }, { t: 0.7, hz: 820 }, { t: 1, hz: 400 }], filterQ: 4 },
      { source: 'brown', count: 1, eventLength: 4,
        volume: [{ t: 0, level: 0 }, { t: 0.2, level: 1 }, { t: 0.8, level: 1 }, { t: 1, level: 0 }], gain: 0.3,
        filter: 'lowpass', filterFreq: [{ t: 0, hz: 220 }] },
    ] },
    chain: [],
  },
  'Ocean wave': {
    recipe: { duration: 5, layers: [
      { source: 'brown', count: 1, eventLength: 5, gain: 0.7,
        volume: [{ t: 0, level: 0 }, { t: 0.05, level: 1 }, { t: 1, level: 1 }],
        shape: [{ t: 0, level: 0.1 }, { t: 0.35, level: 1 }, { t: 0.55, level: 0.7 }, { t: 1, level: 0.05 }],
        filter: 'lowpass', filterFreq: [{ t: 0, hz: 300 }, { t: 0.35, hz: 1500 }, { t: 1, hz: 300 }] },
      { source: 'pink', count: 1, eventLength: 5, gain: 0.5,
        volume: [{ t: 0, level: 0 }, { t: 0.05, level: 1 }, { t: 1, level: 1 }],
        shape: [{ t: 0, level: 0 }, { t: 0.35, level: 0.2 }, { t: 0.45, level: 1 }, { t: 1, level: 0 }],
        filter: 'highpass', filterFreq: [{ t: 0, hz: 1500 }] },
    ] },
    chain: [],
  },
  'Fire': {
    recipe: { duration: 3, layers: [
      { source: 'brown', count: 1, eventLength: 3, gain: 0.5,
        volume: [{ t: 0, level: 0 }, { t: 0.1, level: 1 }, { t: 0.9, level: 1 }, { t: 1, level: 0 }],
        filter: 'lowpass', filterFreq: [{ t: 0, hz: 350 }] },
      { source: 'noise', count: 140, timing: 'random', eventLength: 0.004, lengthRandom: 0.8,
        volume: [{ t: 0, level: 1 }, { t: 1, level: 0 }], gain: 0.9, gainRandom: 0.9,
        filter: 'highpass', filterFreq: [{ t: 0, hz: 1800 }] },
      { source: 'noise', count: 10, timing: 'random', eventLength: 0.02,
        volume: [{ t: 0, level: 1 }, { t: 1, level: 0 }], gain: 1, gainRandom: 0.5,
        filter: 'bandpass', filterFreq: [{ t: 0, hz: 900 }], filterQ: 1.5 },
    ] },
    chain: [{ type: 'loop', params: { crossfade: 400 } }],
  },
  'Footstep gravel': {
    recipe: { duration: 0.35, layers: [
      { source: 'noise', count: 14, timing: 'random', start: 0, end: 0.6, eventLength: 0.012, lengthRandom: 0.6,
        volume: [{ t: 0, level: 1 }, { t: 1, level: 0 }], gain: 0.8, gainRandom: 0.7,
        filter: 'bandpass', filterFreq: [{ t: 0, hz: 2500 }], filterQ: 0.8 },
      { source: 'sine', count: 1, eventLength: 0.08, pitch: [{ t: 0, hz: 95 }, { t: 1, hz: 55 }],
        volume: [{ t: 0, level: 1 }, { t: 1, level: 0 }], gain: 0.6 },
    ] },
    chain: [],
  },
  'Footstep grass': {
    recipe: { duration: 0.3, layers: [
      { source: 'noise', count: 1, eventLength: 0.2,
        volume: [{ t: 0, level: 0 }, { t: 0.15, level: 1 }, { t: 1, level: 0 }], gain: 0.6,
        filter: 'lowpass', filterFreq: [{ t: 0, hz: 3000 }, { t: 1, hz: 1200 }] },
      { source: 'noise', count: 25, timing: 'random', start: 0, end: 0.5, eventLength: 0.006, lengthRandom: 0.5,
        volume: [{ t: 0, level: 1 }, { t: 1, level: 0 }], gain: 0.35, gainRandom: 0.8,
        filter: 'highpass', filterFreq: [{ t: 0, hz: 4000 }] },
    ] },
    chain: [],
  },
  'Leaves rustle': {
    recipe: { duration: 1.3, layers: [
      { source: 'noise', count: 45, timing: 'random', eventLength: 0.05, lengthRandom: 0.7,
        volume: [{ t: 0, level: 0 }, { t: 0.2, level: 1 }, { t: 1, level: 0 }], gain: 0.7, gainRandom: 0.7,
        shape: [{ t: 0, level: 0.3 }, { t: 0.4, level: 1 }, { t: 1, level: 0.2 }],
        filter: 'highpass', filterFreq: [{ t: 0, hz: 2500 }] },
    ] },
    chain: [],
  },
  'Thunder': {
    recipe: { duration: 5, layers: [
      { source: 'noise', count: 1, eventLength: 0.35, gain: 0.6,
        volume: [{ t: 0, level: 1 }, { t: 1, level: 0 }],
        filter: 'highpass', filterFreq: [{ t: 0, hz: 1200 }] },
      { source: 'brown', count: 1, eventLength: 5, gain: 1,
        volume: [{ t: 0, level: 0 }, { t: 0.03, level: 1 }, { t: 0.3, level: 0.7 }, { t: 1, level: 0 }],
        filter: 'lowpass', filterFreq: [{ t: 0, hz: 500 }, { t: 1, hz: 120 }] },
      { source: 'brown', count: 6, timing: 'random', start: 0.1, end: 0.7, eventLength: 0.8, lengthRandom: 0.4,
        volume: [{ t: 0, level: 0 }, { t: 0.2, level: 1 }, { t: 1, level: 0 }], gain: 0.8, gainRandom: 0.5,
        filter: 'lowpass', filterFreq: [{ t: 0, hz: 260 }] },
    ] },
    chain: [{ type: 'reverb', params: { size: 3.5, decay: 2, tone: 4000, mix: 35 } }],
  },
  'Door creak': {
    recipe: { duration: 1.6, layers: [
      { source: 'saw', count: 1, eventLength: 1.5,
        pitch: [{ t: 0, hz: 70 }, { t: 0.3, hz: 115 }, { t: 0.6, hz: 85 }, { t: 1, hz: 135 }], vibratoDepth: 2, vibratoRate: 9,
        volume: [{ t: 0, level: 0 }, { t: 0.1, level: 1 }, { t: 0.85, level: 0.8 }, { t: 1, level: 0 }], gain: 0.8,
        filter: 'bandpass', filterFreq: [{ t: 0, hz: 1100 }, { t: 1, hz: 1500 }], filterQ: 6 },
    ] },
    chain: [{ type: 'reverb', params: { size: 0.8, decay: 3, tone: 7000, mix: 20 } }],
  },
  'Bell': {
    recipe: { duration: 2.5, layers: [
      { source: 'sine', count: 1, eventLength: 2.5, pitch: [{ t: 0, hz: 660 }], fmRatio: 3.5, fmDepth: 4,
        volume: [{ t: 0, level: 0 }, { t: 0.005, level: 1 }, { t: 0.2, level: 0.5 }, { t: 1, level: 0 }], gain: 0.8 },
    ] },
    chain: [{ type: 'reverb', params: { size: 2, decay: 2.5, tone: 12000, mix: 25 } }],
  },
};
