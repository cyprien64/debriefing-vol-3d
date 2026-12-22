import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import { analyser, estimerVent, calculerSeries, trouverVols, RAISONS } from '../js/analyse.js';
import { lireFichier } from '../js/trace.js';
import { parRapportALaBranche, ecartAngle } from '../js/geo.js';
import { constat, branche, VENT_RAISONS } from '../js/textes.js';
import { altitudesSol, versTuile, lirePng } from '../js/relief.js';
import { voler, avancer, enGpx, enTrace } from './fabrique.js';
const pres = (a, b, e, m = '') => assert.ok(a !== null && Math.abs(a - b) <= e, `${m} ${a} ≠ ${b} ± ${e}`);
const D = { lat: 47, lon: -1 };
const en = (x, y, o) => ({ ...avancer(D, x, y), ...o });
const plan = (...p) => ({ name: 'essai', points: p.map(([name, x, y]) => ({ name, ...avancer(D, x, y) })), altitude: null, groundSpeed: null });
const estimerVentDe = (pts) => { const s = calculerSeries(pts); return estimerVent(s, trouverVols(s)); };
const NAV = plan(['DEP', 0, 0], ['NORD', 0, 30000], ['EST', 30000, 30000], ['DEP', 0, 0]);
const vol = (o = {}) => voler({ depart: D, vent: { x: 7, y: 0 }, bruit: 2, cibles: [en(0, 30000, { h: 500 }), en(30000, 30000, { h: 500 }), en(3000, 3000, { h: 500 }), en(0, 0, { h: 0, pente: true })], ...o });

test('Écart de route : positif à droite', () => {
  const r = parRapportALaBranche(en(1000, 5000), D, en(0, 20000));
  pres(r.travers, 1000, 5); pres(r.avance, 5000, 5);
});
test('Nav complète, depuis un GPX', () => {
  const f = lireFichier(enGpx(vol(), NAV.points), 'nav.gpx');
  const r = analyser(f.track, { ...f.plan, altitude: 580, groundSpeed: 45 });
  assert.equal(r.summary.flights.length, 1); assert.equal(r.legs.length, 3);
  assert.ok(r.legs.every((l) => !l.missed && l.iStart < l.iEnd && l.xtkMaxIndex >= l.iStart && Math.abs(l.xtkMax) < 900));
  pres(r.legs[1].gs, 52, 1.5, 'vent arrière'); pres(r.legs[1].altMeanDev, -30, 2); pres(r.legs[0].plannedDuration, 30000 / 45, 1);
  assert.ok(r.wind.ok && r.wind.sigma > 0); assert.ok(Math.abs(r.wind.speed - 7) < 2 * r.wind.sigma + 0.3, `${r.wind.speed} ± ${r.wind.sigma}`);
  assert.equal(r.arrivals.length, 1); assert.equal(r.arrivals[0].kind, 'atterrissage');
  assert.ok(r.highlights.length >= 3 && r.highlights.length <= 5);
  for (const h of r.highlights) assert.ok(constat(h, r), h.kind);
  assert.ok(r.series.xtk[r.legs[1].iStart + 5] !== null && r.series.xtk[3] === null);
});
test('Décalage volontaire à droite de la route', () => {
  const pts = voler({ depart: D, cibles: [en(2000, 10000, { h: 400 }), en(2000, 30000, { h: 400 }), en(0, 40000, { h: 0, pente: true })] });
  const l = analyser(enTrace(pts), plan(['A', 0, 0], ['B', 0, 40000])).legs[0];
  pres(l.xtkMax, 2000, 80); assert.ok(l.xtkMean > 1000); assert.equal(l.altReason, 'sans-valeur-prevue'); assert.equal(l.altMeanDev, null);
});
test('Vent connu retrouvé dans l\'erreur annoncée, sur 24 directions', () => {
  const c = [[0, 8000], [8000, 8000], [8000, -8000], [-8000, -8000], [-8000, 8000], [0, 9000], [0, 500]].map(([x, y]) => en(x, y, { h: 400 }));
  let dedans = 0;
  for (let k = 0; k < 24; k++) {
    const a = (k * Math.PI) / 12, w = { x: 8 * Math.sin(a), y: 8 * Math.cos(a) };
    const v = analyser(enTrace(voler({ depart: D, vent: w, bruit: 3, cibles: [...c, en(0, 0, { h: 0, pente: true })] }))).wind;
    assert.ok(v.ok, v.reason);
    const d = ((v.dirFrom + 180) * Math.PI) / 180, e = Math.hypot(v.speed * Math.sin(d) - w.x, v.speed * Math.cos(d) - w.y);
    assert.ok(e < 3 * v.sigma, `${k} : ${e} > 3 × ${v.sigma}`); if (e < 2 * v.sigma) dedans++;
    pres(ecartAngle(v.dirFrom, k * 15 + 180), 0, 12);
  }
  assert.ok(dedans >= 22, String(dedans));
});
test('Vent : la marge contient le vrai vent même si la vitesse air varie de 2,5 kt', () => {
  let g = 7; const u = () => (g = (g * 16807) % 2147483647) / 2147483647, gauss = () => Math.sqrt(-2 * Math.log(u())) * Math.cos(2 * Math.PI * u());
  const formes = { triangle: [[0, 16000], [14000, 8000], [1500, 500]], carre: [[0, 14000], [14000, 14000], [14000, 0], [1500, 0]], quelconque: [[4000, 15000], [18000, 10000], [9000, -9000], [1500, 0]] };
  for (const [nom, F] of Object.entries(formes)) {
    let ok = 0, dedans = 0;
    for (let k = 0; k < 100; k++) {
      const a = 2 * Math.PI * u(), w = { x: 6 * Math.sin(a), y: 6 * Math.cos(a) }, tas = () => 45 + gauss() * 1.286;
      const v = estimerVentDe(voler({ depart: D, vent: w, bruit: 2, vz: 6, cibles: [...F.map(([x, y]) => en(x, y, { h: 400, tas: tas() })), en(0, 0, { h: 0, pente: true })] }));
      if (!v.ok) continue;
      const d = ((v.dirFrom + 180) * Math.PI) / 180; ok++;
      if (Math.hypot(v.speed * Math.sin(d) - w.x, v.speed * Math.cos(d) - w.y) <= v.sigma) dedans++;
    }
    assert.ok(ok >= 60, `${nom} : ${ok} estimations`); assert.ok(dedans / ok >= 2 / 3, `${nom} : ${dedans} sur ${ok}`);
  }
});
test('Arrivée par fort vent de face : le vol n\'est pas coupé en finale', () => {
  const pts = voler({ depart: D, tas: 40, vent: { x: 0, y: -12.9 }, bruit: 1, cibles: [en(0, 5000, { h: 400 }), en(-1500, 5000, { h: 300 }), en(-1500, -3000, { h: 300 }), en(0, -3200, { h: 170, tas: 30 }), en(0, 0, { h: 0, pente: true, tas: 25.7, tol: 30 })] });
  const r = analyser(enTrace(pts));
  assert.equal(r.summary.flights.length, 1); assert.equal(r.arrivals.length, 1); assert.equal(r.arrivals[0].kind, 'atterrissage'); assert.ok(r.arrivals[0].finalSlopeDeg !== null);
});
test('Escale : le temps au sol ne compte pas dans la branche', () => {
  const B = avancer(D, 0, 30000), un = voler({ depart: D, cibles: [en(0, 15000, { h: 400 }), { ...B, h: 0, pente: true }] });
  const arret = Array.from({ length: 360 }, (_, i) => ({ ...un.at(-1), t: un.at(-1).t + 10 * (i + 1) }));
  const deux = voler({ depart: B, t0: arret.at(-1).t + 10, cibles: [en(15000, 30000, { h: 400 }), en(30000, 30000, { h: 0, pente: true })] });
  const r = analyser(enTrace([...un, ...arret, ...deux]), plan(['A', 0, 0], ['B', 0, 30000], ['C', 30000, 30000]));
  assert.equal(r.summary.flights.length, 2); for (const l of r.legs) { pres(l.duration, 667, 40); pres(l.gs, 45, 2); }
});
test('Point manqué : c\'est lui qui est nommé, même le premier', () => {
  const r = analyser(enTrace(vol()), plan(['LOIN', -40000, 0], ['NORD', 0, 30000], ['EST', 30000, 30000]));
  assert.deepEqual(r.legs[0].missedNames, ['LOIN']); assert.equal(r.highlights[0].name, 'LOIN'); assert.ok(!r.legs[1].missed);
  assert.match(branche(r.legs[0], 1).temps, /LOIN/); assert.match(Object.values(constat(r.highlights[0], r)).join(), /LOIN/);
});
test('Altitude sous le relief : avertissement, pas de hauteur affichée', () => {
  const pts = vol(), r = analyser(enTrace(pts), null, { ground: pts.map(() => 700), calerAltitude: false });
  assert.equal(r.warnings[0].code, 'altitudeIncoherente'); assert.ok(!r.highlights.some((h) => h.kind === 'passageBas'));
});
test('Vent : ligne droite et aller-retour refusés', () => {
  const droite = voler({ depart: D, cibles: [en(0, 30000, { h: 400 }), en(0, 40000, { h: 0, pente: true })] });
  const ar = voler({ depart: D, vent: { x: 3, y: 5 }, bruit: 3, cibles: [en(0, 30000, { h: 400 }), en(0, 3000, { h: 400 }), en(0, 0, { h: 0, pente: true })] });
  for (const p of [droite, ar]) { const v = analyser(enTrace(p)).wind; assert.ok(VENT_RAISONS[v.reason]); assert.equal(v.reason, 'caps', JSON.stringify(v)); assert.equal(v.speed, null); }
});
const TOUR = [en(0, 2500, { h: 300 }), en(-1500, 2500, { h: 300 }), en(-1500, -2500, { h: 300 }), en(0, -2500, { h: 200 }), en(0, 0, { h: 0, pente: true, tol: 50 })];
const tours = (o = {}) => voler({ depart: D, tas: 35, bruit: 1, vz: 4, cibles: [...TOUR, en(0, 400, { h: 0 }), ...TOUR], ...o });
test('Deux tours de piste main gauche, dont un touché', () => {
  const r = analyser(enTrace(tours()));
  assert.deepEqual(r.arrivals.map((a) => a.kind), ['toucher', 'atterrissage']);
  for (const a of r.arrivals) {
    assert.equal(a.side, 'gauche'); pres(a.downwindHeight, 300, 10); pres(a.downwindSpacing, 1500, 120);
    assert.ok(a.finalSlopeDeg > 2 && a.finalSlopeDeg < 8, String(a.finalSlopeDeg)); assert.ok(Math.abs(a.finalOffsetMax) < 250, String(a.finalOffsetMax));
    assert.ok(a.downwindStart < a.downwindEnd && a.downwindEnd < a.finalStart && a.finalStart < a.finalEnd && a.finalEnd <= a.index);
  }
});
test('Terrain et piste reconnus', () => {
  const a = avancer(D, 0, -300), b = avancer(D, 0, 700);
  const T = [['XXXX', 'Terrain inventé', D.lat, D.lon, [['36', '18', a.lat, a.lon, b.lat, b.lon, 0]]]];
  const r = analyser(enTrace(tours()), null, { airfields: T });
  assert.equal(r.arrivals[1].runway, '36'); assert.equal(r.summary.departure, 'Terrain inventé');
});
test('Altitude GPS calée sur le relief au départ', () => {
  const pts = vol(), ground = pts.map(() => 95); // relief à 95 m, GPS au sol à 50 m
  const r = analyser(enTrace(pts), null, { ground }); pres(r.altCorrection, 45, 2); pres(r.series.agl[10], 0, 5); assert.ok(r.altCorrected);
  const b = analyser(enTrace(pts), null, { ground, calerAltitude: false }); pres(b.series.agl[10], -45, 5); assert.ok(!b.altCorrected);
});
test('Données manquantes : null et une raison connue', () => {
  const pts = vol();
  const a = analyser(enTrace(pts.map((p) => ({ ...p, alt: null }))), { ...NAV, altitude: 500 });
  assert.equal(a.reasons.arrivals, 'sans-altitude'); assert.equal(a.summary.altMax, null); assert.equal(a.legs[0].altReason, 'sans-altitude'); assert.equal(a.altCorrection, null);
  const h = analyser(enTrace(pts.map((p) => ({ ...p, t: null }))), NAV);
  assert.equal(h.wind.reason, 'heures'); assert.equal(h.summary.duration, null); assert.equal(h.legs[0].duration, null); assert.ok(h.legs[0].xtkMax !== null);
  const sol = analyser(enTrace(pts.slice(0, 25)), NAV);
  assert.equal(sol.summary.reason, 'sans-vol'); assert.ok(sol.legs.every((l) => l.missed));
  for (const x of [a, h, sol]) for (const c of [x.wind.reason, x.reasons.legs, x.reasons.arrivals, x.summary.reason, ...x.legs.flatMap((l) => [l.reason, l.altReason])]) assert.ok(c === null || RAISONS.includes(c), c);
});
test('Trou GPS signalé, point non survolé isolé, trace coupée en vol', () => {
  const pts = vol(), r = analyser(enTrace(pts.filter((_, i) => i < 300 || i > 400)), NAV);
  assert.equal(r.summary.gaps.length, 1); assert.ok(r.legs[0].gap); assert.ok(r.series.gs.every((v) => v === null || v < 70));
  const P = plan(['DEP', 0, 0], ['LOIN', -40000, 0], ['NORD', 0, 30000], ['EST', 30000, 30000], ['DEP', 0, 0]), l = analyser(enTrace(pts), P).legs;
  assert.deepEqual(l.map((x) => x.missed), [true, true, false, false]);
  assert.equal(analyser(enTrace(pts.slice(0, 900))).reasons.arrivals, 'sans-arrivee');
});
test('Trace enregistrée toutes les 40 s : pas de faux trous', () => {
  const r = analyser(enTrace(vol().filter((_, i) => i % 40 === 0)), NAV);
  assert.equal(r.summary.gaps.length, 0); assert.ok(r.legs.every((l) => !l.missed));
});
test('Point le plus bas : une longue montée au-dessus d\'un relief ne compte pas', () => {
  const pts = voler({ depart: D, vz: 1.8, cibles: [en(0, 60000, { h: 1500 }), en(0, 90000, { h: 0, pente: true })] });
  // Crête sous la montée, 400 s après le départ : c'est là que l'avion est le plus près du sol.
  const r = analyser(enTrace(pts), null, { ground: pts.map((_, i) => (i > 380 && i < 420 ? 650 : 50)) }), b = r.highlights.find((h) => h.kind === 'passageBas');
  assert.ok(r.series.agl[400] < 150 && r.series.vs[400] > 1.5);
  assert.ok(b && Math.abs(r.series.vs[b.index]) < 1.5 && b.value > 1400, JSON.stringify(b));
});
test('Relief : interpolation, tuile absente', async () => {
  const data = new Uint8ClampedArray(4 * 65536);
  for (let k = 0; k < 65536; k++) { data[4 * k] = 128; data[4 * k + 1] = k % 256; }
  const [a] = await altitudesSol([D], async () => ({ data, taille: 256 }));
  pres(a, (versTuile(D.lat, D.lon, 12).x % 1) * 256 - 0.5, 0.01);
  assert.deepEqual(await altitudesSol([D], async () => { throw new Error('404'); }), [null]);
});
test('PNG : les cinq filtres', async () => {
  const T = 5, px = Array.from({ length: T * T * 3 }, (_, i) => (i * 37 + (i >> 2) * 11) % 256), lignes = [];
  for (let y = 0; y < T; y++) {
    lignes.push(y);
    for (let x = 0; x < 15; x++) {
      const i = y * 15 + x, a = x > 2 ? px[i - 3] : 0, b = y ? px[i - 15] : 0, c = x > 2 && y ? px[i - 18] : 0;
      const q = [a, b, c].reduce((m, v) => (Math.abs(a + b - c - v) < Math.abs(a + b - c - m) ? v : m), a);
      lignes.push((px[i] - [0, a, b, (a + b) >> 1, q][y] + 256) % 256);
    }
  }
  const bloc = (t, d) => { const n = Buffer.alloc(4); n.writeUInt32BE(d.length); return Buffer.concat([n, Buffer.from(t), d, Buffer.alloc(4)]); };
  const r = await lirePng(new Uint8Array(Buffer.concat([Buffer.alloc(8), bloc('IHDR', Buffer.from([0, 0, 0, T, 0, 0, 0, T, 8, 2, 0, 0, 0])), bloc('IDAT', deflateSync(Buffer.from(lignes)))])));
  assert.deepEqual([...r.data].filter((_, i) => i % 4 < 3), px);
});
test('Quatre heures à 1 Hz analysées en moins de 1,5 s', () => {
  const pts = vol(), gros = [];
  for (let k = 0; gros.length < 14400; k++) gros.push(...pts.map((p) => ({ ...p, t: p.t + k * 7200 })));
  const t = performance.now(); analyser(enTrace(gros), NAV); const d = performance.now() - t;
  assert.ok(d < 1500, `${d} ms`);
});
test('Vol coupé puis repris : le long trou n\'est pas du temps de vol', () => {
  const pts = vol(), n = pts.length, seul = analyser(enTrace(pts)).summary.flightDuration, coupe = pts.slice(0, 900), a = analyser(enTrace(coupe)).summary.flightDuration;
  for (const d of [3 * 86400, 2 * 3600]) {
    const r = analyser(enTrace([...coupe, ...pts.map((p) => ({ ...p, t: p.t + n + d }))]));
    assert.equal(r.summary.flights.length, 2); assert.ok(Math.abs(r.summary.flightDuration - a - seul) < 5, `${r.summary.flightDuration}`);
  }
});
test('Trou de 40 min franchi à vitesse de vol : toujours le même vol', () => {
  const D = { lat: 47, lon: -1 }, pts = voler({ depart: D, bruit: 1, cibles: [{ ...avancer(D, 0, 200000), h: 500 }] }), r = analyser(enTrace(pts.filter((p) => p.t < pts[0].t + 600 || p.t > pts[0].t + 3000)));
  assert.equal(r.summary.gaps.length, 1); assert.equal(r.summary.flights.length, 1);
});
test('Signal perdu plus de 30 min en vol : pas une escale', () => {
  const pts = vol(), k = 400, coupe = [...pts.slice(0, k), ...pts.slice(k).map((p) => ({ ...p, t: p.t + 1920 }))], r = analyser(enTrace(coupe), NAV);
  assert.equal(r.summary.flights.length, 2); assert.ok(r.legs[0].gap); assert.ok(r.legs.every((l) => l.stopDuration === 0), r.legs.map((l) => l.stopDuration).join()); assert.equal(r.legs[0].lostDuration, 1921);
});
test('Longer le terrain à 4 km et 600 m de haut n\'est pas un vent arrière', () => {
  const tour = (x, h) => voler({ depart: D, bruit: 1, cibles: [en(0, 3000, { h: 200 }), en(x, 4000, { h }), en(x, -4000, { h }), en(0, -5000, { h: 250 }), en(0, 0, { h: 0, pente: true })] });
  const pres1 = analyser(enTrace(tour(-1500, 300))).arrivals.at(-1), loin = analyser(enTrace(tour(-4000, 600))).arrivals.at(-1);
  assert.equal(pres1.downwindReason, null); assert.equal(loin.downwindReason, 'sans-circuit');
});
