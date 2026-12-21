// Profil du vol : courbe, relief et trait de position, dessinés dans un canvas. L'instant courant est une abscisse (s ou m).
import { couleursProfil } from './couleurs.js';
import { altitude, noeuds, vario } from './textes.js';
import { M_PAR_FT, MS_PAR_KT } from './geo.js';

const PAS = { alt: [100, 200, 500, 1000, 2000, 5000, 10000].map((x) => x * M_PAR_FT), gs: [10, 20, 50, 100].map((x) => x * MS_PAR_KT), vs: [100, 200, 500, 1000, 2000].map((x) => (x * M_PAR_FT) / 60) };
const FORMAT = { alt: altitude, gs: noeuds, vs: vario };

// Bornes verticales et graduations rondes. Fonction pure.
export function echelle(valeurs, grandeur) {
  let bas = Infinity, haut = -Infinity;
  for (const v of valeurs) if (v !== null) { if (v < bas) bas = v; if (v > haut) haut = v; }
  if (bas === Infinity) return null;
  if (haut - bas < PAS[grandeur][0]) { haut += PAS[grandeur][0] / 2; bas -= PAS[grandeur][0] / 2; }
  const m = (haut - bas) * 0.08; bas -= m; haut += m;
  const pas = PAS[grandeur].find((p) => (haut - bas) / p <= 4) ?? PAS[grandeur].at(-1), g = [];
  for (let v = Math.ceil(bas / pas) * pas; v <= haut; v += pas) g.push(v);
  return { bas, haut, graduations: g };
}
console.assert(echelle([0, 1000 * M_PAR_FT], 'alt').graduations.length === 3 && echelle([null], 'gs') === null, 'echelle');

export function creerProfil(canvas) {
  const fixe = document.createElement('canvas');
  let d = null, grandeur = 'alt', x = 0, prevu = null;

  function dessinerFixe() {
    const r = Math.min(3, devicePixelRatio || 1), L = canvas.clientWidth, H = canvas.clientHeight;
    fixe.width = canvas.width = Math.round(L * r); fixe.height = canvas.height = Math.round(H * r);
    if (!d || !L) return false;
    const s = d.series, v = s[grandeur], c = couleursProfil(), g = fixe.getContext('2d'), n = v.length;
    const e = echelle(grandeur === 'alt' ? [...v, ...s.ground, prevu] : v, grandeur);
    if (!e || v.every((a) => a === null)) return false;
    g.setTransform(r, 0, 0, r, 0, 0);
    const X = (i) => ((d.x[i] - d.x[0]) / (d.x[n - 1] - d.x[0] || 1)) * L, Y = (a) => H - ((a - e.bas) / (e.haut - e.bas)) * H;
    if (grandeur === 'alt' && s.ground.some((a) => a !== null)) {
      g.beginPath(); g.moveTo(0, H);
      for (let i = 0; i < n; i++) if (s.ground[i] !== null) g.lineTo(X(i), Y(s.ground[i]));
      g.lineTo(L, H); g.closePath(); g.fillStyle = c.sol; g.fill();
    }
    g.lineWidth = 1; g.strokeStyle = c.grille;
    for (const a of e.graduations) {
      const y = Math.round(Y(a)) + 0.5;
      g.beginPath(); g.moveTo(0, y); g.lineTo(L, y); g.stroke();
    }
    if (grandeur === 'alt' && prevu !== null) {
      g.setLineDash([9, 4]); g.lineWidth = 2; g.strokeStyle = c.prevu; g.beginPath(); g.moveTo(0, Y(prevu)); g.lineTo(L, Y(prevu)); g.stroke(); g.setLineDash([]);
    }
    // Une passe par classe : trait réel, hors tolérances, trou GPS.
    for (const [k, couleur, tirets, larg] of [[0, c.reel, [], 2], [1, c.ecart, [], 4], [2, c.sansGps, [3, 5], 2]]) {
      g.beginPath(); g.strokeStyle = couleur; g.setLineDash(tirets); g.lineWidth = larg; g.lineJoin = 'round';
      let suite = false;
      for (let i = 1; i < n; i++) {
        if (d.classes[i] !== k || v[i] === null || v[i - 1] === null) { suite = false; continue; }
        if (!suite) g.moveTo(X(i - 1), Y(v[i - 1]));
        g.lineTo(X(i), Y(v[i])); suite = true;
      }
      g.stroke();
    }
    g.setLineDash([]);
    // Graduations en dernier, sur un fond, pour rester lisibles sous les courbes.
    g.font = `11px ${c.police || 'sans-serif'}`; g.textBaseline = 'middle';
    for (const a of e.graduations) {
      const y = Math.min(H - 8, Math.max(8, Y(a))), t = FORMAT[grandeur](a);
      g.globalAlpha = 0.85; g.fillStyle = c.fond; g.fillRect(0, y - 8, g.measureText(t).width + 8, 16);
      g.globalAlpha = 1; g.fillStyle = c.texte2; g.fillText(t, 4, y);
    }
    api.y = Y;
    return true;
  }
  function dessinerCurseur() {
    if (!fixe.width || !fixe.height) return; // page d'accueil : le profil est masqué
    const g = canvas.getContext('2d'), r = canvas.width / (canvas.clientWidth || 1), c = couleursProfil();
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, canvas.width, canvas.height); g.drawImage(fixe, 0, 0);
    if (!d || !api.visible) return;
    const k = Math.min(1, Math.max(0, (x - d.x[0]) / (d.x.at(-1) - d.x[0] || 1))), px = Math.min(canvas.clientWidth - 1, Math.max(1, k * canvas.clientWidth));
    g.setTransform(r, 0, 0, r, 0, 0); g.strokeStyle = c.texte; g.lineWidth = 2; g.beginPath(); g.moveTo(px, 0); g.lineTo(px, canvas.clientHeight); g.stroke();
    if (api.valeur !== null) { g.beginPath(); g.arc(px, api.y(api.valeur), 5, 0, 7); g.fillStyle = c.reel; g.fill(); g.stroke(); }
  }
  const api = {
    visible: false, valeur: null, y: () => 0,
    // donnees : { series, x (abscisse de chaque point), classes } ; altPrevue en mètres ou null.
    montrer(donnees, altPrevue) { d = donnees; prevu = altPrevue; api.refaire(); },
    grandeur(nom) { grandeur = nom; api.refaire(); },
    placer(abscisse, valeur) { x = abscisse; api.valeur = valeur; dessinerCurseur(); },
    refaire() { api.visible = dessinerFixe(); dessinerCurseur(); return api.visible; },
  };
  new ResizeObserver(() => api.refaire()).observe(canvas);
  document.addEventListener('debrief-theme', () => api.refaire());
  document.fonts?.ready.then(() => api.refaire());
  return api;
}
