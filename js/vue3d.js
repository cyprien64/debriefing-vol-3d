// Vue 3D : MapLibre (fond, relief) et une couche WebGL pour la trace en altitude, le rideau et l'avion.
import * as ml from '../lib/maplibre/maplibre-gl.mjs';
import { LIGNES, OMBRE_SOL, RIDEAU, ETIQUETTE, RELIEF, AVION, CIEL, rvb } from './couleurs.js';
import { maillage, axes, ENVERGURE } from './avion.js';
import { URL_RELIEF, ATTRIBUTION_RELIEF } from './relief.js';
import { ecartAngle, R_TERRE } from './geo.js';

ml.setWorkerUrl(new URL('../lib/maplibre/maplibre-gl-worker.mjs', import.meta.url).href);

const IGN = '<a href="https://geoservices.ign.fr/">© IGN</a>';
const geopf = (acces, couche, style, matrice) => `https://data.geopf.fr/${acces}SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=${couche}&STYLE=${style}&TILEMATRIXSET=${matrice}&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&FORMAT=image/jpeg`;
// ign_scan_ws : clé publique que l'IGN donne à tout le monde pour ses cartes SCAN.
const FONDS = {
  photo: { tiles: [geopf('wmts?', 'ORTHOIMAGERY.ORTHOPHOTOS', 'normal', 'PM')], maxzoom: 18 },
  oaci: { tiles: [geopf('private/wmts?apikey=ign_scan_ws&', 'GEOGRAPHICALGRIDSYSTEMS.MAPS.SCAN-OACI', 'normal', 'PM_6_11')], minzoom: 6, maxzoom: 11 },
};
// Sous chaque fond, la même image en basse résolution : quelques tuiles suffisent, et on ne voit jamais de carré gris pendant le chargement.
const LOIN = { photo: 10, oaci: 8 };
const CLASSES = [LIGNES.reel, LIGNES.ecart, LIGNES.sansGps]; // numéro de classe d'un segment
export const REEL = 0, ECART = 1, SANS_GPS = 2;
const LEVER = 4; // m : la trace au sol ne doit pas se confondre avec le relief

function style() {
  const dem = () => ({ type: 'raster-dem', tiles: [URL_RELIEF], encoding: 'terrarium', tileSize: 256, maxzoom: 13, attribution: ATTRIBUTION_RELIEF });
  const vide = { type: 'FeatureCollection', features: [] };
  return {
    version: 8,
    sources: {
      relief: dem(), ombrage: dem(),
      ...Object.fromEntries(Object.entries(FONDS).map(([k, f]) => [k, { type: 'raster', tileSize: 256, attribution: IGN, ...f }])),
      ...Object.fromEntries(Object.entries(LOIN).map(([k, z]) => [`${k}-loin`, { type: 'raster', tileSize: 256, ...FONDS[k], maxzoom: z }])),
      ombre: { type: 'geojson', data: vide }, prevu: { type: 'geojson', data: vide },
    },
    sky: { 'sky-color': CIEL.ciel, 'horizon-color': CIEL.horizon, 'fog-color': CIEL.brume, 'sky-horizon-blend': 0.6, 'horizon-fog-blend': 0.6, 'fog-ground-blend': 0.25, 'atmosphere-blend': 0 },
    layers: [
      { id: 'fond', type: 'background', paint: { 'background-color': RELIEF.fond } },
      { id: 'ombrage', type: 'hillshade', source: 'ombrage', paint: { 'hillshade-exaggeration': 0.6, 'hillshade-shadow-color': RELIEF.ombre, 'hillshade-highlight-color': RELIEF.lumiere, 'hillshade-accent-color': RELIEF.accent } },
      ...Object.keys(FONDS).flatMap((k) => [`${k}-loin`, k]).map((k) => ({ id: k, type: 'raster', source: k, layout: { visibility: 'none' }, paint: { 'raster-fade-duration': k.endsWith('-loin') ? 0 : 200 } })),
      { id: 'ombre', type: 'line', source: 'ombre', layout: { 'line-join': 'round' }, paint: { 'line-color': OMBRE_SOL.couleur, 'line-width': OMBRE_SOL.largeur, 'line-opacity': OMBRE_SOL.opacite } },
      { id: 'prevu-lisere', type: 'line', source: 'prevu', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': LIGNES.prevu.lisere, 'line-width': LIGNES.prevu.largeurLisere } },
      { id: 'prevu', type: 'line', source: 'prevu', layout: { 'line-join': 'round' }, paint: { 'line-color': LIGNES.prevu.couleur, 'line-width': LIGNES.prevu.largeur, 'line-dasharray': LIGNES.prevu.tirets.map((t) => t / LIGNES.prevu.largeur) } },
    ],
  };
}

const VS_TRAIT = `#version 300 es
in vec2 coin; in vec3 a, b; in vec2 dist; in float classe;
uniform mat4 m; uniform vec2 ecran; uniform float haut, largeurs[3]; uniform float biais;
out vec2 v; out float lon, d; flat out float demi; flat out int c;
void main() {
  vec4 A = m * vec4(a.xy, a.z * haut, 1.), B = m * vec4(b.xy, b.z * haut, 1.);
  float e = 1e-4;
  // Coupe le segment au plan proche de la caméra.
  if (A.w < e && B.w < e) { gl_Position = vec4(2., 2., 2., 1.); return; }
  if (A.w < e) A = mix(A, B, (e - A.w) / (B.w - A.w)); else if (B.w < e) B = mix(B, A, (e - B.w) / (A.w - B.w));
  c = int(classe + .5); demi = largeurs[c] * .5;
  vec2 pa = A.xy / A.w * ecran * .5, pb = B.xy / B.w * ecran * .5, u = pb - pa;
  lon = length(u); u = lon > 1e-3 ? u / lon : vec2(1., 0.);
  float x = coin.x < .5 ? -demi : lon + demi;
  v = vec2(x, coin.y * demi);
  d = mix(dist.x, dist.y, clamp(x / max(lon, 1e-3), 0., 1.));
  vec4 P = coin.x < .5 ? A : B;
  vec2 s = pa + u * x + vec2(-u.y, u.x) * v.y;
  gl_Position = vec4(s / (ecran * .5) * P.w, P.z - biais * P.w, P.w);
}`;
const FS_TRAIT = `#version 300 es
precision highp float;
in vec2 v; in float lon, d; flat in float demi; flat in int c;
uniform vec3 couleurs[3]; uniform vec2 tirets[3]; uniform float parMetre;
out vec4 o;
void main() {
  // Bouts ronds : les segments se raccordent sans trou.
  float r = length(vec2(v.x - clamp(v.x, 0., lon), v.y));
  if (r > demi) discard;
  vec2 t = tirets[c];
  if (t.x > 0. && mod(d * parMetre, t.x + t.y) > t.x) discard;
  float f = clamp(demi - r, 0., 1.);
  o = vec4(couleurs[c] * f, f);
}`;
const VS_RIDEAU = `#version 300 es
in vec3 p; uniform mat4 m; uniform float haut;
void main() { gl_Position = m * vec4(p.xy, p.z * haut, 1.); }`;
const FS_RIDEAU = `#version 300 es
precision mediump float; uniform vec4 couleur; out vec4 o; void main() { o = couleur; }`;
// Avion en volume : m contient déjà sa position, son orientation et son échelle. `gonfle` dessine le contour sombre (coque agrandie).
const VS_AVION = `#version 300 es
in vec3 p, n; in float matiere; uniform mat4 m; uniform mat3 rot; uniform float gonfle; out vec3 N; out vec3 q; flat out int c;
void main() { N = rot * n; q = p; c = int(matiere + .5); gl_Position = m * vec4(p + n * gonfle, 1.); }`;
const FS_AVION = `#version 300 es
precision highp float;
in vec3 N; in vec3 q; flat in int c; uniform vec3 couleurs[5]; uniform vec3 bande, contour; uniform bool plat; out vec4 o;
void main() {
  if (plat) { o = vec4(contour, 1.); return; }
  if (c == 4) { o = vec4(couleurs[4], 1.) * .22; return; }
  vec3 k = couleurs[c];
  if (c == 0 && abs(q.x) > .12 && abs(q.x) < .55 && abs(q.z - .02 + q.y * .035) < .09) k = bande;
  // Soleil fixe au sud-ouest, plus lumière du ciel : assez pour lire les volumes.
  float l = .76 + .12 * N.z + .26 * max(0., dot(normalize(N), normalize(vec3(-.45, -.5, .75))));
  o = vec4(k * min(l, 1.08), 1.);
}`;

function programme(gl, vs, fs) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const u = {};
  for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const n = gl.getActiveUniform(p, i).name; u[n.replace('[0]', '')] = gl.getUniformLocation(p, n); }
  return { p, u, a: (n) => gl.getAttribLocation(p, n) };
}

// Couche personnalisée. Positions en coordonnées Mercator relatives à une origine locale (précision float32).
class CoucheTrace {
  id = 'trace'; type = 'custom'; renderingMode = '3d';
  haut = 1; donnees = null; avion = null; n = 0;
  pres = false; cache = false; // caméra près de l'avion ; avion caché (cockpit)
  onAdd(map, gl) {
    this.map = map; this.gl = gl;
    this.trait = programme(gl, VS_TRAIT, FS_TRAIT); this.rideau = programme(gl, VS_RIDEAU, FS_RIDEAU); this.corps = programme(gl, VS_AVION, FS_AVION);
    this.coins = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.coins); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, -1, 1, -1, 0, 1, 1, 1]), gl.STATIC_DRAW);
    this.bTrait = gl.createBuffer(); this.bRideau = gl.createBuffer(); this.bTige = gl.createBuffer();
    this.vaoTrait = this.vao(this.trait, this.bTrait); this.vaoTige = this.vao(this.trait, this.bTige);
    this.vaoRideau = gl.createVertexArray(); gl.bindVertexArray(this.vaoRideau); gl.bindBuffer(gl.ARRAY_BUFFER, this.bRideau);
    gl.enableVertexAttribArray(this.rideau.a('p')); gl.vertexAttribPointer(this.rideau.a('p'), 3, gl.FLOAT, false, 0, 0);
    this.maille = maillage(); this.vaoCorps = gl.createVertexArray(); gl.bindVertexArray(this.vaoCorps);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, this.maille.sommets, gl.STATIC_DRAW);
    for (const [n, t, o] of [['p', 3, 0], ['n', 3, 12], ['matiere', 1, 24]]) { const k = this.corps.a(n); gl.enableVertexAttribArray(k); gl.vertexAttribPointer(k, t, gl.FLOAT, false, 28, o); }
    gl.bindVertexArray(null);
    if (this.donnees) this.envoyer();
  }
  vao(prog, tampon) {
    const gl = this.gl, v = gl.createVertexArray(); gl.bindVertexArray(v);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.coins); gl.enableVertexAttribArray(prog.a('coin')); gl.vertexAttribPointer(prog.a('coin'), 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, tampon);
    for (const [n, t, o] of [['a', 3, 0], ['b', 3, 12], ['dist', 2, 24], ['classe', 1, 32]]) { const k = prog.a(n); gl.enableVertexAttribArray(k); gl.vertexAttribPointer(k, t, gl.FLOAT, false, 36, o); gl.vertexAttribDivisor(k, 1); }
    return v;
  }
  // points : [{ lat, lon }], alt et sol en mètres, classes[i] = classe du segment i-1 → i.
  definir(points, alt, sol, dist, classes) {
    const o = ml.MercatorCoordinate.fromLngLat([points[0].lon, points[0].lat], 0), n = points.length;
    this.o = o;
    const P = points.map((p, i) => { const c = ml.MercatorCoordinate.fromLngLat([p.lon, p.lat], 0), k = c.meterInMercatorCoordinateUnits(); return [c.x - o.x, c.y - o.y, (alt[i] + LEVER) * k, sol[i] * k]; });
    const T = new Float32Array(9 * (n - 1)), R = new Float32Array(18 * (n - 1));
    for (let i = 1; i < n; i++) {
      const a = P[i - 1], b = P[i];
      T.set([a[0], a[1], a[2], b[0], b[1], b[2], dist[i - 1], dist[i], classes[i]], 9 * (i - 1));
      if (classes[i] !== SANS_GPS) R.set([a[0], a[1], a[3], b[0], b[1], b[3], a[0], a[1], a[2], a[0], a[1], a[2], b[0], b[1], b[3], b[0], b[1], b[2]], 18 * (i - 1));
    }
    this.donnees = { T, R }; this.n = n - 1;
    if (this.gl) this.envoyer();
  }
  envoyer() {
    const gl = this.gl;
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.bTrait); gl.bufferData(gl.ARRAY_BUFFER, this.donnees.T, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.bRideau); gl.bufferData(gl.ARRAY_BUFFER, this.donnees.R, gl.STATIC_DRAW);
  }
  placer(p) {
    const c = ml.MercatorCoordinate.fromLngLat([p.lon, p.lat], 0), k = c.meterInMercatorCoordinateUnits();
    this.avion = { p: [c.x - this.o.x, c.y - this.o.y, (p.alt + LEVER) * k], sol: p.sol * k, k, cap: p.cap ?? this.avion?.cap ?? 0, roulis: p.roulis ?? 0, tangage: p.tangage ?? 0 };
  }
  render(gl, args) {
    if (!this.n) return;
    const M = args.defaultProjectionData.mainMatrix, o = this.o, m = Float32Array.from(M);
    for (let i = 0; i < 4; i++) m[12 + i] = M[i] * o.x + M[4 + i] * o.y + M[12 + i];
    const cv = this.map.getCanvas(), ecran = [cv.clientWidth, cv.clientHeight];
    const parMetre = (512 * 2 ** this.map.getZoom() * ml.MercatorCoordinate.fromLngLat(this.map.getCenter(), 0).meterInMercatorCoordinateUnits());
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.disable(gl.CULL_FACE); gl.disable(gl.STENCIL_TEST);
    gl.depthMask(false);
    const commun = (q) => { gl.useProgram(q.p); gl.uniformMatrix4fv(q.u.m, false, m); gl.uniform1f(q.u.haut, this.haut); if (q.u.ecran) gl.uniform2fv(q.u.ecran, ecran); };
    commun(this.rideau);
    const q = this.pres ? RIDEAU.opacitePres : RIDEAU.opacite; gl.uniform4fv(this.rideau.u.couleur, [...rvb(this.pres ? RIDEAU.couleurPres : RIDEAU.couleur).map((x) => x * q), q]);
    gl.bindVertexArray(this.vaoRideau); gl.drawArrays(gl.TRIANGLES, 0, 6 * this.n);
    commun(this.trait); gl.uniform1f(this.trait.u.parMetre, parMetre);
    // Aucun trait n'écrit la profondeur : ses bords adoucis masqueraient le segment voisin.
    const passe = (vao, n, lisere, larg = 1) => {
      gl.uniform1fv(this.trait.u.largeurs, CLASSES.map((c) => larg * (lisere ? c.largeurLisere : c.largeur)));
      gl.uniform3fv(this.trait.u.couleurs, CLASSES.flatMap((c) => rvb(lisere ? c.lisere : c.couleur)));
      gl.uniform2fv(this.trait.u.tirets, CLASSES.flatMap((c) => (lisere || !c.tirets ? [0, 0] : c.tirets)));
      gl.uniform1f(this.trait.u.biais, lisere ? 0.0003 : 0.0004);
      gl.bindVertexArray(vao); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
    };
    passe(this.vaoTrait, this.n, true); passe(this.vaoTrait, this.n, false);
    const A = this.avion;
    if (A && !this.pres) {
      gl.bindVertexArray(null); gl.bindBuffer(gl.ARRAY_BUFFER, this.bTige);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([A.p[0], A.p[1], A.sol, ...A.p, 0, 0, REEL]), gl.DYNAMIC_DRAW);
      passe(this.vaoTige, 1, true, 0.6); passe(this.vaoTige, 1, false, 0.6);
    }
    if (A && !this.cache) this.dessinerAvion(gl, M, A, ecran);
    gl.bindVertexArray(null); gl.depthMask(true);
  }
  dessinerAvion(gl, M, A, ecran) {
    const X = this.o.x + A.p[0], Y = this.o.y + A.p[1], Z = A.p[2] * this.haut;
    const P = [0, 1, 2, 3].map((i) => M[i] * X + M[4 + i] * Y + M[8 + i] * Z + M[12 + i]);
    if (P[3] <= 0) return;
    // Pixels par mètre à la distance de l'avion : de loin, il est grossi pour rester visible.
    const parMetre = Math.max(...[0, 4, 8].map((c) => Math.hypot(M[c] * ecran[0], M[c + 1] * ecran[1]))) * A.k / 2 / P[3];
    const e = Math.max(2.2, Math.min(56, ecran[0] * 0.12) / (ENVERGURE * parMetre)), B = axes(A.cap, A.tangage, A.roulis), m = new Float32Array(16);
    [B.droite, B.avant, B.haut].forEach((v, c) => { for (let i = 0; i < 4; i++) m[4 * c + i] = (M[i] * v[0] - M[4 + i] * v[1] + M[8 + i] * v[2]) * A.k * e; });
    m.set(P, 12);
    const q = this.corps, { nombre, debutHelice } = this.maille;
    gl.useProgram(q.p); gl.uniformMatrix4fv(q.u.m, false, m); gl.uniformMatrix3fv(q.u.rot, false, [...B.droite, ...B.avant, ...B.haut]);
    gl.uniform3fv(q.u.couleurs, [AVION.corps, AVION.aile, AVION.verriere, AVION.sombre, AVION.helice].flatMap(rvb)); gl.uniform3fv(q.u.bande, rvb(AVION.bande)); gl.uniform3fv(q.u.contour, rvb(AVION.contour));
    // Tranche de profondeur réservée : l'avion passe devant le relief et la trace (sinon on le perd derrière une crête), mais ses faces se cachent entre elles.
    gl.bindVertexArray(this.vaoCorps); gl.depthMask(true); gl.enable(gl.DEPTH_TEST); gl.depthRange(0, 0.01); gl.depthFunc(gl.ALWAYS);
    gl.clearDepth(1); gl.clear(gl.DEPTH_BUFFER_BIT); gl.depthFunc(gl.LEQUAL);
    gl.enable(gl.CULL_FACE); gl.cullFace(gl.FRONT); gl.uniform1i(q.u.plat, 1); gl.uniform1f(q.u.gonfle, 1.2 / (parMetre * e)); gl.drawArrays(gl.TRIANGLES, 0, debutHelice);
    gl.disable(gl.CULL_FACE); gl.uniform1i(q.u.plat, 0); gl.uniform1f(q.u.gonfle, 0); gl.drawArrays(gl.TRIANGLES, 0, nombre);
    gl.depthRange(0, 1);
  }
}

// --- Caméras qui tiennent l'avion ---
// Position de la caméra autour de l'avion : azimut depuis l'arrière (degrés), site au-dessus de l'horizon, distance en mètres, champ vertical.
const MODES = {
  poursuite: { azimut: 22, site: 12, distance: 78, champ: 42, vise: 6 },
  orbite: { azimut: 60, site: 16, distance: 130, champ: 42, vise: 0, tour: 7 },
  cockpit: { azimut: 0, site: 0, distance: 0, champ: 58, vise: 0 },
};
const RAD = Math.PI / 180, DUREE = 0.9; // s : passage d'une caméra à l'autre
const borner = (x, a, b) => Math.max(a, Math.min(b, x));

function creerCamera(map, trace) {
  let mode = null, A = null, haut = 1, cap = null, roulis = 0, az = 0, site = 0, zoom = 1, passage = null, boucle = 0, dernier = 0, geste = null, tenu = 0;
  const calme = matchMedia('(prefers-reduced-motion: reduce)');
  const vers = (p, [x, y]) => [p.lon + x / R_TERRE / RAD / Math.cos(p.lat * RAD), p.lat + y / R_TERRE / RAD];
  // Vecteurs est, nord, haut en mètres depuis l'avion : œil et point visé.
  function voulue() {
    const m = MODES[mode];
    if (mode === 'cockpit') {
      const c = (cap + az) * RAD, t = borner((A.tangage ?? 0) * 0.6 - 4 + site, -60, 40) * RAD;
      return { oeil: [0, 0, 2], vise: [Math.sin(c) * Math.cos(t) * 600, Math.cos(c) * Math.cos(t) * 600, 2 + Math.sin(t) * 600], roulis: Math.abs(az) < 90 ? roulis * Math.cos(az * RAD) : 0, champ: m.champ };
    }
    const c = (cap + 180 + m.azimut + az) * RAD, s = borner(m.site + site, -10, 85) * RAD, d = m.distance * zoom;
    return { oeil: [Math.sin(c) * Math.cos(s) * d, Math.cos(c) * Math.cos(s) * d, Math.sin(s) * d], vise: [0, 0, m.vise * zoom], roulis: 0, champ: m.champ };
  }
  // Caméra actuelle de la carte, dans le même repère, pour partir de là.
  function actuelle() {
    const c = map.getCenter(), h = map.getContainer().clientHeight, champ = map.getVerticalFieldOfView(), p = map.getPitch() * RAD, b = map.getBearing() * RAD;
    const parMetre = 512 * 2 ** map.getZoom() / (2 * Math.PI * R_TERRE * Math.cos(c.lat * RAD)), d = 0.5 * h / Math.tan(champ * RAD / 2) / parMetre;
    const x = (c.lng - A.lon) * RAD * Math.cos(A.lat * RAD) * R_TERRE, y = (c.lat - A.lat) * RAD * R_TERRE, z = map.getCenterElevation() - A.alt * haut;
    return { vise: [x, y, z], oeil: [x - Math.sin(b) * Math.sin(p) * d, y - Math.cos(b) * Math.sin(p) * d, z + Math.cos(p) * d], roulis: map.getRoll(), champ };
  }
  function poser() {
    let v = voulue();
    if (passage) {
      const x = passage.t, k = x * x * (3 - 2 * x), l = (a, b) => a + (b - a) * k, L = (a, b) => a.map((q, i) => l(q, b[i])), u = passage.de;
      v = { oeil: L(u.oeil, v.oeil), vise: L(u.vise, v.vise), roulis: l(u.roulis, v.roulis), champ: l(u.champ, v.champ) };
    }
    const alt = A.alt * haut + 4, P = vers(A, v.oeil), sol = map.queryTerrainElevation(P);
    // Jamais sous le relief.
    const z = Math.max(alt + v.oeil[2], (sol ?? -500) + 6);
    if (Math.abs(map.getVerticalFieldOfView() - v.champ) > 0.05) map.setVerticalFieldOfView(v.champ);
    map.jumpTo({ ...map.calculateCameraOptionsFromTo(P, z, vers(A, v.vise), alt + v.vise[2]), roll: v.roulis });
  }
  function image(t) {
    boucle = 0; if (!mode) return;
    const dt = Math.min(0.1, (t - dernier) / 1000); dernier = t;
    if (passage && (passage.t += dt / DUREE) >= 1) passage = null;
    if (MODES[mode].tour && !geste && !calme.matches && t > tenu) az += MODES[mode].tour * dt;
    poser(); suite();
  }
  function suite() { if (!boucle && mode && (passage || (MODES[mode].tour && !calme.matches))) boucle = requestAnimationFrame(image); }
  // Gestes : un doigt tourne autour de l'avion, deux doigts ou la molette règlent la distance.
  const cv = map.getCanvasContainer(), doigts = new Map(), regler = (f) => { zoom = borner(zoom * f, 0.35, 12); poser(); };
  const ecart = () => { const [a, b] = [...doigts.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
  cv.addEventListener('pointerdown', (e) => { if (!mode || e.target.closest?.('button, a')) return; doigts.set(e.pointerId, { x: e.clientX, y: e.clientY }); geste = doigts.size > 1 ? ecart() : 1; cv.setPointerCapture?.(e.pointerId); });
  cv.addEventListener('pointermove', (e) => {
    const d = doigts.get(e.pointerId); if (!mode || !d) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y; d.x = e.clientX; d.y = e.clientY;
    if (doigts.size > 1) { const n = ecart(); if (n > 0) regler(geste / n); geste = n; return; }
    const sens = mode === 'cockpit' ? -0.12 : 0.3; az += dx * sens; site = borner(site + dy * (mode === 'cockpit' ? 0.12 : 0.25), -60, 75); poser();
  });
  const fin = (e) => { if (!doigts.delete(e.pointerId)) return; geste = doigts.size ? 1 : null; tenu = performance.now() + 2500; suite(); };
  cv.addEventListener('pointerup', fin); cv.addEventListener('pointercancel', fin);
  cv.addEventListener('wheel', (e) => { if (!mode || mode === 'cockpit') return; e.preventDefault(); regler(Math.exp(borner(e.deltaY, -60, 60) * 0.004)); }, { passive: false });
  const gestes = (oui) => { for (const g of ['dragPan', 'dragRotate', 'scrollZoom', 'touchZoomRotate', 'touchPitch', 'doubleClickZoom', 'keyboard', 'boxZoom']) map[g][oui ? 'enable' : 'disable'](); };
  return {
    avion(p, dt, h) {
      A = p; haut = h; const but = p.cap ?? cap ?? 0;
      cap = cap === null || !dt ? but : cap + ecartAngle(cap, but) * (1 - Math.exp(-dt * 2.2));
      roulis = dt ? roulis + ((p.roulis ?? 0) - roulis) * (1 - Math.exp(-dt * 4)) : p.roulis ?? 0;
      if (mode) poser();
    },
    prendre(m, p, h) {
      if (p) { A = p; cap = p.cap ?? cap; } haut = h; cap ??= map.getBearing();
      if (!A) return;
      const de = actuelle();
      if (!mode) { gestes(false); map.setCenterClampedToGround(false); map.setMaxPitch(130); cv.style.touchAction = 'none'; }
      mode = m; az = site = 0; zoom = 1; roulis = A.roulis ?? 0; trace.pres = true; trace.cache = m === 'cockpit';
      passage = calme.matches ? null : { t: 0, de }; dernier = performance.now(); poser(); suite();
    },
    // Rend la main à la carte. Vrai si une caméra tenait l'avion.
    lacher() {
      if (!mode) return false;
      mode = null; passage = null; doigts.clear(); geste = null; trace.pres = trace.cache = false;
      gestes(true); cv.style.touchAction = ''; map.setVerticalFieldOfView(36.87); map.setCenterClampedToGround(true); map.setMaxPitch(80);
      return true;
    },
  };
}

// surErreurFond() : appelé une fois si le fond choisi ne se charge pas. Lève une erreur sans WebGL 2.
export function creerVue(conteneur, { surErreurFond } = {}) {
  const map = new ml.Map({ container: conteneur, style: style(), center: [2.5, 46.5], zoom: 5, pitch: 55, maxPitch: 80, maxTileCacheZoomLevels: 8, attributionControl: false, canvasContextAttributes: { antialias: true, contextType: 'webgl2' }, locale: { 'AttributionControl.ToggleAttribution': 'Afficher les crédits', 'Map.Title': 'Carte 3D' } });
  map.addControl(new ml.AttributionControl({ compact: true }), 'bottom-right');
  const trace = new CoucheTrace(), marques = [];
  const suivie = creerCamera(map, trace);
  let camera = 'libre', exageration = 1, emprise = null, prete = false, attente = [], echecs = 0, pose = null;
  const quandPrete = (f) => (prete ? f() : attente.push(f));
  map.on('load', () => {
    // Crédits repliés au départ : dépliés, ils couvrent la légende sur iPhone.
    const credits = conteneur.querySelector('.maplibregl-ctrl-attrib'); credits?.classList.remove('maplibregl-compact-show'); credits?.removeAttribute('open');
    // Photo plus nette à moyenne distance en vue rasante, sans charger des centaines de tuiles.
    for (const k of Object.keys(FONDS)) map.setSourceTileLodParams(6.5, 3.5, k);
    map.addLayer(trace); map.setTerrain({ source: 'relief', exaggeration: exageration });
    prete = true; attente.forEach((f) => f()); attente = [];
  });
  map.on('error', (e) => { if (e.sourceId && e.sourceId in FONDS && ++echecs === 4) surErreurFond?.(); });
  map.on('click', (e) => pose?.({ lat: e.lngLat.lat, lon: e.lngLat.lng }));
  const ligne = (L) => ({ type: 'FeatureCollection', features: L.length > 1 ? [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: L.map((p) => [p.lon, p.lat]) } }] : [] });

  const api = {
    map,
    montrer(points, alt, sol, dist, classes) {
      emprise = points.reduce((b, p) => b.extend([p.lon, p.lat]), new ml.LngLatBounds());
      trace.definir(points, alt, sol, dist, classes); trace.avion = null;
      quandPrete(() => { map.getSource('ombre').setData(ligne(points)); map.triggerRepaint(); });
    },
    route(points) {
      marques.splice(0).forEach((m) => m.remove());
      const vus = new Set();
      for (const p of points) {
        const k = `${p.lat.toFixed(3)} ${p.lon.toFixed(3)}`;
        if (!p.name || vus.has(k)) continue;
        vus.add(k);
        const e = document.createElement('span'); e.textContent = p.name; e.className = 'etiquette-carte';
        Object.assign(e.style, { color: ETIQUETTE.texte, font: `700 ${ETIQUETTE.taille}px/1.2 inherit`, fontSize: `${ETIQUETTE.taille}px`, fontWeight: 700, pointerEvents: 'none', whiteSpace: 'nowrap',
          textShadow: [[1, 1], [1, -1], [-1, 1], [-1, -1], [0, 2], [0, -2], [2, 0], [-2, 0]].map(([x, y]) => `${x}px ${y}px 0 ${ETIQUETTE.halo}`).join() });
        marques.push(new ml.Marker({ element: e, anchor: 'bottom', offset: [0, -6], opacityWhenCovered: '0.35' }).setLngLat([p.lon, p.lat]).addTo(map));
      }
      quandPrete(() => map.getSource('prevu').setData(ligne(points)));
    },
    // p : { lat, lon, alt, sol, cap, roulis, tangage } ; dt : secondes réelles depuis l'image précédente (0 = saut).
    placer(p, dt = 0) {
      trace.placer(p); suivie.avion(p, dt, exageration);
      if (camera === 'dessus' && !map.getBounds().contains([p.lon, p.lat])) map.jumpTo({ center: [p.lon, p.lat] });
      map.triggerRepaint();
    },
    // 'poursuite', 'cockpit', 'orbite' : la caméra tient l'avion, le doigt tourne autour, la molette ou le pincement règle la distance.
    // 'libre' et 'dessus' : la carte se déplace normalement.
    camera(c, p) {
      if (c === 'suivi') c = 'poursuite';
      const avant = camera; camera = c;
      if (p) trace.placer(p);
      if (MODES[c]) { map.stop(); suivie.prendre(c, p, exageration); return; }
      const etait = suivie.lacher(), centre = etait && p ? { center: [p.lon, p.lat], zoom: Math.min(13.5, map.getZoom()) } : {};
      if (etait) map.jumpTo({ pitch: Math.min(75, map.getPitch()), roll: 0, ...centre });
      if (c === 'dessus') map.easeTo({ pitch: 0, bearing: 0, duration: 600, ...centre });
      else if (etait || map.getPitch() < 10 || avant === 'dessus') map.easeTo({ pitch: 55, duration: 600, ...centre });
    },
    cadrer(anime = true) {
      if (!emprise || MODES[camera]) return;
      const plat = camera === 'dessus', c = map.cameraForBounds(emprise, { padding: Math.min(60, map.getCanvas().clientWidth * 0.1), bearing: 0, maxZoom: 14 });
      // Le cadrage est calculé à plat : en vue inclinée, on recule un peu.
      if (c) map.easeTo({ center: c.center, zoom: c.zoom - (plat ? 0 : 0.35), pitch: plat ? 0 : 50, bearing: 0, duration: anime ? 800 : 0 });
    },
    fond(nom) {
      echecs = 0;
      quandPrete(() => { for (const k of Object.keys(FONDS)) for (const c of [k, `${k}-loin`]) map.setLayoutProperty(c, 'visibility', k === nom ? 'visible' : 'none');
        map.setPaintProperty('fond', 'background-color', nom === 'photo' ? CIEL.solPhoto : RELIEF.fond); map.setLayoutProperty('ombrage', 'visibility', nom in FONDS ? 'none' : 'visible'); });
    },
    exagerer(x) { exageration = x; trace.haut = x; quandPrete(() => map.setTerrain({ source: 'relief', exaggeration: x })); },
    poser(f) { pose = f; map.getCanvas().style.cursor = f ? 'crosshair' : ''; },
  };
  return api;
}
