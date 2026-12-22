/* Couleurs de la vue 3D et du profil. Aucune autre couleur en dur dans js/.
   Vue 3D : identiques en thème clair et sombre : le fond est la carte, pas la page.
   Chaque trait a un liseré CONTINU (même sous un trait tireté), dessiné AVANT lui, pour rester lisible sur photo aérienne comme sur carte claire.
   Largeurs et tirets en pixels écran. */
export const LIGNES = {
  prevu:   { couleur: '#ff5fd2', largeur: 3, lisere: '#2b0a24', largeurLisere: 6, tirets: [18, 6] },
  reel:    { couleur: '#ffb703', largeur: 4, lisere: '#1a1204', largeurLisere: 7, tirets: null },
  ecart:   { couleur: '#ff4b3e', largeur: 7, lisere: '#ffffff', largeurLisere: 11, tirets: null },
  sansGps: { couleur: '#e3e9ef', largeur: 3, lisere: '#1b2632', largeurLisere: 6, tirets: [3, 7] },
};
/* Repères de hauteur : ombre de la trace au sol, et rideau vertical entre la trace et le sol. */
export const OMBRE_SOL = { couleur: '#0b1622', largeur: 3, opacite: 0.55 };
export const RIDEAU = { couleur: '#ffb703', opacite: 0.22, couleurPres: '#ffd27a', opacitePres: 0.1 };
export const POSITION = { rayon: 11, fond: '#ffffff', contour: '#0b1622', largeurContour: 3, avion: '#0b1622' };
/* Avion en volume, ciel et brume : réglages de Graphisme pour la version 2. */
export const AVION = { corps: '#eef1f4', aile: '#ffb703', verriere: '#1c2f4a', sombre: '#2b333c', helice: '#dfe6ee', bande: '#123f7a', contour: '#0b1622' };
export const CIEL = { ciel: '#2a6fb0', horizon: '#eaf1f2', brume: '#c3d8e6', solPhoto: '#5d6b4a' };
/* Fond « Relief seul » : gris froid moyen, pour que l'ambre, le magenta, le rouge et le blanc ressortent tous. */
export const RELIEF = { fond: '#b9c2c6', ombre: '#22303b', lumiere: '#ffffff', accent: '#6f7d86' };
export const ETIQUETTE = { texte: '#ffffff', halo: '#0b1622', largeurHalo: 2, taille: 13 };

/* Coloration facultative de la trace réelle. t va de 0 à 1 (altitude, vitesse), clair = faible, foncé = fort.
   d va de -1 (sous le prévu) à 1 (au-dessus). Les seuils viennent des calculs, pas d'ici. */
export const RAMPE = ['#fff4cc', '#ffd766', '#ffb703', '#e07b00', '#a84300'];
export const RAMPE_ECART = ['#1f7ae0', '#86b9f2', '#e6e6e6', '#ffb27a', '#e85d04'];
export function couleurRampe(rampe, t) {
  const x = Math.min(1, Math.max(0, t)) * (rampe.length - 1), i = Math.min(rampe.length - 2, Math.floor(x));
  const v = (h, k) => parseInt(h.slice(1 + 2 * k, 3 + 2 * k), 16);
  return '#' + [0, 1, 2].map(k => Math.round(v(rampe[i], k) + (v(rampe[i + 1], k) - v(rampe[i], k)) * (x - i)).toString(16).padStart(2, '0')).join('');
}
export const couleurEcart = d => couleurRampe(RAMPE_ECART, (d + 1) / 2);
/* '#rrggbb' en [r, v, b] de 0 à 1, pour WebGL. */
export const rvb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);

/* Profil : lit les variables de css/style.css, donc suit le thème. À relire quand l'événement 'debrief-theme' arrive sur document. */
export function couleursProfil(el = document.documentElement) {
  const s = getComputedStyle(el), v = n => s.getPropertyValue('--' + n).trim();
  return { prevu: v('prevu'), reel: v('reel'), ecart: v('ecart'), sansGps: v('sans-gps'), sol: v('surface-3'), grille: v('grille'), fond: v('surface'), texte: v('texte'), texte2: v('texte-2'), police: v('chiffres') };
}
console.assert(rvb('#ff0033').join() === '1,0,0.2', 'rvb');
console.assert(couleurRampe(['#000000', '#ffffff'], .5) === '#808080' && couleurRampe(['#000000', '#ffffff'], 9) === '#ffffff', 'couleurRampe');
