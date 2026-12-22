// Avion léger générique en volume, dessiné par le code : aile basse, bouts relevés, train classique. Aucun modèle réel, aucune immatriculation.
// Axes en mètres : x à droite, y vers l'avant, z vers le haut. Triangles à facettes : position (3), normale (3), matière (1).
export const CORPS = 0, AILE = 1, VERRIERE = 2, SOMBRE = 3, HELICE = 4;
export const ENVERGURE = 8.4;

export function maillage() {
  const T = [];
  const tri = (a, b, c, m) => {
    const u = b.map((x, i) => x - a[i]), v = c.map((x, i) => x - a[i]);
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...n) || 1;
    for (const p of [a, b, c]) T.push(...p, n[0] / l, n[1] / l, n[2] / l, m);
  };
  const quad = (a, b, c, d, m) => { tri(a, b, c, m); tri(a, c, d, m); };
  // Fuseau : anneaux [y, demi-largeur, bas, haut] reliés entre eux, fermés aux deux bouts.
  const fuseau = (A, m, k = 10) => {
    const anneau = ([y, l, bas, haut]) => Array.from({ length: k }, (_, i) => { const a = (2 * Math.PI * i) / k; return [l * Math.sin(a), y, (haut + bas) / 2 + ((haut - bas) / 2) * Math.cos(a)]; });
    const R = A.map(anneau);
    for (let i = 1; i < R.length; i++) for (let j = 0; j < k; j++) { const q = (j + 1) % k; quad(R[i - 1][j], R[i - 1][q], R[i][q], R[i][j], m); }
    for (let j = 1; j < k - 1; j++) { tri(R[0][0], R[0][j + 1], R[0][j], m); const f = R.at(-1); tri(f[0], f[j], f[j + 1], m); }
  };
  // Panneau d'aile : profils [x, bord d'attaque y, bord de fuite y, z, épaisseur], reliés deux à deux.
  const panneau = (P, m) => {
    const S = P.map(([x, a, f, z, e]) => [[x, a, z], [x, a - (a - f) * 0.3, z + e / 2], [x, f, z], [x, a - (a - f) * 0.3, z - e / 2]]);
    for (let i = 1; i < S.length; i++) for (let j = 0; j < 4; j++) { const q = (j + 1) % 4; quad(S[i - 1][j], S[i][j], S[i][q], S[i - 1][q], m); }
    const b = S.at(-1); quad(b[0], b[1], b[2], b[3], m); const c = S[0]; quad(c[3], c[2], c[1], c[0], m);
  };
  fuseau([[2.75, 0.12, -0.12, 0.12], [2.6, 0.34, -0.36, 0.3], [1.7, 0.46, -0.52, 0.4], [0.5, 0.5, -0.56, 0.46], [-1.0, 0.44, -0.5, 0.44], [-2.6, 0.22, -0.2, 0.34], [-3.9, 0.05, 0.08, 0.3]], CORPS);
  fuseau([[1.05, 0.2, 0.36, 0.5], [0.55, 0.38, 0.36, 0.86], [-0.25, 0.4, 0.34, 0.94], [-1.0, 0.26, 0.3, 0.66], [-1.5, 0.1, 0.3, 0.42]], VERRIERE);
  for (const c of [-1, 1]) {
    const cote = (P) => P.map(([x, ...r]) => [x * c, ...r]);
    panneau(cote([[0.3, 1.0, -0.7, -0.36, 0.22], [2.6, 1.0, -0.7, -0.3, 0.2]]), CORPS);
    panneau(cote([[2.6, 1.0, -0.7, -0.3, 0.2], [4.2, 0.6, -0.4, 0.22, 0.1]]), AILE);
    panneau(cote([[0.05, -3.1, -3.95, 0.24, 0.08], [1.35, -3.3, -3.9, 0.24, 0.05]]), AILE);
    fuseau([[0.95, 0.09, -1.3, -0.95], [0.6, 0.12, -1.36, -0.92], [0.25, 0.09, -1.3, -0.95]].map(([y, l, b, h]) => [y, l, b, h]), SOMBRE, 8);
    // Roue et jambe décalées sur le côté.
    for (let i = T.length - 7 * 3 * (2 * 8 * 2 + 12); i < T.length; i += 7) T[i] += c * 1.05;
    panneau([[c * 1.0, 0.72, 0.5, -0.4, 0.06], [c * 1.06, 0.7, 0.52, -1.1, 0.06]], SOMBRE);
  }
  // Dérive, debout.
  const D = [[-2.9, -3.95, 0.25], [-3.45, -4.1, 1.25]], e = 0.05;
  for (const c of [-1, 1]) quad([c * e, D[0][0], D[0][2]], [c * e, D[0][1], D[0][2]], [c * 0.02, D[1][1], D[1][2]], [c * 0.02, D[1][0], D[1][2]], AILE);
  // Disque de l'hélice, translucide : toujours en dernier.
  const debutHelice = T.length / 7, k = 24;
  for (let i = 0; i < k; i++) { const a = (2 * Math.PI * i) / k, b = (2 * Math.PI * (i + 1)) / k; tri([0, 2.7, 0], [0.92 * Math.cos(a), 2.7, 0.92 * Math.sin(a)], [0.92 * Math.cos(b), 2.7, 0.92 * Math.sin(b)], HELICE); }
  return { sommets: new Float32Array(T), nombre: T.length / 7, debutHelice };
}

// Axes de l'avion dans le repère est, nord, haut. Angles en degrés ; roulis > 0 : aile droite basse.
export function axes(cap, tangage = 0, roulis = 0) {
  const c = (cap * Math.PI) / 180, t = (tangage * Math.PI) / 180, r = (roulis * Math.PI) / 180;
  const avant = [Math.sin(c) * Math.cos(t), Math.cos(c) * Math.cos(t), Math.sin(t)], d0 = [Math.cos(c), -Math.sin(c), 0];
  const h0 = [d0[1] * avant[2] - d0[2] * avant[1], d0[2] * avant[0] - d0[0] * avant[2], d0[0] * avant[1] - d0[1] * avant[0]];
  const mele = (a, x, b, y) => a.map((v, i) => v * x + b[i] * y);
  return { droite: mele(d0, Math.cos(r), h0, -Math.sin(r)), avant, haut: mele(h0, Math.cos(r), d0, Math.sin(r)) };
}
