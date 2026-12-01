/* vocal.c : effets vocaux de TBBR VX (flottant matériel fprev1, comme models.c).
 *
 * Blocs : Autotune, Harmonizer (2 voix diatoniques), Doubler, De-Esser, Low Cut.
 * Interface (engine.c) : vx_is(m), vx_size(m), vx_design(mem, m, p), vx_run(mem, m, x) ; échantillons Q23 à 48 kHz.
 *
 * Détection de hauteur (voix seule) : YIN (de Cheveigné & Kawahara 2002) sur un signal filtré à 1 kHz et décimé par 4
 * (12 kHz) : fenêtre de 256 échantillons (21 ms), période de 12 à 171 échantillons (1 000 à 70 Hz). Une analyse est lancée
 * tous les 128 échantillons décimés (10,7 ms) ; son calcul est étalé (1 décalage de 256 produits par échantillon audio),
 * jamais de pic de charge.
 * Décalage de hauteur : ligne à retard lue par 2 têtes qui glissent (rapport de vitesse = rapport de hauteur), croisées en
 * sin² ; la longueur de fenêtre suit la période détectée (multiple de la période proche de 20 ms), ce qui limite le
 * « gargouillis » des décaleurs à fenêtre fixe. Chaque tête change de fenêtre seulement quand son gain est nul. */
#include "catalog.h"

typedef int s32;
typedef unsigned int u32;
float sinf(float), powf(float, float), log2f(float), expf(float), sqrtf(float);

#define FS 48000.0f
#define PI_F 3.14159265f
static float clampf(float v, float lo, float hi) { return v < lo ? lo : (v > hi ? hi : v); }
static float fabs_(float v) { return v < 0 ? -v : v; }

/* ---------------- biquad flottant (forme transposée II) ---------------- */
struct bqf { float b0, b1, b2, a1, a2, z1, z2; };
enum { F_LP, F_HP };
static void bqf_set(struct bqf *f, int kind, float f0, float q, float fs)
{
    float w = 2 * PI_F * clampf(f0, 10, fs * 0.45f) / fs, c, s = sinf(w), al, a0;
    { float h = PI_F / 2 - w; c = sinf(h); }                                     /* cos(w) */
    al = s / (2 * q); a0 = 1 + al;
    if (kind == F_LP) { f->b0 = (1 - c) / 2 / a0; f->b1 = (1 - c) / a0; }
    else { f->b0 = (1 + c) / 2 / a0; f->b1 = -(1 + c) / a0; }
    f->b2 = f->b0; f->a1 = -2 * c / a0; f->a2 = (1 - al) / a0;
}
static inline float bqf_run(struct bqf *f, float x)
{
    float y = f->b0 * x + f->z1;
    f->z1 = f->b1 * x - f->a1 * y + f->z2;
    f->z2 = f->b2 * x - f->a2 * y;
    return y;
}

/* ---------------- détecteur de hauteur (YIN) ---------------- */
#define PD_DEC 4
#define PD_FS (FS / PD_DEC)
#define PD_W 256
#define PD_TMIN 12
#define PD_TMAX 171
#define PD_HOP 128
#define PD_RING 512                                              /* puissance de 2, >= PD_W + PD_TMAX + 2 */
#define PD_FR (PD_W + PD_TMAX + 2)
struct pdet {
    struct bqf lp1, lp2;
    float ring[PD_RING], fr[PD_FR], dn[PD_TMAX + 2];
    u32 rw, dcnt, hop, lag; int busy;
    float cum, energy;
    float f0;                                                    /* dernière hauteur (Hz), 0 = non voisé */
    u32 seq;                                                     /* +1 à chaque analyse terminée */
};
static void pd_init(struct pdet *d)
{
    bqf_set(&d->lp1, F_LP, 1000, 0.707f, FS); bqf_set(&d->lp2, F_LP, 1000, 0.707f, FS);
}
static void pd_finish(struct pdet *d)
{
    int t, best = -1;
    float bv = 1e9f;
    d->seq++;
    if (d->energy < 1e-6f * PD_W) { d->f0 = 0; return; }      /* silence (< -60 dBFS efficaces) */
    for (t = PD_TMIN; t <= PD_TMAX; t++) {
        if (d->dn[t] < 0.15f) {                                  /* premier creux sous le seuil */
            while (t < PD_TMAX && d->dn[t + 1] < d->dn[t]) t++;
            best = t; bv = d->dn[t];
            break;
        }
        if (d->dn[t] < bv) { bv = d->dn[t]; best = t; }
    }
    if (best < 0 || bv > 0.35f) { d->f0 = 0; return; }           /* pas assez périodique : souffle, consonne */
    {
        float tau = (float)best;
        if (best > PD_TMIN && best < PD_TMAX) {                   /* interpolation parabolique */
            float a = d->dn[best - 1], b = d->dn[best], c = d->dn[best + 1], den = a - 2 * b + c;
            if (den > 1e-9f) tau += 0.5f * (a - c) / den;
        }
        d->f0 = PD_FS / tau;
    }
}
/* un échantillon d'entrée (flottant, ~±1) */
static void pd_feed(struct pdet *d, float x)
{
    float v = bqf_run(&d->lp2, bqf_run(&d->lp1, x));
    if (++d->dcnt >= PD_DEC) {
        d->dcnt = 0;
        d->ring[d->rw] = v; d->rw = (d->rw + 1) & (PD_RING - 1);
        if (++d->hop >= PD_HOP && !d->busy) {                     /* nouvelle analyse : copie des derniers échantillons */
            u32 i, s = (d->rw - PD_FR) & (PD_RING - 1);
            float e = 0;
            d->hop = 0;
            for (i = 0; i < PD_FR; i++) { float y = d->ring[(s + i) & (PD_RING - 1)]; d->fr[i] = y; if (i < PD_W) e += y * y; }
            d->energy = e; d->lag = 1; d->cum = 0; d->dn[0] = 1; d->busy = 1;
        }
    }
    if (d->busy) {                                               /* un décalage par échantillon audio */
        u32 t = d->lag, j;
        float s = 0;
        const float *a = d->fr, *b = d->fr + t;
        for (j = 0; j < PD_W; j++) { float z = a[j] - b[j]; s += z * z; }
        d->cum += s;
        d->dn[t] = d->cum > 0 ? s * (float)t / d->cum : 1;
        if (++d->lag > PD_TMAX) { d->busy = 0; pd_finish(d); }
    }
}

/* ---------------- décaleur de hauteur ---------------- */
#define SH_BUF 4096                                              /* 85 ms : fenêtres jusqu'à 1 500 échantillons */
#define SH_WDEF 960.0f                                           /* 20 ms */
/* une voix = 2 têtes : A en phase ph, B en ph + 1/2 (toujours exactement une demi-fenêtre plus loin) */
struct shv { float ph, w, ratio; };
static void shv_init(struct shv *v) { v->ph = 0; v->w = SH_WDEF; v->ratio = 1; }
/* fenêtre cible : nombre PAIR de périodes (48 kHz) proche de 20 ms, sinon 20 ms. Les 2 têtes sont décalées d'une
   demi-fenêtre : avec un nombre pair de périodes, ce décalage est un nombre entier de périodes et les têtes lisent la
   voix en phase (avec un nombre impair, elles sont en opposition et s'annulent pendant le fondu). */
static float sh_window(float f0)
{
    float p, k;
    if (f0 < 60 || f0 > 1100) return SH_WDEF;
    p = FS / f0; k = 2.0f * (float)(int)(SH_WDEF / (2 * p) + 0.5f);
    if (k < 2) k = 2;
    while (k * p > 1500) k -= 2;
    while (k * p < 600) k += 2;
    return k * p;
}
static inline float sh_read(const float *buf, u32 wr, float dly)
{
    float pos = (float)wr - dly;
    int i0;
    float fr, a, b;
    while (pos < 0) pos += SH_BUF;
    i0 = (int)pos; fr = pos - (float)i0;
    a = buf[i0 & (SH_BUF - 1)]; b = buf[(i0 + 1) & (SH_BUF - 1)];
    return a + (b - a) * fr;
}
/* sortie d'une voix ; wtarget = fenêtre à prendre quand la tête A passe par zéro (son gain est nul) */
static float shv_run(struct shv *v, const float *buf, u32 wr, float wtarget)
{
    float step = 1 - v->ratio, pa, pb, ga, u;
    v->ph += step / v->w;
    if (v->ph >= 1 || v->ph < 0) {
        v->ph -= v->ph >= 1 ? 1 : -1;
        if (wtarget != v->w && wtarget > 0.6f * v->w && wtarget < 1.6f * v->w) {
            /* nouvelle fenêtre : on garde le retard de B (seule audible ici) et A reste à une demi-fenêtre de B */
            float pbn = ((v->ph + 0.5f) * v->w) / wtarget - 0.5f;
            v->w = wtarget;
            v->ph = pbn < 0 ? pbn + 1 : (pbn >= 1 ? pbn - 1 : pbn);
        }
    }
    pa = v->ph; pb = pa + 0.5f; if (pb >= 1) pb -= 1;
    /* fondu « smoothstep » sur une rampe triangle : g(pa) + g(pb) = 1 */
    u = pa < 0.5f ? 2 * pa : 2 - 2 * pa;
    ga = u * u * (3 - 2 * u);
    return ga * sh_read(buf, wr, 2 + pa * v->w) + (1 - ga) * sh_read(buf, wr, 2 + pb * v->w);
}

/* ---------------- gammes ---------------- */
static const unsigned char SC_MAJ[7] = { 0, 2, 4, 5, 7, 9, 11 }, SC_MIN[7] = { 0, 2, 3, 5, 7, 8, 10 },
                           SC_DOR[7] = { 0, 2, 3, 5, 7, 9, 10 }, SC_MIX[7] = { 0, 2, 4, 5, 7, 9, 10 };
static const unsigned char *const SCALES7[4] = { SC_MAJ, SC_MIN, SC_DOR, SC_MIX };
/* masque des notes permises (bit n = demi-ton n au-dessus de la tonique) pour l'autotune */
static u32 at_mask(int scale)
{
    static const unsigned short M[6] = {
        0xFFF,                                                   /* chromatique */
        (1 << 0) | (1 << 2) | (1 << 4) | (1 << 5) | (1 << 7) | (1 << 9) | (1 << 11),   /* majeure */
        (1 << 0) | (1 << 2) | (1 << 3) | (1 << 5) | (1 << 7) | (1 << 8) | (1 << 10),   /* mineure */
        (1 << 0) | (1 << 2) | (1 << 4) | (1 << 7) | (1 << 9),                         /* penta majeure */
        (1 << 0) | (1 << 3) | (1 << 5) | (1 << 7) | (1 << 10),                        /* penta mineure */
        (1 << 0) | (1 << 3) | (1 << 5) | (1 << 6) | (1 << 7) | (1 << 10)               /* blues */
    };
    return M[scale < 0 || scale > 5 ? 0 : scale];
}
static int imod(int a, int m) { a %= m; return a < 0 ? a + m : a; }
static float midi_of(float f) { return 69 + 12 * log2f(f / 440.0f); }

/* ---------------- états ---------------- */
struct vx_at { struct pdet pd; struct shv v; float buf[SH_BUF]; u32 wr; int key, note, cand, ncand; u32 mask, seq; float rt, tr, coef, mix, wt; };
/* Harmonizer : TD-PSOLA. Des grains de 2 périodes (fenêtre de Hann), centrés sur des repères espacés d'une période de la
   voix et recalés sur la crête la plus proche, sont reposés à l'espacement de la note cible : la hauteur change, l'enveloppe
   spectrale (formants, timbre) reste celle de la voix — plus d'effet « chipmunk » vers le haut ni de voix caverneuse vers
   le bas. Les 2 voix s'ajoutent dans un même anneau de sortie, lu HM_D échantillons plus tard (le temps de poser un grain
   avant qu'il ne soit lu). Humanisation : pour chaque voix, désaccord (cents), retard (grains pris plus loin dans le passé,
   sans artefact de hauteur) et niveau qui dérivent lentement et au hasard. */
#define HM_D 720                                                 /* 15 ms : retard des voix d'harmonie */
#define HM_PMAX 700                                              /* période max (68,6 Hz) */
#define HM_PDEF 480                                              /* voix non voisée : grains de 2 x 10 ms */
#define HM_OB 4096                                               /* anneau de sortie : > 2 x (2 HM_PMAX) + 1 (grains vers le bas) */
#define HM_NM 24                                                 /* repères d'analyse gardés (retard H + humanisation) */
#define HM_WT 512                                                /* table de la fenêtre de Hann */
#define HM_LAGMAX 1100                                           /* retard d'humanisation max (23 ms) */
struct vx_hm { struct pdet pd; float buf[SH_BUF], ob[HM_OB]; u32 n, am, marks[HM_NM], rng[2]; int nm, pi, key, scale, st[2], on[2], semi[2], seq, hcnt[2];
               float rt[2], tr[2], sm[2], mix, g2, hum, det[2], dett[2], lag[2], lagt[2], gn[2], gnt[2]; };
static float hm_hann[HM_WT + 2];
static void hm_hann_init(void)
{
    int i;
    if (hm_hann[HM_WT / 2] > 0.5f) return;
    for (i = 0; i <= HM_WT + 1; i++) { float s = sinf(PI_F * (float)i / HM_WT); hm_hann[i] = s * s; }   /* sin² = 0,5 - 0,5 cos */
}
static float hm_rand(u32 *r) { *r = *r * 1664525u + 1013904223u; return (float)(*r >> 8) * (1.0f / 16777216.0f); }   /* 0..1 */
#define DB_BUF 4096
struct vx_db { float buf[DB_BUF]; u32 wr; float s[2], c[2], cw[2], sw[2], base[2], dep[2], mix, dry; u32 n; };
struct vx_de { struct bqf lp; float env, thr, att, rel, ratio, floorg; };
struct vx_lc { struct bqf h1, h2; int two; };

int vx_is(int m) { return m == M_AUTOTUNE || m == M_HARM || m == M_DOUBLER || m == M_DEESS || m == M_LOWCUT; }
unsigned int vx_size(int m)
{
    switch (m) {
    case M_AUTOTUNE: return sizeof(struct vx_at);
    case M_HARM: return sizeof(struct vx_hm);
    case M_DOUBLER: return sizeof(struct vx_db);
    case M_DEESS: return sizeof(struct vx_de);
    default: return sizeof(struct vx_lc);
    }
}

/* Harmonizer : intervalle en degrés de la gamme (options du catalogue, dans l'ordre) */
static const signed char HM_STEPS[8] = { 2, 4, -2, -5, 3, 5, 7, -7 };   /* 3ce +, 5te +, 3ce -, 6te -, 4te +, 6te +, oct +, oct - */

void vx_design(void *mem, int m, const float *p)
{
    switch (m) {
    case M_AUTOTUNE: {
        struct vx_at *s = (struct vx_at *)mem;
        float sp = clampf(p[P_AUTOTUNE_SPEED], 0, 400);
        if (!s->v.w) { pd_init(&s->pd); shv_init(&s->v); s->rt = s->tr = 1; s->note = -1000; s->wt = SH_WDEF; }
        s->key = (int)p[P_AUTOTUNE_KEY]; s->mask = at_mask((int)p[P_AUTOTUNE_SCALE]);
        s->coef = sp < 0.5f ? 0 : expf(-1.0f / (sp * 0.001f * FS));   /* vitesse : constante de temps de la correction */
        s->mix = clampf(p[P_AUTOTUNE_MIX], 0, 100) / 100;
        break; }
    case M_HARM: {
        struct vx_hm *s = (struct vx_hm *)mem;
        int k;
        if (!s->pi) {                                            /* 1re fois (mémoire du bloc à zéro) */
            pd_init(&s->pd); hm_hann_init();
            s->rt[0] = s->rt[1] = s->tr[0] = s->tr[1] = 1; s->pi = HM_PDEF; s->am = 0; s->nm = 0;
            s->sm[0] = s->sm[1] = 0; s->rng[0] = 0x9E3779B9u; s->rng[1] = 0x7F4A7C15u; s->hcnt[0] = 0; s->hcnt[1] = 2400;
        }
        s->hum = clampf(p[P_HARM_HUMAN], 0, 100) / 100;
        s->key = (int)p[P_HARM_KEY]; s->scale = (int)clampf(p[P_HARM_SCALE], 0, 3);
        { int a = (int)p[P_HARM_IV]; s->on[0] = 1; s->st[0] = HM_STEPS[a < 0 ? 0 : (a > 7 ? 7 : a)]; }
        { int b = (int)p[P_HARM_IV2]; s->on[1] = b > 0; s->st[1] = HM_STEPS[b < 1 ? 0 : (b > 8 ? 7 : b - 1)]; }
        for (k = 0; k < 2; k++) if (!s->seq) s->semi[k] = 0;
        s->mix = clampf(p[P_HARM_MIX], 0, 100) / 100;
        s->g2 = s->on[1] ? 0.75f : 1.0f;                         /* 2 voix : chaque voix un peu plus bas */
        break; }
    case M_DOUBLER: {
        struct vx_db *s = (struct vx_db *)mem;
        float dt = clampf(p[P_DOUBLER_TIME], 8, 40) * 0.001f * FS, ct = clampf(p[P_DOUBLER_DETUNE], 0, 30);
        static const float RATE[2] = { 0.53f, 0.37f };
        int k;
        for (k = 0; k < 2; k++) {
            float f = RATE[k], w = 2 * PI_F * f / FS;
            s->base[k] = dt * (k ? 1.55f : 1.0f);
            /* délai modulé A sin(2 pi f t) : écart de hauteur max ~ 1731 x 2 pi f A cents (A en s) */
            s->dep[k] = ct / (1731.0f * 2 * PI_F * f) * FS;
            s->sw[k] = sinf(w); s->cw[k] = sinf(PI_F / 2 - w);  /* LFO en rotation (sinus / cosinus) */
            if (s->s[k] == 0 && s->c[k] == 0) { s->s[k] = k ? 0.7f : 0; s->c[k] = k ? 0.714f : 1; }
        }
        s->mix = clampf(p[P_DOUBLER_MIX], 0, 100) / 100;
        s->dry = 1 - 0.35f * s->mix;
        break; }
    case M_DEESS: {
        struct vx_de *s = (struct vx_de *)mem;
        bqf_set(&s->lp, F_LP, clampf(p[P_DEESS_FREQ], 2000, 12000), 0.707f, FS);
        s->thr = powf(10, clampf(p[P_DEESS_THR], -60, 0) / 20);
        s->floorg = powf(10, -clampf(p[P_DEESS_RANGE], 0, 24) / 20);
        s->att = 1 - expf(-1.0f / (0.0005f * FS)); s->rel = 1 - expf(-1.0f / (0.06f * FS));
        break; }
    case M_LOWCUT: {
        struct vx_lc *s = (struct vx_lc *)mem;
        float f = clampf(p[P_LOWCUT_FREQ], 20, 500);
        s->two = (int)p[P_LOWCUT_SLOPE] >= 1;
        if (s->two) { bqf_set(&s->h1, F_HP, f, 0.541f, FS); bqf_set(&s->h2, F_HP, f, 1.307f, FS); }   /* 24 dB/oct Butterworth */
        else bqf_set(&s->h1, F_HP, f, 0.707f, FS);
        break; }
    }
}

/* note de la gamme la plus proche de midi (autotune). Anti-rebond : une autre note n'est adoptée que si la voix est
   nettement loin de la note en cours (> 0,6 demi-ton) ou si elle est confirmée par 3 analyses de suite (~30 ms) : une
   mauvaise détection d'attaque ne reste pas collée, et une voix qui hésite à mi-chemin ne fait pas d'aller-retour. */
static int at_target(struct vx_at *s, float mi)
{
    int n0 = (int)(mi + 0.5f), best = n0, d, bd = 99;
    for (d = -6; d <= 6; d++) {
        int n = n0 + d;
        if (!(s->mask >> imod(n - s->key, 12) & 1)) continue;
        { int a = (int)(fabs_(mi - (float)n) * 100); if (a < bd) { bd = a; best = n; } }
    }
    if (s->note <= -1000 || best == s->note || fabs_(mi - (float)s->note) > 0.6f || !(s->mask >> imod(s->note - s->key, 12) & 1)) {
        s->ncand = 0; return best;
    }
    if (best == s->cand) { if (++s->ncand >= 3) { s->ncand = 0; return best; } }
    else { s->cand = best; s->ncand = 1; }
    return s->note;
}
/* demi-tons de la voix d'harmonie : note chantée ramenée à la gamme, puis +steps degrés */
static int hm_semis(const struct vx_hm *s, float mi, int steps)
{
    const unsigned char *sc = SCALES7[s->scale];
    int n = (int)(mi + 0.5f), rel = imod(n - s->key, 12), deg = 0, k, oct, dd, tgt, bd = 99;
    for (k = 0; k < 7; k++) { int a = rel - sc[k]; if (a < 0) a = -a; if (a > 6) a = 12 - a; if (a < bd) { bd = a; deg = k; } }
    { int base = n - imod(rel - sc[deg], 12); if (imod(rel - sc[deg], 12) > 6) base += 12; n = base; }   /* note de la gamme la plus proche */
    dd = deg + steps; oct = 0;
    while (dd < 0) { dd += 7; oct--; }
    while (dd >= 7) { dd -= 7; oct++; }
    tgt = n - sc[deg] + sc[dd] + 12 * oct;
    return tgt - (int)(mi + 0.5f);
}

s32 vx_run(void *mem, int m, s32 xq)
{
    float x = (float)xq * (1.0f / 8388608.0f), y = x;
    switch (m) {
    case M_AUTOTUNE: {
        struct vx_at *s = (struct vx_at *)mem;
        pd_feed(&s->pd, x);
        if (s->pd.seq != s->seq) {                               /* nouvelle hauteur (toutes les ~11 ms) */
            s->seq = s->pd.seq;
            if (s->pd.f0 > 0) {
                float mi = midi_of(s->pd.f0);
                s->note = at_target(s, mi);
                s->tr = powf(2, ((float)s->note - mi) / 12);      /* rapport qui ramène la voix sur la note cible */
                s->wt = sh_window(s->pd.f0);
            } else { s->note = -1000; s->tr = 1; }               /* non voisé : on relâche la correction */
        }
        s->rt = s->tr + (s->rt - s->tr) * s->coef;
        s->v.ratio = s->rt;
        s->buf[s->wr] = x;
        y = shv_run(&s->v, s->buf, s->wr, s->wt);
        s->wr = (s->wr + 1) & (SH_BUF - 1);
        y = x * (1 - s->mix) + y * s->mix;
        break; }
    case M_HARM: {
        struct vx_hm *s = (struct vx_hm *)mem;
        float wet;
        int k, P;
        u32 n;
        pd_feed(&s->pd, x);
        if (s->pd.seq != (u32)s->seq) {
            s->seq = (int)s->pd.seq;
            if (s->pd.f0 > 0) {                                  /* non voisé : on garde les derniers intervalles */
                float mi = midi_of(s->pd.f0);
                int pp = (int)(FS / s->pd.f0 + 0.5f);
                for (k = 0; k < 2; k++) { s->semi[k] = hm_semis(s, mi, s->st[k]); s->tr[k] = powf(2, (float)s->semi[k] / 12); }
                s->pi = pp < 40 ? 40 : (pp > HM_PMAX ? HM_PMAX : pp);
#ifdef VX_DEBUG
                { extern int printf(const char *, ...); printf("f0 %.2f mi %.3f semi %d P %d\n", s->pd.f0, mi, s->semi[0], s->pi); }
#endif
            } else s->pi = HM_PDEF;
        }
        n = s->n; P = s->pi;
        s->buf[n & (SH_BUF - 1)] = x;
        /* repère d'analyse suivant : une période après le précédent, recalé sur la crête voisine (± P/6), dès que son grain
           (± P) et la zone de recherche sont entièrement reçus */
        {
            int r = P / 6;
            u32 nx = s->nm ? s->am + (u32)P : n - (u32)(P + r);
            if ((s32)(n - (nx + (u32)(P + r))) >= 0) {
                u32 best = nx, t;
                float bv = -1e9f;
                if ((s32)(n - nx) > 2 * HM_PMAX + HM_LAGMAX) nx = n - (u32)(P + r);   /* rattrapage (silence, saut de hauteur) */
                for (t = nx - (u32)r; t != nx + (u32)r + 1; t++) { float v = s->buf[t & (SH_BUF - 1)]; if (v > bv) { bv = v; best = t; } }
                s->am = best;
                for (k = HM_NM - 1; k > 0; k--) s->marks[k] = s->marks[k - 1];
                s->marks[0] = best; if (s->nm < HM_NM) s->nm++;
            }
        }
        /* voix : glissé entre notes, humanisation, pose des grains */
        for (k = 0; k < 2; k++) {
            float ratio, ps, g;
            if (!s->on[k]) continue;
            s->rt[k] = s->tr[k] + (s->rt[k] - s->tr[k]) * 0.9985f;   /* ~15 ms de glissé entre notes */
            if (s->hum > 0) {
                if (--s->hcnt[k] <= 0) {                         /* nouvelle cible toutes les ~100 ms (voix décalées) */
                    s->hcnt[k] = 4800;
                    s->dett[k] = (hm_rand(&s->rng[k]) * 2 - 1) * 14 * s->hum;          /* ± 14 cents à 100 % */
                    s->lagt[k] = (0.1f + 0.9f * hm_rand(&s->rng[k])) * HM_LAGMAX * s->hum;
                    s->gnt[k] = (hm_rand(&s->rng[k]) * 2 - 1) * 1.5f * s->hum;           /* ± 1,5 dB */
                }
                s->det[k] += (s->dett[k] - s->det[k]) * (1.0f / (0.25f * FS));
                s->lag[k] += (s->lagt[k] - s->lag[k]) * (1.0f / (0.4f * FS));
                s->gn[k] += (s->gnt[k] - s->gn[k]) * (1.0f / (0.3f * FS));
            } else { s->det[k] *= 0.9999f; s->lag[k] *= 0.9999f; s->gn[k] *= 0.9999f; }
            ratio = s->rt[k] * (1 + s->det[k] * 0.000577623f);    /* 2^(c/1200) ~ 1 + c ln2 / 1200 */
            ps = (float)P / ratio; if (ps < 20) ps = 20;          /* espacement des grains en sortie = période cible */
            {
                /* demi-grain H = une période de la voix (PSOLA classique) : chaque grain porte une période et son enveloppe ;
                   vers le bas, les grains plus espacés que leur longueur laissent de petits creux, et c'est ce motif qui
                   donne la période grave (des grains plus longs garderaient la hauteur d'origine). Niveau moyen : ps / H. */
                int H = P, i, j;
                s->sm[k] -= 1;
                /* grain centré sur l'instant de sortie sm (relatif à n) : posé quand son début arrive juste après le point
                   de lecture (n - HM_D) */
                while (s->nm && s->sm[k] <= (float)(H - HM_D + 1)) {
                    int si = (int)(s->sm[k] + (s->sm[k] >= 0 ? 0.5f : -0.5f));
                    u32 a = s->marks[s->nm - 1], minage = (u32)H + (u32)s->lag[k];
                    float wp = 0, ws = (float)HM_WT / (float)(2 * H);
                    for (j = 0; j < s->nm; j++) if (n - s->marks[j] >= minage) { a = s->marks[j]; break; }   /* le plus récent assez vieux */
                    g = s->g2 * (1 + s->gn[k] * 0.115f) * ps / (float)H;   /* somme des fenêtres = H / ps : niveau compensé */
                    for (i = -H; i <= H; i++, wp += ws) {
                        int wi = (int)wp;
                        float w = hm_hann[wi] + (hm_hann[wi + 1] - hm_hann[wi]) * (wp - (float)wi);
                        s->ob[(n + (u32)(si + i)) & (HM_OB - 1)] += g * w * s->buf[(a + (u32)i) & (SH_BUF - 1)];
                    }
                    s->sm[k] += ps;
                }
            }
        }
        wet = s->ob[(n - HM_D) & (HM_OB - 1)]; s->ob[(n - HM_D) & (HM_OB - 1)] = 0;
        s->n = n + 1;
        y = x * (1 - 0.5f * s->mix) + wet * s->mix;
        break; }
    case M_DOUBLER: {
        struct vx_db *s = (struct vx_db *)mem;
        float wet = 0;
        int k;
        s->buf[s->wr] = x;
        if ((++s->n & 4095) == 0)                                /* renormalise les oscillateurs (dérive d'arrondi) */
            for (k = 0; k < 2; k++) { float r = sqrtf(s->s[k] * s->s[k] + s->c[k] * s->c[k]); if (r > 0) { s->s[k] /= r; s->c[k] /= r; } }
        for (k = 0; k < 2; k++) {
            float d, pos, fr, a, b, ns;
            int i0;
            ns = s->s[k] * s->cw[k] + s->c[k] * s->sw[k];
            s->c[k] = s->c[k] * s->cw[k] - s->s[k] * s->sw[k]; s->s[k] = ns;
            d = s->base[k] + s->dep[k] * s->s[k];
            pos = (float)s->wr - d; while (pos < 0) pos += DB_BUF;
            i0 = (int)pos; fr = pos - (float)i0;
            a = s->buf[i0 & (DB_BUF - 1)]; b = s->buf[(i0 + 1) & (DB_BUF - 1)];
            wet += a + (b - a) * fr;
        }
        s->wr = (s->wr + 1) & (DB_BUF - 1);
        y = x * s->dry + wet * 0.5f * s->mix;
        break; }
    case M_DEESS: {
        struct vx_de *s = (struct vx_de *)mem;
        float lo = bqf_run(&s->lp, x), hi = x - lo, a = fabs_(hi), g = 1;
        s->env += (a - s->env) * (a > s->env ? s->att : s->rel);
        if (s->env > s->thr) { g = s->thr / s->env; g = sqrtf(g) * g; if (g < s->floorg) g = s->floorg; }   /* ~ 1:4 au-dessus du seuil */
        y = lo + hi * g;
        break; }
    case M_LOWCUT: {
        struct vx_lc *s = (struct vx_lc *)mem;
        y = bqf_run(&s->h1, x);
        if (s->two) y = bqf_run(&s->h2, y);
        break; }
    }
    if (y > 15.9f) y = 15.9f; else if (y < -15.9f) y = -15.9f;
    return (s32)(y * 8388608.0f);
}
