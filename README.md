# BlipBlop

A sound studio for video game sound effects. Record or synthesize a sound, shape it with an effect chain, and export a WAV, all in the browser.

## Features

- **Record** from the microphone, load an audio file, or drag one onto the page. Trim by dragging on the waveform; auto-trim removes silence.
- **Synth**: one-click random sounds by type (pickup, laser, explosion, power-up, hit, jump, blip, alarm, whoosh, engine), with Mutate and sliders.
- **Nature & more**: layered *recipes* for birds, crickets, frogs, owls, water drops, bubbles, rain, wind, waves, fire, footsteps, rustling leaves, thunder, door creaks and bells. Recipes are editable as JSON.
- **Effect chain**: pitch & sweep, voice shift (pitch and formant), bitcrusher, filter, distortion, ring modulator, echo, reverb, wobble, tremolo, stutter, reverse, volume & fade, and seamless loop. Reorder, bypass, undo/redo.
- **Final touch**: quick sliders on the finished result: pitch and length (each without changing the other), brightness, punch, space and crunch. **Clear** removes the sound to start over.
- **Presets**: Coin, Jump, Laser, Hurt, Robot, Boss Voice, Gremlin, Giant, Fairy, Alien, Radio, Underwater, Cave, Portal.
- **Describe a sound**: type what you want ("a small bird chirping in a forest") and BlipBlop makes it. Two engines:
  - **Real sound**: free, runs on your computer. An AI audio model ([Stable Audio Open Small](https://huggingface.co/stabilityai/stable-audio-open-small)) makes real, recorded-sounding audio, several takes at a time. Needs a one-time setup (below).
  - **Built-in designer**: instant, works offline. Builds synth sounds and recipes from common sound and description words, and can change the current sound ("more echo", "deeper").
- **Export** WAV files, plus a **variation generator** that exports several slightly different copies (great for footsteps and hits).

Shortcuts: `R` record, `Space` play, `Shift+Space` play original, `Ctrl+Z` / `Ctrl+Y` undo/redo.

## Running it

Needs [Node.js](https://nodejs.org) 20 or newer. There is nothing to install.

```bash
npm start
```

Then open http://localhost:5173. On Windows you can also double-click `Start BlipBlop.bat`, which starts the server and opens the browser.

### Real sounds (one-time setup)

Double-click `Set up real sounds.bat`. It installs the audio model into `audio-ai/.venv` (needs [uv](https://docs.astral.sh/uv/) or Python 3.11) and logs you in to Hugging Face. The model is free but gated: make a free account, accept the license on the model page, and pick "Log in with your browser" when asked. The model (about 1 GB) downloads the first time you make a sound. It runs on the processor, no graphics card needed. On an Intel i5-8500: about 20 s to load the model when BlipBlop starts its first sound, then about 9 s for a 2-second sound, 16 s for 5 seconds and 35 s for 11 seconds. Several takes take proportionally longer. It needs about 4.5 GB of free memory; close a few big programs if it is very slow. The model's license (Stability AI Community License) allows free use, including commercial use for businesses under 1 million USD yearly revenue.

## Project layout

| Path | What it does |
|---|---|
| `index.html`, `styles.css` | The studio page |
| `js/app.js` | UI: recording, waveforms, effect chain, presets, export, variations, prompt box |
| `js/effects.js` | Audio effects and presets |
| `js/synth.js` | Simple one-oscillator synth and its sound types |
| `js/recipe.js` | Layered recipe synth (events, pitch/volume curves, moving filters) |
| `js/library.js` | Built-in recipes (the Nature buttons) |
| `js/designer.js` | Built-in prompt-to-sound designer |
| `js/wav.js` | WAV export |
| `audio-ai/sound_worker.py` | Real-sound worker (text-to-audio model), started by the server when needed |
| `server.mjs` | Local server: serves the app and runs the Real sound worker |
