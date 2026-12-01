// gen_catalog.js : génère catalog.h (firmware) à partir de interface/app/js/data.js (catalogue de l'app).
// Un seul catalogue : l'ordre des paramètres envoyé par l'app (PRESET_SET, PARAM) = l'ordre de MODELS[i].params.
// Usage : node gen_catalog.js
const fs = require('fs'), path = require('path'), vm = require('vm');
const dataPath = path.join(__dirname, '..', '..', 'interface', 'app', 'js', 'data.js');
const ctx = {}; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(dataPath, 'utf8') + '\n;this.__out = { MODELS, CATS, COLS, SCENES, PRESETS, IR_SLOTS, NAM_SLOTS };', ctx);
const { MODELS, CATS, COLS, SCENES, PRESETS, IR_SLOTS, NAM_SLOTS } = ctx.__out;
const cid = s => s.replace(/[^A-Za-z0-9]/g, '_').toUpperCase();
const catIds = Object.keys(CATS);
let maxP = 0;
const L = [];
L.push('/* généré par gen_catalog.js depuis interface/app/js/data.js : NE PAS MODIFIER À LA MAIN */');
L.push('#pragma once');
L.push(`#define CAT_COLS ${COLS}`, `#define CAT_SCENES ${SCENES}`, `#define CAT_PRESETS ${PRESETS}`, `#define CAT_IR_SLOTS ${IR_SLOTS}`, `#define CAT_NAM_SLOTS ${NAM_SLOTS}`);
catIds.forEach((c, i) => L.push(`#define CAT_${cid(c)} ${i}`));
MODELS.forEach((m, i) => { L.push(`#define M_${cid(m.id)} ${i}`); maxP = Math.max(maxP, m.params.length); });
L.push(`#define M_COUNT ${MODELS.length}`, `#define MAX_PARAMS ${maxP}`);
MODELS.forEach(m => m.params.forEach((p, j) => L.push(`#define P_${cid(m.id)}_${cid(p.id)} ${j}`)));
/* TBBR VX : modèles guitare supprimés du catalogue. Le moteur (commun à TBBR) les cite encore : numéros négatifs, jamais
   atteints (aucun preset ni aucune commande ne peut les choisir), et leurs index de paramètres. */
const VX_LEGACY = {"boost":["gain","tone"],"green":["drv","tone","lvl"],"od1":["drv","lvl"],"sd1":["drv","tone","lvl"],"bd2":["gain","tone","lvl"],"gold":["gain","treb","out"],"grit":["dist","filt","vol"],"muff":["sus","tone","vol"],"fuzz":["fuzz","vol","germ"],"metal":["dist","low","mid","mfq","high","lvl"],"usclean":["gain","bass","mid","treb","pres","mast","bright"],"chime":["gain","bass","mid","treb","pres","mast","ch"],"brit":["gain","bass","mid","treb","pres","mast"],"plexi":["gain","bass","mid","treb","pres","mast","jump"],"rect":["gain","bass","mid","treb","pres","mast","mode","rect"],"lead51":["gain","bass","mid","treb","pres","mast","res"],"nam":["slot","in","out","bass","mid","treb","norm"],"bassamp":["gain","bass","lmid","hmid","treb","mast","ultra"],"ir":["slot","lc","hc","mix","lvl"],"cab412":["mic","pos","dist","lc","hc"],"cab212":["mic","pos","dist","lc","hc"],"vibe":["speed","int","mode"],"octave":["o1","o2","up","dry"]};
Object.keys(VX_LEGACY).forEach((id, i) => {
  if (MODELS.some(m => m.id === id)) throw new Error('modèle encore au catalogue : ' + id);
  L.push(`#define M_${cid(id)} (-${i + 2})`);
  VX_LEGACY[id].forEach((p, j) => L.push(`#define P_${cid(id)}_${cid(p)} ${j}`));
});
L.push('struct model_def { const char *id; unsigned char cat; unsigned char nparams; unsigned char dsp; float def[MAX_PARAMS]; };');
L.push('static const struct model_def MODEL_DEFS[M_COUNT] = {');
MODELS.forEach(m => {
  const defs = m.params.map(p => p.type === 'bool' ? (p.def ? 1 : 0) : (typeof p.def === 'number' ? p.def : 0));
  while (defs.length < maxP) defs.push(0);
  L.push(`  { "${m.id}", CAT_${cid(m.cat)}, ${m.params.length}, ${m.dsp}, { ${defs.map(v => (Number.isInteger(v) ? v + '.0f' : v + 'f')).join(', ')} } },`);
});
L.push('};');
/* TBBR VX : blocs masqués (data.js VX_HIDDEN) : jamais proposés à l'ajout sur la pédale */
L.push(`static const unsigned char MODEL_HIDDEN[M_COUNT] = { ${MODELS.map(m => (m.hidden ? 1 : 0)).join(', ')} };`);
/* métadonnées pour l'écran (page de bloc, ecran.js) : noms, unités, bornes, pas, type, options */
const cstr = s => '"' + String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
const ptype = p => p.type === 'select' ? 1 : p.type === 'bool' ? 2 : p.type === 'ir' ? 3 : p.type === 'nam' ? 4 : 0;
/* Le catalogue de l'app reste bilingue via i18n ; le firmware, lui, est 100 % anglais. */
const PARAM_EN = {
  'Attaque': 'Attack', 'Baffle': 'Mic', 'Canal': 'Channel', 'Canaux': 'Channels',
  'Demi-tons': 'Semitones', 'Détune': 'Detune', 'Entrée': 'Input', 'Étages': 'Stages',
  'Forme': 'Shape', 'Gamme': 'Scale', 'Intervalle': 'Interval', 'Largeur': 'Width',
  'Niveau': 'Level', 'Normaliser': 'Normalize', 'Over Drive': 'Overdrive',
  'Profondeur': 'Depth', 'Redresseur': 'Rectifier', 'Ressorts': 'Springs',
  'Seuil': 'Threshold', 'Sortie': 'Output', 'Tonalité': 'Key', 'Usure': 'Wear',
  'Vitesse': 'Speed', 'Voix 1': 'Voice 1', 'Voix 2': 'Voice 2', 'Humain': 'Humanize', 'Fréquence': 'Freq', 'Réduction': 'Range',
  'Pente': 'Slope'
};
const OPT_EN = {
  '1x12 fermé': '1x12 closed', '1x12 ouvert': '1x12 open',
  '2x12 fermé': '2x12 closed', '2x12 mi-ouvert': '2x12 half-open', '2x12 ouvert': '2x12 open',
  '4x10 ouvert': '4x10 open', '4x12 fermé': '4x12 closed',
  'Dorien': 'Dorian', 'Majeure': 'Major', 'Mineure': 'Minor', 'Mixo': 'Mixolydian',
  'Chromatique': 'Chromatic', 'Penta maj': 'Penta Maj', 'Penta min': 'Penta Min'
};
const enName = s => PARAM_EN[s] || s;
const enOpt = s => OPT_EN[s] || s;
L.push('struct param_def { const char *name, *unit; float min, max, step; unsigned char type, nopt; const char *const *opt; };');
const optArrays = [];
MODELS.forEach(m => m.params.forEach(p => { if (p.type === 'select') optArrays.push(`static const char *const OPT_${cid(m.id)}_${cid(p.id)}[] = { ${p.options.map(o => cstr(enOpt(o))).join(', ')} };`); }));
L.push(...optArrays);
L.push('static const struct param_def PARAM_DEFS[M_COUNT][MAX_PARAMS] = {');
MODELS.forEach(m => {
  const fl = v => (Number.isInteger(v) ? v + '.0' : String(v)) + 'f';
  const row = m.params.map(p => `{ ${cstr(enName(p.name))}, ${cstr(p.unit || '')}, ${fl(p.min ?? 0)}, ${fl(p.max ?? (p.type === 'select' ? p.options.length - 1 : 1))}, ${fl(p.step ?? 1)}, ${ptype(p)}, ${p.type === 'select' ? p.options.length : 0}, ${p.type === 'select' ? `OPT_${cid(m.id)}_${cid(p.id)}` : '0'} }`);
  L.push(`  { ${row.join(', ') || '{0}'} },`);
});
L.push('};');
L.push('static const char *const MODEL_NAMES[M_COUNT] = { ' + MODELS.map(m => cstr(m.name)).join(', ') + ' };');
const hex565 = h => { const v = parseInt(h.slice(1), 16), r = v >> 16, g = (v >> 8) & 255, b = v & 255; return '0x' + (((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3)).toString(16); };
const hex888 = h => '0x' + h.slice(1);
L.push('static const unsigned int CAT_RGB[' + catIds.length + '] = { ' + catIds.map(c => hex888(CATS[c].color)).join(', ') + ' };');
L.push('static const char *const CAT_SHORT[' + catIds.length + '] = { ' + catIds.map(c => cstr(CATS[c].short)).join(', ') + ' };');
fs.writeFileSync(path.join(__dirname, 'catalog.h'), L.join('\n') + '\n');
console.log(`catalog.h : ${MODELS.length} modèles, ${catIds.length} catégories, ${maxP} paramètres max`);
