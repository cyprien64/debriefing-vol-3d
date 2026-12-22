// Attitude ESTIMÉE de l'avion d'après la trace seule : inclinaison déduite du taux de virage, pente déduite du vario.
// Le GPS ne mesure ni l'une ni l'autre, et le vent n'est pas pris en compte. À présenter comme une estimation.
import { ecartAngle } from './geo.js';

const G = 9.81, MAXI = 60, DEG = 180 / Math.PI, V_MIN = 12; // m/s : au roulage, l'avion est à plat

// s : séries de js/analyse.js. Rend { roulis, tangage } en degrés, un par point. roulis > 0 : incliné à droite. null sans heure ou pendant un trou.
export function attitudes(s, demi = 3) {
  const n = s.t.length, brut = new Array(n).fill(null), roulis = new Array(n).fill(null), tangage = new Array(n).fill(null);
  if (!n || s.t[0] === null) return { roulis, tangage };
  // Fenêtre [g, h] de ±d secondes autour de i, sans enjamber un trou GPS. Le voisin direct compte toujours.
  const fenetre = (i, d) => {
    let g = i, h = i;
    while (g > 0 && !s.gap[g] && (s.t[i] - s.t[g - 1] <= d || g === i)) g--;
    while (h < n - 1 && !s.gap[h + 1] && (s.t[h + 1] - s.t[i] <= d || h === i)) h++;
    return [g, h];
  };
  for (let i = 0; i < n; i++) {
    if (s.gs[i] === null) continue;
    if (s.gs[i] < V_MIN) { brut[i] = 0; tangage[i] = 0; continue; }
    if (s.vs[i] !== null) tangage[i] = Math.max(-20, Math.min(20, Math.atan2(s.vs[i], s.gs[i]) * DEG));
    const [g, h] = fenetre(i, demi);
    if (s.trackDeg[g] === null || s.trackDeg[h] === null || s.t[h] <= s.t[g]) continue;
    const taux = ecartAngle(s.trackDeg[g], s.trackDeg[h]) / DEG / (s.t[h] - s.t[g]);
    brut[i] = Math.max(-MAXI, Math.min(MAXI, Math.atan((s.gs[i] * taux) / G) * DEG));
  }
  for (let i = 0; i < n; i++) {
    if (brut[i] === null) continue;
    const [g, h] = fenetre(i, 2); let somme = 0, k = 0;
    for (let j = g; j <= h; j++) if (brut[j] !== null) { somme += brut[j]; k++; }
    roulis[i] = somme / k;
  }
  return { roulis, tangage };
}
