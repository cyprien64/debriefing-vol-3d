// Géométrie sur la sphère. Distances en mètres, angles en degrés, vitesses en m/s.
export const R_TERRE = 6371008.8;
export const M_PAR_NM = 1852;
export const M_PAR_FT = 0.3048;
export const MS_PAR_KT = M_PAR_NM / 3600;

const rad = (d) => (d * Math.PI) / 180;
const deg = (r) => (r * 180) / Math.PI;
export const cap360 = (d) => ((d % 360) + 360) % 360;
// Écart signé de a vers b, entre -180 (compris) et 180 (exclu).
export const ecartAngle = (a, b) => cap360(b - a + 180) - 180;

export function distance(a, b) {
  const s = Math.sin(rad(b.lat - a.lat) / 2) ** 2
    + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2;
  return 2 * R_TERRE * Math.asin(Math.min(1, Math.sqrt(s)));
}

export function relevement(a, b) {
  const dl = rad(b.lon - a.lon), p1 = rad(a.lat), p2 = rad(b.lat);
  return cap360(deg(Math.atan2(Math.sin(dl) * Math.cos(p2), Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl))));
}

// Position de p par rapport à la branche a → b : `travers` positif à droite de la route,
// `avance` = distance parcourue le long de la branche depuis a.
export function parRapportALaBranche(p, a, b) {
  const d = distance(a, p) / R_TERRE, da = rad(relevement(a, p) - relevement(a, b));
  const travers = Math.asin(Math.sin(d) * Math.sin(da));
  const avance = Math.atan2(Math.sin(d) * Math.cos(da), Math.cos(d));
  return { travers: travers * R_TERRE, avance: avance * R_TERRE };
}

// Vecteur (est, nord) en mètres de a vers b, valable à courte distance.
export function vecteur(a, b) {
  return {
    x: rad(ecartAngle(a.lon, b.lon)) * Math.cos(rad((a.lat + b.lat) / 2)) * R_TERRE,
    y: rad(b.lat - a.lat) * R_TERRE,
  };
}
