// Vue 3D : MapLibre (fond, relief) et une couche WebGL pour la trace en altitude, le rideau et l'avion.
import * as ml from '../lib/maplibre/maplibre-gl.mjs';
import { LIGNES, OMBRE_SOL, RIDEAU, POSITION, ETIQUETTE, RELIEF, rvb } from './couleurs.js';
import { URL_RELIEF, ATTRIBUTION_RELIEF } from './relief.js';
import { ecartAngle } from './geo.js';

ml.setWorkerUrl(new URL('../lib/maplibre/maplibre-gl-worker.mjs', import.meta.url).href);

const IGN = '<a href="https://geoservices.ign.fr/">© IGN</a>';
const geopf = (acces, couche, style, matrice) => `https://data.geopf.fr/${acces}SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=${couche}&STYLE=${style}&TILEMATRIXSET=${matrice}&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&FORMAT=image/jpeg`;
// ign_scan_ws : clé publique que l'IGN donne à tout le monde pour ses cartes SCAN.
const FONDS = {
  photo: { tiles: [geopf('wmts?', 'ORTHOIMAGERY.ORTHOPHOTOS', 'normal', 'PM')], maxzoom: 18 },
  oaci: { tiles: [geopf('private/wmts?apikey=ign_scan_ws&', 'GEOGRAPHICALGRIDSYSTEMS.MAPS.SCAN-OACI', 'normal', 'PM_6_11')], minzoom: 6, maxzoom: 11 },
};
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
      ombre: { type: 'geojson', data: vide }, prevu: { type: 'geojson', data: vide },
    },
    layers: [
      { id: 'fond', type: 'background', paint: { 'background-color': RELIEF.fond } },
      { id: 'ombrage', type: 'hillshade', source: 'ombrage', paint: { 'hillshade-exaggeration': 0.6, 'hillshade-shadow-color': RELIEF.ombre, 'hillshade-highlight-color': RELIEF.lumiere, 'hillshade-accent-color': RELIEF.accent } },
      ...Object.keys(FONDS).map((k) => ({ id: k, type: 'raster', source: k, layout: { visibility: 'none' }, paint: { 'raster-fade-duration': 0 } })),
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
const VS_AVION = `#version 300 es
in vec2 coin; uniform vec3 p; uniform mat4 m; uniform float haut, taille; uniform vec2 ecran; out vec2 v;
void main() { v = coin * taille; vec4 P = m * vec4(p.xy, p.z * haut, 1.); gl_Position = vec4(P.xy + v / (ecran * .5) * P.w, P.z - .002 * P.w, P.w); }`;
// Disque avec une silhouette d'avion : fuselage, aile, empennage (distances en fraction du rayon).
const FS_AVION = `#version 300 es
precision highp float;
in vec2 v; uniform float angle, rayon, contour; uniform vec3 fond, bord, avion; out vec4 o;
float boite(vec2 p, vec2 c, vec2 t) { vec2 q = abs(p - c) - t; return max(q.x, q.y); }
void main() {
  float r = length(v), R = rayon + contour;
  if (r > R) discard;
  float s = sin(angle), k = cos(angle);
  vec2 q = vec2(k * v.x - s * v.y, s * v.x + k * v.y) / rayon;
  float d = min(min(boite(q, vec2(0., 0.), vec2(.09, .68)), boite(q, vec2(0., .16), vec2(.68, .13))), boite(q, vec2(0., -.55), vec2(.3, .09)));
  vec3 c = mix(avion, fond, smoothstep(-.04, .04, d));
  c = mix(c, bord, smoothstep(rayon - .5, rayon + .5, r));
  float f = clamp(R - r, 0., 1.);
  o = vec4(c * f, f);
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
  onAdd(map, gl) {
    this.map = map; this.gl = gl;
    this.trait = programme(gl, VS_TRAIT, FS_TRAIT); this.rideau = programme(gl, VS_RIDEAU, FS_RIDEAU); this.disque = programme(gl, VS_AVION, FS_AVION);
    this.coins = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.coins); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, -1, 1, -1, 0, 1, 1, 1]), gl.STATIC_DRAW);
    this.carre = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.carre); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    this.bTrait = gl.createBuffer(); this.bRideau = gl.createBuffer(); this.bTige = gl.createBuffer();
    this.vaoTrait = this.vao(this.trait, this.bTrait); this.vaoTige = this.vao(this.trait, this.bTige);
    this.vaoRideau = gl.createVertexArray(); gl.bindVertexArray(this.vaoRideau); gl.bindBuffer(gl.ARRAY_BUFFER, this.bRideau);
    gl.enableVertexAttribArray(this.rideau.a('p')); gl.vertexAttribPointer(this.rideau.a('p'), 3, gl.FLOAT, false, 0, 0);
    this.vaoDisque = gl.createVertexArray(); gl.bindVertexArray(this.vaoDisque); gl.bindBuffer(gl.ARRAY_BUFFER, this.carre);
    gl.enableVertexAttribArray(this.disque.a('coin')); gl.vertexAttribPointer(this.disque.a('coin'), 2, gl.FLOAT, false, 0, 0);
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
    this.avion = { p: [c.x - this.o.x, c.y - this.o.y, (p.alt + LEVER) * k], sol: p.sol * k, cap: p.cap };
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
    const q = RIDEAU.opacite; gl.uniform4fv(this.rideau.u.couleur, [...rvb(RIDEAU.couleur).map((x) => x * q), q]);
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
    if (A) {
      gl.bindVertexArray(null); gl.bindBuffer(gl.ARRAY_BUFFER, this.bTige);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([A.p[0], A.p[1], A.sol, ...A.p, 0, 0, REEL]), gl.DYNAMIC_DRAW);
      passe(this.vaoTige, 1, true, 0.6); passe(this.vaoTige, 1, false, 0.6);
      // L'avion reste visible derrière une crête : sinon on perd le fil du vol.
      gl.disable(gl.DEPTH_TEST); commun(this.disque);
      const u = this.disque.u; gl.uniform3fv(u.p, A.p); gl.uniform1f(u.taille, POSITION.rayon + POSITION.largeurContour + 1); gl.uniform1f(u.rayon, POSITION.rayon); gl.uniform1f(u.contour, POSITION.largeurContour);
      gl.uniform3fv(u.fond, rvb(POSITION.fond)); gl.uniform3fv(u.bord, rvb(POSITION.contour)); gl.uniform3fv(u.avion, rvb(POSITION.avion));
      gl.uniform1f(u.angle, ((A.cap ?? 0) - this.map.getBearing()) * Math.PI / 180);
      gl.bindVertexArray(this.vaoDisque); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    gl.bindVertexArray(null); gl.depthMask(true);
  }
}

// surErreurFond() : appelé une fois si le fond choisi ne se charge pas. Lève une erreur sans WebGL 2.
export function creerVue(conteneur, { surErreurFond } = {}) {
  const map = new ml.Map({ container: conteneur, style: style(), center: [2.5, 46.5], zoom: 5, pitch: 55, maxPitch: 80, attributionControl: false, canvasContextAttributes: { antialias: true, contextType: 'webgl2' }, locale: { 'AttributionControl.ToggleAttribution': 'Afficher les crédits', 'Map.Title': 'Carte 3D' } });
  map.addControl(new ml.AttributionControl({ compact: true }), 'bottom-right');
  const trace = new CoucheTrace(), marques = [];
  let camera = 'libre', exageration = 1, emprise = null, prete = false, attente = [], echecs = 0, pose = null, cap = null;
  const quandPrete = (f) => (prete ? f() : attente.push(f));
  map.on('load', () => {
    // Crédits repliés au départ : dépliés, ils couvrent la légende sur iPhone.
    const credits = conteneur.querySelector('.maplibregl-ctrl-attrib'); credits?.classList.remove('maplibregl-compact-show'); credits?.removeAttribute('open');
    map.addLayer(trace); map.setTerrain({ source: 'relief', exaggeration: exageration });
    prete = true; attente.forEach((f) => f()); attente = [];
  });
  map.on('error', (e) => { if (e.sourceId && e.sourceId in FONDS && ++echecs === 4) surErreurFond?.(); });
  map.on('click', (e) => pose?.({ lat: e.lngLat.lat, lon: e.lngLat.lng }));
  // Dès que le pilote tourne ou déplace la carte lui-même, la caméra redevient libre.
  let surLibre = null;
  map.on('dragstart', (e) => { if (e.originalEvent && camera === 'suivi') { camera = 'libre'; map.setCenterClampedToGround(true); surLibre?.(); } });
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
    // p : { lat, lon, alt, sol, cap } ; dt : secondes réelles depuis l'image précédente (0 = saut).
    placer(p, dt = 0) {
      trace.placer(p);
      if (camera === 'suivi') {
        const but = p.cap ?? cap ?? map.getBearing();
        cap = cap === null || !dt ? but : cap + ecartAngle(cap, but) * (1 - Math.exp(-dt * 1.5));
        map.jumpTo({ center: [p.lon, p.lat], elevation: p.alt * exageration, bearing: cap });
      } else if (camera === 'dessus' && !map.getBounds().contains([p.lon, p.lat])) map.jumpTo({ center: [p.lon, p.lat] });
      map.triggerRepaint();
    },
    camera(c, p) {
      camera = c; cap = null;
      // En suivi, la caméra vise l'avion à son altitude ; sinon elle vise le sol.
      map.setCenterClampedToGround(c !== 'suivi');
      if (c === 'dessus') map.easeTo({ pitch: 0, bearing: 0, duration: 600 });
      else if (c === 'suivi' && p) { cap = p.cap; map.jumpTo({ center: [p.lon, p.lat], elevation: p.alt * exageration, bearing: p.cap ?? map.getBearing(), pitch: 65, zoom: Math.max(12.5, map.getZoom()) }); }
      else if (map.getPitch() < 10) map.easeTo({ pitch: 55, duration: 600 });
    },
    surLibre(f) { surLibre = f; },
    cadrer(anime = true) {
      if (!emprise) return;
      const plat = camera === 'dessus', c = map.cameraForBounds(emprise, { padding: Math.min(60, map.getCanvas().clientWidth * 0.1), bearing: 0, maxZoom: 14 });
      // Le cadrage est calculé à plat : en vue inclinée, on recule un peu.
      if (c) map.easeTo({ center: c.center, zoom: c.zoom - (plat ? 0 : 0.35), pitch: plat ? 0 : 50, bearing: 0, duration: anime ? 800 : 0 });
    },
    fond(nom) {
      echecs = 0;
      quandPrete(() => { for (const k of Object.keys(FONDS)) map.setLayoutProperty(k, 'visibility', k === nom ? 'visible' : 'none'); });
    },
    exagerer(x) { exageration = x; trace.haut = x; quandPrete(() => map.setTerrain({ source: 'relief', exaggeration: x })); },
    poser(f) { pose = f; map.getCanvas().style.cursor = f ? 'crosshair' : ''; },
  };
  return api;
}
