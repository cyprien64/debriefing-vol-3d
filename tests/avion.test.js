import test from 'node:test';
import assert from 'node:assert/strict';
import { axes, maillage, ENVERGURE } from '../js/avion.js';
import { attitudes } from '../js/attitude.js';
import { calculerSeries } from '../js/analyse.js';
import { volDemo } from '../js/demo.js';
import { distance } from '../js/geo.js';
import { voler, avancer } from './fabrique.js';
const pres = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) <= e, `${a} ≠ ${b}`);

test('Axes : cap à l\'est, inclinaison à droite, nez haut', () => {
  const e = axes(90); pres(e.avant[0], 1); pres(e.droite[1], -1); pres(e.haut[2], 1);
  assert.ok(axes(0, 0, 30).droite[2] < -0.49); assert.ok(axes(0, 10, 0).avant[2] > 0.17);
});
test('Maillage : fini, symétrique, à la bonne envergure', () => {
  const { sommets: S, nombre, debutHelice } = maillage(), X = Array.from({ length: nombre }, (_, i) => S[7 * i]);
  assert.ok(S.every(Number.isFinite)); assert.equal(S.length, 7 * nombre); assert.ok(debutHelice < nombre);
  pres(Math.max(...X) - Math.min(...X), ENVERGURE, 1e-5); pres(Math.max(...X), -Math.min(...X), 1e-5);
});
test('Inclinaison estimée : un virage à droite de 3°/s à 45 m/s donne environ 13,5°', () => {
  const D = { lat: 47, lon: -1 }, R = 45 / (3 * Math.PI / 180), P = Array.from({ length: 80 }, (_, t) => { const a = t * 3 * Math.PI / 180; return { t, alt: 500, ...avancer(D, R - R * Math.cos(a), R * Math.sin(a)) }; });
  const a = attitudes(calculerSeries(P)); pres(a.roulis[40], 13.5, 0.6); pres(a.tangage[40], 0, 0.1);
  assert.equal(attitudes(calculerSeries(P.map((p) => ({ ...p, t: null })))).roulis[40], null);
});
test('Au roulage, l\'avion est à plat ; en montée, le nez est haut', () => {
  const D = { lat: 47, lon: -1 }, a = attitudes(calculerSeries(voler({ depart: D, cibles: [{ ...avancer(D, 0, 9000), h: 600 }] })));
  assert.equal(a.roulis[5], 0); assert.ok(a.tangage[90] > 2);
});
test('Vol inventé : pas de coude sec', () => {
  const P = volDemo().track.points, s = calculerSeries(P), r = attitudes(s).roulis;
  assert.ok(Math.max(...r.map((x) => Math.abs(x ?? 0))) < 40);
  // D'une seconde à l'autre, la vitesse verticale ne saute pas.
  for (let i = 2; i < P.length; i++) assert.ok(Math.abs(P[i].alt - 2 * P[i - 1].alt + P[i - 2].alt) < 1.2, `point ${i}`);
  assert.ok(P.every((p, i) => !i || distance(P[i - 1], p) < 70));
});
