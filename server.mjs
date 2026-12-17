// BlipBlop local server: serves the studio and runs the Real sound engine, a text-to-audio model
// (Stable Audio Open Small) on this PC. Run: npm start   (or double-click "Start BlipBlop.bat")
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { exec, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 5173;

class UserError extends Error {}

// ---------- Real sounds: a text-to-audio model (Stable Audio Open Small) on this PC ----------
// "Set up real sounds.bat" installs it into audio-ai/.venv. The worker starts on first use and
// stays running so the model only loads once.
const AUDIO_PY = path.join(ROOT, 'audio-ai', '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
const audioInstalled = () => existsSync(AUDIO_PY);
let worker = null;
let nextJob = 1;
const pending = new Map();

function startWorker() {
  const proc = spawn(AUDIO_PY, ['-u', path.join(ROOT, 'audio-ai', 'sound_worker.py')], { stdio: ['pipe', 'pipe', 'pipe'] });
  readline.createInterface({ input: proc.stdout }).on('line', (line) => {
    let msg;
    try { msg = JSON.parse(line); } catch { return; }
    const job = pending.get(msg.id);
    if (!job) return;
    pending.delete(msg.id);
    msg.error ? job.reject(new UserError(msg.error)) : job.resolve(msg);
  });
  readline.createInterface({ input: proc.stderr }).on('line', (line) => console.log('[sound] ' + line));
  proc.on('exit', (code) => {
    console.log(`[sound] worker stopped (${code})`);
    for (const job of pending.values()) job.reject(new UserError('The audio model stopped unexpectedly. Try again.'));
    pending.clear();
    if (worker === proc) worker = null;
  });
  proc.on('error', (e) => console.error('[sound] ' + e.message));
  return proc;
}

function generateSound({ prompt, seconds, count }) {
  if (!audioInstalled()) throw new UserError('Real sounds are not set up yet. Run "Set up real sounds.bat" in the BlipBlop folder, then restart BlipBlop.');
  worker ??= startWorker();
  const id = nextJob++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    worker.stdin.write(JSON.stringify({ id, prompt, seconds, count }) + '\n');
  });
}
process.on('exit', () => worker?.kill());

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
  for await (const chunk of req) { raw += chunk; if (raw.length > 20_000) throw new UserError('Request too large'); }
  return JSON.parse(raw);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  try {
    if (req.method === 'GET' && url.pathname === '/api/status') {
      return send(res, 200, { audio: { installed: audioInstalled() } });
    }
    if (req.method === 'POST' && url.pathname === '/api/sound') {
      const body = await readJson(req);
      const prompt = String(body.prompt ?? '').trim().slice(0, 500);
      if (!prompt) throw new UserError('Describe the sound you want.');
      const seconds = Math.min(11, Math.max(0.5, Number(body.seconds) || 3));
      const count = Math.min(4, Math.max(1, Math.round(Number(body.count) || 1)));
      return send(res, 200, await generateSound({ prompt, seconds, count }));
    }
    if (req.method === 'GET') {
      const p = url.pathname === '/' ? '/index.html' : url.pathname;
      if (!PUBLIC.has(p)) return send(res, 404, 'Not found', 'text/plain');
      return send(res, 200, await fs.readFile(path.join(ROOT, p)), TYPES[path.extname(p)]);
    }
    send(res, 405, 'Method not allowed', 'text/plain');
  } catch (err) {
    if (err instanceof UserError) return send(res, 400, { error: err.message });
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
