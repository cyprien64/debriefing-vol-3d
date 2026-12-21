// Outils de test : traces fabriquées avec la même simulation que le vol de démonstration.
export { voler, avancer } from '../js/demo.js';
export const enGpx = (pts, plan = []) => `<?xml version="1.0"?><gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1">${plan.length ? `<rte>${plan.map((w) => `<rtept lat="${w.lat}" lon="${w.lon}"><name>${w.name}</name></rtept>`).join('')}</rte>` : ''}<trk><trkseg>${pts.map((p) => `<trkpt lat="${p.lat.toFixed(7)}" lon="${p.lon.toFixed(7)}"><ele>${p.alt.toFixed(1)}</ele><time>${new Date(p.t * 1000).toISOString()}</time></trkpt>`).join('')}</trkseg></trk></gpx>`;
export const enTrace = (points) => ({ name: 'essai', source: 'GPX', hasTime: points[0].t !== null, points, warnings: [] });
