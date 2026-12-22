// Calculs du débriefing : fonctions pures, sans interface ni réseau. Unités : m, s, m/s, degrés, t en secondes Unix.
// Une valeur qu'on ne peut pas calculer vaut null, et `reason` (ou result.reasons) dit pourquoi. Jamais 0 par défaut.
// Les index (index, iStart, iEnd) renvoient à track.points et aux tableaux de `series`.
import { distance, relevement, parRapportALaBranche, vecteur, cap360, ecartAngle, MS_PAR_KT, M_PAR_NM } from './geo.js';

// Codes de `reason`. Leur texte appartient à js/textes.js.
export const RAISONS = ['sans-plan', 'sans-altitude', 'sans-heure', 'sans-vol', 'trou-gps', 'point-non-survole',
  'caps', 'heures', 'court', 'sans-relief', 'sans-valeur-prevue', 'sans-palier', 'sans-circuit', 'sans-finale', 'sans-arrivee'];

const TROU = 30; // s sans point : trou GPS (davantage si l'appli enregistre peu souvent)
const V_VOL = 35 * MS_PAR_KT, V_ROULAGE = 28 * MS_PAR_KT;
const ABORDS = 4 * M_PAR_NM; // autour d'un décollage ou d'une arrivée : montée, circuit, descente
const CIRCUIT = 2.5 * M_PAR_NM; // plus près : circuit de départ ou d'arrivée, exclu des écarts de route
const RAYON_POINT = 3 * M_PAR_NM; // au-delà, un point de la nav est « non survolé »
const moyenne = (v) => v.reduce((a, b) => a + b, 0) / v.length;
const mediane = (v) => { const s = [...v].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const suite = (a, b) => Array.from({ length: Math.max(0, b - a + 1) }, (_, k) => a + k);
const capMoyen = (caps) => { const r = caps.map((c) => (c * Math.PI) / 180); return cap360((Math.atan2(moyenne(r.map(Math.sin)), moyenne(r.map(Math.cos))) * 180) / Math.PI); };
const extreme = (I, v) => I.reduce((m, i) => (Math.abs(v(i)) > Math.abs(v(m)) ? i : m), I[0]);

// Séries par point. gs, vs et trackDeg viennent d'une fenêtre de ±5 s, qui lisse le bruit GPS sans enjamber un trou.
export function calculerSeries(points, ground = null, demi = 5) {
  const n = points.length, vide = () => new Array(n).fill(null);
  const s = { t: points.map((p) => p.t), dist: new Array(n).fill(0), alt: points.map((p) => p.alt), ground: ground || vide(), agl: vide(), gs: vide(), vs: vide(), trackDeg: vide(), gap: new Array(n).fill(false), xtk: vide(), altDev: vide() };
  const trou = n > 1 && s.t[0] !== null ? Math.max(TROU, 4 * mediane(s.t.slice(1).map((t, i) => t - s.t[i]))) : TROU;
  for (let i = 1; i < n; i++) {
    // Un saut impossible gardé par trace.js (`saut`) n'est pas une distance volée.
    s.dist[i] = s.dist[i - 1] + (points[i].saut ? 0 : distance(points[i - 1], points[i]));
    s.gap[i] = s.t[i] !== null && (points[i].saut === true || s.t[i] - s.t[i - 1] > trou);
  }
  for (let i = 0; i < n; i++) if (s.alt[i] !== null && s.ground[i] !== null) s.agl[i] = s.alt[i] - s.ground[i];
  if (!n || s.t[0] === null) return s;
  for (let i = 0, a = 0, b = 0; i < n; i++) {
    while (s.t[i] - s.t[a] > demi) a++;
    while (b < n - 1 && s.t[b + 1] - s.t[i] <= demi) b++;
    let g = Math.min(a, Math.max(0, i - 1)), h = Math.max(b, Math.min(n - 1, i + 1));
    for (let k = i; k > g; k--) if (s.gap[k]) { g = k; break; }
    for (let k = i + 1; k <= h; k++) if (s.gap[k]) { h = k - 1; break; }
    const dt = s.t[h] - s.t[g];
    if (dt <= 0) continue;
    const v = vecteur(points[g], points[h]);
    s.gs[i] = Math.hypot(v.x, v.y) / dt;
    if (s.gs[i] > 2) s.trackDeg[i] = cap360((Math.atan2(v.x, v.y) * 180) / Math.PI);
    if (s.alt[g] !== null && s.alt[h] !== null) s.vs[i] = (s.alt[h] - s.alt[g]) / dt;
  }
  return s;
}

// Vols : la vitesse sol dépasse 35 kt pendant 10 s, jusqu'à ce qu'elle reste sous 28 kt pendant 5 s à altitude stable.
// Sans cette condition, une finale par fort vent de face passerait pour un roulage.
// Un long trou GPS termine aussi le vol : plus de 6 h, ou plus de 30 min pour un trajet trop court pour avoir été volé d'une traite.
export function trouverVols(s) {
  const vols = [];
  let debut = -1, lent = -1, rapide = -1;
  // Moins de 6 m d'écart sur les 20 s qui suivent.
  const stable = (i) => { let j = i; while (j < s.t.length - 1 && s.t[j + 1] - s.t[i] <= 20) j++; return s.alt[i] === null || s.alt[j] === null || Math.abs(s.alt[j] - s.alt[i]) < 6; };
  const coupure = (i) => { const d = i ? s.t[i] - s.t[i - 1] : 0; return s.gap[i] && (d > 6 * 3600 || (d > 1800 && s.dist[i] - s.dist[i - 1] < V_VOL * d)); };
  s.gs.forEach((v, i) => {
    if (coupure(i)) { if (debut >= 0) vols.push({ iStart: debut, iEnd: i - 1, coupe: true }); debut = rapide = lent = -1; }
    if (v === null) return;
    if (debut < 0) {
      if (v <= V_VOL) rapide = -1;
      else { if (rapide < 0) rapide = i; if (s.t[i] - s.t[rapide] >= 10) { debut = rapide; lent = -1; } }
    } else if (v < V_ROULAGE && (v < 2.5 || (stable(i) && !(s.agl[i] > 100)))) {
      if (lent < 0) lent = i;
      if (s.t[i] - s.t[lent] >= 5) { vols.push({ iStart: debut, iEnd: lent }); debut = rapide = -1; }
    } else lent = -1;
  });
  if (debut >= 0) vols.push({ iStart: debut, iEnd: s.t.length - 1 });
  return vols;
}

// Décalage à ajouter à l'altitude GPS pour qu'elle colle au relief pendant le roulage de départ (sinon d'arrivée).
export function calageAltitude(s, vols) {
  if (!vols.length) return null;
  const fin = vols[vols.length - 1].iEnd;
  for (const [a, b] of [[0, vols[0].iStart], [fin, s.t.length - 1]]) {
    const e = suite(a, b).filter((i) => s.agl[i] !== null && s.gs[i] !== null && s.gs[i] < V_ROULAGE).map((i) => -s.agl[i]);
    if (e.length >= 3) return { valeur: mediane(e), origine: a === 0 ? 'depart' : 'arrivee' };
  }
  return null;
}

// Associe chaque point de la nav à un point de la trace, dans l'ordre, en minimisant la somme des distances au carré.
export function trouverPassages(points, plan, i0, i1) {
  const n = i1 - i0 + 1, choix = [];
  let cout = new Float64Array(n);
  for (const w of plan) {
    const c = new Float64Array(n), ch = new Int32Array(n);
    let mieux = Infinity, k = 0;
    for (let i = 0; i < n; i++) {
      if (cout[i] < mieux) { mieux = cout[i]; k = i; }
      // Distance plafonnée : un point non survolé ne doit pas décaler les autres.
      c[i] = mieux + Math.min(distance(points[i0 + i], w), RAYON_POINT) ** 2;
      ch[i] = k;
    }
    cout = c; choix.push(ch);
  }
  let i = 0;
  for (let k = 1; k < n; k++) if (cout[k] < cout[i]) i = k;
  const r = [];
  for (let w = plan.length - 1; w >= 0; w--) {
    const d = distance(points[i0 + i], plan[w]);
    r[w] = { name: plan[w].name, index: d < RAYON_POINT ? i0 + i : null, distance: d, missed: d >= RAYON_POINT };
    i = choix[w][i];
  }
  return r;
}

// L'altitude et la vitesse prévues sont celles de la nav, ou celles du point de départ de la branche s'il en porte.
export function calculerBranches(points, s, plan, i0, i1, { proche = [], circuit = [], vols = [] } = {}) {
  const W = plan.points, P = trouverPassages(points, W, i0, i1);
  const legs = P.slice(1).map((b, k) => {
    const a = P[k], A = W[k], B = W[k + 1], plannedDistance = distance(A, B);
    const altitude = A.altitude ?? plan.altitude ?? null, vitesse = A.groundSpeed ?? plan.groundSpeed ?? null;
    const l = { from: A.name, to: B.name, iStart: null, iEnd: null, duration: null, plannedDuration: vitesse ? plannedDistance / vitesse : null, distance: null, plannedDistance, plannedTrack: relevement(A, B), gs: null,
      xtkMean: null, xtkMax: null, xtkMaxIndex: null, altMean: null, altMeanDev: null, altMaxDev: null, altMaxDevIndex: null, altReason: null, gap: false, missed: false, reason: null, includesCircuit: false, stopDuration: 0, lostDuration: 0, missedNames: [a, b].filter((p) => p.missed).map((p) => p.name) };
    if (a.missed || b.missed || b.index <= a.index) return { ...l, missed: true, reason: 'point-non-survole' };
    const I = suite(a.index, b.index), xtk = new Map(I.map((i) => [i, parRapportALaBranche(points[i], A, B).travers]));
    l.iStart = a.index; l.iEnd = b.index;
    // Temps et distance en vol : une escale au sol va dans stopDuration, un signal perdu en vol dans lostDuration.
    const enVol = vols.map((v) => [Math.max(v.iStart, a.index), Math.min(v.iEnd, b.index), v.coupe]).filter(([x, y]) => y > x);
    const morceaux = enVol.length ? enVol : [[a.index, b.index]], somme = (v) => morceaux.reduce((t, [x, y]) => t + v[y] - v[x], 0);
    l.distance = somme(s.dist);
    if (s.t[0] === null) l.reason = 'sans-heure';
    else {
      l.duration = somme(s.t); l.gs = l.distance / l.duration;
      for (let k = 1; k < morceaux.length; k++) {
        const [, fin, coupe] = morceaux[k - 1], reprise = morceaux[k][0];
        // Trace coupée en vol et reprise en vol (moins de 30 s de trace avant de voler) : rien ne prouve une escale.
        l[coupe && s.t[reprise] - s.t[fin + 1] < 30 ? 'lostDuration' : 'stopDuration'] += s.t[reprise] - s.t[fin];
      }
    }
    // Le circuit s'écarte de la route par construction : il compte dans la durée (includesCircuit), pas dans l'écart de route.
    l.includesCircuit = I.some((i) => circuit[i]);
    const R = I.filter((i) => !circuit[i]);
    if (R.length) {
      for (const i of R) s.xtk[i] = xtk.get(i);
      l.xtkMean = moyenne(R.map((i) => xtk.get(i)));
      l.xtkMaxIndex = extreme(R, (i) => xtk.get(i)); l.xtkMax = xtk.get(l.xtkMaxIndex);
    }
    l.gap = I.slice(1).some((i) => s.gap[i]);
    // La tenue d'altitude ne se mesure qu'en palier de croisière : ni montée, ni descente, ni abords d'un terrain.
    const haut = I.filter((i) => s.alt[i] !== null), palier = haut.filter((i) => s.vs[i] !== null && Math.abs(s.vs[i]) < 1.5 && !proche[i]);
    if (haut.length) l.altMean = moyenne(haut.map((i) => s.alt[i]));
    if (!haut.length) l.altReason = 'sans-altitude';
    else if (altitude === null) l.altReason = 'sans-valeur-prevue';
    else if (palier.length < 5) l.altReason = s.t[0] === null ? 'sans-heure' : 'sans-palier';
    else {
      for (const i of palier) s.altDev[i] = s.alt[i] - altitude;
      l.altMeanDev = moyenne(palier.map((i) => s.alt[i] - altitude));
      l.altMaxDevIndex = extreme(palier, (i) => s.alt[i] - altitude); l.altMaxDev = s.alt[l.altMaxDevIndex] - altitude;
    }
    return l;
  });
  return { legs, passages: P };
}

// Caps tenus : suites d'au moins 40 s en palier, à moins de 10° d'une même route. Les virages n'en font pas partie.
function capsTenus(s, vols, proche) {
  const tenus = [];
  for (const v of vols) {
    const bon = (i) => !proche[i] && !s.gap[i] && s.gs[i] !== null && s.trackDeg[i] !== null && s.gs[i] > 10 && Math.abs(s.vs[i] ?? 0) <= 1.5
      && s.t[i] - s.t[v.iStart] >= 60 && s.t[v.iEnd] - s.t[i] >= 60;
    for (let i = v.iStart + 1; i < v.iEnd; i++) {
      if (!bon(i)) continue;
      let j = i;
      while (j + 1 < v.iEnd && bon(j + 1) && Math.abs(ecartAngle(s.trackDeg[i], s.trackDeg[j + 1])) < 10) j++;
      if (s.t[j] - s.t[i] >= 40 && j - i >= 3) { tenus.push({ i, j }); i = j; }
    }
  }
  return tenus;
}

// Vent moyen : à vitesse air constante, les vecteurs vitesse sol sont sur un cercle centré sur le vent.
// sigma : marge sur le vecteur vent (m/s). Elle suppose que la vitesse air varie d'environ 2,5 kt d'une branche à l'autre,
// ce qu'une trace GPS ne montre pas. proche[i] : point à écarter (abords d'un terrain).
const VAR_AIR = 2.5 * MS_PAR_KT, MARGE = 1.25; // MARGE : pour que le vrai vent soit dans la marge au moins deux fois sur trois
export function estimerVent(s, vols, proche = []) {
  const non = (reason) => ({ ok: false, reason, dirFrom: null, speed: null, sigma: null, quality: null, airspeed: null, iStart: null, iEnd: null });
  if (!s.t.length || s.t[0] === null) return non('heures');
  const T = vols.length ? capsTenus(s, vols, proche) : [];
  if (!T.length) return non('court');
  const iStart = T[0].i, iEnd = T[T.length - 1].j;
  // Les caps voisins de moins de 15° comptent pour une seule mesure.
  const groupes = [];
  for (const { i, j } of T) {
    const I = suite(i, j), r = (k) => (s.trackDeg[k] * Math.PI) / 180;
    const v = [mediane(I.map((k) => s.gs[k] * Math.sin(r(k)))), mediane(I.map((k) => s.gs[k] * Math.cos(r(k))))], cap = (Math.atan2(v[0], v[1]) * 180) / Math.PI;
    const g = groupes.find((q) => Math.abs(ecartAngle(q.cap, cap)) < 15);
    if (g) g.v.push(v); else groupes.push({ cap, v: [v] });
  }
  const Q = groupes.map((g) => [moyenne(g.v.map((v) => v[0])), moyenne(g.v.map((v) => v[1]))]);
  if (Q.length < 3) return non('caps');
  // Départ algébrique (Kasa), puis Gauss-Newton sur la distance au cercle.
  const K = resoudre(Q.map(([a, b]) => [a, b, 1]), Q.map(([a, b]) => a * a + b * b));
  if (!K) return non('caps');
  let [x, y] = [K.x[0] / 2, K.x[1] / 2], R = moyenne(Q.map(([a, b]) => Math.hypot(a - x, b - y))), inv = null;
  for (let n = 0; n < 30; n++) {
    const J = [], e = [];
    for (const [a, b] of Q) { const h = Math.hypot(a - x, b - y) || 1e-9; J.push([(a - x) / h, (b - y) / h, 1]); e.push(h - R); }
    const r = resoudre(J, e);
    if (!r) return non('caps');
    x += r.x[0]; y += r.x[1]; R += r.x[2]; inv = r.inv;
    if (Math.hypot(...r.x) < 1e-6) break;
  }
  const residus = Q.reduce((t, [a, b]) => t + (Math.hypot(a - x, b - y) - R) ** 2, 0);
  const bruit = Math.max(VAR_AIR, Q.length > 3 ? Math.sqrt(residus / (Q.length - 3)) : 0);
  const sigma = MARGE * bruit * Math.sqrt(inv[0][0] + inv[1][1]);
  if (!Number.isFinite(x + y + R + sigma) || sigma > 4) return non(bruit > 3 ? 'court' : 'caps');
  return { ok: true, reason: null, dirFrom: cap360((Math.atan2(-x, -y) * 180) / Math.PI), speed: Math.hypot(x, y), sigma,
    quality: sigma < 1.5 ? 'bonne' : sigma < 2.5 ? 'moyenne' : 'faible', airspeed: R, iStart, iEnd };
}
// Moindres carrés à trois inconnues : solution et inverse de JᵀJ, ou null si le système est dégénéré.
function resoudre(J, e) {
  const M = [0, 1, 2].map((i) => [...[0, 1, 2].map((j) => J.reduce((t, r) => t + r[i] * r[j], 0)), J.reduce((t, r, k) => t + r[i] * e[k], 0), +(i === 0), +(i === 1), +(i === 2)]);
  const echelle = Math.max(...M.map((r, i) => Math.abs(r[i])));
  for (let i = 0; i < 3; i++) {
    let p = i;
    for (let k = i + 1; k < 3; k++) if (Math.abs(M[k][i]) > Math.abs(M[p][i])) p = k;
    [M[i], M[p]] = [M[p], M[i]];
    const d = M[i][i];
    if (Math.abs(d) < 1e-12 * echelle) return null;
    for (let j = i; j < 7; j++) M[i][j] /= d;
    for (let k = 0; k < 3; k++) if (k !== i) { const f = M[k][i]; for (let j = i; j < 7; j++) M[k][j] -= f * M[i][j]; }
  }
  return { x: M.map((r) => r[3]), inv: M.map((r) => r.slice(4)) };
}

// Terrain le plus proche (données OurAirports, voir data/terrains.json) à moins de 3 km.
export function trouverTerrain(p, terrains) {
  let mieux = null, dm = 3000;
  for (const [code, name, lat, lon, pistes] of terrains || []) {
    if (Math.abs(lat - p.lat) > 0.05 || Math.abs(lon - p.lon) > 0.1) continue;
    const d = distance(p, { lat, lon });
    if (d < dm) { dm = d; mieux = { code, name, lat, lon, pistes }; }
  }
  return mieux;
}
// Piste dans l'axe : { name, heading, seuil } ou null.
function trouverPiste(terrain, p, axe) {
  let mieux = null, dm = 400;
  // Sans coordonnées de seuils, l'orientation suffit si une seule piste correspond.
  const orientees = (terrain?.pistes || []).filter((x) => x[2] === null && x[6] !== null)
    .flatMap(([a, b, , , , , c]) => [{ name: a, heading: c, seuil: null }, { name: b, heading: cap360(c + 180), seuil: null }])
    .filter((x) => Math.abs(ecartAngle(x.heading, axe)) < 25);
  for (const [a, b, la1, lo1, la2, lo2] of terrain?.pistes || []) {
    if (la1 === null || la2 === null) continue;
    const A = { lat: la1, lon: lo1 }, B = { lat: la2, lon: lo2 };
    for (const [name, x, y] of [[a, A, B], [b, B, A]]) {
      const heading = relevement(x, y), d = Math.abs(parRapportALaBranche(p, x, y).travers);
      if (Math.abs(ecartAngle(heading, axe)) < 25 && d < dm) { dm = d; mieux = { name, heading, seuil: x, bout: y }; }
    }
  }
  return mieux || (orientees.length === 1 ? orientees[0] : orientees.length ? { ...orientees[0], name: null } : null);
}

// Arrivées : chaque retour près du sol. kind : 'atterrissage', 'toucher' (moins de 10 m) ou 'passage' (10 à 60 m).
// Le GPS ne prouve pas que les roues ont touché : 'toucher' veut dire « posé ou passage très bas ».
export function trouverArrivees(points, s, vols, terrains) {
  const sol = [];
  vols.forEach((v, k) => {
    for (const [a, b] of [[k ? vols[k - 1].iEnd : 0, v.iStart], [v.iEnd, k + 1 < vols.length ? vols[k + 1].iStart : points.length - 1]]) {
      const I = suite(a, b).filter((i) => s.alt[i] !== null && s.gs[i] !== null && s.gs[i] < V_ROULAGE);
      if (I.length >= 3) sol.push({ lat: mediane(I.map((i) => points[i].lat)), lon: mediane(I.map((i) => points[i].lon)), alt: mediane(I.map((i) => s.alt[i])) });
    }
  });
  // Près d'un roulage connu, l'altitude GPS au sol est plus sûre que le relief ; ailleurs, le relief.
  const h = points.map((p, i) => {
    if (s.alt[i] === null) return null;
    const r = sol.find((q) => distance(p, q) < 3000);
    return r ? s.alt[i] - r.alt : s.agl[i];
  });
  if (h.every((x) => x === null)) return { arrivals: [], reason: 'sans-relief' };
  const contacts = [];
  for (const v of vols) {
    let bas = -1;
    for (let i = v.iStart; i <= v.iEnd; i++) {
      if (h[i] === null || s.t[i] - s.t[v.iStart] < 60) continue;
      if (h[i] < 60) { if (bas < 0 || h[i] < h[bas]) bas = i; }
      else if (bas >= 0 && h[i] > 100) { contacts.push([bas, h[bas] < 10 ? 'toucher' : 'passage', v.iStart]); bas = -1; }
    }
    // Une trace coupée en vol ne se termine pas par un atterrissage.
    if (h[v.iEnd] !== null && h[v.iEnd] < 40) {
      // Heure du posé : premier des points au ras du sol, pas le plus bas du roulage.
      let i = bas >= 0 ? bas : v.iEnd;
      while (i > v.iStart && h[i - 1] !== null && h[i - 1] <= h[i] + 3 && h[i - 1] < h[bas >= 0 ? bas : v.iEnd] + 3) i--;
      contacts.push([i, 'atterrissage', v.iStart]);
    };
  }
  const arrivals = contacts.map(([i, kind, depart], k) => {
    const avant = k && contacts[k - 1][0] > depart ? contacts[k - 1][0] : depart;
    return uneArrivee(points, s, h, i, kind, avant, terrains);
  });
  return { arrivals, reason: arrivals.length ? null : 'sans-arrivee' };
}
function uneArrivee(points, s, hauteurs, index, kind, avant, terrains) {
  // Hauteurs comptées depuis le sol au point d'arrivée, pas depuis le relief survolé pendant le circuit.
  const base = s.alt[index] - hauteurs[index], h = s.alt.map((a) => (a === null ? null : a - base));
  const B = points[index], terrain = trouverTerrain(B, terrains);
  const r = { kind, index, iStart: index, iEnd: index, airfield: terrain?.name ?? null, airfieldCode: terrain?.code ?? null, runway: null, heading: null, side: null,
    downwindHeight: null, downwindSpacing: null, downwindSpread: null, downwindStart: null, downwindEnd: null, downwindReason: 'sans-circuit',
    finalOffsetMax: null, finalOffsetMaxIndex: null, finalSlopeDeg: null, finalGs: null, finalStart: null, finalEnd: null, finalReason: 'sans-finale', gap: false };
  const caps = suite(avant, index).filter((i) => s.t[index] - s.t[i] <= 12 && s.trackDeg[i] !== null && s.gs[i] > 6).map((i) => s.trackDeg[i]);
  if (!caps.length) return { ...r, downwindReason: 'trou-gps', finalReason: 'trou-gps' };
  const piste = trouverPiste(terrain, B, capMoyen(caps)), axe = piste ? piste.heading : capMoyen(caps), a = (axe * Math.PI) / 180;
  r.runway = piste?.name ?? null; r.heading = axe;
  // x : écart latéral (positif à droite de l'axe d'atterrissage), depuis la piste si elle est connue.
  const origine = piste?.seuil ?? B;
  const lateral = (i) => { const v = vecteur(origine, points[i]); return v.x * Math.cos(a) - v.y * Math.sin(a); };
  // Finale : dernière suite de points dans l'axe, entre 300 et 15 m de hauteur.
  const F = [];
  for (let i = index; i > avant; i--) {
    const aligne = h[i] !== null && s.trackDeg[i] !== null && h[i] <= 300 && Math.abs(ecartAngle(axe, s.trackDeg[i])) <= 20;
    if (!aligne || s.gap[i]) { if (F.length || s.gap[i]) break; continue; }
    if (h[i] >= 15) F.unshift(i);
  }
  const p = F[0], q = F[F.length - 1];
  if (F.length >= 3 && s.dist[q] - s.dist[p] > 200) {
    const m = extreme(F, lateral);
    Object.assign(r, { finalStart: p, finalEnd: q, finalReason: null, finalOffsetMax: lateral(m), finalOffsetMaxIndex: m, finalGs: moyenne(F.map((i) => s.gs[i])),
      finalSlopeDeg: (Math.atan2(h[p] - h[q], s.dist[q] - s.dist[p]) * 180) / Math.PI });
    r.iStart = p;
  }
  // Vent arrière : route opposée à l'atterrissage, dans les 10 min avant, à moins de 3,5 km sur le côté et de 550 m
  // de hauteur (repères choisis pour écarter un avion qui longe le terrain, pas des limites officielles).
  const D = suite(avant, index).filter((i) => s.t[index] - s.t[i] < 600 && s.trackDeg[i] !== null && h[i] !== null
    && Math.abs(ecartAngle(axe + 180, s.trackDeg[i])) < 25 && Math.abs(lateral(i)) > 300 && Math.abs(lateral(i)) < 3500 && h[i] < 550 && distance(points[i], B) < 8000);
  // On garde la dernière suite continue : un passage plus ancien n'est pas ce circuit.
  let d0 = D.length - 1;
  while (d0 > 0 && s.t[D[d0]] - s.t[D[d0 - 1]] < 20) d0--;
  const V = D.slice(d0);
  if (V.length >= 3 && s.t[V[V.length - 1]] - s.t[V[0]] >= 10) {
    const x = mediane(V.map(lateral)), H = V.map((i) => h[i]);
    // Piste à gauche de l'avion en vent arrière = circuit main gauche = avion à gauche de l'axe d'atterrissage.
    Object.assign(r, { side: x < 0 ? 'gauche' : 'droite', downwindSpacing: Math.abs(x), downwindHeight: mediane(H), downwindSpread: Math.max(...H) - Math.min(...H), downwindStart: V[0], downwindEnd: V[V.length - 1], downwindReason: null });
    r.iStart = V[0];
  }
  r.gap = suite(r.iStart + 1, index).some((i) => s.gap[i]);
  if (r.gap) { if (r.downwindReason) r.downwindReason = 'trou-gps'; if (r.finalReason) r.finalReason = 'trou-gps'; }
  return r;
}

// Constats à retenir, cinq au plus. Des mesures, pas des jugements ; le texte est dans js/textes.js.
function constats(R, s, passages, vols) {
  const c = [], pire = (v) => R.legs.reduce((m, l, k) => (v(l) !== null && (m < 0 || Math.abs(v(l)) > Math.abs(v(R.legs[m]))) ? k : m), -1);
  passages.forEach((p, k) => { if (p.missed && c.length < 2) c.push({ kind: 'pointManque', value: null, index: null, leg: Math.max(0, k - 1), name: p.name }); });
  const x = pire((l) => l.xtkMax), a = pire((l) => l.altMaxDev);
  const retard = (l) => (!l.includesCircuit && l.duration !== null && l.plannedDuration !== null ? l.duration - l.plannedDuration : null), d = pire(retard);
  if (x >= 0) c.push({ kind: 'ecartRoute', value: R.legs[x].xtkMax, index: R.legs[x].xtkMaxIndex, leg: x });
  if (a >= 0) c.push({ kind: 'ecartAltitude', value: R.legs[a].altMaxDev, index: R.legs[a].altMaxDevIndex, leg: a });
  if (d >= 0) c.push({ kind: 'ecartTemps', value: retard(R.legs[d]), index: R.legs[d].iStart, leg: d });
  const f = R.arrivals.reduce((m, r) => (r.finalOffsetMax !== null && (!m || Math.abs(r.finalOffsetMax) > Math.abs(m.finalOffsetMax)) ? r : m), null);
  if (f) c.push({ kind: 'finale', value: f.finalOffsetMax, index: f.finalOffsetMaxIndex, arrival: R.arrivals.indexOf(f) });
  // Point le plus bas en croisière : en palier, et hors des 5 min autour d'un décollage ou d'une arrivée.
  const bornes = [...vols.flatMap((v) => [s.t[v.iStart], s.t[v.iEnd]]), ...R.arrivals.map((r) => s.t[r.index])];
  let bas = null, vite = null;
  for (const v of vols) for (let i = v.iStart; i <= v.iEnd; i++) {
    if (s.gs[i] !== null && (vite === null || s.gs[i] > s.gs[vite])) vite = i;
    if (s.agl[i] !== null && s.vs[i] !== null && Math.abs(s.vs[i]) < 1.5 && (bas === null || s.agl[i] < s.agl[bas]) && bornes.every((t) => Math.abs(s.t[i] - t) > 300)) bas = i;
  }
  if (bas !== null && s.agl[bas] >= 0) c.push({ kind: 'passageBas', value: s.agl[bas], index: bas });
  if (R.summary.altMaxIndex !== null) c.push({ kind: 'altitudeMax', value: R.summary.altMax, index: R.summary.altMaxIndex });
  if (vite !== null) c.push({ kind: 'vitesseMax', value: s.gs[vite], index: vite });
  return c.slice(0, 5);
}

// ground[i] : altitude du relief sous chaque point (voir relief.js), facultatif. airfields : data/terrains.json, facultatif.
export function analyser(track, plan = null, { ground = null, airfields = null, calerAltitude = true } = {}) {
  const points = track.points;
  let s = calculerSeries(points, ground);
  const vols = trouverVols(s), n = points.length;
  const calage = calageAltitude(s, vols), altCorrection = calage?.valeur ?? null;
  if (altCorrection !== null && calerAltitude) s = calculerSeries(points.map((p) => (p.alt === null ? p : { ...p, alt: p.alt + altCorrection })), ground);
  const arr = !track.hasTime || !vols.length || s.alt.every((a) => a === null) ? { arrivals: [], reason: null } : trouverArrivees(points, s, vols, airfields);
  const contacts = [...vols.flatMap((v) => [v.iStart, v.iEnd]), ...arr.arrivals.map((a) => a.index)];
  const auContact = points.map((p) => contacts.reduce((m, i) => Math.min(m, distance(points[i], p)), Infinity));
  const proche = auContact.map((d) => d < ABORDS), circuit = auContact.map((d) => d < CIRCUIT);
  const haut = suite(0, n - 1).filter((i) => s.alt[i] !== null), sansVol = track.hasTime && !vols.length;
  const i0 = vols.length ? vols[0].iStart : 0, i1 = vols.length ? vols[vols.length - 1].iEnd : n - 1;
  const top = haut.length ? haut.reduce((a, b) => (s.alt[b] > s.alt[a] ? b : a)) : null;
  let vent = estimerVent(s, vols, proche);
  if (!vent.ok) vent = estimerVent(s, vols); // vol local : on se contente des abords du terrain
  const R = {
    summary: {
      iStart: i0, iEnd: i1, flights: vols, reason: !track.hasTime ? 'sans-heure' : sansVol ? 'sans-vol' : null,
      duration: track.hasTime ? s.t[n - 1] - s.t[0] : null, distance: s.dist[n - 1],
      flightDuration: vols.length ? vols.reduce((t, v) => t + s.t[v.iEnd] - s.t[v.iStart], 0) : null,
      altMax: top === null ? null : s.alt[top], altMaxIndex: top,
      gaps: suite(1, n - 1).filter((i) => s.gap[i]).map((i) => ({ iStart: i - 1, iEnd: i, duration: s.t[i] - s.t[i - 1] })),
      departure: null, arrival: null,
    },
    series: s, legs: [], waypoints: [], wind: vent, arrivals: [], highlights: [],
    warnings: vols.some((v) => suite(v.iStart, v.iEnd).some((i) => s.agl[i] !== null && s.agl[i] < -15)) ? [{ code: 'altitudeIncoherente' }] : [],
    altCorrection, altCorrectionFrom: calage?.origine ?? null, altCorrected: altCorrection !== null && calerAltitude, reasons: { legs: null, arrivals: null },
  };
  const court = (t) => t?.name ?? null;
  R.summary.departure = court(trouverTerrain(points[0], airfields)); R.summary.arrival = court(trouverTerrain(points[n - 1], airfields));
  if (!plan || plan.points.length < 2) R.reasons.legs = 'sans-plan';
  else ({ legs: R.legs, passages: R.waypoints } = calculerBranches(points, s, plan, i0, i1, { proche, circuit, vols }));
  if (!track.hasTime) R.reasons.arrivals = 'sans-heure';
  else if (sansVol) R.reasons.arrivals = 'sans-vol';
  else if (!haut.length) R.reasons.arrivals = 'sans-altitude';
  else { R.arrivals = arr.arrivals; R.reasons.arrivals = arr.reason; }
  R.highlights = constats(R, s, R.waypoints, vols);
  return R;
}
