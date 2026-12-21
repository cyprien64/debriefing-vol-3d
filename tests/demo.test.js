import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { volDemo } from '../js/demo.js';
import { analyser } from '../js/analyse.js';

test('Vol de démonstration : toutes les rubriques sont remplies', () => {
  const { track, plan } = volDemo(), { airfields } = JSON.parse(readFileSync(new URL('../data/terrains.json', import.meta.url)));
  // Relief plat autour de chaque terrain ; ailleurs, inconnu.
  const sol = (p) => (Math.abs(p.lon - 3.7451) < 0.08 ? 563 : Math.abs(p.lon - 3.2675) < 0.08 ? 378 : null);
  const r = analyser(track, plan, { airfields, ground: track.points.map(sol) });
  assert.ok(r.legs.every((l) => !l.missed && l.altMaxDev !== null), JSON.stringify(r.legs)); assert.ok(r.wind.ok, r.wind.reason);
  assert.ok(Math.abs(r.wind.speed - Math.hypot(6.5, 2.4)) < 2 * r.wind.sigma + 0.3, `${r.wind.speed} ± ${r.wind.sigma}`);
  assert.deepEqual(r.arrivals.map((a) => a.kind), ['toucher', 'atterrissage']);
  for (const a of r.arrivals) assert.ok(a.airfield && a.side === 'gauche' && a.finalSlopeDeg > 2 && a.finalSlopeDeg < 6 && Math.abs(a.finalOffsetMax) < 200, JSON.stringify(a));
  assert.equal(r.highlights.length, 5);
  // Le circuit ne doit pas passer pour une erreur de navigation.
  const x = r.highlights.find((h) => h.kind === 'ecartRoute');
  assert.equal(x.leg, 1); assert.ok([r.arrivals[0].index, r.summary.iStart].every((i) => Math.abs(r.series.t[i] - r.series.t[x.index]) > 180));
  assert.ok(r.legs[2].includesCircuit && !r.highlights.some((h) => h.kind === 'ecartTemps')); assert.equal(r.highlights.find((h) => h.kind === 'finale').arrival >= 0, true);
});
