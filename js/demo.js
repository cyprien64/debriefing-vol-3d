// Vol de démonstration : entièrement inventé, fabriqué par une petite simulation. Aucun vol réel.
import { distance, relevement, R_TERRE, M_PAR_FT, MS_PAR_KT } from './geo.js';

const RAD = Math.PI / 180;
export const avancer = (p, x, y) => ({ lat: p.lat + y / R_TERRE / RAD, lon: p.lon + x / R_TERRE / RAD / Math.cos(p.lat * RAD) });

// Vole de cible en cible ; un point toutes les `pas` secondes. h = hauteur au-dessus de solAlt.
// cibles : [{ lat, lon, h, tol, pente }] ; pente : descente régulière jusqu'à la cible.
export function voler({ depart, cibles, tas = 45, vent = { x: 0, y: 0 }, solAlt = 50, h0 = 0, t0 = Date.UTC(2026, 5, 1, 9) / 1000, pas = 1, bruit = 0, vz = 3 }) {
  let g = 1, p = { ...depart }, h = h0, t = t0;
  const alea = () => { g = (g * 16807) % 2147483647; return (g / 2147483647 - 0.5) * 2 * bruit; };
  const pts = [], noter = () => { const q = avancer(p, alea(), alea()); pts.push({ t, lat: q.lat, lon: q.lon, alt: solAlt + h + alea() }); t += pas; };
  for (let i = 0; i < 30; i++) noter();
  let cap = relevement(p, cibles[0]);
  for (const c of cibles) {
    for (let garde = 0; distance(p, c) > (c.tol ?? 60) && garde < 20000; garde++) {
      // Cap corrigé du vent, virage limité à 6° par seconde.
      const rt = relevement(p, c) * RAD, travers = vent.x * Math.cos(rt) - vent.y * Math.sin(rt);
      const e = ((rt / RAD - Math.asin(travers / tas) / RAD - cap + 540) % 360) - 180, vmax = (c.virage ?? 6) * pas;
      cap += Math.max(-vmax, Math.min(vmax, e));
      const va = c.tas ?? tas;
      p = avancer(p, (va * Math.sin(cap * RAD) + vent.x) * pas, (va * Math.cos(cap * RAD) + vent.y) * pas);
      const v = c.pente ? (c.h - h) / Math.max(1, distance(p, c) / va) : Math.sign(c.h - h) * vz;
      h = Math.abs(c.h - h) < Math.abs(v * pas) ? c.h : h + v * pas;
      noter();
    }
  }
  for (let i = 0; i < 40; i++) noter();
  return pts;
}

// Arrondit les virages et les changements de pente (moyenne pondérée sur quelques secondes), puis ajoute une petite dérive GPS lente.
function adoucir(pts, sigma = 4) {
  const D = 3 * sigma, poids = Array.from({ length: 2 * D + 1 }, (_, k) => Math.exp(-((k - D) ** 2) / (2 * sigma * sigma)));
  let g = 7; const alea = () => { g = (g * 16807) % 2147483647; return g / 2147483647 - 0.5; }, derive = [0, 0, 0];
  return pts.map((p, i) => {
    let somme = 0, lat = 0, lon = 0, alt = 0;
    for (let k = -D; k <= D; k++) { const q = pts[Math.max(0, Math.min(pts.length - 1, i + k))], w = poids[k + D]; somme += w; lat += q.lat * w; lon += q.lon * w; alt += q.alt * w; }
    derive.forEach((d, k) => { derive[k] = d * 0.97 + alea() * 0.35; });
    return { ...p, ...avancer({ lat: lat / somme, lon: lon / somme }, derive[0], derive[1]), alt: alt / somme + derive[2] };
  });
}

export function volDemo() {
  const ISSOIRE = { lat: 45.515, lon: 3.2675 }, AMBERT = { lat: 45.5162, lon: 3.74514 }, DOME = { lat: 45.7722, lon: 2.9644 };
  const repere = (o, axe) => (x, y, h, reste) => ({ ...avancer(o, x * Math.cos(axe * RAD) + y * Math.sin(axe * RAD), y * Math.cos(axe * RAD) - x * Math.sin(axe * RAD)), h, ...reste });
  const I = repere(ISSOIRE, 356), A = repere(AMBERT, 16), IS = 378, AM = 563;
  const milieu = (a, b, k) => ({ lat: a.lat + (b.lat - a.lat) * k, lon: a.lon + (b.lon - a.lon) * k });
  const m1 = milieu(DOME, AMBERT, 0.35), m2 = milieu(DOME, AMBERT, 0.6);
  const points = adoucir(voler({
    depart: I(0, -300), solAlt: 0, h0: IS, tas: 47, vent: { x: 6.5, y: -2.4 }, vz: 3.2, t0: Date.UTC(2026, 5, 14, 8, 10) / 1000,
    cibles: [
      I(0, 3000, IS + 260, { tas: 38 }), { ...milieu(ISSOIRE, DOME, 0.5), h: 1829 }, { ...DOME, h: 1829, tol: 200 },
      { ...avancer(m1, -900, -2100), h: 1755 }, { ...m2, h: 1890 }, { ...milieu(DOME, AMBERT, 0.78), h: 1829 }, A(-1500, 2300, AM + 300), A(-1500, -1900, AM + 300, { tas: 40, tol: 150 }), A(-150, -2300, AM + 190, { tas: 36, tol: 150 }), A(0, -1500, AM + 95, { tas: 34, pente: true }), A(0, 0, AM + 2, { tas: 33, pente: true }),
      A(0, 500, AM + 1, { tas: 33 }), A(0, 2500, AM + 200, { tas: 38 }), { ...milieu(AMBERT, ISSOIRE, 0.58), h: 1829 }, I(900, 2300, IS + 320),
      I(-1400, 2000, IS + 300, { tas: 42 }), I(-1500, -1900, IS + 300, { tas: 40, tol: 150 }), I(-120, -2400, IS + 185, { tas: 36, tol: 150 }), I(0, -1500, IS + 90, { tas: 34, pente: true }), I(0, -100, IS, { tas: 32, pente: true }),
    ],
  }));
  const W = (name, p) => ({ name, lat: p.lat, lon: p.lon });
  return {
    track: { name: 'Issoire, Puy de Dôme, Ambert', source: 'DEMO', hasTime: true, points, warnings: [] },
    plan: { name: 'Nav inventée', altitude: 6000 * M_PAR_FT, groundSpeed: 90 * MS_PAR_KT, points: [W('Issoire', ISSOIRE), W('Puy de Dôme', DOME), W('Ambert', AMBERT), W('Issoire', ISSOIRE)] },
  };
}
