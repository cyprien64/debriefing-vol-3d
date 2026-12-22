// Tous les textes variables du site. Entrées en unités internes (m, s, m/s), sorties en français.
// Fonctions pures : aucun accès à la page. Une donnée absente donne « pas assez de données », jamais 0.
const NB = '\u00a0';
const ABSENT = 'pas assez de données';
const connu = (v) => typeof v === 'number' && Number.isFinite(v);
const milliers = (n) => String(n).replace(/\B(?=(\d{3})+$)/g, '\u202f');

// --- Formats ---
export const pieds = (m, pas = 10) => (connu(m) ? `${milliers(Math.abs(Math.round(m / 0.3048 / pas) * pas))}${NB}ft` : ABSENT);
export const altitude = (m) => (connu(m) && Math.round(m / 3.048) < 0 ? `−${pieds(m)}` : pieds(m));
// Hauteur au-dessus du sol. Un peu sous zéro : imprécision normale, donc 0. Plus bas : altitude fausse, on le dit.
export const INCOHERENTE = 'altitude incohérente avec le relief';
const sousTerre = (m) => connu(m) && m < -15;
export const hauteur = (m) => (sousTerre(m) ? INCOHERENTE : pieds(connu(m) ? Math.max(0, m) : m));
export const nautiques = (m) => (connu(m) ? `${(Math.abs(m) / 1852).toFixed(1).replace('.', ',')}${NB}NM` : ABSENT);
export const noeuds = (ms) => (connu(ms) ? `${Math.round(ms * 3600 / 1852)}${NB}kt` : ABSENT);
export const vario = (ms) => {
  if (!connu(ms)) return ABSENT;
  const v = Math.round(ms * 60 / 0.3048 / 10) * 10;
  return `${v > 0 ? '+' : v < 0 ? '−' : ''}${milliers(Math.abs(v))}${NB}ft/min`;
};
export const duree = (s) => {
  if (!connu(s)) return ABSENT;
  if (s < 60) return `${Math.round(s)}${NB}s`;
  const m = Math.round(s / 60);
  return m < 60 ? `${m}${NB}min` : `${Math.floor(m / 60)}${NB}h${NB}${String(m % 60).padStart(2, '0')}`;
};
// Fichier sans heure réelle (secondes écoulées) : compterDepuisDebut(t du premier point). À remettre à null à chaque ouverture.
let debut = null;
export const compterDepuisDebut = (t0 = null) => { debut = connu(t0) ? t0 : null; };
export const heure = (t) => (!connu(t) ? null : debut !== null ? `+${duree(Math.max(0, t - debut))}` : new Date(t * 1000).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }));
// Dans une phrase : « à 11:12 », ou « 12 min après le début ».
const moment = (t) => (!connu(t) ? null : debut !== null ? `${duree(Math.max(0, t - debut))} après le début` : `à ${heure(t)}`);
const cap = (d) => `${String(Math.round(d / 10) * 10 % 360 || 360).padStart(3, '0')}°`;
const cote = (m) => (m > 0 ? 'à droite' : 'à gauche');
const dessus = (m) => (m > 0 ? 'au-dessus' : 'en dessous');

// --- Lecture ---
export const boutonLire = (enLecture) => (enLecture ? { icone: 'pause', aide: 'Mettre en pause' } : { icone: 'lecture', aide: 'Lire le vol' });
// p : { t, alt, agl, gs, vs, distance }. Sans heure, la distance depuis le début (m) sert de repère. Court : affiché dans #valeurs. Complet : aria-valuetext de #instant.
const position = (p) => heure(p.t) ?? (connu(p.distance) ? `à ${nautiques(p.distance)} du début` : null);
export const instantCourt = (p) => [position(p), connu(p.alt) && altitude(p.alt), connu(p.gs) && noeuds(p.gs)].filter(Boolean).join(' · ');
export const instant = (p) => [
  position(p),
  connu(p.alt) && `altitude GPS ${altitude(p.alt)}`,
  connu(p.agl) && (sousTerre(p.agl) ? INCOHERENTE : `hauteur ${hauteur(p.agl)}`),
  connu(p.gs) && `vitesse sol ${noeuds(p.gs)}`,
  connu(p.vs) && `vario ${vario(p.vs)}`,
].filter(Boolean).join(' · ');

// --- Erreurs qui bloquent l'import, et avertissements qui laissent continuer ---
export const ERREURS = {
  format: ['Format non reconnu.', 'Choisis un fichier GPX, KML, IGC ou CSV.'],
  kmz: ['Le KMZ n\'est pas encore lu.', 'Exporte plutôt ta trace en KML ou en GPX.'],
  illisible: ['Ce fichier est illisible.', 'Il est peut-être abîmé ou incomplet. Essaie de l\'exporter à nouveau.'],
  vide: ['Aucune position dans ce fichier.', 'Il contient peut-être seulement une route. Importe la trace du vol réalisé.'],
  court: ['Cette trace est trop courte.', 'Il faut au moins deux positions différentes.'],
  navSansRoute: ['Aucune route dans ce fichier.', 'Choisis un GPX avec une route, ou un .fpl.'],
  inconnue: ['La trace n\'a pas pu être ouverte.', 'Réessaie, ou essaie un autre format.'],
};
export const erreur = (code) => { const [titre, texte] = ERREURS[code] || ERREURS.inconnue; return { titre, texte }; };
export const AVERTISSEMENTS = {
  sansHeure: () => 'Cette trace n\'a pas d\'heures : pas de temps, de vitesse ni de vent. La vue 3D et les écarts de route restent disponibles.',
  sansAltitude: () => 'Cette trace n\'a pas d\'altitude : le trajet est dessiné au sol, sans profil d\'altitude.',
  trou: (d) => `Signal GPS perdu ${d?.nombre > 1 ? `${d.nombre} fois` : 'une fois'}${connu(d?.duree) ? `, ${duree(d.duree)} au total` : ''}. Le trajet manquant n'est pas inventé.`,
  pointsIgnores: (d) => `${d?.nombre ?? 'Des'} positions incohérentes ont été ignorées.`,
  sansDate: () => 'Ce fichier ne donne pas la date du vol. L\'heure locale affichée peut donc être décalée d\'une heure, selon l\'heure d\'été ou d\'hiver.',
  altitudePression: (d) => `${d?.nombre > 1 ? `${milliers(d.nombre)} points n'ont` : 'Un point n\'a'} pas d'altitude GPS. L'altitude-pression (calage 1013) est utilisée à la place : elle peut être décalée.`,
  altitudeIncoherente: () => 'Par endroits, l\'altitude GPS passe sous le relief. Les hauteurs de ce vol ne sont pas fiables.',
  plusieursRoutes: () => 'Ce fichier contient plusieurs routes. La première est utilisée.',
  tempsEcoule: () => 'Ce fichier ne donne pas l\'heure réelle. Les temps sont comptés depuis le début de la trace.',
  plusieursVols: (d) => `Ce fichier contient ${d?.nombre > 1 ? d.nombre : 'plusieurs'} vols séparés. Ils sont ouverts ensemble : la durée et la distance portent sur le tout.`,
  fichierCoupe: () => 'Ce fichier est incomplet : il s\'arrête net. Seule la partie lisible est ouverte, la fin du vol manque peut-être.',
  plusieursTraces: () => 'Ce fichier contient plusieurs traces. La plus longue est affichée.',
};
export const avertissement = (code, d) => AVERTISSEMENTS[code]?.(d) ?? null;
// Fenêtre « Aide-moi à lire ce fichier ». q : { colonnes: [noms] ou null, unite: bool, fuseau: bool }
export const questionFichier = (q) => {
  const l = [q?.colonnes && 'à quoi correspond chaque colonne', q?.unite && 'l\'unité de l\'altitude', q?.fuseau && 'si les heures sont en UTC ou en heure locale'].filter(Boolean);
  if (!l.length) return 'Vérifie les réponses ci-dessous.';
  return `Le fichier ne précise pas tout. Indique ${l.length > 1 ? `${l.slice(0, -1).join(', ')} et ${l.at(-1)}` : l[0]}.`;
};
export const COLONNES_ERREUR = 'Il manque une réponse. Complète chaque choix pour continuer.';
export const SECOURS_3D = {
  webgl: 'La vue 3D ne peut pas s\'afficher sur cet appareil. Le profil et l\'analyse restent disponibles.',
  reseau: 'Fond de carte indisponible. Ton trajet reste affiché.',
};
export const PROFIL_VIDE = { alt: 'Pas d\'altitude dans cette trace.', gs: 'Pas d\'heures : vitesse sol impossible à calculer.', vs: 'Il faut des heures et des altitudes pour le vario.' };

// --- Nav prévue ---
export const etatNav = (plan) => (plan ? `Route de ${plan.points.length} points : ${plan.points[0].name || 'départ'} → ${plan.points.at(-1).name || 'arrivée'}.` : 'Aucune route pour l\'instant.');
export const poseTexte = (n) => (n === 0 ? 'Touche la carte pour poser le départ.' : n === 1 ? 'Pose maintenant le point suivant.' : `${n} points posés. Continue, ou termine.`);

// --- Chiffres du vol. s : { duration, flightDuration?, distance, altMax }. La trace inclut le roulage. Une valeur absente n'est pas listée : l'avertissement en donne la raison. ---
export const chiffres = (s) => [
  { nom: 'Durée de la trace', valeur: duree(s.duration) },
  ...(connu(s.flightDuration) ? [{ nom: 'Temps de vol estimé', valeur: duree(s.flightDuration) }] : []),
  { nom: 'Distance parcourue', valeur: nautiques(s.distance) },
  { nom: 'Altitude GPS max.', valeur: altitude(s.altMax) },
].filter((c) => c.valeur !== ABSENT);
// origine : 'depart' ou 'arrivee' (d'où vient le calage)
const CALAGE = { depart: ' au départ', arrivee: ' à l\'arrivée' };
export const correctionAltitude = (m, origine) => (connu(m) ? `Altitude GPS corrigée de ${m < 0 ? '−' : '+'}${pieds(m)} pour coller au sol${CALAGE[origine] || ''}. Elle peut différer de celle lue sur l'altimètre.` : 'Altitude GPS non corrigée. Elle peut différer de celle lue sur l\'altimètre.');

// --- Branches. tol : { route, altitude, temps } en m, m, s ; null = pas de repère ---
const repere = (v, tol) => (connu(tol) && connu(v) && Math.abs(v) > tol ? ' (hors de tes tolérances)' : '');
export const branche = (l, n, tol = {}) => {
  const titre = `${n}. ${l.from} → ${l.to}`;
  if (l.missed) return { titre, temps: `${l.missedNames?.length ? `${l.missedNames.join(' et ')} : non survolé` : 'Un point de cette branche n\'a pas été survolé'}. Branche non comparée.`, route: '', altitude: '' };
  const dt = connu(l.duration) && connu(l.plannedDuration) ? l.duration - l.plannedDuration : null;
  return {
    titre,
    temps: connu(l.duration) ? `${duree(l.duration)}${l.includesCircuit ? ' circuit compris' : ''}${connu(l.plannedDuration) ? `, prévu ${duree(l.plannedDuration)}` : ''}, vitesse sol ${noeuds(l.gs)}${l.stopDuration > 0 ? `, escale de ${duree(l.stopDuration)} non comptée` : ''}${l.lostDuration > 0 ? `, signal GPS perdu pendant ${duree(l.lostDuration)}, non compté` : ''}${l.includesCircuit ? (connu(tol.temps) ? ' (temps non jugé)' : '') : repere(dt, tol.temps)}` : `Temps : ${ABSENT}`,
    route: connu(l.xtkMax) ? `Route : écart max. ${nautiques(l.xtkMax)} ${cote(l.xtkMax)}, moyen ${nautiques(l.xtkMean)}${repere(l.xtkMax, tol.route)}` : 'Route : pas de comparaison',
    altitude: connu(l.altMaxDev) ? `Altitude en palier : jusqu'à ${pieds(l.altMaxDev)} ${dessus(l.altMaxDev)} du prévu${repere(l.altMaxDev, tol.altitude)}` : 'Altitude : pas de comparaison',
  };
};

// --- Vent ---
export const VENT_RAISONS = {
  caps: 'Pas assez de changements de cap pour estimer le vent.',
  heures: 'Cette trace n\'a pas d\'heures : le vent ne peut pas être estimé.',
  court: 'Pas assez de vol stabilisé pour estimer le vent.',
};
export const vent = (w) => (w?.ok && w.speed <= w.sigma
  ? { ok: true, valeur: 'Vent faible', fiabilite: `Environ ${noeuds(w.speed + w.sigma)} au plus : trop peu pour donner une direction.` }
  : w?.ok
  ? { ok: true, valeur: `${cap(w.dirFrom)} / ${noeuds(w.speed)}`, fiabilite: `Marge d'erreur estimée : ± ${noeuds(w.sigma)}.` }
  : { ok: false, vide: VENT_RAISONS[w?.reason] || 'Pas assez de données pour estimer le vent.' });

// --- Arrivées. kind : atterrissage | toucher | passage ; side : gauche | droite ---
export const GENRES = { atterrissage: 'Atterrissage', toucher: 'Posé-décollé ou passage très bas', passage: 'Passage bas' };
export const arrivee = (a, t) => ({
  titre: [GENRES[a.kind] || 'Arrivée', a.airfield && `à ${a.airfield}`, heure(t) && `(${heure(t)})`].filter(Boolean).join(' '),
  circuit: a.side ? `Circuit à ${a.side === 'gauche' ? 'gauche' : 'droite'}. Vent arrière : hauteur ${hauteur(a.downwindHeight)}, écartement ${nautiques(a.downwindSpacing)}` : 'Pas de tour de piste reconnu',
  finale: connu(a.finalSlopeDeg) ? `Finale : pente estimée ${a.finalSlopeDeg.toFixed(1).replace('.', ',')}°, écart d'axe max. ${pieds(a.finalOffsetMax)}` : `Finale : ${ABSENT}`,
});
export const VIDES = { retenir: 'Pas assez de données pour en tirer un constat.', arrivees: 'Aucune arrivée repérée dans cette trace.' };

// --- À retenir. h : { kind, value, index, leg?, arrival?, name? }, name = nom du point manqué, arrival = numéro dans r.arrivals ; r : Result ---
const CONSTATS = {
  ecartRoute: (v) => `Écart de route : ${nautiques(v)} ${cote(v)}`,
  ecartAltitude: (v) => `Altitude : ${pieds(v)} ${dessus(v)} du prévu`,
  ecartTemps: (v) => `Temps : ${duree(Math.abs(v))} de ${v > 0 ? 'plus' : 'moins'} que prévu`,
  pointManque: () => 'Point non survolé',
  passageBas: (v) => (sousTerre(v) ? 'Altitude incohérente avec le relief' : `Point le plus bas en croisière : ${hauteur(v)} au-dessus du sol`),
  finale: (v) => `Finale : ${pieds(v)} d'écart d'axe au maximum`,
  altitudeMax: (v) => `Altitude GPS maximale : ${altitude(v)}`,
  vitesseMax: (v) => `Vitesse sol maximale : ${noeuds(v)}`,
};
export const constat = (h, r) => {
  const f = CONSTATS[h.kind];
  if (!f || (h.kind === 'pointManque' ? !h.name : !connu(h.value))) return null;
  const l = connu(h.leg) ? r.legs?.[h.leg] : null, h1 = moment(r.series?.t?.[h.index]), a = connu(h.arrival) ? r.arrivals?.[h.arrival]?.airfield : null;
  return { titre: f(h.value), detail: [l && (h.kind === 'pointManque' ? h.name : `${l.from} → ${l.to}`), a, h1].filter(Boolean).join(', ') };
};

// Contrôles : texte exact attendu.
console.assert(altitude(701.04) === `2\u202f300${NB}ft` && pieds(null) === ABSENT, 'altitude');
console.assert(nautiques(-3333.6) === `1,8${NB}NM` && noeuds(51.4444) === `100${NB}kt`, 'distance, vitesse');
console.assert(duree(4080) === `1${NB}h${NB}08` && duree(40) === `40${NB}s` && duree(3599) === `1${NB}h${NB}00`, 'duree');
console.assert(cap(358) === '360°' && cap(4) === '360°' && cap(47) === '050°', 'cap');
console.assert(constat({ kind: 'ecartRoute', value: -3333.6, index: 0, leg: 0 }, { legs: [{ from: 'A', to: 'B' }], series: { t: [null] } }).titre.endsWith('à gauche'), 'constat');
console.assert(vent({ ok: false, reason: 'caps' }).vide === VENT_RAISONS.caps && erreur('xyz').titre === ERREURS.inconnue[0], 'repli');
console.assert(questionFichier({ colonnes: null, unite: true, fuseau: true }) === 'Le fichier ne précise pas tout. Indique l\'unité de l\'altitude et si les heures sont en UTC ou en heure locale.', 'questionFichier');
console.assert(avertissement('altitudePression', { nombre: 1 }).startsWith('Un point n\'a pas') && avertissement('altitudePression', { nombre: 1200 }).startsWith('1\u202f200 points n\'ont pas'), 'altitudePression');
console.assert(branche({ from: 'A', to: 'B', duration: 1260, plannedDuration: 780, gs: 40, includesCircuit: true }, 1, { temps: 60 }).temps.startsWith(`21${NB}min circuit compris, prévu 13${NB}min`) && !branche({ from: 'A', to: 'B', duration: 1260, plannedDuration: 780, gs: 40, includesCircuit: true }, 1, { temps: 60 }).temps.includes('tolérances'), 'circuit compris');
console.assert(hauteur(-50) === INCOHERENTE && hauteur(-3) === `0${NB}ft` && hauteur(null) === ABSENT && instant({ t: null, agl: -50 }) === INCOHERENTE, 'hauteur');
console.assert(vent({ ok: true, dirFrom: 270, speed: 0.5, sigma: 1 }).valeur === 'Vent faible' && vent({ ok: true, dirFrom: 270, speed: 7, sigma: 1.5 }).valeur.startsWith('270°'), 'vent faible');
console.assert(branche({ from: 'LOIN', to: 'NORD', missed: true, missedNames: ['LOIN'] }, 2).temps === 'LOIN : non survolé. Branche non comparée.' && constat({ kind: 'pointManque', value: null, index: null, leg: 0, name: 'LOIN' }, { legs: [{ from: 'LOIN', to: 'NORD' }] }).detail === 'LOIN', 'point manqué');
console.assert(branche({ from: 'A', to: 'B', duration: 900, gs: 45, stopDuration: 3600 }, 1).temps.endsWith(`escale de 1${NB}h${NB}00 non comptée`) && !branche({ from: 'A', to: 'B', duration: 900, gs: 45, stopDuration: 0 }, 1).temps.includes('escale'), 'escale');
compterDepuisDebut(100);
console.assert(heure(820) === `+12${NB}min` && constat({ kind: 'altitudeMax', value: 900, index: 0 }, { series: { t: [820] } }).detail === `12${NB}min après le début`, 'temps écoulé');
compterDepuisDebut();
console.assert(/^\d\d:\d\d$/.test(heure(820)) && heure(null) === null, 'retour à l\'heure réelle');
console.assert(branche({ from: 'A', to: 'B', duration: 900, gs: 45, lostDuration: 1920 }, 1).temps.endsWith(`signal GPS perdu pendant 32${NB}min, non compté`) && !branche({ from: 'A', to: 'B', duration: 900, gs: 45, lostDuration: 0 }, 1).temps.includes('signal'), 'signal perdu');
console.assert(instant({ t: null, distance: 5926.4, alt: 701.04 }) === `à 3,2${NB}NM du début · altitude GPS 2\u202f300${NB}ft` && !instant({ t: 820, distance: 5926.4 }).includes('NM'), 'position sans heure');
