// Lecture des traces GPS (GPX, KML, IGC, CSV) et des navs prévues (GPX, .fpl). Fonctions pures, sans réseau.
// lireFichier(texte, nom, options) → { track, plan }
//   track : { name, source, hasTime, points: [{ t|null, lat, lon, alt|null }], warnings: [{ code, data? }] } ou null
//   plan  : { name, points: [{ name, lat, lon }], altitude: null, groundSpeed: null } ou null
//   t en secondes Unix, alt en mètres. Fichier ambigu : le résultat contient { question: { colonnes: [noms]|null, unite, fuseau } } ; on rappelle alors avec
//   options { cols: { lat, lon, t, alt } (numéros de colonnes), altUnit: 'm'|'ft', fuseau: 'utc'|'local' }.
// En cas d'échec : Error avec .code (format, kmz, illisible, vide, court), voir js/textes.js.
import { distance, M_PAR_FT } from './geo.js';

const V_MAX = 200; // m/s : au-delà, un saut entre deux points est une erreur GPS pour un avion léger
const erreur = (code, message) => Object.assign(new Error(message), { code });
const avis = (code, data) => (data ? { code, data } : { code });

export function lireFichier(texte, nom = '', options = {}) {
  const s = texte.replace(/^\uFEFF/, ''), debut = s.slice(0, 4000);
  let r;
  if (/<(?:\w+:)?gpx[\s>]/i.test(debut)) r = lireGpx(s, options);
  else if (/<(?:\w+:)?kml[\s>]/i.test(debut)) r = lireKml(s, options);
  else if (/<(?:\w+:)?flight-plan[\s>]/i.test(debut)) r = lireFpl(s);
  else if (s.startsWith('PK')) throw erreur('kmz', 'Fichier compressé (KMZ ou ZIP).');
  else if (/\.igc$/i.test(nom) || (/^A[A-Z0-9]{3}/.test(s) && /^B\d{6}\d{7}[NS]/m.test(s))) r = lireIgc(s);
  else r = lireCsv(s, options);
  const name = nom.replace(/\.\w+$/, '');
  const plan = r.plan?.length >= 2 ? { name: r.nomPlan || name, points: r.plan, altitude: null, groundSpeed: null } : null;
  if (r.question) return { track: null, plan, question: r.question };
  const n = nettoyer(r.points), pts = n.points;
  if (pts.length < 2 && !plan) throw r.tronque ? erreur('illisible', 'Fichier XML incomplet.') : pts.length ? erreur('court', 'Une seule position.') : erreur('vide', 'Aucune position dans ce fichier.');
  if (pts.length < 2) return { track: null, plan };
  const warnings = [...r.warnings], hasTime = pts[0].t !== null;
  if (n.incoherents) warnings.push(avis('pointsIgnores', { nombre: n.incoherents }));
  const nVols = hasTime ? 1 + pts.filter((p, i) => i && p.t - pts[i - 1].t > 6 * 3600).length : 1;
  if (r.tronque) warnings.push(avis('fichierCoupe'));
  if (nVols > 1) warnings.push(avis('plusieursVols', { nombre: nVols }));
  if (!hasTime) warnings.push(avis('sansHeure'));
  if (pts.every((p) => p.alt === null)) warnings.push(avis('sansAltitude'));
  return { track: { name, source: r.source, hasTime, points: pts, warnings }, plan };
}

// --- XML : petit lecteur suffisant pour GPX et KML, identique dans Node et le navigateur ---
const ENTITES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decoder = (s) => s.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (m, e) => {
  if (e[0] !== '#') return ENTITES[e] ?? m;
  const c = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
  return c > 0 && c <= 0x10ffff ? String.fromCodePoint(c) : m;
});

export function lireXml(s) {
  const racine = { nom: '', attrs: {}, enfants: [], texte: '' }, pile = [racine];
  const re = /<!--(?:[\s\S]*?-->|[\s\S]*)|<!\[CDATA\[([\s\S]*?)(?:\]\]>|$)|<[?!][^>]*>|<\/([^\s>]+)\s*>|<([^\s/>]+)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>|([^<]+)/g;
  let m;
  while ((m = re.exec(s))) {
    const haut = pile[pile.length - 1];
    if (m[1] !== undefined) haut.texte += m[1];
    else if (m[2]) { if (pile.length > 1) pile.pop(); }
    else if (m[3]) {
      const attrs = {};
      for (const a of m[4].matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attrs[a[1]] = decoder(a[2] ?? a[3]);
      const e = { nom: m[3].replace(/^.*:/, ''), attrs, enfants: [], texte: '' };
      haut.enfants.push(e);
      if (!m[5]) pile.push(e);
    } else if (m[6]) haut.texte += decoder(m[6]);
  }
  racine.tronque = pile.length > 1;
  return racine;
}
const enfant = (e, nom) => e.enfants.find((c) => c.nom === nom);
const texte = (e, nom) => enfant(e, nom)?.texte.trim() || '';
function* tous(e, nom) { for (const c of e.enfants) { if (c.nom === nom) yield c; yield* tous(c, nom); } }

const nombre = (v) => { const s = String(v ?? '').trim(); return s === '' || !Number.isFinite(+s) ? null : +s; };
const instant = (v) => { const t = Date.parse(v) / 1000; return Number.isFinite(t) ? t : null; };
// Lit des dates ISO. Une heure sans fuseau est lue selon la réponse du pilote ; sans réponse, `demander` passe à vrai.
function horloge(fuseau) {
  const h = { demander: false, lire(v) {
    const m = /^(\d{4}-\d\d-\d\d)[T ]+(\d\d:\d\d(?::\d\d(?:\.\d+)?)?)\s*(Z|[+-]\d\d(?::?\d\d)?)?$/i.exec(v.trim());
    if (!m) return instant(v);
    if (!m[3] && !fuseau) h.demander = true;
    const zone = m[3] ? m[3].toUpperCase().replace(/^(.\d\d):?(\d\d)?$/, (_, a, b) => `${a}:${b ?? '00'}`) : fuseau === 'local' ? '' : 'Z';
    return instant(`${m[1]}T${m[2]}${zone}`);
  } };
  return h;
}
const questionFuseau = { colonnes: null, unite: false, fuseau: true };

function lireGpx(s, options) {
  const x = lireXml(s), h = horloge(options.fuseau);
  const pt = (e, alt = true) => ({ lat: nombre(e.attrs.lat), lon: nombre(e.attrs.lon), ...(alt && { alt: nombre(texte(e, 'ele')) }) });
  const nomme = (e, i) => ({ name: texte(e, 'name') || `Point ${i + 1}`, ...pt(e, false) });
  const traces = [...tous(x, 'trk')].map((k) => [...tous(k, 'trkpt')].map((e) => ({ t: h.lire(texte(e, 'time')), ...pt(e) }))).filter((k) => k.length);
  const routes = [...tous(x, 'rte')], warnings = [];
  // Des traces qui se suivent dans le temps forment un seul vol ; sinon on garde la plus longue.
  let points = traces.flat();
  const suivies = traces.every((k, i) => k[0].t !== null && (!i || k[0].t >= traces[i - 1].at(-1).t && k[0].t - traces[i - 1].at(-1).t < 1800));
  if (traces.length > 1 && !suivies) { points = traces.reduce((a, b) => (b.length > a.length ? b : a)); warnings.push(avis('plusieursTraces')); }
  if (routes.length > 1) warnings.push(avis('plusieursRoutes'));
  const plan = routes.length ? [...tous(routes[0], 'rtept')].map(nomme) : [];
  return { source: 'GPX', points, plan: plan.filter(valide), nomPlan: routes.length ? texte(routes[0], 'name') : '', warnings, tronque: x.tronque, ...(h.demander && { question: questionFuseau }) };
}

// Plan de vol Garmin : table de points, puis route qui les cite par identifiant.
function lireFpl(s) {
  const x = lireXml(s), table = new Map();
  for (const w of tous(x, 'waypoint')) table.set(texte(w, 'identifier'), { name: texte(w, 'identifier'), lat: nombre(texte(w, 'lat')), lon: nombre(texte(w, 'lon')) });
  const plan = [...tous(x, 'route-point')].map((e) => table.get(texte(e, 'waypoint-identifier'))).filter((p) => p && valide(p));
  const route = [...tous(x, 'route')][0];
  return { source: 'FPL', points: [], plan, nomPlan: route ? texte(route, 'route-name') : '', warnings: [] };
}

function lireKml(s, options) {
  const x = lireXml(s), points = [], h = horloge(options.fuseau);
  const warnings = [];
  for (const tr of tous(x, 'Track')) {
    const quand = tr.enfants.filter((e) => e.nom === 'when'), coord = tr.enfants.filter((e) => e.nom === 'coord');
    coord.forEach((c, i) => {
      const [lo, la, alt] = c.texte.trim().split(/\s+/).map(nombre);
      points.push({ t: quand[i] ? h.lire(quand[i].texte) : null, lat: la, lon: lo, alt: alt ?? null });
    });
  }
  if (!points.length) {
    // Sans gx:Track, on garde la ligne la plus longue : les autres sont souvent des ombres ou des repères.
    const lignes = [...tous(x, 'LineString')].map((l) => texte(l, 'coordinates').split(/\s+/).filter(Boolean).map((c) => {
      const [lo, la, alt] = c.split(',').map(nombre);
      return { t: null, lat: la, lon: lo, alt: alt ?? null };
    })).sort((a, b) => b.length - a.length);
    if (lignes.length) points.push(...lignes[0]);
    if (lignes.length > 1) warnings.push(avis('plusieursTraces'));
  }
  // Trace collée au sol : l'altitude 0 partout veut dire « pas d'altitude ».
  if (points.every((p) => !p.alt)) for (const p of points) p.alt = null;
  return { source: 'KML', points, plan: [], warnings, tronque: x.tronque, ...(h.demander && { question: questionFuseau }) };
}

// IGC (FAI) : B HHMMSS DDMMmmm[NS] DDDMMmmm[EW] [AV] altitude-pression(5) altitude-GNSS(5)
function lireIgc(s) {
  const points = [], decl = [], warnings = [], gps = [], baro = [];
  let jour = null, avant = -1, decalage = 0;
  const coord = (d, m, h) => (+d + +m / 60000) * (h === 'S' || h === 'W' ? -1 : 1);
  for (const l of s.split(/\r?\n/)) {
    let m;
    if ((m = /^HFDTE(?:DATE:?)?\s*(\d\d)(\d\d)(\d\d)/i.exec(l))) {
      // Années sur deux chiffres : 80 à 99 = 19xx.
      jour ??= Date.UTC((+m[3] >= 80 ? 1900 : 2000) + +m[3], m[2] - 1, +m[1]);
    } else if ((m = /^B(\d\d)(\d\d)(\d\d)(\d\d)(\d{5})([NS])(\d{3})(\d{5})([EW])([AV])(-\d{4}|\d{5})(-\d{4}|\d{5})/.exec(l))) {
      const sec = +m[1] * 3600 + +m[2] * 60 + +m[3];
      if (avant - sec > 43200) decalage += 86400; // passage de minuit UTC
      avant = sec;
      gps.push(m[10] === 'A' && +m[12] !== 0 ? +m[12] : null); baro.push(+m[11]);
      points.push({ t: (jour ?? 0) / 1000 + sec + decalage, lat: coord(m[4], m[5], m[6]), lon: coord(m[7], m[8], m[9]), alt: null });
    } else if ((m = /^C(\d\d)(\d{5})([NS])(\d{3})(\d{5})([EW])(.*)/.exec(l))) {
      decl.push({ name: m[7].trim() || `Point ${decl.length + 1}`, lat: coord(m[1], m[2], m[3]), lon: coord(m[4], m[5], m[6]) });
    }
  }
  if (jour === null && points.length) warnings.push(avis('sansDate'));
  // Une seule référence par vol : le GPS s'il couvre au moins la moitié des points (les autres restent vides), sinon la pression partout.
  const sansGps = gps.filter((a) => a === null).length, alts = sansGps <= gps.length / 2 ? gps : baro;
  points.forEach((p, i) => { p.alt = alts[i]; });
  if (alts === baro) warnings.push(avis('altitudePression', { nombre: sansGps }));
  return { source: 'IGC', points, plan: decl.filter((p) => valide(p) && (p.lat || p.lon)), warnings };
}

// CSV : on cherche la ligne d'en-tête qui contient une latitude et une longitude.
const COLONNES = {
  lat: /^lat(itude)?\b/, lon: /^(lon|lng|long)(gitude)?\b/,
  alt: /^(alt(itude)?|ele(vation)?|altmsl|alt ?gps|gps ?alt(itude)?)\b/,
  t: /^(timestamp|date ?time|((utc|gps|local) )?(time|heure)|utc(?! date)|horodatage)\b/, date: /^((lcl|utc|gps|local) )?date(?! ?time)\b/, heure: /^lcl time\b/, utc: /^utcofst\b/, ecoule: /^(elapsed|temps|duree|durée|sec|seconds?|secondes?)\b/,
};
const COUPLE = /^\s*(-?\d+\.\d+)\s*[,; ]\s*(-?\d+\.\d+)\s*$/; // « 47.5,-1.5 » dans une seule colonne
function lireCsv(s, options) {
  const lignes = s.split(/\r?\n/).filter((l) => l.trim());
  let secours = null;
  for (let i = 0; i < Math.min(lignes.length, 50); i++) {
    const sep = [';', '\t', ','].find((c) => lignes[i].split(c).length > 1);
    if (!sep) continue;
    const noms = couper(lignes[i], sep).map((c) => c.trim());
    const tetes = noms.map((c) => c.toLowerCase().replace(/_/g, ' '));
    let col = {};
    if (options.cols) {
      if (noms.length < 3 || couper(lignes[i + 1] || '', sep).length !== noms.length) continue;
      col = Object.fromEntries(Object.entries(options.cols).filter(([, v]) => v !== null && v !== undefined));
    } else for (const [k, re] of Object.entries(COLONNES)) { const j = tetes.findIndex((c) => re.test(c)); if (j >= 0) col[k] = j; }
    if (!options.cols && (col.lat === undefined || col.lon === undefined)) {
      const suivantes = lignes.slice(i + 1, i + 3).map((l) => couper(l, sep)), j = noms.findIndex((_, k) => suivantes.length && suivantes.every((c) => COUPLE.test(c[k])));
      if (j >= 0) Object.assign(col, { lat: j, lon: j });
    }
    if (col.lat !== undefined && col.lon !== undefined) return csvPoints(lignes, i, sep, tetes, col, options);
    // Tableau régulier d'au moins trois colonnes, mais en-tête inconnu : on demandera au pilote.
    if (!secours && noms.length >= 3 && lignes.length > i + 2 && [1, 2].every((k) => couper(lignes[i + k], sep).length === noms.length)) secours = noms;
  }
  if (secours) return { question: { colonnes: secours, unite: false, fuseau: false } };
  throw erreur('format', 'Format non reconnu.');
}
function couper(l, sep) {
  const r = []; let c = '', q = false;
  for (const ch of l) { if (ch === '"') q = !q; else if (ch === sep && !q) { r.push(c); c = ''; } else c += ch; }
  r.push(c);
  return r;
}
function csvPoints(lignes, i, sep, tetes, col, options) {
  const warnings = [], virgule = sep !== ',';
  const num = (v) => nombre(virgule ? String(v ?? '').replace(',', '.') : v);
  // L'unité vient de l'en-tête ou de la ligne d'unités juste au-dessus (fichiers Garmin).
  const unites = i ? couper(lignes[i - 1], sep).map((c) => c.toLowerCase().trim()) : [];
  let facteur = 1, unite = false;
  if (col.alt !== undefined) {
    const u = `${tetes[col.alt]} ${unites.length === tetes.length ? unites[col.alt] : ''}`;
    if (options.altUnit) facteur = options.altUnit === 'ft' ? M_PAR_FT : 1;
    else if (/\b(ft|feet|pieds)\b/.test(u)) facteur = M_PAR_FT;
    else if (!/(^|[^a-zà-ÿ])(m|meters?|metres?|mètres?)($|[^a-zà-ÿ])/.test(u)) unite = true;
  }
  const points = [], h = horloge(options.fuseau), rangs = lignes.slice(i + 1).map((l) => couper(l, sep));
  const couple = col.lat === col.lon, inverse = couple && /^(lon|lng)/.test(tetes[col.lat]);
  const lieu = (c) => {
    const p = couple ? COUPLE.exec(c[col.lat] || '')?.slice(1).map(Number) : [num(c[col.lat]), num(c[col.lon])];
    if (!p || p[0] === null || p[1] === null) return null;
    return inverse ? { lat: p[1], lon: p[0] } : { lat: p[0], lon: p[1] };
  };
  // Date et heure : une seule colonne, ou deux.
  const jourSeul = col.date !== undefined && !rangs.some((c) => /\d:\d\d/.test(c[col.date] || ''));
  const cHeure = col.heure ?? col.t ?? (jourSeul ? col.ecoule : col.date) ?? col.date ?? col.ecoule, cDate = col.date === cHeure ? undefined : col.date;
  const zoneUtc = cHeure !== undefined && /\b(utc|gmt)\b/.test(tetes[cHeure]) ? 'Z' : '';
  const lireDate = lecteurDates(rangs.flatMap((c) => [c[cDate], c[cHeure]]));
  const ecoule = cHeure === undefined ? 0 : secondesEcoulees(rangs.map((c) => [(c[cHeure] || '').trim(), lieu(c)]).filter(([v, p]) => v && p && valide(p)), tetes[cHeure], num);
  if (ecoule) warnings.push(avis('tempsEcoule'));
  let sansDate = false, avant = -1, jours = 0;
  const lireInstant = (c) => {
    const v = (c[cHeure] || '').trim(), n = num(v);
    if (n !== null && ecoule) return n * ecoule;
    if (cHeure === col.ecoule) return null;
    if (n !== null) return n > 1e11 ? n / 1000 : n > 1e8 ? n : null; // ms ou s depuis 1970
    const m = /^(?:(\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4})(?:[T ]\s*|$))?(?:(\d{1,2}):(\d\d)(?::(\d\d(?:[.,]\d+)?))?\s*([ap]m)?)?\s*(Z|[+-]\d\d(?::?\d\d)?)?$/i.exec(v);
    if (!m || !m[2]) return null;
    const heure = m[5] ? (+m[2] % 12) + (/p/i.test(m[5]) ? 12 : 0) : +m[2], s = (m[4] || '00').replace(',', '.');
    const brute = m[1] || (cDate !== undefined && (c[cDate] || '').trim());
    let jour = brute ? lireDate(brute) : null, plus = 0;
    if (brute && !jour) return null;
    if (!jour) {
      const sec = heure * 3600 + +m[3] * 60 + +s;
      if (avant - sec > 43200) jours++; // passage de minuit
      avant = sec; plus = jours * 86400; jour = '1970-01-01'; sansDate = true;
    }
    const z = m[6] || (/^[+-]\d\d:?\d\d$/.test((c[col.utc] || '').trim()) ? c[col.utc].trim() : zoneUtc);
    const t = h.lire(`${jour}T${String(heure).padStart(2, '0')}:${m[3]}:${s}${z}`);
    return t === null ? null : t + plus;
  };
  for (const c of rangs) {
    const p = lieu(c), a = col.alt === undefined ? null : num(c[col.alt]);
    if (!p) continue;
    points.push({ t: cHeure === undefined ? null : lireInstant(c), ...p, alt: a === null ? null : a * facteur });
  }
  if (sansDate) warnings.push(avis('sansDate'));
  const fuseau = h.demander;
  if (unite || fuseau) return { question: { colonnes: null, unite, fuseau } };
  return { source: 'CSV', points, plan: [], warnings };
}

// Secondes écoulées depuis un départ : rend le facteur vers les secondes, ou 0 si le doute est permis (HHMMSS, date Excel, minutes, numéro de ligne).
// R : [[texte, { lat, lon }]]. Il faut des nombres croissants et un début sous une heure. Si l'en-tête n'annonce pas l'unité, il faut aussi
// un pas médian de 30 s au plus et des vitesses d'avion léger.
const V_LEGER = 120; // m/s : plus prudent que V_MAX, car ici c'est l'unité qui est en doute
function secondesEcoulees(R, tete, num) {
  const N = R.map(([v]) => num(v)), facteur = /\b(ms|millis\w*)\b/.test(tete) ? 0.001 : 1, sure = facteur < 1 || /\b(s|secs?|seconds?|secondes?)\b/.test(tete);
  if (N.length < 2 || /\b(min|minutes?|h|hours?)\b/.test(tete) || R.some(([v]) => /^0\d/.test(v)) || N.some((n, i) => n === null || (i && n < N[i - 1]))) return 0;
  if (N[0] < 0 || N[0] * facteur >= 3600 || N.at(-1) === N[0]) return 0;
  if (sure) return facteur;
  const trie = (v) => v.sort((a, b) => a - b), pas = trie(N.slice(1).map((n, i) => n - N[i]).filter((d) => d > 0));
  if (pas[pas.length >> 1] > 30) return 0;
  // Vitesses sur dix points quand la trace est longue : le bruit GPS pèse moins.
  const k = N.length > 100 ? 10 : 1, P = R.map(([, p]) => p), v = [];
  let trajet = 0;
  for (let i = k; i < N.length; i++) if (N[i] > N[i - k]) v.push(distance(P[i - k], P[i]) / (N[i] - N[i - k]));
  for (let i = k; i < N.length; i += k) trajet += distance(P[i - k], P[i]);
  const haute = trie(v)[Math.floor(0.95 * (v.length - 1))];
  return haute > V_LEGER || (haute < 10 && trajet > 3000) ? 0 : 1;
}

// Dates en AAAA-MM-JJ. Une année sur deux chiffres n'est lue qu'à partir de 15 (2015), en dernière position. Pour 01/06/2026, l'ordre jour/mois est celui qui convient à toutes les dates du fichier ;
// si les deux conviennent, celui qui donne la durée la plus courte, puis jour/mois. Une date impossible donne null.
function lecteurDates(cellules) {
  const deux = (n) => String(n).padStart(2, '0');
  const iso = (a, m, j) => { const d = new Date(Date.UTC(a, m - 1, j)); return d.getUTCMonth() === m - 1 && d.getUTCDate() === +j ? `${a}-${deux(m)}-${deux(j)}` : null; };
  const lire = (v, moisDabord) => {
    let m;
    if ((m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/.exec(v))) return iso(m[1], m[2], m[3]);
    if ((m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d\d)(?!\d)/.exec(v))) {
      const a = m[3].length === 2 ? 2000 + +m[3] : +m[3];
      if (a < 2015 && m[3].length === 2) return null;
      return moisDabord ? iso(a, m[1], m[2]) : iso(a, m[2], m[1]);
    }
    return null;
  };
  const vues = [...new Set(cellules.map((c) => /^\s*(\d{1,2}[-/.]\d{1,2}[-/.](?:\d{4}|\d\d))(?!\d)/.exec(c || '')?.[1]).filter(Boolean))];
  const duree = (moisDabord) => {
    const T = vues.map((v) => Date.parse(lire(v, moisDabord)));
    return T.some(Number.isNaN) ? Infinity : T.reduce((a, b) => Math.max(a, b), -Infinity) - T.reduce((a, b) => Math.min(a, b), Infinity);
  };
  const moisDabord = vues.length > 0 && duree(true) < duree(false);
  return (v) => lire(v, moisDabord);
}

const valide = (p) => p.lat !== null && p.lon !== null && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180;

// Trie par heure, retire doublons, points hors limites et pics isolés.
export function nettoyer(bruts) {
  let pts = bruts.filter((p) => valide(p) && (p.lat !== 0 || p.lon !== 0));
  // Une trace où une partie seulement des points a une heure : on ne garde que les points datés s'ils dominent.
  const dates = pts.filter((p) => p.t !== null);
  const avecHeure = dates.length > pts.length / 2;
  pts = avecHeure ? dates.sort((a, b) => a.t - b.t) : pts.map((p) => ({ ...p, t: null }));
  const doublons = (p, q) => (avecHeure ? p.t === q.t : p.lat === q.lat && p.lon === q.lon && p.alt === q.alt);
  let incoherents = bruts.length - pts.length;
  pts = pts.filter((p, i) => !i || !doublons(p, pts[i - 1]));
  if (avecHeure) {
    const avant = pts.length;
    pts = garderCoherents(sansGel(garderEpoque(pts)));
    incoherents += avant - pts.length;
  }
  const alt = sansPics(pts, avecHeure);
  incoherents += alt.filter((a, i) => a !== pts[i].alt).length;
  pts = pts.map((p, i) => (p.alt === alt[i] ? p : { ...p, alt: alt[i] }));
  return { points: pts, incoherents };
}

// Horloge du GPS pas encore réglée : retire les dates d'avant 1990 si d'autres sont plausibles, et les miettes
// (10 points au plus, moins de 5 % du total) à plus d'un jour du reste. Un vrai vol n'est jamais retiré.
function garderEpoque(pts) {
  const blocs = [], ANNEE_1990 = 631152000, ancien = (b) => b[0].t < ANNEE_1990;
  pts.forEach((p, i) => { if (!i || p.t - pts[i - 1].t > 86400) blocs.push([]); blocs.at(-1).push(p); });
  const recent = blocs.some((b) => !ancien(b));
  return blocs.filter((b) => !(recent && ancien(b)) && (b.length > 10 || b.length >= 0.05 * pts.length)).flat();
}
// GPS figé : la même position est répétée, puis la vraie est rattrapée d'un bond. On garde la première et on retire les copies.
function sansGel(pts) {
  const r = [], v = (a, b) => distance(a, b) / Math.max(0.5, b.t - a.t);
  for (let i = 0; i < pts.length;) {
    let j = i;
    while (j + 1 < pts.length && pts[j + 1].lat === pts[i].lat && pts[j + 1].lon === pts[i].lon) j++;
    const suivant = pts[j + 1], fige = j > i && suivant && v(pts[j], suivant) > 80 && v(pts[i], suivant) <= V_MAX;
    r.push(...(fige ? [pts[i]] : pts.slice(i, j + 1)));
    i = j + 1;
  }
  return r;
}
// Coupe la trace aux sauts impossibles, puis garde la chaîne de morceaux compatibles qui a le plus de points.
// Deux longs morceaux sont gardés même si le saut entre eux est impossible : `saut` le signale, et il compte comme un trou GPS.
const LONG = 20;
function garderCoherents(pts) {
  const possible = (a, b) => distance(a, b) <= V_MAX * Math.max(0.5, b.t - a.t);
  const M = [];
  pts.forEach((p, i) => { if (!i || !possible(pts[i - 1], p)) M.push([]); M.at(-1).push(p); });
  if (M.length < 2) return pts;
  // La fin de la trace est gardée dès 3 points. Un début aussi court est un GPS qui n'a pas encore trouvé sa position : il est écarté.
  const garde = (k) => M[k].length >= (k === M.length - 1 ? 3 : LONG);
  // Franchir un saut impossible coûte 60 points : un groupe plus petit qui part puis revient ne vaut pas ce prix.
  const prix = (q, k) => (possible(M[q].at(-1), M[k][0]) || k === M.length - 1 ? 0 : 60);
  const lie = (q, k) => possible(M[q].at(-1), M[k][0]) || (garde(q) && garde(k));
  const total = [], de = [];
  M.forEach((m, k) => {
    total[k] = m.length; de[k] = -1;
    for (let q = k - 1; q >= Math.max(0, k - 200); q--) {
      const n = total[q] + m.length - prix(q, k);
      if (n > total[k] && lie(q, k)) { total[k] = n; de[k] = q; }
    }
  });
  const r = [];
  for (let k = total.reduce((m, x, i) => (x > total[m] ? i : m), 0); k >= 0; k = de[k]) {
    const q = de[k], saut = q >= 0 && !possible(M[q].at(-1), M[k][0]);
    r.unshift(saut ? [{ ...M[k][0], saut: true }, ...M[k].slice(1)] : M[k]);
  }
  return r.flat();
}
// Altitudes sans les pics : un point très loin de la médiane de ses vingt voisins devient null, jamais une valeur inventée.
function sansPics(pts, avecHeure) {
  // Pic d'un seul point : plus de 100 m d'écart avec ses deux voisins, à 5 s au plus et d'accord entre eux à 40 m près.
  const isole = (i) => {
    const a = pts[i - 1], p = pts[i], b = pts[i + 1];
    return avecHeure && a && b && a.alt !== null && b.alt !== null && b.t - a.t <= 10 && Math.abs(a.alt - b.alt) < 40 && Math.min(Math.abs(p.alt - a.alt), Math.abs(p.alt - b.alt)) > 100;
  };
  return pts.map((p, i) => {
    if (p.alt === null || isole(i)) return null;
    const a = Math.max(0, Math.min(i - 10, pts.length - 21)), V = pts.slice(a, a + 21), alts = V.map((v) => v.alt).filter((x) => x !== null).sort((x, y) => x - y);
    if (alts.length < 5) return p.alt;
    const seuil = avecHeure ? Math.max(300, 15 * (V.at(-1).t - V[0].t)) : 2000;
    return Math.abs(p.alt - alts[alts.length >> 1]) > seuil ? null : p.alt;
  });
}
