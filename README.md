# BlipBlop

A sound studio for video game sound effects. Record or synthesize a sound, shape it with an effect chain, and export a WAV, all in the browser.

## Features

- **Record** from the microphone, load an audio file, or drag one onto the page. Trim by dragging on the waveform; auto-trim removes silence.
- **Synth**: one-click random sounds by type (pickup, laser, explosion, power-up, hit, jump, blip, alarm, whoosh, engine), with Mutate and sliders.
- **Nature & more**: layered *recipes* for birds, crickets, frogs, owls, water drops, bubbles, rain, wind, waves, fire, footsteps, rustling leaves, thunder, door creaks and bells. Recipes are editable as JSON.
- **Effect chain**: pitch & sweep, voice shift (pitch and formant), bitcrusher, filter, distortion, ring modulator, echo, reverb, wobble, tremolo, stutter, reverse, volume & fade, and seamless loop. Reorder, bypass, undo/redo.
- **Presets**: Coin, Jump, Laser, Hurt, Robot, Boss Voice, Gremlin, Giant, Fairy, Alien, Radio, Underwater, Cave, Portal.
- **Describe a sound**: type what you want ("a small bird chirping in a forest") and BlipBlop designs it. Three engines:
  - **Built-in**: free, instant, works offline. Understands common sound and description words.
  - **Local AI via [Ollama](https://ollama.com)**: free, runs on your computer, writes open-ended recipes.
  - **Claude**: paid Anthropic API, the most capable designer.
- **Export** WAV files, plus a **variation generator** that exports several slightly different copies (great for footsteps and hits).

Shortcuts: `R` record, `Space` play, `Shift+Space` play original, `Ctrl+Z` / `Ctrl+Y` undo/redo.

## Running it

Needs [Node.js](https://nodejs.org) 20 or newer.

```bash
npm install
npm start
```

Then open http://localhost:5173. On Windows you can also double-click `Start BlipBlop.bat`, which installs on first run, starts the server and opens the browser.

### Optional settings

Copy `.env.example` to `.env`:

- `OLLAMA_MODEL`: which local model to use (default: the first `qwen2.5` model installed, otherwise the first model). Example: `ollama pull qwen2.5:3b`.
- `OLLAMA_URL`: where Ollama runs (default `http://127.0.0.1:11434`).
- `ANTHROPIC_API_KEY`: enables the Claude engine (key from https://console.anthropic.com).

## Project layout

| Path | What it does |
|---|---|
| `index.html`, `styles.css` | The studio page |
| `js/app.js` | UI: recording, waveforms, effect chain, presets, export, variations, prompt box |
| `js/effects.js` | Audio effects and presets |
| `js/synth.js` | Simple one-oscillator synth and its sound types |
| `js/recipe.js` | Layered recipe synth (events, pitch/volume curves, moving filters) |
| `js/library.js` | Built-in recipes (the Nature buttons; also examples for the AI) |
| `js/designer.js` | Built-in prompt-to-sound designer |
| `js/wav.js` | WAV export |
| `server.mjs` | Local server: serves the app and talks to Ollama or Claude |
