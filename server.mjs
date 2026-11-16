// BlipBlop local server: serves the studio and turns text prompts into sound designs,
// either with a free local model through Ollama or with Claude (paid, needs ANTHROPIC_API_KEY).
// Run: npm start   (reads optional settings from a .env file: ANTHROPIC_API_KEY, OLLAMA_MODEL, OLLAMA_URL)
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import { exec } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import Anthropic from '@anthropic-ai/sdk';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 5173;
const MODEL = 'claude-opus-5-5';

// ---------- Load the effect catalog and recipe library straight from the browser code ----------
const files = ['js/effects.js', 'js/recipe.js', 'js/library.js'];
const code = (await Promise.all(files.map((f) => fs.readFile(path.join(ROOT, f), 'utf8')))).join('\n') +
  '\n;({ Fx, Recipe, LIBRARY })';
const { Fx, Recipe, LIBRARY } = vm.runInNewContext(code, { Math });

// ---------- Output format the AI must follow ----------
function paramSchema(d) {
  if (d.type === 'select') return { type: 'string', enum: d.options };
  return { type: 'number', description: `${d.label}, ${d.min} to ${d.max}${d.unit ? ' ' + d.unit : ''}` };
}
function objectSchema(props) {
  return { type: 'object', properties: props, required: Object.keys(props), additionalProperties: false };
}
const curveSchema = (key, desc) => ({
  type: 'array',
  description: desc,
  items: objectSchema({ t: { type: 'number', description: 'time, 0 to 1' }, [key]: { type: 'number' } }),
});

const LAYER_SCHEMA = objectSchema({
  source: { type: 'string', enum: Recipe.SOURCES },
  count: { type: 'integer', description: 'number of events, 1 to 600' },
  timing: { type: 'string', enum: ['even', 'random'] },
  start: { type: 'number', description: 'when events may begin, 0 to 1 of duration' },
  end: { type: 'number', description: 'when events may begin at the latest, 0 to 1 of duration' },
  eventLength: { type: 'number', description: 'seconds per event' },
  lengthRandom: { type: 'number', description: '0 to 1' },
  pitch: curveSchema('hz', 'pitch over each event (ignored for noise sources)'),
  pitchRandom: { type: 'number', description: 'random pitch offset per event, semitones' },
  vibratoDepth: { type: 'number', description: 'semitones' },
  vibratoRate: { type: 'number', description: 'Hz' },
  fmRatio: { type: 'number' },
  fmDepth: { type: 'number', description: '0 = off' },
  volume: curveSchema('level', 'volume over each event, levels 0 to 1'),
  gain: { type: 'number', description: '0 to 1' },
  gainRandom: { type: 'number', description: '0 to 1' },
  shape: curveSchema('level', 'layer volume over the whole sound, levels 0 to 1'),
  filter: { type: 'string', enum: Recipe.FILTERS },
  filterFreq: curveSchema('hz', 'filter frequency over the whole sound'),
  filterQ: { type: 'number' },
});

const OUTPUT_SCHEMA = objectSchema({
  name: { type: 'string', description: 'Short snake_case file name, e.g. "robin_song".' },
  explanation: { type: 'string', description: 'One or two plain sentences on how the sound was built.' },
  recipe: {
    anyOf: [objectSchema({ duration: { type: 'number', description: 'seconds' }, layers: { type: 'array', items: LAYER_SCHEMA } }), { type: 'null' }],
    description: 'The new source sound, or null to keep the current source.',
  },
  chain: {
    type: 'array',
    description: 'Effect chain applied after the recipe, top to bottom.',
    items: {
      anyOf: Object.entries(Fx.EFFECTS).map(([type, def]) => objectSchema({
        type: { type: 'string', enum: [type] },
        params: objectSchema(Object.fromEntries(Object.entries(def.params).map(([k, d]) => [k, paramSchema(d)]))),
      })),
    },
  },
});

// ---------- Instructions ----------
const describeParams = (params) => Object.entries(params).map(([k, d]) =>
  d.type === 'select'
    ? `    - ${k}: one of ${d.options.join(', ')}`
    : `    - ${k}: ${d.min} to ${d.max}${d.unit ? ' ' + d.unit : ''}`).join('\n');

const EXAMPLE_NAMES = ['Bird song', 'Cricket', 'Frog', 'Water drop', 'Rain', 'Wind', 'Fire', 'Footstep gravel', 'Thunder', 'Door creak', 'Bell'];
const EXAMPLES = {
  ...Object.fromEntries(EXAMPLE_NAMES.map((n) => [n, LIBRARY[n]])),
  'Retro laser': { recipe: { duration: 0.3, layers: [{ source: 'square', count: 1, eventLength: 0.25,
    pitch: [{ t: 0, hz: 1800 }, { t: 1, hz: 200 }], volume: [{ t: 0, level: 1 }, { t: 1, level: 0 }], gain: 0.8 }] }, chain: [] },
};

// strict = the model must fill every field (Claude, schema-enforced);
// otherwise it may leave fields out and BlipBlop fills defaults (much faster for local models).
const makeSystem = (strict) => `You are the sound designer inside BlipBlop, a studio for video game sound effects.
The user describes any sound in plain words. You write a sound RECIPE plus an effect chain, and BlipBlop renders the audio. You can make anything: nature, animals, foley, machines, magic, UI, retro blips. Think about how the real sound behaves physically, then build it from layers.

RECIPE MODEL
A recipe has a total duration (seconds) and 1 to 6 layers that play together. Each layer:
- source: sine (pure, whistles, birds, drops), triangle (soft), square/saw (buzzy, retro, machines), pulse (very buzzy: frogs, insects, engines), noise (white: hiss, crackle, impacts), pink (softer noise: wind, rain, rustle), brown (deep rumble: thunder, waves, fire).
- Events: the layer fires "count" events of "eventLength" seconds, placed between start and end (fractions of duration), evenly or at random times. 1 long event = a continuous texture (wind). Many tiny events = a granular texture (rain = hundreds of 5-10 ms noise events, fire crackle, gravel crunch). A few shaped events = calls (chirps, hoots, croaks).
- pitch: points {t, hz} over EACH event (t from 0 to 1). Swoops make chirps and drops; rising pitch on a short sine = water drop. Ignored for noise sources.
- volume: points {t, level} over EACH event: the attack and decay. Short attack = hit, slow attack = swell.
- pitchRandom (semitones), lengthRandom and gainRandom (0 to 1) make every event different, which makes nature sound natural.
- vibratoDepth (semitones) and vibratoRate (Hz): fast vibrato = trills and warbles, slow = wobble.
- fmRatio and fmDepth: frequency modulation. Non-integer ratio with depth 2-6 = bells, metal, glass. 0 depth = off.
- shape: points {t, level} over the WHOLE sound: gusts, swells, fade-ins.
- filter (none, lowpass, highpass, bandpass), filterFreq points {t, hz} over the whole sound, filterQ (0.5 gentle, 5+ resonant/whistling). A moving bandpass on pink noise = wind. Lowpass on brown = rumble.
- gain 0 to 1: mix level of the layer.
${strict ? 'Fill in every field. Unused curves can be one point. Typical defaults:' : 'Leave out any layer field that should keep its default, like the examples do. Defaults:'} volume [{t:0,level:0},{t:0.05,level:1},{t:1,level:0}], shape [{t:0,level:1}], filter none with filterFreq [{t:0,hz:2000}], filterQ 0.7, fmRatio 2, fmDepth 0, vibratoRate 6.

EXAMPLE RECIPES (fields left out here use the defaults above):
${Object.entries(EXAMPLES).map(([n, ex]) => `${n}: ${JSON.stringify(ex)}`).join('\n')}

EFFECTS (applied after the recipe, top to bottom):
${Object.entries(Fx.EFFECTS).map(([type, def]) => `- ${type} (${def.name}): ${def.hint}\n${describeParams(def.params) || '    (no settings)'}`).join('\n')}

RULES
- Set recipe to null only when the user wants to keep their current recorded sound and just change effects (e.g. "make my voice sound like a robot").
- When asked to change the current sound, start from the current recipe and chain you are given and adjust them.
- Keep effect chains short (0 to 4). Put "loop" last, only for looping sounds (ambience, engines).
- The name is short snake_case. The explanation is one or two plain sentences, no jargon.${strict ? '' : `
- Reply with one JSON object only: {"name": ..., "explanation": ..., "recipe": {"duration": ..., "layers": [...]} or null, "chain": [{"type": ..., "params": {...}}]}`}`;
const SYSTEM = makeSystem(true);
const SYSTEM_LOCAL = makeSystem(false);

// ---------- Talking to the models ----------
function userMessage({ prompt, current, startingPoint }) {
  const start = startingPoint
    ? `\nA related recipe from BlipBlop's library, as a starting point. Adapt it to the request (change pitch, timing, layers and effects as needed):\n${JSON.stringify(startingPoint)}\n`
    : '';
  return baseMessage({ prompt, current }) + start;
}
function baseMessage({ prompt, current }) {
  const context = !current || current.sourceKind === 'none'
    ? 'There is no source sound yet.'
    : `Current source: ${current.sourceKind}.\n` +
      (current.recipe ? `Current recipe: ${JSON.stringify(current.recipe)}\n` : '') +
      (current.synth ? `Current simple-synth settings (rebuild as a recipe if you change the sound): ${JSON.stringify(current.synth)}\n` : '') +
      `Current effect chain: ${JSON.stringify(current.chain ?? [])}\n` +
      (current.modify ? 'The user wants to CHANGE the current sound.' : 'The user wants a NEW sound.');
  return `${context}\n\nRequest: ${prompt}`;
}

class UserError extends Error {}
const hasKey = () => Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);

// Paid: Claude through the Anthropic API (needs ANTHROPIC_API_KEY).
let client = null;
async function designClaude(req) {
  client ??= new Anthropic();
  const response = await client.beta.messages.create({
    model: MODEL,
    max_tokens: 16000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    cache_control: { type: 'ephemeral' },
    output_config: { effort: 'medium', format: { type: 'json_schema', schema: OUTPUT_SCHEMA } },
    system: SYSTEM,
    messages: [{ role: 'user', content: userMessage(req) }],
  });
  if (response.stop_reason === 'refusal') throw new UserError('Claude declined that request. Try describing the sound differently.');
  if (response.stop_reason === 'max_tokens') throw new UserError('The response was cut off. Try a simpler request.');
  const text = response.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  return JSON.parse(text);
}

// Free: a local model through Ollama (https://ollama.com), running on this computer.
const OLLAMA_URL = process.env.OLLAMA_URL || 'http://127.0.0.1:11434';
async function ollamaModel() {
  try {
    const res = await fetch(`${OLLAMA_URL}/api/tags`, { signal: AbortSignal.timeout(1500) });
    const { models = [] } = await res.json();
    const names = models.map((m) => m.name);
    if (process.env.OLLAMA_MODEL) return names.includes(process.env.OLLAMA_MODEL) ? process.env.OLLAMA_MODEL : null;
    // Prefer models that are good at writing JSON, otherwise take the first one installed.
    return names.find((n) => n.startsWith('qwen2.5')) ?? names.find((n) => n.startsWith('qwen')) ?? names[0] ?? null;
  } catch {
    return null;
  }
}

async function designOllama(req) {
  const model = await ollamaModel();
  if (!model) throw new UserError('Ollama is not running or has no models. Start Ollama, or run "ollama pull qwen2.5:3b".');
  const res = await fetch(`${OLLAMA_URL}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      stream: false,
      // Plain JSON mode instead of the full schema: the model only writes the settings that matter,
      // and the app fills in defaults and clamps everything. Several times faster on small GPUs.
      format: 'json',
      keep_alive: '30m',
      options: { num_ctx: 6144, temperature: 0.6, num_predict: 1500 },
      messages: [{ role: 'system', content: SYSTEM_LOCAL }, { role: 'user', content: userMessage(req) }],
    }),
    signal: AbortSignal.timeout(300_000),
  });
  if (!res.ok) throw new UserError(`Ollama error ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const data = await res.json();
  const sec = (ns) => ((ns ?? 0) / 1e9).toFixed(1);
  console.log(`Ollama ${model}: load ${sec(data.load_duration)}s, read ${data.prompt_eval_count ?? 0} tokens in ${sec(data.prompt_eval_duration)}s, ` +
    `wrote ${data.eval_count ?? 0} tokens in ${sec(data.eval_duration)}s, total ${sec(data.total_duration)}s`);
  try {
    return JSON.parse(data.message.content);
  } catch {
    throw new UserError('The local model returned something unreadable. Try again or rephrase.');
  }
}

// ---------- HTTP ----------
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const PUBLIC = new Set(['/index.html', '/styles.css', '/js/app.js', '/js/effects.js', '/js/synth.js', '/js/wav.js',
  '/js/designer.js', '/js/recipe.js', '/js/library.js']);

function send(res, status, body, type = 'application/json') {
  res.writeHead(status, { 'Content-Type': type });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

async function readJson(req) {
  let raw = '';
  for await (const chunk of req) { raw += chunk; if (raw.length > 200_000) throw new UserError('Request too large'); }
  return JSON.parse(raw);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  try {
    if (req.method === 'GET' && url.pathname === '/api/status') {
      return send(res, 200, { claude: { ready: hasKey(), model: MODEL }, ollama: { model: await ollamaModel() } });
    }
    if (req.method === 'POST' && url.pathname === '/api/design') {
      const body = await readJson(req);
      const prompt = String(body.prompt ?? '').trim().slice(0, 1000);
      if (!prompt) throw new UserError('Describe the sound you want.');
      const startingPoint = body.startingPoint?.recipe ? { recipe: Recipe.sanitize(body.startingPoint.recipe), chain: body.startingPoint.chain ?? [] } : null;
      const request = { prompt, current: body.current ?? { sourceKind: 'none' }, startingPoint };
      const result = body.engine === 'claude' ? await designClaude(request) : await designOllama(request);
      return send(res, 200, result);
    }
    if (req.method === 'GET') {
      const p = url.pathname === '/' ? '/index.html' : url.pathname;
      if (!PUBLIC.has(p)) return send(res, 404, 'Not found', 'text/plain');
      return send(res, 200, await fs.readFile(path.join(ROOT, p)), TYPES[path.extname(p)]);
    }
    send(res, 405, 'Method not allowed', 'text/plain');
  } catch (err) {
    if (err instanceof UserError) return send(res, 400, { error: err.message });
    if (err instanceof Anthropic.AuthenticationError) return send(res, 401, { error: 'Invalid API key. Check ANTHROPIC_API_KEY in your .env file.' });
    if (err instanceof Anthropic.RateLimitError) return send(res, 429, { error: 'Rate limited. Wait a moment and try again.' });
    if (err instanceof Anthropic.APIError) return send(res, 502, { error: `Claude API error ${err.status ?? ''}: ${err.message}` });
    if (!hasKey() && url.pathname === '/api/design') return send(res, 500, { error: 'No Anthropic API key found. Add ANTHROPIC_API_KEY to a .env file and restart the server.' });
    console.error(err);
    send(res, 500, { error: 'Something went wrong: ' + err.message });
  }
});

// If the port is taken (e.g. BlipBlop is already running), try the next few.
let port = PORT;
server.on('error', (err) => {
  if (err.code === 'EADDRINUSE' && port < PORT + 10) {
    console.log(`Port ${port} is in use (is BlipBlop already running?), trying ${port + 1}…`);
    server.listen(++port);
  } else {
    console.error(err.message);
    process.exit(1);
  }
});
server.on('listening', () => {
  const url = `http://localhost:${port}`;
  console.log(`BlipBlop running at ${url}  (close this window or press Ctrl+C to stop)`);
  // "--open" (used by "Start BlipBlop.bat") opens the studio in the default browser.
  if (process.argv.includes('--open')) {
    const cmd = process.platform === 'win32' ? `start "" "${url}"` : process.platform === 'darwin' ? `open "${url}"` : `xdg-open "${url}"`;
    exec(cmd);
  }
});
server.listen(port);
