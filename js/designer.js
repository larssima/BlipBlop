// Free, offline prompt-to-sound designer. Reads the words in a prompt and maps them to
// synth settings and effects. Returns the same shape as the AI designers:
// { name, explanation, synth | null, chain: [{ type, params }] }
const Designer = (() => {
  // Words that pick the base sound. "lib:" entries start from a recipe in LIBRARY,
  // the rest from a simple-synth category. Recipes come first so they win ties.
  const CATEGORIES = [
    ['lib:Bird song', /\b(bird ?songs?|songbirds?|sing\w*|forest|dawn|morning|warbl\w*|tweets)\b/g],
    ['lib:Bird chirp', /\b(birds?|tweet\w*|chirp\w*|twirp\w*|twe+t|sparrows?|robins?|finch\w*|cheep\w*)\b/g],
    ['lib:Cricket', /\b(crickets?|insects?|cicadas?|grasshoppers?|night)\b/g],
    ['lib:Frog', /\b(frogs?|toads?|croak\w*|swamp|ribbit)\b/g],
    ['lib:Owl', /\b(owls?|hoot\w*|pigeons?|doves?|coo\w*)\b/g],
    ['lib:Water drop', /\b(drops?|drip\w*|droplets?|plinks?|leak\w*)\b/g],
    ['lib:Bubbles', /\b(bubbl\w*|boil\w*|gurgl\w*|potions?|brew\w*)\b/g],
    ['lib:Rain', /\b(rain\w*|drizzl\w*|storms?|showers?)\b/g],
    ['lib:Wind', /\b(wind\w*|breez\w*|gusts?|blizzard|howl\w*)\b/g],
    ['lib:Ocean wave', /\b(waves?|ocean|sea|surf|beach|shore|tides?)\b/g],
    ['lib:Fire', /\b(fire|campfire|flames?|crackl\w*|torch\w*|burn\w*|fireplace|bonfire)\b/g],
    ['lib:Footstep gravel', /\b(footsteps?|steps?|walk\w*|gravel|stones?|pebbles?)\b/g],
    ['lib:Footstep grass', /\b(grass|snow|mud|dirt|sand)\b/g],
    ['lib:Leaves rustle', /\b(leaves|leaf|rustl\w*|bush\w*|foliage|paper)\b/g],
    ['lib:Thunder', /\b(thunder\w*)\b/g],
    ['lib:Door creak', /\b(creak\w*|squeak\w*|hinges?|floorboards?)\b/g],
    ['lib:Bell', /\b(bells?|chimes?|ding|gong)\b/g],
    ['Pickup', /\b(coins?|pick ?ups?|collect\w*|gems?|money|cash|points?|score|items?|loot|treasure|rings?)\b/g],
    ['Laser', /\b(lasers?|zaps?|blasters?|shoot\w*|shots?|pew|beams?|rays?|phasers?|guns?|plasma)\b/g],
    ['Explosion', /\b(explo\w*|boom|blasts?|bombs?|grenades?|crash\w*|rumble|destroy\w*|kaboom|detonat\w*)\b/g],
    ['Power-up', /\b(power ?ups?|level ?up|upgrade\w*|heal\w*|buff|spells?|charg\w*|unlock\w*|achievement)\b/g],
    ['Hit', /\b(hits?|punch\w*|hurt|damage|impacts?|slam\w*|smash\w*|doors?|thud\w*|kicks?|slaps?|attacks?|clash\w*|clang\w*|knock\w*|bonk)\b/g],
    ['Jump', /\b(jump\w*|hops?|bounc\w*|springs?|boing)\b/g],
    ['Blip', /\b(menu|clicks?|select\w*|ui|buttons?|beeps?|blips?|cursor|ticks?|notif\w*|type\w*|text|dialog\w*)\b/g],
    ['Alarm', /\b(alarms?|sirens?|alerts?|warnings?|danger)\b/g],
    ['Whoosh', /\b(whoosh\w*|swoosh\w*|woosh|swing\w*|swipe\w*|dash\w*|swish|throw\w*|arrows?|slash\w*|swords?)\b/g],
    ['Engine', /\b(engines?|motors?|hum\w*|drones?|cars?|machine\w*|generator|fan)\b/g],
  ];

  // Effects run in this order, whatever order the words came in.
  const ORDER = ['voice', 'pitch', 'ringmod', 'bitcrush', 'distortion', 'filter', 'wobble', 'tremolo',
    'stutter', 'echo', 'reverb', 'reverse', 'volume', 'loop'];

  // Descriptive words. synth() tweaks a synth sound, rec() is used instead on recordings,
  // fx() adds effects in both cases.
  const MODS = [
    { re: /\b(big|heavy|huge|giant|massive|bass|large|fat|chunky|enormous|thick)\b/, desc: 'bigger',
      synth: (s) => { s.freq *= 0.55; s.punch += 20; s.decay *= 1.3; },
      recipe: (r) => Recipe.scalePitch(r, 0.6),
      rec: (f) => f.set('voice', { pitch: -5, formant: -4 }) },
    { re: /\b(deep|deeper|low|lower)\b/, desc: 'deeper',
      synth: (s) => { s.freq *= 0.65; }, recipe: (r) => Recipe.scalePitch(r, 0.7),
      rec: (f) => f.set('voice', { pitch: -4, formant: -2 }) },
    { re: /\b(small|tiny|little|cute|squeaky|mini|baby)\b/, desc: 'smaller',
      synth: (s) => { s.freq *= 1.8; s.sustain *= 0.7; s.decay *= 0.7; },
      recipe: (r) => Recipe.scaleTime(Recipe.scalePitch(r, 1.5), 0.8),
      rec: (f) => f.set('voice', { pitch: 6, formant: 5 }) },
    { re: /\b(high|higher|chipmunk)\b/, desc: 'higher',
      synth: (s) => { s.freq *= 1.5; }, recipe: (r) => Recipe.scalePitch(r, 1.4),
      rec: (f) => f.set('voice', { pitch: 5, formant: 2 }) },
    { re: /\b(long|longer|slow|slower|lingering)\b/, desc: 'longer',
      synth: (s) => { s.sustain *= 1.8; s.decay *= 1.8; }, recipe: (r) => Recipe.scaleTime(r, 1.6),
      rec: (f) => f.set('pitch', { semitones: -3, sweep: 0 }) },
    { re: /\b(short|shorter|quick|fast|faster|snappy|tight)\b/, desc: 'shorter',
      synth: (s) => { s.sustain *= 0.5; s.decay *= 0.5; }, recipe: (r) => Recipe.scaleTime(r, 0.6),
      rec: (f) => f.set('pitch', { semitones: 3, sweep: 0 }) },
    { re: /\b(lots|many|dense|intense|busy|pouring|downpour|flock)\b/, desc: 'busier',
      recipe: (r) => r.layers.forEach((l) => { if (l.count > 2) l.count = Math.min(600, l.count * 2); }) },
    { re: /\b(light|sparse|few|lone|single|occasional)\b/, desc: 'sparser',
      recipe: (r) => r.layers.forEach((l) => { if (l.count > 2) l.count = Math.max(2, Math.round(l.count / 2)); }) },
    { re: /\b(caves?|cavern|cathedral|church|hall|dungeon|tunnel|temple|castle|stadium)\b/, desc: 'in a big echoing space',
      fx: (f) => f.set('reverb', { size: 3.5, decay: 2, tone: 7000, mix: 45 }) },
    { re: /\b(room|indoors?|inside|house|closet|bathroom)\b/, desc: 'in a room',
      fx: (f) => f.set('reverb', { size: 0.6, decay: 3, tone: 9000, mix: 22 }) },
    { re: /\b(far|distant|away|background|outside)\b/, desc: 'far away',
      fx: (f) => { f.set('filter', { type: 'lowpass', frequency: 1200, Q: 0.7 }); f.set('reverb', { size: 2, decay: 2, tone: 4000, mix: 40 }); } },
    { re: /\b(echo\w*|canyon|mountains?|valley|cliff)\b/, desc: 'with echo',
      fx: (f) => f.set('echo', { time: 0.3, feedback: 40, mix: 35 }) },
    { re: /\b(metal\w*|clang\w*|steel|iron|anvil|pipe|armou?r)\b/, desc: 'metallic',
      fx: (f) => { f.set('ringmod', { frequency: 420, wave: 'sine', mix: 35 }); f.set('echo', { time: 0.015, feedback: 60, mix: 30 }); } },
    { re: /\b(glass|crystal|bells?|chimes?|ice|icy)\b/, desc: 'glassy',
      synth: (s) => { s.wave = 'sine'; s.freq = Math.max(s.freq, 900); },
      fx: (f) => { f.set('ringmod', { frequency: 1200, wave: 'sine', mix: 40 }); f.set('reverb', { size: 1.5, decay: 2.5, tone: 14000, mix: 30 }); } },
    { re: /\b(robot\w*|android|mech|cyborg|computer|ai)\b/, desc: 'robotic',
      fx: (f) => { f.set('ringmod', { frequency: 70, wave: 'sine', mix: 100 }); f.set('bitcrush', { bits: 10, downsample: 1 }); } },
    { re: /\b(alien|ufo|martian|extraterrestrial|space\w*|sci-?fi)\b/, desc: 'alien',
      fx: (f) => { f.set('wobble', { rate: 6, depth: 70 }); f.set('ringmod', { frequency: 140, wave: 'triangle', mix: 45 }); } },
    { re: /\b(monsters?|demon\w*|boss|evil|beast|ogre|troll|dragon|giant|zombie|orc)\b/, desc: 'monstrous',
      synth: (s) => { s.freq *= 0.5; },
      rec: (f) => f.set('voice', { pitch: -7, formant: -5 }),
      fx: (f) => { f.set('distortion', { drive: 35, mix: 50 }); f.set('reverb', { size: 2, decay: 3, tone: 6000, mix: 25 }); } },
    { re: /\b(ghosts?|ghostly|spooky|creepy|haunted|eerie|horror|scary|moan\w*|spirit)\b/, desc: 'spooky',
      synth: (s) => {
        s.wave = 'sine'; s.freq = Math.min(s.freq, 380); s.attack += 150;
        s.sustain = Math.max(s.sustain, 500); s.decay = Math.max(s.decay, 500);
        s.slide = s.slide || -5; s.vibDepth = Math.max(s.vibDepth, 1); s.vibRate = 4;
      },
      fx: (f) => { f.set('wobble', { rate: 1, depth: 60 }); f.set('reverb', { size: 3, decay: 1.5, tone: 6000, mix: 50 }); } },
    { re: /\b(underwater|submerged|drown\w*)\b/, desc: 'underwater',
      fx: (f) => { f.set('filter', { type: 'lowpass', frequency: 450, Q: 4 }); f.set('wobble', { rate: 1.5, depth: 80 }); } },
    { re: /\b(radio|walkie|phone|intercom|telephone|announcer|transmission|megaphone)\b/, desc: 'like a radio',
      fx: (f) => { f.set('filter', { type: 'bandpass', frequency: 1600, Q: 2 }); f.set('distortion', { drive: 40, mix: 60 }); } },
    { re: /\b(retro|8.?bit|chiptune|arcade|pixel\w*|nes|gameboy|old.?school|lo.?fi|classic)\b/, desc: 'retro 8-bit',
      synth: (s) => { if (s.wave !== 'noise') s.wave = 'square'; },
      fx: (f) => f.set('bitcrush', { bits: 6, downsample: 4 }) },
    { re: /\b(magic\w*|sparkl\w*|fairy|twinkl\w*|enchant\w*|mystic\w*|wizard|shimmer\w*|holy|angel\w*)\b/, desc: 'magical',
      synth: (s) => { s.vibDepth = Math.max(s.vibDepth, 0.5); s.vibRate = 12; },
      fx: (f) => { f.set('echo', { time: 0.12, feedback: 45, mix: 30 }); f.set('reverb', { size: 1.5, decay: 2, tone: 14000, mix: 30 }); } },
    { re: /\b(glitch\w*|broken|corrupt\w*|errors?|bugg?y|static|malfunction\w*)\b/, desc: 'glitchy',
      fx: (f) => { f.set('stutter', { slice: 40, repeats: 3 }); f.set('bitcrush', { bits: 5, downsample: 6 }); } },
    { re: /\b(distort\w*|crunch\w*|gritty|dirty|angry|harsh|aggressive|rough|loud|brutal)\b/, desc: 'crunchy',
      synth: (s) => { s.punch += 20; },
      fx: (f) => f.set('distortion', { drive: 70, mix: 80 }) },
    { re: /\b(soft|gentle|muffled|warm|dull|quiet|calm|subtle)\b/, desc: 'softer',
      synth: (s) => { s.cutoff = Math.min(s.cutoff, 2500); s.punch = 0; },
      fx: (f) => f.set('filter', { type: 'lowpass', frequency: 1800, Q: 0.7 }) },
    { re: /\b(bright|sharp|crisp|thin|tinny|piercing)\b/, desc: 'brighter',
      fx: (f) => f.set('filter', { type: 'highpass', frequency: 600, Q: 0.7 }) },
    { re: /\b(sad|fail\w*|lose|lost|game ?over|death|die|dying|down|falling|fall|wrong|denied)\b/, desc: 'falling',
      synth: (s) => { s.slide = -Math.abs(s.slide) - 8; s.arp = s.arp ? -Math.abs(s.arp) : 0; },
      rec: (f) => f.set('pitch', { semitones: 0, sweep: -7 }) },
    { re: /\b(happy|win|victory|success|correct|good|yay|rising|rise|up|cheer\w*)\b/, desc: 'rising',
      synth: (s) => { s.slide = Math.abs(s.slide) + 5; if (!s.arp) { s.arp = 7; s.arpAt = 40; } },
      rec: (f) => f.set('pitch', { semitones: 0, sweep: 5 }) },
    { re: /\b(revers\w*|backwards?|portals?|suck\w*|vacuum|rewind|teleport\w*|warp)\b/, desc: 'reversed swell',
      fx: (f) => { f.set('reverb', { size: 2, decay: 2, tone: 10000, mix: 55 }); f.set('reverse', {}); } },
    { re: /\b(loop\w*|ambien\w*|continuous|constant|idle|engine|hum\w*|drone)\b/, desc: 'looping',
      synth: (s) => { s.sustain = Math.max(s.sustain, 900); s.decay = Math.min(s.decay, 150); s.repeat = 1; },
      fx: (f) => f.set('loop', { crossfade: 300 }) },
    { re: /\b(wobbl\w*|wavy|drunk|dizzy|warped|woozy)\b/, desc: 'wobbly',
      fx: (f) => f.set('wobble', { rate: 4, depth: 60 }) },
    { re: /\b(buzz\w*|electric\w*|zaps?|sparks?|shock\w*|lightning|energy)\b/, desc: 'buzzing',
      fx: (f) => f.set('tremolo', { rate: 30, depth: 80, wave: 'square' }) },
    { re: /\b(stutter\w*|repeat\w*|b-b-\w*)\b/, desc: 'stuttering',
      fx: (f) => f.set('stutter', { slice: 60, repeats: 3 }) },
  ];

  // "no echo", "less reverb", "more distortion": which effect each word means.
  const EFFECT_WORDS = {
    echo: 'echo', echoes: 'echo', delay: 'echo',
    reverb: 'reverb', space: 'reverb', room: 'reverb', cave: 'reverb', hall: 'reverb',
    distortion: 'distortion', distorted: 'distortion', grit: 'distortion', crunch: 'distortion', drive: 'distortion',
    bitcrush: 'bitcrush', crush: 'bitcrush', '8bit': 'bitcrush', retro: 'bitcrush',
    wobble: 'wobble', vibrato: 'wobble',
    robot: 'ringmod', metal: 'ringmod', ringmod: 'ringmod', metallic: 'ringmod',
    filter: 'filter', muffle: 'filter', muffled: 'filter',
    loop: 'loop', stutter: 'stutter', tremolo: 'tremolo', buzz: 'tremolo',
    reverse: 'reverse', reversed: 'reverse',
  };
  const STRENGTH = { echo: 'mix', reverb: 'mix', distortion: 'drive', bitcrush: null, wobble: 'depth',
    ringmod: 'mix', tremolo: 'depth', stutter: 'repeats' };

  function design(prompt, current = {}) {
    let text = ' ' + prompt.toLowerCase().replace(/[^\w\s'-]+/g, ' ') + ' ';
    const sourceKind = current.sourceKind || 'none';
    const aboutRecording = /\b(my (voice|recording|sound)|this|it)\b/.test(text);
    const modify = sourceKind !== 'none' && (current.modify || (sourceKind !== 'synth' && aboutRecording));
    const descs = [];
    const nameWords = [];

    // Effect chain, starting from the current one when changing a sound.
    const fx = new Map();
    if (modify) for (const f of current.chain || []) if (f.enabled !== false) fx.set(f.type, { ...f.params });
    const f = {
      set: (type, params) => fx.set(type, { ...Fx.defaults(type), ...(fx.get(type) || {}), ...params }),
    };

    // Removals and reductions first, and strip them out so they don't also count as additions.
    text = text.replace(/\b(no|without|remove|drop|less|minus|fewer|lose the|get rid of( the)?)\s+(\w+)/g, (m, verb, _t, word) => {
      const type = EFFECT_WORDS[word];
      if (!type) return m;
      const key = STRENGTH[type];
      if (verb === 'less' || verb === 'fewer') {
        if (fx.has(type) && key) { fx.get(type)[key] *= 0.5; descs.push(`less ${word}`); }
        else if (fx.has(type)) { fx.delete(type); descs.push(`no ${word}`); }
      } else if (fx.delete(type)) descs.push(`no ${word}`);
      return ' ';
    });
    text = text.replace(/\b(more|extra|stronger|lots of|heavier|bigger)\s+(\w+)/g, (m, _v, word) => {
      const type = EFFECT_WORDS[word];
      if (!type) return m;
      if (fx.has(type) && STRENGTH[type]) {
        const p = fx.get(type), key = STRENGTH[type];
        p[key] = key === 'repeats' ? p[key] + 2 : Math.min(100, p[key] * 1.5 + 10);
        if (type === 'echo') p.feedback = Math.min(85, p.feedback + 15);
        if (type === 'reverb') p.size = Math.min(6, p.size * 1.4);
      } else {
        f.set(type, {});
      }
      descs.push(`more ${word}`);
      nameWords.push(word);
      return ' ';
    });

    // Base sound: keep the current one when changing it, otherwise pick from the words.
    let synth = null, recipe = null, category = null;
    const clone = (x) => JSON.parse(JSON.stringify(x));
    if (modify && sourceKind === 'recipe' && current.recipe) {
      recipe = Recipe.sanitize(clone(current.recipe));
    } else if (modify && sourceKind === 'synth' && current.synth) {
      synth = { ...current.synth };
    } else if (!modify) {
      let best = 0, word = null;
      for (const [cat, re] of CATEGORIES) {
        const hits = text.match(re) || [];
        if (hits.length > best) { best = hits.length; category = cat; word = hits[0]; }
      }
      if (word) nameWords.unshift(word);
      if (category?.startsWith('lib:')) {
        const ex = LIBRARY[category.slice(4)];
        recipe = Recipe.sanitize(clone(ex.recipe));
        for (const c of ex.chain) if (!fx.has(c.type)) fx.set(c.type, { ...Fx.defaults(c.type), ...c.params });
        category = category.slice(4);
      } else {
        synth = Synth.generate(category || 'Blip');
      }
    }

    for (const m of MODS) {
      const hit = text.match(m.re);
      if (!hit) continue;
      if (synth && m.synth) m.synth(synth);
      if (recipe && m.recipe) m.recipe(recipe);
      if (!synth && !recipe && m.rec) m.rec(f);
      if (m.fx) m.fx(f);
      descs.push(m.desc);
      if (nameWords.length < 3) nameWords.push(hit[0]);
    }
    if (category === 'Engine' && synth) {
      synth.wave = 'saw'; synth.freq = Math.min(synth.freq, 90);
      f.set('tremolo', { rate: 25, depth: 50, wave: 'sine' });
      if (!fx.has('loop')) f.set('loop', { crossfade: 300 });
    }

    const chain = [...fx.entries()]
      .sort((a, b) => ORDER.indexOf(a[0]) - ORDER.indexOf(b[0]))
      .map(([type, params]) => ({ type, params }));

    const recognised = category || descs.length;
    let explanation;
    if (!recognised) {
      explanation = 'No sound words recognised, so here is a random blip. Try words like laser, coin, explosion, cave, robot, metal, magic or far away.';
    } else {
      const base = modify ? 'Changed the current sound' : `${category || 'Blip'} sound`;
      explanation = `${base}${descs.length ? ': ' + [...new Set(descs)].join(', ') : ''}. Click Make it again for another take.`;
    }
    const name = [...new Set(nameWords.filter(Boolean))].slice(0, 3).join('_') || 'sound';
    return { name, explanation, synth, recipe, chain };
  }

  return { design };
})();
