/* vocal_check.js : vérifie les effets vocaux de TBBR VX dans l'émulateur (vrai engine.c + vocal.c).
 * Usage : node tests/e2e/emu/vocal_check.js        (code de sortie 1 si une vérification échoue)
 * Signal « voix » : fondamentale + 7 harmoniques décroissantes (timbre de voyelle), -18 dBFS. */
'use strict';
const { Pedal, CMD } = require('../lib/pedal');
const A = require('../lib/appcode').load();

const SR = 48000;
const voice = (f, secs = 0.6, db = -18) => {
  const n = Math.round(secs * SR), x = new Int32Array(n), a = Math.pow(10, db / 20) * 8388607 / 2.2;
  for (let i = 0; i < n; i++) {
    let v = 0;
    for (let h = 1; h <= 8; h++) v += Math.sin(2 * Math.PI * f * h * i / SR) / h;
    x[i] = Math.round(a * v * Math.min(1, i / 480));
  }
  return x;
};
const sine = (f, secs = 0.4, db = -12) => {
  const n = Math.round(secs * SR), x = new Int32Array(n), a = Math.pow(10, db / 20) * 8388607;
  for (let i = 0; i < n; i++) x[i] = Math.round(a * Math.sin(2 * Math.PI * f * i / SR) * Math.min(1, i / 480));
  return x;
};
/* amplitude à la fréquence f sur la fin du signal (DFT) */
function amp(y, f, from = 0.5) {
  let re = 0, im = 0;
  const i0 = Math.floor(y.length * from);
  for (let i = i0; i < y.length; i++) { const v = y[i] / 8388607; re += v * Math.cos(2 * Math.PI * f * i / SR); im += v * Math.sin(2 * Math.PI * f * i / SR); }
  return 2 * Math.hypot(re, im) / (y.length - i0);
}
/* fréquence dominante entre lo et hi (balayage au 1/4 Hz) */
function peak(y, lo, hi) {
  let bf = lo, ba = 0;
  for (let f = lo; f <= hi; f += 0.25) { const a = amp(y, f); if (a > ba) { ba = a; bf = f; } }
  return bf;
}
const db = v => 20 * Math.log10(Math.max(v, 1e-9));
const noteHz = m => 440 * Math.pow(2, (m - 69) / 12);

(async () => {
  const p = new Pedal();
  let fail = 0;
  const ok = (cond, msg) => { console.log((cond ? 'OK   ' : 'ÉCHEC') + ' ' + msg); if (!cond) fail++; };
  try {
    await p.info();
    const base = A.compactPreset(A.factoryPresets()[0], 0);
    base.level = 0;                                               /* niveau du preset neutre : gains mesurés relatifs à l'entrée */
    const set = async (id, params) => {
      const c = JSON.parse(JSON.stringify(base));
      c.lanes = [[id, null, null, null, null, null, null, null], Array(8).fill(null)];
      const pd = A.MODEL[id].params.map(q => +(q.def ?? 0));
      Object.entries(params).forEach(([k, v]) => { pd[A.MODEL[id].params.findIndex(q => q.id === k)] = v; });
      c.scenes = c.scenes.map(s => ({ n: s.n, b: [[0, 0, 1, ...pd]] }));
      if (!await p.cmd(CMD.PRESET_SET, c)) throw new Error('preset refusé : ' + id);
    };

    /* Autotune : 452 Hz (La +47 cents), Do chromatique, correction instantanée -> 440 Hz */
    await set('autotune', { key: 0, scale: 0, speed: 0, mix: 100 });
    let y = await p.play(voice(452, 0.8));
    let f = peak(y, 420, 470);
    ok(Math.abs(f - 440) < 2.5, `autotune chromatique : 452 Hz -> ${f.toFixed(1)} Hz (attendu 440)`);
    /* Do majeur : Sol# (415,3 Hz) n'est pas dans la gamme -> Sol (392) ou La (440) ; 410 Hz est plus près de Sol# donc La ou Sol */
    await set('autotune', { key: 0, scale: 1, speed: 0, mix: 100 });
    y = await p.play(voice(426, 0.8));                            /* entre Sol# et La, plus près de La */
    f = peak(y, 380, 460);
    ok(Math.abs(f - 440) < 2.5, `autotune Do majeur : 426 Hz -> ${f.toFixed(1)} Hz (attendu 440)`);
    await set('autotune', { key: 0, scale: 1, speed: 0, mix: 100 });
    y = await p.play(voice(330, 0.8));                            /* Mi juste : inchangé */
    f = peak(y, 300, 360);
    ok(Math.abs(f - 329.63) < 2.5, `autotune : note juste 330 Hz -> ${f.toFixed(1)} Hz (inchangée)`);

    /* Harmonizer : La (440) en Do majeur, voix 1 = tierce au-dessus -> Do (523,25) ; voix 2 = quinte -> Mi (659,26) */
    await set('harm', { key: 0, scale: 0, iv: 0, iv2: 0, mix: 100 });
    y = await p.play(voice(440, 0.8));
    const c5 = amp(y, noteHz(72)), a4 = amp(y, 440), cs = amp(y, noteHz(73));
    ok(c5 > 0.3 * a4 && c5 > 3 * cs, `harmonizer +3rd sur La : Do ${db(c5).toFixed(1)} dB, La ${db(a4).toFixed(1)} dB, Do# ${db(cs).toFixed(1)} dB`);
    await set('harm', { key: 0, scale: 0, iv: 1, iv2: 0, mix: 100 });
    y = await p.play(voice(440, 0.8));
    const e5 = amp(y, noteHz(76));
    ok(e5 > 0.3 * a4, `harmonizer +5th sur La : Mi ${db(e5).toFixed(1)} dB`);
    /* tierce diatonique : sur Mi (329,6) en Do majeur, +3rd = Sol (392) (tierce mineure), pas Sol# */
    await set('harm', { key: 0, scale: 0, iv: 0, iv2: 0, mix: 100 });
    y = await p.play(voice(329.63, 0.8));
    const g4 = amp(y, noteHz(67)), gs4 = amp(y, noteHz(68));
    ok(g4 > 3 * gs4, `harmonizer diatonique sur Mi : Sol ${db(g4).toFixed(1)} dB > Sol# ${db(gs4).toFixed(1)} dB`);
    /* deux voix : +3rd et +5th sur La -> Do et Mi présents */
    await set('harm', { key: 0, scale: 0, iv: 0, iv2: 2, mix: 100 });
    y = await p.play(voice(440, 0.8));
    ok(amp(y, noteHz(72)) > 0.2 * amp(y, 440) && amp(y, noteHz(76)) > 0.2 * amp(y, 440), 'harmonizer 2 voix (+3rd, +5th) : Do et Mi présents');

    /* Formants (PSOLA) : voyelle à enveloppe centrée sur 1,1 kHz. Partie ajoutée seule (sortie - 0,5 x entrée : le direct
       n'est pas retardé). Un décaleur par rééchantillonnage déplacerait l'enveloppe avec la hauteur (x 1,5 pour une quinte,
       x 0,5 pour l'octave basse) ; ici le pic d'enveloppe doit rester vers 1 kHz. */
    const vowel = (f, F, secs = 1.0) => {
      const n = Math.round(secs * SR), x = new Int32Array(n), a = 0.25 * 8388607;
      for (let i = 0; i < n; i++) {
        let v = 0;
        for (let h = 1; h * f < 5000; h++) v += Math.exp(-(((h * f - F) / 260) ** 2)) * Math.sin(2 * Math.PI * f * h * i / SR);
        x[i] = Math.round(a * v * Math.min(1, i / 480));
      }
      return x;
    };
    const wetOf = (x, y) => Int32Array.from(y, (v, i) => v - Math.round(0.5 * x[i]));
    let xv = vowel(220, 1100);
    await set('harm', { key: 0, scale: 0, iv: 1, iv2: 0, mix: 100, human: 0 });   /* La -> +5th diatonique = Mi (329,63) */
    let w = wetOf(xv, await p.play(xv));
    const keep = amp(w, 3 * 329.63), moved = amp(w, 5 * 329.63);
    ok(keep > 2 * moved, `formants (+5th) : 989 Hz ${db(keep).toFixed(1)} dB > 1648 Hz ${db(moved).toFixed(1)} dB (enveloppe conservée)`);
    xv = vowel(220, 990);
    await set('harm', { key: 0, scale: 0, iv: 7, iv2: 0, mix: 100, human: 0 });   /* -Oct : 110 Hz */
    w = wetOf(xv, await p.play(xv));
    const keepD = amp(w, 9 * 110), movedD = amp(w, 4 * 110) + amp(w, 5 * 110);
    ok(keepD > 2 * movedD, `formants (-Oct) : 990 Hz ${db(keepD).toFixed(1)} dB > 440 + 550 Hz ${db(movedD).toFixed(1)} dB (enveloppe conservée)`);
    /* humanisation : à 0 %, note exacte ; à 100 %, la voix bouge de quelques cents sans sortir de la note */
    await set('harm', { key: 0, scale: 0, iv: 0, iv2: 0, mix: 100, human: 0 });
    let fh = peak(wetOf(voice(440, 1.2), await p.play(voice(440, 1.2))), 500, 545);
    ok(Math.abs(fh - 523.25) < 1.5, `humain 0 % : Do ${fh.toFixed(2)} Hz (attendu 523,25)`);
    await set('harm', { key: 0, scale: 0, iv: 0, iv2: 0, mix: 100, human: 100 });
    const xs = voice(440, 2.4), ws = wetOf(xs, await p.play(xs));
    fh = peak(ws, 500, 545);
    ok(Math.abs(fh - 523.25) < 5 && amp(ws, fh) > 0.3 * amp(xs, 440), `humain 100 % : Do ${fh.toFixed(2)} Hz (± 14 cents max), niveau ${db(amp(ws, fh) / amp(xs, 440)).toFixed(1)} dB`);
    /* la hauteur bouge vraiment : écart (cents) entre fenêtres de 0,2 s, à 0 % et à 100 % */
    const spread = async human => {
      await set('harm', { key: 0, scale: 0, iv: 0, iv2: 0, mix: 100, human });
      const x2 = voice(440, 3.2), y2 = wetOf(x2, await p.play(x2)), fs = [];
      for (let t = 0.8; t + 0.2 <= 3.2; t += 0.2) {
        const seg = y2.subarray(Math.round(t * SR), Math.round((t + 0.2) * SR));
        fs.push(peak(seg, 505, 541));                            /* amp() lit la 2e moitié de la fenêtre : 0,1 s */
      }
      const c = fs.map(f => 1200 * Math.log2(f / 523.25));
      return Math.max(...c) - Math.min(...c);
    };
    const s0 = await spread(0), s100 = await spread(100);
    ok(s100 > s0 + 3 && s100 < 40, `humain : écart de hauteur entre fenêtres ${s0.toFixed(1)} cents à 0 %, ${s100.toFixed(1)} cents à 100 %`);

    /* Doubler : pas de saturation, niveau proche de l'entrée */
    await set('doubler', { detune: 12, time: 18, mix: 50 });
    y = await p.play(voice(220, 0.6));
    let pk = 0; for (const v of y) pk = Math.max(pk, Math.abs(v));
    const g = amp(y, 220) / amp(voice(220, 0.6), 220);
    ok(pk < 8388607 && g > 0.4 && g < 1.6, `doubler : gain sur la fondamentale ${db(g).toFixed(1)} dB, crête ${db(pk / 8388607).toFixed(1)} dBFS`);

    /* De-Esser : sifflante 8 kHz forte atténuée, 500 Hz intact */
    await set('deess', { freq: 6000, thr: -30, range: 12 });
    const s8 = amp(await p.play(sine(8000, 0.4, -12)), 8000) / amp(sine(8000, 0.4, -12), 8000);
    const s5 = amp(await p.play(sine(500, 0.4, -12)), 500) / amp(sine(500, 0.4, -12), 500);
    ok(db(s8) < -6 && Math.abs(db(s5)) < 1, `de-esser : 8 kHz ${db(s8).toFixed(1)} dB, 500 Hz ${db(s5).toFixed(1)} dB`);

    /* Low Cut 24 dB/oct à 150 Hz : 50 Hz très atténué, 1 kHz intact */
    await set('lowcut', { freq: 150, slope: 1 });
    const l50 = amp(await p.play(sine(50, 0.4, -12)), 50) / amp(sine(50, 0.4, -12), 50);
    const l1k = amp(await p.play(sine(1000, 0.4, -12)), 1000) / amp(sine(1000, 0.4, -12), 1000);
    ok(db(l50) < -30 && Math.abs(db(l1k)) < 0.5, `low cut 150 Hz / 24 dB : 50 Hz ${db(l50).toFixed(1)} dB, 1 kHz ${db(l1k).toFixed(1)} dB`);
  } finally { p.close && p.close(); }
  console.log(fail ? `${fail} vérification(s) en échec` : 'toutes les vérifications passent');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
