// BlipBlop UI: recording, waveforms, effect chain, presets, export and variations.
(() => {
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const state = {
    source: null,      // full recorded/loaded AudioBuffer
    name: 'blip',
    trim: [0, 1],      // selected part of the source, as fractions
    chain: [],         // [{ id, type, enabled, params }]
    processed: null,   // result AudioBuffer
    variations: [],
    touch: Fx.touchDefaults(), // Final touch sliders, applied after the effect chain
  };
  const history = { stack: ['[]'], index: 0 };
  let nextId = 1;

  // ---------- Audio context & playback ----------
  let actx = null;
  function ac() {
    if (!actx) actx = new AudioContext();
    if (actx.state === 'suspended') actx.resume();
    return actx;
  }

  let playing = null; // { src, start, dur, which }
  function play(buf, which) {
    stop();
    if (!buf) return;
    const ctx = ac();
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = which === 'out' && $('#loopChk').checked;
    src.connect(ctx.destination);
    src.start();
    playing = { src, start: ctx.currentTime, dur: buf.duration, which };
    src.onended = () => { if (playing && playing.src === src) { playing = null; drawAll(); } };
    requestAnimationFrame(tick);
  }
  function stop() {
    if (playing) { try { playing.src.stop(); } catch {} playing = null; drawAll(); }
  }
  function tick() {
    if (!playing) return;
    drawAll();
    requestAnimationFrame(tick);
  }
  function playFrac() {
    if (!playing) return null;
    const f = (ac().currentTime - playing.start) / playing.dur;
    return playing.src.loop ? f % 1 : Math.min(1, f);
  }

  // ---------- Waveform drawing ----------
  const css = getComputedStyle(document.documentElement);
  const color = (v) => css.getPropertyValue(v).trim();

  function drawWave(cv, buf, { sel, head, stroke, emptyText }) {
    const dpr = window.devicePixelRatio || 1;
    const w = cv.clientWidth, h = cv.clientHeight;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
      cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    }
    const g = cv.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    g.fillStyle = color('--line');
    g.fillRect(0, h / 2, w, 1);
    if (!buf) {
      g.fillStyle = color('--muted');
      g.font = '13px system-ui, sans-serif';
      g.textAlign = 'center';
      g.fillText(emptyText, w / 2, h / 2 - 10);
      return;
    }
    const d = buf.getChannelData(0);
    const step = d.length / w;
    g.fillStyle = stroke;
    for (let x = 0; x < w; x++) {
      const a = Math.floor(x * step), b = Math.max(a + 1, Math.floor((x + 1) * step));
      let mn = 1, mx = -1;
      for (let i = a; i < b && i < d.length; i++) { const s = d[i]; if (s < mn) mn = s; if (s > mx) mx = s; }
      if (mx < mn) continue;
      const y1 = (1 - mx) * h / 2, y2 = (1 - mn) * h / 2;
      g.fillRect(x, y1, 1, Math.max(1, y2 - y1));
    }
    if (sel) {
      g.fillStyle = 'rgba(8, 7, 12, 0.62)';
      g.fillRect(0, 0, sel[0] * w, h);
      g.fillRect(sel[1] * w, 0, w - sel[1] * w, h);
      g.fillStyle = color('--accent-2');
      g.fillRect(sel[0] * w - 1, 0, 2, h);
      g.fillRect(sel[1] * w - 1, 0, 2, h);
    }
    if (head != null) {
      g.fillStyle = '#fff';
      g.fillRect(head * w, 0, 1.5, h);
    }
  }

  function drawAll() {
    const f = playFrac();
    let srcHead = null, outHead = null;
    if (playing && playing.which === 'src') srcHead = state.trim[0] + f * (state.trim[1] - state.trim[0]);
    if (playing && playing.which === 'out') outHead = f;
    drawWave($('#srcCanvas'), state.source, {
      sel: state.source ? state.trim : null, head: srcHead,
      stroke: color('--wave-src'), emptyText: 'Record, load a file, or try the test blip',
    });
    drawWave($('#outCanvas'), state.processed, {
      head: outHead, stroke: color('--wave-out'), emptyText: 'Processed sound appears here',
    });
  }
  window.addEventListener('resize', drawAll);

  // ---------- Source handling ----------
  function trimmed() { return Fx.slice(state.source, state.trim[0], state.trim[1]); }

  function setSource(buf, name, kind = 'recording') {
    state.source = buf;
    state.sourceKind = kind;
    state.trim = [0, 1];
    if (name) { state.name = name; $('#nameInput').value = name; }
    updateSourceInfo();
    drawAll();
    scheduleProcess(0);
  }
  function updateSourceInfo() {
    const b = state.source;
    if (!b) { $('#sourceInfo').textContent = 'No sound yet'; return; }
    const sel = (state.trim[1] - state.trim[0]) * b.duration;
    $('#sourceInfo').textContent = `${b.duration.toFixed(2)}s · using ${sel.toFixed(2)}s`;
  }

  async function loadArrayBuffer(ab, name) {
    try {
      const buf = await ac().decodeAudioData(ab);
      setSource(buf, name);
    } catch (e) {
      toast('Could not read that audio file');
      console.error(e);
    }
  }

  function autoTrim() {
    if (!state.source) return;
    state.trim = Fx.findSound(state.source);
    updateSourceInfo(); drawAll(); scheduleProcess(0);
  }

  // Trim by dragging on the source waveform.
  (() => {
    const cv = $('#srcCanvas');
    let dragging = false, x0 = 0;
    const frac = (e) => {
      const r = cv.getBoundingClientRect();
      return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
    };
    cv.addEventListener('pointerdown', (e) => {
      if (!state.source) return;
      dragging = true; x0 = frac(e); cv.setPointerCapture(e.pointerId);
    });
    cv.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const x = frac(e);
      if (Math.abs(x - x0) < 0.003) return;
      state.trim = [Math.min(x0, x), Math.max(x0, x)];
      updateSourceInfo(); drawAll();
    });
    cv.addEventListener('pointerup', () => { if (dragging) { dragging = false; scheduleProcess(0); } });
    cv.addEventListener('dblclick', () => {
      if (!state.source) return;
      state.trim = [0, 1]; updateSourceInfo(); drawAll(); scheduleProcess(0);
    });
  })();

  // ---------- Recording ----------
  let rec = null;
  async function toggleRecord() {
    if (rec) { rec.recorder.stop(); return; }
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
    } catch (e) {
      toast('Microphone access was blocked or unavailable');
      return;
    }
    stop();
    const ctx = ac();
    const an = ctx.createAnalyser();
    an.fftSize = 1024;
    const ms = ctx.createMediaStreamSource(stream);
    ms.connect(an);
    const recorder = new MediaRecorder(stream);
    const chunks = [];
    recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    recorder.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop());
      ms.disconnect();
      rec = null;
      setRecUI(false);
      const blob = new Blob(chunks, { type: recorder.mimeType });
      await loadArrayBuffer(await blob.arrayBuffer(), 'recording');
      autoTrim();
    };
    rec = { recorder, t0: performance.now(), an, data: new Float32Array(an.fftSize) };
    recorder.start();
    setRecUI(true);
    meterLoop();
  }
  function meterLoop() {
    if (!rec) { $('#meterFill').style.width = '0'; return; }
    rec.an.getFloatTimeDomainData(rec.data);
    let p = 0;
    for (const s of rec.data) p = Math.max(p, Math.abs(s));
    $('#meterFill').style.width = `${Math.min(100, Math.sqrt(p) * 100)}%`;
    $('#recTime').textContent = `${((performance.now() - rec.t0) / 1000).toFixed(1)}s`;
    requestAnimationFrame(meterLoop);
  }
  function setRecUI(on) {
    $('#recBtn').classList.toggle('on', on);
    $('#recLabel').textContent = on ? 'Stop' : 'Record';
  }

  // ---------- Processing ----------
  let job = 0, timer = null;
  function scheduleProcess(delay = 120) {
    clearTimeout(timer);
    timer = setTimeout(processNow, delay);
  }
  async function processNow() {
    if (!state.source) return;
    const id = ++job;
    $('#status').textContent = 'Processing…';
    try {
      let b = await Fx.processChain(trimmed(), state.chain);
      b = Fx.trimTail(await Fx.finalTouch(b, state.touch));
      if ($('#normalizeChk').checked) b = Fx.normalize(b);
      if (id !== job) return;
      state.processed = b;
      $('#status').textContent = `${b.duration.toFixed(2)}s · ${b.sampleRate} Hz`;
      drawAll();
      if (playAfterProcess) { playAfterProcess = false; play(b, 'out'); }
    } catch (e) {
      console.error(e);
      if (id === job) $('#status').textContent = 'Error: ' + e.message;
    }
  }

  // ---------- Effect chain UI ----------
  const fmt = (v, d) => {
    if (d.type === 'select') return v;
    const n = Number(v);
    const s = Math.abs(n) >= 1000 ? (n / 1000).toFixed(1) + 'k' : (d.step && d.step < 1 ? n.toFixed(2) : Math.round(n));
    return `${s}${d.unit ? ' ' + d.unit : ''}`;
  };
  const toSlider = (v, d) => d.log ? Math.round(1000 * Math.log(v / d.min) / Math.log(d.max / d.min)) : v;
  const fromSlider = (t, d) => d.log ? Math.round(d.min * (d.max / d.min) ** (t / 1000)) : Number(t);

  function makeFx(type, params = {}) {
    return { id: nextId++, type, enabled: true, params: { ...Fx.defaults(type), ...params } };
  }

  function renderChain() {
    const list = $('#chain');
    list.innerHTML = '';
    if (!state.chain.length) {
      list.innerHTML = '<div class="empty">No effects yet. Pick a preset or add an effect.</div>';
      return;
    }
    state.chain.forEach((fx, i) => {
      const def = Fx.EFFECTS[fx.type];
      const card = document.createElement('div');
      card.className = 'fx' + (fx.enabled ? '' : ' off');
      card.innerHTML = `
        <div class="fx-head">
          <span class="num">${i + 1}</span>
          <input type="checkbox" ${fx.enabled ? 'checked' : ''} title="Enable / bypass">
          <span class="name">${def.name}</span>
          <button class="btn ghost" data-a="up" title="Move up" ${i === 0 ? 'disabled' : ''}>↑</button>
          <button class="btn ghost" data-a="down" title="Move down" ${i === state.chain.length - 1 ? 'disabled' : ''}>↓</button>
          <button class="btn ghost" data-a="rm" title="Remove">✕</button>
        </div>
        <div class="hint">${def.hint}</div>`;
      card.querySelector('input[type=checkbox]').addEventListener('change', (e) => {
        fx.enabled = e.target.checked; commit(); renderChain(); scheduleProcess(0);
      });
      card.querySelectorAll('[data-a]').forEach((b) => b.addEventListener('click', () => {
        const a = b.dataset.a;
        if (a === 'rm') state.chain.splice(i, 1);
        else {
          const j = a === 'up' ? i - 1 : i + 1;
          [state.chain[i], state.chain[j]] = [state.chain[j], state.chain[i]];
        }
        commit(); renderChain(); scheduleProcess(0);
      }));

      for (const [key, d] of Object.entries(def.params)) {
        card.append(paramRow(d, fx.params, key,
          () => scheduleProcess(),
          () => { commit(); scheduleProcess(0); }));
      }
      list.append(card);
    });
  }

  // One labelled slider/select bound to obj[key]. onInput fires while dragging, onCommit when done.
  function paramRow(d, obj, key, onInput, onCommit) {
    const row = document.createElement('div');
    row.className = 'param';
    const lab = document.createElement('label');
    lab.textContent = d.label;
    const val = document.createElement('span');
    val.className = 'val mono';
    val.textContent = fmt(obj[key], d);
    let input;
    if (d.type === 'select') {
      input = document.createElement('select');
      input.className = 'text';
      for (const o of d.options) input.add(new Option(o, o, false, o === obj[key]));
      input.addEventListener('change', () => { obj[key] = input.value; val.textContent = input.value; onCommit(); });
    } else {
      input = document.createElement('input');
      input.type = 'range';
      input.min = d.log ? 0 : d.min;
      input.max = d.log ? 1000 : d.max;
      input.step = d.log ? 1 : (d.step ?? 1);
      input.value = toSlider(obj[key], d);
      input.addEventListener('input', () => {
        obj[key] = fromSlider(input.value, d);
        val.textContent = fmt(obj[key], d);
        onInput();
      });
      input.addEventListener('change', onCommit);
      input.addEventListener('dblclick', () => {
        obj[key] = d.def; input.value = toSlider(d.def, d);
        val.textContent = fmt(d.def, d); onCommit();
      });
      input.title = 'Double-click to reset';
    }
    row.append(lab, input, val);
    return row;
  }

  // ---------- Final touch (quick knobs on the finished result) ----------
  function renderTouch() {
    const box = $('#touchParams');
    box.innerHTML = '';
    for (const [key, d] of Object.entries(Fx.TOUCH)) {
      box.append(paramRow(d, state.touch, key, () => { updateTouchUI(); scheduleProcess(); },
        () => { updateTouchUI(); scheduleProcess(0); }));
    }
    updateTouchUI();
  }
  function updateTouchUI() {
    $('#touchReset').disabled = Fx.touchIsOff(state.touch);
  }

  // ---------- Synth ----------
  let synthParams = null, synthTimer = null;
  function renderSynthParams() {
    const box = $('#synthParams');
    box.innerHTML = '';
    if (!synthParams) { box.innerHTML = '<p class="muted small">Pick a sound type first.</p>'; return; }
    for (const [key, d] of Object.entries(Synth.PARAMS)) {
      box.append(paramRow(d, synthParams, key,
        () => { clearTimeout(synthTimer); synthTimer = setTimeout(() => synthToSource(false), 120); },
        () => synthToSource(true)));
    }
  }
  function synthToSource(andPlay, name) {
    if (!synthParams) return;
    const buf = Synth.render(synthParams, ac().sampleRate);
    setSource(buf, name, 'synth');
    if (andPlay) play(buf, 'synth');
  }
  // ---------- Recipes (layered sounds: nature and anything the AI invents) ----------
  function useRecipe(recipe, name) {
    state.recipe = Recipe.sanitize(recipe);
    $('#recipeJson').value = JSON.stringify(state.recipe, null, 1);
    $('#mutateBtn').disabled = false;
    setSource(Recipe.render(state.recipe, ac().sampleRate), name, 'recipe');
  }

  function useSynth(params, name) {
    synthParams = params;
    $('#mutateBtn').disabled = false;
    $('#synthPlayBtn').disabled = false;
    renderSynthParams();
    synthToSource(true, name);
  }

  // ---------- Undo / redo ----------
  const snapshot = () => JSON.stringify(state.chain.map(({ type, enabled, params }) => ({ type, enabled, params })));
  function commit() {
    const s = snapshot();
    if (s === history.stack[history.index]) return;
    history.stack = history.stack.slice(0, history.index + 1);
    history.stack.push(s);
    if (history.stack.length > 200) history.stack.shift();
    history.index = history.stack.length - 1;
    updateUndoUI();
  }
  function restore(s) {
    state.chain = JSON.parse(s).map((f) => ({ ...makeFx(f.type, f.params), enabled: f.enabled }));
    renderChain(); scheduleProcess(0); updateUndoUI();
  }
  function undo() { if (history.index > 0) restore(history.stack[--history.index]); }
  function redo() { if (history.index < history.stack.length - 1) restore(history.stack[++history.index]); }
  function updateUndoUI() {
    $('#undoBtn').disabled = history.index <= 0;
    $('#redoBtn').disabled = history.index >= history.stack.length - 1;
  }

  // ---------- Export ----------
  function download(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
  const baseName = () => ($('#nameInput').value.trim() || 'blip').replace(/[^\w\-]+/g, '_');

  // ---------- Variations ----------
  async function generateVariations() {
    if (!state.processed) { toast('Make a sound first'); return; }
    const count = Math.max(2, Math.min(24, Number($('#varCount').value) || 6));
    const pitch = Math.max(0, Number($('#varPitch').value) || 0);
    const vol = Math.max(0, Number($('#varVol').value) || 0);
    const rnd = (a, b) => a + Math.random() * (b - a);
    $('#varBtn').disabled = true;
    const base = state.processed;
    const out = [];
    for (let i = 0; i < count; i++) {
      const st = rnd(-pitch, pitch), db = rnd(-vol, 0);
      const buf = await Fx.processChain(base, [
        makeFx('pitch', { semitones: st, sweep: 0 }),
        makeFx('volume', { gain: db, fadeIn: 0, fadeOut: 0 }),
      ]);
      out.push({ buf, label: `${st >= 0 ? '+' : ''}${st.toFixed(1)}st ${db.toFixed(1)}dB` });
    }
    state.variations = out;
    $('#varBtn').disabled = false;
    renderVariations();
  }
  function renderVariations() {
    const ul = $('#varList');
    ul.innerHTML = '';
    state.variations.forEach((v, i) => {
      const li = document.createElement('li');
      li.innerHTML = `<button class="btn ghost" data-a="play">▶</button><span>#${i + 1} ${v.label}</span><button class="btn ghost" data-a="save" title="Export">⤓</button>`;
      li.querySelector('[data-a=play]').onclick = () => play(v.buf, 'var');
      li.querySelector('[data-a=save]').onclick = () => download(encodeWav(v.buf), `${baseName()}_${String(i + 1).padStart(2, '0')}.wav`);
      ul.append(li);
    });
    $('#varSaveBtn').disabled = !state.variations.length;
  }
  async function exportAllVariations() {
    for (let i = 0; i < state.variations.length; i++) {
      download(encodeWav(state.variations[i].buf), `${baseName()}_${String(i + 1).padStart(2, '0')}.wav`);
      await new Promise((r) => setTimeout(r, 300));
    }
  }

  // ---------- AI sound designer (needs the local server: npm start) ----------
  let playAfterProcess = false;
  const AI_IDEAS = [
    'retro coin pickup', 'sword swing whoosh', 'heavy metal door slam in a cave', 'sci-fi laser blast',
    'cute slime jump', 'deep explosion far away', 'magic healing sparkle', 'creepy ghost moan',
    'menu click', 'engine hum loop',
  ];

  function clampParams(defs, params = {}) {
    const out = {};
    for (const [k, d] of Object.entries(defs)) {
      const v = params[k];
      if (d.type === 'select') out[k] = d.options.includes(v) ? v : d.def;
      else out[k] = Number.isFinite(v) ? Math.max(d.min, Math.min(d.max, v)) : d.def;
    }
    return out;
  }

  function applyDesign(d) {
    state.chain = (d.chain || [])
      .filter((f) => Fx.EFFECTS[f.type])
      .map((f) => makeFx(f.type, clampParams(Fx.EFFECTS[f.type].params, f.params)));
    commit(); renderChain();
    const name = (d.name || 'sound').replace(/[^\w\-]+/g, '_').slice(0, 60);
    $('#nameInput').value = name;
    state.name = name;
    playAfterProcess = true;
    if (d.recipe) {
      useRecipe(d.recipe, name);
    } else if (d.synth) {
      synthParams = clampParams(Synth.PARAMS, d.synth);
      $('#mutateBtn').disabled = false;
      $('#synthPlayBtn').disabled = false;
      renderSynthParams();
      setSource(Synth.render(synthParams, ac().sampleRate), name, 'synth');
    } else if (state.source) {
      scheduleProcess(0);
    } else {
      playAfterProcess = false;
      toast('Effects ready. Record or load a sound to hear them.');
    }
  }

  // ---------- Real sounds: text-to-audio model running on this PC ----------
  let takes = [];
  async function makeRealSound(prompt) {
    const out = $('#aiOut');
    const seconds = Number($('#audioSecs').value), count = Number($('#audioCount').value);
    const t0 = Date.now();
    const tick = () => {
      out.textContent = `Making ${count} take${count > 1 ? 's' : ''} of real sound… ${Math.round((Date.now() - t0) / 1000)} s` +
        ' (the very first time also loads the model)';
    };
    tick();
    const timer = setInterval(tick, 1000);
    try {
      const res = await fetch('/api/sound', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt, seconds, count }),
      });
      const data = await res.json().catch(() => ({ error: `Server error ${res.status}` }));
      if (!res.ok) throw new Error(data.error || `Server error ${res.status}`);
      takes = await Promise.all(data.sounds.map(async (b64) => {
        const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
        const buf = await ac().decodeAudioData(bytes.buffer);
        return Fx.slice(buf, ...Fx.findSound(buf, 0.02)); // drop silence at the start and end
      }));
      const name = prompt.toLowerCase().replace(/[^\w\-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'sound';
      // A fresh sound starts with a clean chain and untouched Final touch sliders.
      state.chain = []; commit(); renderChain();
      state.touch = Fx.touchDefaults(); renderTouch();
      $('#nameInput').value = name;
      state.name = name;
      renderTakes(name);
      useTake(0, name);
      out.className = 'ai-out ok small';
      out.textContent = `Made in ${data.time} s.` + (takes.length > 1 ? ' Click the other takes to compare them.' : '');
    } finally {
      clearInterval(timer);
    }
  }
  function useTake(i, name) {
    $$('#takes .btn').forEach((b, j) => b.classList.toggle('on', i === j));
    playAfterProcess = true;
    setSource(takes[i], takes.length > 1 ? `${name}_${i + 1}` : name, 'recording');
  }
  function renderTakes(name) {
    const box = $('#takes');
    box.innerHTML = '';
    box.hidden = takes.length < 2;
    if (takes.length < 2) return;
    const label = document.createElement('span');
    label.className = 'muted small';
    label.textContent = 'Takes:';
    box.append(label);
    takes.forEach((_, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn ghost sm';
      b.textContent = `▶ ${i + 1}`;
      b.title = 'Use this take as the sound';
      b.onclick = () => useTake(i, name);
      box.append(b);
    });
  }
  function updateEngineUI() {
    const audio = $('#aiEngine').value === 'audio';
    $('#audioOpts').hidden = !audio;
    $('#designOpts').hidden = audio;
  }

  async function askAI(prompt) {
    if ($('#aiEngine').value === 'audio') {
      const out = $('#aiOut');
      out.className = 'ai-out muted small';
      $('#aiBtn').disabled = true;
      try {
        await makeRealSound(prompt);
      } catch (e) {
        out.className = 'ai-out err small';
        out.textContent = e.message;
      } finally {
        $('#aiBtn').disabled = false;
      }
      return;
    }
    // Built-in designer: keyword matching, instant, works offline.
    const out = $('#aiOut');
    const current = {
      sourceKind: state.source ? state.sourceKind : 'none',
      synth: state.sourceKind === 'synth' ? synthParams : null,
      recipe: state.sourceKind === 'recipe' ? state.recipe : null,
      chain: state.chain.map(({ type, enabled, params }) => ({ type, enabled, params })),
      modify: $('#aiModify').checked && !!state.source,
    };
    try {
      const data = Designer.design(prompt, current);
      applyDesign(data);
      out.className = 'ai-out ok small';
      out.textContent = data.explanation || 'Done.';
      $('#aiModify').checked = true;
    } catch (e) {
      out.className = 'ai-out err small';
      out.textContent = e.message;
    }
  }

  async function initAI() {
    for (const idea of AI_IDEAS) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = idea;
      b.onclick = () => { $('#aiPrompt').value = idea; $('#aiModify').checked = false; askAI(idea); };
      $('#aiIdeas').append(b);
    }
    $('#aiForm').onsubmit = (e) => {
      e.preventDefault();
      const p = $('#aiPrompt').value.trim();
      if (p) askAI(p);
    };
    const sel = $('#aiEngine');
    let saved = null;
    try { saved = localStorage.getItem('blipblop.engine'); } catch {}
    sel.onchange = () => { try { localStorage.setItem('blipblop.engine', sel.value); } catch {} updateEngineUI(); };
    const opt = (v) => sel.querySelector(`option[value="${v}"]`);
    try {
      const s = await (await fetch('/api/status')).json();
      const audio = opt('audio');
      audio.disabled = false; // when not set up, picking it explains how
      if (!s.audio?.installed) audio.textContent = 'Real sound: AI audio (free, needs setup)';
      // An old saved choice (the removed Ollama/Claude engines) simply falls through.
      sel.value = [saved, s.audio?.installed ? 'audio' : null, 'builtin'].find((v) => v && opt(v) && !opt(v).disabled);
    } catch {
      // No BlipBlop server (e.g. opened as a plain file): the built-in designer still works.
      opt('audio').textContent = 'Real sound (start BlipBlop with npm start)';
      sel.value = 'builtin';
    }
    updateEngineUI();
  }

  // ---------- Misc ----------
  let toastTimer;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg; t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 2400);
  }

  // ---------- Wire up ----------
  for (const [type, def] of Object.entries(Fx.EFFECTS)) $('#addSelect').add(new Option(def.name, type));
  for (const name of Object.keys(PRESETS)) {
    const b = document.createElement('button');
    b.className = 'btn';
    b.textContent = name;
    b.onclick = () => {
      state.chain = PRESETS[name].map((f) => makeFx(f.type, f.params));
      commit(); renderChain(); scheduleProcess(0);
      if (!state.source) toast('Preset loaded. Record or load a sound to hear it.');
    };
    $('#presets').append(b);
  }

  for (const cat of Object.keys(Synth.CATEGORIES)) {
    const b = document.createElement('button');
    b.className = 'btn';
    b.textContent = cat;
    b.onclick = () => useSynth(Synth.generate(cat), cat.toLowerCase().replace(/\W+/g, ''));
    $('#synthCats').append(b);
  }
  $('#mutateBtn').onclick = () => {
    if (state.sourceKind === 'recipe' && state.recipe) {
      playAfterProcess = true;
      useRecipe(Recipe.mutate(state.recipe));
    } else if (synthParams) {
      useSynth(Synth.mutate(synthParams));
    }
  };
  for (const [name, ex] of Object.entries(LIBRARY)) {
    const b = document.createElement('button');
    b.className = 'btn';
    b.textContent = name;
    b.onclick = () => {
      state.chain = ex.chain.map((c) => makeFx(c.type, c.params));
      commit(); renderChain();
      playAfterProcess = true;
      useRecipe(ex.recipe, name.toLowerCase().replace(/\W+/g, '_'));
    };
    $('#natureBtns').append(b);
  }
  $('#recipeApply').onclick = () => {
    try {
      playAfterProcess = true;
      useRecipe(JSON.parse($('#recipeJson').value));
    } catch (e) {
      playAfterProcess = false;
      toast('That recipe is not valid JSON: ' + e.message);
    }
  };
  $('#synthPlayBtn').onclick = () => synthParams && play(Synth.render(synthParams, ac().sampleRate), 'synth');
  renderSynthParams();
  renderTouch();
  $('#touchReset').onclick = () => { state.touch = Fx.touchDefaults(); renderTouch(); scheduleProcess(0); };

  $('#recBtn').onclick = toggleRecord;
  $('#fileInput').onchange = async (e) => {
    const f = e.target.files[0];
    if (f) await loadArrayBuffer(await f.arrayBuffer(), f.name.replace(/\.[^.]+$/, ''));
    e.target.value = '';
  };
  $('#testBtn').onclick = () => setSource(Fx.testBlip(ac().sampleRate), 'blip');
  $('#autoTrimBtn').onclick = autoTrim;
  $('#playSrcBtn').onclick = () => state.source && play(trimmed(), 'src');
  $('#playOutBtn').onclick = () => play(state.processed, 'out');
  $('#stopBtn').onclick = stop;
  // Remove the current sound (source, result, variations) to start over. The effect chain is kept.
  $('#clearSoundBtn').onclick = () => {
    stop();
    clearTimeout(timer);
    job++; // drop any processing still running
    playAfterProcess = false;
    Object.assign(state, { source: null, sourceKind: 'none', processed: null, recipe: null, variations: [], trim: [0, 1] });
    synthParams = null;
    renderSynthParams();
    renderVariations();
    $('#recipeJson').value = '';
    $('#mutateBtn').disabled = true;
    $('#synthPlayBtn').disabled = true;
    $('#aiModify').checked = false;
    $('#aiOut').textContent = '';
    takes = []; renderTakes('');
    $('#status').textContent = '';
    updateSourceInfo();
    drawAll();
    toast('Cleared. The effect chain is still there.');
  };
  $('#normalizeChk').onchange = () => scheduleProcess(0);
  $('#bounceBtn').onclick = () => {
    if (!state.processed) return;
    setSource(state.processed);
    state.chain = []; commit(); renderChain();
    state.touch = Fx.touchDefaults(); renderTouch(); // already baked into the new source
    toast('Result is now the source. Keep stacking!');
  };
  $('#exportBtn').onclick = () => {
    if (!state.processed) { toast('Nothing to export yet'); return; }
    download(encodeWav(state.processed), `${baseName()}.wav`);
  };
  $('#addBtn').onclick = () => {
    state.chain.push(makeFx($('#addSelect').value));
    commit(); renderChain(); scheduleProcess(0);
  };
  $('#clearBtn').onclick = () => { state.chain = []; commit(); renderChain(); scheduleProcess(0); };
  $('#undoBtn').onclick = undo;
  $('#redoBtn').onclick = redo;
  $('#varBtn').onclick = generateVariations;
  $('#varSaveBtn').onclick = exportAllVariations;

  // Drag & drop audio files anywhere.
  document.addEventListener('dragover', (e) => e.preventDefault());
  document.addEventListener('drop', async (e) => {
    e.preventDefault();
    const f = e.dataTransfer.files[0];
    if (f && f.type.startsWith('audio')) await loadArrayBuffer(await f.arrayBuffer(), f.name.replace(/\.[^.]+$/, ''));
  });

  document.addEventListener('keydown', (e) => {
    const typing = /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName) && document.activeElement.type !== 'range' && document.activeElement.type !== 'checkbox';
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !typing) { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y' && !typing) { e.preventDefault(); redo(); return; }
    if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === 'Space') {
      e.preventDefault();
      if (document.activeElement !== document.body) document.activeElement.blur(); // stop the focused button also clicking
      if (playing) stop();
      else if (e.shiftKey) state.source && play(trimmed(), 'src');
      else play(state.processed, 'out');
    } else if (e.key.toLowerCase() === 'r') {
      toggleRecord();
    }
  });

  renderChain();
  updateUndoUI();
  drawAll();
  initAI();
})();
