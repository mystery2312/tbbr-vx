/* The Big Black Rig — catalogue des blocs, presets d'usine, IR de démo.
 * Scripts classiques (pas de modules) : nginx met les assets en cache,
 * index.php les versionne un par un. */
'use strict';

/* WebView Android ancienne : polyfills minimaux (l'app reste utilisable sans mise a jour du systeme). */
if (!Object.fromEntries) Object.fromEntries = function (it) { const o = {}; for (const e of it) o[e[0]] = e[1]; return o; };
if (!Object.entries) Object.entries = function (o) { const a = []; for (const k in o) if (Object.prototype.hasOwnProperty.call(o, k)) a.push([k, o[k]]); return a; };
if (!Array.prototype.flat) Array.prototype.flat = function (d) { const out = [], n = d === undefined ? 1 : d; const add = (a, k) => { for (const v of a) { if (k > 0 && Array.isArray(v)) add(v, k - 1); else out.push(v); } }; add(this, n); return out; };
if (!String.prototype.padStart) String.prototype.padStart = function (n, p) { let s = String(this); p = String(p === undefined ? ' ' : p); while (s.length < n) s = p.slice(0, n - s.length) + s; return s; };

const COLS = 8, LANE_LETTERS = 'AB', SCENES = 8, BANKS = 20, PER_BANK = 4, PRESETS = BANKS * PER_BANK, IR_SLOTS = 32, NAM_SLOTS = 16;
const SCENE_LETTERS = 'ABCDEFGH';
const SCENE_NAMES = ['Rhythm', 'Lead', 'Clean', 'Solo', 'Ambience', 'Scene F', 'Scene G', 'Scene H'];
const PRESET_COLORS = ['#ff4d4d', '#ff9f1a', '#f5d90a', '#3ddc84', '#2fd6c5', '#3aa0ff', '#b06cff', '#ff5fb0', '#9aa3ad'];
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const HARM_IV = ['+3rd', '+5th', '-3rd', '-6th', '+4th', '+6th', '+Oct', '-Oct'];   /* degrés de la gamme (vocal.c HM_STEPS) */

const CATS = {
  dyn:    { name: 'Dynamique',  short: 'DYN', color: '#3ddc84' },
  drive:  { name: 'Overdrive',  short: 'DRV', color: '#ff9f1a' },
  amp:    { name: 'Ampli',      short: 'AMP', color: '#ff4d4d' },
  cab:    { name: 'Cab / IR',   short: 'CAB', color: '#c98a55' },
  eq:     { name: 'Égaliseur',  short: 'EQ',  color: '#f5d90a' },
  mod:    { name: 'Modulation', short: 'MOD', color: '#b06cff' },
  pitch:  { name: 'Pitch',      short: 'PIT', color: '#ff5fb0' },
  delay:  { name: 'Delay',      short: 'DLY', color: '#3aa0ff' },
  reverb: { name: 'Reverb',     short: 'REV', color: '#2fd6c5' },
  util:   { name: 'Utilitaire', short: 'UTL', color: '#9aa3ad' },
};

/* Glyphes SVG par catégorie (viewBox 0 0 24 24, trait). */
/* Icônes (viewBox 0 0 24 24, trait) : une par type d'effet, pour reconnaître
 * un bloc sans texte. CAT_GLYPH sert de repli par catégorie. */
const MODEL_GLYPH = {
  gate:    '<path d="M3 12h3M18 12h3M6 5v14M18 5v14M6 9h12M6 15h12M10 9v6M14 9v6"/>',
  comp:    '<path d="M12 2v6M9 5l3 3 3-3M12 22v-6M9 19l3-3 3 3M3 12h18"/>',
  squash:  '<path d="M12 2v6M9 5l3 3 3-3M12 22v-6M9 19l3-3 3 3M3 12h18"/>',
  boost:   '<path d="M12 18V5M6 11l6-6 6 6M5 21h14"/>',
  green:   '<path d="M13 2L5 13h6l-1 9 8-12h-6z"/>',
  gold:    '<path d="M13 2L5 13h6l-1 9 8-12h-6z"/>',
  grit:    '<path d="M2 15V9h4v6h4V9h4v6h4V9h4v6"/>',
  metal:   '<path d="M2 15V9h4v6h4V9h4v6h4V9h4v6"/><path d="M2 19h20" opacity=".5"/>',
  fuzz:    '<path d="M2 13l3-7 2.5 12L10 6l2.5 12L15 6l2.5 12L20 6l2 7"/>',
  usclean: '<rect x="2.5" y="5" width="19" height="14" rx="2"/><path d="M2.5 10h19M5 13.5h14M5 16h14"/><circle cx="6" cy="7.5" r=".9"/><circle cx="9.5" cy="7.5" r=".9"/><circle cx="13" cy="7.5" r=".9"/>',
  nam:     '<circle cx="5" cy="7" r="2"/><circle cx="5" cy="17" r="2"/><circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/><circle cx="19" cy="12" r="2"/><path d="M7 7l3-1.5M7 8l3.4 3M7 16l3.4-3M7 17l3 1.5M14 6l3.6 4.8M14 12h3M14 18l3.6-4.8"/>',
  ir:      '<rect x="2.5" y="3" width="13" height="18" rx="2"/><circle cx="9" cy="13.5" r="3.5"/><circle cx="9" cy="6.5" r=".8"/><path d="M18.5 8v8M21.5 5v14"/>',
  cab412:  '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="3"/><circle cx="15.5" cy="8.5" r="3"/><circle cx="8.5" cy="15.5" r="3"/><circle cx="15.5" cy="15.5" r="3"/>',
  cab212:  '<rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="7.5" cy="12" r="3.5"/><circle cx="16.5" cy="12" r="3.5"/>',
  peq:     '<path d="M2 17h4c3 0 3.5-11 6-11s3 11 6 11h4"/><path d="M2 20h20" opacity=".4"/>',
  geq:     '<path d="M5 4v16M10 4v16M15 4v16M20 4v16"/><path d="M3.5 14h3M8.5 8h3M13.5 11h3M18.5 16h3"/>',
  chorus:  '<path d="M2 9c2.5-5 5-5 7.5 0s5 5 7.5 0 3.5-3 5-2"/><path d="M2 15c2.5-5 5-5 7.5 0s5 5 7.5 0 3.5-3 5-2" opacity=".55"/>',
  flanger: '<path d="M2 12c3-7 5 7 8 0s4 7 6 0 3 5 6 0"/><path d="M4 19h16M17 16l3 3-3 3" opacity=".6"/>',
  phaser:  '<circle cx="12" cy="12" r="9"/><path d="M6 12c1.5-3.5 3-3.5 4.5 0s3 3.5 4.5 0 1.5-2.5 3-1.5"/>',
  trem:    '<path d="M2 12c1-3 2-3 3 0s2 3 3 0M8 12c1-7 2-7 3 0s2 7 3 0M14 12c1-3 2-3 3 0s2 3 3 0"/>',
  vibe:    '<path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12z"/><path d="M8.5 12c1-2 2.5-2 3.5 0s2.5 2 3.5 0"/>',
  rotary:  '<path d="M20 12a8 8 0 0 1-14.3 4.9M4 12a8 8 0 0 1 14.3-4.9"/><path d="M18.6 3v4.2h-4.2M5.4 21v-4.2h4.2"/>',
  octave:  '<path d="M10 17V5l6-1.5"/><circle cx="7.8" cy="17" r="2.2"/><path d="M19 10v9M16.5 16.5L19 19l2.5-2.5"/>',
  shift:   '<path d="M8 17V5l6-1.5"/><circle cx="5.8" cy="17" r="2.2"/><path d="M18.5 3v7M16 5.5L18.5 3 21 5.5M18.5 14v7M16 18.5l2.5 2.5 2.5-2.5"/>',
  harm:    '<path d="M8 18V6l11-2.5v12"/><circle cx="5.8" cy="18" r="2.2"/><circle cx="16.8" cy="15.5" r="2.2"/><path d="M8 9.5l11-2.5"/>',
  ddl:     '<path d="M4 5v14M9 7.5v9M14 9.5v5M19 11v2"/>',
  analog:  '<circle cx="5" cy="12" r="3"/><circle cx="12" cy="12" r="2.2" opacity=".7"/><circle cx="18" cy="12" r="1.5" opacity=".45"/>',
  tape:    '<rect x="2" y="5" width="20" height="14" rx="2"/><circle cx="8" cy="11" r="2.5"/><circle cx="16" cy="11" r="2.5"/><path d="M6 19l2-3h8l2 3"/>',
  pingpong:'<path d="M2 18c2-11 5-11 7 0 2-7 4-7 6 0 1.5-4 3-4 4.5 0"/><circle cx="21" cy="17" r="1.3"/>',
  reverse: '<path d="M5 11v2M10 9.5v5M15 7.5v9M20 5v14"/><path d="M8 3H3M5 1l-2 2 2 2" opacity=".7"/>',
  room:    '<path d="M3 20V8l9-5 9 5v12z"/><path d="M8 15a4 4 0 0 1 8 0M10.3 15a1.7 1.7 0 0 1 3.4 0"/>',
  hall:    '<path d="M2 21V10l10-7 10 7v11"/><path d="M8 21v-6a4 4 0 0 1 8 0v6M2 21h20"/>',
  plate:   '<rect x="3" y="8" width="18" height="9" rx="1"/><path d="M6 8V3M18 8V3M6.5 12.5h11"/>',
  spring:  '<path d="M2 12h1.5M20.5 12H22"/><path d="M3.5 12a2.2 3.5 0 1 1 4.3 0a2.2 3.5 0 1 1 4.3 0a2.2 3.5 0 1 1 4.3 0a2.2 3.5 0 1 1 4.1 0"/>',
  shimmer: '<path d="M12 2l2 7 7 2-7 2-2 9-2-9-7-2 7-2z"/><path d="M19 3v3M17.5 4.5h3" opacity=".7"/>',
  vol:     '<path d="M3 9h4l5-4v14l-5-4H3z"/><path d="M15.5 9a4 4 0 0 1 0 6M18.5 6a8 8 0 0 1 0 12"/>',
  fxl:     '<path d="M3 8h14l-3-3M21 16H7l3 3"/>',
};
['chime', 'brit', 'plexi', 'rect', 'lead51', 'bassamp'].forEach(id => { MODEL_GLYPH[id] = MODEL_GLYPH.usclean; });
const CAT_GLYPH = {
  dyn: MODEL_GLYPH.comp, drive: MODEL_GLYPH.green, amp: MODEL_GLYPH.usclean, cab: MODEL_GLYPH.cab412, eq: MODEL_GLYPH.geq,
  mod: MODEL_GLYPH.chorus, pitch: MODEL_GLYPH.shift, delay: MODEL_GLYPH.ddl, reverb: MODEL_GLYPH.hall, util: MODEL_GLYPH.vol,
};

/* ---- Définitions de paramètres ---- */
const k   = (id, name, def = 5, min = 0, max = 10, step = 0.1, unit = '') => ({ id, name, def, min, max, step, unit });
const db  = (id, name, def = 0, min = -12, max = 12) => k(id, name, def, min, max, 0.1, 'dB');
const pct = (id, name, def = 50) => k(id, name, def, 0, 100, 1, '%');
const ms  = (id, name, def, min, max) => k(id, name, def, min, max, 1, 'ms');
const hz  = (id, name, def, min, max, step = 1) => k(id, name, def, min, max, step, 'Hz');
const sel = (id, name, options, def = 0) => ({ id, name, type: 'select', options, def });
const tog = (id, name, def = false) => ({ id, name, type: 'bool', def });

const AMP = (extra = []) => [k('gain', 'Gain', 5), k('bass', 'Bass', 5), k('mid', 'Mid', 5), k('treb', 'Treble', 5), k('pres', 'Presence', 5), k('mast', 'Master', 5), ...extra];
const SYNC = ['Off', '1/4', '1/8.', '1/8', '1/8T', '1/16'];
const REV = (decay, extra = []) => [k('decay', 'Decay', decay, 0.1, 20, 0.1, 's'), ms('pre', 'Pre-delay', 20, 0, 250), pct('mix', 'Mix', 30), k('tone', 'Tone', 5), hz('lc', 'Low Cut', 100, 20, 800), ...extra];

const MODELS = [
  { id: 'gate',  cat: 'dyn', name: 'Noise Gate',  dsp: 4, params: [k('thr', 'Seuil', -60, -96, 0, 1, 'dB'), ms('rel', 'Release', 80, 5, 500), k('depth', 'Profondeur', -80, -96, 0, 1, 'dB')] },
  { id: 'comp',  cat: 'dyn', name: 'Studio Comp', dsp: 4, params: [k('thr', 'Seuil', -20, -60, 0, 1, 'dB'), k('ratio', 'Ratio', 4, 1, 20, 0.1, ':1'), k('att', 'Attaque', 10, 0.1, 100, 0.1, 'ms'), ms('rel', 'Release', 120, 10, 1000), pct('mix', 'Mix', 100), db('lvl', 'Niveau')] },
  { id: 'squash',cat: 'dyn', name: 'Squash Comp', dsp: 4, params: [k('sus', 'Sustain', 6), k('att', 'Attack', 4), pct('mix', 'Blend', 70), k('lvl', 'Level', 5)] },
  { id: 'deess', cat: 'dyn', name: 'De-Esser',    dsp: 2, params: [hz('freq', 'Fréquence', 6500, 2000, 12000, 100), k('thr', 'Seuil', -30, -60, 0, 1, 'dB'), k('range', 'Réduction', 8, 0, 24, 1, 'dB')] },




  { id: 'peq', cat: 'eq', name: 'Parametric EQ', dsp: 6, params: [db('lf', 'Low'), db('lmf', 'Lo-Mid'), hz('lmq', 'Lo-Mid Hz', 400, 100, 2000, 10), db('hmf', 'Hi-Mid'), hz('hmq', 'Hi-Mid Hz', 2500, 1000, 8000, 10), db('hf', 'High'), db('lvl', 'Niveau')] },
  { id: 'geq', cat: 'eq', name: 'Graphic EQ 7',  dsp: 9, params: [db('b1', '100'), db('b2', '200'), db('b3', '400'), db('b4', '800'), db('b5', '1.6k'), db('b6', '3.2k'), db('b7', '6.4k'), db('lvl', 'Niveau')] },
  { id: 'lowcut', cat: 'eq', name: 'Low Cut', dsp: 2, params: [hz('freq', 'Fréquence', 100, 20, 500, 1), sel('slope', 'Pente', ['12 dB', '24 dB'])] },

  { id: 'chorus',  cat: 'mod', name: 'Chorus',   dsp: 6, params: [hz('rate', 'Rate', 0.8, 0.05, 10, 0.05), pct('depth', 'Depth', 50), pct('mix', 'Mix', 50), k('tone', 'Tone', 5)] },
  { id: 'flanger', cat: 'mod', name: 'Flanger',  dsp: 6, params: [hz('rate', 'Rate', 0.3, 0.05, 10, 0.05), pct('depth', 'Depth', 60), k('fb', 'Feedback', 50, -100, 100, 1, '%'), pct('mix', 'Mix', 50)] },
  { id: 'phaser',  cat: 'mod', name: 'Phaser',   dsp: 7, params: [hz('rate', 'Rate', 0.5, 0.05, 10, 0.05), pct('depth', 'Depth', 70), pct('fb', 'Feedback', 30), sel('st', 'Étages', ['4', '8', '12'])] },
  { id: 'trem',    cat: 'mod', name: 'Tremolo',  dsp: 4, params: [hz('rate', 'Rate', 4, 0.1, 15, 0.1), pct('depth', 'Depth', 60), sel('shape', 'Forme', ['Sine', 'Tri', 'Square']), sel('sync', 'Sync', SYNC)] },
  { id: 'rotary',  cat: 'mod', name: 'Rotary',   dsp: 6, params: [sel('speed', 'Vitesse', ['Slow', 'Fast']), k('drive', 'Drive', 3), pct('mix', 'Mix', 100), k('horn', 'Horn/Drum', 5)] },
  { id: 'doubler', cat: 'mod', name: 'Doubler',  dsp: 4, params: [k('detune', 'Détune', 10, 0, 30, 1, 'ct'), ms('time', 'Time', 18, 8, 40), pct('mix', 'Mix', 50)] },

  { id: 'shift',  cat: 'pitch', name: 'Pitch Shift', dsp: 5, params: [k('semi', 'Demi-tons', 12, -24, 24, 1, 'st'), k('cent', 'Détune', 0, -50, 50, 1, 'ct'), pct('mix', 'Mix', 50)] },
  /* TBBR VX : harmoniseur vocal (suit la note chantée, intervalles dans la gamme) et autotune (vocal.c) */
  { id: 'harm',   cat: 'pitch', name: 'Harmonizer',  dsp: 28, params: [sel('key', 'Tonalité', NOTE_NAMES), sel('scale', 'Gamme', ['Majeure', 'Mineure', 'Dorien', 'Mixo']), sel('iv', 'Voix 1', HARM_IV), sel('iv2', 'Voix 2', ['Off', ...HARM_IV]), pct('mix', 'Mix', 50), pct('human', 'Humain', 40)] },   /* Humain : désaccord, retard et niveau qui varient (vocal.c) */
  { id: 'autotune', cat: 'pitch', name: 'Autotune', dsp: 24, params: [sel('key', 'Tonalité', NOTE_NAMES), sel('scale', 'Gamme', ['Chromatique', 'Majeure', 'Mineure', 'Penta maj', 'Penta min', 'Blues']), ms('speed', 'Vitesse', 20, 0, 400), pct('mix', 'Mix', 100)] },

  { id: 'ddl',     cat: 'delay', name: 'Digital Delay', dsp: 5, params: [ms('time', 'Time', 380, 1, 2000), pct('fb', 'Feedback', 30), pct('mix', 'Mix', 25), hz('hc', 'High Cut', 8000, 1000, 20000, 10), sel('sync', 'Sync', SYNC)] },
  { id: 'analog',  cat: 'delay', name: 'Analog Delay',  dsp: 6, params: [ms('time', 'Time', 320, 20, 600), pct('fb', 'Feedback', 35), pct('mix', 'Mix', 25), pct('mod', 'Mod', 20), sel('sync', 'Sync', SYNC)] },
  { id: 'tape',    cat: 'delay', name: 'Tape Echo',     dsp: 6, params: [ms('time', 'Time', 420, 50, 1200), pct('fb', 'Feedback', 40), pct('mix', 'Mix', 30), pct('wow', 'Wow', 25), k('age', 'Usure', 4)] },
  { id: 'pingpong',cat: 'delay', name: 'Ping Pong',     dsp: 5, params: [ms('time', 'Time', 450, 1, 2000), pct('fb', 'Feedback', 35), pct('mix', 'Mix', 30), pct('width', 'Largeur', 100), sel('sync', 'Sync', SYNC)] },
  { id: 'reverse', cat: 'delay', name: 'Reverse',       dsp: 5, params: [ms('time', 'Time', 600, 100, 2000), pct('fb', 'Feedback', 20), pct('mix', 'Mix', 40)] },

  { id: 'room',    cat: 'reverb', name: 'Room',    dsp: 13,  params: REV(0.8) },
  { id: 'hall',    cat: 'reverb', name: 'Hall',    dsp: 13, params: REV(2.8) },
  { id: 'plate',   cat: 'reverb', name: 'Plate',   dsp: 13,  params: REV(1.9) },
  { id: 'spring',  cat: 'reverb', name: 'Spring',  dsp: 13,  params: [k('dwell', 'Dwell', 5), k('tone', 'Tone', 5), pct('mix', 'Mix', 30), sel('springs', 'Ressorts', ['2', '3', '4'], 1)] },
  { id: 'shimmer', cat: 'reverb', name: 'Shimmer', dsp: 13, params: REV(6, [sel('int', 'Pitch', ['+12', '+7', '+12/+7']), pct('shim', 'Shimmer', 50)]) },

  { id: 'vol',  cat: 'util', name: 'Volume', dsp: 3, params: [db('lvl', 'Niveau', 0, -40, 12), k('pan', 'Pan', 0, -100, 100, 1, '')] },
  { id: 'fxl',  cat: 'util', name: 'Send / Return', dsp: 3, params: [db('send', 'Send'), db('ret', 'Return'), pct('mix', 'Mix', 100)] },
];
/* TBBR VX : effets pour la voix uniquement. Drives, amplis, NAM, baffles / IR, boost, octaver et uni-vibe de TBBR sont
 * supprimés du catalogue (app, pédale, presets) ; le firmware garde leurs constantes inactives (gen_catalog.js). */
/* touches de la pédale (VX) : AMP -> VOX (autotune, harmoniseur, pitch), CAB -> EQ */
const VX_KEY_LABELS = { FX: 'FX', AMP: 'VOX', MOD: 'MOD', DLY: 'DLY', REV: 'REV', CAB: 'EQ' };

const MODEL = Object.fromEntries(MODELS.map(m => [m.id, m]));
const defaultParams = mid => Object.fromEntries(MODEL[mid].params.map(p => [p.id, p.def]));
let _uidN = 0;
const uid = () => 'b' + Date.now().toString(36).slice(-5) + (_uidN++).toString(36) + Math.random().toString(36).slice(2, 5);
const presetLabel = i => String(i + 1).padStart(2, '0');                 /* 01 … 80, sans banques */

function defaultFs(p) {
  const firstOf = cat => p.lanes.flat().find(b => b && MODEL[b.model].cat === cat);
  const drv = firstOf('pitch') || firstOf('dyn'), mod = firstOf('mod') || firstOf('delay'), rev = firstOf('reverb');   /* VX : FS1 = harmonie / autotune */
  return [
    { press: drv ? 'block:' + drv.uid : 'presetDown', hold: 'presetDown', color: '#ff9f1a' },
    { press: mod ? 'block:' + mod.uid : 'tap', hold: 'tuner', color: '#3aa0ff' },
    { press: rev ? 'block:' + rev.uid : 'presetUp', hold: 'presetUp', color: '#2fd6c5' },
    { press: 'tap', hold: 'none', color: '#ff4d4d' },
  ];
}

/* laneA / laneB : listes de [modelId, overrides?, on?] alignées sur les colonnes.
 * Chaque groupe de blocs contigus sur B forme une section parallèle :
 * split juste avant sa première colonne, merge juste après la dernière.
 * p.par[colonneDeDébut] = balance A/B de la section (0 = tout A, 100 = tout B). */
function makePreset(name, color, laneA, opt = {}) {
  const p = {
    name, color, tempo: opt.tempo || 120, level: 0,
    lanes: [Array(COLS).fill(null), Array(COLS).fill(null)], par: {},
    scenes: [], scene: 0, fs: [], exp: { target: '', min: 0, max: 100, curve: 0 },
  };
  const base = {};
  const place = (spec, lane, off) => spec.forEach((s, i) => {
    if (!s) return;
    const [mid, ov = {}, on = true] = s;
    const b = { uid: uid(), model: mid };
    p.lanes[lane][off + i] = b;
    base[b.uid] = { on, p: { ...defaultParams(mid), ...ov } };
  });
  place(laneA, 0, 0);
  if (opt.laneB) place(opt.laneB, 1, 0);
  for (let i = 0; i < SCENES; i++) p.scenes.push({ name: SCENE_NAMES[i], state: JSON.parse(JSON.stringify(base)) });
  /* Variantes (scènes 1 et 3) : délais actifs, plus d'écho et de réverbe en scène 3 */
  for (const b of p.lanes.flat()) {
    if (!b) continue;
    const cat = MODEL[b.model].cat;
    const L = p.scenes[1].state[b.uid], S = p.scenes[3].state[b.uid];
    if (cat === 'delay') { L.on = true; S.on = true; S.p.mix = Math.min(100, (S.p.mix || 25) + 10); }
    if (cat === 'reverb' && 'mix' in S.p) S.p.mix = Math.min(100, S.p.mix + 15);
  }
  p.fs = defaultFs(p);
  return p;
}

function initPreset() { return makePreset('Init', '#9aa3ad', [['lowcut'], ['comp'], ['plate']]); }   /* TBBR VX : chaîne vocale de base */

function setScene(p, i, uid, on, over) {
  const st = p.scenes[i].state[uid];
  if (!st) return;
  st.on = !!on;
  if (over) Object.assign(st.p, over);
}
function renameScenes(p, names) { names.forEach((n, i) => { if (p.scenes[i]) p.scenes[i].name = n; }); }

/* bloc (le premier de ce modèle) actif seulement dans les scènes listées, avec réglages propres à ces scènes */
function onlyIn(p, mid, scenes, over) {
  const b = p.lanes.flat().find(x => x && x.model === mid);
  if (!b) return p;
  for (let i = 0; i < SCENES; i++) setScene(p, i, b.uid, scenes.includes(i), scenes.includes(i) ? over : null);
  return p;
}
/* TBBR VX : banque vocale d'usine (FACTORY_BANK 5). Scènes : 0 Verse (couplet), 1 Chorus (refrain : doubleur / harmonies
 * en plus), 2 Dry (voix seule : dynamique et EQ, plus l'effet qui fait le son pour autotune / pitch), 3 Lead (plus d'écho et
 * de réverbe), 4 Ambience (réverbe et délai très présents). Harmonies et autotune en Do majeur : changer la tonalité dans le bloc.
 * Budget DSP de chacun <= 100 %. */
const VOX_SCENES = ['Verse', 'Chorus', 'Dry', 'Lead', 'Ambience', 'Scene F', 'Scene G', 'Scene H'];
function vox(name, color, chain, opt = {}) {
  const p = makePreset(name, color, chain, opt);
  renameScenes(p, VOX_SCENES);
  (opt.chorus || []).forEach(m => onlyIn(p, m, [1, 3]));             /* refrain et lead seulement */
  for (const b of p.lanes.flat()) {
    if (!b) continue;
    const cat = MODEL[b.model].cat, amb = p.scenes[4].state[b.uid];
    if (cat !== 'dyn' && cat !== 'eq' && !(opt.dry || []).includes(b.model)) setScene(p, 2, b.uid, false);
    if ((cat === 'reverb' || cat === 'delay') && 'mix' in amb.p) { amb.on = true; amb.p.mix = Math.min(100, amb.p.mix + 20); }
  }
  return p;
}
const VOX_BASE = () => [['lowcut', { freq: 100, slope: 0 }], ['comp', { thr: -24, ratio: 3, att: 8, rel: 150, mix: 100, lvl: 3 }], ['deess', { freq: 6500, thr: -30, range: 8 }]];
const TUNE_PRE = (speed, scale = 1) => [['lowcut', { freq: 110, slope: 0 }], ['autotune', { key: 0, scale, speed, mix: 100 }],
  ['comp', { thr: -22, ratio: 4, att: 5, rel: 120, mix: 100, lvl: 3 }], ['deess', { freq: 6500, thr: -30, range: 8 }]];
function factoryPresets() {
  const list = [
    /* --- voix naturelles --- */
    vox('Studio Vocal', '#3aa0ff', [...VOX_BASE(), ['plate', { decay: 1.6, pre: 20, mix: 16, tone: 5.5, lc: 200 }]]),
    vox('Warm Ballad', '#b06cff', [...VOX_BASE(), ['ddl', { time: 380, fb: 22, mix: 14, hc: 6000 }], ['hall', { decay: 3.2, pre: 35, mix: 24, tone: 5, lc: 200 }]], { tempo: 72 }),
    vox('Pop Lead', '#ff5fb0', [...TUNE_PRE(60), ['doubler', { detune: 8, time: 16, mix: 40 }], ['ddl', { time: 250, fb: 18, mix: 12, hc: 7000, sync: 3 }], ['plate', { decay: 1.8, pre: 20, mix: 18, tone: 5, lc: 200 }]], { tempo: 110, chorus: ['doubler'], dry: ['autotune'] }),
    vox('Rock Lead', '#ff4d4d', [['lowcut', { freq: 120, slope: 0 }], ['squash', { sus: 7, att: 4, mix: 60, lvl: 6 }], ['deess', { freq: 6000, thr: -28, range: 8 }], ['doubler', { detune: 12, time: 20, mix: 50 }], ['tape', { time: 110, fb: 6, mix: 18, wow: 15, age: 3 }], ['room', { decay: 0.9, pre: 10, mix: 14, tone: 5, lc: 150 }]], { tempo: 130, chorus: ['doubler'] }),
    vox('Doubled Chorus', '#ff7a45', [...VOX_BASE(), ['doubler', { detune: 12, time: 20, mix: 55 }], ['chorus', { rate: 0.6, depth: 25, mix: 20, tone: 6 }], ['room', { decay: 0.8, pre: 10, mix: 12, tone: 5, lc: 150 }]], { chorus: ['doubler'] }),
    /* --- harmonies --- */
    vox('Harmony 3rd', '#3ddc84', [...VOX_BASE(), ['harm', { key: 0, scale: 0, iv: 0, iv2: 0, mix: 40 }], ['ddl', { time: 350, fb: 18, mix: 10, hc: 6000 }], ['plate', { decay: 2, pre: 20, mix: 20, tone: 5, lc: 200 }]], { chorus: ['harm'] }),
    vox('Harmony 3rd Below', '#e8c547', [...VOX_BASE(), ['harm', { key: 0, scale: 0, iv: 2, iv2: 0, mix: 45 }], ['plate', { decay: 2.4, pre: 25, mix: 22, tone: 5, lc: 200 }]], { chorus: ['harm'] }),
    vox('Choir 3rd + 5th', '#2fd6c5', [...VOX_BASE(), ['harm', { key: 0, scale: 0, iv: 0, iv2: 2, mix: 45 }], ['hall', { decay: 2.8, pre: 30, mix: 24, tone: 5, lc: 200 }]]),
    vox('Octave Choir', '#6b7cff', [...VOX_BASE(), ['harm', { key: 0, scale: 0, iv: 6, iv2: 8, mix: 40 }], ['hall', { decay: 3, pre: 30, mix: 22, tone: 5, lc: 200 }]]),
    /* --- autotune --- */
    vox('Soft Tune', '#ff8fc8', [...TUNE_PRE(80), ['plate', { decay: 1.6, pre: 20, mix: 14, tone: 5, lc: 200 }]], { dry: ['autotune'] }),
    vox('Hard Tune', '#e91e63', [...TUNE_PRE(5), ['ddl', { time: 300, fb: 15, mix: 12, hc: 7000, sync: 3 }], ['plate', { decay: 1.8, pre: 20, mix: 18, tone: 5, lc: 200 }]], { tempo: 100, dry: ['autotune'] }),
    vox('Robot Voice', '#9aa3ad', [['lowcut', { freq: 120, slope: 0 }], ['autotune', { key: 0, scale: 0, speed: 0, mix: 100 }], ['comp', { thr: -24, ratio: 4, att: 5, rel: 100, mix: 100, lvl: 3 }], ['chorus', { rate: 0.4, depth: 30, mix: 25, tone: 6 }], ['room', { decay: 0.9, pre: 10, mix: 14, tone: 5, lc: 150 }]], { dry: ['autotune'] }),
    vox('Tune + Harmony', '#c45bff', [...TUNE_PRE(40), ['harm', { key: 0, scale: 0, iv: 0, iv2: 0, mix: 35 }], ['plate', { decay: 1.8, pre: 20, mix: 18, tone: 5, lc: 200 }]], { chorus: ['harm'], dry: ['autotune'] }),
    /* --- échos et espaces --- */
    vox('Slapback 50s', '#f5d90a', [...VOX_BASE(), ['tape', { time: 120, fb: 8, mix: 28, wow: 20, age: 4 }], ['spring', { dwell: 4, tone: 5, mix: 18, springs: 1 }]], { tempo: 160 }),
    vox('Dub Echo', '#26a69a', [...VOX_BASE(), ['tape', { time: 375, fb: 55, mix: 30, wow: 30, age: 6 }], ['spring', { dwell: 6, tone: 5, mix: 20, springs: 1 }]], { tempo: 80 }),
    vox('Ambient Shimmer', '#ff9f1a', [...VOX_BASE(), ['analog', { time: 520, fb: 45, mix: 26, mod: 30 }], ['shimmer', { decay: 4.5, pre: 40, mix: 28, tone: 5, lc: 250, int: 0, shim: 50 }]]),
    vox('Cathedral', '#7e57c2', [...VOX_BASE(), ['ddl', { time: 450, fb: 20, mix: 10, hc: 5000 }], ['hall', { decay: 7, pre: 60, mix: 32, tone: 4, lc: 250 }]], { tempo: 66 }),
    /* --- couleurs --- */
    vox('Telephone', '#c98a55', [['lowcut', { freq: 450, slope: 1 }], ['comp', { thr: -26, ratio: 5, att: 3, rel: 80, mix: 100, lvl: 4 }], ['geq', { b1: -12, b2: -6, b3: 2, b4: 6, b5: 4, b6: -10, b7: -12, lvl: 2 }], ['room', { decay: 0.5, pre: 5, mix: 8, tone: 4, lc: 300 }]]),
    vox('Octave Down', '#3f51b5', [...VOX_BASE(), ['shift', { semi: -12, cent: 0, mix: 35 }], ['hall', { decay: 2.2, pre: 25, mix: 18, tone: 5, lc: 200 }]], { chorus: ['shift'] }),
    /* --- parole --- */
    vox('Podcast Voice', '#a1887f', [['gate', { thr: -58, rel: 80, depth: -80 }], ['lowcut', { freq: 80, slope: 0 }], ['comp', { thr: -24, ratio: 4, att: 5, rel: 120, mix: 100, lvl: 4 }], ['deess', { freq: 6500, thr: -32, range: 10 }], ['peq', { lf: -2, lmf: -2, lmq: 300, hmf: 2, hmq: 4000, hf: 1, lvl: 0 }]]),
  ];
  const out = [];
  for (let i = 0; i < PRESETS; i++) out.push(list[i] || initPreset());
  return out;
}

/* ---- IR de démo (synthétiques, déterministes) ---- */
const IR_FACTORY = ['4x12 V30 · SM57', '4x12 Greenback · R121', '2x12 Blue · 57+121', '1x12 Jensen · Cond', '4x10 Bass · D112', 'Acoustic Body · Dread', '2x12 Silver · Fat', '4x12 Modern · Mix'];

function mulberry32(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

function synthIR(seed, len = 2048, rate = 48000) {
  const r = mulberry32(seed * 7919 + 13), x = new Float32Array(len);
  const tau = 70 + (seed % 5) * 30, a = 0.18 + (seed % 7) * 0.07;
  const peaks = [1800 + (seed % 4) * 600, 3200 + (seed % 3) * 900];
  let lp = 0, slow = 0, max = 0;
  for (let n = 0; n < len; n++) {
    const env = Math.exp(-n / tau);
    let s = (r() * 2 - 1) * env + (n === 2 ? 1.4 : 0);
    lp += a * (s - lp);
    slow += 0.012 * (lp - slow);
    let y = lp - slow * 0.9;
    for (let j = 0; j < peaks.length; j++) y += 0.25 * Math.exp(-n / 26) * Math.sin(2 * Math.PI * peaks[j] * n / rate);
    x[n] = y;
    max = Math.max(max, Math.abs(y));
  }
  for (let n = 0; n < len; n++) x[n] /= max || 1;
  return x;
}

function factoryIRs() {
  const out = Array(IR_SLOTS).fill(null);
  IR_FACTORY.forEach((name, i) => { out[i] = { name, synth: i + 1, rate: 48000, len: 2048 }; });
  return out;
}
