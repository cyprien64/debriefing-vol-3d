// Branchement de la page : import, débriefing, lecture, réglages. Les calculs sont dans analyse.js, les textes dans textes.js.
import { lireFichier } from './trace.js';
import { attitudes } from './attitude.js';
import { analyser } from './analyse.js';
import { altitudesSol } from './relief.js';
import { ecartAngle, M_PAR_FT, M_PAR_NM, MS_PAR_KT } from './geo.js';
import { creerProfil } from './profil.js';
import * as T from './textes.js';

const $ = (id) => document.getElementById(id), tous = (s, e = document) => [...e.querySelectorAll(s)];
const montrer = (id, oui) => { $(id).hidden = !oui; };
const V_SANS_HEURE = 45; // m/s : vitesse de défilement d'une trace sans heure, qui n'a pas de vitesse réelle

// --- État ---
let vol = null;        // { track, plan, ground, r, x[], classes[] }
let instant = 0;       // abscisse courante : s depuis le début, ou m si la trace n'a pas d'heure
let lecture = false, camera = 'libre', vue = null, terrains = null, numero = 0;
const CLE = 'debrief3d.reglages'; // seules les tolérances sont gardées, jamais une trace
const reglages = { route: null, altitude: null, temps: null, caler: true };
try { Object.assign(reglages, JSON.parse(localStorage.getItem(CLE)) || {}); } catch { /* stockage bloqué ou abîmé */ }
const profil = creerProfil($('profil'));

// --- Messages ---
function dire(titre, texte = '') { $('message-titre').textContent = titre; $('message-texte').textContent = texte; montrer('message', true); }
const direErreur = (e) => { const m = T.erreur(e?.code); dire(m.titre, m.texte); if (!e?.code) console.error(e); };
$('message-fermer').onclick = () => montrer('message', false);
tous('[data-fermer]').forEach((b) => { b.onclick = () => b.closest('dialog').close('annuler'); });

// --- Import ---
const lireTexte = async (f) => { try { return await f.text(); } catch { throw Object.assign(new Error('lecture'), { code: 'illisible' }); } };
async function importer(f) {
  montrer('message', false); montrer('chargement', true);
  try {
    const texte = await lireTexte(f);
    let r = lireFichier(texte, f.name), options = {};
    while (r.question) {
      montrer('chargement', false);
      const rep = await demanderColonnes(r.question);
      if (!rep) return;
      options = { ...options, ...rep }; montrer('chargement', true);
      r = lireFichier(texte, f.name, options);
    }
    if (!r.track) throw Object.assign(new Error('route seule'), { code: 'vide' });
    await ouvrir(r.track, r.plan);
  } catch (e) { direErreur(e); } finally { montrer('chargement', false); }
}
function demanderColonnes(q) {
  const dlg = $('dlg-colonnes');
  montrer('bloc-colonnes', !!q.colonnes); montrer('bloc-unite', q.unite); montrer('bloc-fuseau', q.fuseau); montrer('colonnes-erreur', false);
  $('colonnes-texte').textContent = T.questionFichier?.(q) ?? '';
  $('unite-alt').value = ''; $('fuseau').value = '';
  if (q.colonnes) for (const id of ['col-lat', 'col-lon', 'col-heure', 'col-alt']) $(id).replaceChildren(new Option('—', ''), ...q.colonnes.map((c, i) => new Option(c || `${i + 1}`, i)));
  return new Promise((fini) => {
    let rep = null;
    $('form-colonnes').onsubmit = (e) => {
      const n = (id) => ($(id).value === '' ? null : +$(id).value);
      rep = {};
      if (q.colonnes) rep.cols = { lat: n('col-lat'), lon: n('col-lon'), t: n('col-heure'), alt: n('col-alt') };
      if (q.unite) rep.altUnit = $('unite-alt').value;
      if (q.fuseau) rep.fuseau = $('fuseau').value;
      if ((rep.cols && (rep.cols.lat === null || rep.cols.lon === null || rep.cols.lat === rep.cols.lon)) || rep.altUnit === '' || rep.fuseau === '') {
        e.preventDefault(); rep = null;
        $('colonnes-erreur').textContent = T.COLONNES_ERREUR ?? 'Réponds à chaque question pour continuer.'; montrer('colonnes-erreur', true);
      }
    };
    dlg.onclose = () => fini(rep);
    dlg.showModal();
  });
}
const choisir = (id, f) => { $(id).onchange = (e) => { const x = e.target.files[0]; e.target.value = ''; if (x) f(x); }; return () => $(id).click(); };
$('btn-importer').onclick = $('btn-autre').onclick = choisir('fichier-trace', importer);
addEventListener('dragover', (e) => { e.preventDefault(); $('depot').classList.add('survol'); });
addEventListener('dragleave', (e) => { if (!e.relatedTarget) $('depot').classList.remove('survol'); });
addEventListener('drop', (e) => { e.preventDefault(); $('depot').classList.remove('survol'); if (e.dataTransfer.files[0]) importer(e.dataTransfer.files[0]); });
$('btn-demo').onclick = async () => {
  montrer('message', false); montrer('chargement', true);
  try { const { volDemo } = await import('./demo.js'), d = volDemo(); await ouvrir(d.track, d.plan); } catch (e) { direErreur(e); } finally { montrer('chargement', false); }
};

// --- Ouverture d'un vol ---
const delai = (p, ms) => Promise.race([p, new Promise((ok) => { setTimeout(ok, ms, null); })]);
async function ouvrir(track, plan) {
  const n = ++numero;
  lire(false); fermerSaisies();
  terrains ??= delai(fetch('data/terrains.json').then((r) => (r.ok ? r.json() : null)).then((j) => j?.airfields ?? null).catch(() => null), 6000);
  const sol = altitudesSol(track.points).catch(() => null);
  const [ground, airfields] = await Promise.all([delai(sol, 6000), terrains]);
  if (n !== numero) return;
  vol = { track, plan, ground: ground?.some((x) => x !== null) ? ground : null, airfields };
  T.compterDepuisDebut(track.warnings?.some((w) => w.code === 'tempsEcoule') ? track.points[0].t : null);
  document.body.dataset.ecran = 'debriefing';
  $('nom-vol').textContent = track.name || track.source;
  montrer('badge-invente', track.source === 'DEMO');
  await preparerVue();
  calculer(); instant = 0; allerA(0);
  vue?.cadrer(false);
  $('contenu').focus({ preventScroll: true });
  // Relief arrivé après le délai : on complète sans bloquer l'ouverture.
  if (!vol.ground) sol.then((g) => { if (n === numero && g?.some((x) => x !== null)) { vol.ground = g; calculer(); allerA(instant); } });
}
async function preparerVue() {
  if (vue) return;
  try {
    const { creerVue } = await import('./vue3d.js');
    vue = creerVue($('vue3d'), { surErreurFond: () => { $('vue3d-secours').textContent = T.SECOURS_3D.reseau; montrer('vue3d-secours', true); } });
    vue.fond($('fond').value); vue.exagerer(+$('exageration').value);
    vue.surLibre(() => choisirCamera('libre'));
  } catch (e) { console.error(e); $('vue3d-secours').textContent = T.SECOURS_3D.webgl; montrer('vue3d-secours', true); }
}

// --- Calculs et affichage ---
function calculer() {
  const { track, plan, ground, airfields } = vol, r = analyser(track, plan, { ground, airfields, calerAltitude: reglages.caler }), s = r.series;
  vol.r = r; vol.att = attitudes(s);
  vol.x = track.hasTime ? s.t.map((t) => t - s.t[0]) : s.dist;
  const hors = (v, tol) => tol !== null && v !== null && Math.abs(v) > tol;
  vol.classes = s.gap.map((trou, i) => (trou ? 2 : hors(s.xtk[i], reglages.route) || hors(s.altDev[i], reglages.altitude) ? 1 : 0));
  // Sans altitude : la trace suit le relief.
  const sol = combler(s.ground, 0);
  vol.sol = sol; vol.alt = s.alt.every((a) => a === null) ? sol : combler(s.alt, 0);
  vue?.montrer(track.points, vol.alt, sol, s.dist, vol.classes); vue?.route(plan?.points ?? []);
  profil.montrer({ series: s, x: vol.x, classes: vol.classes }, plan?.altitude ?? null); profilVide();
  // Sans heure, le curseur compte des mètres : une flèche avance d'un centième de la trace.
  const pasCurseur = track.hasTime ? 1 : Math.max(1, Math.ceil(vol.x.at(-1) / 100));
  $('instant').step = pasCurseur; $('instant').max = track.hasTime ? Math.floor(vol.x.at(-1)) : pasCurseur * 100;
  montrer('legende-prevu', !!plan); montrer('legende-ecart', vol.classes.includes(1)); montrer('legende-trou', vol.classes.includes(2));
  rubriques(r);
}
function combler(v, defaut) {
  const r = [...v]; let d = r.find((x) => x !== null) ?? defaut;
  for (let i = 0; i < r.length; i++) if (r[i] === null) r[i] = d; else d = r[i];
  return r;
}
function remplir(modele, champs) {
  const e = $(modele).content.firstElementChild.cloneNode(true);
  for (const [k, v] of Object.entries(champs)) { const c = e.querySelector(`[data-c="${k}"]`); c.textContent = v; c.hidden = !v; }
  return e;
}
function ligneCliquable(modele, champs, index, fin) {
  const e = remplir(modele, champs), b = e.querySelector('button');
  if (index === null || index === undefined) b.disabled = true;
  else { b.dataset.i = index; b.dataset.j = fin ?? index; b.onclick = () => { lire(false); allerA(vol.x[index]); marquer(b); }; }
  return e;
}
const marquer = (b) => tous('[aria-current]', $('debriefing')).concat(b ?? []).forEach((x) => (x === b ? x.setAttribute('aria-current', 'true') : x.removeAttribute('aria-current')));
function rubriques(r) {
  const s = r.series, tol = { route: reglages.route, altitude: reglages.altitude, temps: reglages.temps };
  const C = r.highlights.map((h) => [T.constat(h, r), h]).filter(([t]) => t);
  $('liste-retenir').replaceChildren(...C.map(([t, h]) => ligneCliquable('m-constat', t, h.index)));
  $('retenir-vide').textContent = T.VIDES.retenir; montrer('retenir-vide', !C.length); montrer('retenir-aide', !!C.length);
  $('chiffres').replaceChildren(...T.chiffres(r.summary).map((c) => remplir('m-chiffre', c)));
  const note = s.alt.some((a) => a !== null) ? T.correctionAltitude(r.altCorrected ? r.altCorrection : null, r.altCorrectionFrom) : '';
  $('note-altitude').textContent = note; montrer('note-altitude', !!note);
  const g = r.summary.gaps, A = [...vol.track.warnings, ...r.warnings, ...(g.length ? [{ code: 'trou', data: { nombre: g.length, duree: g.reduce((t, x) => t + x.duration, 0) } }] : [])].map((w) => T.avertissement(w.code, w.data)).filter(Boolean);
  $('avertissements').replaceChildren(...A.map((t) => Object.assign(document.createElement('li'), { textContent: t }))); montrer('avertissements', !!A.length);
  $('liste-branches').replaceChildren(...r.legs.map((l, k) => ligneCliquable('m-branche', T.branche(l, k + 1, tol), l.iStart, l.iEnd)));
  montrer('branches-vide', !r.legs.length);
  const v = T.vent(r.wind);
  $('vent-valeur').textContent = v.valeur ?? ''; $('vent-fiabilite').textContent = v.fiabilite ?? ''; $('vent-vide').textContent = v.vide ?? '';
  montrer('vent-valeur', v.ok); montrer('vent-fiabilite', v.ok); montrer('vent-vide', !v.ok);
  $('liste-arrivees').replaceChildren(...r.arrivals.map((a) => ligneCliquable('m-arrivee', T.arrivee(a, s.t[a.index]), a.iStart, a.index)));
  $('arrivees-vide').textContent = T.VIDES.arrivees; montrer('arrivees-vide', !r.arrivals.length);
}
const profilVide = () => { const g = $('grandeur').value; $('profil-vide').textContent = T.PROFIL_VIDE[g]; montrer('profil-vide', !profil.visible); };

// --- Instant courant : partagé par la 3D, le profil et les rubriques ---
function trouver(x) { let a = 0, b = vol.x.length - 1; while (b - a > 1) { const m = (a + b) >> 1; if (vol.x[m] <= x) a = m; else b = m; } return a; }
// Sous le relief : petite erreur GPS ramenée à 0, au-delà la hauteur n'a pas de sens.
const hauteurSure = (h) => (h === null || h < -15 ? null : Math.max(0, h));
let dernierTexte = 0;
function allerA(x, dt = 0) {
  if (!vol) return;
  instant = Math.min(vol.x.at(-1), Math.max(0, x));
  const i = trouver(instant), j = Math.min(vol.x.length - 1, i + 1), k = j > i ? (instant - vol.x[i]) / (vol.x[j] - vol.x[i] || 1) : 0, s = vol.r.series, P = vol.track.points;
  const m = (v) => (v[i] === null || v[j] === null ? v[i] ?? v[j] : v[i] + (v[j] - v[i]) * k);
  const c = s.trackDeg[i], cap = c === null ? s.trackDeg[j] : s.trackDeg[j] === null ? c : c + ecartAngle(c, s.trackDeg[j]) * k;
  vue?.placer({ lat: P[i].lat + (P[j].lat - P[i].lat) * k, lon: P[i].lon + (P[j].lon - P[i].lon) * k, alt: m(vol.alt), sol: m(vol.sol), cap, roulis: m(vol.att.roulis), tangage: m(vol.att.tangage) }, dt);
  profil.placer(instant, m(s[$('grandeur').value]));
  const t = performance.now();
  if (dt && t - dernierTexte < 100) return; // les textes n'ont pas besoin de 60 mises à jour par seconde
  dernierTexte = t;
  // Pendant un trou GPS, on n'affiche pas de valeurs interpolées.
  const p = s.gap[j] && k > 0 && k < 1 ? { t: s.t[i] + (s.t[j] - s.t[i]) * k } : { t: m(s.t), alt: m(s.alt), agl: hauteurSure(m(s.agl)), gs: m(s.gs), vs: m(s.vs) };
  if (!vol.track.hasTime) p.distance = instant;
  $('valeurs').textContent = T.instantCourt(p); $('instant').value = instant; $('instant').setAttribute('aria-valuetext', T.instant(p));
}
const depuisPointeur = (e) => { const b = $('instant').getBoundingClientRect(); lire(false); marquer(null); allerA(((e.clientX - b.left) / b.width) * vol.x.at(-1)); };
$('instant').addEventListener('pointerdown', (e) => { if (e.button) return; e.preventDefault(); $('instant').focus({ preventScroll: true }); $('instant').setPointerCapture(e.pointerId); depuisPointeur(e); });
$('instant').addEventListener('pointermove', (e) => { if ($('instant').hasPointerCapture(e.pointerId)) depuisPointeur(e); });
$('instant').addEventListener('input', (e) => { lire(false); marquer(null); allerA(+e.target.value); });

// --- Lecture ---
let avant = 0;
function lire(oui) {
  if (oui === lecture) return;
  lecture = oui;
  const b = T.boutonLire(oui); $('btn-lire').setAttribute('aria-label', b.aide); $('btn-lire').querySelector('use').setAttribute('href', `icons/icones.svg#${b.icone}`);
  if (!oui) return;
  if (instant >= vol.x.at(-1)) instant = 0;
  marquer(null); avant = performance.now(); requestAnimationFrame(image);
}
function image(t) {
  if (!lecture) return;
  const dt = Math.min(0.25, Math.max(0, (t - avant) / 1000)); avant = t;
  allerA(instant + dt * +$('vitesse').value * (vol.track.hasTime ? 1 : V_SANS_HEURE), dt || 1e-3);
  if (instant >= vol.x.at(-1)) { lire(false); allerA(instant); } else requestAnimationFrame(image);
}
$('btn-lire').onclick = () => lire(!lecture);
$('grandeur').onchange = (e) => { profil.grandeur(e.target.value); profilVide(); allerA(instant); };

// --- Vue ---
function choisirCamera(c) { camera = c; tous('[data-camera]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.camera === c)); }
tous('[data-camera]').forEach((b) => { b.onclick = () => {
  choisirCamera(b.dataset.camera); if (!vue || !vol) return;
  const i = trouver(instant), p = vol.track.points[i]; vue.camera(camera, { ...p, alt: vol.alt[i], cap: vol.r.series.trackDeg[i], roulis: vol.att.roulis[i], tangage: vol.att.tangage[i] });
}; });
$('btn-cadrer').onclick = () => { if (camera === 'suivi') { choisirCamera('libre'); vue?.camera('libre'); } vue?.cadrer(); };
$('fond').onchange = (e) => { if (!vue) return; montrer('vue3d-secours', false); vue.fond(e.target.value); };
$('exageration').onchange = (e) => vue?.exagerer(+e.target.value);

// --- Onglets ---
const onglets = tous('[role="tab"]');
function ouvrirOnglet(o, focus) { onglets.forEach((x) => { const oui = x === o; x.setAttribute('aria-selected', oui); x.tabIndex = oui ? 0 : -1; $(x.getAttribute('aria-controls')).hidden = !oui; }); if (focus) o.focus(); }
onglets.forEach((o, i) => { o.onclick = () => ouvrirOnglet(o); o.onkeydown = (e) => { const k = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: onglets.length - 1 }[e.key]; if (k !== undefined) { e.preventDefault(); ouvrirOnglet(onglets.at(k % onglets.length), true); } }; });

// --- Nav prévue ---
let brouillon = null; // points de la nav en cours de saisie
function etatNav() { $('nav-etat').textContent = T.etatNav(brouillon); $('btn-nav-valider').disabled = !brouillon; montrer('btn-nav-retirer', !!vol?.plan); }
function ouvrirNav() {
  brouillon = vol.plan; montrer('nav-erreur', false);
  $('nav-altitude').value = brouillon?.altitude != null ? Math.round(brouillon.altitude / M_PAR_FT) : ''; $('nav-vitesse').value = brouillon?.groundSpeed != null ? Math.round(brouillon.groundSpeed / MS_PAR_KT) : '';
  etatNav(); $('dlg-nav').showModal();
}
$('btn-nav').onclick = $('btn-nav-vide').onclick = ouvrirNav;
$('btn-nav-fichier').onclick = choisir('fichier-nav', async (f) => {
  montrer('nav-erreur', false);
  const n = numero;
  try {
    const texte = await lireTexte(f);
    if (n !== numero) return;
    const { plan } = lireFichier(texte, f.name);
    if (!plan) throw Object.assign(new Error('sans route'), { code: 'navSansRoute' });
    brouillon = plan;
  } catch (e) { const m = T.erreur(e.code === 'vide' ? 'navSansRoute' : e.code); $('nav-erreur').textContent = `${m.titre} ${m.texte}`; montrer('nav-erreur', true); }
  etatNav();
});
const nombreSaisi = (id, facteur) => { const v = parseFloat($(id).value.replace(',', '.')); return Number.isFinite(v) && v >= 0 ? v * facteur : null; };
$('form-nav').onsubmit = () => {
  vol.plan = { ...brouillon, altitude: nombreSaisi('nav-altitude', M_PAR_FT), groundSpeed: nombreSaisi('nav-vitesse', MS_PAR_KT) || null };
  calculer(); allerA(instant); ouvrirOnglet($('onglet-branches'));
};
$('btn-nav-retirer').onclick = () => { vol.plan = null; $('dlg-nav').close('retirer'); calculer(); allerA(instant); };

// Pose des points sur la carte, vue de dessus.
let poses = [];
function majPose() { $('pose-texte').textContent = T.poseTexte(poses.length); $('pose-fin').disabled = poses.length < 2; $('pose-annuler').disabled = !poses.length; vue.route(poses); }
function finPose(garder) {
  delete document.body.dataset.pose; montrer('barre-pose', false); vue.poser(null);
  if (garder) brouillon = { name: '', points: poses, altitude: null, groundSpeed: null };
  vue.route(vol.plan?.points ?? []); vue.camera(camera); etatNav(); $('dlg-nav').showModal();
}
$('btn-nav-carte').onclick = () => {
  if (!vue) return;
  $('dlg-nav').close('carte'); lire(false); poses = []; document.body.dataset.pose = 'oui'; montrer('barre-pose', true);
  if (camera === 'suivi') choisirCamera('libre');
  vue.camera('dessus'); vue.poser((p) => { poses.push({ name: `P${poses.length + 1}`, ...p }); majPose(); }); majPose();
};
$('pose-annuler').onclick = () => { poses.pop(); majPose(); };
$('pose-abandon').onclick = () => finPose(false);
$('pose-fin').onclick = () => finPose(true);

// Un nouveau vol ferme ce qui concernait l'ancien : sinon sa nav s'appliquerait au nouveau.
function fermerSaisies() {
  if (document.body.dataset.pose) { delete document.body.dataset.pose; montrer('barre-pose', false); vue?.poser(null); }
  brouillon = null; poses = [];
  for (const id of ['dlg-nav', 'dlg-reglages']) if ($(id).open) $(id).close('annuler');
}

// --- Réglages ---
const TOLERANCES = [['tol-route', 'route', M_PAR_NM], ['tol-altitude', 'altitude', M_PAR_FT], ['tol-temps', 'temps', 60]];
$('btn-reglages').onclick = () => {
  for (const [id, k, f] of TOLERANCES) $(id).value = reglages[k] === null ? '' : +(reglages[k] / f).toFixed(2);
  $('caler-altitude').checked = reglages.caler; $('correction-texte').textContent = T.correctionAltitude(vol.r.altCorrected ? vol.r.altCorrection : null, vol.r.altCorrectionFrom);
  $('dlg-reglages').showModal();
};
$('form-reglages').onsubmit = () => {
  for (const [id, k, f] of TOLERANCES) reglages[k] = nombreSaisi(id, f);
  reglages.caler = $('caler-altitude').checked;
  try { localStorage.setItem(CLE, JSON.stringify(reglages)); } catch { /* stockage bloqué */ }
  calculer(); allerA(instant);
};
