import test from 'node:test';
import assert from 'node:assert/strict';
import { lireFichier, nettoyer } from '../js/trace.js';
import { voler, avancer, enTrace, enGpx } from './fabrique.js';
import { analyser } from '../js/analyse.js';
import { ERREURS, avertissement } from '../js/textes.js';
const pres = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) <= e, `${a} ≠ ${b}`);

test('GPX : trace, route et entités XML', () => {
  const r = lireFichier(`\uFEFF<?xml version="1.0"?><!-- x --><gpx xmlns:a="b"><rte><rtept lat="47" lon="-1"><name>A &amp; B</name></rtept><rtept lat="47.1" lon="-1"><name><![CDATA[C<D]]></name></rtept></rte>
  <trk><trkseg><trkpt lat="47.0" lon="-1.0"><ele>100</ele><time>2026-06-01T09:00:00Z</time></trkpt><trkpt lon='-1.001' lat='47.0'><ele>101.5</ele><time>2026-06-01T09:00:02Z</time></trkpt></trkseg></trk></gpx>`);
  assert.equal(r.track.source, 'GPX'); assert.equal(r.track.points.length, 2); assert.equal(r.track.points[1].alt, 101.5);
  assert.equal(r.track.points[1].t - r.track.points[0].t, 2);
  assert.deepEqual(r.plan.points.map((p) => p.name), ['A & B', 'C<D']);
});
test('GPX sans altitude ni heure : null, jamais 0', () => {
  const r = lireFichier('<gpx><trk><trkseg><trkpt lat="47" lon="-1"/><trkpt lat="47.1" lon="-1"/></trkseg></trk></gpx>');
  assert.equal(r.track.points[0].alt, null); assert.equal(r.track.points[0].t, null); assert.equal(r.track.warnings.map((w) => w.code).join(), 'sansHeure,sansAltitude');
});
test('IGC : coordonnées, minuit', () => {
  const r = lireFichier('AXXX001\r\nHFDTEDATE:010626,01\r\nB2359594730000N00130000WA0010000120\r\nB0000014730060N00130000WV0010100000\r\n', 'vol.igc');
  assert.equal(r.track.points.length, 2); pres(r.track.points[0].lat, 47.5); pres(r.track.points[0].lon, -1.5); pres(r.track.points[1].lat, 47.501);
  assert.equal(r.track.points[0].alt, 120);
  assert.equal(new Date(r.track.points[1].t * 1000).toISOString(), '2026-06-02T00:00:01.000Z');
});
test('KML : gx:Track daté, et LineString sans heure', () => {
  const r = lireFichier('<kml xmlns:gx="g"><gx:Track><when>2026-06-01T09:00:00Z</when><when>2026-06-01T09:00:05Z</when><gx:coord>-1 47 100</gx:coord><gx:coord>-1 47.001 110</gx:coord></gx:Track></kml>');
  assert.equal(r.track.points.length, 2); assert.equal(r.track.points[1].alt, 110);
  const l = lireFichier('<kml><LineString><coordinates>-1,47,100 -1,47.1,110</coordinates></LineString></kml>');
  assert.equal(l.track.points[0].t, null); assert.equal(l.track.points[1].lat, 47.1);
});
test('CSV : pieds, virgule décimale, fichier Garmin', () => {
  const r = lireFichier('x\nTimestamp,Latitude,Longitude,Altitude (ft)\n1780304400000,47,-1,1000\n1780304401000,47.0001,-1,1000\n');
  pres(r.track.points[0].alt, 304.8); assert.equal(r.track.points[0].t, 1780304400);
  const v = lireFichier('time;lat;lon;alt (m)\n2026-06-01T09:00:00Z;47,5;-1,5;100\n2026-06-01T09:00:01Z;47,5001;-1,5;100\n');
  pres(v.track.points[0].lat, 47.5); assert.equal(v.track.points[0].alt, 100);
  const g = lireFichier('#yyy-mm-dd, hh:mm:ss, hh:mm, degrees, degrees, ft msl\nLcl Date, Lcl Time, UTCOfst, Latitude, Longitude, AltMSL\n2026-06-01, 11:00:00, +02:00, 47.0, -1.0, 1000\n2026-06-01, 11:00:01, +02:00, 47.0001, -1.0, 1000\n');
  assert.equal(new Date(g.track.points[0].t * 1000).toISOString(), '2026-06-01T09:00:00.000Z'); pres(g.track.points[0].alt, 304.8);
});
test('CSV ambigu : on demande, puis la réponse est appliquée', () => {
  const s = 'time;lat;lon;alt\n2026-06-01 09:00:00;47,5;-1,5;1000\n2026-06-01 09:00:01;47,5001;-1,5;1000\n';
  assert.deepEqual(lireFichier(s, 'a.csv').question, { colonnes: null, unite: true, fuseau: true });
  const r = lireFichier(s, 'a.csv', { altUnit: 'ft', fuseau: 'utc' }); pres(r.track.points[0].alt, 304.8); assert.equal(r.track.points[0].t, Date.UTC(2026, 5, 1, 9) / 1000);
  const x = 'aa,bb,cc\n47,-1,5\n47.001,-1,5\n';
  assert.deepEqual(lireFichier(x).question.colonnes, ['aa', 'bb', 'cc']);
  assert.equal(lireFichier(x, '', { cols: { lat: 0, lon: 1 } }).track.points.length, 2);
});
test('Plan .fpl : ordre de la route, aller-retour', () => {
  const w = (id, la) => `<waypoint><identifier>${id}</identifier><lat>${la}</lat><lon>-1</lon></waypoint>`, p = (id) => `<route-point><waypoint-identifier>${id}</waypoint-identifier></route-point>`;
  const r = lireFichier(`<flight-plan xmlns="x"><waypoint-table>${w('A', 47)}${w('B', 47.5)}</waypoint-table><route><route-name>A-A</route-name>${p('A')}${p('B')}${p('A')}</route></flight-plan>`);
  assert.equal(r.track, null); assert.equal(r.plan.name, 'A-A'); assert.deepEqual(r.plan.points.map((x) => x.lat), [47, 47.5, 47]);
});
test('Fichiers refusés, avec un code connu de textes.js', () => {
  const code = (s, c) => assert.throws(() => lireFichier(s), (e) => e.code === c && !!ERREURS[c]);
  code('bonjour', 'format'); code('PK\u0003\u0004', 'kmz'); code('<gpx></gpx>', 'vide'); code('<gpx><trk><trkseg><trkpt lat="47" lon="-1"/></trkseg></trk></gpx>', 'court'); code('<gpx><trk><trkseg>', 'illisible'); code('', 'format');
  code('<kml><LineString><coordinates>-1,47</coordinates></LineString></kml>', 'court');
});
test('GPX : traces successives réunies, sinon la plus longue', () => {
  const k = (...p) => `<trk><trkseg>${p.map(([la, s]) => `<trkpt lat="${la}" lon="-1"><time>2026-06-01T09:00:${s}Z</time></trkpt>`).join('')}</trkseg></trk>`;
  assert.equal(lireFichier(`<gpx>${k([47, '00'], [47.0001, '01'])}${k([47.0002, '02'], [47.0003, '03'])}</gpx>`).track.points.length, 4);
  const r = lireFichier(`<gpx>${k([47, '00'], [47.0001, '05'])}${k([48, '01'], [48.0001, '02'], [48.0002, '03'])}</gpx>`).track;
  assert.equal(r.points.length, 3); assert.equal(r.warnings[0].code, 'plusieursTraces');
});
test('Nettoyage : pic GPS isolé, doublon, ordre', () => {
  const p = (t, la) => ({ t, lat: la, lon: -1, alt: 0 });
  const n = nettoyer([p(2, 47.0008), p(0, 47), p(1, 47.0004), p(1, 47.0004), p(3, 48), p(4, 47.0016)]);
  assert.deepEqual(n.points.map((x) => x.t), [0, 1, 2, 4]); assert.equal(n.incoherents, 1);
});
test('Nettoyage : deux faux points de suite, horloge de 1970, pic d\'altitude', () => {
  const P = Array.from({ length: 60 }, (_, i) => ({ t: 1e9 + i, lat: 47 + i * 0.0004, lon: -1, alt: 300 + i }));
  P[20] = { ...P[20], lat: 47.5 }; P[21] = { ...P[21], lat: 47.5 }; P[40] = { ...P[40], alt: 9000 };
  const n = nettoyer([{ t: 0, lat: 47, lon: -1, alt: 300 }, ...P]);
  assert.equal(n.points.length, 58); assert.equal(n.points[0].t, 1e9); assert.ok(n.points.every((p) => p.lat < 47.1 && (p.alt === null || p.alt < 400)));
  assert.equal(n.points.filter((p) => p.alt === null).length, 1); assert.equal(n.incoherents, 4);
});
const D = { lat: 47, lon: -1 }, volTest = () => voler({ depart: D, bruit: 1, cibles: [{ ...avancer(D, 0, 40000), h: 500 }, { ...avancer(D, 20000, 40000), h: 0, pente: true }] });
test('Nettoyage : un GPS figé 5 s ou 30 s ne coûte que les copies', () => {
  for (const n of [2, 4, 30]) {
    const pts = volTest().map((p, i, T) => (i > 700 && i <= 700 + n ? { ...p, lat: T[700].lat, lon: T[700].lon } : p)), r = nettoyer(pts);
    assert.equal(pts.length - r.points.length, n);
    assert.ok(Math.max(...analyser(enTrace(r.points)).series.gs) < 60);
  }
});
test('Nettoyage : deux longs morceaux incompatibles sont gardés, le saut est un trou GPS', () => {
  const pts = volTest().map((p, i) => (i > 700 ? { ...p, lat: p.lat + 0.2 } : p)), r = nettoyer(pts);
  assert.equal(r.points.length, pts.length);
  const a = analyser(enTrace(r.points)); assert.equal(a.summary.gaps.length, 1); assert.ok(a.summary.distance < 65000 && Math.max(...a.series.gs) < 60);
});
test('Nettoyage : des vols espacés de plusieurs jours sont tous gardés', () => {
  const un = volTest(), jour = 86400, decale = (P, d) => P.map((p) => ({ ...p, t: p.t + d * jour }));
  assert.equal(nettoyer(Array.from({ length: 21 }, (_, k) => decale(un, 2 * k)).flat()).points.length, 21 * un.length);
  assert.equal(nettoyer([...un.slice(0, 60), ...decale([...un, ...decale(un, 0.1)], 10)]).points.length, 60 + 2 * un.length);
});
test('Nettoyage : cinq altitudes fausses de suite deviennent null', () => {
  const n = nettoyer(volTest().map((p, i) => (i >= 500 && i < 505 ? { ...p, alt: 9000 } : p)));
  assert.equal(n.points.filter((p) => p.alt === null).length, 5); assert.ok(n.points.every((p) => p.alt === null || p.alt < 700));
});
test('Plusieurs vols dans un fichier : ouvert, avec un avertissement', () => {
  const un = volTest(), r = lireFichier(enGpx([0, 2, 4].flatMap((d) => un.map((p) => ({ ...p, t: p.t + d * 86400 }))))).track;
  assert.equal(r.points.length, 3 * un.length); assert.deepEqual(r.warnings.find((w) => w.code === 'plusieursVols').data, { nombre: 3 });
  assert.match(avertissement('plusieursVols', { nombre: 3 }), /3 vols/);
});
test('Nettoyage : une courte fin de trace après un saut est gardée', () => {
  const pts = volTest(), n = pts.length, r = nettoyer(pts.map((p, i) => (i >= n - 8 ? { ...p, lat: p.lat + 0.2 } : p)));
  assert.equal(r.points.length, n);
});
test('Nettoyage : 20 faux points qui partent puis reviennent sont retirés', () => {
  const pts = volTest(), r = nettoyer(pts.map((p, i) => (i >= 700 && i < 720 ? { ...p, lat: p.lat + 0.5 } : p)));
  assert.equal(r.points.length, pts.length - 20); assert.ok(!r.points.some((p) => p.saut));
});
const UTC = (h, m = 0, s = 0) => Date.UTC(2026, 5, 1, h, m, s) / 1000, heures = (r) => r.track.points.map((p) => p.t);
const codes = (r) => r.track.warnings.map((w) => w.code);
test('IGC : une altitude-pression n\'est jamais mêlée aux altitudes GPS', () => {
  const b = (s, v, pr, gps) => `B0900${s}4700${s}0N00130000W${v}${pr}${gps}\r\n`, tete = 'AXXX001\r\nHFDTE010626\r\n';
  const r = lireFichier(`${tete}${b('00', 'A', '00300', '00350')}${b('01', 'V', '00300', '00000')}${b('02', 'V', '00300', '00000')}${b('03', 'A', '00300', '00350')}${b('04', 'A', '00300', '00350')}`, 'v.igc');
  assert.deepEqual(r.track.points.map((p) => p.alt), [350, null, null, 350, 350]); assert.ok(!codes(r).includes('altitudePression'));
  const q = lireFichier(`${tete}${b('00', 'V', '00300', '00000')}${b('01', 'V', '00301', '00000')}${b('02', 'A', '00302', '00350')}`, 'v.igc');
  assert.deepEqual(q.track.points.map((p) => p.alt), [300, 301, 302]); assert.ok(codes(q).includes('altitudePression'));
});
test('GPX et KML sans fuseau : on demande, comme pour un CSV', () => {
  const g = (z) => `<gpx><rte><rtept lat="47" lon="-1"/><rtept lat="48" lon="-1"/></rte><trk><trkseg>${[0, 1].map((i) => `<trkpt lat="47.000${i}" lon="-1"><time>2026-06-01T09:00:0${i}${z}</time></trkpt>`).join('')}</trkseg></trk></gpx>`;
  const r = lireFichier(g(''));
  assert.deepEqual(r.question, { colonnes: null, unite: false, fuseau: true }); assert.equal(r.plan.points.length, 2);
  assert.equal(lireFichier(g(''), '', { fuseau: 'utc' }).track.points[0].t, UTC(9));
  assert.equal(lireFichier(g(''), '', { fuseau: 'local' }).track.points[0].t, new Date(2026, 5, 1, 9).getTime() / 1000);
  assert.equal(lireFichier(g('Z')).track.points[0].t, UTC(9)); assert.equal(lireFichier(g('+02:00')).track.points[0].t, UTC(7)); assert.equal(lireFichier(g('+0200')).track.points[0].t, UTC(7));
  assert.equal(lireFichier('<kml><Track><when>2026-06-01T09:00:00</when><when>2026-06-01T09:00:05</when><coord>-1 47 1</coord><coord>-1 47.001 1</coord></Track></kml>').question.fuseau, true);
});
const csv = (tete, ...l) => `${tete}\n${l.join('\n')}\n`, utc = { fuseau: 'utc' };
test('CSV : date et heure dans deux colonnes, date française', () => {
  const s = csv('Date;Heure;Latitude;Longitude', '01/06/2026;09:00:00;47,5;-1,5', '01/06/2026;09:00:01;47,5001;-1,5');
  assert.equal(lireFichier(s).question.fuseau, true); assert.deepEqual(heures(lireFichier(s, '', utc)), [UTC(9), UTC(9, 0, 1)]);
  assert.deepEqual(heures(lireFichier(csv('Date,Time,Lat,Lon', '2026-06-01,9:00:00 AM,47,-1', '2026-06-01,1:00:00 PM,47.001,-1'), '', utc)), [UTC(9), UTC(13)]);
  assert.deepEqual(heures(lireFichier(csv('UTC Date,UTC Time,Lat,Lon', '2026/06/01,09:00:00.5,47,-1', '2026/06/01,09:00:02,47.0001,-1'))), [UTC(9) + 0.5, UTC(9, 0, 2)]);
});
test('CSV : date et heure dans une seule colonne', () => {
  for (const nom of ['Date', 'Date Time', 'Horodatage']) assert.deepEqual(heures(lireFichier(csv(`${nom};Lat;Lon`, '01/06/2026 09:00;47;-1', '01/06/2026 09:01;47,001;-1'), '', utc)), [UTC(9), UTC(9, 1)]);
});
test('CSV : jour et mois départagés par le fichier', () => {
  const t = (a, b) => heures(lireFichier(csv('time,lat,lon', `${a} 23:59:59,47,-1`, `${b} 00:00:01,47.0001,-1`), '', utc)), j = (m, d) => Date.UTC(2026, m - 1, d, 23, 59, 59) / 1000;
  assert.deepEqual(t('06/14/2026', '06/15/2026'), [j(6, 14), j(6, 14) + 2]);
  assert.deepEqual(t('06/01/2026', '06/02/2026'), [j(6, 1), j(6, 1) + 2]);
  assert.deepEqual(t('01/06/2026', '02/06/2026'), [j(6, 1), j(6, 1) + 2]);
});
test('CSV : une date impossible ne donne pas d\'heure', () => {
  assert.ok(codes(lireFichier(csv('time,lat,lon', '31/02/2026 09:00:00,47,-1', '31/02/2026 09:00:01,47.0001,-1'), '', utc)).includes('sansHeure'));
});
test('CSV : heure seule, avec passage de minuit et avertissement sans date', () => {
  const r = lireFichier(csv('time,lat,lon', '23:59:59,47,-1', '00:00:01,47.0001,-1'), '', utc);
  assert.deepEqual(heures(r), [86399, 86401]); assert.ok(codes(r).includes('sansDate'));
});
test('CSV : secondes écoulées, avec un avertissement', () => {
  const f = (nom, ...T) => lireFichier(csv(`${nom},lat,lon`, ...T.map((t, i) => `${t},${47 + i * 1e-4},-1`)));
  for (const nom of ['time', 'Elapsed (s)', 'Temps', 'secondes']) { const r = f(nom, 100, 101, 102.5); assert.deepEqual(heures(r), [100, 101, 102.5]); assert.ok(codes(r).includes('tempsEcoule')); }
  assert.deepEqual(heures(f('time (ms)', 0, 1000, 2000)), [0, 1, 2]);
  assert.ok(avertissement('tempsEcoule'));
});
test('CSV : des nombres ambigus ne donnent pas d\'heure', () => {
  const f = (nom, ...T) => assert.ok(codes(lireFichier(csv(`${nom},lat,lon`, ...T.map((t, i) => `${t},${47 + i * 1e-4},-1`)))).includes('sansHeure'), `${nom} ${T}`);
  f('time', 0, 1000, 2000); f('time', '000001', '000002', '000003'); f('time', 90000, 90001, 90002); f('time', 46174.375, 46174.376, 46174.377); f('time (min)', 0, 1, 2); f('time', 5, 3, 1); f('time', 0, 0, 0);
});
test('CSV : un vrai horodatage passe avant les secondes écoulées', () => {
  const r = lireFichier(csv('elapsed,timestamp,lat,lon', '0,1780304400,47,-1', '1,1780304401,47.0001,-1'));
  assert.deepEqual(heures(r), [UTC(9), UTC(9, 0, 1)]); assert.ok(!codes(r).includes('tempsEcoule'));
});
test('CSV : latitude et longitude dans une seule colonne', () => {
  const r = lireFichier(csv('Timestamp,UTC,Position,Altitude (ft)', '1780304400,2026-06-01T09:00:00Z,"47.5,-1.5",1000', '1780304401,2026-06-01T09:00:01Z,"47.5001,-1.5",1000'));
  pres(r.track.points[0].lat, 47.5); pres(r.track.points[0].lon, -1.5); assert.equal(r.track.points.length, 2);
  pres(lireFichier(csv('n;Lon/Lat;t', '1;-1.5 47.5;0', '2;-1.5 47.6;1')).track.points[0].lat, 47.5);
});
test('Nettoyage : un faux départ de 5 points à 50 km est retiré', () => {
  const pts = volTest(), r = nettoyer(pts.map((p, i) => (i < 5 ? { ...p, lat: p.lat + 0.45 } : p)));
  assert.equal(r.points.length, pts.length - 5); assert.ok(!r.points.some((p) => p.saut)); assert.equal(r.incoherents, 5);
});
const csvVol = (nom, f, pts = volTest()) => lireFichier(csv(`${nom},lat,lon`, ...pts.map((p, i) => `${f(p.t - pts[0].t, i)},${p.lat},${p.lon}`)));
for (const [cas, f] of [['minutes décimales', (t) => t / 60], ['heure Excel', (t) => 0.375 + t / 86400], ['heures décimales', (t) => t / 3600], ['millisecondes à 50 Hz', (t, i) => i * 20]])
  test(`CSV sans unité, ${cas} : pas d'heures plutôt que des chiffres faux`, () => { const r = csvVol('time', f); assert.ok(codes(r).includes('sansHeure')); assert.equal(r.track.points.length, volTest().length); });
test('CSV sans unité, numéro de ligne toutes les 5 s : pas d\'heures, tous les points gardés', () => {
  const pts = volTest().filter((_, i) => i % 5 === 0), r = csvVol('time', (t, i) => i, pts);
  assert.ok(codes(r).includes('sansHeure')); assert.equal(r.track.points.length, pts.length);
});
test('CSV sans unité : un vrai vol en secondes est lu, même avec du bruit à 10 Hz', () => {
  assert.ok(codes(csvVol('time', (t) => t)).includes('tempsEcoule'));
  const dix = voler({ depart: D, bruit: 2, pas: 0.1, cibles: [{ ...avancer(D, 0, 8000), h: 300 }] });
  assert.ok(codes(csvVol('time', (t) => t.toFixed(1), dix)).includes('tempsEcoule'));
});
test('CSV : l\'en-tête annonce des secondes, un pas de 60 s est accepté', () => {
  assert.deepEqual(heures(lireFichier(csv('time (s),lat,lon', '0,47,-1', '60,47.01,-1', '120,47.02,-1'))), [0, 60, 120]);
});
test('CSV : date seule et secondes écoulées', () => {
  const r = lireFichier(csv('Date,Elapsed,lat,lon', '2026-06-01,0,47,-1', '2026-06-01,1,47.0001,-1'));
  assert.deepEqual(heures(r), [0, 1]); assert.ok(codes(r).includes('tempsEcoule'));
  assert.ok(codes(lireFichier(csv('Date,Elapsed,lat,lon', '2026-06-01,00:00:00,47,-1', '2026-06-01,00:00:01,47.0001,-1'))).includes('sansHeure'));
});
test('CSV : année sur deux chiffres', () => {
  assert.deepEqual(heures(lireFichier(csv('Date;Heure;Lat;Lon', '01/06/26;09:00:00;47;-1', '01/06/26;09:00:01;47,0001;-1'), '', utc)), [UTC(9), UTC(9, 0, 1)]);
  assert.ok(codes(lireFichier(csv('Date;Heure;Lat;Lon', '26/06/01;09:00:00;47;-1', '26/06/01;09:00:01;47,0001;-1'), '', utc)).includes('sansHeure'));
});
test('KML collé au sol : altitude absente, pas 0', () => {
  const l = (a, b) => lireFichier(`<kml><LineString><coordinates>-1,47,${a} -1,47.1,${b}</coordinates></LineString></kml>`).track;
  assert.deepEqual(l(0, 0).points.map((p) => p.alt), [null, null]); assert.deepEqual(l(0, 0).warnings.map((w) => w.code), ['sansHeure', 'sansAltitude']);
  assert.deepEqual(l(0, 12).points.map((p) => p.alt), [0, 12]);
});
test('XML abîmé : 5 000 commentaires non fermés lus en moins d\'une seconde', () => {
  const t0 = performance.now(); try { lireFichier(`<gpx>${'<!--'.repeat(5000)}${'<a "'.repeat(5000)}`); } catch { /* refus attendu */ }
  assert.ok(performance.now() - t0 < 1000);
});
test('Nettoyage : un pic d\'altitude isolé de 250 m devient null, une vraie montée reste', () => {
  const pts = volTest(), n = nettoyer(pts.map((p, i) => (i === 700 ? { ...p, alt: p.alt + 250 } : p)));
  assert.equal(n.points[700].alt, null); assert.equal(n.points.filter((p) => p.alt === null).length, 1);
  assert.equal(nettoyer(pts.filter((_, i) => i % 40 === 0)).points.filter((p) => p.alt === null).length, 0);
});
test('Fichier XML coupé net : la partie lue s\'ouvre avec un avertissement', () => {
  const g = enGpx(volTest()); assert.ok(codes(lireFichier(g.slice(0, g.length / 2))).includes('fichierCoupe')); assert.ok(!codes(lireFichier(g)).includes('fichierCoupe')); assert.ok(avertissement('fichierCoupe'));
});
